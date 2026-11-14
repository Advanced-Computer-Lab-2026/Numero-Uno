const mongoose = require('mongoose');
const CourseOffering = require('../models/CourseOffering');
const Course = require('../models/Course');
const AcademicTerm = require('../models/AcademicTerm');
const ScheduleTemplate = require('../models/ScheduleTemplate');
const ScheduleAssignment = require('../models/ScheduleAssignment');
const User = require('../models/User');
const AppError = require('../utils/AppError');

const { ROLES } = require('../constants/roles');
const {
  SLOT_TYPES,
  DAYS,
  MAX_ROOM_LENGTH,
  MAX_CAPACITY,
  MAX_GROUP_NUMBER,
  MAX_INSTRUCTORS,
  isValidTime,
  toMinutes,
} = require('../utils/offeringRules');

const {
  MAJORS,
  MIN_SEMESTER,
  MAX_SEMESTER,
} = require('../utils/courseRules');
const { termLabel } = require('../utils/termRules');

// Every problem is an AppError, so the administrator sees the reason instead of a generic 500:
// 400 = invalid input, 404 = no such offering or slot (or a malformed id), 409 = conflicts with existing data.
const OFFERING_NOT_FOUND = 'Course offering not found.';
const SLOT_NOT_FOUND = 'Slot not found.';

const isId = (value) => mongoose.isObjectIdOrHexString(value);
const assertObject = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AppError(400, 'Request body must be an object.');
};

// "CSEN 202", "CSEN 202 and CSEN 301", "CSEN 202, CSEN 301 and DMET 502"
const listInWords = (items) =>
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

const templateName = (template) => `${template.major} semester ${template.semester} group ${template.studyGroup}`;
const slotName = (slot) => `${slot.type} group ${slot.groupNumber} on ${slot.day} ${slot.startTime}-${slot.endTime}`;

async function findOffering(id) {
  if (!isId(id)) throw new AppError(404, OFFERING_NOT_FOUND);
  const offering = await CourseOffering.findById(id);
  if (!offering) throw new AppError(404, OFFERING_NOT_FOUND);
  return offering;
}

function findSlot(offering, slotId) {
  const slot = isId(slotId) ? offering.slots.id(slotId) : null;
  if (!slot) throw new AppError(404, SLOT_NOT_FOUND);
  return slot;
}

// Course and term sent in a request body: a missing or unknown one is a 400 naming what is wrong.
async function findCourse(id) {
  const course = isId(id) ? await Course.findById(id) : null;
  if (!course) throw new AppError(400, 'Course not found.');
  return course;
}

async function findTerm(id) {
  const term = isId(id) ? await AcademicTerm.findById(id) : null;
  if (!term) throw new AppError(400, 'Academic term not found.');
  return term;
}

// Req 22 + Req 18: a course can only be offered in a term of one of its offering seasons.
function assertOfferedInSeason(course, term) {
  if (!course.seasons.includes(term.season)) {
    throw new AppError(
      400,
      `${course.code} is offered in ${listInWords(course.seasons)} only, so it can't be offered in ${termLabel(term)}.`,
    );
  }
}

// Schedule templates (Req 28) point at offerings and their slots, so those can't change under them.
// `fix` gets "that template" or "those templates" and returns the sentence telling the admin what to do.
async function assertNotUsedByTemplates(filter, what, fix) {
  const templates = await ScheduleTemplate.find(filter).select('major semester studyGroup').sort({ major: 1, semester: 1, studyGroup: 1 });
  if (templates.length > 0) {
    const one = templates.length === 1;
    throw new AppError(
      409,
      `${what} is used by the schedule ${one ? 'template' : 'templates'} ${listInWords(templates.map(templateName))}. ${fix(
        one ? 'that template' : 'those templates',
      )}`,
    );
  }
}

