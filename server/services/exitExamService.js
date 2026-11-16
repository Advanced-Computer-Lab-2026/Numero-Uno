const mongoose = require('mongoose');
const ExitExamRequest = require('../models/ExitExamRequest');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const { ROLES } = require('../constants/roles');
const { getMandatoryCandidates } = require('./advisingStudentService');
const { notifyCoordinatorsRequestAction } = require('./notificationService');

const { EXIT_EXAM_STATUSES, OPEN_STATUSES, REASON_MAX_LENGTH, NOTE_MAX_LENGTH } = ExitExamRequest;

const DUPLICATE_KEY = 11000;

// The shape sent to the client.
const toDto = (request) => ({
  id: request.id,
  student: request.student?._id
    ? { id: request.student.id, studentId: request.student.studentId ?? null, fullName: request.student.fullName }
    : { id: String(request.student) },
  course: request.course?._id
    ? {
        id: request.course.id,
        code: request.course.code,
        name: request.course.name,
        creditHours: request.course.creditHours,
      }
    : null,
  reason: request.reason,
  status: request.status,
  requestedBy: request.requestedBy?._id
    ? { id: request.requestedBy.id, fullName: request.requestedBy.fullName, email: request.requestedBy.email }
    : null,
  // Req 109: the Coordinator's decision, or null while pending.
  response: request.response?.decidedAt
    ? {
        note: request.response.note ?? '',
        decidedBy: request.response.decidedBy?._id
          ? { id: request.response.decidedBy.id, fullName: request.response.decidedBy.fullName, email: request.response.decidedBy.email }
          : null,
        decidedAt: request.response.decidedAt,
      }
    : null,
  createdAt: request.createdAt,
  updatedAt: request.updatedAt,
});

const populateRequest = (query) =>
  query
    .populate('student', 'studentId fullName')
    .populate('course', 'code name creditHours')
    .populate('requestedBy', 'fullName email')
    .populate('response.decidedBy', 'fullName email');

async function findAdvisingStudent(studentId) {
  const student = mongoose.isObjectIdOrHexString(studentId)
    ? await User.findOne({ _id: studentId, role: ROLES.ADVISING_STUDENT }).select('studentId fullName major')
    : null;
  if (!student) throw new AppError(404, 'Advising student not found.');
  return student;
}

// Req 108: an exit exam can only be asked for when the student has exactly one remaining failed course,
// i.e. one course whose latest result is failed (or unattended) and that has not been passed or taken
// again since. This is the same list as the mandatory-course candidates of Req 61.
async function getEligibility(studentId) {
  const failedCourses = await getMandatoryCandidates(studentId);

  if (failedCourses.length === 0) {
    return {
      eligible: false,
      course: null,
      failedCourseCount: 0,
      message: 'This student has no remaining failed course, so an exit exam is not needed.',
    };
  }
  if (failedCourses.length > 1) {
    return {
      eligible: false,
      course: null,
      failedCourseCount: failedCourses.length,
      message: `An exit exam needs exactly one remaining failed course. This student has ${failedCourses.length}.`,
    };
  }

  const [course] = failedCourses;
  const open = await ExitExamRequest.findOne({ student: studentId, course: course.id, status: { $in: OPEN_STATUSES } });
  if (open) {
    return {
      eligible: false,
      course,
      failedCourseCount: 1,
      message:
        open.status === EXIT_EXAM_STATUSES.APPROVED
          ? `An exit exam for ${course.code} has already been approved.`
          : `An exit-exam request for ${course.code} is already waiting for the Coordinator's decision.`,
    };
  }

  return { eligible: true, course, failedCourseCount: 1, message: null };
}

// The student's exit-exam requests, newest first, and whether a new one can be made now.
async function getForStudent(studentId) {
  const student = await findAdvisingStudent(studentId);
  const [eligibility, requests] = await Promise.all([
    getEligibility(student.id),
    populateRequest(ExitExamRequest.find({ student: student._id })).sort({ createdAt: -1, _id: -1 }),
  ]);

  return {
    student: { id: student.id, studentId: student.studentId ?? null, fullName: student.fullName },
    eligibility,
    requests: requests.map(toDto),
  };
}

// Req 108: an Advisor requests an exit exam. `courseId` must be the student's single remaining failed course
// and `reason` explains why it cannot be placed in the next Winter, Spring or Summer term.
async function createRequest(studentId, { courseId, reason } = {}, advisor) {
  const student = await findAdvisingStudent(studentId);

  const text = typeof reason === 'string' ? reason.trim() : '';
  if (!text) {
    throw new AppError(400, 'Explain why the course cannot be placed in the next Winter, Spring or Summer term.');
  }
  if (text.length > REASON_MAX_LENGTH) {
    throw new AppError(400, `The reason must be ${REASON_MAX_LENGTH} characters or fewer.`);
  }
  if (typeof courseId !== 'string' || !mongoose.isObjectIdOrHexString(courseId)) {
    throw new AppError(400, 'Select the course the exit exam is for.');
  }

  const eligibility = await getEligibility(student.id);
  if (!eligibility.eligible) {
    throw new AppError(eligibility.course ? 409 : 400, eligibility.message);
  }
  if (eligibility.course.id !== courseId) {
    throw new AppError(400, `The exit exam must be for the student's remaining failed course, ${eligibility.course.code}.`);
  }

  let created;
  try {
    created = await ExitExamRequest.create({
      student: student._id,
      course: courseId,
      reason: text,
      requestedBy: advisor._id,
    });
  } catch (error) {
    // Two Advisors submitting at the same moment: the database lets only one through.
    if (error.code === DUPLICATE_KEY) {
      throw new AppError(409, `An exit-exam request for ${eligibility.course.code} already exists.`);
    }
    throw error;
  }

  // Req 120 (Ahmed ehab): notify the Coordinators here that an exit-exam request needs action.
  await notifyCoordinatorsRequestAction({
    category: 'exit_exam',
    actor: advisor,
    student,
    summary: eligibility.course.code,
  }).catch(() => null);

  return toDto(await populateRequest(ExitExamRequest.findById(created._id)));
}

