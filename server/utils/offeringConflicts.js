const { isValidTime, toMinutes } = require('./offeringRules');

// Req 24: the room and instructor clashes in one academic term, worked out from plain data (no database), so a
// duplication can report them after copying. A clash is reported, never fixed: the copies stay unpublished
// drafts until the Administrator reviews them.
//
// `offerings` is every offering in the term, as [{ id, code, instructors: [{ id, fullName }], slots }], and
// `copiedIds` is a Set of the ids just copied. Only clashes that involve at least one copy are reported, so a
// clash the term already had is not blamed on the duplication.

// Only slots with a day and valid times can be compared. A stored slot missing them (old or seeded data) is left
// out instead of failing the whole summary; the room check also needs a room.
const hasTimes = (slot) =>
  Boolean(slot) && typeof slot.day === 'string' && isValidTime(slot.startTime) && isValidTime(slot.endTime);
const hasRoom = (slot) => hasTimes(slot) && typeof slot.room === 'string' && slot.room.trim() !== '';

// Same day, overlapping times. Back-to-back slots (one ends at 10:00, the next starts at 10:00) don't overlap.
const overlaps = (a, b) =>
  a.day === b.day && toMinutes(a.startTime) < toMinutes(b.endTime) && toMinutes(b.startTime) < toMinutes(a.endTime);

// Rooms are compared the way Req 25 compares them: "c7.01 " and "C7.01" are the same room.
const roomKey = (room) => room.trim().toLowerCase();

// "CSEN 301 lecture group 1 (Sunday 08:30–10:00)"
const describe = (offering, slot) =>
  `${offering.code} ${slot.type} group ${slot.groupNumber} (${slot.day} ${slot.startTime}–${slot.endTime})`;

const involvesCopy = (a, b, copiedIds) => copiedIds.has(a.id) || copiedIds.has(b.id);

const refs = (...offerings) =>
  [...new Map(offerings.map((offering) => [offering.id, { id: offering.id, code: offering.code }])).values()];

// One entry per pair of slots that share a room at overlapping times.
function findRoomConflicts(offerings, copiedIds) {
  const byDayAndRoom = new Map();
  for (const offering of offerings) {
    for (const slot of (offering.slots ?? []).filter(hasRoom)) {
      const key = `${slot.day}|${roomKey(slot.room)}`;
      if (!byDayAndRoom.has(key)) byDayAndRoom.set(key, []);
      byDayAndRoom.get(key).push({ offering, slot });
    }
  }

  const conflicts = [];
  for (const entries of byDayAndRoom.values()) {
    for (let i = 0; i < entries.length; i += 1) {
      for (let j = i + 1; j < entries.length; j += 1) {
        const a = entries[i];
        const b = entries[j];
        if (!involvesCopy(a.offering, b.offering, copiedIds) || !overlaps(a.slot, b.slot)) continue;
        const room = a.slot.room.trim();
        conflicts.push({
          type: 'room',
          room,
          offerings: refs(a.offering, b.offering),
          message: `Room ${room} is double-booked: ${describe(a.offering, a.slot)} overlaps ${describe(b.offering, b.slot)}.`,
        });
      }
    }
  }
  return conflicts;
}

// One entry per instructor and pair of their offerings that meet at the same time. Instructors are assigned to
// a whole offering (Req 22), not to single groups, and an offering often runs several tutorial or lab groups at
// once, taught by different people. So, like the clash rule Req 22 and 25 use inside one offering (slotsOverlap
// in offeringRules), two slots only clash for an instructor when at least one of them is a lecture. The first
// clashing pair of slots is named as the example.
const clashForInstructor = (a, b) => overlaps(a, b) && (a.type === 'lecture' || b.type === 'lecture');

function findInstructorConflicts(offerings, copiedIds) {
  const byInstructor = new Map();
  for (const offering of offerings) {
    for (const instructor of offering.instructors ?? []) {
      if (!byInstructor.has(instructor.id)) byInstructor.set(instructor.id, { instructor, offerings: [] });
      const theirs = byInstructor.get(instructor.id).offerings;
      // Someone listed twice on one offering still teaches it once.
      if (!theirs.includes(offering)) theirs.push(offering);
    }
  }

  const conflicts = [];
  for (const { instructor, offerings: theirs } of byInstructor.values()) {
    for (let i = 0; i < theirs.length; i += 1) {
      for (let j = i + 1; j < theirs.length; j += 1) {
        const a = theirs[i];
        const b = theirs[j];
        // An offering never clashes with itself.
        if (a.id === b.id || !involvesCopy(a, b, copiedIds)) continue;
        const slotsB = (b.slots ?? []).filter(hasTimes);
        const clash = (a.slots ?? [])
          .filter(hasTimes)
          .flatMap((slotA) => slotsB.filter((slotB) => clashForInstructor(slotA, slotB)).map((slotB) => [slotA, slotB]))[0];
        if (!clash) continue;
        conflicts.push({
          type: 'instructor',
          instructor: { id: instructor.id, fullName: instructor.fullName },
          offerings: refs(a, b),
          message: `${instructor.fullName} teaches both ${a.code} and ${b.code} at the same time: ${describe(a, clash[0])} overlaps ${describe(b, clash[1])}.`,
        });
      }
    }
  }
  return conflicts;
}

const findOfferingConflicts = (offerings, copiedIds) => [
  ...findRoomConflicts(offerings, copiedIds),
  ...findInstructorConflicts(offerings, copiedIds),
];

module.exports = { findOfferingConflicts, findRoomConflicts, findInstructorConflicts };
