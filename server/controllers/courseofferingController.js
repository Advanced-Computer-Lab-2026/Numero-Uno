const service = require('../services/courseofferingService');
const { ok } = require('../utils/response');
const { termLabel } = require('../utils/termRules');

// Every write returns the same shape as a read: the detail screen can keep showing the course and term.
async function describe(offering) {
  await offering.populate([
    { path: 'course' },
    { path: 'academicTerm' },
    { path: 'instructors', select: 'fullName email role' },
  ]);
  const dto = offering.toObject();
  dto.id = offering.id;
  if (dto.academicTerm) dto.academicTerm.label = termLabel(dto.academicTerm);
  dto.slots = dto.slots.map((slot) => ({ ...slot, remainingCapacity: slot.maxCapacity - slot.assignedStudentCount }));
  return dto;
}

// Req 22: only the known fields are read from the body; the creator comes from req.user (the token).
async function create(req, res) {
  return ok(res, { offering: await describe(await service.createCourseOffering(req.body, req.user)) }, 201);
}

// Req 23: ?term=<termId>, Administrator management only.
async function list(req, res) {
  return ok(res, { offerings: await Promise.all((await service.listOfferings(req.query, req.user)).map(describe)) });
}

async function get(req, res) {
  return ok(res, { offering: await describe(await service.getOffering(req.params.id, req.user)) });
}

// Req 25: instructors and eligible groups.
async function update(req, res) {
  return ok(res, { offering: await describe(await service.updateCourseOffering(req.params.id, req.body)) });
}

async function addSlot(req, res) {
  return ok(res, { offering: await describe(await service.addSlot(req.params.id, req.body)) }, 201);
}

async function updateSlot(req, res) {
  return ok(res, { offering: await describe(await service.updateSlot(req.params.id, req.params.slotId, req.body)) });
}

// Req 26
async function remove(req, res) {
  return ok(res, { offering: await describe(await service.deleteCourseOffering(req.params.id)) });
}

async function removeSlot(req, res) {
  return ok(res, { offering: await describe(await service.deleteSlot(req.params.id, req.params.slotId)) });
}

// Req 27: body { academicTerm, published, offerings? }
async function setPublication(req, res) {
  return ok(res, { result: await Promise.all((await service.setPublication(req.body)).map(describe)) });
}

async function listInstructors(_req, res) {
  return ok(res, { instructors: await service.listInstructors() });
}

module.exports = { create, list, get, update, addSlot, updateSlot, remove, removeSlot, setPublication, listInstructors };
