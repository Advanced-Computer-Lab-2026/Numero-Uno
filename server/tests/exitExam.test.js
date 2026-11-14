const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv();

const request = require('supertest');
const app = require('../app');
const User = require('../models/User');
const Course = require('../models/Course');
const AcademicTerm = require('../models/AcademicTerm');
const StudentCourseRecord = require('../models/StudentCourseRecord');
const ExitExamRequest = require('../models/ExitExamRequest');
const exitExamService = require('../services/exitExamService');
const { ROLES } = require('../constants/roles');
const { signToken } = require('../services/tokenService');

const { EXIT_EXAM_STATUSES } = ExitExamRequest;

const PASSWORD = 'Correct-Horse-1';
const createUser = (overrides = {}) =>
  User.create({ fullName: 'Test User', email: 'user@guc.edu.eg', password: PASSWORD, role: ROLES.ADVISOR, ...overrides });

const auth = (req, user) => req.set('Authorization', `Bearer ${signToken(user)}`);
const getRequests = (user, studentId) => auth(request(app).get(`/api/exit-exam-requests/students/${studentId}`), user);
const postRequest = (user, studentId, body) =>
  auth(request(app).post(`/api/exit-exam-requests/students/${studentId}`), user).send(body);

const createTerm = (season, academicYear, start) =>
  AcademicTerm.create({
    season,
    academicYear,
    termStart: `${start}-01`,
    termEnd: `${start}-28`,
    teachingStart: `${start}-02`,
    teachingEnd: `${start}-27`,
    advisingDeadline: `${start}-02T10:00:00.000Z`,
    swapDeadline: `${start}-03T10:00:00.000Z`,
  });

const createCourse = (code) =>
  Course.create({ code, name: `Course ${code}`, creditHours: 4, type: 'core', majors: [{ major: 'CS', semester: 8 }], seasons: ['Winter'] });

const REASON = 'CSEN 801 is only offered in Winter and the student graduates after Spring.';

let scene;
const makeScene = async () => {
  const advisor = await createUser({ fullName: 'Dr. Advisor', email: 'adv@guc.edu.eg', isAdvisorInSystem: true });
  const otherAdvisor = await createUser({ fullName: 'Dr. Other', email: 'other.adv@guc.edu.eg', isAdvisorInSystem: true });
  const coordinator = await createUser({ fullName: 'Coord', email: 'coord@guc.edu.eg', role: ROLES.COORDINATOR });
  const admin = await createUser({ fullName: 'Admin', email: 'admin@guc.edu.eg', role: ROLES.ADMINISTRATOR });
  const student = await createUser({
    fullName: 'Mariam Student', email: 'mariam@student.guc.edu.eg', role: ROLES.ADVISING_STUDENT,
    studentId: '64-12345', major: 'CS', currentSemester: 8, advisor: advisor._id,
  });
  const normalStudent = await createUser({
    fullName: 'Nour Normal', email: 'nour@student.guc.edu.eg', role: ROLES.NORMAL_STUDENT, studentId: '64-11111', major: 'CS',
  });

  const term = await createTerm('Winter', '2024/2025', '2024-10');
  const later = await createTerm('Spring', '2024/2025', '2025-03');
  const failed = await createCourse('CSEN 801');
  const passed = await createCourse('CSEN 802');

  const rec = (course, academicTerm, status, examSession = 'regular') => ({
    student: student._id, course: course._id, academicTerm: academicTerm._id, status, grade: status === 'failed' ? 'F' : 'B', examSession,
  });
  await StudentCourseRecord.create([
    rec(failed, term, 'failed'),
    rec(failed, term, 'failed', 'first-makeup'),
    // Failed first, then passed in a later term: no longer a failed course.
    rec(passed, term, 'failed'),
    rec(passed, later, 'completed'),
  ]);

  scene = { advisor, otherAdvisor, coordinator, admin, student, normalStudent, term, later, failed, passed, rec };
  return scene;
};

beforeAll(connect);
beforeEach(async () => {
  await clear();
  await makeScene();
});
afterAll(async () => {
  await clear();
  await disconnect();
});

