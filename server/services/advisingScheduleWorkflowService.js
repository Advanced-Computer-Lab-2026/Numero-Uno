const mongoose = require('mongoose');
const AdvisingDraft = require('../models/AdvisingDraft');
const AcademicTerm = require('../models/AcademicTerm');
const CourseOffering = require('../models/CourseOffering');
const ExtraHoursRequest = require('../models/ExtraHoursRequest');
const MandatoryCourseRemovalRequest = require('../models/MandatoryCourseRemovalRequest');
const SlotChangeRequest = require('../models/SlotChangeRequest');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const { SLOT_TYPES } = require('../utils/offeringRules');
const { timesOverlap } = require('../utils/templateRules');
const { termLabel } = require('../utils/termRules');
const { SLOT_CHANGE_STATUS, CHANGE_REQUEST_PENDING } = require('../utils/slotChangeRules');
const {
  DRAFT_STATUS,
  API_STATUS,
  BLOCKING_WORKFLOW_STATUSES,
  assertEditable,
  deadlinePassed,
  slotDto,
  describeSlot,
} = require('../utils/advisingScheduleRules');
const { applySlotDeltas } = require('./seatService');
const { recordProcessed } = require('./scheduleActivityService');
const { notifyStudent } = require('./studentNotificationService');

// Req 75-81 on an advising student's schedule (AdvisingDraft, shared with extra-hours settlement): choosing each
// course's lecture, tutorial and lab group, then marking the schedule ready for the student's review and
// processing it. The course-draft page's routes and the advising-drafts routes (its "slots", "ready" and
// "process" actions) both run these, so each rule exists once.

// advisingDraftService hands its slot, ready and process actions to this file, so it is required lazily.
const drafts = () => require('./advisingDraftService');

const NOT_FOUND = 'Advising schedule not found.';
const COURSE_NOT_IN_DRAFT = 'This course is not in the draft.';

const isId = (value) => mongoose.isObjectIdOrHexString(value);
const idOf = (value) => String(value?._id ?? value);

// Every change is one transaction: the seat counts and the schedule are saved together or not at all. Two edits
// of the same schedule at once are retried by MongoDB one after the other; a schedule saved by someone else in
// between (optimistic concurrency) is reported instead of overwritten.
async function inTransaction(work) {
  try {
    await mongoose.connection.transaction(work);
  } catch (error) {
    if (error.name === 'VersionError') throw new AppError(409, 'This schedule changed while saving. Reload and try again.');
    throw error;
  }
}

// The same per-student write the extra-hours settlement makes, so a settlement and a schedule edit for one student
// never interleave.
const lockStudent = (draft, session) => User.updateOne({ _id: draft.student }, { $inc: { __v: 1 } }, { session });

// The schedule, its term and the offerings of its courses (with their course), keyed by offering id. Sequential
// reads: a transaction can't run two operations on one session at once.
async function loadDraft(id, session = null) {
  if (!isId(id)) throw new AppError(404, NOT_FOUND);
  const draft = await AdvisingDraft.findById(id).session(session);
  if (!draft) throw new AppError(404, NOT_FOUND);
  const term = await AcademicTerm.findById(draft.academicTerm).session(session);
  const offerings = await CourseOffering.find({ _id: { $in: draft.courses.map((entry) => entry.offering) } })
    .populate('course', 'code name creditHours')
    .session(session);
  return { draft, term, offerings: new Map(offerings.map((offering) => [offering.id, offering])) };
}

function findEntry({ draft, offerings }, offeringId) {
  const entry = isId(offeringId) && draft.courses.find((item) => idOf(item.offering) === String(offeringId));
  const offering = entry && offerings.get(idOf(entry.offering));
  if (!entry || !offering?.course) throw new AppError(404, COURSE_NOT_IN_DRAFT);
  return { entry, offering };
}

// A course's chosen groups (slot subdocuments of its offering).
const chosenOf = (entry, offering) => entry.slots.map((slotId) => offering.slots.id(slotId)).filter(Boolean);

// Every chosen slot of the schedule as { offeringId, code, slot }.
const allChosen = ({ draft, offerings }) =>
  draft.courses.flatMap((entry) => {
    const offering = offerings.get(idOf(entry.offering));
    if (!offering?.course) return [];
    return chosenOf(entry, offering).map((slot) => ({ offeringId: offering.id, code: offering.course.code, slot }));
  });

