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

const createTerm = (season, academicYear, startYear) =>
  AcademicTerm.create({
    season,
    academicYear,
    termStart: `${startYear}-09-20`,
    termEnd: `${startYear}-12-31`,
    teachingStart: `${startYear}-09-27`,
    teachingEnd: `${startYear}-12-20`,
    advisingDeadline: `${startYear}-09-25`,
    swapDeadline: `${startYear}-10-08`,
  });

const createCourse = (code, seasons) =>
  Course.create({ code, name: `Course ${code}`, creditHours: 6, type: 'core', majors: [{ major: 'CS', semester: 1 }], seasons });

const makeScene = async () => {
  const advisor = await createUser({ fullName: 'Dr. Advisor', email: 'adv@guc.edu.eg', isAdvisorInSystem: true });
  const coordinator = await createUser({ fullName: 'Coord', email: 'coord@guc.edu.eg', role: ROLES.COORDINATOR });
  const admin = await createUser({ fullName: 'Admin', email: 'admin@guc.edu.eg', role: ROLES.ADMINISTRATOR });
  const student = await createUser({
    fullName: 'Mariam Student', email: 'mariam@student.guc.edu.eg', role: ROLES.ADVISING_STUDENT, studentId: '64-12345', major: 'CS',
  });
  const other = await createUser({
    fullName: 'Omar Other', email: 'omar@student.guc.edu.eg', role: ROLES.ADVISING_STUDENT, studentId: '64-54321', major: 'CS',
  });

  const winter25 = await createTerm('Winter', '2025/2026', 2025);
  const spring25 = await createTerm('Spring', '2025/2026', 2026);
  const winter24 = await createTerm('Winter', '2024/2025', 2024);

  const math = await createCourse('MATH 101', ['Winter']);
  const physics = await createCourse('PHYS 101', ['Spring']);
  const intro = await createCourse('CSEN 101', ['Winter']);

  await StudentCourseRecord.create([
    { student: student._id, course: math._id, academicTerm: winter25._id, status: 'failed', grade: 'F' },
    { student: student._id, course: math._id, academicTerm: winter25._id, examSession: 'first-makeup', status: 'failed', grade: 'F' },
    { student: student._id, course: math._id, academicTerm: winter25._id, examSession: 'second-makeup', status: 'completed', grade: 'C' },
    { student: student._id, course: physics._id, academicTerm: spring25._id, status: 'completed', grade: 'B+' },
    { student: student._id, course: intro._id, academicTerm: winter24._id, status: 'completed', grade: 'A' },
  ]);

  return { advisor, coordinator, admin, student, other };
};

beforeAll(connect);
beforeEach(clear);
afterAll(async () => {
  await clear();
  await disconnect();
});

describe('Req 55 transcript academic years', () => {
  it('lists the years the student attended, newest first', async () => {
    const { advisor, student } = await makeScene();
    const res = await get(advisor, `/api/advising-students/${student.id}/transcript/years`);
    expect(res.status).toBe(200);
    expect(res.body.data.years).toEqual(['2025/2026', '2024/2025']);
  });

  it('returns no years for a student without records', async () => {
    const { coordinator, other } = await makeScene();
    const res = await get(coordinator, `/api/advising-students/${other.id}/transcript/years`);
    expect(res.status).toBe(200);
    expect(res.body.data.years).toEqual([]);
  });
});

