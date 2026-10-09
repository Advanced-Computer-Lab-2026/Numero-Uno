const service = require('../services/scheduleTemplateService');
const { ok } = require('../utils/response');

// ?term=<termId>&major=CS&semester=3, every filter optional.
async function list(req, res) {
  return ok(res, { templates: await service.listTemplates(req.query) });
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

// Req 31 & 49: View Schedule (Weekly Calendar Access)
async function getStudentSchedule(req, res, next) {
  try {
    const targetStudentId = req.params.studentId;
    const requestingUserId = req.user?._id || req.user?.id;

    if (!targetStudentId) {
      throw new AppError(400, 'Student ID is required.');
    }

    // Privacy check: Students can only view their own schedule
    if (req.user.role === 'normal_student' || req.user.role === 'advising_student') {
      if (String(targetStudentId) !== String(requestingUserId)) {
        throw new AppError(403, 'You are not authorized to view another student\'s schedule.');
      }
    }

    const scheduleData = await service.getStudentSchedule(req.user, targetStudentId);
    return ok(res, scheduleData);
  } catch (error) {
    next(error);
  }
}

// Req 32 & 33: View Registered Courses & Slot Details
async function getRegisteredCourses(req, res, next) {
  try {
    const data = await service.getRegisteredCourses(req.user);
    return ok(res, data);
  } catch (error) {
    next(error);
  }
}

// Req 34: View Eligible Destination Groups for Whole-Schedule Swap
async function getEligibleSwapGroups(req, res, next) {
  try {
    const groups = await service.getEligibleSwapGroups(req.user);
    return ok(res, { eligibleGroups: groups || [] });
  } catch (error) {
    next(error);
  }
}

module.exports = {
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
