const service = require('../services/advisingScheduleDraftService');
const { ok } = require('../utils/response');

const context = async (_req, res) => ok(res, await service.getContext());
const create = async (req, res) => ok(res, { draft: await service.createDraft(req.body ?? {}, req.user) });
const get = async (req, res) => ok(res, { draft: await service.getDraft(req.params.id, req.user) });
const eligible = async (req, res) => ok(res, { courses: await service.getEligibleCourses(req.params.id, req.user) });
const mandatory = async (req, res) => ok(res, { courses: await service.getMandatoryCourses(req.params.id, req.user) });
const addMandatory = async (req, res) => ok(res, { draft: await service.addMandatoryCourse(req.params.id, req.body?.offeringId, req.user) });
const add = async (req, res) => ok(res, { draft: await service.addNonMandatoryCourse(req.params.id, req.body?.offeringId, req.user) });
const remove = async (req, res) => ok(res, { draft: await service.removeNonMandatoryCourse(req.params.id, req.params.offeringId, req.user) });
const save = async (req, res) => ok(res, { draft: await service.saveDraft(req.params.id, req.user) });
const setBachelorProject = async (req, res) => ok(res, { draft: await service.setBachelorProject(req.params.id, req.body ?? {}, req.user) });

module.exports = { context, create, get, eligible, mandatory, addMandatory, add, remove, save, setBachelorProject };
