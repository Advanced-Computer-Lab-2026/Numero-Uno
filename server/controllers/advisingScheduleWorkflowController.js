const service = require('../services/advisingScheduleWorkflowService');
const drafts = require('../services/advisingScheduleDraftService');
const { ok } = require('../utils/response');

// These routes sit on the course-draft API (Req 62), whose ids may still name a draft from before the drafts were
// unified; resolveCanonicalId turns them into the shared AdvisingDraft. Each change answers with the updated draft.
const canonicalId = (req) => drafts.resolveCanonicalId(req.params.id, req.user);
const updatedDraft = async (req, id) => ({ draft: await drafts.getDraft(id, req.user) });

// Req 75
const courseSlots = async (req, res) => ok(res, await service.getCourseSlots(await canonicalId(req), req.params.offeringId));

// Req 76 & 77
const setSlot = async (req, res) => {
  const id = await canonicalId(req);
  await service.setCourseSlot(id, req.params.offeringId, req.params.type, req.body?.slotId);
  return ok(res, await updatedDraft(req, id));
};

// Req 78
const removeSlot = async (req, res) => {
  const id = await canonicalId(req);
  await service.removeCourseSlot(id, req.params.offeringId, req.params.type);
  return ok(res, await updatedDraft(req, id));
};

// Req 80
const markReady = async (req, res) => {
  const id = await canonicalId(req);
  await service.markReady(id, req.user);
  return ok(res, await updatedDraft(req, id));
};

// Req 81
const processSchedule = async (req, res) => {
  const id = await canonicalId(req);
  await service.processSchedule(id, req.user);
  return ok(res, await updatedDraft(req, id));
};

// Req 80 & 81: send a ready schedule back to Draft, with a reason ({ reason })
const returnToDraft = async (req, res) => {
  const id = await canonicalId(req);
  await service.returnToDraft(id, req.user, req.body?.reason);
  return ok(res, await updatedDraft(req, id));
};

module.exports = { courseSlots, setSlot, removeSlot, markReady, processSchedule, returnToDraft };
