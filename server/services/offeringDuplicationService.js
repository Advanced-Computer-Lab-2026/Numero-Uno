const mongoose = require('mongoose');
const AcademicTerm = require('../models/AcademicTerm');
const CourseOffering = require('../models/CourseOffering');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const { listInstructors } = require('./courseofferingService');
const { SEASONS, isValidAcademicYear, termLabel } = require('../utils/termRules');
const {
  SLOT_TYPES,
  DAYS,
  MAX_ROOM_LENGTH,
  MAX_CAPACITY,
  MAX_GROUP_NUMBER,
  MAX_INSTRUCTORS,
  isValidTime,
  toMinutes,
  slotsOverlap,
} = require('../utils/offeringRules');
const { findOfferingConflicts } = require('../utils/offeringConflicts');

// Req 24: an Administrator copies the course offerings of a previous term into another existing term.
//
// Copied: the course, its instructors, its eligible major/semester groups, and every lecture, tutorial and lab
// group with its day, times, room and maximum capacity. Each copy is a new unpublished draft with no students,
// so its remaining capacity (always maxCapacity - assignedStudentCount, see CourseOffering) is its full capacity.
//
// Never copied: assigned-student counts, remaining capacity, publication status, and everything kept outside
// the offering (schedule assignments, swap and slot-change requests, activity history). Those records point at
// the source offering's ids, and a copy gets new ids for itself and for each of its slots.
//
// A course that already has an offering in the target term is skipped, never overwritten. Room and instructor
// clashes are reported in the summary, not blocked: the Administrator reviews the drafts before publishing them.
//
// Known limitation, left as is on purpose: a flagged room clash stays until the Administrator moves one of the
// two slots. Until then Req 25 refuses any edit of either clashing slot (assertRoomsFree in courseofferingService),
// and Req 27 publishes the drafts without a warning. Changing that would change how Req 25 and 27 behave.

const isId = (value) => mongoose.isObjectIdOrHexString(value);
const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const isWhole = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;

// MongoDB refuses a transaction on a server that isn't part of a replica set with this code (IllegalOperation),
// before anything is written. Same fallback as the course import (Req 128).
const NO_TRANSACTIONS = 20;
const DUPLICATE_KEY = 11000;

const changedMeanwhile = (target) =>
  new AppError(409, `Offerings in ${termLabel(target)} changed while copying. Try again: offerings already there will be skipped.`);

// "Winter", "Winter and Spring" (the same wording as the offering-season message in courseofferingService).
const listInWords = (items) =>
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

const courseSummary = (course) => (course ? { id: course.id, code: course.code, name: course.name } : null);
const codeOf = (course) => course?.code ?? 'An offering';
const slotName = (slot) => `${slot.type} group ${slot.groupNumber}`;

// Reads only the three known fields. Each problem is a 400 naming what to fix.
function parseInput(body) {
  const input = isPlainObject(body) ? body : {};

  const sourceAcademicYear = typeof input.sourceAcademicYear === 'string' ? input.sourceAcademicYear.trim() : '';
  if (!sourceAcademicYear) throw new AppError(400, 'Choose the source academic year.');
  if (!isValidAcademicYear(sourceAcademicYear)) {
    throw new AppError(400, 'Academic year must be two consecutive years, like 2025/2026.');
  }

  const sourceSeason = typeof input.sourceSeason === 'string' ? input.sourceSeason.trim() : '';
  if (!sourceSeason) throw new AppError(400, 'Choose the source season.');
  if (!SEASONS.includes(sourceSeason)) throw new AppError(400, 'Season must be Winter, Spring or Summer.');

  if (input.targetTerm === undefined || input.targetTerm === null || input.targetTerm === '') {
    throw new AppError(400, 'Choose the target term.');
  }
  // Only a real id string reaches a query, so an object such as { "$ne": null } can't match some other term.
  if (!isId(input.targetTerm)) throw new AppError(400, 'Target term not found.');

  return { sourceAcademicYear, sourceSeason, targetTerm: String(input.targetTerm) };
}

async function findTerms({ sourceAcademicYear, sourceSeason, targetTerm }) {
  const target = await AcademicTerm.findById(targetTerm);
  if (!target) throw new AppError(400, 'Target term not found.');

  const source = await AcademicTerm.findOne({ academicYear: sourceAcademicYear, season: sourceSeason });
  if (!source) throw new AppError(400, `There is no ${sourceSeason} ${sourceAcademicYear} term to copy from.`);

  if (source.id === target.id) {
    throw new AppError(400, 'The source and target terms are the same. Choose a different target term.');
  }
  // "A previous term": terms never overlap (Req 16), so comparing start dates orders them.
  if (source.termStart >= target.termStart) {
    throw new AppError(400, `${termLabel(source)} comes after ${termLabel(target)}. Copy from an earlier term.`);
  }
  return { source, target };
}