// A student can't be in two places at once: any overlap with another chosen slot is a clash.
const clashWith = (slot, chosen) => chosen.find((other) => timesOverlap(slot, other.slot));

// Req 75: a course's lecture, tutorial and lab groups, each with its remaining seats, whether it is the chosen one,
// full, or clashing with a slot already chosen for the student (and which).
async function getCourseSlots(draftId, offeringId) {
  const loaded = await loadDraft(draftId);
  const { entry, offering } = findEntry(loaded, offeringId);
  const chosenIds = new Set(entry.slots.map(idOf));
  const chosen = allChosen(loaded);

  const types = SLOT_TYPES.filter((type) => offering.slots.some((slot) => slot.type === type)).map((type) => {
    // The slot a new choice of this type would replace doesn't count as a clash.
    const others = chosen.filter((item) => !(item.offeringId === offering.id && item.slot.type === type));
    const slots = offering.slots
      .filter((slot) => slot.type === type)
      .sort((a, b) => a.groupNumber - b.groupNumber)
      .map((slot) => {
        const assigned = chosenIds.has(slot.id);
        const clash = clashWith(slot, others);
        return {
          ...slotDto(slot),
          assigned,
          full: !assigned && slot.assignedStudentCount >= slot.maxCapacity,
          clash: clash ? describeSlot(clash.code, clash.slot) : null,
        };
      });
    return { type, assignedSlotId: slots.find((slot) => slot.assigned)?.id ?? null, slots };
  });

  return {
    draftId: loaded.draft.id,
    status: API_STATUS[loaded.draft.status] ?? loaded.draft.status,
    course: { code: offering.course.code, name: offering.course.name, creditHours: offering.course.creditHours },
    offering: { id: offering.id, published: offering.published },
    types,
  };
}

// Req 76-78: makes `wanted` (at most one group of each type of the course's offering) the course's chosen groups.
// None may overlap another chosen slot of the schedule. Each newly chosen group takes one of its seats (refused
// when none is left, so the last seat can't be given twice) and each dropped one gets its seat back.
async function replaceSlots(loaded, entry, offering, wanted, session) {
  const others = allChosen(loaded).filter((item) => item.offeringId !== offering.id);
  const { code } = offering.course;
  wanted.forEach((slot, index) => {
    const clash = clashWith(slot, [...others, ...wanted.slice(0, index).map((item) => ({ code, slot: item }))]);
    if (clash) throw new AppError(409, `${describeSlot(code, slot)} clashes with ${describeSlot(clash.code, clash.slot)}.`);
  });

  const current = new Set(entry.slots.map(idOf));
  const next = new Set(wanted.map((slot) => slot.id));
  const deltas = new Map();
  for (const slotId of next) if (!current.has(slotId)) deltas.set(`${offering.id}:${slotId}`, 1);
  for (const slotId of current) if (!next.has(slotId)) deltas.set(`${offering.id}:${slotId}`, -1);
  await applySlotDeltas(deltas, session);

  entry.slots = wanted.map((slot) => slot._id);
}

// Loads the schedule for a slot change inside the transaction and checks it can still change.
async function loadForSlotChange(draftId, session) {
  const loaded = await loadDraft(draftId, session);
  await lockStudent(loaded.draft, session);
  assertEditable(loaded.draft, loaded.term);
  return loaded;
}

const assertPublished = (offering) => {
  if (!offering.published) {
    throw new AppError(409, `The ${offering.course.code} offering isn't published, so its groups can't be chosen.`);
  }
};

