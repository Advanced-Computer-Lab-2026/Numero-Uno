// Policy Sandbox: what a Coordinator needs to try a different credit-hour limit on every advising student,
// read-only. The client runs the Time Machine estimate for each student with today's limit and with the change,
// so moving the slider never writes anything and no rule changes.
const User = require('../models/User');
const Course = require('../models/Course');
const StudentCourseRecord = require('../models/StudentCourseRecord');
const ExitExamRequest = require('../models/ExitExamRequest');
const { ROLES } = require('../constants/roles');
const { EXIT_EXAM_STATUSES } = require('./exitExamService');
const { bestStatuses, STATUS_OF } = require('./timeMachineService');
const { ELECTIVES_REQUIRED, CREDIT_LIMIT_FIELDS, MAX_CREDIT_HOURS, currentTerm, creditLimitFor } = require('../utils/graduationPlanRules');
const { onProbation } = require('../utils/advisingCreditHours');

const idOf = (value) => String(value?._id ?? value);

// Req 59's allowance before any probation reduction: 34 hours for semesters 3-4, 30 for 5-6, 28 for 7 and 24 from 8.
// Null before semester 3, when there is no allowance.
function normalAllowance(semester) {
  if (!Number.isInteger(semester) || semester < 3) return null;
  return semester <= 4 ? 34 : semester <= 6 ? 30 : semester === 7 ? 28 : 24;
}

async function getPolicySandbox(now = new Date()) {
  const students = await User.find({ role: ROLES.ADVISING_STUDENT })
    .select(`fullName studentId major ${CREDIT_LIMIT_FIELDS}`)
    .sort({ fullName: 1 });
  const ids = students.map((student) => student._id);
  const majors = [...new Set(students.map((student) => student.major).filter(Boolean))];

  const [courses, records, exitExams] = await Promise.all([
    Course.find({ 'majors.major': { $in: majors } }).select('code name creditHours type majors seasons prerequisites'),
    StudentCourseRecord.find({ student: { $in: ids } }).select('student course status'),
    ExitExamRequest.find({ student: { $in: ids }, status: EXIT_EXAM_STATUSES.APPROVED }).select('student course'),
  ]);

  // Each major's curriculum once; students only carry their course statuses.
  const curricula = Object.fromEntries(
    majors.map((major) => {
      const inMajor = courses.filter((course) => course.majors.some((entry) => entry.major === major));
      const inMajorIds = new Set(inMajor.map((course) => course.id));
      const list = inMajor
        .map((course) => ({
          id: course.id,
          code: course.code,
          name: course.name,
          creditHours: course.creditHours,
          type: course.type,
          semester: course.majors.find((entry) => entry.major === major)?.semester ?? null,
          seasons: course.seasons,
          prerequisites: course.prerequisites.map(idOf).filter((id) => inMajorIds.has(id)),
        }))
        .sort((a, b) => (a.semester ?? 99) - (b.semester ?? 99) || a.code.localeCompare(b.code, 'en', { numeric: true }));
      return [major, list];
    }),
  );

  const recordsOf = new Map();
  for (const record of records) {
    const key = idOf(record.student);
    if (!recordsOf.has(key)) recordsOf.set(key, []);
    recordsOf.get(key).push(record);
  }
  const exitExamOf = new Map(exitExams.map((request) => [idOf(request.student), idOf(request.course)]));

  return {
    currentTerm: currentTerm(now),
    electivesRequired: ELECTIVES_REQUIRED,
    maxCreditHours: MAX_CREDIT_HOURS,
    curricula,
    students: students.map((student) => {
      const statuses = {};
      for (const [courseId, record] of bestStatuses(recordsOf.get(student.id) ?? [])) {
        statuses[courseId] = STATUS_OF[record.status];
      }
      // A failed course covered by an approved exit exam no longer has to be taken again (Req 108-109).
      const exitExamCourse = exitExamOf.get(student.id);
      if (exitExamCourse && statuses[exitExamCourse] !== 'completed') statuses[exitExamCourse] = 'exit_exam';
      return {
        id: student.id,
        fullName: student.fullName,
        studentId: student.studentId ?? null,
        major: student.major ?? null,
        currentSemester: student.currentSemester ?? null,
        // What Req 103's limit is made of, so the client can apply a change the same way: the allowance, the
        // probation reduction, and a separately approved limit. `creditLimit` is today's real limit (null: unknown).
        normalAllowance: normalAllowance(student.currentSemester),
        onProbation: onProbation(student),
        approvedLimit: student.approvedCreditHourLimit ?? null,
        creditLimit: creditLimitFor(student),
        statuses,
      };
    }),
  };
}

module.exports = { getPolicySandbox };