// Req 25: a room can't host two slots of different offerings at overlapping times in the same term.
// `ignoreOfferingId` is the offering the slots belong to (its own slots are checked by checkSlotConflict).
async function assertRoomsFree(termId, slots, ignoreOfferingId) {
  if (slots.length === 0) return;
  const others = await CourseOffering.find({ academicTerm: termId, _id: { $ne: ignoreOfferingId } })
    .select('course slots')
    .populate('course', 'code');
  for (const slot of slots) {
    for (const other of others) {
      const clash = other.slots.find(
        (s) =>
          s.day === slot.day &&
          s.room.trim().toLowerCase() === slot.room.trim().toLowerCase() &&
          toMinutes(slot.startTime) < toMinutes(s.endTime) &&
          toMinutes(s.startTime) < toMinutes(slot.endTime),
      );
      if (clash) {
        throw new AppError(409, `Room ${slot.room.trim()} is already used by ${other.course?.code ?? 'another course'} ${slotName(clash)}.`);
      }
    }
  }
}

// Req 25: changing an offering must not invalidate schedules that already reference its groups.
async function assertTemplatesRemainValid(changed) {
  await require('./advisingDraftService').assertOfferingChange(changed);
  const templates = await ScheduleTemplate.find({ 'entries.offering': changed._id });
  if (!templates.length) return;
  const ids = templates.flatMap((template) => template.entries.map((entry) => entry.offering));
  const offerings = await CourseOffering.find({ _id: { $in: ids } }).populate('course', 'code');
  const byId = new Map(offerings.map((item) => [item.id, item]));
  const candidate = byId.get(changed.id);
  candidate.slots = changed.slots;
  candidate.eligibleGroups = changed.eligibleGroups;
  const fields = { lecture: 'lectureSlot', tutorial: 'tutorialSlot', lab: 'labSlot' };
  for (const template of templates) {
    const selected = [];
    for (const entry of template.entries) {
      const offering = byId.get(String(entry.offering));
      if (!offering) throw new AppError(409, 'A referenced course offering is missing. Repair the template first.');
      if (offering.id === changed.id && !offering.eligibleGroups.some((group) => group.major === template.major && group.semester === template.semester)) {
        throw new AppError(409, `This change would exclude ${templateName(template)}. Reassign or update that template first.`);
      }
      for (const [type, field] of Object.entries(fields)) {
        const hasType = offering.slots.some((slot) => slot.type === type);
        const slot = entry[field] ? offering.slots.id(entry[field]) : null;
        if ((hasType && !slot) || (entry[field] && (!slot || slot.type !== type))) {
          throw new AppError(409, `This change would invalidate the ${type} selection in ${templateName(template)}. Update that template first.`);
        }
        if (slot) selected.push({ slot, code: offering.course?.code ?? 'A course' });
      }
    }
    for (let i = 0; i < selected.length; i += 1) {
      for (let j = i + 1; j < selected.length; j += 1) {
        const a = selected[i];
        const b = selected[j];
        if (a.slot.day === b.slot.day && toMinutes(a.slot.startTime) < toMinutes(b.slot.endTime) && toMinutes(b.slot.startTime) < toMinutes(a.slot.endTime)) {
          throw new AppError(409, `This change would clash ${a.code} with ${b.code} in ${templateName(template)}.`);
        }
      }
    }
  }
}

