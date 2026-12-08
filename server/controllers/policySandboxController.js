const policySandboxService = require('../services/policySandboxService');
const { ok } = require('../utils/response');

// Policy Sandbox: every advising student's limit and courses, for trying a credit-hour rule change.
async function sandbox(_req, res) {
  return ok(res, await policySandboxService.getPolicySandbox());
}

module.exports = { sandbox };
