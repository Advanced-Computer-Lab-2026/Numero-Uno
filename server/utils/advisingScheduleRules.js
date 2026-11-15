// Shared rules for an advising student's schedule draft (Req 75-81).
const AppError = require('./AppError');
const { slotLabel } = require('./offeringRules');

const DRAFT_STATUS = Object.freeze({ DRAFT: 'draft', READY: 'ready_for_review', PROCESSED: 'processed' });

// How each status is shown (Req 6 workflow statuses).
const STATUS_LABELS = Object.freeze({
  draft: 'Draft',
  ready_for_review: 'Ready for Student Review',
  processed: 'Processed',
});

// Req 31: the student sees their schedule only once it is ready for their review, and the processed one.
const VISIBLE_TO_STUDENT = Object.freeze([DRAFT_STATUS.READY, DRAFT_STATUS.PROCESSED]);

// Req 81: while the student's workflow is waiting on one of these (a slot-change request, an approval or a
// payment choice, set by those requirements), the schedule can't be processed.
const BLOCKING_WORKFLOW_STATUSES = Object.freeze(['Change Request Pending', 'Pending Approval', 'Awaiting Payment Choice']);

// Req 76-78: slots change only while the schedule is a draft. Once it is ready for the student's review it
// changes only through an approved slot-change request (Req 48), and a processed one is reopened first (Req 82).
const NOT_EDITABLE = Object.freeze({
  ready_for_review:
    "This schedule is ready for the student's review, so its slots can only change through a slot-change request.",
  processed: 'This schedule is processed. Reopen it before changing its slots.',
});

function assertEditable(draft) {
  if (draft.status !== DRAFT_STATUS.DRAFT) {
    throw new AppError(409, NOT_EDITABLE[draft.status] ?? 'This schedule can no longer be edited.');
  }
}

// The offering id of a draft entry, whether or not `offering` is populated.
const entryOfferingId = (entry) => String(entry.offering?._id ?? entry.offering);

// One lecture, tutorial or lab group as the client sees it, with its seats.
const slotDto = (slot) =>
  slot && {
    id: slot.id,
    type: slot.type,
    groupNumber: slot.groupNumber,
    day: slot.day,
    startTime: slot.startTime,
    endTime: slot.endTime,
    room: slot.room,
    maxCapacity: slot.maxCapacity,
    assignedStudentCount: slot.assignedStudentCount,
    remainingCapacity: slot.maxCapacity - slot.assignedStudentCount,
  };

// "CSEN 301 lecture group 1 (Sunday 08:30-10:00)", for messages about clashes.
const describeSlot = (code, slot) => `${code} ${slotLabel(slot)} (${slot.day} ${slot.startTime}-${slot.endTime})`;

module.exports = {
  DRAFT_STATUS,
  STATUS_LABELS,
  VISIBLE_TO_STUDENT,
  BLOCKING_WORKFLOW_STATUSES,
  assertEditable,
  entryOfferingId,
  slotDto,
  describeSlot,
};