const createCourseOffering = async (data, user) => {
  assertObject(data);
  const {
    course,
    academicTerm,
    instructors = [],
    eligibleGroups,
    slots = [],
  } = data;

  if (!course || !academicTerm) {
    throw new AppError(400, 'Course and academic term are required.');
  }

  if (!Array.isArray(eligibleGroups) || eligibleGroups.length === 0) {
    throw new AppError(400, 'At least one eligible group is required.');
  }

  const existingCourse = await findCourse(course);
  const existingTerm = await findTerm(academicTerm);
  assertOfferedInSeason(existingCourse, existingTerm);

  await validateInstructors(instructors);

  validateEligibleGroups(eligibleGroups);
  validateSlots(slots);
  slots.forEach((slot, index) => checkSlotConflict(slots.slice(0, index), slot));

  const existingOffering = await CourseOffering.findOne({
    course: existingCourse._id,
    academicTerm: existingTerm._id,
  });

  if (existingOffering) {
    throw new AppError(409, `${existingCourse.code} already has an offering in ${termLabel(existingTerm)}.`);
  }

  await assertRoomsFree(existingTerm._id, slots, null);

  try {
    return await CourseOffering.create({
      course: existingCourse._id,
      academicTerm: existingTerm._id,
      instructors,
      eligibleGroups,
      published: false,
      slots: slots.map(({ type, groupNumber, day, startTime, endTime, room, maxCapacity }) =>
        ({ type, groupNumber, day, startTime, endTime, room: room.trim(), maxCapacity, assignedStudentCount: 0 })),
      createdBy: user.id,
    });
  } catch (err) {
    // Two requests for the same course and term at the same moment: the unique index stops the second.
    if (err.code === 11000) throw new AppError(409, `${existingCourse.code} already has an offering in ${termLabel(existingTerm)}.`);
    throw err;
  }
};


const listOfferings = async (query, user) => {
  const filter = {};

  if (query.term) {
    if (!isId(query.term)) throw new AppError(400, 'Choose a valid academic term.');
    filter.academicTerm = query.term;
  }

  if (user.role !== ROLES.ADMINISTRATOR) {
    filter.published = true;
  }

  return CourseOffering.find(filter)
    .populate('course')
    .populate('academicTerm')
    .populate('instructors');
};


const getOffering = async (id, user) => {
  if (!isId(id)) throw new AppError(404, OFFERING_NOT_FOUND);
  const offering = await CourseOffering.findById(id)
    .populate('course')
    .populate('academicTerm')
    .populate('instructors');

  // An unpublished offering is hidden from everyone but administrators, so it looks the same as a missing one.
  if (!offering || (!offering.published && user.role !== ROLES.ADMINISTRATOR)) {
    throw new AppError(404, OFFERING_NOT_FOUND);
  }

  return offering;
};


const updateCourseOffering = async (id, data) => {
  assertObject(data);
  const offering = await findOffering(id);

  const courseChanges = data.course && String(data.course) !== String(offering.course);
  const termChanges = data.academicTerm && String(data.academicTerm) !== String(offering.academicTerm);

  if (courseChanges || termChanges) {
    await assertNotUsedByTemplates(
      { 'entries.offering': offering._id },
      'This offering',
      (templates) => `Remove it from ${templates} before changing its course or term.`,
    );
    const course = courseChanges ? await findCourse(data.course) : await Course.findById(offering.course);
    const term = termChanges ? await findTerm(data.academicTerm) : await AcademicTerm.findById(offering.academicTerm);
    assertOfferedInSeason(course, term);
    const duplicate = await CourseOffering.findOne({ course: course._id, academicTerm: term._id, _id: { $ne: offering._id } });
    if (duplicate) throw new AppError(409, `${course.code} already has an offering in ${termLabel(term)}.`);
    if (termChanges) await assertRoomsFree(term._id, offering.slots, offering._id);
    offering.course = course._id;
    offering.academicTerm = term._id;
  }

  if (data.instructors) {
    await validateInstructors(data.instructors);
    offering.instructors = data.instructors;
  }

  if (data.eligibleGroups) {
    if (!Array.isArray(data.eligibleGroups) || data.eligibleGroups.length === 0) {
      throw new AppError(400, 'At least one eligible group is required.');
    }
    validateEligibleGroups(data.eligibleGroups);
    offering.eligibleGroups = data.eligibleGroups;
  }

  await assertTemplatesRemainValid(offering);

  try {
    await offering.save();
  } catch (err) {
    if (err.code === 11000) throw new AppError(409, 'This course already has an offering in that academic term.');
    throw err;
  }

  return offering;
};


