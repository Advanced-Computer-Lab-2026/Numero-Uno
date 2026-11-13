const service = require('../services/graduationPlanService');
const { ok } = require('../utils/response');

// Express 5 forwards rejected promises to the error handler, so these need no try/catch.

// Req 103: the terms, limits and courses an Advisor plans with for one of their advising students.
async function planningOptions(req, res) {
  return ok(res, await service.getPlanningOptions(req.user, req.params.studentId));
}

// Req 103
async function create(req, res) {
  return ok(res, { plan: await service.createPlan(req.user, req.body) }, 201);
}

// Req 106
async function listMyDrafts(req, res) {
  return ok(res, { plans: await service.listMyDrafts(req.user) });
}

// Req 110, 111
async function listSubmitted(req, res) {
  const [plans, filterOptions] = await Promise.all([
    service.listSubmittedPlans(req.user, req.query),
    service.getSubmittedFilterOptions(req.user),
  ]);
  return ok(res, { plans, filterOptions });
}

// Req 114
async function getMine(req, res) {
  return ok(res, { plan: await service.getMyAcceptedPlan(req.user) });
}

async function get(req, res) {
  return ok(res, { plan: await service.getPlan(req.user, req.params.id) });
}

// Req 104
async function update(req, res) {
  return ok(res, { plan: await service.updatePlan(req.user, req.params.id, req.body) });
}

// Req 105
async function remove(req, res) {
  await service.deletePlan(req.user, req.params.id);
  return ok(res, { deleted: true });
}

// Req 107
async function submit(req, res) {
  return ok(res, { plan: await service.submitPlan(req.user, req.params.id) });
}

// Req 113
async function decide(req, res) {
  return ok(res, { plan: await service.decidePlan(req.user, req.params.id, req.body) });
}

module.exports = { planningOptions, create, listMyDrafts, listSubmitted, getMine, get, update, remove, submit, decide };