describe('Req 108 who may request an exit exam', () => {
  it('requires a login', async () => {
    const res = await request(app).get(`/api/exit-exam-requests/students/${scene.student.id}`);
    expect(res.status).toBe(401);
  });

  it.each(['coordinator', 'admin', 'student'])('refuses a %s', async (who) => {
    const user = scene[who];
    expect((await getRequests(user, scene.student.id)).status).toBe(403);
    expect((await postRequest(user, scene.student.id, { courseId: scene.failed.id, reason: REASON })).status).toBe(403);
    expect(await ExitExamRequest.countDocuments()).toBe(0);
  });

  it('lets any Advisor request one, not only the assigned Advisor', async () => {
    const res = await postRequest(scene.otherAdvisor, scene.student.id, { courseId: scene.failed.id, reason: REASON });
    expect(res.status).toBe(201);
    expect(res.body.data.request.requestedBy.fullName).toBe('Dr. Other');
  });
});

describe('Req 108 eligibility', () => {
  it('shows the single remaining failed course as eligible', async () => {
    const res = await getRequests(scene.advisor, scene.student.id);

    expect(res.status).toBe(200);
    expect(res.body.data.student).toEqual({ id: scene.student.id, studentId: '64-12345', fullName: 'Mariam Student' });
    expect(res.body.data.eligibility).toMatchObject({ eligible: true, failedCourseCount: 1, message: null });
    expect(res.body.data.eligibility.course).toMatchObject({ id: scene.failed.id, code: 'CSEN 801' });
    expect(res.body.data.requests).toEqual([]);
  });

  it('is not eligible with no remaining failed course', async () => {
    await StudentCourseRecord.create(scene.rec(scene.failed, scene.later, 'completed'));

    const res = await getRequests(scene.advisor, scene.student.id);
    expect(res.body.data.eligibility).toMatchObject({ eligible: false, course: null, failedCourseCount: 0 });

    const post = await postRequest(scene.advisor, scene.student.id, { courseId: scene.failed.id, reason: REASON });
    expect(post.status).toBe(400);
    expect(post.body.error).toMatch(/no remaining failed course/);
  });

  it('is not eligible with two remaining failed courses', async () => {
    const second = await createCourse('CSEN 803');
    await StudentCourseRecord.create(scene.rec(second, scene.term, 'unattended'));

    const res = await getRequests(scene.advisor, scene.student.id);
    expect(res.body.data.eligibility).toMatchObject({ eligible: false, course: null, failedCourseCount: 2 });

    const post = await postRequest(scene.advisor, scene.student.id, { courseId: scene.failed.id, reason: REASON });
    expect(post.status).toBe(400);
    expect(post.body.error).toMatch(/exactly one remaining failed course.*has 2/);
  });

  it('is not eligible while the failed course is being taken again', async () => {
    await StudentCourseRecord.create(scene.rec(scene.failed, scene.later, 'current'));
    const res = await getRequests(scene.advisor, scene.student.id);
    expect(res.body.data.eligibility).toMatchObject({ eligible: false, failedCourseCount: 0 });
  });

  it('answers 404 for anyone who is not an advising student, and for a made-up id', async () => {
    expect((await getRequests(scene.advisor, scene.normalStudent.id)).status).toBe(404);
    expect((await getRequests(scene.advisor, scene.advisor.id)).status).toBe(404);
    expect((await getRequests(scene.advisor, 'not-an-id')).status).toBe(404);
    expect((await postRequest(scene.advisor, scene.normalStudent.id, { courseId: scene.failed.id, reason: REASON })).status).toBe(404);
  });
});

