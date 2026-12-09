const mongoose = require('mongoose');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const { ROLES } = require('../constants/roles');
const { isStaffEmail, normalizeEmail } = require('../utils/emailRules');
const mailService = require('./mailService');
const staffNotificationService = require('./staffNotificationService');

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

  return changeMembership(advisor, true);
}

// Claim the transition once, so duplicate requests cannot send duplicate membership emails.
// If SMTP fails, undo only our revision; never overwrite a subsequent Coordinator change.
async function changeMembership(advisor, added) {
  const changed = await User.findOneAndUpdate(
    { _id: advisor._id, isAdvisorInSystem: !added, ...(added && { isActive: true }) },
    { $set: { isAdvisorInSystem: added }, $inc: { __v: 1 } },
    { returnDocument: 'after' },
  );
  if (!changed) throw new AppError(409, 'Advisor membership changed. Reload and try again.');
  let email;
  try {
    email = await mailService.sendAdvisorMembershipEmail({ to: changed.email, fullName: changed.fullName, added });
  } catch {
    const rollback = await User.updateOne(
      { _id: changed._id, __v: changed.__v, isAdvisorInSystem: added },
      { $set: { isAdvisorInSystem: !added }, $inc: { __v: 1 } },
    );
    throw new AppError(503, rollback.modifiedCount === 1
      ? 'The notification email could not be sent. Advisor membership was restored. Check email settings and retry.'
      : 'The notification email could not be sent and membership changed again. Reload to check its current state.');
  }
  return { ...advisorDto(changed), ...(email?.delivery && { emailNotification: email.delivery }) };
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

  return changeMembership(advisor, false);
}

// `expectedAdvisorId` (optional, null for none): move the student only if this is still their advisor, so a change
// made by someone else in the meantime is never overwritten (the Workload Balancer's moves and undo).
async function assignAdvisorToStudent(studentId, advisorId, coordinator, { expectedAdvisorId } = {}) {
  if (!mongoose.isObjectIdOrHexString(studentId)) throw new AppError(400, 'Invalid student id.');
  if (!mongoose.isObjectIdOrHexString(advisorId)) throw new AppError(400, 'Invalid advisor id.');

  const [student, advisor] = await Promise.all([
    User.findOne({ _id: studentId, role: ROLES.ADVISING_STUDENT }),
    User.findOne({ _id: advisorId, role: ROLES.ADVISOR, isAdvisorInSystem: true, isActive: true }),
  ]);
  if (!student) throw new AppError(404, 'Advising student not found.');
  if (!advisor) throw new AppError(404, 'Choose an active advisor in the advising system.');
  if (expectedAdvisorId !== undefined && String(student.advisor ?? null) !== String(expectedAdvisorId ?? null)) {
    throw new AppError(409, 'The assigned Advisor changed. Reload the student and try again.');
  }

  if (String(student.advisor) === advisor.id) {
    await student.populate('advisor', 'fullName email');
    return studentAssignmentDto(student);
  }
  const previousAdvisor = student.advisor ?? null;
  const updated = await User.findOneAndUpdate(
    { _id: student._id, advisor: previousAdvisor },
    {
      $set: { advisor: advisor._id },
      $push: { advisorHistory: { previousAdvisor, advisor: advisor._id, changedBy: coordinator?._id ?? null, changedAt: new Date() } },
    },
    { returnDocument: 'after' },
  );
  if (!updated) throw new AppError(409, 'The assigned Advisor changed. Reload the student and try again.');

  // Req 119: notify the Advisor when assigned an advising student.
  await staffNotificationService.advisorAssigned(advisor._id, updated._id);

  await updated.populate('advisor', 'fullName email');
  return studentAssignmentDto(updated);
}

module.exports = {
  findAdvisorByEmail,
  listActiveAdvisors,
  addAdvisor,
  removeAdvisor,
  assignAdvisorToStudent,
};