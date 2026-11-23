const notificationService = require('../services/notificationService');
const staffNotificationService = require('../services/staffNotificationService');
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

// Req 121: list assigned schedules that remain open before the advising deadline.
async function openSchedules(req, res) {
  return ok(res, await staffNotificationService.getOpenAssignedSchedules(req.user, { termId: req.query.termId }));
}

// Req 121: send deadline reminders before the advising deadline for open assigned schedules.
async function sendDeadlineReminders(req, res) {
  return ok(res, await staffNotificationService.sendDeadlineReminders(req.user, { termId: req.body?.termId }));
}

module.exports = { list, markRead, markAllRead, openSchedules, sendDeadlineReminders };
