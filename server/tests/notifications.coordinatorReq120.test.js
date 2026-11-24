// Req 120: Coordinator receives in-app notifications when:
//   1. a graduation plan is submitted (POST /api/graduation-plans/:id/submit)
//   2. an exit-exam request requires action (POST /api/exit-exam-requests/students/:id)
//   3. a mandatory-course removal request requires action (POST /api/mandatory-course-removal-requests)
//   4. an extra-hours request requires action (POST /api/advising-drafts/:id/extra-hours)
//   5. a financial-reversal request requires action (POST /api/extra-hours/:id/request-reversal, and
//      reopening a processed schedule with a settled extra-hours charge via POST /api/advising-drafts/:id/reopen)
const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv();

const mongoose = require('mongoose');
const request = require('supertest');
const app = require('../app');
const User = require('../models/User');
const AcademicTerm = require('../models/AcademicTerm');
const Course = require('../models/Course');
const CourseOffering = require('../models/CourseOffering');
const AdvisingDraft = require('../models/AdvisingDraft');
const StudentCourseRecord = require('../models/StudentCourseRecord');
const ExtraHoursRequest = require('../models/ExtraHoursRequest');
const { ExtraHoursCharge } = require('../models/ExtraHoursSettlement');
const Notification = require('../models/Notification');
const { ROLES } = require('../constants/roles');
const { signToken } = require('../services/tokenService');
const { makeScene: makeGraduationPlanScene } = require('./helpers/graduationPlanScene');

const PASSWORD = 'Correct-Horse-1';

const as = (user) => {
  const auth = (req) => req.set('Authorization', `Bearer ${signToken(user)}`);
  return {
    get: (path) => auth(request(app).get(path)),
    post: (path, body) => auth(request(app).post(path)).send(body ?? {}),
    patch: (path, body) => auth(request(app).patch(path)).send(body ?? {}),
  };
};

let seq = 0;
const createUser = (role, overrides = {}) => {
  seq += 1;
  const student = role === ROLES.NORMAL_STUDENT || role === ROLES.ADVISING_STUDENT;
  return User.create({
    fullName: `Req120 ${role} ${seq}`,
    email: `req120_${seq}@${student ? 'student.' : ''}guc.edu.eg`,
    password: PASSWORD,
    role,
    ...(role === ROLES.ADVISOR && { isAdvisorInSystem: true }),
    ...(student && {
      studentId: `61-${String(2000 + seq)}`,
      major: 'CS',
      currentSemester: 5,
      academicStanding: 'Good Standing',
      gpa: 2.0,
    }),
    ...overrides,
  });
};

const createTerm = (overrides = {}) =>
  AcademicTerm.create({
    season: 'Winter',
    academicYear: '2030/2031',
    termStart: '2030-09-01',
    termEnd: '2031-01-31',
    teachingStart: '2030-09-10',
    teachingEnd: '2031-01-15',
    advisingDeadline: '2030-10-01T23:59:00.000Z',
    swapDeadline: '2030-10-05T23:59:00.000Z',
    ...overrides,
  });

const notificationsOf = (user) =>
  Notification.find({ recipient: user._id }).sort({ createdAt: 1, _id: 1 }).lean();

beforeAll(connect);
beforeEach(clear);
afterEach(() => jest.restoreAllMocks());
afterAll(async () => {
  await clear();
  await disconnect();
});

