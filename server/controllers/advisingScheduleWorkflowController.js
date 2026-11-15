const service = require('../services/advisingScheduleWorkflowService');
const { ok } = require('../utils/response');

// Req 75
const courseSlots = async (req, res) => ok(res, await service.getCourseSlots(req.params.id, req.params.offeringId));

// Req 76 & 77
const setSlot = async (req, res) => {
  const { id, offeringId, type } = req.params;
  return ok(res, { draft: await service.setCourseSlot(id, offeringId, type, req.body?.slotId, req.user) });
};

// Req 78
const removeSlot = async (req, res) => {
  const { id, offeringId, type } = req.params;
  return ok(res, { draft: await service.removeCourseSlot(id, offeringId, type, req.user) });
};

// Req 80
const markReady = async (req, res) => ok(res, { draft: await service.markReady(req.params.id, req.user) });

// Req 81
const processSchedule = async (req, res) => ok(res, { draft: await service.processSchedule(req.params.id, req.user) });

module.exports = { courseSlots, setSlot, removeSlot, markReady, processSchedule };
