const mongoose = require('mongoose');
const Notification = require('../models/Notification');
const User = require('../models/User');
const AcademicTerm = require('../models/AcademicTerm');
const AdvisingDraft = require('../models/AdvisingDraft');
const AppError = require('../utils/AppError');
const { ROLES } = require('../constants/roles');
const { termLabel } = require('../utils/termRules');
const { getScheduleStatus } = require('./advisingStudentOverviewService');

// Newest N only; paging is out of scope for now but the list must never grow unbounded.
const LIST_LIMIT = 100;

const NOT_FOUND = 'Notification not found.';

// The shape sent to the client. `recipient` is left out: it is always the caller.
const toDto = (n) => ({ id: n.id, type: n.type, message: n.message, read: n.read, createdAt: n.createdAt });

const studentLabel = (student) =>
  `${student.fullName} (${student.studentId || student.email || 'no ID'})`;

// Like profileService, every read/write here takes the authenticated user (from the verified token)
// and puts `recipient: user._id` in the query itself. There is no way to name another user's
// notifications, and no separate "is this yours?" check that could be forgotten.

async function listOwn(user) {
  const [notifications, unreadCount] = await Promise.all([
    Notification.find({ recipient: user._id }).sort({ createdAt: -1 }).limit(LIST_LIMIT),
    Notification.countDocuments({ recipient: user._id, read: false }),
  ]);
  return { notifications: notifications.map(toDto), unreadCount };
}

// Idempotent: marking an already-read notification returns it unchanged. Someone else's notification
// and one that doesn't exist look identical (404), so ids can't be probed.
async function markOwnRead(user, id) {
  if (!mongoose.isValidObjectId(id)) throw new AppError(404, NOT_FOUND);
  const notification = await Notification.findOneAndUpdate(
    { _id: id, recipient: user._id },
    { read: true },
    { returnDocument: 'after' },
  );
  if (!notification) throw new AppError(404, NOT_FOUND);
  return toDto(notification);
}

async function markAllOwnRead(user) {
  const { modifiedCount } = await Notification.updateMany(
    { recipient: user._id, read: false },
    { read: true },
  );
  return { updated: modifiedCount };
}

// The entry point for later requirements (swap requests, approval decisions, ...) to notify a user.
// Not called by anything in Req 5 itself; it keeps "how a notification is created" in one place.
async function createNotification({ recipient, message, type }) {
  return Notification.create({ recipient, message: typeof message === 'string' ? message.slice(0, 500) : message, type });
}

// ---- Req 119: Advisor notifications for student assignment and slot-change requests ----

async function notifyAdvisorStudentAssigned({ advisorId, student }) {
  const recipientId = advisorId || student?.advisor?._id || student?.advisor;
  if (!recipientId || !student) return null;
  return createNotification({
    recipient: recipientId,
    type: 'advisor_assignment',
    message: `You have been assigned advising student ${studentLabel(student)}.`,
  });
}

async function notifyAdvisorSlotChange({ advisorId, student, action, courseCode, slotType }) {
  if (!['submitted', 'withdrawn'].includes(action)) {
    throw new AppError(400, 'Slot-change action must be submitted or withdrawn.');
  }
  const resolvedStudent =
    student && student.fullName
      ? student
      : await User.findById(student).select('fullName studentId email advisor');
  if (!resolvedStudent) throw new AppError(404, 'Advising student not found.');

  const recipientId = advisorId || resolvedStudent.advisor?._id || resolvedStudent.advisor;
  if (!recipientId) throw new AppError(409, 'This advising student does not have an assigned Advisor.');

  const coursePart = typeof courseCode === 'string' && courseCode.trim()
    ? ` for ${courseCode.trim()}${typeof slotType === 'string' && slotType.trim() ? ` (${slotType.trim()})` : ''}`
    : '';
  const verb = action === 'submitted' ? 'submitted a slot-change request' : 'withdrew their slot-change request';
  return createNotification({
    recipient: recipientId,
    type: 'slot_change_request',
    message: `Assigned student ${studentLabel(resolvedStudent)} ${verb}${coursePart}.`,
  });
}

