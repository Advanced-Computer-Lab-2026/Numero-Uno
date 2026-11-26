const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv();

const request = require('supertest');
const app = require('../app');
const User = require('../models/User');
const Course = require('../models/Course');
const AcademicTerm = require('../models/AcademicTerm');
const StudentCourseRecord = require('../models/StudentCourseRecord');
const AdvisingDraft = require('../models/AdvisingDraft');
const ExtraHoursRequest = require('../models/ExtraHoursRequest');
const { ROLES } = require('../constants/roles');
const { signToken } = require('../services/tokenService');

const PASSWORD = 'Correct-Horse-1';
const createUser = (overrides = {}) =>
  User.create({ fullName: 'Test User', email: 'user@guc.edu.eg', password: PASSWORD, role: ROLES.ADVISOR, ...overrides });
const get = (user, path) => request(app).get(path).set('Authorization', `Bearer ${signToken(user)}`);

const makeScene = async () => {
  const me = await createUser({ fullName: 'Dr. Me', email: 'me@guc.edu.eg', isAdvisorInSystem: true });
  const other = await createUser({ fullName: 'Dr. Other', email: 'other@guc.edu.eg', isAdvisorInSystem: true });
  const mine = await createUser({
    fullName: 'Mariam Mine', email: 'mariam@student.guc.edu.eg', role: ROLES.ADVISING_STUDENT, studentId: '64-12345',
    major: 'CS', advisor: me._id, scheduleStatus: 'Draft', blockingStep: 'Advisor review', advisingReason: 'Failed course',
  });
  const theirs = await createUser({
    fullName: 'Omar Theirs', email: 'omar@student.guc.edu.eg', role: ROLES.ADVISING_STUDENT, studentId: '64-54321',
    major: 'DMET', advisor: other._id, scheduleStatus: 'Processed', advisingReason: 'Late registration', pendingRequestType: 'Slot change',
  });
  const normal = await createUser({
    fullName: 'Nora Normal', email: 'nora@student.guc.edu.eg', role: ROLES.NORMAL_STUDENT, studentId: '64-99999',
  });
  return { me, other, mine, theirs, normal };
};

beforeAll(connect);
beforeEach(clear);
afterAll(async () => {
  await clear();
  await disconnect();
});

describe('Req 50 list advising students', () => {
  it('shows every advising student, including those of other advisors, but no normal students', async () => {
    const { me } = await makeScene();
    const res = await get(me, '/api/advising-students');
    expect(res.status).toBe(200);
    expect(res.body.data.students.map((s) => s.studentId)).toEqual(['64-12345', '64-54321']);
    const row = res.body.data.students.find((s) => s.studentId === '64-54321');
    expect(row).toMatchObject({ advisor: { fullName: 'Dr. Other' }, scheduleStatus: 'Processed' });
    expect(res.body.data.students[0]).toMatchObject({ blockingStep: 'Advisor review' });
    expect(res.body.data.students[0].updatedAt).toBeDefined();
    expect(JSON.stringify(res.body)).not.toMatch(/password/i);
  });

  it('is limited to advisors', async () => {
    const { mine } = await makeScene();
    const coordinator = await createUser({ email: 'c@guc.edu.eg', role: ROLES.COORDINATOR });
    const administrator = await createUser({ email: 'admin@guc.edu.eg', role: ROLES.ADMINISTRATOR });
    expect((await get(mine, '/api/advising-students')).status).toBe(403);
    expect((await get(coordinator, '/api/advising-students')).status).toBe(403);
    expect((await get(administrator, '/api/advising-students')).status).toBe(403);
    // Their separately allowed overview/academic-history actions stay available.
    expect((await get(coordinator, `/api/advising-students/${mine.id}`)).status).toBe(200);
    expect((await get(administrator, `/api/advising-students/${mine.id}`)).status).toBe(200);
    expect((await get(coordinator, '/api/advising-students/transcript/students')).status).toBe(200);
    expect((await request(app).get('/api/advising-students')).status).toBe(401);
  });
});

describe('Req 51 search', () => {
  it.each([['64-54'], ['omar theirs'], ['OMAR@student']])('finds a student by %s', async (term) => {
    const { me } = await makeScene();
    const res = await get(me, '/api/advising-students').query({ search: term });
    expect(res.body.data.students.map((s) => s.studentId)).toEqual(['64-54321']);
  });

  it('treats the search as plain text, not a regex', async () => {
    const { me } = await makeScene();
    const res = await get(me, '/api/advising-students').query({ search: '.*' });
    expect(res.status).toBe(200);
    expect(res.body.data.students).toEqual([]);
  });
});

describe('Req 52 filters', () => {
  it('filters by advisor (My assigned students) and combines filters', async () => {
    const { me, other } = await makeScene();
    const mineOnly = await get(me, '/api/advising-students').query({ advisor: me.id });
    expect(mineOnly.body.data.students.map((s) => s.studentId)).toEqual(['64-12345']);
    const theirs = await get(me, '/api/advising-students').query({ advisor: other.id, major: 'DMET' });
    expect(theirs.body.data.students.map((s) => s.studentId)).toEqual(['64-54321']);
    const none = await get(me, '/api/advising-students').query({ advisor: other.id, major: 'CS' });
    expect(none.body.data.students).toEqual([]);
  });

  it('filters by reason, schedule status and pending request type; blank filters are ignored', async () => {
    const { me } = await makeScene();
    const q = (query) => get(me, '/api/advising-students').query(query).then((r) => r.body.data.students.map((s) => s.studentId));
    expect(await q({ advisingReason: 'Failed course' })).toEqual(['64-12345']);
    expect(await q({ scheduleStatus: 'Processed' })).toEqual(['64-54321']);
    expect(await q({ pendingRequestType: 'Slot change' })).toEqual(['64-54321']);
    expect(await q({ advisor: '', major: '', scheduleStatus: '' })).toHaveLength(2);
  });

  it('rejects a malformed advisor id and offers filter options', async () => {
    const { me } = await makeScene();
    expect((await get(me, '/api/advising-students').query({ advisor: 'nope' })).status).toBe(400);
    const { filterOptions } = (await get(me, '/api/advising-students')).body.data;
    expect(filterOptions.advisors.map((a) => a.fullName)).toEqual(['Dr. Me', 'Dr. Other']);
    expect(filterOptions.scheduleStatuses).toEqual(['Draft', 'Processed']);
  });
});