describe('Req 108 creating the request', () => {
  it('saves a pending request naming the course, the reason and the Advisor', async () => {
    const res = await postRequest(scene.advisor, scene.student.id, { courseId: scene.failed.id, reason: `  ${REASON}  ` });

    expect(res.status).toBe(201);
    expect(res.body.data.request).toMatchObject({
      student: { id: scene.student.id, studentId: '64-12345', fullName: 'Mariam Student' },
      course: { id: scene.failed.id, code: 'CSEN 801', name: 'Course CSEN 801', creditHours: 4 },
      reason: REASON,
      status: EXIT_EXAM_STATUSES.PENDING,
      requestedBy: { id: scene.advisor.id, fullName: 'Dr. Advisor', email: 'adv@guc.edu.eg' },
    });

    const list = await getRequests(scene.advisor, scene.student.id);
    expect(list.body.data.requests).toHaveLength(1);
    expect(list.body.data.eligibility.eligible).toBe(false);
    expect(list.body.data.eligibility.message).toMatch(/already waiting/);
  });

  it('requires a reason', async () => {
    for (const reason of [undefined, '', '   ', 42]) {
      const res = await postRequest(scene.advisor, scene.student.id, { courseId: scene.failed.id, reason });
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/Explain why/);
    }
    expect(await ExitExamRequest.countDocuments()).toBe(0);
  });

  it('refuses a reason over 1000 characters', async () => {
    const res = await postRequest(scene.advisor, scene.student.id, { courseId: scene.failed.id, reason: 'x'.repeat(1001) });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/1000 characters/);
  });

  it('must name the remaining failed course, not another one', async () => {
    const missing = await postRequest(scene.advisor, scene.student.id, { reason: REASON });
    expect(missing.status).toBe(400);
    expect(missing.body.error).toMatch(/Select the course/);

    const wrong = await postRequest(scene.advisor, scene.student.id, { courseId: scene.passed.id, reason: REASON });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error).toMatch(/remaining failed course, CSEN 801/);
    expect(await ExitExamRequest.countDocuments()).toBe(0);
  });

  it('refuses a second request while one is pending or approved', async () => {
    await postRequest(scene.advisor, scene.student.id, { courseId: scene.failed.id, reason: REASON });

    const again = await postRequest(scene.otherAdvisor, scene.student.id, { courseId: scene.failed.id, reason: REASON });
    expect(again.status).toBe(409);
    expect(again.body.error).toMatch(/already waiting/);

    await ExitExamRequest.updateOne({}, { status: EXIT_EXAM_STATUSES.APPROVED, open: true });
    const afterApproval = await postRequest(scene.advisor, scene.student.id, { courseId: scene.failed.id, reason: REASON });
    expect(afterApproval.status).toBe(409);
    expect(afterApproval.body.error).toMatch(/already been approved/);
    expect(await ExitExamRequest.countDocuments()).toBe(1);
  });

  it('allows a new request once the previous one was rejected', async () => {
    await postRequest(scene.advisor, scene.student.id, { courseId: scene.failed.id, reason: REASON });
    const first = await ExitExamRequest.findOne();
    first.status = EXIT_EXAM_STATUSES.REJECTED;
    await first.save();
    expect(first.open).toBe(false);

    const res = await postRequest(scene.advisor, scene.student.id, { courseId: scene.failed.id, reason: 'New reason.' });
    expect(res.status).toBe(201);

    const list = await getRequests(scene.advisor, scene.student.id);
    expect(list.body.data.requests.map((item) => item.status)).toEqual([EXIT_EXAM_STATUSES.PENDING, EXIT_EXAM_STATUSES.REJECTED]);
  });

  it('lets the database refuse two open requests for the same course', async () => {
    const doc = { student: scene.student._id, course: scene.failed._id, reason: REASON, requestedBy: scene.advisor._id };
    await ExitExamRequest.create(doc);
    await expect(ExitExamRequest.create(doc)).rejects.toMatchObject({ code: 11000 });
  });
});

describe('getApprovedExitExam (for the graduation plan, Req 103 and 107)', () => {
  it('returns null until a request is approved, then the approved course', async () => {
    await postRequest(scene.advisor, scene.student.id, { courseId: scene.failed.id, reason: REASON });
    expect(await exitExamService.getApprovedExitExam(scene.student.id)).toBeNull();

    await ExitExamRequest.updateOne({}, { status: EXIT_EXAM_STATUSES.APPROVED });
    const approved = await exitExamService.getApprovedExitExam(scene.student.id);
    expect(approved.course).toMatchObject({ id: scene.failed.id, code: 'CSEN 801' });
    expect(approved.status).toBe(EXIT_EXAM_STATUSES.APPROVED);
  });

  it('returns null for an invalid id', async () => {
    expect(await exitExamService.getApprovedExitExam('nope')).toBeNull();
  });
});

