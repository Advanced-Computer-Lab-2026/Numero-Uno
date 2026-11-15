const service = require('../services/swapRequestService');
const { ok } = require('../utils/response');

// Req 35-39. Every handler passes the authenticated user (req.user, from the token) and never a student id from
// the request: a student only ever acts on their own schedule and their own requests.

// Req 35: body { desiredGroupIds: [...] }. Resolves with { request }.
async function submit(req, res) {
  return ok(res, { request: await service.submitRequest(req.user, req.body) }, 201);
}

module.exports = { submit };
