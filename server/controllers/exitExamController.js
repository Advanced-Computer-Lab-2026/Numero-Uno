const exitExamService = require('../services/exitExamService');
const { ok } = require('../utils/response');

// Req 108: the student's exit-exam requests and whether a new one can be made.
// Resolves with { student, eligibility, requests }.
async function listForStudent(req, res) {
  return ok(res, await exitExamService.getForStudent(req.params.studentId));
}

// Req 108: body { courseId, reason }. The Advisor making the request is the logged-in user.
async function create(req, res) {
  const request = await exitExamService.createRequest(req.params.studentId, req.body, req.user);
  return ok(res, { request }, 201);
}

// Req 109: every request, pending first; ?status=pending|approved|rejected narrows it. Resolves with { requests }.
async function listAll(req, res) {
  return ok(res, await exitExamService.listAll(req.query));
}

// Req 109: body { decision: 'approve' | 'reject', note }. The deciding Coordinator is the logged-in user.
async function decide(req, res) {
  const request = await exitExamService.decide(req.params.id, req.body, req.user);
  return ok(res, { request });
}

module.exports = { listForStudent, create, listAll, decide };
