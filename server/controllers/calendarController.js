const service = require('../services/calendarService');
const { ok } = require('../utils/response');

const clientOrigin = () => process.env.CLIENT_ORIGIN || 'http://localhost:5173';

// Req 116
async function status(req, res) {
  return ok(res, await service.getStatus(req.user));
}

async function connect(req, res) {
  return ok(res, { authUrl: service.getAuthorizationUrl(req.user) });
}

// Google redirects the student's browser here, so the answer is a redirect back to the app, never JSON. Only an
// outcome word travels in the URL; no token or personal data does.
async function callback(req, res) {
  try {
    await service.completeAuthorization(req.query);
    return res.redirect(`${clientOrigin()}/?calendar=connected`);
  } catch {
    return res.redirect(`${clientOrigin()}/?calendar=failed`);
  }
}

async function sync(req, res) {
  return ok(res, await service.synchronize(req.user));
}

async function disconnect(req, res) {
  await service.disconnect(req.user);
  return ok(res, { connected: false });
}

module.exports = { status, connect, callback, sync, disconnect };
