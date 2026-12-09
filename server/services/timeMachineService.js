// Graduation Time Machine: everything the "what if I fail this course?" page needs about one advising student,
// read-only. The client works out the prerequisite map and the term-by-term estimate from this, so trying a
// scenario never writes anything.
const mongoose = require('mongoose');
const User = require('../models/User');
const Course = require('../models/Course');
const StudentCourseRecord = require('../models/StudentCourseRecord');
const AppError = require('../utils/AppError');
const { ROLES } = require('../constants/roles');
const { getApprovedExitExam } = require('./exitExamService');
const {
  ELECTIVES_REQUIRED,
  CREDIT_LIMIT_FIELDS,
  MAX_CREDIT_HOURS,
  currentTerm,
  creditLimitFor,
} = require('../utils/graduationPlanRules');

const idOf = (value) => String(value?._id ?? value);

// A course can have several records (failed, then retaken). The best one decides where the student stands:
// passed beats being taken now, which beats a failed or unattended attempt.
const STATUS_RANK = { completed: 3, current: 2, failed: 1, unattended: 1 };
const STATUS_OF = { completed: 'completed', current: 'current', failed: 'failed', unattended: 'failed' };

function bestStatuses(records) {
  const best = new Map();
  for (const record of records) {
    const courseId = idOf(record.course);
    const previous = best.get(courseId);
    if (!previous || STATUS_RANK[record.status] > STATUS_RANK[previous.status]) best.set(courseId, record);
  }
  return best;
}

async function getTimeMachine(studentId, now = new Date()) {
  if (!mongoose.isObjectIdOrHexString(studentId)) throw new AppError(400, 'Invalid student id.');
  const student = await User.findOne({ _id: studentId, role: ROLES.ADVISING_STUDENT }).select(
    `fullName studentId major ${CREDIT_LIMIT_FIELDS}`,
  );
  if (!student) throw new AppError(404, 'Advising student not found.');

  const [courses, records, exitExam] = await Promise.all([
    student.major
      ? Course.find({ 'majors.major': student.major }).select('code name creditHours type majors seasons prerequisites')
      : [],
    StudentCourseRecord.find({ student: student._id }).select('course status grade'),
    getApprovedExitExam(String(student._id)),
  ]);

  const best = bestStatuses(records);
  const inMajor = new Set(courses.map((course) => course.id));
  const exitExamCourseId = exitExam?.course?.id ?? null;
  const creditLimit = creditLimitFor(student);

  return {
    student: {
      id: student.id,
      fullName: student.fullName,
      studentId: student.studentId ?? null,
      major: student.major ?? null,
      currentSemester: student.currentSemester ?? null,
    },
    currentTerm: currentTerm(now),
    // Req 103's limit: the student's standard allowance or approved limit, the same every term. Unknown limits
    // fall back to the 34-hour ceiling, and the page says so.
    creditLimit: creditLimit ?? MAX_CREDIT_HOURS,
    creditLimitKnown: creditLimit !== null,
    electivesRequired: ELECTIVES_REQUIRED,
    courses: courses
      .map((course) => {
        const record = best.get(course.id);
        // A failed course covered by an approved exit exam no longer has to be taken again (Req 108-109).
        const status = course.id === exitExamCourseId && record?.status !== 'completed'
          ? 'exit_exam'
          : STATUS_OF[record?.status] ?? 'not_taken';
        return {
          id: course.id,
          code: course.code,
          name: course.name,
          creditHours: course.creditHours,
          type: course.type,
          semester: course.majors.find((entry) => entry.major === student.major)?.semester ?? null,
          seasons: course.seasons,
          // Only prerequisites inside the student's major can be planned; the catalogue may name others.
          prerequisites: course.prerequisites.map(idOf).filter((id) => inMajor.has(id)),
          status,
          grade: record?.grade ?? null,
        };
      })
      .sort((a, b) => (a.semester ?? 99) - (b.semester ?? 99) || a.code.localeCompare(b.code, 'en', { numeric: true })),
  };
}

module.exports = { getTimeMachine, bestStatuses, STATUS_OF };
