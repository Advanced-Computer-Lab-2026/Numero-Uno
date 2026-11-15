const mongoose = require('mongoose');
const AdvisingScheduleDraft = require('../models/AdvisingScheduleDraft');
const AppError = require('../utils/AppError');
const { SLOT_TYPES } = require('../utils/offeringRules');
const { timesOverlap } = require('../utils/templateRules');
const User = require('../models/User');
const { termLabel } = require('../utils/termRules');
const {
  DRAFT_STATUS,
  STATUS_LABELS,
  BLOCKING_WORKFLOW_STATUSES,
  assertEditable,
  entryOfferingId,
  slotDto,
  describeSlot,
} = require('../utils/advisingScheduleRules');
const { SLOT_FIELDS, applySlotDeltas } = require('./seatService');
const { getDraft } = require('./advisingScheduleDraftService');
const { recordProcessed } = require('./scheduleActivityService');
const { createNotification } = require('./notificationService');

// Req 75-81 on an advising student's schedule draft (Req 62, Ziad Khaled's draft service): choosing each course's
// lecture, tutorial and lab group, then marking the schedule ready for the student's review and processing it.

const DRAFT_NOT_FOUND = 'Schedule draft not found.';
const COURSE_NOT_IN_DRAFT = 'This course is not in the draft.';

const isId = (value) => mongoose.isObjectIdOrHexString(value);

// Every change to a draft and its seats is one transaction: the seat counts and the draft are saved together or
// not at all. Two edits of the same draft at once are retried by MongoDB one after the other; a draft saved by
// someone else in between (optimistic concurrency) is reported instead of overwritten.
async function inTransaction(work) {
  try {
    await mongoose.connection.transaction(work);
  } catch (error) {
    if (error.name === 'VersionError') throw new AppError(409, 'This schedule changed while saving. Reload and try again.');
    throw error;
  }
}

const DRAFT_POPULATE = {
  path: 'entries.offering',
  select: 'course academicTerm published slots',
  populate: { path: 'course', select: 'code name creditHours' },
};

async function loadDraft(id, session = null) {
  if (!isId(id)) throw new AppError(404, DRAFT_NOT_FOUND);
  const draft = await AdvisingScheduleDraft.findById(id)
    .session(session)
    .populate('academicTerm', 'season academicYear')
    .populate(DRAFT_POPULATE);
  if (!draft) throw new AppError(404, DRAFT_NOT_FOUND);
  return draft;
}

function findEntry(draft, offeringId) {
  const entry = isId(offeringId) && draft.entries.find((item) => entryOfferingId(item) === String(offeringId));
  if (!entry || !entry.offering?.course) throw new AppError(404, COURSE_NOT_IN_DRAFT);
  return entry;
}

// Every slot the draft has chosen, as { code, slot }, leaving out one course's slot of one type (`skip`): the
// slot a new choice would replace.
function chosenSlots(draft, skip = {}) {
  return draft.entries.flatMap((entry) => {
    if (!entry.offering?.course) return [];
    const skipped = entryOfferingId(entry) === skip.offeringId;
    return SLOT_TYPES.filter((type) => entry[SLOT_FIELDS[type]] && !(skipped && type === skip.type))
      .map((type) => entry.offering.slots.id(entry[SLOT_FIELDS[type]]))
      .filter(Boolean)
      .map((slot) => ({ code: entry.offering.course.code, slot }));
  });
}

// A student can't be in two places at once: any overlap with another chosen slot is a clash.
const clashWith = (slot, chosen) => chosen.find((other) => timesOverlap(slot, other.slot));

// Req 75: a course's lecture, tutorial and lab groups, each with its remaining seats, whether it is the chosen
// one, full, or clashing with a slot already chosen for the student (and which).
async function getCourseSlots(id, offeringId) {
  const draft = await loadDraft(id);
  const entry = findEntry(draft, offeringId);
  const { offering } = entry;

  const types = SLOT_TYPES.filter((type) => offering.slots.some((slot) => slot.type === type)).map((type) => {
    const field = SLOT_FIELDS[type];
    const assignedSlotId = entry[field] ? String(entry[field]) : null;
    const others = chosenSlots(draft, { offeringId: offering.id, type });
    const slots = offering.slots
      .filter((slot) => slot.type === type)
      .sort((a, b) => a.groupNumber - b.groupNumber)
      .map((slot) => {
        const assigned = slot.id === assignedSlotId;
        const clash = clashWith(slot, others);
        return {
          ...slotDto(slot),
          assigned,
          full: !assigned && slot.assignedStudentCount >= slot.maxCapacity,
          clash: clash ? describeSlot(clash.code, clash.slot) : null,
        };
      });
    return { type, assignedSlotId, slots };
  });

  return {
    draftId: draft.id,
    status: draft.status,
    course: { code: offering.course.code, name: offering.course.name, creditHours: offering.course.creditHours },
    offering: { id: offering.id, published: offering.published },
    types,
  };
}

