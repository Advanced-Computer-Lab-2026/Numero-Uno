const { isStudentRole } = require('../constants/roles');

// Students: name@student.guc.edu.eg — Advisor / Coordinator / Administrator: name@guc.edu.eg
const STUDENT_EMAIL = /^[^\s@]+@student\.guc\.edu\.eg$/;
const STAFF_EMAIL = /^[^\s@]+@guc\.edu\.eg$/;

const normalizeEmail = (email) => String(email).trim().toLowerCase();

const isStudentEmail = (email) => STUDENT_EMAIL.test(email);
const isStaffEmail = (email) => STAFF_EMAIL.test(email);
const isGucEmail = (email) => isStudentEmail(email) || isStaffEmail(email);

// True when the email's domain is the one this role is allowed to use.
const emailMatchesRole = (email, role) =>
  isStudentRole(role) ? isStudentEmail(email) : isStaffEmail(email);

module.exports = {
  normalizeEmail,
  isStudentEmail,
  isStaffEmail,
  isGucEmail,
  emailMatchesRole,
};
