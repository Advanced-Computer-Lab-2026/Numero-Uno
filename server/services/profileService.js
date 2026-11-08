const { ROLES, isStudentRole } = require('../constants/roles');
const { studentWorkflowStatus } = require('../utils/workflowRules');

const STUDENT_TYPE_LABELS = Object.freeze({
  [ROLES.NORMAL_STUDENT]: 'Normal',
  [ROLES.ADVISING_STUDENT]: 'Advising',
});

// Builds the profile for the user the auth middleware already loaded from the verified token.
// Taking the user document (never an id) is deliberate: there is no way to ask for someone else's.
//   Every role: fullName, email, role
//   Students:   plus a `student` block (the role-specific part of the spec)
// Anything else on the document (password hash, GPA, reset-code fields, ...) is never copied over.
async function getOwnProfile(user) {
  const profile = { fullName: user.fullName, email: user.email, role: user.role };
  if (!isStudentRole(user.role)) return profile;

  // Only the advisor's name and email are exposed, and null when no advisor is assigned.
  await user.populate('advisor', 'fullName email');

  profile.student = {
    studentId: user.studentId ?? null,
    studentType: STUDENT_TYPE_LABELS[user.role],
    major: user.major ?? null,
    currentSemester: user.currentSemester ?? null,
    academicStanding: user.academicStanding ?? null,
    advisor: user.advisor ? { fullName: user.advisor.fullName, email: user.advisor.email } : null,
    scheduleStatus: studentWorkflowStatus(user),
  };
  return profile;
}

module.exports = { getOwnProfile };
