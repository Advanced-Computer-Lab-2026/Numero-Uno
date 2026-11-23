const mongoose = require('mongoose');
const User = require('../models/User');
const SlotChangeRequest = require('../models/SlotChangeRequest');
const { ROLES } = require('../constants/roles');
const { termLabel } = require('../utils/termRules');
const { SLOT_CHANGE_STATUS } = require('../utils/slotChangeRules');
const { createNotification } = require('./notificationService');

// Req 119 (and later Req 120-121): in-app notifications (Req 5) for Advisors and Coordinators.
// Mirrors studentNotificationService: every notifier runs after the main write commits and never throws,
// so a notification failure can never break the underlying action or existing tests.

const { ADVISOR, COORDINATOR, ADMINISTRATOR } = ROLES;

const AUDIENCE = Object.freeze({
  advisor_assignment: [ADVISOR], // Req 119: assigned an advising student
  slot_change: [ADVISOR], // Req 119: assigned student submits or withdraws a slot-change request
});

const PAGES = Object.freeze({
  'advising-students': [ADVISOR, COORDINATOR, ADMINISTRATOR],
});

const MAX_MESSAGE_LENGTH = 500;

const ruleFor = (rules, key) => (typeof key === 'string' && Object.hasOwn(rules, key) ? rules[key] : null);
const clip = (text) => (text.length > MAX_MESSAGE_LENGTH ? `${text.slice(0, MAX_MESSAGE_LENGTH - 1)}…` : text);

const studentLabel = (student) => {
  if (!student?.fullName) return 'An advising student';
  return student.studentId ? `${student.fullName} (${student.studentId})` : student.fullName;
};

async function notifyStaff(userId, type, message, link = null) {
  try {
    const audience = ruleFor(AUDIENCE, type);
    if (!audience) throw new Error(`"${type}" is not a staff notification type.`);
    const id = userId?._id ?? userId;
    const recipient = mongoose.isObjectIdOrHexString(id)
      ? await User.findById(id).select('role isActive')
      : null;
    if (!recipient || recipient.isActive === false || !audience.includes(recipient.role)) return null;
    const page = ruleFor(PAGES, link)?.includes(recipient.role) ? link : null;
    return await createNotification({ recipient: recipient._id, type, message: clip(message), link: page });
  } catch (error) {
    console.error(`Could not send a "${type}" notification to staff user ${userId?._id ?? userId}:`, error);
    return null;
  }
}

const safely = (event, notify) => async (...args) => {
  try {
    await notify(...args);
  } catch (error) {
    console.error(`Could not notify staff of ${event}:`, error);
  }
};

// ---------------------------------------------------------------------------------------------------------
// Req 119: Advisor assigned an advising student (advisorService.assignAdvisorToStudent)
// ---------------------------------------------------------------------------------------------------------

const advisorAssigned = safely('an advising student assignment', async (advisorId, studentId) => {
  const id = studentId?._id ?? studentId;
  const student = mongoose.isObjectIdOrHexString(id)
    ? await User.findById(id).select('fullName studentId')
    : null;
  if (!student) return;
  await notifyStaff(
    advisorId,
    'advisor_assignment',
    `You have been assigned advising student ${studentLabel(student)}.`,
    'advising-students',
  );
});

// ---------------------------------------------------------------------------------------------------------
// Req 119: Assigned advising student submits or withdraws a slot-change request (slotChangeRequestService)
// ---------------------------------------------------------------------------------------------------------

const loadSlotChangeRequest = (requestId) =>
  mongoose.isObjectIdOrHexString(requestId)
    ? SlotChangeRequest.findById(requestId)
        .select('student course academicTerm componentType status')
        .populate('student', 'fullName studentId advisor')
        .populate('course', 'code')
        .populate('academicTerm', 'season academicYear')
    : null;

const slotChangeContext = (request) => {
  const term = request.academicTerm?.season ? `${termLabel(request.academicTerm)} ` : '';
  const course = request.course?.code ?? 'course';
  return `${term}${course} ${request.componentType}`;
};

const slotChangeSubmitted = safely('a submitted slot-change request', async (requestId) => {
  const request = await loadSlotChangeRequest(requestId);
  if (!request?.student?.advisor) return;
  await notifyStaff(
    request.student.advisor,
    'slot_change',
    `${studentLabel(request.student)} submitted a ${slotChangeContext(request)} slot-change request.`,
    'advising-students',
  );
});

const slotChangeWithdrawn = safely('a withdrawn slot-change request', async (requestId) => {
  const request = await loadSlotChangeRequest(requestId);
  if (!request?.student?.advisor || request.status !== SLOT_CHANGE_STATUS.WITHDRAWN) return;
  await notifyStaff(
    request.student.advisor,
    'slot_change',
    `${studentLabel(request.student)} withdrew their ${slotChangeContext(request)} slot-change request.`,
    'advising-students',
  );
});

module.exports = {
  notifyStaff,
  advisorAssigned,
  slotChangeSubmitted,
  slotChangeWithdrawn,
  AUDIENCE,
  PAGES,
};