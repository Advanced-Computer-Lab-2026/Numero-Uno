const CourseOffering = require('../models/CourseOffering');
const Course = require('../models/Course');
const AcademicTerm = require('../models/AcademicTerm');
const User = require('../models/User');

const { ROLES } = require('../constants/roles');
const {
  SLOT_TYPES,
  DAYS,
  isValidTime,
  toMinutes,
} = require('../utils/offeringRules');

const {
  MAJORS,
  MIN_SEMESTER,
  MAX_SEMESTER,
} = require('../utils/courseRules');


const createCourseOffering = async (data, user) => {
  const {
    course,
    academicTerm,
    instructors = [],
    eligibleGroups,
    slots = [],
  } = data;

  if (!course || !academicTerm) {
    throw new Error('Course and academic term are required');
  }

  if (!eligibleGroups || eligibleGroups.length === 0) {
    throw new Error('At least one eligible group is required');
  }

  const existingCourse = await Course.findById(course);

  if (!existingCourse) {
    throw new Error('Course not found');
  }

  const existingTerm = await AcademicTerm.findById(academicTerm);

  if (!existingTerm) {
    throw new Error('Academic term not found');
  }

  await validateInstructors(instructors);

  validateEligibleGroups(eligibleGroups);
  validateSlots(slots);

  const existingOffering = await CourseOffering.findOne({
    course,
    academicTerm,
  });

  if (existingOffering) {
    throw new Error(
      'This course already has an offering for this academic term',
    );
  }

  const offering = await CourseOffering.create({
    course,
    academicTerm,
    instructors,
    eligibleGroups,
    published: false,
    slots,
    createdBy: user.id,
  });

  return offering;
};