const addSlot = async (id, data) => {
  const offering = await findOffering(id);

  validateSlot(data);

  const slot = {
    type: data.type,
    groupNumber: data.groupNumber,
    day: data.day,
    startTime: data.startTime,
    endTime: data.endTime,
    room: data.room.trim(),
    maxCapacity: data.maxCapacity,
    assignedStudentCount: 0,
  };

  checkSlotConflict(offering.slots, slot);
  await assertRoomsFree(offering.academicTerm, [slot], offering._id);

  offering.slots.push(slot);

  await assertTemplatesRemainValid(offering);

  await offering.save();

  return offering;
};


const updateSlot = async (id, slotId, data) => {
  assertObject(data);
  const offering = await findOffering(id);
  const slot = findSlot(offering, slotId);

  if (data.assignedStudentCount !== undefined) {
    throw new AppError(400, 'The assigned-student count is updated by the system and cannot be changed here.');
  }
  if (data.remainingCapacity !== undefined) throw new AppError(400, 'Remaining capacity is calculated by the system.');

  const updatedSlot = {
    type: data.type ?? slot.type,
    groupNumber: data.groupNumber ?? slot.groupNumber,
    day: data.day ?? slot.day,
    startTime: data.startTime ?? slot.startTime,
    endTime: data.endTime ?? slot.endTime,
    room: data.room ?? slot.room,
    maxCapacity: data.maxCapacity ?? slot.maxCapacity,
    assignedStudentCount: slot.assignedStudentCount,
  };

  validateSlot({ ...updatedSlot, assignedStudentCount: undefined });

  // Req 25: capacity can't go below the students already assigned to the slot.
  if (updatedSlot.maxCapacity < slot.assignedStudentCount) {
    throw new AppError(
      409,
      `Capacity can't be below the ${slot.assignedStudentCount} student${slot.assignedStudentCount === 1 ? '' : 's'} already assigned to this slot.`,
    );
  }

  const otherSlots = offering.slots.filter(
    (currentSlot) => currentSlot._id.toString() !== slot._id.toString(),
  );

  updatedSlot.room = updatedSlot.room.trim();
  checkSlotConflict(otherSlots, updatedSlot);
  await assertRoomsFree(offering.academicTerm, [updatedSlot], offering._id);

  Object.assign(slot, {
    type: updatedSlot.type,
    groupNumber: updatedSlot.groupNumber,
    day: updatedSlot.day,
    startTime: updatedSlot.startTime,
    endTime: updatedSlot.endTime,
    room: updatedSlot.room,
    maxCapacity: updatedSlot.maxCapacity,
  });

  await assertTemplatesRemainValid(offering);

  await offering.save();

  return offering;
};


// Req 26: an offering can't be deleted while students are assigned to it or a schedule template uses it.
const deleteCourseOffering = async (id) => {
  const offering = await findOffering(id);
  if (await require('../models/AdvisingDraft').exists({ 'courses.offering': offering._id })) throw new AppError(409, 'Remove this offering from advising drafts before deleting it.');

  const hasAssignedStudents = offering.slots.some(
    (slot) => slot.assignedStudentCount > 0,
  );

  if (hasAssignedStudents) {
    throw new AppError(409, "This offering can't be deleted while students are assigned to its slots. Move or remove them first.");
  }

  await assertNotUsedByTemplates(
    { 'entries.offering': offering._id },
    'This offering',
    (templates) => `Remove it from ${templates} first.`,
  );

  await CourseOffering.findByIdAndDelete(offering._id);

  return offering;
};


const deleteSlot = async (id, slotId) => {
  const offering = await findOffering(id);
  const slot = findSlot(offering, slotId);

  if (slot.assignedStudentCount > 0) {
    throw new AppError(409, "This slot can't be deleted while students are assigned to it. Move or remove them first.");
  }

  await assertNotUsedByTemplates(
    { $or: [{ 'entries.lectureSlot': slot._id }, { 'entries.tutorialSlot': slot._id }, { 'entries.labSlot': slot._id }] },
    'This slot',
    (templates) => `Choose another slot in ${templates} first.`,
  );

  slot.deleteOne();

  await offering.save();

  return offering;
};


