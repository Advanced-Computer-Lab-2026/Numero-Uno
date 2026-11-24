const mongoose = require('mongoose');
const User = require('../models/User');
const AcademicTerm = require('../models/AcademicTerm');
const AdvisingDraft = require('../models/AdvisingDraft');
const ExtraHoursRequest = require('../models/ExtraHoursRequest');
const ExitExamRequest = require('../models/ExitExamRequest');
const SlotChangeRequest = require('../models/SlotChangeRequest');
const { ExtraHoursCharge } = require('../models/ExtraHoursSettlement');
const { ROLES } = require('../constants/roles');
const { termLabel } = require('../utils/termRules');
const { DRAFT_STATUS } = require('../utils/advisingScheduleRules');
const { createNotification } = require('./notificationService');

// Req 117: the in-app notifications (Req 5) a student receives about their own requests and schedule.
//
// notifyStudent is the one way to send one. It only reaches a student whose type the event is about (swaps go to
// Normal Students, everything advising-related to Advising Students), and it never throws: a notification that
// can't be sent is logged and dropped, so the action it describes still succeeds and responds exactly as before.
//
// The event notifiers below it are what other features call, once, right after their change has committed. Each
// takes only the id of what changed and reads the rest (who the student is, the term, the amounts) from the
// database, so the call site is a single line that needs nothing from its surroundings.

const { NORMAL_STUDENT, ADVISING_STUDENT } = ROLES;

// Which student type each kind of notification is for.
const AUDIENCE = Object.freeze({
  swap: [NORMAL_STUDENT], // Req 35-39
  schedule: [ADVISING_STUDENT], // Req 80-82: ready for review, processed, reopened
  slot_change: [ADVISING_STUDENT], // Req 48 decisions, once that requirement is in
  extra_hours: [ADVISING_STUDENT], // Req 87 decisions
  payment: [ADVISING_STUDENT], // Req 91-92 payments and deferred charges, Req 102 refunds and cancellations
  graduation_plan: [ADVISING_STUDENT], // Req 113 decisions
  exit_exam: [ADVISING_STUDENT], // Req 109 decisions
});

// The app pages a student notification may link to (the client's page keys), and which student type has each one.
// A link to anything else, or to a page the student's type doesn't have, is left off rather than stored.
const PAGES = Object.freeze({
  'my-schedule': [NORMAL_STUDENT, ADVISING_STUDENT],
  'swap-requests': [NORMAL_STUDENT],
  'slot-change-requests': [ADVISING_STUDENT],
  'extra-hours': [ADVISING_STUDENT],
  wallet: [ADVISING_STUDENT],
  'my-graduation-plan': [ADVISING_STUDENT],
  'my-exit-exam': [ADVISING_STUDENT],
});

const MAX_MESSAGE_LENGTH = 500; // the Notification model's limit

const ruleFor = (rules, key) => (typeof key === 'string' && Object.hasOwn(rules, key) ? rules[key] : null);
const clip = (text) => (text.length > MAX_MESSAGE_LENGTH ? `${text.slice(0, MAX_MESSAGE_LENGTH - 1)}…` : text);

// Sends `message` to the student, as a `type` notification linking to the `link` page (optional). Resolves with the
// saved notification, or null when nothing was sent: no such student, a student of another type, or a failure.
async function notifyStudent(studentId, type, message, link = null) {
  try {
    const audience = ruleFor(AUDIENCE, type);
    if (!audience) throw new Error(`"${type}" is not a student notification type.`);
    const id = studentId?._id ?? studentId;
    const student = mongoose.isObjectIdOrHexString(id) ? await User.findById(id).select('role') : null;
    if (!student || !audience.includes(student.role)) return null;
    const page = ruleFor(PAGES, link)?.includes(student.role) ? link : null;
    return await createNotification({ recipient: student._id, type, message: clip(message), link: page });
  } catch (error) {
    console.error(`Could not send a "${type}" notification to student ${studentId?._id ?? studentId}:`, error);
    return null;
  }
}

