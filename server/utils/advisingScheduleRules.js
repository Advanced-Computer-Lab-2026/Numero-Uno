// Shared rules for an advising student's schedule (AdvisingDraft, Req 75-81).
const AppError = require('./AppError');
const { slotLabel } = require('./offeringRules');
const { termLabel } = require('./termRules');

// The schedule's workflow statuses (Req 6). Req 80 moves a draft to review, Req 81 processes it.
const DRAFT_STATUS = Object.freeze({ DRAFT: 'Draft', READY: 'Ready for Student Review', PROCESSED: 'Processed' });

// The status keys the course-draft page (Req 62) uses.
const API_STATUS = Object.freeze({
  [DRAFT_STATUS.DRAFT]: 'draft',
  [DRAFT_STATUS.READY]: 'ready_for_review',
  [DRAFT_STATUS.PROCESSED]: 'processed',
});

// Req 81: while the student's workflow is waiting on one of these (a slot-change request, an approval or a
// payment choice, set by those requirements), the schedule can't be processed.
const BLOCKING_WORKFLOW_STATUSES = Object.freeze(['Change Request Pending', 'Pending Approval', 'Awaiting Payment Choice']);

// Req 76-78: slots change only while the schedule is a draft and the term's advising deadline (Req 16) hasn't
// passed, like the draft's courses. Once it is ready for the student's review it changes only through an approved
// slot-change request (Req 48), and a processed one is reopened first (Req 82).
const NOT_EDITABLE = Object.freeze({
  [DRAFT_STATUS.READY]:
    "This schedule is ready for the student's review, so its slots can only change through a slot-change request.",
  [DRAFT_STATUS.PROCESSED]: 'This schedule is processed. Reopen it before changing its slots.',
});

// The same wording as termService.assertBeforeDeadline: "The advising deadline for Winter 2026/2027 has passed."
const deadlinePassed = (term) => new AppError(409, `The advising deadline for ${termLabel(term)} has passed.`);

function assertEditable(draft, term) {
  if (draft.status !== DRAFT_STATUS.DRAFT) {
    throw new AppError(409, NOT_EDITABLE[draft.status] ?? 'This schedule can no longer be edited.');
  }
  if (term?.advisingDeadline && term.advisingDeadline <= new Date()) throw deadlinePassed(term);
}

// One lecture, tutorial or lab group as the client sees it, with its seats.
const slotDto = (slot) =>
  slot && {
    id: String(slot.id ?? slot._id),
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

module.exports = { DRAFT_STATUS, API_STATUS, BLOCKING_WORKFLOW_STATUSES, assertEditable, deadlinePassed, slotDto, describeSlot };
