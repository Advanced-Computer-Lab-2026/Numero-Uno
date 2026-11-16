const notificationService = require('../services/notificationService');
const { ok } = require('../utils/response');

// Like the profile controller, these use only req.user (from the verified token) and the :id of the
// notification itself. No user id is ever read from the query, body or headers.

async function list(req, res) {
  return ok(res, await notificationService.listOwn(req.user));
}

async function markRead(req, res) {
  const notification = await notificationService.markOwnRead(req.user, req.params.id);
  return ok(res, { notification });
}

async function markAllRead(req, res) {
  return ok(res, await notificationService.markAllOwnRead(req.user));
}

// Req 119: an Advising Student submits or withdraws a slot-change request and notifies their assigned Advisor.
async function recordSlotChange(req, res, next) {
  try {
    return ok(res, await notificationService.recordSlotChangeEvent(req.user, req.body || {}), 201);
  } catch (error) {
    return next(error);
  }
}

// Req 120: notify active Coordinators when an action-requiring request (mandatory-course removal, financial reversal, etc.) is submitted.
async function notifyCoordinatorAction(req, res, next) {
  try {
    const { category, studentId, summary } = req.body || {};
    const created = await notificationService.notifyCoordinatorsRequestAction({
      category,
      actor: req.user,
      student: studentId,
      summary,
    });
    return ok(res, { notified: created.length, notifiedCount: created.length }, 201);
  } catch (error) {
    return next(error);
  }
}

// Req 121: list assigned schedules that remain open before the advising deadline.
async function openSchedules(req, res, next) {
  try {
    return ok(res, await notificationService.getOpenAssignedSchedules(req.user, { termId: req.query.termId }));
  } catch (error) {
    return next(error);
  }
}

// Req 121: send reminders to Advisors / Coordinators before the advising deadline for open assigned schedules.
async function sendDeadlineReminders(req, res, next) {
  try {
    return ok(res, await notificationService.sendDeadlineReminders(req.user, { termId: req.body?.termId }));
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  list,
  markRead,
  markAllRead,
  recordSlotChange,
  notifyCoordinatorAction,
  openSchedules,
  sendDeadlineReminders,
};
