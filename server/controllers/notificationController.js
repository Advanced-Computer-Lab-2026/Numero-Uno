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

module.exports = { list, markRead, markAllRead };