const listOfferings = async (query, user) => {
  const filter = {};

  if (query.term) {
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
  const offering = await CourseOffering.findById(id)
    .populate('course')
    .populate('academicTerm')
    .populate('instructors');

  if (!offering) {
    throw new Error('Course offering not found');
  }

  if (
    !offering.published &&
    user.role !== ROLES.ADMINISTRATOR
  ) {
    throw new Error('Course offering not found');
  }

  return offering;
};


const updateCourseOffering = async (id, data) => {
  const offering = await CourseOffering.findById(id);

  if (!offering) {
    throw new Error('Course offering not found');
  }

  if (data.course) {
    const course = await Course.findById(data.course);

    if (!course) {
      throw new Error('Course not found');
    }

    offering.course = data.course;
  }

  if (data.academicTerm) {
    const term = await AcademicTerm.findById(data.academicTerm);

    if (!term) {
      throw new Error('Academic term not found');
    }

    offering.academicTerm = data.academicTerm;
  }

  if (data.instructors) {
    await validateInstructors(data.instructors);
    offering.instructors = data.instructors;
  }

  if (data.eligibleGroups) {
    validateEligibleGroups(data.eligibleGroups);
    offering.eligibleGroups = data.eligibleGroups;
  }

  await offering.save();

  return offering;
};


const addSlot = async (id, data) => {
  const offering = await CourseOffering.findById(id);

  if (!offering) {
    throw new Error('Course offering not found');
  }

  validateSlot(data);

  const slot = {
    type: data.type,
    groupNumber: data.groupNumber,
    day: data.day,
    startTime: data.startTime,
    endTime: data.endTime,
    room: data.room,
    maxCapacity: data.maxCapacity,
    assignedStudentCount: 0,
  };

  checkSlotConflict(offering.slots, slot);

  offering.slots.push(slot);

  await offering.save();

  return offering;
};


const updateSlot = async (id, slotId, data) => {
  const offering = await CourseOffering.findById(id);

  if (!offering) {
    throw new Error('Course offering not found');
  }

  const slot = offering.slots.id(slotId);

  if (!slot) {
    throw new Error('Slot not found');
  }

  if (data.assignedStudentCount !== undefined) {
    throw new Error('Assigned student count cannot be changed by an Administrator');
  }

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

  validateSlot(updatedSlot);

  if (updatedSlot.maxCapacity < slot.assignedStudentCount) {
    throw new Error(
      'Capacity cannot be below the assigned-student count',
    );
  }

  const otherSlots = offering.slots.filter(
    (currentSlot) => currentSlot._id.toString() !== slotId,
  );

  checkSlotConflict(otherSlots, updatedSlot);

  Object.assign(slot, {
    type: updatedSlot.type,
    groupNumber: updatedSlot.groupNumber,
    day: updatedSlot.day,
    startTime: updatedSlot.startTime,
    endTime: updatedSlot.endTime,
    room: updatedSlot.room,
    maxCapacity: updatedSlot.maxCapacity,
  });

  await offering.save();

  return offering;
};


const deleteCourseOffering = async (id) => {
  const offering = await CourseOffering.findById(id);

  if (!offering) {
    throw new Error('Course offering not found');
  }

  const hasAssignedStudents = offering.slots.some(
    (slot) => slot.assignedStudentCount > 0,
  );

  if (hasAssignedStudents) {
    throw new Error(
      'Cannot delete offering while students are assigned to its slots',
    );
  }

  await CourseOffering.findByIdAndDelete(id);

  return offering;
};


const deleteSlot = async (id, slotId) => {
  const offering = await CourseOffering.findById(id);

  if (!offering) {
    throw new Error('Course offering not found');
  }

  const slot = offering.slots.id(slotId);

  if (!slot) {
    throw new Error('Slot not found');
  }

  if (slot.assignedStudentCount > 0) {
    throw new Error(
      'Cannot delete slot while students are assigned to it',
    );
  }

  slot.deleteOne();

  await offering.save();

  return offering;
};


const setPublication = async (data) => {
  const {
    academicTerm,
    published,
    offering,
  } = data;

  if (!academicTerm) {
    throw new Error('Academic term is required');
  }

  if (typeof published !== 'boolean') {
    throw new Error('Published must be true or false');
  }

  const filter = {
    academicTerm,
  };

  if (offering) {
    filter._id = offering;
  }

  const offerings = await CourseOffering.find(filter);

  if (offerings.length === 0) {
    throw new Error('No course offerings found');
  }

  await CourseOffering.updateMany(
    filter,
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
    throw new Error('Instructors must be an array');
  }

  if (instructors.length === 0) {
    return;
  }

  const users = await User.find({
    _id: { $in: instructors },
    role: { $in: getInstructorRoles() },
  });

  if (users.length !== instructors.length) {
    throw new Error(
      'One or more instructors were not found or are not valid instructors',
    );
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
  for (const group of groups) {
    if (!MAJORS.includes(group.major)) {
      throw new Error(`Invalid major: ${group.major}`);
    }

    if (
      !Number.isInteger(group.semester) ||
      group.semester < MIN_SEMESTER ||
      group.semester > MAX_SEMESTER
    ) {
      throw new Error(
        `Semester must be between ${MIN_SEMESTER} and ${MAX_SEMESTER}`,
      );
    }
  }
}


function validateSlots(slots) {
  if (!Array.isArray(slots)) {
    throw new Error('Slots must be an array');
  }

  for (const slot of slots) {
    validateSlot(slot);
  }
}


function validateSlot(slot) {
  if (!SLOT_TYPES.includes(slot.type)) {
    throw new Error(`Invalid slot type: ${slot.type}`);
  }

  if (
    !Number.isInteger(slot.groupNumber) ||
    slot.groupNumber < 1
  ) {
    throw new Error('Group number must be at least 1');
  }

  if (!DAYS.includes(slot.day)) {
    throw new Error(`Invalid day: ${slot.day}`);
  }

  if (!isValidTime(slot.startTime) || !isValidTime(slot.endTime)) {
    throw new Error('Use HH:MM for slot times');
  }

  if (toMinutes(slot.startTime) >= toMinutes(slot.endTime)) {
    throw new Error('Slot start time must be before end time');
  }

  if (!slot.room || !slot.room.trim()) {
    throw new Error('Room is required');
  }

  if (
    !Number.isInteger(slot.maxCapacity) ||
    slot.maxCapacity < 1
  ) {
    throw new Error('Slot capacity must be at least 1');
  }

  if (
    slot.assignedStudentCount !== undefined &&
    slot.assignedStudentCount > slot.maxCapacity
  ) {
    throw new Error(
      'Assigned student count cannot exceed slot capacity',
    );
  }
}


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

    // Lectures clash with every overlapping slot.
    if (slot.type === 'lecture' || newSlot.type === 'lecture') {
      throw new Error(
        'Slot conflicts with a lecture on the same day and time',
      );
    }

    // Tutorials/labs only clash when they use the same room.
    if (
      slot.room.trim().toLowerCase() ===
      newSlot.room.trim().toLowerCase()
    ) {
      throw new Error(
        'Slot conflicts with another slot using the same room',
      );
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