// Req 76 & 77: choose a course's lecture, tutorial or lab group, or change it to another one. Choosing the group
// that is already chosen changes nothing.
async function setCourseSlot(draftId, offeringId, type, slotId) {
  if (!SLOT_TYPES.includes(type)) throw new AppError(400, 'Slot type must be lecture, tutorial or lab.');
  if (!isId(slotId)) throw new AppError(400, 'Choose a group.');

  await inTransaction(async (session) => {
    const loaded = await loadForSlotChange(draftId, session);
    const { entry, offering } = findEntry(loaded, offeringId);
    assertPublished(offering);
    const slot = offering.slots.id(slotId);
    if (!slot || slot.type !== type) throw new AppError(400, `Choose one of ${offering.course.code}'s ${type} groups.`);

    const current = chosenOf(entry, offering);
    if (current.some((item) => item.id === slot.id)) return;
    await replaceSlots(loaded, entry, offering, [...current.filter((item) => item.type !== type), slot], session);
    await loaded.draft.save({ session });
  });
}

// Req 78: remove a course's chosen lecture, tutorial or lab group; the group gets its seat back.
async function removeCourseSlot(draftId, offeringId, type) {
  if (!SLOT_TYPES.includes(type)) throw new AppError(400, 'Slot type must be lecture, tutorial or lab.');

  await inTransaction(async (session) => {
    const loaded = await loadForSlotChange(draftId, session);
    const { entry, offering } = findEntry(loaded, offeringId);
    const current = chosenOf(entry, offering);
    if (!current.some((item) => item.type === type)) {
      throw new AppError(404, `No ${offering.course.code} ${type} group is chosen.`);
    }
    await replaceSlots(loaded, entry, offering, current.filter((item) => item.type !== type), session);
    await loaded.draft.save({ session });
  });
}

// Req 76-78 as the advising-drafts "slots" action: set all of one course's groups at once (`slotIds`, at most one
// per type; an empty list removes them all).
async function setCourseSlotList(draftId, courseId, slotIds) {
  if (!Array.isArray(slotIds) || slotIds.length > SLOT_TYPES.length || new Set(slotIds).size !== slotIds.length) {
    throw new AppError(400, 'Choose a selected course and distinct slots.');
  }
  if (!slotIds.every(isId)) throw new AppError(400, 'Invalid identifier.');

  await inTransaction(async (session) => {
    const loaded = await loadForSlotChange(draftId, session);
    const entry = isId(courseId) && loaded.draft.courses.find((item) => idOf(item.course) === String(courseId));
    if (!entry) throw new AppError(400, 'Choose a selected course and distinct slots.');
    const { offering } = findEntry(loaded, idOf(entry.offering));
    assertPublished(offering);
    const wanted = slotIds.map((slotId) => offering.slots.id(slotId));
    if (wanted.some((slot) => !slot) || new Set(wanted.map((slot) => slot.type)).size !== wanted.length) {
      throw new AppError(400, 'Choose at most one slot of each type.');
    }
    await replaceSlots(loaded, entry, offering, wanted, session);
    await loaded.draft.save({ session });
  });
}

// ---- Req 80 & 81: ready for the student's review, then processed ----

// Everything that keeps a schedule from going to the student or being processed (Req 79): missing mandatory courses
// or groups, unpublished offerings, clashes, capacity, credit hours and inactive extra hours. Sentences, empty when
// there is nothing to fix.
async function blockingIssues(draft, session) {
  const ctx = await drafts().context(draft.student, draft.academicTerm, session);
  return drafts().issuesFor(draft, ctx);
}

// An extra-hours request still waiting for the Coordinator's decision or for its payment choice (Req 83-92).
async function unresolvedExtraHours(draft, session) {
  const pending = await ExtraHoursRequest.exists({
    student: draft.student,
    academicTerm: draft.academicTerm,
    $or: [
      { decision: 'Pending' },
      { decision: 'Approved', settlementStatus: { $nin: ['Paid', 'Deferred to Next Installment', 'Cancelled', 'Refunded'] } },
    ],
  }).session(session);
  return pending ? 'An extra-hours approval or settlement is unresolved.' : null;
}

// Req 81: "blocked while any slot-change request is Pending" (Req 40-42), read from the requests themselves so it
// holds whatever the student's workflow status says.
async function pendingSlotChanges(draft, session) {
  const pending = await SlotChangeRequest.countDocuments({ draft: draft._id, status: SLOT_CHANGE_STATUS.PENDING }).session(session);
  if (pending === 0) return null;
  return pending === 1
    ? 'A slot-change request from the student is still pending.'
    : `${pending} slot-change requests from the student are still pending.`;
}

