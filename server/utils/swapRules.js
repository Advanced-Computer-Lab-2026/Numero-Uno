// Rules for Normal Students' whole-schedule swap requests (Req 35-39).

// The statuses a student sees (Req 38). Expired is derived, not stored: see SwapRequest's status field.
const SWAP_STATUS = Object.freeze({
  OPEN: 'Open',
  COMPLETED: 'Completed',
  WITHDRAWN: 'Withdrawn',
  EXPIRED: 'Expired',
});

// Why a request stopped being open without the requester withdrawing it themselves.
const CLOSED_REASON = Object.freeze({
  // The requester completed someone else's request (Req 37), so the group this one offers is no longer theirs.
  MOVED_BY_ANOTHER_SWAP: 'moved_by_another_swap',
});

// A term has only a handful of groups per major and semester; this just bounds the request body.
const MAX_DESIRED_GROUPS = 20;

module.exports = { SWAP_STATUS, CLOSED_REASON, MAX_DESIRED_GROUPS };
