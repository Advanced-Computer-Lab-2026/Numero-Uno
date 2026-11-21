const mongoose = require('mongoose');
const Request = require('../models/MandatoryCourseRemovalRequest');
const Draft = require('../models/AdvisingDraft');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const { STATUSES, NOTE_MAX_LENGTH } = require('../models/MandatoryCourseRemovalRequest');

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const dto = (request) => ({
  id: request.id,
  student: request.student ? { id: request.student.id, studentId: request.student.studentId, fullName: request.student.fullName, email: request.student.email } : null,
  course: request.course ? { id: request.course.id, code: request.course.code, name: request.course.name, creditHours: request.course.creditHours } : null,
  advisor: request.advisor ? { id: request.advisor.id, fullName: request.advisor.fullName, email: request.advisor.email } : null,
  reason: request.reason,
  status: request.status,
  response: request.response?.note ? { note: request.response.note, decidedBy: request.response.decidedBy ? { id: request.response.decidedBy.id, fullName: request.response.decidedBy.fullName, email: request.response.decidedBy.email } : null, decidedAt: request.response.decidedAt } : null,
  createdAt: request.createdAt,
  updatedAt: request.updatedAt,
});
const populate = (query) => query
  .populate('student', 'studentId fullName email')
  .populate('course', 'code name creditHours')
  .populate('advisor', 'fullName email')
  .populate('response.decidedBy', 'fullName email');


// Req 64: an Advisor may request removal only for a currently mandatory candidate assigned to them.
async function create({ studentId, courseId, reason } = {}, advisor) {
  if (advisor?.role !== 'advisor') throw new AppError(403, 'Only an Advisor may request mandatory-course removal.');
  if (!mongoose.isObjectIdOrHexString(studentId) || !mongoose.isObjectIdOrHexString(courseId)) {
    throw new AppError(400, 'Choose a valid advising student and course.');
  }
  const explanation = typeof reason === 'string' ? reason.trim() : '';
  if (!explanation || explanation.length > 2000) throw new AppError(400, 'A reason of up to 2000 characters is required.');
  const student = await User.findOne({ _id: studentId, role: 'advising_student', advisor: advisor._id });
  if (!student) throw new AppError(404, 'Assigned advising student not found.');
  const candidates = await require('./advisingStudentService').getMandatoryCandidates(studentId);
  if (!candidates.some((course) => course.id === String(courseId))) {
    throw new AppError(409, 'This course is not currently a mandatory-course candidate.');
  }
  const existing = await Request.findOne({ student: studentId, course: courseId, status: STATUSES.PENDING });
  if (existing) throw new AppError(409, 'A pending removal request already exists for this course.');
  const request = await Request.create({ student: studentId, course: courseId, advisor: advisor._id, reason: explanation });
  return { request: dto(await populate(Request.findById(request._id))) };
}

// Req65-68: list, search, filter, and retrieve request details for Coordinators.
async function list({ search = '', advisor = '', status = '', from = '', to = '' } = {}) {
  const filter = {};
  if (status) {
    if (!Object.values(STATUSES).includes(status)) throw new AppError(400, 'Invalid request status.');
    filter.status = status;
  }
  if (advisor) {
    if (!mongoose.isObjectIdOrHexString(advisor)) throw new AppError(400, 'Invalid Advisor.');
    filter.advisor = advisor;
  }
  if (from || to) {
    filter.createdAt = {};
    if (from) { const date = new Date(from); if (Number.isNaN(date.getTime())) throw new AppError(400, 'Invalid start date.'); filter.createdAt.$gte = date; }
    if (to) { const date = new Date(to); if (Number.isNaN(date.getTime())) throw new AppError(400, 'Invalid end date.'); date.setHours(23, 59, 59, 999); filter.createdAt.$lte = date; }
    if (filter.createdAt.$gte && filter.createdAt.$lte && filter.createdAt.$gte > filter.createdAt.$lte) throw new AppError(400, 'Start date must be on or before end date.');
  }
  const text = typeof search === 'string' ? search.trim() : '';
  let requests = await populate(Request.find(filter)).sort({ createdAt: -1, _id: -1 });
  if (text) {
    const rx = new RegExp(escapeRegex(text), 'i');
    requests = requests.filter((r) => rx.test(r.student?.studentId || '') || rx.test(r.course?.code || '') || rx.test(r.advisor?.fullName || '') || rx.test(r.advisor?.email || ''));
  }
  return { requests: requests.map(dto) };
}
async function getById(id) {
  if (!mongoose.isObjectIdOrHexString(id)) throw new AppError(400, 'Invalid request id.');
  const request = await populate(Request.findById(id));
  if (!request) throw new AppError(404, 'Mandatory-course removal request not found.');
  return { request: dto(request) };
}
async function filterOptions() {
  const advisors = await User.find({ role: 'advisor' }).select('fullName email').sort({ fullName: 1 });
  return { advisors: advisors.map((a) => ({ id: a.id, fullName: a.fullName, email: a.email })), statuses: Object.values(STATUSES) };
}
// Req69: decide once only. Approval removes the course from the mandatory list and every unprocessed draft.
async function decide(id, { decision, note } = {}, coordinator) {
  const nextStatus = decision === 'approve' ? STATUSES.APPROVED : decision === 'reject' ? STATUSES.REJECTED : null;
  if (!nextStatus) throw new AppError(400, 'Decision must be approve or reject.');
  const responseNote = typeof note === 'string' ? note.trim() : '';
  if (!responseNote) throw new AppError(400, 'A response note is required.');
  if (responseNote.length > NOTE_MAX_LENGTH) throw new AppError(400, `The response note must be ${NOTE_MAX_LENGTH} characters or fewer.`);
  if (!mongoose.isObjectIdOrHexString(id)) throw new AppError(400, 'Invalid request id.');
  const updated = await Request.findOneAndUpdate(
    { _id: id, status: STATUSES.PENDING },
    { $set: { status: nextStatus, response: { note: responseNote, decidedBy: coordinator._id, decidedAt: new Date() } } },
    { new: true, runValidators: true },
  );
  if (!updated) {
    const existing = await Request.findById(id).select('status');
    if (!existing) throw new AppError(404, 'Mandatory-course removal request not found.');
    throw new AppError(409, `This request has already been ${existing.status}.`);
  }
  if (nextStatus === STATUSES.APPROVED) {
    await Draft.updateMany(
      { student: updated.student, status: 'Draft' },
      { $pull: { courses: { course: updated.course } }, $push: { history: { actor: coordinator._id, event: 'Mandatory course removed', note: responseNote, at: new Date() } } },
    );
  }
  return { request: dto(await populate(Request.findById(updated._id))) };
}
module.exports = { create, list, getById, filterOptions, decide };