// Req 81: a mandatory-course removal request (Req 64) the Coordinator hasn't decided is an unresolved approval.
// Approving it (Req 69) takes the course out of unprocessed schedules only, so it has to be decided first.
async function pendingCourseRemovals(draft, session) {
  const requests = await MandatoryCourseRemovalRequest.find({
    student: draft.student,
    status: MandatoryCourseRemovalRequest.STATUSES.PENDING,
  })
    .populate('course', 'code')
    .session(session);
  if (requests.length === 0) return null;
  const codes = requests.map((request) => request.course?.code ?? 'a deleted course').sort();
  return codes.length === 1
    ? `The request to remove mandatory course ${codes[0]} is still pending.`
    : `The requests to remove mandatory courses ${codes.join(', ')} are still pending.`;
}

// What else keeps a ready schedule from being processed: the student's workflow waiting on a slot-change request,
// an approval or a payment choice, a pending slot-change or mandatory-course removal request, or an unresolved
// extra-hours request. Requests that later requirements add get a check here returning a sentence, or null.
const processingBlockers = [
  async (draft, session) => {
    const student = await User.findById(draft.student).select('scheduleStatus').session(session);
    if (!BLOCKING_WORKFLOW_STATUSES.includes(student?.scheduleStatus)) return null;
    // The pending slot-change request that set this status is named by the next check, so it isn't said twice.
    if (student.scheduleStatus === CHANGE_REQUEST_PENDING && (await pendingSlotChanges(draft, session))) return null;
    return `The student's schedule status is "${student.scheduleStatus}". Resolve that first.`;
  },
  pendingSlotChanges,
  pendingCourseRemovals,
  unresolvedExtraHours,
];

async function firstBlockers(checks, draft, session) {
  const found = [];
  for (const check of checks) found.push(await check(draft, session)); // one operation at a time on the session
  return found.filter(Boolean);
}

// Req 117: the student's in-app notification, which opens My schedule. It never blocks the change it describes.
const notifyOfSchedule = (draft, message) => notifyStudent(draft.student, 'schedule', message, 'my-schedule');

const termOf = (term) => (term?.season ? termLabel(term) : 'term');

// Req 80: a complete schedule with no blocking issue goes to the student for review: they can see it (read-only)
// and request slot changes, and it no longer changes here. An unresolved extra-hours request keeps it back too,
// since its courses aren't in the schedule yet.
async function markReady(draftId, staff) {
  let loaded;
  await inTransaction(async (session) => {
    loaded = await loadDraft(draftId, session);
    const { draft, term } = loaded;
    await lockStudent(draft, session);
    if (draft.status !== DRAFT_STATUS.DRAFT) {
      throw new AppError(
        409,
        draft.status === DRAFT_STATUS.READY
          ? "This schedule is already ready for the student's review."
          : 'This schedule is already processed.',
      );
    }
    assertEditable(draft, term);
    const issues = await blockingIssues(draft, session);
    if (issues.length > 0) throw new AppError(409, `This schedule isn't ready for review yet. ${issues.join(' ')}`);
    const blockers = await firstBlockers([unresolvedExtraHours], draft, session);
    if (blockers.length > 0) throw new AppError(409, `This schedule isn't ready for review yet. ${blockers.join(' ')}`);

    draft.status = DRAFT_STATUS.READY;
    draft.history.push({ actor: staff._id, event: DRAFT_STATUS.READY });
    await draft.save({ session });
    await User.updateOne(
      { _id: draft.student },
      { $set: { scheduleStatus: DRAFT_STATUS.READY, blockingStep: 'Student review' } },
      { session },
    );
  });

  await notifyOfSchedule(loaded.draft, `Your ${termOf(loaded.term)} schedule is ready for your review. Open My schedule to see it.`);
}

