const termService = require('../services/termService');
const { ok } = require('../utils/response');

// Req 16: only the known term fields are read from the body; the creator comes from req.user (the token).
async function create(req, res) {
  const term = await termService.createTerm(req.body, req.user);
  return ok(res, { term }, 201);
}

async function list(_req, res) {
  return ok(res, { terms: await termService.listTerms() });
}

module.exports = { create, list };
