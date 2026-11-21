const service = require('../services/offeringDuplicationService');
const { ok } = require('../utils/response');

// Req 24: body { sourceAcademicYear, sourceSeason, targetTerm }; the creator of the copies comes from req.user
// (the token). 201 when at least one offering was copied, 200 when every one was skipped.
async function duplicate(req, res) {
  const duplication = await service.duplicateOfferings(req.body, req.user);
  return ok(res, { duplication }, duplication.copied.length ? 201 : 200);
}

module.exports = { duplicate };
