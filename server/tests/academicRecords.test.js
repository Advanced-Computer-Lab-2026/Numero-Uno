const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv();

const request = require('supertest');
const app = require('../app');
const User = require('../models/User');
const Course = require('../models/Course');
const AcademicTerm = require('../models/AcademicTerm');
const StudentCourseRecord = require('../models/StudentCourseRecord');
const { ROLES } = require('../constants/roles');
const { signToken } = require('../services/tokenService');

const PASSWORD = 'Correct-Horse-1';
const createUser = (overrides = {}) =>
  User.create({ fullName: 'Test User', email: 'user@guc.edu.eg', password: PASSWORD, role: ROLES.ADVISOR, ...overrides });
const get = (user, path) => request(app).get(path).set('Authorization', `Bearer ${signToken(user)}`);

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

const createCourse = (code, semester, extra = {}) =>
  Course.create({
    code,
    name: `Course ${code}`,
    creditHours: 4,
    type: 'core',
    majors: [{ major: 'CS', semester }],
    seasons: ['Winter'],
    ...extra,
  });

const makeScene = async () => {
  const advisor = await createUser({ fullName: 'Dr. Advisor', email: 'adv@guc.edu.eg', isAdvisorInSystem: true });
  const coordinator = await createUser({ fullName: 'Coord', email: 'coord@guc.edu.eg', role: ROLES.COORDINATOR });
  const admin = await createUser({ fullName: 'Admin', email: 'admin@guc.edu.eg', role: ROLES.ADMINISTRATOR });
  const student = await createUser({
    fullName: 'Mariam Student', email: 'mariam@student.guc.edu.eg', role: ROLES.ADVISING_STUDENT,
    studentId: '64-12345', major: 'CS', currentSemester: 3, advisor: advisor._id,
  });
  const other = await createUser({
    fullName: 'Omar Other', email: 'omar@student.guc.edu.eg', role: ROLES.ADVISING_STUDENT, studentId: '64-54321', major: 'CS',
  });

  const older = await createTerm('Winter', '2024/2025', '2024-10');
  const newer = await createTerm('Spring', '2024/2025', '2025-03');
  const current = await createTerm('Winter', '2025/2026', '2025-10');

  const math = await createCourse('MATH 101', 1);
  const intro = await createCourse('CSEN 101', 1, { prerequisites: [] });
  const physics = await createCourse('PHYS 101', 1);
  const lab = await createCourse('CSEN 102', 2, { prerequisites: [math._id] });
  const retake = await createCourse('CSEN 201', 2);
  const comms = await createCourse('ENGL 201', 2);
  const nowTaking = await createCourse('CSEN 301', 3);

  const rec = (course, term, status, grade = null, examSession = 'regular') => ({
    student: student._id, course: course._id, academicTerm: term._id, status, grade, examSession,
  });

  await StudentCourseRecord.create([
    rec(intro, older, 'completed', 'A'),
    // Failed every attempt: a candidate.
    rec(math, older, 'failed', 'F'),
    rec(math, older, 'failed', 'F', 'first-makeup'),
    rec(math, older, 'failed', 'F', 'second-makeup'),
    // Passed in the first makeup: not a candidate.
    rec(physics, older, 'failed', 'F'),
    rec(physics, older, 'completed', 'C+', 'first-makeup'),
    // Unattended: a candidate.
    rec(lab, newer, 'unattended'),
    // Failed earlier, passed in a later term: not a candidate.
    rec(retake, older, 'failed', 'F'),
    rec(retake, newer, 'completed', 'B'),
    // Failed and now being retaken: not a candidate.
    rec(comms, newer, 'failed', 'F'),
    rec(comms, current, 'current'),
    rec(nowTaking, current, 'current'),
  ]);

  return { advisor, coordinator, admin, student, other };
};

beforeAll(connect);
beforeEach(clear);
afterAll(async () => {
  await clear();
  await disconnect();
});

describe('Req 61 mandatory-course candidates', () => {
  it('lists failed and unattended courses that have not been passed or retaken since', async () => {
    const { advisor, student } = await makeScene();
    const res = await get(advisor, `/api/advising-students/${student.id}/mandatory-courses`);
    expect(res.status).toBe(200);

    const { courses } = res.body.data;
    expect(courses.map((course) => course.code)).toEqual(['MATH 101', 'CSEN 102']);
    expect(courses[0]).toMatchObject({
      reason: 'failed',
      semester: 1,
      creditHours: 4,
      mandatory: true,
      lastResult: { examSession: 'second-makeup', grade: 'F', term: { season: 'Winter', academicYear: '2024/2025' } },
    });
    expect(courses[1]).toMatchObject({ reason: 'unattended', semester: 2, prerequisites: [{ code: 'MATH 101' }] });
  });

  it('returns an empty list for a student with no failed or unattended courses', async () => {
    const { coordinator, other } = await makeScene();
    const res = await get(coordinator, `/api/advising-students/${other.id}/mandatory-courses`);
    expect(res.status).toBe(200);
    expect(res.body.data.courses).toEqual([]);
  });

  it('is open to Advisors and Coordinators only', async () => {
    const { advisor, coordinator, admin, student } = await makeScene();
    const path = `/api/advising-students/${student.id}/mandatory-courses`;
    expect((await get(advisor, path)).status).toBe(200);
    expect((await get(coordinator, path)).status).toBe(200);
    expect((await get(student, path)).status).toBe(403);
    expect((await get(admin, path)).status).toBe(403);
    expect((await request(app).get(path)).status).toBe(401);
  });

  it('returns 400 for an invalid id and 404 for a non-advising student', async () => {
    const { advisor } = await makeScene();
    expect((await get(advisor, '/api/advising-students/nope/mandatory-courses')).status).toBe(400);
    expect((await get(advisor, `/api/advising-students/${advisor.id}/mandatory-courses`)).status).toBe(404);
  });
});

describe('Req 54 academic history for every allowed role', () => {
  it('lets Advisors and Coordinators view any advising student', async () => {
    const { advisor, coordinator, student } = await makeScene();
    for (const viewer of [advisor, coordinator]) {
      const res = await get(viewer, `/api/advising-students/${student.id}/academic-history`);
      expect(res.status).toBe(200);
      expect(res.body.data.student).toMatchObject({ studentId: '64-12345', advisor: { fullName: 'Dr. Advisor' } });
      expect(res.body.data.student.academicHistory.currentCourses.map((c) => c.code).sort()).toEqual([
        'CSEN 301',
        'ENGL 201',
      ]);
    }
  });

  it('lets an advising student view only their own history', async () => {
    const { student, other } = await makeScene();
    expect((await get(student, `/api/advising-students/${student.id}/academic-history`)).status).toBe(200);
    expect((await get(other, `/api/advising-students/${student.id}/academic-history`)).status).toBe(403);
  });

  it('is closed to administrators and anonymous users', async () => {
    const { admin, student } = await makeScene();
    const path = `/api/advising-students/${student.id}/academic-history`;
    expect((await get(admin, path)).status).toBe(403);
    expect((await request(app).get(path)).status).toBe(401);
  });
});
