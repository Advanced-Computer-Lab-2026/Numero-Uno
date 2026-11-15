const service = require('../services/scheduleTemplateService');
const AppError = require('../utils/AppError');
const { isStudentRole } = require('../constants/roles');
const { ok } = require('../utils/response');

// ?term=<termId>&major=CS&semester=3, every filter optional.
async function list(req, res) {
  return ok(res, { templates: await service.listTemplates(req.query) });
}

async function availableOfferings(req, res) {
  return ok(res, { offerings: await service.listAvailableOfferings(req.query.term) });
}

async function get(req, res) {
  return ok(res, { template: await service.getTemplate(req.params.id) });
}

// Req 28: body { academicTerm, major, semester, studyGroup, entries? }. The creator comes from the token.
async function create(req, res) {
  return ok(res, { template: await service.createTemplate(req.body, req.user) }, 201);
}

// Req 29: any of the Req 28 fields; `entries` replaces the whole course list.
async function update(req, res) {
  return ok(res, { template: await service.updateTemplate(req.params.id, req.body, req.user) });
}

// body { published: true | false }
async function setPublication(req, res) {
  return ok(res, { template: await service.setPublication(req.params.id, req.body?.published, req.user) });
}

async function listStudents(req, res) {
  return ok(res, { students: await service.listEligibleStudents(req.params.id) });
}

// Req 30: body { studentIds: [...] }
async function assignStudents(req, res) {
  return ok(res, await service.assignStudents(req.params.id, req.body?.studentIds, req.user));
}

// Req 31 & 49: a student's weekly schedule. /weekly is the signed-in student's own; /weekly/:studentId lets
// staff open any student's (Advisors and Coordinators review, Administrators read only). A student may only
// see their own.
async function getStudentSchedule(req, res) {
  const isStudent = isStudentRole(req.user.role);
  const studentId = req.params.studentId ?? (isStudent ? req.user.id : null);
  if (!studentId) throw new AppError(400, 'Choose a student.');
  if (isStudent && String(studentId) !== req.user.id) throw new AppError(403, 'You can only view your own schedule.');
  return ok(res, await service.getStudentSchedule(studentId, { viewer: req.user }));
}

// Req 32 & 33: the signed-in student's registered courses, credit hours and assigned slots.
async function getRegisteredCourses(req, res) {
  return ok(res, await service.getRegisteredCourses(req.user._id));
}

// Req 34: the groups a normal student could swap into.
async function getEligibleSwapGroups(req, res) {
  return ok(res, { eligibleGroups: await service.getEligibleSwapGroups(req.user._id) });
}

module.exports = {
  availableOfferings,
  list,
  get,
  create,
  update,
  setPublication,
  listStudents,
  assignStudents,
  getStudentSchedule,
  getRegisteredCourses,
  getEligibleSwapGroups
};