// Wraps an event notifier so that nothing it does (its own reads included) can fail the caller's action.
const safely = (event, notify) => async (...args) => {
  try {
    await notify(...args);
  } catch (error) {
    console.error(`Could not notify the student of ${event}:`, error);
  }
};

// ---------------------------------------------------------------------------------------------------------
// Wording shared by the messages
// ---------------------------------------------------------------------------------------------------------

// "Winter 2026/2027 " for a term that exists, "" otherwise.
async function termPrefix(termId) {
  const term = mongoose.isObjectIdOrHexString(termId) ? await AcademicTerm.findById(termId).select('season academicYear') : null;
  return term ? `${termLabel(term)} ` : '';
}

const egp = (amount) => `EGP ${Number(amount).toLocaleString('en-US')}`;

// "CSEN 202 and CSEN 301", "CSEN 202, CSEN 301 and MATH 401".
function courseList(courses) {
  const codes = courses.map((course) => course.code).filter(Boolean);
  return codes.length > 1 ? `${codes.slice(0, -1).join(', ')} and ${codes.at(-1)}` : (codes[0] ?? 'your courses');
}

const creditHours = (courses) => {
  const hours = courses.reduce((sum, course) => sum + (course.hours || 0), 0);
  return `${hours} credit hour${hours === 1 ? '' : 's'}`;
};

// ---------------------------------------------------------------------------------------------------------
// Req 82: a processed advising schedule is reopened (advisingDraftService, after its transaction commits)
// ---------------------------------------------------------------------------------------------------------

// The student no longer sees the schedule (Req 31 hides a Draft), so the message says why it went and that they will
// hear when it is back (Req 80 notifies them then). No link: My schedule has nothing to show meanwhile.
const scheduleReopened = safely('a reopened schedule', async (draftId) => {
  const draft = mongoose.isObjectIdOrHexString(draftId) ? await AdvisingDraft.findById(draftId).select('student academicTerm status') : null;
  if (draft?.status !== DRAFT_STATUS.DRAFT) return;
  const term = await termPrefix(draft.academicTerm);
  await notifyStudent(
    draft.student,
    'schedule',
    `Your ${term}schedule was reopened for changes, so it is hidden until it is ready for your review again. ` +
      "You'll be notified when it is.",
  );
});

// ---------------------------------------------------------------------------------------------------------
// Req 87, 91, 92, 102: extra hours (extraHoursService and extraHoursReversalService, after their transactions)
// ---------------------------------------------------------------------------------------------------------

const findExtraHoursRequest = (requestId) =>
  mongoose.isObjectIdOrHexString(requestId)
    ? ExtraHoursRequest.findById(requestId).select('student academicTerm courses decision settlementStatus')
    : null;

// Req 87: the Coordinator approved or rejected the Advisor's request for the student.
const extraHoursDecided = safely('an extra-hours decision', async (requestId) => {
  const request = await findExtraHoursRequest(requestId);
  if (!request || !['Approved', 'Rejected'].includes(request.decision)) return;
  const what = `The ${await termPrefix(request.academicTerm)}extra-hours request for ${courseList(request.courses)} (${creditHours(request.courses)})`;
  const message =
    request.decision === 'Approved'
      ? `${what} was approved. Choose whether to pay now or add the amount to your next university installment.`
      : `${what} was rejected. The Coordinator's response is on the request.`;
  await notifyStudent(request.student, 'extra_hours', message, 'extra-hours');
});

