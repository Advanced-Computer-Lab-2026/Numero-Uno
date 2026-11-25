const pendingWorkService = require('../services/pendingWorkService');
const { ok } = require('../utils/response');

// Req 122: ?term=<academic term id> (optional; defaults to the running term).
// Resolves with { term, terms, generatedAt, students }.
async function getDashboard(req, res) {
  return ok(res, await pendingWorkService.getDashboard(req.query));
}

module.exports = { getDashboard };
