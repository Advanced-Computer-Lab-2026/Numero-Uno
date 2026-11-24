const mongoose = require('mongoose');
const User = require('../models/User');
const Notification = require('../models/Notification');
const AcademicTerm = require('../models/AcademicTerm');
const AdvisingDraft = require('../models/AdvisingDraft');
const SlotChangeRequest = require('../models/SlotChangeRequest');
const GraduationPlan = require('../models/GraduationPlan');
const ExitExamRequest = require('../models/ExitExamRequest');
const MandatoryCourseRemovalRequest = require('../models/MandatoryCourseRemovalRequest');
const ExtraHoursRequest = require('../models/ExtraHoursRequest');
const { ROLES } = require('../constants/roles');
const { termLabel } = require('../utils/termRules');
const { SLOT_CHANGE_STATUS } = require('../utils/slotChangeRules');
const { DRAFT_STATUS } = require('../utils/advisingScheduleRules');
const AppError = require('../utils/AppError');
const { createNotification } = require('./notificationService');

// Req 119 & Req 120 (and later Req 121): in-app notifications (Req 5) for Advisors and Coordinators.
// Mirrors studentNotificationService: every notifier runs after the main write commits and never throws,
// so a notification failure can never break the underlying action or existing tests.

const { ADVISOR, COORDINATOR, ADMINISTRATOR } = ROLES;

const AUDIENCE = Object.freeze({
  advisor_assignment: [ADVISOR], // Req 119: assigned an advising student
  slot_change: [ADVISOR], // Req 119: assigned student submits or withdraws a slot-change request
  graduation_plan: [COORDINATOR], // Req 120: graduation plan submitted
  exit_exam: [COORDINATOR], // Req 120: exit-exam request requires action
  mandatory_course_removal: [COORDINATOR], // Req 120: mandatory-course removal request requires action
  extra_hours: [COORDINATOR], // Req 120: extra-hours request requires action
  financial_reversal: [COORDINATOR], // Req 120: financial-reversal action requires Coordinator attention
  deadline_reminder: [ADVISOR, COORDINATOR], // Req 121: open assigned schedules before advising deadline
});

const PAGES = Object.freeze({
  'advising-students': [ADVISOR, COORDINATOR, ADMINISTRATOR],
  'advising-schedule-draft': [ADVISOR, COORDINATOR],
  'graduation-plans': [ADVISOR, COORDINATOR],
  'exit-exam-requests': [COORDINATOR],
  'mandatory-course-removals': [COORDINATOR],
  'extra-hours': [ADVISOR, COORDINATOR, ROLES.ADVISING_STUDENT],
  'extra-hours-finance': [COORDINATOR, ADMINISTRATOR],
});

const MAX_MESSAGE_LENGTH = 500;
const DAY_MS = 24 * 60 * 60 * 1000;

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

