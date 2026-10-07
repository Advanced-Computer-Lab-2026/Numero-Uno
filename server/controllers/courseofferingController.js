const service = require('../services/courseofferingService');
const { ok } = require('../utils/response');

// Req 22: only the known fields are read from the body; the creator comes from req.user (the token).
async function create(req, res) {
  return ok(res, { offering: await service.createCourseOffering(req.body, req.user) }, 201);
}

// Req 23: ?term=<termId>. Administrators see every offering, everyone else only published ones.
async function list(req, res) {
  return ok(res, { offerings: await service.listOfferings(req.query, req.user) });
}

async function get(req, res) {
  return ok(res, { offering: await service.getOffering(req.params.id, req.user) });
}

// Req 25: instructors and eligible groups.
async function update(req, res) {
  return ok(res, { offering: await service.updateCourseOffering(req.params.id, req.body) });
}

async function addSlot(req, res) {
  return ok(res, { offering: await service.addSlot(req.params.id, req.body) }, 201);
}

async function updateSlot(req, res) {
  return ok(res, { offering: await service.updateSlot(req.params.id, req.params.slotId, req.body) });
}

// Req 26
async function remove(req, res) {
  return ok(res, { offering: await service.deleteCourseOffering(req.params.id) });
}

async function removeSlot(req, res) {
  return ok(res, { offering: await service.deleteSlot(req.params.id, req.params.slotId) });
}

// Req 27: body { academicTerm, published, offerings? }
async function setPublication(req, res) {
  return ok(res, { result: await service.setPublication(req.body) });
}

async function listInstructors(_req, res) {
  return ok(res, { instructors: await service.listInstructors() });
}

module.exports = { create, list, get, update, addSlot, updateSlot, remove, removeSlot, setPublication, listInstructors };