describe('Req 109 Coordinator decision', () => {
  const listAll = (user, query = '') => auth(request(app).get(`/api/exit-exam-requests${query}`), user);
  const decide = (user, id, body) => auth(request(app).patch(`/api/exit-exam-requests/${id}/decision`), user).send(body);

  let pending;
  beforeEach(async () => {
    const res = await postRequest(scene.advisor, scene.student.id, { courseId: scene.failed.id, reason: REASON });
    pending = res.body.data.request;
  });

  it.each(['advisor', 'admin', 'student'])('refuses a %s', async (who) => {
    expect((await listAll(scene[who])).status).toBe(403);
    expect((await decide(scene[who], pending.id, { decision: 'approve', note: 'ok' })).status).toBe(403);
  });

  it('lists every request for the Coordinator, pending first, and filters by status', async () => {
    // A decided request for another student, made earlier.
    const other = await createUser({
      fullName: 'Karim Other', email: 'karim@student.guc.edu.eg', role: ROLES.ADVISING_STUDENT, studentId: '64-22222', major: 'CS',
    });
    await ExitExamRequest.create({
      student: other._id, course: scene.passed._id, reason: 'Old.', requestedBy: scene.advisor._id,
      status: EXIT_EXAM_STATUSES.REJECTED, response: { note: 'No.', decidedBy: scene.coordinator._id, decidedAt: new Date() },
    });

    const all = await listAll(scene.coordinator);
    expect(all.status).toBe(200);
    expect(all.body.data.requests.map((item) => item.status)).toEqual([EXIT_EXAM_STATUSES.PENDING, EXIT_EXAM_STATUSES.REJECTED]);
    expect(all.body.data.requests[1].response).toMatchObject({ note: 'No.', decidedBy: { fullName: 'Coord' } });
    expect(all.body.data.requests[0].response).toBeNull();

    const onlyPending = await listAll(scene.coordinator, '?status=pending');
    expect(onlyPending.body.data.requests.map((item) => item.id)).toEqual([pending.id]);

    expect((await listAll(scene.coordinator, '?status=maybe')).status).toBe(400);
  });

  it('approves with a note, recording who decided and when', async () => {
    const res = await decide(scene.coordinator, pending.id, { decision: 'approve', note: '  Approved: not offered before graduation.  ' });

    expect(res.status).toBe(200);
    expect(res.body.data.request).toMatchObject({
      status: EXIT_EXAM_STATUSES.APPROVED,
      response: { note: 'Approved: not offered before graduation.', decidedBy: { id: scene.coordinator.id, fullName: 'Coord' } },
    });
    expect(new Date(res.body.data.request.response.decidedAt).getTime()).not.toBeNaN();

    // The graduation plan now sees it, and the Advisor cannot ask again.
    expect((await exitExamService.getApprovedExitExam(scene.student.id)).course.code).toBe('CSEN 801');
    const advisorView = await getRequests(scene.advisor, scene.student.id);
    expect(advisorView.body.data.requests[0].response.note).toBe('Approved: not offered before graduation.');
    expect(advisorView.body.data.eligibility.message).toMatch(/already been approved/);
  });

  it('rejects with a note and lets the Advisor ask again', async () => {
    const res = await decide(scene.coordinator, pending.id, { decision: 'reject', note: 'It is offered next Winter; place it there.' });
    expect(res.status).toBe(200);
    expect(res.body.data.request.status).toBe(EXIT_EXAM_STATUSES.REJECTED);
    expect((await ExitExamRequest.findById(pending.id)).open).toBe(false);
    expect(await exitExamService.getApprovedExitExam(scene.student.id)).toBeNull();

    const advisorView = await getRequests(scene.advisor, scene.student.id);
    expect(advisorView.body.data.eligibility.eligible).toBe(true);
  });

  it('requires a decision and a note', async () => {
    expect((await decide(scene.coordinator, pending.id, { note: 'x' })).body.error).toMatch(/approve or reject/);
    expect((await decide(scene.coordinator, pending.id, { decision: 'maybe', note: 'x' })).status).toBe(400);
    for (const note of [undefined, '', '   ']) {
      const res = await decide(scene.coordinator, pending.id, { decision: 'approve', note });
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/response note/);
    }
    expect((await decide(scene.coordinator, pending.id, { decision: 'reject', note: 'x'.repeat(1001) })).status).toBe(400);
    expect((await ExitExamRequest.findById(pending.id)).status).toBe(EXIT_EXAM_STATUSES.PENDING);
  });

  it('cannot decide a request twice', async () => {
    await decide(scene.coordinator, pending.id, { decision: 'reject', note: 'No.' });
    const again = await decide(scene.coordinator, pending.id, { decision: 'approve', note: 'Yes.' });
    expect(again.status).toBe(409);
    expect(again.body.error).toMatch(/already been rejected/);
  });

  it('answers 404 for an unknown request', async () => {
    expect((await decide(scene.coordinator, 'nope', { decision: 'approve', note: 'x' })).status).toBe(404);
    expect((await decide(scene.coordinator, scene.student.id, { decision: 'approve', note: 'x' })).status).toBe(404);
  });

  it('refuses approval once the course is no longer the only remaining failed course, but allows rejection', async () => {
    await StudentCourseRecord.create(scene.rec(scene.failed, scene.later, 'completed'));

    const approve = await decide(scene.coordinator, pending.id, { decision: 'approve', note: 'ok' });
    expect(approve.status).toBe(409);
    expect(approve.body.error).toMatch(/no longer the student's only remaining failed course/);

    const reject = await decide(scene.coordinator, pending.id, { decision: 'reject', note: 'Passed it since.' });
    expect(reject.status).toBe(200);
  });
});

