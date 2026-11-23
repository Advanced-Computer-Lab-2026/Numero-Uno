const mongoose = require('mongoose');
const User = require('../models/User');
const SlotChangeRequest = require('../models/SlotChangeRequest');
const GraduationPlan = require('../models/GraduationPlan');
const ExitExamRequest = require('../models/ExitExamRequest');
const MandatoryCourseRemovalRequest = require('../models/MandatoryCourseRemovalRequest');
const ExtraHoursRequest = require('../models/ExtraHoursRequest');
const { ROLES } = require('../constants/roles');
const { termLabel } = require('../utils/termRules');
const { SLOT_CHANGE_STATUS } = require('../utils/slotChangeRules');
const { createNotification } = require('./notificationService');

// Req 119 & Req 120 (and later Req 121): in-app notifications (Req 5) for Advisors and Coordinators.
// Mirrors studentNotificationService: every notifier runs after the main write commits and never throws,
// so a notification failure can never break the underlying action or existing tests.

const { ADVISOR, COORDINATOR, ADMINISTRATOR } = ROLES;

const AUDIENCE = Object.freeze({
  advisor_assignment: [ADVISOR], // Req 119: assigned an advising student
  slot_change: [ADVISOR], // Req 119: assigned student submits or withdraws a slot-change request
  graduation_plan: [COORDINATOR], // Req 120: graduation plan submitted
  exit_exam: [COORDINATOR], // Req 120: exit-exam request requires action
  mandatory_course_removal: [COORDINATOR], // Req 120: mandatory-course removal request requires action
  extra_hours: [COORDINATOR], // Req 120: extra-hours request requires action
  financial_reversal: [COORDINATOR], // Req 120: financial-reversal action requires Coordinator attention
});

const PAGES = Object.freeze({
  'advising-students': [ADVISOR, COORDINATOR, ADMINISTRATOR],
  'graduation-plans': [ADVISOR, COORDINATOR],
  'exit-exam-requests': [COORDINATOR],
  'mandatory-course-removals': [COORDINATOR],
  'extra-hours': [ADVISOR, COORDINATOR, ROLES.ADVISING_STUDENT],
  'extra-hours-finance': [COORDINATOR, ADMINISTRATOR],
});

const MAX_MESSAGE_LENGTH = 500;

const ruleFor = (rules, key) => (typeof key === 'string' && Object.hasOwn(rules, key) ? rules[key] : null);
const clip = (text) => (text.length > MAX_MESSAGE_LENGTH ? `${text.slice(0, MAX_MESSAGE_LENGTH - 1)}…` : text);

const studentLabel = (student) => {
  if (!student?.fullName) return 'An advising student';
  return student.studentId ? `${student.fullName} (${student.studentId})` : student.fullName;
};

async function notifyStaff(userId, type, message, link = null) {
  try {
    const audience = ruleFor(AUDIENCE, type);
    if (!audience) throw new Error(`"${type}" is not a staff notification type.`);
    const id = userId?._id ?? userId;
    const recipient = mongoose.isObjectIdOrHexString(id)
      ? await User.findById(id).select('role isActive')
      : null;
    if (!recipient || recipient.isActive === false || !audience.includes(recipient.role)) return null;
    const page = ruleFor(PAGES, link)?.includes(recipient.role) ? link : null;
    return await createNotification({ recipient: recipient._id, type, message: clip(message), link: page });
  } catch (error) {
    console.error(`Could not send a "${type}" notification to staff user ${userId?._id ?? userId}:`, error);
    return null;
  }
}

async function notifyActiveCoordinators(type, message, link = null) {
  try {
    const coordinators = await User.find({ role: COORDINATOR, isActive: true }).select('_id');
    await Promise.all(
      coordinators.map((coordinator) => notifyStaff(coordinator._id, type, message, link)),
    );
  } catch (error) {
    console.error(`Could not notify Coordinators of "${type}":`, error);
  }
}

const safely = (event, notify) => async (...args) => {
  try {
    await notify(...args);
  } catch (error) {
    console.error(`Could not notify staff of ${event}:`, error);
  }
};

// ---------------------------------------------------------------------------------------------------------
// Req 119: Advisor assigned an advising student & slot-change requests
// ---------------------------------------------------------------------------------------------------------

const advisorAssigned = safely('an advising student assignment', async (advisorId, studentId) => {
  const id = studentId?._id ?? studentId;
  const student = mongoose.isObjectIdOrHexString(id)
    ? await User.findById(id).select('fullName studentId')
    : null;
  if (!student) return;
  await notifyStaff(
    advisorId,
    'advisor_assignment',
    `You have been assigned advising student ${studentLabel(student)}.`,
    'advising-students',
  );
});

const loadSlotChangeRequest = (requestId) =>
  mongoose.isObjectIdOrHexString(requestId)
    ? SlotChangeRequest.findById(requestId)
        .select('student course academicTerm componentType status')
        .populate('student', 'fullName studentId advisor')
        .populate('course', 'code')
        .populate('academicTerm', 'season academicYear')
    : null;

const slotChangeContext = (request) => {
  const term = request.academicTerm?.season ? `${termLabel(request.academicTerm)} ` : '';
  const course = request.course?.code ?? 'course';
  return `${term}${course} ${request.componentType}`;
};