// Req 76 & 77: choose a course's lecture, tutorial or lab group, or change it to another one. The new group must
// be of that type in the course's published offering and must not overlap any other chosen slot; it takes one of
// its seats (refused when none is left, so the last seat can't be given twice) and the old group gets its seat
// back. Choosing the group that is already chosen changes nothing.
async function setCourseSlot(id, offeringId, type, slotId, staff) {
  if (!SLOT_TYPES.includes(type)) throw new AppError(400, 'Slot type must be lecture, tutorial or lab.');
  if (!isId(slotId)) throw new AppError(400, 'Choose a group.');

  await inTransaction(async (session) => {
    const draft = await loadDraft(id, session);
    assertEditable(draft);
    const entry = findEntry(draft, offeringId);
    const { offering } = entry;
    const { code } = offering.course;
    if (!offering.published) throw new AppError(409, `The ${code} offering isn't published, so its groups can't be chosen.`);

    const slot = offering.slots.id(slotId);
    if (!slot || slot.type !== type) throw new AppError(400, `Choose one of ${code}'s ${type} groups.`);

    const field = SLOT_FIELDS[type];
    const current = entry[field] ? String(entry[field]) : null;
    if (current === slot.id) return;

    const clash = clashWith(slot, chosenSlots(draft, { offeringId: offering.id, type }));
    if (clash) {
      throw new AppError(409, `${describeSlot(code, slot)} clashes with ${describeSlot(clash.code, clash.slot)}.`);
    }

    const deltas = new Map([[`${offering.id}:${slot.id}`, 1]]);
    if (current) deltas.set(`${offering.id}:${current}`, -1);
    await applySlotDeltas(deltas, session);

    entry[field] = slot._id;
    draft.updatedBy = staff._id;
    await draft.save({ session });
  });

  return getDraft(id);
}

// Req 78: remove a course's chosen lecture, tutorial or lab group; the group gets its seat back.
async function removeCourseSlot(id, offeringId, type, staff) {
  if (!SLOT_TYPES.includes(type)) throw new AppError(400, 'Slot type must be lecture, tutorial or lab.');

  await inTransaction(async (session) => {
    const draft = await loadDraft(id, session);
    assertEditable(draft);
    const entry = findEntry(draft, offeringId);
    const field = SLOT_FIELDS[type];
    if (!entry[field]) throw new AppError(404, `No ${entry.offering.course.code} ${type} group is chosen.`);

    await applySlotDeltas(new Map([[`${entry.offering.id}:${String(entry[field])}`, -1]]), session);

    entry[field] = null;
    draft.updatedBy = staff._id;
    await draft.save({ session });
  });

  return getDraft(id);
}

// ---- Req 80 & 81: ready for the student's review, then processed ----

// The slot problems that keep a schedule from being complete: no courses, a course whose offering is gone or
// unpublished, a slot type the offering has with no group chosen, a chosen group that was deleted, or two chosen
// slots that overlap. Returns sentences, empty when there is nothing to fix.
function slotIssues(draft) {
  if (draft.entries.length === 0) return ['Add at least one course.'];
  const issues = [];
  const chosen = [];
  for (const entry of draft.entries) {
    const { offering } = entry;
    if (!offering?.course) {
      issues.push('A course in this schedule no longer has an offering. Remove it from the draft.');
      continue;
    }
    const { code } = offering.course;
    if (!offering.published) issues.push(`The ${code} offering isn't published.`);
    for (const type of SLOT_TYPES.filter((item) => offering.slots.some((slot) => slot.type === item))) {
      const slotId = entry[SLOT_FIELDS[type]];
      const slot = slotId && offering.slots.id(slotId);
      if (!slotId) issues.push(`Choose a ${type} group for ${code}.`);
      else if (!slot) issues.push(`The chosen ${code} ${type} group no longer exists. Choose another one.`);
      else chosen.push({ code, slot });
    }
  }
  chosen.forEach((a, i) => {
    chosen.slice(i + 1).forEach((b) => {
      if (timesOverlap(a.slot, b.slot)) issues.push(`${describeSlot(a.code, a.slot)} clashes with ${describeSlot(b.code, b.slot)}.`);
    });
  });
  return issues;
}