// Why this source offering can't be copied into `target`, or null when it can. `taken` holds the ids of the
// courses that already have an offering in the target term.
function skipReason(offering, target, taken) {
  const { course } = offering;
  if (!course) return 'Its catalogue course no longer exists.';
  if (taken.has(course.id)) return `${course.code} already has an offering in ${termLabel(target)}.`;
  // Req 22: a course can only be offered in a term of one of its offering seasons.
  if (!course.seasons?.length) return `${course.code} has no offering season in the catalogue.`;
  if (!course.seasons.includes(target.season)) {
    return `${course.code} is offered in ${listInWords(course.seasons)} only, so it can't be offered in ${termLabel(target)}.`;
  }
  return null;
}

// What breaks the rules an Administrator's own offerings follow (Req 22 and 25, see courseofferingService), or
// null. A source saved before those rules, or seeded directly, might break them, and a copy that broke them
// could not be edited afterwards, so it is skipped with the reason instead. `instructors` are the ones it keeps.
function sourceProblem(offering, instructors) {
  const slots = offering.slots ?? [];
  for (const slot of slots) {
    if (!SLOT_TYPES.includes(slot.type)) return 'a slot has no valid type.';
    const name = slotName(slot);
    if (!DAYS.includes(slot.day)) return `${name} has no valid day.`;
    if (!isValidTime(slot.startTime) || !isValidTime(slot.endTime) || toMinutes(slot.startTime) >= toMinutes(slot.endTime)) {
      return `${name} has invalid times.`;
    }
    if (typeof slot.room !== 'string' || !slot.room.trim()) return `${name} has no room.`;
    if (slot.room.trim().length > MAX_ROOM_LENGTH) return `${name}'s room is longer than ${MAX_ROOM_LENGTH} characters.`;
    if (!isWhole(slot.maxCapacity, 1, MAX_CAPACITY)) return `${name}'s capacity must be a whole number from 1 to ${MAX_CAPACITY}.`;
    if (!isWhole(slot.groupNumber, 1, MAX_GROUP_NUMBER)) {
      return `${name}'s group number must be a whole number from 1 to ${MAX_GROUP_NUMBER}.`;
    }
  }
  // The same clash rule Req 22 and 25 apply between the slots of one offering.
  for (let i = 0; i < slots.length; i += 1) {
    for (let j = i + 1; j < slots.length; j += 1) {
      if (slotsOverlap(slots[i], slots[j])) return `${slotName(slots[i])} clashes with ${slotName(slots[j])} of the same offering.`;
    }
  }
  if (instructors.length > MAX_INSTRUCTORS) return `it has more than ${MAX_INSTRUCTORS} instructors.`;
  const groups = (offering.eligibleGroups ?? []).map((group) => `${group.major}:${group.semester}`);
  if (new Set(groups).size !== groups.length) return 'an eligible major and semester group appears twice.';
  return null;
}

// The copy, field by field. Nothing is spread from the source, so no stored value outside this list (published,
// assigned students, ids, timestamps) can come along. Only called once sourceProblem found nothing wrong.
const copyOf = (offering, target, admin, instructors) =>
  new CourseOffering({
    course: offering.course._id,
    academicTerm: target._id,
    instructors,
    eligibleGroups: (offering.eligibleGroups ?? []).map(({ major, semester }) => ({ major, semester })),
    published: false,
    slots: (offering.slots ?? []).map(({ type, groupNumber, day, startTime, endTime, room, maxCapacity }) => ({
      type,
      groupNumber,
      day,
      startTime,
      endTime,
      room: room.trim(),
      maxCapacity,
      assignedStudentCount: 0,
    })),
    createdBy: admin._id,
  });

// Writes every copy, or none of them, when the database supports transactions. A concurrent duplication or
// offering creation for the same term makes MongoDB re-run `work`, which re-reads what the other one committed.
async function inTransactionIfSupported(work, target) {
  try {
    try {
      return await mongoose.connection.transaction(work);
    } catch (err) {
      if (err?.code !== NO_TRANSACTIONS) throw err;
      return await work(null);
    }
  } catch (err) {
    if (err?.code === DUPLICATE_KEY || err?.code === 112 || err?.errorLabels?.includes?.('TransientTransactionError')) {
      throw changedMeanwhile(target);
    }
    throw err;
  }
}

