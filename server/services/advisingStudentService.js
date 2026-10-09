const mongoose = require('mongoose');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const { ROLES } = require('../constants/roles');

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const advisorDto = (advisor) => (advisor ? { id: advisor.id, fullName: advisor.fullName, email: advisor.email } : null);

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

// Req 53: the academic and advising details of one student. Credentials and reset-code fields never leave.
const toDetails = (student) => ({
  ...toListItem(student),
  gpa: student.gpa ?? null,
  faculty: student.faculty ?? null,
  currentSemester: student.currentSemester ?? null,
  academicStanding: student.academicStanding ?? null,
  studyGroup: student.studyGroup ?? null,
  enrollmentStatus: student.enrollmentStatus ?? null,
  isActive: student.isActive,
});

const asText = (value) => (typeof value === 'string' ? value.trim() : '');

// Req 50-52: every Advisor sees all advising students (not only their own). Search matches student ID, full
// name or GUC email; filters combine with AND; an empty filter is ignored so it can be "cleared".
async function listAdvisingStudents({ search, advisor, major, advisingReason, scheduleStatus, pendingRequestType } = {}) {
  const query = { role: ROLES.ADVISING_STUDENT };

  const text = asText(search);
  if (text) {
    const pattern = new RegExp(escapeRegex(text), 'i');
    query.$or = [{ studentId: pattern }, { fullName: pattern }, { email: pattern }];
  }

  const advisorId = asText(advisor);
  if (advisorId) {
    if (!mongoose.isObjectIdOrHexString(advisorId)) throw new AppError(400, 'Invalid advisor id.');
    query.advisor = advisorId;
  }
  if (asText(major)) query.major = asText(major);
  if (asText(advisingReason)) query.advisingReason = asText(advisingReason);
  if (asText(scheduleStatus)) query.scheduleStatus = asText(scheduleStatus);
  if (asText(pendingRequestType)) query.pendingRequestType = asText(pendingRequestType);

  const students = await User.find(query)
    .populate('advisor', 'fullName email')
    .sort({ fullName: 1, studentId: 1 });
  return students.map(toListItem);
}

// Values the filter dropdowns offer: advisors in the system plus the values actually in use.
async function getFilterOptions() {
  const [advisors, reasons, statuses, requestTypes] = await Promise.all([
    User.find({ role: ROLES.ADVISOR, isAdvisorInSystem: true, isActive: true })
      .select('fullName email')
      .sort({ fullName: 1 }),
    User.distinct('advisingReason', { role: ROLES.ADVISING_STUDENT }),
    User.distinct('scheduleStatus', { role: ROLES.ADVISING_STUDENT }),
    User.distinct('pendingRequestType', { role: ROLES.ADVISING_STUDENT }),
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

// Req 53: any Advisor may open any advising student.
async function getAdvisingStudent(id) {
  if (!mongoose.isObjectIdOrHexString(id)) throw new AppError(400, 'Invalid student id.');
  const student = await User.findOne({ _id: id, role: ROLES.ADVISING_STUDENT }).populate('advisor', 'fullName email');
  if (!student) throw new AppError(404, 'Advising student not found.');
  return toDetails(student);
}

module.exports = { listAdvisingStudents, getFilterOptions, getAdvisingStudent };
