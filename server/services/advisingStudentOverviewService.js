const Course = require('../models/Course');
const StudentCourseRecord = require('../models/StudentCourseRecord');
const AdvisingDraft = require('../models/AdvisingDraft');
const ExtraHoursRequest = require('../models/ExtraHoursRequest');
const { standardAllowance } = require('../utils/advisingCreditHours');

const SESSION_ORDER = { regular: 0, 'first-makeup': 1, 'second-makeup': 2 };
const PAYMENT_WAITING_STATUSES = ['Awaiting Payment Choice', 'Awaiting Payment', 'Failed'];

function getCreditHourAllowance(student) {
  if (!Number.isInteger(student.currentSemester) || student.currentSemester < 3) return null;

  const normalHours =
    student.currentSemester <= 4 ? 34 :
    student.currentSemester <= 6 ? 30 :
    student.currentSemester === 7 ? 28 : 24;
  const probation = student.gpa >= 3.7 || /probation/i.test(student.academicStanding || '');

  return {
    hours: standardAllowance(student),
    standardHours: normalHours,
    probation,
    reductionPercent: probation ? 25 : 0,
  };
}

function latestAttempt(records) {
  return [...records].sort((a, b) => {
    const dateA = new Date(a.academicTerm?.termStart ?? a.createdAt ?? 0).getTime();
    const dateB = new Date(b.academicTerm?.termStart ?? b.createdAt ?? 0).getTime();
    return dateB - dateA
      || (SESSION_ORDER[b.examSession || 'regular'] ?? 0) - (SESSION_ORDER[a.examSession || 'regular'] ?? 0)
      || new Date(b.createdAt ?? 0) - new Date(a.createdAt ?? 0);
  })[0] ?? null;
}

async function getBachelorProjectEligibility(student) {
  if (!student.major) {
    return { eligible: null, status: 'Unknown', reason: 'The student major is not set.', failedCourses: [], incompleteCourses: [] };
  }

  const catalogue = await Course.find({ 'majors.major': student.major }).select('code name majors').lean();
  const ENGLISH_COURSE_CODES = new Set(['SM101', 'CPS402']);

const normalizeCourseCode = (code) =>
  String(code || '').replace(/\s+/g, '').toUpperCase();

const isEnglishCourse = (course) =>
  /english|research paper writing/i.test(course.name || '')
  || /^RPW\b/i.test(course.code || '')
  || ENGLISH_COURSE_CODES.has(normalizeCourseCode(course.code));
  const inMajor = catalogue.map((course) => ({
    id: String(course._id),
    code: course.code,
    name: course.name,
    semester: course.majors.find((item) => item.major === student.major)?.semester,
  }));
  const required = inMajor.filter((course) => Number.isInteger(course.semester) && course.semester >= 1 && course.semester <= 6);
  // Req 59/60: every English course (including RPW) must be complete, even one the curriculum places after semester 6.
  const laterEnglish = inMajor.filter((course) => isEnglishCourse(course) && !required.some((item) => item.id === course.id));

  if (required.length === 0) {
    return { eligible: null, status: 'Unknown', reason: 'The semester 1–6 curriculum could not be determined.', failedCourses: [], incompleteCourses: [] };
  }

  const records = await StudentCourseRecord.find({
    student: student._id,
    course: { $in: [...required, ...laterEnglish].map((course) => course.id) },
  }).populate('academicTerm', 'termStart').lean();

  const recordsByCourse = new Map();
  for (const record of records) {
    const key = String(record.course);
    if (!recordsByCourse.has(key)) recordsByCourse.set(key, []);
    recordsByCourse.get(key).push(record);
  }

  const failedCourses = [];
  const incompleteCourses = [];
  const englishIncomplete = [];

  for (const course of [...required, ...laterEnglish]) {
    const latest = latestAttempt(recordsByCourse.get(course.id) ?? []);
    const state = latest?.status ?? 'not-recorded';
    const isEnglish = isEnglishCourse(course);

    if (state === 'completed') continue;

    const item = { code: course.code, name: course.name, semester: course.semester, status: state };
    // Only semester 1-6 courses count towards the "all complete, except up to two failed" rule.
    if (required.includes(course)) {
      if (state === 'failed') failedCourses.push(item);
      else incompleteCourses.push(item);
    }

    if (isEnglish) englishIncomplete.push(item);
  }

  let eligible = false;
  let reason;
  if (englishIncomplete.length > 0) {
    reason = 'All English courses, including RPW, must be completed.';
  } else if (incompleteCourses.length > 0) {
    reason = 'All courses from semesters 1–6 must be completed, except for up to two failed courses.';
  } else if (failedCourses.length > 2) {
    reason = 'More than two courses from semesters 1–6 are failed.';
  } else {
    eligible = true;
    reason = failedCourses.length
      ? `Eligible with ${failedCourses.length} failed course(s) from semesters 1–6 because all English courses, including RPW, are complete.`
      : 'All courses from semesters 1–6 and all English courses, including RPW, are complete.';
  }

  return {
    eligible,
    status: eligible ? 'Eligible' : 'Not eligible',
    reason,
    failedCourses,
    incompleteCourses,
  };
}

