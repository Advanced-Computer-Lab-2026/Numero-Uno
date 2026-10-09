const advisingStudentService = require('../services/advisingStudentService');
const { ok } = require('../utils/response');

async function list(req, res, next) {
  try {
    const [students, filterOptions] = await Promise.all([
      advisingStudentService.listAdvisingStudents(req.query),
      advisingStudentService.getFilterOptions(),
    ]);
    return ok(res, { students, filterOptions });
  } catch (error) {
    next(error);
  }
}

async function details(req, res, next) {
  try {
    return ok(res, { student: await advisingStudentService.getAdvisingStudent(req.params.id) });
  } catch (error) {
    next(error);
  }
}

module.exports = { list, details };
