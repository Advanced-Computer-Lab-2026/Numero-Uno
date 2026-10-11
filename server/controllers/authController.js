const authService = require('../services/authService');
const passwordResetService = require('../services/passwordResetService');
const { ok } = require('../utils/response');

// Thin by design: parse the request, call the service, wrap the result.
async function login(req, res) {
  const result = await authService.login(req.body ?? {});
  return ok(res, result);
}

async function logout(req, res) {
  const result = await authService.logout(req.auth.id);
  return ok(res, result);
}

async function forgotPassword(req, res) {
  const result = await passwordResetService.requestReset(req.body ?? {});
  return ok(res, result);
}

async function resetPassword(req, res) {
  const result = await passwordResetService.resetPassword(req.body ?? {});
  return ok(res, result);
}

module.exports = { login, logout, forgotPassword, resetPassword };
