const service = require('../services/slotChangeRequestService');
const { ok } = require('../utils/response');

// Req 40-42. Every handler passes the authenticated user (req.user, from the token) and never a student id from
// the request: a student only ever acts on their own schedule and their own requests.

// Req 40: body { courseId, componentType, currentSlotId, note? }. Resolves with { request } (Pending).
async function submit(req, res) {
  return ok(res, { request: await service.submitRequest(req.user, req.body) }, 201);
}

// Req 41: resolves with { schedule: { term, status, advisingDeadline, advisingDeadlinePassed, canRequest,
// unavailableReason, slots }, requests: [...] }, the requests newest first.
async function listMine(req, res) {
  return ok(res, await service.listOwnRequests(req.user));
}

// Req 42: resolves with { request } (now Withdrawn).
async function withdraw(req, res) {
  return ok(res, { request: await service.withdrawRequest(req.user, req.params.id) });
}

// Req 43-45: list, search and filter advising-student slot-change requests for Advisors and Coordinators.
async function list(req, res) {
  return ok(res, await service.listForStaff(req.user, req.query));
}

// Req 46 & 47: open one request's details and compare current slot with alternatives, seats and clashes.
async function details(req, res) {
  return ok(res, await service.getRequestDetail(req.user, req.params.id));
}

// Req 48: approve or reject a pending request with optional response note.
async function decide(req, res) {
  return ok(res, await service.decideRequest(req.user, req.params.id, req.body || {}));
}

module.exports = { submit, listMine, withdraw, list, details, decide };