// Req 91 & 92: the approved amount was paid (wallet or gateway) or deferred to the next installment.
const extraHoursSettled = safely('an extra-hours payment', async (requestId) => {
  const request = await findExtraHoursRequest(requestId);
  const charge = request && (await ExtraHoursCharge.findOne({ request: request._id }).select('amount method status'));
  if (!charge) return;
  const what = `extra hours (${courseList(request.courses)})`;
  let message;
  if (request.settlementStatus === 'Paid' && charge.status === 'Paid') {
    const how = charge.method === 'Wallet' ? 'from your wallet' : 'through the payment gateway';
    message = `Payment received: ${egp(charge.amount)} for ${what}, paid ${how}. The extra hours are now active.`;
  } else if (request.settlementStatus === 'Deferred to Next Installment' && charge.status === 'Outstanding') {
    message = `${egp(charge.amount)} for ${what} will be added to your next university installment. The extra hours are now active.`;
  } else return;
  await notifyStudent(request.student, 'payment', message, 'extra-hours');
});

// Req 102: a paid charge was refunded to the wallet, or an unpaid deferred charge was cancelled.
const extraHoursReversed = safely('an extra-hours refund or cancellation', async (requestId) => {
  const request = await findExtraHoursRequest(requestId);
  const charge = request && (await ExtraHoursCharge.findOne({ request: request._id }).select('amount status'));
  if (!charge) return;
  const what = `extra hours (${courseList(request.courses)})`;
  const removed = 'Those extra hours were cancelled and their courses removed from your schedule.';
  if (charge.status === 'Refunded') {
    await notifyStudent(request.student, 'payment', `${egp(charge.amount)} for ${what} was refunded to your wallet. ${removed}`, 'wallet');
  } else if (charge.status === 'Cancelled') {
    await notifyStudent(
      request.student,
      'payment',
      `The deferred charge of ${egp(charge.amount)} for ${what} was cancelled and won't be added to your next installment. ${removed}`,
      'extra-hours',
    );
  }
});

// ---------------------------------------------------------------------------------------------------------
// Req 109: the Coordinator decided an exit-exam request made for the student (exitExamService)
// ---------------------------------------------------------------------------------------------------------

const { APPROVED, REJECTED } = ExitExamRequest.EXIT_EXAM_STATUSES;

const exitExamDecided = safely('an exit-exam decision', async (requestId) => {
  const request = mongoose.isObjectIdOrHexString(requestId)
    ? await ExitExamRequest.findById(requestId).select('student course status').populate('course', 'code')
    : null;
  if (!request || ![APPROVED, REJECTED].includes(request.status)) return;
  const course = request.course?.code ?? 'your course';
  const message =
    request.status === APPROVED
      ? `The exit-exam request for ${course} was approved, so the course can be covered by an exit exam in your graduation plan.`
      : `The exit-exam request for ${course} was rejected. Your Advisor will place the course in a term of your graduation plan instead.`;
  await notifyStudent(request.student, 'exit_exam', message, 'my-exit-exam');
});

// ---------------------------------------------------------------------------------------------------------
// Req 48: the Advisor or Coordinator decided a slot-change request (slotChangeRequestService)
// ---------------------------------------------------------------------------------------------------------

const slotChangeDecided = safely('a slot-change decision', async (requestId) => {
  const request = mongoose.isObjectIdOrHexString(requestId)
    ? await SlotChangeRequest.findById(requestId)
        .select('student course componentType status replacementSlot')
        .populate('course', 'code')
    : null;
  if (!request || !['Approved', 'Rejected'].includes(request.status)) return;
  const course = request.course?.code ?? 'your course';
  const replacement = request.replacementSlot
    ? ` (moved to group ${request.replacementSlot.groupNumber}, ${request.replacementSlot.day} ${request.replacementSlot.startTime}-${request.replacementSlot.endTime})`
    : '';
  const message =
    request.status === 'Approved'
      ? `Your slot-change request for ${course} ${request.componentType} was approved${replacement}.`
      : `Your slot-change request for ${course} ${request.componentType} was rejected. Check Slot-change requests for details.`;
  await notifyStudent(request.student, 'slot_change', message, 'slot-change-requests');
});

module.exports = {
  notifyStudent,
  scheduleReopened,
  extraHoursDecided,
  extraHoursSettled,
  extraHoursReversed,
  exitExamDecided,
  slotChangeDecided,
  AUDIENCE,
  PAGES,
};