describe('Req 55 view transcript for a selected year', () => {
  it('groups results by season with regular, first-makeup and second-makeup columns', async () => {
    const { coordinator, student } = await makeScene();
    const res = await get(coordinator, `/api/advising-students/${student.id}/transcript?academicYear=2025/2026`);
    expect(res.status).toBe(200);

    const { transcript } = res.body.data;
    expect(transcript.student).toMatchObject({ studentId: '64-12345', fullName: 'Mariam Student' });
    expect(transcript.academicYear).toBe('2025/2026');

    const [math] = Object.values(transcript.groupedRecords.Winter);
    expect(math.course.code).toBe('MATH 101');
    expect(math.results).toEqual({
      regular: { status: 'failed', grade: 'F' },
      'first-makeup': { status: 'failed', grade: 'F' },
      'second-makeup': { status: 'completed', grade: 'C' },
    });

    const [physics] = Object.values(transcript.groupedRecords.Spring);
    expect(physics.results).toMatchObject({ regular: { grade: 'B+' }, 'first-makeup': null, 'second-makeup': null });
    expect(transcript.groupedRecords.Summer).toEqual({});
  });

  it('does not include courses from other academic years', async () => {
    const { advisor, student } = await makeScene();
    const res = await get(advisor, `/api/advising-students/${student.id}/transcript?academicYear=2024/2025`);
    const codes = Object.values(res.body.data.transcript.groupedRecords)
      .flatMap((season) => Object.values(season))
      .map((entry) => entry.course.code);
    expect(codes).toEqual(['CSEN 101']);
  });

  it('rejects a missing or malformed academic year', async () => {
    const { advisor, student } = await makeScene();
    expect((await get(advisor, `/api/advising-students/${student.id}/transcript`)).status).toBe(400);
    expect((await get(advisor, `/api/advising-students/${student.id}/transcript?academicYear=2025`)).status).toBe(400);
  });

  it('returns 400 for an invalid id and 404 for a non-advising student', async () => {
    const { advisor } = await makeScene();
    expect((await get(advisor, '/api/advising-students/not-an-id/transcript?academicYear=2025/2026')).status).toBe(400);
    expect((await get(advisor, `/api/advising-students/${advisor.id}/transcript?academicYear=2025/2026`)).status).toBe(404);
  });
});

describe('Req 55 transcript access rules', () => {
  it('lets an advising student view only their own transcript', async () => {
    const { student, other } = await makeScene();
    expect((await get(student, `/api/advising-students/${student.id}/transcript/years`)).status).toBe(200);
    expect((await get(student, `/api/advising-students/${student.id}/transcript?academicYear=2025/2026`)).status).toBe(200);
    expect((await get(other, `/api/advising-students/${student.id}/transcript/years`)).status).toBe(403);
    expect((await get(other, `/api/advising-students/${student.id}/transcript?academicYear=2025/2026`)).status).toBe(403);
  });

  it('is closed to administrators, normal students and anonymous users', async () => {
    const { admin, student } = await makeScene();
    const normal = await createUser({ email: 'nora@student.guc.edu.eg', role: ROLES.NORMAL_STUDENT, studentId: '64-99999' });
    const path = `/api/advising-students/${student.id}/transcript?academicYear=2025/2026`;
    expect((await get(admin, path)).status).toBe(403);
    expect((await get(normal, path)).status).toBe(403);
    expect((await request(app).get(path)).status).toBe(401);
  });

  it('lets Advisors and Coordinators, but not students, pick a student to view', async () => {
    const { advisor, coordinator, student } = await makeScene();
    const res = await get(coordinator, '/api/advising-students/transcript/students?search=64-12345');
    expect(res.status).toBe(200);
    expect(res.body.data.students.map((s) => s.studentId)).toEqual(['64-12345']);
    expect((await get(advisor, '/api/advising-students/transcript/students')).status).toBe(200);
    expect((await get(student, '/api/advising-students/transcript/students')).status).toBe(403);
  });
});

describe('Req 56 download the transcript as a PDF', () => {
  const pdfPath = (student, year = '2025/2026') => `/api/advising-students/${student.id}/transcript/pdf?academicYear=${year}`;
  const getPdf = (user, path) => get(user, path).buffer(true).parse((res, done) => {
    const chunks = [];
    res.on('data', (chunk) => chunks.push(chunk));
    res.on('end', () => done(null, Buffer.concat(chunks)));
  });

  it('returns a PDF attachment of the selected year', async () => {
    const { advisor, student } = await makeScene();
    const res = await getPdf(advisor, pdfPath(student));
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toBe('attachment; filename="transcript-64-12345-2025-2026.pdf"');
    expect(res.body.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('lets an advising student download only their own transcript', async () => {
    const { student, other } = await makeScene();
    expect((await getPdf(student, pdfPath(student))).status).toBe(200);
    expect((await get(other, pdfPath(student))).status).toBe(403);
  });

  it('is closed to administrators and anonymous users', async () => {
    const { admin, student } = await makeScene();
    expect((await get(admin, pdfPath(student))).status).toBe(403);
    expect((await request(app).get(pdfPath(student))).status).toBe(401);
  });

  it('rejects a malformed academic year with a JSON error', async () => {
    const { coordinator, student } = await makeScene();
    const res = await get(coordinator, pdfPath(student, 'bad'));
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });
});
