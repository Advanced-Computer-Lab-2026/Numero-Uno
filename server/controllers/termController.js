const termService = require('../services/termService');
const { ok } = require('../utils/response');

// Req 16: only the known term fields are read from the body; the creator comes from req.user (the token).
async function create(req, res) {
  const term = await termService.createTerm(req.body, req.user);
  return ok(res, { term }, 201);
}

// Req 17: only the known term fields are read from the body; fields left out keep their current values.
async function update(req, res) {
  const term = await termService.updateTerm(req.params.id, req.body);
  return ok(res, { term });
}

async function list(_req, res) {
  return ok(res, { terms: await termService.listTerms() });
}

module.exports = { create, update, list };