// Every check a schedule must pass before review and before processing (Req 79: blocking validation issues).
// Each returns a list of sentences. Further checks (prerequisites, credit hours and approved extra hours,
// mandatory courses) join this list when Req 79 adds them.
const reviewChecks = [slotIssues];

async function blockingIssues(draft, session) {
  return (await Promise.all(reviewChecks.map((check) => check(draft, session)))).flat();
}

// What keeps a ready schedule from being processed beyond its own issues: the student's workflow waiting on a
// slot-change request, an approval or a payment choice. Requests that later requirements add (pending
// slot-change requests, unresolved extra-hours requests, pending mandatory-course removals) add a check here
// returning a sentence, or null when nothing is pending.
const processingBlockers = [
  async (draft, session) => {
    const student = await User.findById(draft.student).select('scheduleStatus').session(session);
    return BLOCKING_WORKFLOW_STATUSES.includes(student?.scheduleStatus)
      ? `The student's schedule status is "${student.scheduleStatus}". Resolve that first.`
      : null;
  },
];

// In-app notifications (Req 5) never block the change they describe.
const notifyStudent = (draft, message) =>
  createNotification({ recipient: draft.student, message, type: 'schedule' }).catch((error) =>
    console.error('Could not notify the student of a schedule change:', error),
  );

const termOf = (draft) => (draft.academicTerm?.season ? termLabel(draft.academicTerm) : 'term');

// Req 80: a complete draft with no blocking issue becomes ready for the student's review. The student can then see
// it (read-only) and request slot changes; its slots no longer change here.
async function markReady(id, staff) {
  let draft;
  await inTransaction(async (session) => {
    draft = await loadDraft(id, session);
    if (draft.status !== DRAFT_STATUS.DRAFT) {
      throw new AppError(
        409,
        draft.status === DRAFT_STATUS.READY
          ? "This schedule is already ready for the student's review."
          : 'This schedule is already processed.',
      );
    }
    const issues = await blockingIssues(draft, session);
    if (issues.length > 0) throw new AppError(409, `This schedule isn't ready for review yet. ${issues.join(' ')}`);

    draft.set({ status: DRAFT_STATUS.READY, readyAt: new Date(), readyBy: staff._id, updatedBy: staff._id });
    await draft.save({ session });
    await User.updateOne(
      { _id: draft.student },
      { $set: { scheduleStatus: STATUS_LABELS.ready_for_review, blockingStep: 'Student review' } },
      { session },
    );
  });

  await notifyStudent(draft, `Your ${termOf(draft)} schedule is ready for your review. Open My schedule to see it.`);
  return getDraft(id);
}

// Req 81: a schedule that is ready for review, still valid and not waiting on anything is processed (finalized).
// Its version goes up by one, and the processing is recorded in the schedule activity history (Req 123) in the
// same transaction. The student can then view and print the final schedule.
async function processSchedule(id, staff) {
  let draft;
  await inTransaction(async (session) => {
    draft = await loadDraft(id, session);
    if (draft.status === DRAFT_STATUS.DRAFT) {
      throw new AppError(409, "Mark this schedule ready for the student's review before processing it.");
    }
    if (draft.status === DRAFT_STATUS.PROCESSED) throw new AppError(409, 'This schedule is already processed.');

    const issues = await blockingIssues(draft, session);
    if (issues.length > 0) throw new AppError(409, `This schedule can't be processed yet. ${issues.join(' ')}`);
    const blockers = (await Promise.all(processingBlockers.map((check) => check(draft, session)))).filter(Boolean);
    if (blockers.length > 0) throw new AppError(409, `This schedule can't be processed yet. ${blockers.join(' ')}`);

    draft.set({
      status: DRAFT_STATUS.PROCESSED,
      version: draft.version + 1,
      processedAt: new Date(),
      processedBy: staff._id,
      updatedBy: staff._id,
    });
    await draft.save({ session });
    await User.updateOne(
      { _id: draft.student },
      { $set: { scheduleStatus: STATUS_LABELS.processed }, $unset: { blockingStep: '' } },
      { session },
    );
    await recordProcessed({ student: draft.student, scheduleVersion: draft.version, staff }, { session });
  });

  await notifyStudent(draft, `Your ${termOf(draft)} schedule is processed. You can view and print it in My schedule.`);
  return getDraft(id);
}

module.exports = { getCourseSlots, setCourseSlot, removeCourseSlot, markReady, processSchedule, blockingIssues };
