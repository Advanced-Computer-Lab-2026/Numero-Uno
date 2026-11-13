const scheduleActivityService = require('../services/scheduleActivityService');
const { ok } = require('../utils/response');

// Req 123: read-only. Entries are written by the system (scheduleActivityService.record), never by a request.

// Req 124: ?action=processed|reopened and ?from= / ?to= narrow the list. Req 125: ?search= looks in the
// student ID and the staff member's name and GUC email. All four are optional and combine.
async function listAll(req, res) {
  return ok(res, await scheduleActivityService.listAll(req.query));
}

async function listForStudent(req, res) {
  return ok(res, await scheduleActivityService.listForStudent(req.params.studentId, req.query));
}

module.exports = { listAll, listForStudent };