// Allows an advising student (or workflow handler) to record a slot-change request submission or withdrawal
// and notify the assigned Advisor (Req 119).
async function recordSlotChangeEvent(user, { action, courseCode, slotType } = {}) {
  if (user.role !== ROLES.ADVISING_STUDENT) {
    throw new AppError(403, 'Only an Advising Student may submit or withdraw a slot-change request.');
  }
  const normalizedAction = typeof action === 'string' ? action.trim().toLowerCase() : '';
  if (!['submit', 'submitted', 'withdraw', 'withdrawn'].includes(normalizedAction)) {
    throw new AppError(400, 'Action must be submit or withdraw.');
  }
  const eventAction = normalizedAction.startsWith('submit') ? 'submitted' : 'withdrawn';
  const student = await User.findById(user._id);
  if (!student || !student.advisor) {
    throw new AppError(409, 'You do not have an assigned Advisor to notify.');
  }

  if (eventAction === 'submitted') {
    student.pendingRequestType = 'Slot change';
    student.scheduleStatus = 'Change Request Pending';
    student.blockingStep = 'Advisor review';
  } else if (student.pendingRequestType === 'Slot change') {
    student.pendingRequestType = undefined;
    if (student.scheduleStatus === 'Change Request Pending') {
      student.scheduleStatus = 'Ready for Student Review';
      student.blockingStep = 'Student review';
    }
  }
  await student.save();

  const notification = await notifyAdvisorSlotChange({
    advisorId: student.advisor,
    student,
    action: eventAction,
    courseCode,
    slotType,
  });
  return { action: eventAction, notification: toDto(notification) };
}

// ---- Req 120: Coordinator notifications for graduation plans and action-requiring requests ----

const COORDINATOR_REQUEST_LABELS = Object.freeze({
  graduation_plan: 'graduation plan',
  exit_exam: 'exit-exam request',
  mandatory_course_removal: 'mandatory-course removal request',
  extra_hours: 'extra-hours request',
  financial_reversal: 'financial-reversal request',
});

async function notifyCoordinators({ type = 'coordinator_action', message }) {
  const coordinators = await User.find({ role: ROLES.COORDINATOR, isActive: true }).select('_id');
  return Promise.all(
    coordinators.map((coordinator) =>
      createNotification({
        recipient: coordinator._id,
        type,
        message,
      }),
    ),
  );
}

async function notifyCoordinatorsRequestAction({ category, actor, student, summary }) {
  const label = COORDINATOR_REQUEST_LABELS[category];
  if (!label) {
    throw new AppError(
      400,
      `Category must be one of: ${Object.keys(COORDINATOR_REQUEST_LABELS).join(', ')}.`,
    );
  }
  const resolvedStudent =
    student && student.fullName
      ? student
      : await User.findOne({ _id: student, role: ROLES.ADVISING_STUDENT }).select('fullName studentId email');
  if (!resolvedStudent) throw new AppError(404, 'Advising student not found.');

  const actorName = actor?.fullName || 'An Advisor';
  const detailText = typeof summary === 'string' && summary.trim() ? ` (${summary.trim()})` : '';
  const message =
    category === 'graduation_plan'
      ? `${actorName} submitted a graduation plan for ${resolvedStudent.fullName} (${resolvedStudent.studentId ?? 'no ID'}).`
      : `${actorName} submitted a ${label}${detailText} for ${studentLabel(resolvedStudent)} requiring Coordinator action.`;

  return notifyCoordinators({ type: category, message });
}

// ---- Req 121: Reminders before the advising deadline for assigned schedules that remain open ----

function assertStaff(user) {
  if (![ROLES.ADVISOR, ROLES.COORDINATOR].includes(user?.role)) {
    throw new AppError(403, 'Only Advisors and Coordinators may access advising deadline reminders.');
  }
}

