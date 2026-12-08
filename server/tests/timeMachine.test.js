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

const createCourse = (code, majors, extra = {}) =>
  Course.create({ code, name: `Course ${code}`, creditHours: 4, type: 'core', majors, seasons: ['Winter'], ...extra });

async function makeScene() {
  const advisor = await createUser({ fullName: 'Dr. Advisor', email: 'adv@guc.edu.eg', isAdvisorInSystem: true });
  const coordinator = await createUser({ fullName: 'Coord', email: 'coord@guc.edu.eg', role: ROLES.COORDINATOR });
  const admin = await createUser({ fullName: 'Admin', email: 'admin@guc.edu.eg', role: ROLES.ADMINISTRATOR });
  const student = await createUser({
    fullName: 'Omar Student', email: 'omar@student.guc.edu.eg', role: ROLES.ADVISING_STUDENT,
    studentId: '64-12345', major: 'CS', currentSemester: 5, advisor: advisor._id,
  });
  const other = await createUser({
    fullName: 'Other Student', email: 'other@student.guc.edu.eg', role: ROLES.ADVISING_STUDENT, studentId: '64-54321', major: 'CS',
  });

  const past = await createTerm('Winter', '2024/2025', '2024-10');
  const retake = await createTerm('Spring', '2024/2025', '2025-03');
  const now = await createTerm('Winter', '2025/2026', '2025-10');

  const dmetOnly = await createCourse('DMET 999', [{ major: 'DMET', semester: 3 }]);
  const intro = await createCourse('CSEN 102', [{ major: 'CS', semester: 1 }, { major: 'DMET', semester: 1 }]);
  const data = await createCourse('CSEN 301', [{ major: 'CS', semester: 3 }], { prerequisites: [intro._id, dmetOnly._id] });
  const os = await createCourse('CSEN 602', [{ major: 'CS', semester: 6 }], { prerequisites: [data._id] });
  const math = await createCourse('MATH 501', [{ major: 'CS', semester: 5 }]);

  await StudentCourseRecord.create([
    { student: student._id, course: intro._id, academicTerm: past._id, status: 'completed', grade: 'B' },
    { student: student._id, course: data._id, academicTerm: past._id, status: 'failed', grade: 'F' },
    { student: student._id, course: data._id, academicTerm: retake._id, status: 'completed', grade: 'C' },
    { student: student._id, course: math._id, academicTerm: now._id, status: 'current' },
  ]);

  return { advisor, coordinator, admin, student, other, courses: { intro, data, os, math, dmetOnly } };
}

beforeAll(connect);
afterEach(clear);
afterAll(disconnect);

describe('Graduation Time Machine data', () => {
  it("gives each course of the student's major its best status, prerequisites and the credit limit", async () => {
    const { student, courses } = await makeScene();

    const res = await get(student, `/api/advising-students/${student.id}/time-machine`);

    expect(res.status).toBe(200);
    expect(res.body.data.student).toMatchObject({ fullName: 'Omar Student', major: 'CS', currentSemester: 5 });
    expect(res.body.data.creditLimit).toBe(30);
    expect(res.body.data.creditLimitKnown).toBe(true);
    expect(res.body.data.electivesRequired).toBe(2);
    const byCode = Object.fromEntries(res.body.data.courses.map((course) => [course.code, course]));
    expect(Object.keys(byCode)).toEqual(['CSEN 102', 'CSEN 301', 'MATH 501', 'CSEN 602']);
    // A failed attempt followed by a pass counts as passed.
    expect(byCode['CSEN 301']).toMatchObject({ status: 'completed', grade: 'C', semester: 3 });
    // Prerequisites outside the major are left out: they could never be planned.
    expect(byCode['CSEN 301'].prerequisites).toEqual([courses.intro.id]);
    expect(byCode['MATH 501'].status).toBe('current');
    expect(byCode['CSEN 602']).toMatchObject({ status: 'not_taken', prerequisites: [courses.data.id], seasons: ['Winter'] });
  });

  it('lets Advisors and Coordinators open any advising student, and nobody else', async () => {
    const { advisor, coordinator, admin, student, other } = await makeScene();
    const path = `/api/advising-students/${student.id}/time-machine`;

    expect((await get(advisor, path)).status).toBe(200);
    expect((await get(coordinator, path)).status).toBe(200);
    expect((await get(admin, path)).status).toBe(403);
    expect((await get(other, path)).status).toBe(403);
    expect((await get(advisor, `/api/advising-students/${advisor.id}/time-machine`)).status).toBe(404);
  });

  it('changes nothing in the records', async () => {
    const { student } = await makeScene();
    const before = await StudentCourseRecord.countDocuments();

    await get(student, `/api/advising-students/${student.id}/time-machine`);

    expect(await StudentCourseRecord.countDocuments()).toBe(before);
  });
});
