const advisingStudentService = require('../services/advisingStudentService');
const transcriptPdfService = require('../services/transcriptPdfService');
const timeMachineService = require('../services/timeMachineService');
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

// Req 56: the same transcript as a PDF download.
async function transcriptPdf(req, res, next) {
  try {
    const result = await advisingStudentService.getStudentTranscript(req.params.id, req.query.academicYear);
    const pdf = await transcriptPdfService.buildTranscriptPdf(result);
    const fileName = `transcript-${result.student.studentId ?? result.student.id}-${result.academicYear.replace('/', '-')}.pdf`;

    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${fileName}"` });
    return res.send(pdf);
  } catch (error) {
    next(error);
  }
}

// Req 61: failed and unattended courses that are mandatory-course candidates.
async function mandatoryCourses(req, res, next) {
  try {
    return ok(res, { courses: await advisingStudentService.getMandatoryCandidates(req.params.id) });
  } catch (error) {
    next(error);
  }
}

// Req 118: send a probation warning email after two consecutive probation semesters.
async function sendProbationWarning(req, res, next) {
  try {
    return ok(res, await advisingStudentService.sendProbationWarning(req.params.id));
  } catch (error) {
    next(error);
  }
}

// Graduation Time Machine: the student's courses, statuses and prerequisites for what-if scenarios.
async function timeMachine(req, res) {
  return ok(res, await timeMachineService.getTimeMachine(req.params.id));
}

module.exports = {
  list,
  timeMachine,
  details,
  transcriptYears,
  transcript,
  transcriptPdf,
  mandatoryCourses,
  sendProbationWarning,
};