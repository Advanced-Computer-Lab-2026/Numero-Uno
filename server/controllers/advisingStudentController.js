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

// Req 55: academic years available for the student's transcript.
async function transcriptYears(req, res, next) {
  try {
    return ok(res, { years: await advisingStudentService.getTranscriptAcademicYears(req.params.id) });
  } catch (error) {
    next(error);
  }
}

// Req 55: the student's transcript for the selected academic year.
async function transcript(req, res, next) {
  try {
    return ok(res, {
      transcript: await advisingStudentService.getStudentTranscript(req.params.id, req.query.academicYear),
    });
  } catch (error) {
    next(error);
  }
}

module.exports = { list, details, transcriptYears, transcript };
