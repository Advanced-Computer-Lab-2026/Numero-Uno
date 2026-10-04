const courseService = require('../services/courseService');
const { ok } = require('../utils/response');

// Req 18: only the known course fields are read from the body; the creator comes from req.user (the token).
async function create(req, res) {
  const course = await courseService.createCourse(req.body, req.user);
  return ok(res, { course }, 201);
}

async function list(_req, res) {
  return ok(res, { courses: await courseService.listCourses() });
}

module.exports = { create, list };
