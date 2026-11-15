// Shared rules for an advising student's schedule draft (Req 75-81).
const { slotLabel } = require('./offeringRules');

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

module.exports = { entryOfferingId, slotDto, describeSlot };
