const User = require('../models/User');
const { ROLES, STUDENT_ROLES } = require('../constants/roles');
const AppError = require('../utils/AppError');
const mongoose = require('mongoose');
const { studentWorkflowStatus } = require('../utils/workflowRules');
const { getAdvisingOverview } = require('./advisingStudentOverviewService');

const MIN_SEMESTER = 1;
const MAX_SEMESTER = 10;

// Search text is matched literally: "(" or "." mean themselves, not regular-expression syntax.
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Query values are strings; a repeated parameter (an array) or a missing one counts as empty.
const asText = (value) => (typeof value === 'string' ? value.trim() : '');

const advisorDto = (advisor) => (advisor ? { id: advisor.id, fullName: advisor.fullName, email: advisor.email } : null);

// Req 6: one row of the student directory. `role` is the student type (normal or advising).
const toDirectoryItem = (student) => ({
  id: student.id,
  fullName: student.fullName,
  email: student.email,
  studentId: student.studentId ?? null,
  role: student.role,
  major: student.major ?? null,
  currentSemester: student.currentSemester ?? null,
  academicStanding: student.academicStanding ?? null,
  advisor: advisorDto(student.advisor),
  scheduleStatus: studentWorkflowStatus(student),
  blockingStep: student.blockingStep ?? null,
  isActive: student.isActive,
  updatedAt: student.updatedAt,
});

// Req 9: everything the directory knows about one student. Credentials and reset codes never leave.
const toStudentDetails = (student) => ({
  ...toDirectoryItem(student),
  gpa: student.gpa ?? null,
  faculty: student.faculty ?? null,
  studyGroup: student.studyGroup ?? null,
  enrollmentStatus: student.enrollmentStatus ?? null,
  advisingReason: student.advisingReason ?? null,
  pendingRequestType: student.pendingRequestType ?? null,
  createdAt: student.createdAt,
});

// The account-management page deliberately gets a small, public-safe projection of every account.
// It needs an id for its action buttons, but never receives passwords, reset codes, or student data.
const toAccountSummary = (user) => ({
  id: user.id,
  fullName: user.fullName,
  email: user.email,
  role: user.role,
  isActive: user.isActive,
});

// Req 6-8: every GUC student (normal and advising), searched by student ID, name or email and filtered by any
// combination of the filters (they combine with AND; an empty one is ignored, so it can be cleared).
async function getAllStudents(searchQuery = '', filters = {}) {
  const query = { role: { $in: STUDENT_ROLES } };

  // Req 7
  const text = asText(searchQuery);
  if (text) {
    const pattern = new RegExp(escapeRegex(text), 'i');
    query.$or = [{ fullName: pattern }, { email: pattern }, { studentId: pattern }];
  }

  // Req 8. The student type only narrows within students: other roles never appear here.
  const role = asText(filters.role);
  if (role) {
    if (!STUDENT_ROLES.includes(role)) throw new AppError(400, 'Student type must be normal or advising.');
    query.role = role;
  }
  const advisor = asText(filters.advisor);
  if (advisor) {
    if (!mongoose.isObjectIdOrHexString(advisor)) throw new AppError(400, 'Invalid advisor id.');
    query.advisor = advisor;
  }
  const semester = asText(filters.currentSemester);
  if (semester) {
    const value = Number(semester);
    if (!Number.isInteger(value) || value < MIN_SEMESTER || value > MAX_SEMESTER) {
      throw new AppError(400, `Current semester must be a whole number from ${MIN_SEMESTER} to ${MAX_SEMESTER}.`);
    }
    query.currentSemester = value;
  }
  for (const field of ['major', 'academicStanding', 'blockingStep']) {
    const value = asText(filters[field]);
    if (value) query[field] = value;
  }
  const status = asText(filters.scheduleStatus);
  if (status === 'Schedule Assigned') {
    query.$and = [{ role: ROLES.NORMAL_STUDENT, scheduleStatus: { $in: ['Schedule Assigned', 'Processed'] } }];
  } else if (status === 'Processed') {
    query.$and = [{ role: ROLES.ADVISING_STUDENT, scheduleStatus: 'Processed' }];
  } else if (status) query.scheduleStatus = status;
  const active = asText(filters.isActive);
  if (active) {
    if (!['true', 'false'].includes(active)) throw new AppError(400, 'Account status must be active or inactive.');
    query.isActive = active === 'true';
  }

  const students = await User.find(query).populate('advisor', 'fullName email').sort({ fullName: 1, studentId: 1 });
  return students.map(toDirectoryItem);
}

// Req 9: one student's details. A malformed or unknown id, or a user who isn't a student, is "not found".
async function getStudentById(id) {
  const student = mongoose.isObjectIdOrHexString(id)
    ? await User.findOne({ _id: id, role: { $in: STUDENT_ROLES } }).populate('advisor', 'fullName email')
    : null;
  if (!student) throw new AppError(404, 'Student not found.');
  const details = toStudentDetails(student);
  if (student.role === ROLES.ADVISING_STUDENT) Object.assign(details, await getAdvisingOverview(student));
  return details;
}

// Req 8: the values the directory's filter dropdowns offer: advisors in the advising system, plus the
// standings, workflow statuses and blocking steps students actually have.
async function getDirectoryFilters() {
  const students = { role: { $in: STUDENT_ROLES } };
  const [advisors, standings, statuses, blockingSteps] = await Promise.all([
    User.find({ role: ROLES.ADVISOR, isAdvisorInSystem: true }).select('fullName email').sort({ fullName: 1 }),
    User.distinct('academicStanding', students),
    User.find(students).select('role scheduleStatus').lean(),
    User.distinct('blockingStep', students),
  ]);
  const clean = (values) => values.filter(Boolean).sort();
  return {
    studentTypes: [...STUDENT_ROLES],
    advisors: advisors.map(advisorDto),
    majors: User.schema.path('major').enumValues,
    academicStandings: clean(standings),
    scheduleStatuses: clean([...new Set(statuses.map(studentWorkflowStatus))]),
    blockingSteps: clean(blockingSteps),
  };
}

// Req 10: An administrator can see each account's current access state before changing it.
async function getAccountManagementUsers() {
  const users = await User.find({})
    .select('fullName email role isActive')
    .sort({ fullName: 1, email: 1 });
  return users.map(toAccountSummary);
}

// Req 10: Deactivation changes access only. The User document—and therefore its academic,
// scheduling and audit-related references—remains in the database. `actingUser` is the administrator
// making the change: they can't deactivate their own account and lock themselves out.
async function setAccountActiveStatus(id, isActive, actingUser) {
  if (!mongoose.isObjectIdOrHexString(id)) {
    throw new AppError(400, 'Invalid user id.');
  }
  if (typeof isActive !== 'boolean') {
    throw new AppError(400, 'isActive must be true or false.');
  }
  if (!isActive && actingUser && String(actingUser._id) === String(id)) {
    throw new AppError(409, "You can't deactivate your own account.");
  }

  const user = await User.findById(id);
  if (!user) throw new AppError(404, 'User not found.');

  user.isActive = isActive;
  await user.save();
  return toAccountSummary(user);
}

module.exports = {
  getAllStudents,
  getStudentById,
  getDirectoryFilters,
  getAccountManagementUsers,
  setAccountActiveStatus,
};
