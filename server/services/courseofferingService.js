const CourseOffering = require('../models/CourseOffering');
const Course = require('../models/Course');
const AcademicTerm = require('../models/AcademicTerm');
const User = require('../models/User');

const createCourseOffering = async (data) => {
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

  if (instructors.length > 0) {
    const existingInstructors = await User.find({
      _id: { $in: instructors },
    });

    if (existingInstructors.length !== instructors.length) {
      throw new Error('One or more instructors were not found');
    }
  }

  for (const group of eligibleGroups) {
    if (!['CS', 'DMET'].includes(group.major)) {
      throw new Error(`Invalid major: ${group.major}`);
    }

    if (group.semester < 1 || group.semester > 8) {
      throw new Error('Semester must be between 1 and 8');
    }
  }

  for (const slot of slots) {
    if (slot.maxCapacity < 1) {
      throw new Error('Slot capacity must be at least 1');
    }

    const assignedStudentCount = slot.assignedStudentCount || 0;

    if (assignedStudentCount > slot.maxCapacity) {
      throw new Error(
        'Assigned student count cannot exceed slot capacity',
      );
    }

    if (slot.startTime >= slot.endTime) {
      throw new Error('Slot start time must be before end time');
    }
  }

  const offering = await CourseOffering.create({
    course,
    academicTerm,
    instructors,
    eligibleGroups,
    published: false,
    slots,
  });

  return offering;
};

module.exports = {
  createCourseOffering,
};