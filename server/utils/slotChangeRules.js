// Rules for Advising Students' slot-change requests (Req 40-42; the Advisor/Coordinator side is Req 43-48).

// The statuses a student sees (Req 41). Approved and Rejected are set by the Advisor or Coordinator (Req 48).
const SLOT_CHANGE_STATUS = Object.freeze({
  PENDING: 'Pending',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  WITHDRAWN: 'Withdrawn',
});

// The student's workflow status (Req 6) while any of their slot-change requests is Pending. It is one of
// advisingScheduleRules' BLOCKING_WORKFLOW_STATUSES, so the schedule can't be processed meanwhile (Req 81).
const CHANGE_REQUEST_PENDING = 'Change Request Pending';

// The student's pendingRequestType (Req 50-52, which Advisors filter by) while a slot-change request is Pending.
const SLOT_CHANGE_REQUEST_TYPE = 'Slot change';

// The preference note is a short message to the Advisor ("group 3 if possible, or any Tuesday tutorial").
const MAX_NOTE_LENGTH = 500;

module.exports = { SLOT_CHANGE_STATUS, CHANGE_REQUEST_PENDING, SLOT_CHANGE_REQUEST_TYPE, MAX_NOTE_LENGTH };