// Req 59: why the student is being advised, calculated from the record. A transfer can't be derived from course
// records, so it comes from the stored advisingReason when that mentions a transfer.
async function getAdvisingReasons(student) {
  const reasons = [];
  if (student.gpa >= 3.7 || /probation/i.test(student.academicStanding || '')) reasons.push('Probation');

  const records = await StudentCourseRecord.find({ student: student._id }).populate('academicTerm', 'season academicYear termStart').lean();
  const byCourse = new Map();
  for (const record of records) {
    const key = String(record.course);
    if (!byCourse.has(key)) byCourse.set(key, []);
    byCourse.get(key).push(record);
  }
  const failedPerSeason = new Map();
  let unattended = false;
  for (const list of byCourse.values()) {
    const latest = latestAttempt(list);
    if (latest?.status === 'unattended') unattended = true;
    if (latest?.status === 'failed' && latest.academicTerm) {
      const key = `${latest.academicTerm.academicYear}|${latest.academicTerm.season}`;
      failedPerSeason.set(key, (failedPerSeason.get(key) ?? 0) + 1);
    }
  }
  if ([...failedPerSeason.values()].some((count) => count > 2)) reasons.push('More than two failed courses in a season');
  if (unattended) reasons.push('Unattended courses');
  if (!student.major || /undeclared/i.test(student.major)) reasons.push('Undeclared major');
  if (/transfer/i.test(student.advisingReason || '')) reasons.push('Transfer from another major/university');
  return reasons;
}

async function getScheduleStatus(student) {
  // Preserve the existing slot-change workflow, which is stored on User.
  if (student.scheduleStatus === 'Change Request Pending') return student.scheduleStatus;

  const draft = await AdvisingDraft.findOne({ student: student._id })
    .sort({ updatedAt: -1 })
    .select('status academicTerm updatedAt')
    .lean();

  const requestQuery = {
    student: student._id,
    $or: [
      { decision: 'Pending' },
      { decision: 'Approved', settlementStatus: { $in: PAYMENT_WAITING_STATUSES } },
    ],
  };
  if (draft?.academicTerm) requestQuery.academicTerm = draft.academicTerm;

  const unresolvedRequest = await ExtraHoursRequest.findOne(requestQuery)
    .sort({ updatedAt: -1 })
    .select('decision settlementStatus updatedAt')
    .lean();

  if (unresolvedRequest?.decision === 'Pending') return 'Pending Approval';
  if (unresolvedRequest?.decision === 'Approved') {
    if (unresolvedRequest.settlementStatus === 'Awaiting Payment Choice') return 'Awaiting Payment Choice';
    if (unresolvedRequest.settlementStatus === 'Awaiting Payment') return 'Awaiting Payment';
    if (unresolvedRequest.settlementStatus === 'Failed') return 'Payment Failed';
  }

  if (draft?.status) return draft.status;

  // Older/existing records may have a status before an AdvisingDraft exists.
  // Keep that state instead of replacing it with 'Not Started'.
  return student.scheduleStatus || 'Not Started';
}

async function getAdvisingOverview(student) {
  const [bachelorProjectEligibility, scheduleStatus, advisingReasons] = await Promise.all([
    getBachelorProjectEligibility(student),
    getScheduleStatus(student),
    getAdvisingReasons(student),
  ]);

  return {
    creditHourAllowance: getCreditHourAllowance(student),
    scheduleStatus,
    advisingReasons,
    bachelorProjectEligibility,
  };
}

module.exports = { getAdvisingReasons, getAdvisingOverview, getCreditHourAllowance, getBachelorProjectEligibility, getScheduleStatus, latestAttempt };