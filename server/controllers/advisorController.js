const advisorService = require('../services/advisorService');
const workloadBalancerService = require('../services/workloadBalancerService');
const { ok } = require('../utils/response');

async function lookup(req, res, next) {
  try {
    return ok(res, { advisor: await advisorService.findAdvisorByEmail(req.query.email) });
  } catch (error) {
    next(error);
  }
}

async function list(req, res, next) {
  try {
    return ok(res, { advisors: await advisorService.listActiveAdvisors() });
  } catch (error) {
    next(error);
  }
}

async function add(req, res, next) {
  try {
    return ok(res, { advisor: await advisorService.addAdvisor(req.body?.email) });
  } catch (error) {
    next(error);
  }
}

async function remove(req, res, next) {
  try {
    return ok(res, { advisor: await advisorService.removeAdvisor(req.params.id) });
  } catch (error) {
    next(error);
  }
}

async function assign(req, res, next) {
  try {
    return ok(res, { student: await advisorService.assignAdvisorToStudent(req.params.id, req.body?.advisorId, req.user) });
  } catch (error) {
    next(error);
  }
}

// Advisor Workload Balancer: preview a balanced split, apply the chosen moves, or undo them.
async function balancePreview(_req, res) {
  return ok(res, await workloadBalancerService.previewBalance());
}

async function balanceApply(req, res) {
  return ok(res, await workloadBalancerService.applyMoves(req.body?.moves, req.user));
}

async function balanceUndo(req, res) {
  return ok(res, await workloadBalancerService.undoMoves(req.body?.moves, req.user));
}

module.exports = { lookup, list, add, remove, assign, balancePreview, balanceApply, balanceUndo };