describe('Req 120: Coordinator notifications', () => {
  it('1. notifies all active Coordinators (with link) when a graduation plan is submitted, and skips inactive ones', async () => {
    const scene = await makeGraduationPlanScene();
    const coord2 = await createUser(ROLES.COORDINATOR);
    const inactiveCoord = await createUser(ROLES.COORDINATOR, { isActive: false });

    const created = await as(scene.advisor).post('/api/graduation-plans', {
      studentId: scene.student.id,
      terms: scene.completeTerms(),
    });
    expect(created.status).toBe(201);

    const submitted = await as(scene.advisor).post(`/api/graduation-plans/${created.body.data.plan.id}/submit`);
    expect(submitted.status).toBe(200);

    for (const coord of [scene.coordinator, coord2]) {
      expect(await notificationsOf(coord)).toMatchObject([
        {
          type: 'graduation_plan',
          link: 'graduation-plans',
          read: false,
          message: 'Dr. Mona Advisor submitted a graduation plan for Sara Student (61-1001).',
        },
      ]);
    }
    expect(await notificationsOf(inactiveCoord)).toEqual([]);
    expect(await notificationsOf(scene.advisor)).toEqual([]);
  });

  it('2. notifies all active Coordinators when an exit-exam request is submitted', async () => {
    const advisor = await createUser(ROLES.ADVISOR, { fullName: 'Dr. Exit Advisor' });
    const coord1 = await createUser(ROLES.COORDINATOR);
    const coord2 = await createUser(ROLES.COORDINATOR);
    const inactiveCoord = await createUser(ROLES.COORDINATOR, { isActive: false });
    const student = await createUser(ROLES.ADVISING_STUDENT, {
      fullName: 'Nadia Exit',
      studentId: '61-1202',
      currentSemester: 8,
      advisor: advisor._id,
    });
    const pastTerm = await createTerm({
      academicYear: '2024/2025',
      termStart: '2024-09-01',
      termEnd: '2025-01-31',
      teachingStart: '2024-09-10',
      teachingEnd: '2025-01-15',
      advisingDeadline: '2024-10-01T23:59:00Z',
      swapDeadline: '2024-10-05T23:59:00Z',
    });
    const failed = await Course.create({
      code: 'DMET 201',
      name: 'Intro to Management',
      creditHours: 4,
      type: 'core',
      majors: [{ major: 'CS', semester: 8 }],
      seasons: ['Winter'],
    });
    await StudentCourseRecord.create({ student: student._id, course: failed._id, academicTerm: pastTerm._id, status: 'failed', grade: 'F' });

    const res = await as(advisor).post(`/api/exit-exam-requests/students/${student.id}`, {
      courseId: failed.id,
      reason: 'Not offered before graduation.',
    });
    expect(res.status).toBe(201);

    for (const coord of [coord1, coord2]) {
      expect(await notificationsOf(coord)).toMatchObject([
        {
          type: 'exit_exam',
          link: 'exit-exam-requests',
          read: false,
          message: 'Exit-exam request for Nadia Exit (61-1202) (DMET 201) requires Coordinator action.',
        },
      ]);
    }
    expect(await notificationsOf(inactiveCoord)).toEqual([]);
  });

  it('3. notifies all active Coordinators when a mandatory-course removal request is submitted', async () => {
    const advisor = await createUser(ROLES.ADVISOR, { fullName: 'Dr. Removal Advisor' });
    const coordinator = await createUser(ROLES.COORDINATOR);
    const student = await createUser(ROLES.ADVISING_STUDENT, {
      fullName: 'Omar Removal',
      studentId: '61-1203',
      advisor: advisor._id,
    });
    const term = await createTerm();
    const failed = await Course.create({
      code: 'CSEN 401',
      name: 'Data Structures',
      creditHours: 6,
      type: 'core',
      majors: [{ major: 'CS', semester: 3 }],
      seasons: ['Winter'],
    });
    await StudentCourseRecord.create({
      student: student._id,
      course: failed._id,
      academicTerm: term._id,
      status: 'failed',
      examSession: 'regular',
    });

    const res = await as(advisor).post('/api/mandatory-course-removal-requests', {
      studentId: student.id,
      courseId: failed.id,
      reason: 'Student is entitled to first makeup.',
    });
    expect(res.status).toBe(201);

    expect(await notificationsOf(coordinator)).toMatchObject([
      {
        type: 'mandatory_course_removal',
        link: 'mandatory-course-removals',
        read: false,
        message: 'Mandatory-course removal request for Omar Removal (61-1203) (CSEN 401) requires Coordinator action.',
      },
    ]);
  });

  it('4. notifies all active Coordinators when an extra-hours request is submitted via POST /api/advising-drafts/:id/extra-hours', async () => {
    const advisor = await createUser(ROLES.ADVISOR, { fullName: 'Dr. Extra Advisor' });
    const coordinator = await createUser(ROLES.COORDINATOR);
    const student = await createUser(ROLES.ADVISING_STUDENT, {
      fullName: 'Laila Extra',
      studentId: '61-1204',
      currentSemester: 5,
      gpa: 2.0,
      academicStanding: 'Good Standing',
      advisor: advisor._id,
    });
    const term = await createTerm();
    const course = await Course.create({
      code: 'MATH 402',
      name: 'Elective Math',
      creditHours: 2,
      type: 'elective',
      majors: [{ major: 'CS', semester: 5 }],
      seasons: ['Winter'],
    });
    await CourseOffering.create({
      course: course._id,
      academicTerm: term._id,
      eligibleGroups: [{ major: 'CS', semester: 5 }],
      published: true,
      slots: [{ type: 'tutorial', groupNumber: 1, day: 'Sunday', startTime: '08:15', endTime: '09:45', room: 'C2.203', maxCapacity: 30 }],
    });
    const draft = await AdvisingDraft.create({
      student: student._id,
      academicTerm: term._id,
      status: 'Draft',
      courses: [],
    });

    const res = await as(advisor).post(`/api/advising-drafts/${draft.id}/extra-hours`, {
      courses: [course.id],
      requestedHours: 2,
      purpose: 'general',
    });
    expect(res.status).toBe(201);

    expect(await notificationsOf(coordinator)).toMatchObject([
      {
        type: 'extra_hours',
        link: 'extra-hours',
        read: false,
        message: 'Extra-hours request for Laila Extra (61-1204) (MATH 402) requires Coordinator action.',
      },
    ]);
  });

  it('5a. notifies all active Coordinators when an Advisor or Student submits a financial-reversal request', async () => {
    const advisor = await createUser(ROLES.ADVISOR, { fullName: 'Dr. Finance Advisor' });
    const otherAdvisor = await createUser(ROLES.ADVISOR);
    const coordinator = await createUser(ROLES.COORDINATOR);
    const student = await createUser(ROLES.ADVISING_STUDENT, {
      fullName: 'Tarek Reversal',
      studentId: '61-1205',
      advisor: advisor._id,
    });
    const term = await createTerm();
    const settledReq = await ExtraHoursRequest.create({
      student: student._id,
      advisor: advisor._id,
      academicTerm: term._id,
      allowance: 30,
      baseHours: 0,
      graduatingWithinYear: false,
      decision: 'Approved',
      settlementOption: 'Pay Now',
      settlementStatus: 'Paid',
      courses: [{ course: new mongoose.Types.ObjectId(), code: 'MATH 402', name: 'Elective Math', hours: 2, repeated: false }],
      history: [{ actor: advisor._id, event: 'Submitted' }],
    });
    await ExtraHoursCharge.create({
      request: settledReq._id,
      student: student._id,
      amount: 1600,
      method: 'Wallet',
      status: 'Paid',
      reference: 'PAY-1205',
    });

    // Role and validation boundaries
    expect((await as(coordinator).post(`/api/extra-hours/${settledReq.id}/request-reversal`, { reason: 'x' })).status).toBe(403);
    expect((await as(otherAdvisor).post(`/api/extra-hours/${settledReq.id}/request-reversal`, { reason: 'x' })).status).toBe(404);
    expect((await as(advisor).post(`/api/extra-hours/${settledReq.id}/request-reversal`, { reason: '   ' })).status).toBe(400);

    // Advisor submits reversal request -> Coordinator notified with link to extra-hours-finance
    const advRes = await as(advisor).post(`/api/extra-hours/${settledReq.id}/request-reversal`, {
      reason: 'Course dropped from student schedule.',
    });
    expect(advRes.status).toBe(200);
    expect(advRes.body.data.request.history.at(-1)).toMatchObject({
      event: 'Reversal requested',
      note: 'Course dropped from student schedule.',
    });
    expect(await notificationsOf(coordinator)).toMatchObject([
      {
        type: 'financial_reversal',
        link: 'extra-hours-finance',
        read: false,
        message: 'Dr. Finance Advisor submitted a financial-reversal request for Tarek Reversal (61-1205) (MATH 402) requiring Coordinator action: Course dropped from student schedule.',
      },
    ]);

    // Owning Advising Student can also submit a reversal request
    const stuRes = await as(student).post(`/api/extra-hours/${settledReq.id}/request-reversal`, {
      reason: 'No longer taking this elective.',
    });
    expect(stuRes.status).toBe(200);
    expect(await notificationsOf(coordinator)).toHaveLength(2);
  });

  it('5b. notifies active Coordinators of financial-reversal action when reopening a processed schedule with a settled extra-hours charge', async () => {
    const advisor = await createUser(ROLES.ADVISOR);
    const coordinator = await createUser(ROLES.COORDINATOR);
    const student = await createUser(ROLES.ADVISING_STUDENT, {
      fullName: 'Reopen Reversal',
      studentId: '61-1206',
      advisor: advisor._id,
    });
    const term = await createTerm();
    const draft = await AdvisingDraft.create({
      student: student._id,
      academicTerm: term._id,
      status: 'Processed',
      version: 1,
      courses: [],
    });
    await ExtraHoursRequest.create({
      student: student._id,
      advisor: advisor._id,
      academicTerm: term._id,
      allowance: 30,
      baseHours: 0,
      graduatingWithinYear: false,
      decision: 'Approved',
      settlementOption: 'Pay Now',
      settlementStatus: 'Paid',
      courses: [{ course: new mongoose.Types.ObjectId(), code: 'MATH 402', name: 'Elective Math', hours: 2, repeated: false }],
      history: [{ actor: advisor._id, event: 'Submitted' }],
    });

    const res = await as(advisor).post(`/api/advising-drafts/${draft.id}/reopen`, {
      reason: 'Need to remove extra-hours course.',
    });
    expect(res.status).toBe(200);

    expect(await notificationsOf(coordinator)).toMatchObject([
      {
        type: 'financial_reversal',
        link: 'extra-hours-finance',
        read: false,
        message: 'Financial-reversal action may be required for Reopen Reversal (61-1206) after reopening a processed schedule with an active extra-hours charge.',
      },
    ]);
  });

  it('never breaks the underlying request action if saving the notification fails', async () => {
    const advisor = await createUser(ROLES.ADVISOR);
    const coordinator = await createUser(ROLES.COORDINATOR);
    const student = await createUser(ROLES.ADVISING_STUDENT, { advisor: advisor._id });
    const term = await createTerm();
    const failed = await Course.create({
      code: 'CSEN 401',
      name: 'Data Structures',
      creditHours: 6,
      type: 'core',
      majors: [{ major: 'CS', semester: 3 }],
      seasons: ['Winter'],
    });
    await StudentCourseRecord.create({ student: student._id, course: failed._id, academicTerm: term._id, status: 'failed', examSession: 'regular' });

    jest.spyOn(Notification, 'create').mockRejectedValue(new Error('DB write failed'));
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {});

    const res = await as(advisor).post('/api/mandatory-course-removal-requests', {
      studentId: student.id,
      courseId: failed.id,
      reason: 'Makeup entitlement.',
    });
    expect(res.status).toBe(201);
    expect(logged).toHaveBeenCalled();
    expect(await notificationsOf(coordinator)).toEqual([]);
  });
});