// Req 115: an Advising Student sees the exit-exam requests submitted for them, newest first, with each one's status
// and the Coordinator's response. Only their own: the student comes from the login, never from the request.
async function listMine(student) {
  const requests = await populateRequest(ExitExamRequest.find({ student: student._id })).sort({ createdAt: -1, _id: -1 });
  return { requests: requests.map(toDto) };
}

// ---- Coordinator decision (Req 109) -----------------------------------------------------------------

const DECISIONS = Object.freeze({ approve: EXIT_EXAM_STATUSES.APPROVED, reject: EXIT_EXAM_STATUSES.REJECTED });

// Pending requests first (they need action), then the decided ones; newest first within each.
const STATUS_ORDER = { [EXIT_EXAM_STATUSES.PENDING]: 0, [EXIT_EXAM_STATUSES.APPROVED]: 1, [EXIT_EXAM_STATUSES.REJECTED]: 2 };

// Req 109: every exit-exam request, optionally only one status (?status=pending|approved|rejected).
async function listAll({ status } = {}) {
  const filter = {};
  if (status !== undefined && status !== '') {
    if (!Object.values(EXIT_EXAM_STATUSES).includes(status)) {
      throw new AppError(400, 'Status must be pending, approved or rejected.');
    }
    filter.status = status;
  }
  const requests = await populateRequest(ExitExamRequest.find(filter)).sort({ createdAt: -1, _id: -1 });
  const sorted = requests.sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]);
  return { requests: sorted.map(toDto) };
}

// Req 109: a Coordinator approves or rejects a pending request with a response note. Approval lets the course be
// represented by an exit exam in the graduation plan; after a rejection the Advisor must place the course in a
// valid term (and may ask again). A decided request cannot be decided again.
async function decide(requestId, { decision, note } = {}, coordinator) {
  const status = DECISIONS[decision];
  if (!status) throw new AppError(400, 'Decision must be approve or reject.');

  const text = typeof note === 'string' ? note.trim() : '';
  if (!text) throw new AppError(400, 'Write a response note for the Advisor and the student.');
  if (text.length > NOTE_MAX_LENGTH) throw new AppError(400, `The response note must be ${NOTE_MAX_LENGTH} characters or fewer.`);

  const request = mongoose.isObjectIdOrHexString(requestId)
    ? await ExitExamRequest.findById(requestId).populate('course', 'code')
    : null;
  if (!request) throw new AppError(404, 'Exit-exam request not found.');
  if (request.status !== EXIT_EXAM_STATUSES.PENDING) {
    throw new AppError(409, `This request has already been ${request.status}.`);
  }

  // Approval is checked against the student's records now: if the course was passed or retaken since the request,
  // or another course was failed, an exit exam no longer fits and the request can only be rejected.
  if (status === EXIT_EXAM_STATUSES.APPROVED) {
    const failedCourses = await getMandatoryCandidates(String(request.student));
    if (failedCourses.length !== 1 || failedCourses[0].id !== request.course.id) {
      throw new AppError(
        409,
        `${request.course.code} is no longer the student's only remaining failed course, so it cannot be approved. Reject it instead.`,
      );
    }
  }

  // Conditional on still being pending, so two Coordinators deciding at once cannot both win.
  const decided = await ExitExamRequest.findOneAndUpdate(
    { _id: request._id, status: EXIT_EXAM_STATUSES.PENDING },
    {
      $set: {
        status,
        open: OPEN_STATUSES.includes(status),
        response: { note: text, decidedBy: coordinator._id, decidedAt: new Date() },
      },
    },
    { returnDocument: 'after', runValidators: true },
  );
  if (!decided) throw new AppError(409, 'This request has already been decided.');

  // Req 117 (Mina): notify the student of the decision here. Req 119/120 (Ahmed ehab) may notify the Advisor.

  return toDto(await populateRequest(ExitExamRequest.findById(decided._id)));
}

// For the graduation plan (Req 103 and 107, mohannad): the student's approved exit exam, or null.
// Resolves with { id, course: { id, code, name, creditHours }, ... } — the course it replaces in the plan.
async function getApprovedExitExam(studentId) {
  if (!mongoose.isObjectIdOrHexString(studentId)) return null;
  const approved = await populateRequest(
    ExitExamRequest.findOne({ student: studentId, status: EXIT_EXAM_STATUSES.APPROVED }).sort({ updatedAt: -1 }),
  );
  return approved ? toDto(approved) : null;
}

module.exports = { getEligibility, getForStudent, createRequest, listMine, listAll, decide, getApprovedExitExam, EXIT_EXAM_STATUSES };
