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

// Req 29: any of the Req 28 fields; `entries` replaces the whole course list.
async function update(req, res) {
  return ok(res, { template: await service.updateTemplate(req.params.id, req.body, req.user) });
}

// body { published: true | false }
async function setPublication(req, res) {
  return ok(res, { template: await service.setPublication(req.params.id, req.body?.published, req.user) });
}

async function listStudents(req, res) {
  return ok(res, { students: await service.listEligibleStudents(req.params.id) });
}

// Req 30: body { studentIds: [...] }
async function assignStudents(req, res) {
  return ok(res, await service.assignStudents(req.params.id, req.body?.studentIds, req.user));
}

module.exports = { list, get, create, update, setPublication, listStudents, assignStudents };
