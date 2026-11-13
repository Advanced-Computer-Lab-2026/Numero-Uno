const scheduleActivityService = require('../services/scheduleActivityService');
const { ok } = require('../utils/response');

// Req 123: read-only. Entries are written by the system (scheduleActivityService.record), never by a request.

async function listAll(_req, res) {
  return ok(res, await scheduleActivityService.listAll());
}

async function listForStudent(req, res) {
  return ok(res, await scheduleActivityService.listForStudent(req.params.studentId));
}

module.exports = { listAll, listForStudent };