const slotChangeSubmitted = safely('a submitted slot-change request', async (requestId) => {
  const request = await loadSlotChangeRequest(requestId);
  if (!request?.student?.advisor) return;
  await notifyStaff(
    request.student.advisor,
    'slot_change',
    `${studentLabel(request.student)} submitted a ${slotChangeContext(request)} slot-change request.`,
    'advising-students',
  );
});

const slotChangeWithdrawn = safely('a withdrawn slot-change request', async (requestId) => {
  const request = await loadSlotChangeRequest(requestId);
  if (!request?.student?.advisor || request.status !== SLOT_CHANGE_STATUS.WITHDRAWN) return;
  await notifyStaff(
    request.student.advisor,
    'slot_change',
    `${studentLabel(request.student)} withdrew their ${slotChangeContext(request)} slot-change request.`,
    'advising-students',
  );
});

// ---------------------------------------------------------------------------------------------------------
// Req 120: Coordinator notifications for plans and requests requiring action
// ---------------------------------------------------------------------------------------------------------

const graduationPlanSubmitted = safely('a submitted graduation plan', async (planId) => {
  const plan = mongoose.isObjectIdOrHexString(planId)
    ? await GraduationPlan.findById(planId)
        .select('student createdBy')
        .populate('student', 'fullName studentId')
        .populate('createdBy', 'fullName')
    : null;
  if (!plan?.student) return;
  const advisorName = plan.createdBy?.fullName ?? 'An Advisor';
  await notifyActiveCoordinators(
    'graduation_plan',
    `${advisorName} submitted a graduation plan for ${plan.student.fullName} (${plan.student.studentId ?? 'no ID'}).`,
    'graduation-plans',
  );
});

const exitExamRequested = safely('an exit-exam request', async (requestId) => {
  const request = mongoose.isObjectIdOrHexString(requestId)
    ? await ExitExamRequest.findById(requestId)
        .select('student course')
        .populate('student', 'fullName studentId')
        .populate('course', 'code')
    : null;
  if (!request) return;
  const courseCode = request.course?.code ?? 'a course';
  await notifyActiveCoordinators(
    'exit_exam',
    `Exit-exam request for ${studentLabel(request.student)} (${courseCode}) requires Coordinator action.`,
    'exit-exam-requests',
  );
});

const mandatoryCourseRemovalRequested = safely('a mandatory-course removal request', async (requestId) => {
  const request = mongoose.isObjectIdOrHexString(requestId)
    ? await MandatoryCourseRemovalRequest.findById(requestId)
        .select('student course')
        .populate('student', 'fullName studentId')
        .populate('course', 'code')
    : null;
  if (!request) return;
  const courseCode = request.course?.code ?? 'a course';
  await notifyActiveCoordinators(
    'mandatory_course_removal',
    `Mandatory-course removal request for ${studentLabel(request.student)} (${courseCode}) requires Coordinator action.`,
    'mandatory-course-removals',
  );
});

const extraHoursRequested = safely('an extra-hours request', async (requestId) => {
  const request = mongoose.isObjectIdOrHexString(requestId)
    ? await ExtraHoursRequest.findById(requestId)
        .select('student courses')
        .populate('student', 'fullName studentId')
    : null;
  if (!request) return;
  const codes = (request.courses || []).map((c) => c.code).filter(Boolean).join(', ') || 'extra courses';
  await notifyActiveCoordinators(
    'extra_hours',
    `Extra-hours request for ${studentLabel(request.student)} (${codes}) requires Coordinator action.`,
    'extra-hours',
  );
});

const financialReversalActionNeeded = safely('a financial-reversal action', async (studentId, details = '') => {
  const id = studentId?._id ?? studentId;
  const student = mongoose.isObjectIdOrHexString(id)
    ? await User.findById(id).select('fullName studentId')
    : null;
  const cleaned = typeof details === 'string' ? details.trim().replace(/\.+$/, '') : '';
  const extra = cleaned ? ` ${cleaned}` : '';
  await notifyActiveCoordinators(
    'financial_reversal',
    `Financial-reversal action may be required for ${studentLabel(student)}${extra}.`,
    'extra-hours-finance',
  );
});

const financialReversalRequested = safely('a financial-reversal request', async (requestId, actor, reason = '') => {
  const request = mongoose.isObjectIdOrHexString(requestId)
    ? await ExtraHoursRequest.findById(requestId)
        .select('student courses')
        .populate('student', 'fullName studentId')
    : null;
  if (!request?.student) return;
  const actorName = actor?.fullName || 'A user';
  const codes = (request.courses || []).map((c) => c.code).filter(Boolean).join(', ') || 'extra courses';
  const note = typeof reason === 'string' && reason.trim() ? `: ${reason.trim()}` : '';
  await notifyActiveCoordinators(
    'financial_reversal',
    `${actorName} submitted a financial-reversal request for ${studentLabel(request.student)} (${codes}) requiring Coordinator action${note}`,
    'extra-hours-finance',
  );
});

module.exports = {
  notifyStaff,
  notifyActiveCoordinators,
  advisorAssigned,
  slotChangeSubmitted,
  slotChangeWithdrawn,
  graduationPlanSubmitted,
  exitExamRequested,
  mandatoryCourseRemovalRequested,
  extraHoursRequested,
  financialReversalActionNeeded,
  financialReversalRequested,
  AUDIENCE,
  PAGES,
};