describe('Req 53 open a student', () => {
  it("lets any advisor open another advisor's student", async () => {
    const { me, theirs } = await makeScene();
    const res = await get(me, `/api/advising-students/${theirs.id}`);
    expect(res.status).toBe(200);
    expect(res.body.data.student).toMatchObject({ studentId: '64-54321', major: 'DMET', advisor: { fullName: 'Dr. Other' } });
    expect(JSON.stringify(res.body)).not.toMatch(/password|resetOtp/i);
  });

  it('404s for normal students and unknown ids, 400s for bad ids', async () => {
    const { me, normal } = await makeScene();
    expect((await get(me, `/api/advising-students/${normal.id}`)).status).toBe(404);
    expect((await get(me, '/api/advising-students/000000000000000000000000')).status).toBe(404);
    expect((await get(me, '/api/advising-students/xyz')).status).toBe(400);
  });
});


describe('Req 59 advising overview', () => {
  it('shows the calculated allowance, derived workflow status and bachelor-project eligibility', async () => {
    const advisor = await createUser({ fullName: 'Dr. Overview', email: 'overview@guc.edu.eg', isAdvisorInSystem: true });
    const student = await createUser({
      fullName: 'Eligible Advisee',
      email: 'eligible@student.guc.edu.eg',
      role: ROLES.ADVISING_STUDENT,
      studentId: '64-59001',
      major: 'CS',
      currentSemester: 5,
      gpa: 3.7,
      academicStanding: 'Good Standing',
      advisor: advisor._id,
    });
    const term = await AcademicTerm.create({
      season: 'Winter',
      academicYear: '2026/2027',
      termStart: '2026-10-01',
      termEnd: '2027-01-31',
      teachingStart: '2026-10-05',
      teachingEnd: '2027-01-20',
      advisingDeadline: '2027-01-15T23:59:00Z',
      swapDeadline: '2027-01-15T23:59:00Z',
    });
    const courses = await Course.create([
      { code: 'AS 102', name: 'English for Academic Purposes', creditHours: 2, type: 'core', majors: [{ major: 'CS', semester: 1 }], seasons: ['Winter'] },
      { code: 'DE 202', name: 'German 2', creditHours: 4, type: 'huma', majors: [{ major: 'CS', semester: 2 }], seasons: ['Spring'] },
      { code: 'CSEN 301', name: 'Data Structures', creditHours: 6, type: 'core', majors: [{ major: 'CS', semester: 3 }], seasons: ['Winter'] },
      { code: 'RPW 401', name: 'Research Paper Writing', creditHours: 2, type: 'core', majors: [{ major: 'CS', semester: 4 }], seasons: ['Spring'] },
    ]);

    await StudentCourseRecord.create([
      { student: student._id, course: courses[0]._id, academicTerm: term._id, status: 'completed' },
      { student: student._id, course: courses[1]._id, academicTerm: term._id, status: 'completed' },
      { student: student._id, course: courses[2]._id, academicTerm: term._id, status: 'failed' },
      { student: student._id, course: courses[3]._id, academicTerm: term._id, status: 'completed' },
    ]);
    await AdvisingDraft.create({ student: student._id, academicTerm: term._id, status: 'Ready for Student Review' });
    await ExtraHoursRequest.create({
      student: student._id,
      advisor: advisor._id,
      academicTerm: term._id,
      courses: [{ course: courses[2]._id, code: courses[2].code, name: courses[2].name, hours: 6, repeated: true }],
      allowance: 23,
      baseHours: 23,
      graduatingWithinYear: false,
      decision: 'Pending',
    });

    const pending = await get(advisor, `/api/advising-students/${student.id}`);
    expect(pending.status).toBe(200);
    expect(pending.body.data.student).toMatchObject({
      creditHourAllowance: { hours: 23, standardHours: 30, probation: true, reductionPercent: 25 },
      scheduleStatus: 'Pending Approval',
      bachelorProjectEligibility: { eligible: true, status: 'Eligible' },
    });

    const coordinator = await createUser({ email: 'overview.coordinator@guc.edu.eg', role: ROLES.COORDINATOR });
    const administrator = await createUser({ email: 'overview.admin@guc.edu.eg', role: ROLES.ADMINISTRATOR });
    for (const staffUser of [coordinator, administrator]) {
      const details = await get(staffUser, `/api/users/students/${student.id}`);
      expect(details.status).toBe(200);
      expect(details.body.data.student.creditHourAllowance.hours).toBe(23);
      expect(details.body.data.student.bachelorProjectEligibility.eligible).toBe(true);
      expect(details.body.data.student.scheduleStatus).toBe('Pending Approval');
    }

    await ExtraHoursRequest.updateMany({ student: student._id }, { $set: { decision: 'Rejected' } });
    const settled = await get(advisor, `/api/advising-students/${student.id}`);
    expect(settled.body.data.student.scheduleStatus).toBe('Ready for Student Review');
  });
});