// Req 27: publish or unpublish one offering, or every offering of a term. Unpublishing is refused when a
// published schedule template uses the offering, because that would invalidate the schedules built from it
// (Req 30); when the whole term is unpublished, nothing changes if any offering is blocked.
const setPublication = async (data) => {
  assertObject(data);
  const {
    academicTerm,
    published,
    offering,
  } = data;

  if (!academicTerm || !isId(academicTerm)) {
    throw new AppError(400, 'Academic term is required.');
  }

  if (typeof published !== 'boolean') {
    throw new AppError(400, 'Published must be true or false.');
  }

  const filter = {
    academicTerm,
  };

  if (offering) {
    if (!isId(offering)) throw new AppError(404, OFFERING_NOT_FOUND);
    filter._id = offering;
  }

  const offerings = await CourseOffering.find(filter).populate('course', 'code');

  if (offerings.length === 0) {
    throw new AppError(404, offering ? OFFERING_NOT_FOUND : 'This term has no course offerings yet.');
  }

  if (!published) {
    if (offerings.some((item) => item.slots.some((slot) => slot.assignedStudentCount > 0))) {
      throw new AppError(409, 'Cannot unpublish offerings with assigned students. Move or remove their schedules first.');
    }
    const ids = offerings.map((o) => o._id);
    if (await require('../models/AdvisingDraft').exists({ 'courses.offering': { $in: ids } })) {
      throw new AppError(409, 'Cannot unpublish offerings used by an active advising schedule.');
    }
    const templates = await ScheduleTemplate.find({ published: true, 'entries.offering': { $in: ids } })
      .select('major semester studyGroup entries.offering')
      .sort({ major: 1, semester: 1, studyGroup: 1 });
    if (templates.length > 0) {
      const used = new Set(templates.flatMap((t) => t.entries.map((e) => String(e.offering))));
      const codes = offerings.filter((o) => used.has(String(o._id))).map((o) => o.course?.code ?? 'An offering');
      const oneCourse = codes.length === 1;
      const oneTemplate = templates.length === 1;
      throw new AppError(
        409,
        `Can't unpublish: ${listInWords(codes)} ${oneCourse ? 'is' : 'are'} used by the published schedule ${
          oneTemplate ? 'template' : 'templates'
        } ${listInWords(templates.map(templateName))}. Unpublish ${oneTemplate ? 'that template' : 'those templates'} first.`,
      );
    }
    const draftTemplates = await ScheduleTemplate.find({ 'entries.offering': { $in: ids } }).distinct('_id');
    if (await ScheduleAssignment.exists({ template: { $in: draftTemplates } })) {
      throw new AppError(409, 'Cannot unpublish offerings used by assigned schedules. Reassign the students first.');
    }
  }

  await CourseOffering.updateMany(
    { _id: { $in: offerings.map((item) => item._id) }, academicTerm },
    { $set: { published } },
  );

  return CourseOffering.find(filter)
    .populate('course')
    .populate('academicTerm')
    .populate('instructors');
};


const listInstructors = async () => {
  return User.find({
    role: getInstructorRoles(),
  }).select('_id fullName email role');
};


async function validateInstructors(instructors) {
  if (!Array.isArray(instructors)) {
    throw new AppError(400, 'Instructors must be a list.');
  }

  if (instructors.length === 0) {
    return;
  }
  if (instructors.length > MAX_INSTRUCTORS) throw new AppError(400, `Choose no more than ${MAX_INSTRUCTORS} instructors.`);

  if (!instructors.every(isId)) {
    throw new AppError(400, 'One or more instructors were not found or are not valid instructors.');
  }

  const users = await User.find({
    _id: { $in: instructors },
    role: { $in: getInstructorRoles() },
  });

  if (users.length !== new Set(instructors.map(String)).size) {
    throw new AppError(400, 'One or more instructors were not found or are not valid instructors.');
  }
}


function getInstructorRoles() {
  return [
    ROLES.ADVISOR,
    ROLES.COORDINATOR,
    ROLES.ADMINISTRATOR,
  ];
}


