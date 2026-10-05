const mongoose = require('mongoose');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const { ROLES } = require('../constants/roles');
const { isStaffEmail, normalizeEmail } = require('../utils/emailRules');
const mailService = require('./mailService');

const advisorDto = (advisor) => ({
  id: advisor.id,
  fullName: advisor.fullName,
  email: advisor.email,
  isActive: advisor.isActive,
  isAdvisorInSystem: advisor.isAdvisorInSystem,
});

const studentAssignmentDto = (student) => ({
  id: student.id,
  fullName: student.fullName,
  email: student.email,
  studentId: student.studentId,
  advisor: student.advisor
    ? { id: student.advisor.id, fullName: student.advisor.fullName, email: student.advisor.email }
    : null,
});

async function findAdvisorByEmail(email) {
  if (typeof email !== 'string' || !email.trim()) throw new AppError(400, 'Enter an advisor GUC email.');
  const normalizedEmail = normalizeEmail(email);
  if (!isStaffEmail(normalizedEmail)) throw new AppError(400, 'Enter a valid staff GUC email.');

  const advisor = await User.findOne({ email: normalizedEmail, role: ROLES.ADVISOR });
  if (!advisor) throw new AppError(404, 'No advisor account was found for this GUC email.');
  return advisorDto(advisor);
}

async function listActiveAdvisors() {
  const advisors = await User.find({
    role: ROLES.ADVISOR,
    isAdvisorInSystem: true,
    isActive: true,
  })
    .select('fullName email isActive isAdvisorInSystem')
    .sort({ fullName: 1, email: 1 });
  return advisors.map(advisorDto);
}

async function addAdvisor(email) {
  if (typeof email !== 'string' || !email.trim()) throw new AppError(400, 'Enter an advisor GUC email.');
  const normalizedEmail = normalizeEmail(email);
  if (!isStaffEmail(normalizedEmail)) throw new AppError(400, 'Enter a valid staff GUC email.');
  const advisor = await User.findOne({ email: normalizedEmail, role: ROLES.ADVISOR });
  if (!advisor) throw new AppError(404, 'No advisor account was found for this GUC email.');
  if (advisor.isAdvisorInSystem) throw new AppError(409, 'This advisor is already in the advising system.');
  if (!advisor.isActive) throw new AppError(409, 'This advisor account is inactive and cannot be added.');

  advisor.isAdvisorInSystem = true;
  await advisor.save();
  await mailService.sendAdvisorMembershipEmail({
    to: advisor.email,
    fullName: advisor.fullName,
    added: true,
  });
  return advisorDto(advisor);
}

async function removeAdvisor(id) {
  if (!mongoose.isObjectIdOrHexString(id)) throw new AppError(400, 'Invalid advisor id.');
  const advisor = await User.findOne({ _id: id, role: ROLES.ADVISOR });
  if (!advisor) throw new AppError(404, 'Advisor not found.');
  if (!advisor.isAdvisorInSystem) throw new AppError(409, 'This advisor is not in the advising system.');

  // A Coordinator must first reassign current advisees. This preserves each student’s schedule and
  // prevents an unavailable advisor from remaining on their profile (Req 12, 14 and 15).
  const assignedStudents = await User.countDocuments({ advisor: advisor._id, role: ROLES.ADVISING_STUDENT });
  if (assignedStudents > 0) {
    throw new AppError(409, 'Reassign this advisor\'s advising students before removing them.');
  }

  advisor.isAdvisorInSystem = false;
  await advisor.save();
  await mailService.sendAdvisorMembershipEmail({
    to: advisor.email,
    fullName: advisor.fullName,
    added: false,
  });
  return advisorDto(advisor);
}

async function assignAdvisorToStudent(studentId, advisorId) {
  if (!mongoose.isObjectIdOrHexString(studentId)) throw new AppError(400, 'Invalid student id.');
  if (!mongoose.isObjectIdOrHexString(advisorId)) throw new AppError(400, 'Invalid advisor id.');

  const [student, advisor] = await Promise.all([
    User.findOne({ _id: studentId, role: ROLES.ADVISING_STUDENT }),
    User.findOne({ _id: advisorId, role: ROLES.ADVISOR, isAdvisorInSystem: true, isActive: true }),
  ]);
  if (!student) throw new AppError(404, 'Advising student not found.');
  if (!advisor) throw new AppError(404, 'Choose an active advisor in the advising system.');

  // This is deliberately the only changed field, preserving schedule, requests, plans and history.
  student.advisor = advisor._id;
  await student.save();
  await student.populate('advisor', 'fullName email');
  return studentAssignmentDto(student);
}

module.exports = {
  findAdvisorByEmail,
  listActiveAdvisors,
  addAdvisor,
  removeAdvisor,
  assignAdvisorToStudent,
};
