// Rules for a course offering and its slots (Req 22-27). Mirrored in client/src/utils/offeringRules.js so the
// forms can explain problems before a request is sent; the server still enforces them.
const SLOT_TYPES = Object.freeze(['lecture', 'tutorial', 'lab']);
const DAYS = Object.freeze(['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday']);
const MAX_ROOM_LENGTH = 30;
const MAX_CAPACITY = 1000;
const MAX_GROUP_NUMBER = 99;
const MAX_INSTRUCTORS = 10;

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

const isValidTime = (value) => typeof value === 'string' && TIME.test(value);

// "08:30" -> 510 (minutes since midnight), so times compare as numbers.
const toMinutes = (value) => {
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
};

// Two slots can only clash when they are on the same day and their time ranges overlap.
//
// Lectures clash with every overlapping slot, regardless of group or room.
//
// Tutorials/labs only clash when they overlap in the same room.
// Different groups are allowed to have overlapping tutorials/labs when they use
// different rooms.
//
// Back-to-back slots do not clash.
const slotsOverlap = (a, b) => {
  if (a.day !== b.day) {
    return false;
  }

  const overlaps =
    toMinutes(a.startTime) < toMinutes(b.endTime) &&
    toMinutes(b.startTime) < toMinutes(a.endTime);

  if (!overlaps) {
    return false;
  }

  // A lecture occupies the whole course-offering time slot.
  if (a.type === 'lecture' || b.type === 'lecture') {
    return true;
  }

  // Tutorials/labs only conflict when sharing the same room.
  return a.room.trim().toLowerCase() === b.room.trim().toLowerCase();
};
const SLOT_TYPE_LABELS = { lecture: 'lecture', tutorial: 'tutorial', lab: 'lab' };
const slotLabel = (slot) => `${SLOT_TYPE_LABELS[slot.type]} group ${slot.groupNumber}`;

const remainingCapacity = (slot) => slot.maxCapacity - slot.assignedStudentCount;

module.exports = {
  SLOT_TYPES,
  DAYS,
  MAX_ROOM_LENGTH,
  MAX_CAPACITY,
  MAX_GROUP_NUMBER,
  MAX_INSTRUCTORS,
  isValidTime,
  toMinutes,
  slotsOverlap,
  slotLabel,
  remainingCapacity,
};
