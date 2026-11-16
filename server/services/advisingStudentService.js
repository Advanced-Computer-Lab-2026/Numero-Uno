
const mongoose = require('mongoose');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const { ROLES } = require('../constants/roles');
const Course = require('../models/Course');
const AcademicTerm = require('../models/AcademicTerm');
const StudentCourseRecord = require('../models/StudentCourseRecord');
const { SEASONS } = require('../utils/termRules');
const { getAdvisingOverview } = require('./advisingStudentOverviewService');
const mailService = require('./mailService');
const { createNotification } = require('./notificationService');

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const advisorDto = (advisor) =>
  advisor
    ? {
        id: advisor.id,
        fullName: advisor.fullName,
        email: advisor.email,
      }
    : null;

// Req 50: the row shown in the advisor's list of advising students.
const toListItem = (student) => ({
  id: student.id,
  studentId: student.studentId ?? null,
  fullName: student.fullName,
  email: student.email,
  major: student.major ?? null,
  advisingReason: student.advisingReason ?? null,
  pendingRequestType: student.pendingRequestType ?? null,
  advisor: advisorDto(student.advisor),
  scheduleStatus: student.scheduleStatus ?? null,
  blockingStep: student.blockingStep ?? null,
  updatedAt: student.updatedAt,
});

// Req 53: academic and advising details.
// Credentials and reset-code fields never leave.
const toDetails = (student) => ({
  ...toListItem(student),
  gpa: student.gpa ?? null,
  faculty: student.faculty ?? null,
  currentSemester: student.currentSemester ?? null,
  academicStanding: student.academicStanding ?? null,
  studyGroup: student.studyGroup ?? null,
  enrollmentStatus: student.enrollmentStatus ?? null,
  consecutiveProbationSemesters: student.consecutiveProbationSemesters ?? 0,
  probationWarningSentAt: student.probationWarningSentAt ?? null,
  isActive: student.isActive,
});

const asText = (value) =>
  typeof value === 'string' ? value.trim() : '';

// Req 50-52: list, search, and filter advising students.
async function listAdvisingStudents({
  search,
  advisor,
  major,
  advisingReason,
  scheduleStatus,
  pendingRequestType,
} = {}) {
  const query = { role: ROLES.ADVISING_STUDENT };

  const text = asText(search);

  if (text) {
    const pattern = new RegExp(escapeRegex(text), 'i');

    query.$or = [
      { studentId: pattern },
      { fullName: pattern },
      { email: pattern },
    ];
  }

  const advisorId = asText(advisor);

  if (advisorId) {
    if (!mongoose.isObjectIdOrHexString(advisorId)) {
      throw new AppError(400, 'Invalid advisor id.');
    }

    query.advisor = advisorId;
  }

  if (asText(major)) query.major = asText(major);
  if (asText(advisingReason)) {
    query.advisingReason = asText(advisingReason);
  }
  if (asText(scheduleStatus)) {
    query.scheduleStatus = asText(scheduleStatus);
  }
  if (asText(pendingRequestType)) {
    query.pendingRequestType = asText(pendingRequestType);
  }

  const students = await User.find(query)
    .populate('advisor', 'fullName email')
    .sort({ fullName: 1, studentId: 1 });

  return students.map(toListItem);
}

// Values offered by the list's filter dropdowns.
async function getFilterOptions() {
  const [advisors, reasons, statuses, requestTypes] = await Promise.all([
    User.find({
      role: ROLES.ADVISOR,
      isAdvisorInSystem: true,
      isActive: true,
    })
      .select('fullName email')
      .sort({ fullName: 1 }),

    User.distinct('advisingReason', {
      role: ROLES.ADVISING_STUDENT,
    }),

    User.distinct('scheduleStatus', {
      role: ROLES.ADVISING_STUDENT,
    }),

    User.distinct('pendingRequestType', {
      role: ROLES.ADVISING_STUDENT,
    }),
  ]);

  const clean = (values) => values.filter(Boolean).sort();

  return {
    advisors: advisors.map(advisorDto),
    majors: User.schema.path('major').enumValues,
    advisingReasons: clean(reasons),
    scheduleStatuses: clean(statuses),
    pendingRequestTypes: clean(requestTypes),
  };
}

// Convert a populated Course document into a safe response object.
const courseDto = (course) => ({
  id: course._id.toString(),
  code: course.code,
  name: course.name,
  creditHours: course.creditHours,
  type: course.type,
  majors: (course.majors || []).map((item) => ({
    major: item.major,
    semester: item.semester,
  })),
  seasons: course.seasons || [],
  prerequisites: (course.prerequisites || [])
    .filter(Boolean)
    .map((item) => ({
      id: item._id.toString(),
      code: item.code,
      name: item.name,
    })),
});

