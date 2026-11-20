const service = require('../services/mandatoryCourseRemovalService');
const { ok } = require('../utils/response');
const list = async (req, res) => ok(res, await service.list(req.query));
const details = async (req, res) => ok(res, await service.getById(req.params.id));
const options = async (_req, res) => ok(res, await service.filterOptions());
const decide = async (req, res) => ok(res, await service.decide(req.params.id, req.body || {}, req.user));
module.exports = { list, details, options, decide };
