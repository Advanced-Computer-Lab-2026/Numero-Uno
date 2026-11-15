const service = require('../services/advisingScheduleWorkflowService');
const { ok } = require('../utils/response');

// Req 75
const courseSlots = async (req, res) => ok(res, await service.getCourseSlots(req.params.id, req.params.offeringId));

module.exports = { courseSlots };
