const service = require('../services/scheduleTemplateService');
const { ok } = require('../utils/response');

// ?term=<termId>&major=CS&semester=3, every filter optional.
async function list(req, res) {
  return ok(res, { templates: await service.listTemplates(req.query) });
}

async function get(req, res) {
  return ok(res, { template: await service.getTemplate(req.params.id) });
}

// Req 28: body { academicTerm, major, semester, studyGroup, entries? }. The creator comes from the token.
async function create(req, res) {
  return ok(res, { template: await service.createTemplate(req.body, req.user) }, 201);
}

module.exports = { list, get, create };