describe('Req 115 Advising Student views their exit-exam requests', () => {
  const mine = (user) => auth(request(app).get('/api/exit-exam-requests/mine'), user);

  it('requires a login', async () => {
    expect((await request(app).get('/api/exit-exam-requests/mine')).status).toBe(401);
  });

  it.each(['advisor', 'coordinator', 'admin', 'normalStudent'])('refuses a %s', async (who) => {
    expect((await mine(scene[who])).status).toBe(403);
  });

  it('shows an empty list before any request', async () => {
    const res = await mine(scene.student);
    expect(res.status).toBe(200);
    expect(res.body.data.requests).toEqual([]);
  });

  it('shows a pending request, then the Coordinator response once decided, newest first', async () => {
    await postRequest(scene.advisor, scene.student.id, { courseId: scene.failed.id, reason: REASON });

    const pending = await mine(scene.student);
    expect(pending.body.data.requests).toHaveLength(1);
    expect(pending.body.data.requests[0]).toMatchObject({
      course: { code: 'CSEN 801' },
      reason: REASON,
      status: EXIT_EXAM_STATUSES.PENDING,
      requestedBy: { fullName: 'Dr. Advisor' },
      response: null,
    });

    const [first] = pending.body.data.requests;
    await auth(request(app).patch(`/api/exit-exam-requests/${first.id}/decision`), scene.coordinator)
      .send({ decision: 'reject', note: 'Place it in Winter.' });
    await postRequest(scene.advisor, scene.student.id, { courseId: scene.failed.id, reason: 'Second try.' });

    const res = await mine(scene.student);
    expect(res.body.data.requests.map((item) => item.status)).toEqual([EXIT_EXAM_STATUSES.PENDING, EXIT_EXAM_STATUSES.REJECTED]);
    expect(res.body.data.requests[1].response).toMatchObject({ note: 'Place it in Winter.', decidedBy: { fullName: 'Coord' } });
  });

  it("never shows another student's requests", async () => {
    const other = await createUser({
      fullName: 'Karim Other', email: 'karim@student.guc.edu.eg', role: ROLES.ADVISING_STUDENT, studentId: '64-22222', major: 'CS',
    });
    await ExitExamRequest.create({ student: other._id, course: scene.failed._id, reason: 'Not mine.', requestedBy: scene.advisor._id });

    expect((await mine(scene.student)).body.data.requests).toEqual([]);
    expect((await mine(other)).body.data.requests).toHaveLength(1);
  });
});