// Req 54: retrieve one advising student and their academic history.
async function getAdvisingStudent(id) {
  if (!mongoose.isObjectIdOrHexString(id)) {
    throw new AppError(400, 'Invalid student id.');
  }

  const student = await User.findOne({
    _id: id,
    role: ROLES.ADVISING_STUDENT,
  }).populate('advisor', 'fullName email');

  if (!student) {
    throw new AppError(404, 'Advising student not found.');
  }

  const records = await StudentCourseRecord.find({
    student: student._id,
  })
    .populate({
      path: 'course',
      populate: {
        path: 'prerequisites',
        select: 'code name',
      },
    })
    .populate('academicTerm', 'season academicYear')
    .sort({ createdAt: 1 });

  const validRecords = records.filter((record) => record.course);

  const completedRecords = validRecords.filter(
    (record) => record.status === 'completed',
  );

  const currentRecords = validRecords.filter(
    (record) => record.status === 'current',
  );

  const completedCourses = completedRecords.map((record) => ({
    ...courseDto(record.course),
    grade: record.grade ?? null,
    term: record.academicTerm
      ? {
          season: record.academicTerm.season,
          academicYear: record.academicTerm.academicYear,
        }
      : null,
  }));

  const currentCourses = currentRecords.map((record) => ({
    ...courseDto(record.course),
    term: record.academicTerm
      ? {
          season: record.academicTerm.season,
          academicYear: record.academicTerm.academicYear,
        }
      : null,
  }));

  // Remaining courses exclude courses already completed or currently taken.
  const completedOrCurrentIds = [
    ...new Set(
      [...completedRecords, ...currentRecords].map((record) =>
        record.course._id.toString(),
      ),
    ),
  ];

  const remainingCourses = student.major
    ? await Course.find({
        'majors.major': student.major,
        _id: { $nin: completedOrCurrentIds },
      })
        .populate('prerequisites', 'code name')
        .sort({ code: 1 })
    : [];

  const completedHours = completedRecords.reduce(
    (total, record) =>
      total + (record.course.creditHours || 0),
    0,
  );

  return {
    ...toDetails(student),
    ...await getAdvisingOverview(student),
    completedHours,
    academicHistory: {
      completedCourses,
      currentCourses,
      remainingCourses: remainingCourses.map(courseDto),
    },
  };
}

const EXAM_SESSIONS = ['regular', 'first-makeup', 'second-makeup'];

async function findAdvisingStudent(id, fields) {
  if (!mongoose.isObjectIdOrHexString(id)) {
    throw new AppError(400, 'Invalid student id.');
  }

  const student = await User.findOne({
    _id: id,
    role: ROLES.ADVISING_STUDENT,
  }).select(fields);

  if (!student) {
    throw new AppError(404, 'Advising student not found.');
  }

  return student;
}

// Req 55: academic years in which the student has course records, newest first.
async function getTranscriptAcademicYears(studentId) {
  const student = await findAdvisingStudent(studentId, '_id');

  const termIds = await StudentCourseRecord.distinct('academicTerm', {
    student: student._id,
  });

  const years = await AcademicTerm.distinct('academicYear', {
    _id: { $in: termIds },
  });

  return years.sort((a, b) => b.localeCompare(a));
}

// Req 55: the selected year's results grouped by season, then course, with one
// column per exam session (regular, first makeup, second makeup).
async function getStudentTranscript(studentId, academicYear) {
  const year = asText(academicYear);

  if (!/^\d{4}\/\d{4}$/.test(year)) {
    throw new AppError(400, 'Select a valid academic year.');
  }

  const student = await findAdvisingStudent(
    studentId,
    '_id studentId fullName major',
  );

  const terms = await AcademicTerm.find({ academicYear: year }).select(
    '_id season',
  );

  const records = await StudentCourseRecord.find({
    student: student._id,
    academicTerm: { $in: terms.map((term) => term._id) },
  })
    .populate('course', 'code name creditHours')
    .populate('academicTerm', 'season')
    .sort({ createdAt: 1 });

  const groupedRecords = Object.fromEntries(
    SEASONS.map((season) => [season, {}]),
  );

  for (const record of records) {
    if (!record.course || !record.academicTerm) continue;

    const seasonGroup = groupedRecords[record.academicTerm.season];
    if (!seasonGroup) continue;

    const courseId = record.course._id.toString();

    seasonGroup[courseId] ??= {
      course: {
        id: courseId,
        code: record.course.code,
        name: record.course.name,
        creditHours: record.course.creditHours,
      },
      results: Object.fromEntries(
        EXAM_SESSIONS.map((session) => [session, null]),
      ),
    };

    seasonGroup[courseId].results[record.examSession || 'regular'] = {
      status: record.status,
      grade: record.grade ?? null,
    };
  }

  return {
    student: {
      id: student._id.toString(),
      studentId: student.studentId ?? null,
      fullName: student.fullName,
      major: student.major ?? null,
    },
    academicYear: year,
    groupedRecords,
  };
}