function validateEligibleGroups(groups) {
  const seen = new Set();
  for (const group of groups) {
    if (!group || !MAJORS.includes(group.major)) {
      throw new AppError(400, 'Each eligible group needs a major: CS or DMET.');
    }

    if (
      !Number.isInteger(group.semester) ||
      group.semester < MIN_SEMESTER ||
      group.semester > MAX_SEMESTER
    ) {
      throw new AppError(400, `Semester must be a whole number from ${MIN_SEMESTER} to ${MAX_SEMESTER}.`);
    }
    const key = `${group.major}:${group.semester}`;
    if (seen.has(key)) throw new AppError(400, 'Each eligible major and semester group must appear only once.');
    seen.add(key);
  }
}


function validateSlots(slots) {
  if (!Array.isArray(slots)) {
    throw new AppError(400, 'Slots must be a list.');
  }

  for (const slot of slots) {
    validateSlot(slot);
  }
}


function validateSlot(slot) {
  if (!slot || typeof slot !== 'object') {
    throw new AppError(400, 'Each slot needs a type, group number, day, times, room and capacity.');
  }

  if (!SLOT_TYPES.includes(slot.type)) {
    throw new AppError(400, 'Slot type must be lecture, tutorial or lab.');
  }

  if (
    !Number.isInteger(slot.groupNumber) ||
    slot.groupNumber < 1 || slot.groupNumber > MAX_GROUP_NUMBER
  ) {
    throw new AppError(400, `Group number must be a whole number from 1 to ${MAX_GROUP_NUMBER}.`);
  }

  if (!DAYS.includes(slot.day)) {
    throw new AppError(400, `Day must be one of ${DAYS.join(', ')}.`);
  }

  if (!isValidTime(slot.startTime) || !isValidTime(slot.endTime)) {
    throw new AppError(400, 'Use HH:MM for slot times.');
  }

  if (toMinutes(slot.startTime) >= toMinutes(slot.endTime)) {
    throw new AppError(400, 'Slot start time must be before end time.');
  }

  if (typeof slot.room !== 'string' || !slot.room.trim()) {
    throw new AppError(400, 'Room is required.');
  }
  if (slot.room.trim().length > MAX_ROOM_LENGTH) throw new AppError(400, `Room must be ${MAX_ROOM_LENGTH} characters or fewer.`);

  if (
    !Number.isInteger(slot.maxCapacity) ||
    slot.maxCapacity < 1 || slot.maxCapacity > MAX_CAPACITY
  ) {
    throw new AppError(400, `Slot capacity must be a whole number from 1 to ${MAX_CAPACITY}.`);
  }

  if (slot.assignedStudentCount !== undefined || slot.remainingCapacity !== undefined) {
    throw new AppError(400, 'Student counts and remaining capacity are calculated by the system.');
  }
}


// Slots of the same offering: a lecture clashes with every overlapping slot; tutorials and labs only clash
// when they share a room.
function checkSlotConflict(existingSlots, newSlot) {
  for (const slot of existingSlots) {
    if (slot.day !== newSlot.day) {
      continue;
    }

    const overlaps =
      toMinutes(newSlot.startTime) < toMinutes(slot.endTime) &&
      toMinutes(newSlot.endTime) > toMinutes(slot.startTime);

    if (!overlaps) {
      continue;
    }

    if (slot.type === 'lecture' || newSlot.type === 'lecture') {
      throw new AppError(409, `This slot clashes with the ${slotName(slot)} of the same offering.`);
    }

    if (
      slot.room.trim().toLowerCase() ===
      newSlot.room.trim().toLowerCase()
    ) {
      throw new AppError(409, `This slot uses the same room as the ${slotName(slot)} of the same offering.`);
    }
  }
}


module.exports = {
  createCourseOffering,
  listOfferings,
  getOffering,
  updateCourseOffering,
  addSlot,
  updateSlot,
  deleteCourseOffering,
  deleteSlot,
  setPublication,
  listInstructors,
};
