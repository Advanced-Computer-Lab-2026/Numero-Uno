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
const get = (user) => request(app).get('/api/policy-sandbox').set('Authorization', `Bearer ${signToken(user)}`);

const createCourse = (code, majors, extra = {}) =>
  Course.create({ code, name: `Course ${code}`, creditHours: 4, type: 'core', majors, seasons: ['Winter'], ...extra });

async function makeScene() {
  const advisor = await createUser({ fullName: 'Dr. Advisor', email: 'adv@guc.edu.eg', isAdvisorInSystem: true });
  const coordinator = await createUser({ fullName: 'Coord', email: 'coord@guc.edu.eg', role: ROLES.COORDINATOR });
  const admin = await createUser({ fullName: 'Admin', email: 'admin@guc.edu.eg', role: ROLES.ADMINISTRATOR });
  const student = await createUser({
    fullName: 'Amal Student', email: 'amal@student.guc.edu.eg', role: ROLES.ADVISING_STUDENT,
    studentId: '64-1', major: 'CS', currentSemester: 5,
  });
  const probation = await createUser({
    fullName: 'Badr Student', email: 'badr@student.guc.edu.eg', role: ROLES.ADVISING_STUDENT,
    studentId: '64-2', major: 'CS', currentSemester: 3, academicStanding: 'Probation',
  });
  const approved = await createUser({
    fullName: 'Celine Student', email: 'celine@student.guc.edu.eg', role: ROLES.ADVISING_STUDENT,
    studentId: '64-3', major: 'DMET', currentSemester: 8, approvedCreditHourLimit: 40,
  });
  const unknown = await createUser({
    fullName: 'Dina Student', email: 'dina@student.guc.edu.eg', role: ROLES.ADVISING_STUDENT, studentId: '64-4',
  });

  const createTerm = (season, academicYear, start) =>
    AcademicTerm.create({
      season, academicYear, termStart: `${start}-01`, termEnd: `${start}-28`, teachingStart: `${start}-02`,
      teachingEnd: `${start}-27`, advisingDeadline: `${start}-02T10:00:00.000Z`, swapDeadline: `${start}-03T10:00:00.000Z`,
    });
  const past = await createTerm('Winter', '2024/2025', '2024-10');
  const term = await createTerm('Winter', '2025/2026', '2025-10');
  const intro = await createCourse('CSEN 102', [{ major: 'CS', semester: 1 }, { major: 'DMET', semester: 1 }]);
  const data = await createCourse('CSEN 301', [{ major: 'CS', semester: 3 }], { prerequisites: [intro._id] });
  const media = await createCourse('DMET 501', [{ major: 'DMET', semester: 5 }]);

  await StudentCourseRecord.create([
    { student: student._id, course: intro._id, academicTerm: past._id, status: 'failed', grade: 'F' },
    { student: student._id, course: intro._id, academicTerm: term._id, status: 'completed', grade: 'B' },
    { student: student._id, course: data._id, academicTerm: term._id, status: 'current' },
  ]);

  return { advisor, coordinator, admin, student, probation, approved, unknown, courses: { intro, data, media } };
}

beforeAll(connect);
afterEach(clear);
afterAll(disconnect);

describe('Policy Sandbox data', () => {
  it("gives every advising student's limit, what it is made of, and their course statuses", async () => {
    const { coordinator, courses } = await makeScene();

    const res = await get(coordinator);

    expect(res.status).toBe(200);
    const { curricula, students, maxCreditHours, electivesRequired } = res.body.data;
    expect(maxCreditHours).toBe(34);
    expect(electivesRequired).toBe(2);
    expect(curricula.CS.map((course) => course.code)).toEqual(['CSEN 102', 'CSEN 301']);
    expect(curricula.CS[1].prerequisites).toEqual([courses.intro.id]);
    expect(curricula.DMET.map((course) => course.code)).toEqual(['CSEN 102', 'DMET 501']);

    const byName = Object.fromEntries(students.map((student) => [student.fullName, student]));
    expect(byName['Amal Student']).toMatchObject({
      normalAllowance: 30, onProbation: false, approvedLimit: null, creditLimit: 30,
      // The better of two attempts counts.
      statuses: { [courses.intro.id]: 'completed', [courses.data.id]: 'current' },
    });
    // Probation takes 25% off, rounded up.
    expect(byName['Badr Student']).toMatchObject({ normalAllowance: 34, onProbation: true, creditLimit: 26 });
    // An approved limit never goes above 34.
    expect(byName['Celine Student']).toMatchObject({ normalAllowance: 24, approvedLimit: 40, creditLimit: 34 });
    expect(byName['Dina Student']).toMatchObject({ major: null, normalAllowance: null, creditLimit: null, statuses: {} });
  });

  it('is open to Coordinators only, and changes nothing', async () => {
    const { advisor, coordinator, admin, student } = await makeScene();
    const before = await StudentCourseRecord.countDocuments();

    expect((await get(coordinator)).status).toBe(200);
    expect((await get(advisor)).status).toBe(403);
    expect((await get(admin)).status).toBe(403);
    expect((await get(student)).status).toBe(403);
    expect((await request(app).get('/api/policy-sandbox')).status).toBe(401);
    expect(await StudentCourseRecord.countDocuments()).toBe(before);
  });
});