// Req 81: a schedule that is ready for review, still valid and not waiting on anything is processed (finalized).
// Its version goes up by one and the processing is recorded in the schedule activity history (Req 123) in the
// same transaction. The student can then view and print the final schedule. Processing stays possible after the
// advising deadline: it changes nothing in the schedule, it only finalizes what the student already reviewed, and
// without it a schedule still waiting at the deadline could never be finalized. Changing groups and marking ready
// stay closed after the deadline (assertEditable).
async function processSchedule(draftId, staff) {
  let loaded;
  await inTransaction(async (session) => {
    loaded = await loadDraft(draftId, session);
    const { draft, term } = loaded;
    await lockStudent(draft, session);
    if (draft.status === DRAFT_STATUS.DRAFT) {
      throw new AppError(409, "Mark this schedule ready for the student's review before processing it.");
    }
    if (draft.status === DRAFT_STATUS.PROCESSED) throw new AppError(409, 'This schedule is already processed.');

    const issues = await blockingIssues(draft, session);
    if (issues.length > 0) throw new AppError(409, `This schedule can't be processed yet. ${issues.join(' ')}`);
    const blockers = await firstBlockers(processingBlockers, draft, session);
    if (blockers.length > 0) throw new AppError(409, `This schedule can't be processed yet. ${blockers.join(' ')}`);

    draft.status = DRAFT_STATUS.PROCESSED;
    draft.version = (draft.version ?? 0) + 1;
    draft.history.push({ actor: staff._id, event: DRAFT_STATUS.PROCESSED });
    await draft.save({ session });
    await User.updateOne(
      { _id: draft.student },
      { $set: { scheduleStatus: DRAFT_STATUS.PROCESSED }, $unset: { blockingStep: '' } },
      { session },
    );
    await recordProcessed({ student: draft.student, scheduleVersion: draft.version, staff }, { session });
  });

  await notifyOfSchedule(loaded.draft, `Your ${termOf(loaded.term)} schedule is processed. You can view and print it in My schedule.`);
}

// Req 80 & 81: a schedule that is ready for the student's review goes back to Draft, with a reason, so it can be
// changed again. Without this, a ready schedule that became invalid afterwards (a new result, cancelled extra hours)
// could be neither processed nor edited, since reopening (Req 82) is only for processed schedules. The student no
// longer sees it until it is marked ready again (Req 31), and is told why. A pending slot-change request must be
// decided first: requests are only decided while the schedule is ready (Req 48). Like every other change to the
// schedule, it is closed once the advising deadline has passed.
const MAX_REASON_LENGTH = 500;

async function returnToDraft(draftId, staff, reason) {
  const text = typeof reason === 'string' ? reason.trim() : '';
  if (!text) throw new AppError(400, 'Give a reason for sending the schedule back to draft.');
  if (text.length > MAX_REASON_LENGTH) throw new AppError(400, `Keep the reason to ${MAX_REASON_LENGTH} characters or fewer.`);

  let loaded;
  await inTransaction(async (session) => {
    loaded = await loadDraft(draftId, session);
    const { draft, term } = loaded;
    await lockStudent(draft, session);
    if (draft.status === DRAFT_STATUS.DRAFT) throw new AppError(409, 'This schedule is already a draft.');
    if (draft.status === DRAFT_STATUS.PROCESSED) {
      throw new AppError(409, 'This schedule is processed. Reopen it with a reason instead.');
    }
    if (term?.advisingDeadline && term.advisingDeadline <= new Date()) throw deadlinePassed(term);
    const pendingRequests = await pendingSlotChanges(draft, session);
    if (pendingRequests) {
      throw new AppError(409, `${pendingRequests} Approve or reject ${pendingRequests.startsWith('A ') ? 'it' : 'them'} first.`);
    }

    draft.status = DRAFT_STATUS.DRAFT;
    draft.history.push({ actor: staff._id, event: 'Returned to draft', note: text });
    await draft.save({ session });
    await User.updateOne(
      { _id: draft.student },
      { $set: { scheduleStatus: DRAFT_STATUS.DRAFT, blockingStep: 'Advisor review' } },
      { session },
    );
  });

  // No link: My schedule has nothing to show until the schedule is ready again.
  await notifyStudent(
    loaded.draft.student,
    'schedule',
    `Your ${termOf(loaded.term)} schedule was sent back to your Advisor for changes, so it is hidden until it is ` +
      "ready for your review again. You'll be notified when it is.",
  );
}

module.exports = {
  getCourseSlots,
  setCourseSlot,
  removeCourseSlot,
  setCourseSlotList,
  markReady,
  processSchedule,
  returnToDraft,
  blockingIssues,
};
