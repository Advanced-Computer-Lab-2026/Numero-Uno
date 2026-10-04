const courseService = require('../services/courseService');
const courseImportService = require('../services/courseImportService');
const { ok } = require('../utils/response');

// Req 18: only the known course fields are read from the body; the creator comes from req.user (the token).
async function create(req, res) {
  const course = await courseService.createCourse(req.body, req.user);
  return ok(res, { course }, 201);
}

// Req 20: only the known course fields are read from the body; fields left out keep their current values.
async function update(req, res) {
  const course = await courseService.updateCourse(req.params.id, req.body);
  return ok(res, { course });
}

// Req 21: responds with { course: { id, code } }, what was deleted.
async function remove(req, res) {
  const course = await courseService.deleteCourse(req.params.id);
  return ok(res, { course });
}

// Req 128: body { csv, dryRun }. Always responds with the report: what was (or would be) created and updated,
// and every problem by row. With any problem, nothing is written.
async function importCsv(req, res) {
  const report = await courseImportService.importCourses(req.body, req.user);
  return ok(res, { report });
}

async function list(_req, res) {
  return ok(res, { courses: await courseService.listCourses() });
}

module.exports = { create, update, remove, importCsv, list };