// Req 61: courses the student must retake, i.e. whose latest result (after any makeups) is failed or
// unattended and that have not been passed or taken up again since. Approved mandatory-course removals
// (Req 64, 69) will be excluded here once they exist.
async function getMandatoryCandidates(studentId) {
  const student = await findAdvisingStudent(studentId, '_id major');

  const records = await StudentCourseRecord.find({ student: student._id })
    .populate({ path: 'course', populate: { path: 'prerequisites', select: 'code name' } })
    .populate('academicTerm', 'season academicYear termStart');

  const byCourse = new Map();
  for (const record of records) {
    if (!record.course || !record.academicTerm) continue;
    const key = record.course._id.toString();
    if (!byCourse.has(key)) byCourse.set(key, []);
    byCourse.get(key).push(record);
  }

  // Later terms win; within a term, the second makeup comes after the first, which comes after regular.
  const order = (record) => [
    record.academicTerm.termStart.getTime(),
    EXAM_SESSIONS.indexOf(record.examSession || 'regular'),
  ];
  const latestFirst = (a, b) => {
    const [termA, sessionA] = order(a);
    const [termB, sessionB] = order(b);
    return termB - termA || sessionB - sessionA;
  };

  const candidates = [];
  for (const courseRecords of byCourse.values()) {
    if (courseRecords.some((record) => ['completed', 'current'].includes(record.status))) continue;

    const latest = [...courseRecords].sort(latestFirst)[0];
    if (!['failed', 'unattended'].includes(latest.status)) continue;

    const course = latest.course;
    candidates.push({
      ...courseDto(course),
      semester: course.majors?.find((entry) => entry.major === student.major)?.semester ?? null,
      reason: latest.status,
      lastResult: {
        examSession: latest.examSession || 'regular',
        grade: latest.grade ?? null,
        term: { season: latest.academicTerm.season, academicYear: latest.academicTerm.academicYear },
      },
      mandatory: true,
    });
  }

  return candidates.sort((a, b) => (a.semester ?? 99) - (b.semester ?? 99) || a.code.localeCompare(b.code));
}

// Req 118: send a warning email to the student's GUC email after remaining on probation for two consecutive
// semesters, warning that if the student does not leave probation in the following semester, the student
// may be exposed to termination from the university.
async function sendProbationWarning(studentId, { consecutiveProbationSemesters } = {}) {
  if (!mongoose.isObjectIdOrHexString(studentId)) {
    throw new AppError(400, 'Invalid student id.');
  }

  const student = await User.findOne({ _id: studentId, role: ROLES.ADVISING_STUDENT });
  if (!student) {
    throw new AppError(404, 'Advising student not found.');
  }

  let semesters = student.consecutiveProbationSemesters ?? 0;
  if (consecutiveProbationSemesters !== undefined) {
    const parsed = Number(consecutiveProbationSemesters);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 10) {
      throw new AppError(400, 'Consecutive probation semesters must be a whole number from 0 to 10.');
    }
    semesters = parsed;
  }

  const onProbation =
    /probation/i.test(student.academicStanding || '') ||
    (Number.isFinite(student.gpa) && student.gpa >= 3.7);
  if (!onProbation || semesters < 2) {
    throw new AppError(
      409,
      'A probation warning email can only be sent after the student remains on probation for at least two consecutive semesters.',
    );
  }

  let email;
  try {
    email = await mailService.sendProbationWarningEmail({
      to: student.email,
      fullName: student.fullName,
      studentId: student.studentId,
      consecutiveSemesters: semesters,
    });
  } catch {
    throw new AppError(503, 'The probation warning email could not be sent. Check email settings and try again.');
  }

  student.consecutiveProbationSemesters = semesters;
  student.probationWarningSentAt = new Date();
  if (!/probation/i.test(student.academicStanding || '')) {
    student.academicStanding = 'Probation';
  }
  await student.save();

  await createNotification({
    recipient: student._id,
    type: 'probation_warning',
    message: `Warning: You have remained on probation for ${semesters} consecutive semesters. If you do not leave probation in the following semester, you may be exposed to termination from the university.`,
  }).catch(() => null);

  return {
    message: `Probation warning email sent to ${student.email}.`,
    student: await getAdvisingStudent(student.id),
    ...(email?.delivery && { emailNotification: email.delivery }),
  };
}

module.exports = {
  listAdvisingStudents,
  getFilterOptions,
  getAdvisingStudent,
  getTranscriptAcademicYears,
  getStudentTranscript,
  getMandatoryCandidates,
  sendProbationWarning,
};
