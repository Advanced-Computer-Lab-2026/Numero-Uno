const authService = require('../services/authService');
const { ok } = require('../utils/response');

// Thin by design: parse the request, call the service, wrap the result.
async function login(req, res) {
  const result = await authService.login(req.body ?? {});
  return ok(res, result);
}

module.exports = { login };