// Instructors a copy couldn't keep: an account that no longer exists or is no longer an instructor (the same
// rule Req 22 and 25 apply when an Administrator picks instructors, so the copy stays editable). These are notes
// for the Administrator, not clashes.
async function describeDroppedInstructors(dropped, options) {
  if (dropped.length === 0) return [];
  const ids = [...new Set(dropped.flatMap(({ instructorIds }) => instructorIds))];
  const names = new Map((await User.find({ _id: { $in: ids } }, 'fullName', options)).map((user) => [user.id, user.fullName]));
  return dropped.flatMap(({ offering, instructorIds }) =>
    instructorIds.map((id) => ({
      offering: { id: offering.id, code: offering.code },
      instructor: { id, fullName: names.get(id) ?? null },
      message: `${names.get(id) ?? 'A former instructor'} is no longer an instructor, so they were not assigned to the copy of ${offering.code}.`,
    })),
  );
}

async function findConflictsInTarget(target, copiedIds, options) {
  if (copiedIds.size === 0) return [];
  const offerings = await CourseOffering.find({ academicTerm: target._id }, 'course instructors slots', options)
    .populate('course', 'code')
    .populate('instructors', 'fullName');
  const plain = offerings
    .map((offering) => ({
      id: offering.id,
      code: codeOf(offering.course),
      // One entry per person, however many times an older offering lists them.
      instructors: [
        ...new Map(
          (offering.instructors ?? []).filter(Boolean).map((person) => [person.id, { id: person.id, fullName: person.fullName }]),
        ).values(),
      ],
      slots: offering.slots ?? [],
    }))
    .sort((a, b) => a.code.localeCompare(b.code));
  return findOfferingConflicts(plain, copiedIds);
}

// Req 24. `body` is { sourceAcademicYear, sourceSeason, targetTerm }; `admin` is req.user, recorded as the
// creator of every copy. Returns the summary the Administrator sees afterwards.
async function duplicateOfferings(body, admin) {
  const { source, target } = await findTerms(parseInput(body));

  const sourceOfferings = (await CourseOffering.find({ academicTerm: source._id }).populate('course', 'code name seasons')).sort(
    (a, b) => codeOf(a.course).localeCompare(codeOf(b.course)),
  );
  if (sourceOfferings.length === 0) throw new AppError(404, `${termLabel(source)} has no course offerings to copy.`);

  const instructorIds = new Set((await listInstructors()).map((user) => user.id));

  // Re-run from the start if MongoDB retries the transaction, so nothing here outlives one attempt.
  const work = async (session) => {
    const options = session ? { session } : {};
    const taken = new Set(
      (await CourseOffering.find({ academicTerm: target._id }, 'course', options)).map((offering) => String(offering.course)),
    );

    const copies = [];
    const skipped = [];
    const dropped = [];
    for (const offering of sourceOfferings) {
      const skip = (reason) => skipped.push({ sourceOffering: offering.id, course: courseSummary(offering.course), reason });
      const reason = skipReason(offering, target, taken);
      if (reason) {
        skip(reason);
        continue;
      }
      // Each person once, and no empty entries an old record might hold.
      const ids = [...new Set((offering.instructors ?? []).filter(Boolean).map(String))];
      const kept = ids.filter((id) => instructorIds.has(id));
      const problem = sourceProblem(offering, kept);
      if (problem) {
        skip(`${offering.course.code} couldn't be copied: ${problem}`);
        continue;
      }
      const copy = copyOf(offering, target, admin, kept);
      // The model's own rules, as a backstop to sourceProblem.
      const invalid = await copy.validate().then(() => null, (err) => err);
      if (invalid) {
        if (!invalid.errors) throw invalid; // not a validation problem: let it surface as a real error
        const [first] = Object.values(invalid.errors);
        skip(`${offering.course.code} couldn't be copied: ${first?.message ?? invalid.message}`);
        continue;
      }
      const lost = ids.filter((id) => !instructorIds.has(id) && isId(id));
      if (lost.length) dropped.push({ offering: { id: copy.id, code: offering.course.code }, instructorIds: lost });
      copies.push({ copy, course: offering.course });
    }

    if (copies.length) await CourseOffering.insertMany(copies.map(({ copy }) => copy), options);

    // Worked out inside the transaction, so a failure here can't leave copies saved without their summary:
    // either both happen or neither does.
    const copiedIds = new Set(copies.map(({ copy }) => copy.id));
    const conflicts = await findConflictsInTarget(target, copiedIds, options);
    const droppedInstructors = await describeDroppedInstructors(dropped, options);
    return { copies, skipped, conflicts, droppedInstructors };
  };

  const { copies, skipped, conflicts, droppedInstructors } = await inTransactionIfSupported(work, target);

  return {
    source: { id: source.id, label: termLabel(source) },
    target: { id: target.id, label: termLabel(target) },
    copied: copies.map(({ copy, course }) => ({ id: copy.id, course: courseSummary(course), slotCount: copy.slots.length })),
    skipped,
    conflicts,
    droppedInstructors,
  };
}

module.exports = { duplicateOfferings };