async function getOpenAssignedSchedules(user, { termId, now = new Date() } = {}) {
  assertStaff(user);

  const termQuery = { advisingDeadline: { $gt: now } };
  if (termId !== undefined && termId !== '') {
    if (!mongoose.isObjectIdOrHexString(termId)) throw new AppError(400, 'Invalid academic term id.');
    termQuery._id = termId;
  }

  const upcomingTerms = await AcademicTerm.find(termQuery).sort({ advisingDeadline: 1 });
  const studentQuery = {
    role: ROLES.ADVISING_STUDENT,
    isActive: true,
    advisor: user.role === ROLES.ADVISOR ? user._id : { $ne: null },
  };
  const students = await User.find(studentQuery)
    .populate('advisor', 'fullName email isActive isAdvisorInSystem')
    .sort({ fullName: 1, studentId: 1 });

  const openSchedules = [];
  for (const term of upcomingTerms) {
    const drafts = await AdvisingDraft.find({
      academicTerm: term._id,
      student: { $in: students.map((s) => s._id) },
    }).select('student status updatedAt');
    const draftByStudent = new Map(drafts.map((d) => [String(d.student), d]));

    for (const student of students) {
      if (!student.advisor) continue;
      const draft = draftByStudent.get(student.id);
      const derivedStatus = draft ? draft.status : await getScheduleStatus(student);
      if (derivedStatus === 'Processed') continue;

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
        scheduleStatus: derivedStatus || 'Not Started',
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

async function createUniqueUnreadReminder({ recipient, message }) {
  const existing = await Notification.findOne({
    recipient,
    type: 'deadline_reminder',
    message,
    read: false,
  });
  if (existing) return { notification: existing, created: false };
  const notification = await createNotification({
    recipient,
    type: 'deadline_reminder',
    message,
  });
  return { notification, created: true };
}

async function sendDeadlineReminders(user, { termId, now = new Date() } = {}) {
  assertStaff(user);
  const { terms, openSchedules } = await getOpenAssignedSchedules(user, { termId, now });

  if (openSchedules.length === 0) {
    return {
      remindersSent: 0,
      remindersCreated: 0,
      openCount: 0,
      openSchedulesCount: 0,
      terms,
      openSchedules: [],
    };
  }

  // Group open schedules by term so each reminder clearly names the term and its advising deadline.
  const byTerm = new Map();
  for (const item of openSchedules) {
    if (!byTerm.has(item.term.id)) byTerm.set(item.term.id, { term: item.term, items: [] });
    byTerm.get(item.term.id).items.push(item);
  }

  const createdNotifications = [];

  for (const { term, items } of byTerm.values()) {
    const deadlineDate = new Date(term.advisingDeadline).toISOString().slice(0, 10);

    // Group by assigned Advisor so each Advisor gets a reminder for their own assigned open schedules.
    const byAdvisor = new Map();
    for (const item of items) {
      if (!byAdvisor.has(item.advisor.id)) byAdvisor.set(item.advisor.id, []);
      byAdvisor.get(item.advisor.id).push(item);
    }

    for (const [advisorId, advisorItems] of byAdvisor.entries()) {
      const names = advisorItems.map((entry) => `${entry.student.fullName} (${entry.student.studentId ?? entry.student.email})`).join(', ');
      const message = `Reminder before the ${term.label} advising deadline (${deadlineDate}): ${advisorItems.length} assigned schedule(s) remain open — ${names}.`.slice(0, 500);
      const res = await createUniqueUnreadReminder({ recipient: advisorId, message });
      if (res.created) createdNotifications.push(res.notification);
    }

    // When triggered by a Coordinator (or when notifying Coordinators of open assigned schedules), notify active Coordinators too.
    if (user.role === ROLES.COORDINATOR) {
      const coordinators = await User.find({ role: ROLES.COORDINATOR, isActive: true }).select('_id');
      const names = items.map((entry) => `${entry.student.fullName} (${entry.student.studentId ?? entry.student.email})`).join(', ');
      const message = `Reminder before the ${term.label} advising deadline (${deadlineDate}): ${items.length} assigned schedule(s) across ${byAdvisor.size} Advisor(s) remain open — ${names}.`.slice(0, 500);
      for (const coordinator of coordinators) {
        const res = await createUniqueUnreadReminder({ recipient: coordinator._id, message });
        if (res.created) createdNotifications.push(res.notification);
      }
    }
  }

  return {
    remindersSent: createdNotifications.length,
    remindersCreated: createdNotifications.length,
    openCount: openSchedules.length,
    openSchedulesCount: openSchedules.length,
    terms,
    openSchedules,
  };
}

module.exports = {
  listOwn,
  markOwnRead,
  markAllOwnRead,
  createNotification,
  notifyAdvisorStudentAssigned,
  notifyAdvisorSlotChange,
  recordSlotChangeEvent,
  notifyCoordinators,
  notifyCoordinatorsRequestAction,
  getOpenAssignedSchedules,
  sendDeadlineReminders,
  COORDINATOR_REQUEST_LABELS,
};
