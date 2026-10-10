const schedulingPreferenceService = require('../services/schedulingPreferenceService');
const { ok } = require('../utils/response');

// Req 57: the signed-in Advising Student's preferences for the current advising term.
async function getMine(req, res, next) {
  try {
    return ok(res, await schedulingPreferenceService.getMyPreferences(req.auth.id));
  } catch (error) {
    next(error);
  }
}

// Req 57: submit or update them before the advising deadline.
async function saveMine(req, res, next) {
  try {
    return ok(res, await schedulingPreferenceService.saveMyPreferences(req.auth.id, req.body));
  } catch (error) {
    next(error);
  }
}

// Req 58: an advising student's submitted preferences, for Advisors and Coordinators.
async function getForStudent(req, res, next) {
  try {
    return ok(res, await schedulingPreferenceService.getStudentPreferences(req.params.id));
  } catch (error) {
    next(error);
  }
}

module.exports = { getMine, saveMine, getForStudent };