async function notifyActiveCoordinators(type, message, link = null) {
  try {
    const coordinators = await User.find({ role: COORDINATOR, isActive: true }).select('_id');
    await Promise.all(
      coordinators.map((coordinator) => notifyStaff(coordinator._id, type, message, link)),
    );
  } catch (error) {
    console.error(`Could not notify Coordinators of "${type}":`, error);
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
// Req 119: Advisor assigned an advising student & slot-change requests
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

// ---------------------------------------------------------------------------------------------------------
// Req 120: Coordinator notifications for plans and requests requiring action
// ---------------------------------------------------------------------------------------------------------

const graduationPlanSubmitted = safely('a submitted graduation plan', async (planId) => {
  const plan = mongoose.isObjectIdOrHexString(planId)
    ? await GraduationPlan.findById(planId)
        .select('student createdBy')
        .populate('student', 'fullName studentId')
        .populate('createdBy', 'fullName')
    : null;
  if (!plan?.student) return;
  const advisorName = plan.createdBy?.fullName ?? 'An Advisor';
  await notifyActiveCoordinators(
    'graduation_plan',
    `${advisorName} submitted a graduation plan for ${plan.student.fullName} (${plan.student.studentId ?? 'no ID'}).`,
    'graduation-plans',
  );
});

const exitExamRequested = safely('an exit-exam request', async (requestId) => {
  const request = mongoose.isObjectIdOrHexString(requestId)
    ? await ExitExamRequest.findById(requestId)
        .select('student course')
        .populate('student', 'fullName studentId')
        .populate('course', 'code')
    : null;
  if (!request) return;
  const courseCode = request.course?.code ?? 'a course';
  await notifyActiveCoordinators(
    'exit_exam',
    `Exit-exam request for ${studentLabel(request.student)} (${courseCode}) requires Coordinator action.`,
    'exit-exam-requests',
  );
});

const mandatoryCourseRemovalRequested = safely('a mandatory-course removal request', async (requestId) => {
  const request = mongoose.isObjectIdOrHexString(requestId)
    ? await MandatoryCourseRemovalRequest.findById(requestId)
        .select('student course')
        .populate('student', 'fullName studentId')
        .populate('course', 'code')
    : null;
  if (!request) return;
  const courseCode = request.course?.code ?? 'a course';
  await notifyActiveCoordinators(
    'mandatory_course_removal',
    `Mandatory-course removal request for ${studentLabel(request.student)} (${courseCode}) requires Coordinator action.`,
    'mandatory-course-removals',
  );
});

const extraHoursRequested = safely('an extra-hours request', async (requestId) => {
  const request = mongoose.isObjectIdOrHexString(requestId)
    ? await ExtraHoursRequest.findById(requestId)
        .select('student courses')
        .populate('student', 'fullName studentId')
    : null;
  if (!request) return;
  const codes = (request.courses || []).map((c) => c.code).filter(Boolean).join(', ') || 'extra courses';
  await notifyActiveCoordinators(
    'extra_hours',
    `Extra-hours request for ${studentLabel(request.student)} (${codes}) requires Coordinator action.`,
    'extra-hours',
  );
});

const financialReversalActionNeeded = safely('a financial-reversal action', async (studentId, details = '') => {
  const id = studentId?._id ?? studentId;
  const student = mongoose.isObjectIdOrHexString(id)
    ? await User.findById(id).select('fullName studentId')
    : null;
  const cleaned = typeof details === 'string' ? details.trim().replace(/\.+$/, '') : '';
  const extra = cleaned ? ` ${cleaned}` : '';
  await notifyActiveCoordinators(
    'financial_reversal',
    `Financial-reversal action may be required for ${studentLabel(student)}${extra}.`,
    'extra-hours-finance',
  );
});

const financialReversalRequested = safely('a financial-reversal request', async (requestId, actor, reason = '') => {
  const request = mongoose.isObjectIdOrHexString(requestId)
    ? await ExtraHoursRequest.findById(requestId)
        .select('student courses')
        .populate('student', 'fullName studentId')
    : null;
  if (!request?.student) return;
  const actorName = actor?.fullName || 'A user';
  const codes = (request.courses || []).map((c) => c.code).filter(Boolean).join(', ') || 'extra courses';
  const note = typeof reason === 'string' && reason.trim() ? `: ${reason.trim()}` : '';
  await notifyActiveCoordinators(
    'financial_reversal',
    `${actorName} submitted a financial-reversal request for ${studentLabel(request.student)} (${codes}) requiring Coordinator action${note}`,
    'extra-hours-finance',
  );
});

// ---------------------------------------------------------------------------------------------------------
// Req 121: Reminders before the advising deadline for assigned schedules that remain open
// ---------------------------------------------------------------------------------------------------------

function assertReminderStaff(user) {
  if (![ADVISOR, COORDINATOR].includes(user?.role)) {
    throw new AppError(403, 'Only Advisors and Coordinators may access advising deadline reminders.');
  }
}

async function getOpenAssignedSchedules(user, { termId, now = new Date(), maxDeadline = null } = {}) {
  assertReminderStaff(user);

  const deadlineFilter = { $gt: now, ...(maxDeadline ? { $lte: maxDeadline } : {}) };
  const termQuery = { advisingDeadline: deadlineFilter };
  if (termId !== undefined && termId !== '') {
    if (!mongoose.isObjectIdOrHexString(termId)) throw new AppError(400, 'Invalid academic term id.');
    termQuery._id = termId;
  }

  const upcomingTerms = await AcademicTerm.find(termQuery).sort({ advisingDeadline: 1 });
  const studentQuery = {
    role: ROLES.ADVISING_STUDENT,
    isActive: true,
    advisor: user.role === ADVISOR ? user._id : { $ne: null },
  };
  const students = await User.find(studentQuery)
    .populate('advisor', 'fullName email isActive isAdvisorInSystem')
    .sort({ fullName: 1, studentId: 1 });

  const studentIds = students.map((student) => student._id);
  const studentsWithAnyDraft =
    studentIds.length > 0
      ? new Set((await AdvisingDraft.distinct('student', { student: { $in: studentIds } })).map(String))
      : new Set();

  const openSchedules = [];
  for (const term of upcomingTerms) {
    const drafts =
      studentIds.length > 0
        ? await AdvisingDraft.find({ academicTerm: term._id, student: { $in: studentIds } }).select('student status updatedAt')
        : [];
    const draftByStudent = new Map(drafts.map((draft) => [String(draft.student), draft]));

    for (const student of students) {
      if (!student.advisor || student.advisor.isActive === false) continue;
      const draft = draftByStudent.get(student.id);
      const derivedStatus = draft
        ? draft.status
        : studentsWithAnyDraft.has(student.id)
          ? 'Not Started'
          : (student.scheduleStatus || 'Not Started');
      if (derivedStatus === DRAFT_STATUS.PROCESSED) continue;

      openSchedules.push({
        student: {
          id: student.id,
          fullName: student.fullName,
          studentId: student.studentId ?? null,
          email: student.email,
        },
        advisor: {
          id: student.advisor.id,
          fullName: student.advisor.fullName,
          email: student.advisor.email,
        },
        term: {
          id: term.id,
          label: termLabel(term),
          advisingDeadline: term.advisingDeadline.toISOString(),
        },
        scheduleStatus: derivedStatus,
        blockingStep: student.blockingStep ?? null,
      });
    }
  }

  return {
    terms: upcomingTerms.map((term) => ({
      id: term.id,
      label: termLabel(term),
      advisingDeadline: term.advisingDeadline.toISOString(),
    })),
    openSchedules,
  };
}

async function createUniqueUnreadReminder(recipientId, message) {
  const text = clip(message);
  const existing = await Notification.findOne({
    recipient: recipientId,
    type: 'deadline_reminder',
    message: text,
    read: false,
  });
  if (existing) return { notification: existing, created: false };
  const notification = await notifyStaff(recipientId, 'deadline_reminder', text, 'advising-schedule-draft');
  return { notification, created: Boolean(notification) };
}

async function dispatchDeadlineReminders(openSchedules, { includeCoordinators }) {
  const byTerm = new Map();
  for (const item of openSchedules) {
    if (!byTerm.has(item.term.id)) byTerm.set(item.term.id, { term: item.term, items: [] });
    byTerm.get(item.term.id).items.push(item);
  }

  const createdNotifications = [];

  for (const { term, items } of byTerm.values()) {
    const deadlineDate = new Date(term.advisingDeadline).toISOString().slice(0, 10);

    const byAdvisor = new Map();
    for (const item of items) {
      if (!byAdvisor.has(item.advisor.id)) byAdvisor.set(item.advisor.id, []);
      byAdvisor.get(item.advisor.id).push(item);
    }

    for (const [advisorId, advisorItems] of byAdvisor.entries()) {
      const names = advisorItems.map((entry) => studentLabel(entry.student)).join(', ');
      const message = `Reminder before the ${term.label} advising deadline (${deadlineDate}): ${advisorItems.length} assigned schedule(s) remain open — ${names}.`;
      const result = await createUniqueUnreadReminder(advisorId, message);
      if (result.created) createdNotifications.push(result.notification);
    }

    if (includeCoordinators) {
      const coordinators = await User.find({ role: COORDINATOR, isActive: true }).select('_id');
      const names = items.map((entry) => studentLabel(entry.student)).join(', ');
      const message = `Reminder before the ${term.label} advising deadline (${deadlineDate}): ${items.length} assigned schedule(s) across ${byAdvisor.size} Advisor(s) remain open — ${names}.`;
      for (const coordinator of coordinators) {
        const result = await createUniqueUnreadReminder(coordinator._id, message);
        if (result.created) createdNotifications.push(result.notification);
      }
    }
  }

  return createdNotifications;
}

async function sendDeadlineReminders(user, { termId, now = new Date() } = {}) {
  assertReminderStaff(user);
  const { terms, openSchedules } = await getOpenAssignedSchedules(user, { termId, now });

  if (openSchedules.length === 0) {
    return {
      remindersSent: 0,
      openCount: 0,
      terms,
      openSchedules: [],
    };
  }

  const createdNotifications = await dispatchDeadlineReminders(openSchedules, {
    includeCoordinators: user.role === COORDINATOR,
  });

  return {
    remindersSent: createdNotifications.length,
    openCount: openSchedules.length,
    terms,
    openSchedules,
  };
}

// Background scheduler helper (Req 121): dispatches deduplicated unread reminders for upcoming advising deadlines
// within `windowDays` to affected Advisors and active Coordinators.
async function runScheduledDeadlineReminders({ windowDays = 7, now = new Date() } = {}) {
  const maxDeadline = new Date(now.getTime() + windowDays * DAY_MS);
  const { terms, openSchedules } = await getOpenAssignedSchedules(
    { role: COORDINATOR },
    { now, maxDeadline },
  );
  if (openSchedules.length === 0) {
    return { remindersSent: 0, openCount: 0, terms, openSchedules: [] };
  }
  const createdNotifications = await dispatchDeadlineReminders(openSchedules, { includeCoordinators: true });
  return {
    remindersSent: createdNotifications.length,
    openCount: openSchedules.length,
    terms,
    openSchedules,
  };
}

module.exports = {
  notifyStaff,
  notifyActiveCoordinators,
  advisorAssigned,
  slotChangeSubmitted,
  slotChangeWithdrawn,
  graduationPlanSubmitted,
  exitExamRequested,
  mandatoryCourseRemovalRequested,
  extraHoursRequested,
  financialReversalActionNeeded,
  financialReversalRequested,
  getOpenAssignedSchedules,
  sendDeadlineReminders,
  runScheduledDeadlineReminders,
  AUDIENCE,
  PAGES,
};