// Req 43, 44, and 45: Advisor / Coordinator list, search and filter advising-student slot-change requests.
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
const SlotChangeRequest = require('../models/SlotChangeRequest');
const { ROLES } = require('../constants/roles');
const { signToken } = require('../services/tokenService');

const PASSWORD = 'Correct-Horse-1';

const get = (user, query = {}) =>
  request(app)
    .get('/api/slot-change-requests')
    .set('Authorization', `Bearer ${signToken(user)}`)
    .query(query);

let seq = 0;
const createUser = (role, overrides = {}) => {
  seq += 1;
  const student = role === ROLES.NORMAL_STUDENT || role === ROLES.ADVISING_STUDENT;
  return User.create({
    fullName: `StaffSlot ${role} ${seq}`,
    email: `staffslot_${seq}@${student ? 'student.' : ''}guc.edu.eg`,
    password: PASSWORD,
    role,
    ...(role === ROLES.ADVISOR && { isAdvisorInSystem: true }),
    ...(student && { studentId: `61-${String(4300 + seq)}`, major: 'CS', currentSemester: 5 }),
    ...overrides,
  });
};

async function makeScene() {
  const advisorA = await createUser(ROLES.ADVISOR, { fullName: 'Dr. Nadia Farouk' });
  const advisorB = await createUser(ROLES.ADVISOR, { fullName: 'Dr. Karim Mansour' });
  const coordinator = await createUser(ROLES.COORDINATOR, { fullName: 'Dr. Tarek Zaki' });
  const admin = await createUser(ROLES.ADMINISTRATOR);
  const normalStudent = await createUser(ROLES.NORMAL_STUDENT);

  const studentA1 = await createUser(ROLES.ADVISING_STUDENT, { fullName: 'Mariam Alpha', studentId: '61-4301', advisor: advisorA._id });
  const studentA2 = await createUser(ROLES.ADVISING_STUDENT, { fullName: 'Omar Beta', studentId: '61-4302', advisor: advisorA._id });
  const studentB1 = await createUser(ROLES.ADVISING_STUDENT, { fullName: 'Salma Gamma', studentId: '61-4303', advisor: advisorB._id });

  const term = await AcademicTerm.create({
    season: 'Winter',
    academicYear: '2026/2027',
    termStart: '2026-09-01',
    termEnd: '2027-01-31',
    teachingStart: '2026-09-10',
    teachingEnd: '2027-01-15',
    advisingDeadline: '2027-01-01T23:59:00.000Z',
    swapDeadline: '2027-01-05T23:59:00.000Z',
  });

  const csen = await Course.create({ code: 'CSEN 401', name: 'Data Structures', creditHours: 4, type: 'core', majors: [{ major: 'CS', semester: 4 }], seasons: ['Winter'] });
  const math = await Course.create({ code: 'MATH 402', name: 'Elective Math', creditHours: 2, type: 'elective', majors: [{ major: 'CS', semester: 5 }], seasons: ['Winter'] });

  const offeringId = new mongoose.Types.ObjectId();
  const slot = { slotId: new mongoose.Types.ObjectId(), groupNumber: 1, day: 'Monday', startTime: '10:15', endTime: '11:45', room: 'C7.01' };

  const [d1, d2, d3] = await AdvisingDraft.create([
    { student: studentA1._id, academicTerm: term._id, status: 'Ready for Student Review' },
    { student: studentA2._id, academicTerm: term._id, status: 'Ready for Student Review' },
    { student: studentB1._id, academicTerm: term._id, status: 'Ready for Student Review' },
  ]);

  const [r1, r2, r3, r4] = await SlotChangeRequest.create([
    {
      student: studentA1._id, draft: d1._id, academicTerm: term._id, course: csen._id, offering: offeringId,
      componentType: 'tutorial', currentSlot: slot, note: 'Prefer afternoon.', status: 'Pending',
      createdAt: new Date('2026-11-22T10:00:00.000Z'),
    },
    {
      student: studentA2._id, draft: d2._id, academicTerm: term._id, course: math._id, offering: offeringId,
      componentType: 'tutorial', currentSlot: slot, status: 'Approved',
      replacementSlot: { ...slot, groupNumber: 2, day: 'Tuesday' },
      responseNote: 'Moved to group 2.', respondedBy: advisorA._id, respondedAt: new Date('2026-11-19T10:00:00.000Z'),
      createdAt: new Date('2026-11-18T10:00:00.000Z'),
    },
    {
      student: studentA1._id, draft: d1._id, academicTerm: term._id, course: csen._id, offering: offeringId,
      componentType: 'lecture', currentSlot: slot, status: 'Withdrawn', withdrawnAt: new Date('2026-11-15T12:00:00.000Z'),
      createdAt: new Date('2026-11-15T09:00:00.000Z'),
    },
    {
      student: studentB1._id, draft: d3._id, academicTerm: term._id, course: math._id, offering: offeringId,
      componentType: 'lab', currentSlot: slot, note: 'Commute clash.', status: 'Rejected',
      responseNote: 'Full.', respondedBy: coordinator._id, respondedAt: new Date('2026-11-21T10:00:00.000Z'),
      createdAt: new Date('2026-11-20T10:00:00.000Z'),
    },
  ]);

  return { advisorA, advisorB, coordinator, admin, normalStudent, studentA1, studentA2, studentB1, csen, math, r1, r2, r3, r4 };
}

beforeAll(connect);
beforeEach(clear);
afterAll(async () => {
  await clear();
  await disconnect();
});

describe('Req 43: view advising-student slot-change requests (role scoping)', () => {
  it('shows an Advisor only requests from their assigned advising students, newest first', async () => {
    const s = await makeScene();
    const res = await get(s.advisorA);
    expect(res.status).toBe(200);
    expect(res.body.data.requests.map((r) => r.id)).toEqual([s.r1.id, s.r2.id, s.r3.id]);
    expect(res.body.data.requests[0]).toMatchObject({
      status: 'Pending',
      student: { studentId: '61-4301', fullName: 'Mariam Alpha' },
      advisor: { id: s.advisorA.id, fullName: 'Dr. Nadia Farouk' },
      course: { code: 'CSEN 401' },
      term: 'Winter 2026/2027',
    });
    expect(res.body.data.filterOptions.advisors.map((a) => a.id)).toEqual([s.advisorA.id]);
  });

  it('shows a Coordinator all advising-student slot-change requests across Advisors, newest first', async () => {
    const s = await makeScene();
    const res = await get(s.coordinator);
    expect(res.status).toBe(200);
    expect(res.body.data.requests.map((r) => r.id)).toEqual([s.r1.id, s.r4.id, s.r2.id, s.r3.id]);
    expect(res.body.data.filterOptions.advisors.map((a) => a.id).sort()).toEqual([s.advisorA.id, s.advisorB.id].sort());
    expect(res.body.data.filterOptions.courses.map((c) => c.code)).toEqual(['CSEN 401', 'MATH 402']);
  });

  it('enforces authentication and role permissions (Advisor and Coordinator only)', async () => {
    const s = await makeScene();
    expect((await request(app).get('/api/slot-change-requests')).status).toBe(401);
    expect((await get(s.studentA1)).status).toBe(403);
    expect((await get(s.normalStudent)).status).toBe(403);
    expect((await get(s.admin)).status).toBe(403);
  });

  it('prevents an Advisor from reading another Advisor\'s students via ?advisor=', async () => {
    const s = await makeScene();
    const res = await get(s.advisorA, { advisor: s.advisorB.id });
    expect(res.status).toBe(200);
    expect(res.body.data.requests).toEqual([]);
  });
});

describe('Req 44: search slot-change requests by student ID, student name or course code', () => {
  it('matches by student ID, student name, and course code (case-insensitive, plain text)', async () => {
    const s = await makeScene();
    expect((await get(s.coordinator, { search: '61-4302' })).body.data.requests.map((r) => r.id)).toEqual([s.r2.id]);
    expect((await get(s.coordinator, { search: 'salma' })).body.data.requests.map((r) => r.id)).toEqual([s.r4.id]);
    expect((await get(s.coordinator, { search: 'csen 401' })).body.data.requests.map((r) => r.id)).toEqual([s.r1.id, s.r3.id]);
    // Advisor search still respects assigned-student scope!
    expect((await get(s.advisorA, { search: 'Salma' })).body.data.requests).toEqual([]);
    // Regex metacharacters are treated as plain text.
    expect((await get(s.coordinator, { search: '.*' })).body.data.requests).toEqual([]);
  });
});

describe('Req 45: filter slot-change requests by status, Advisor, course and submission date', () => {
  it('filters by each criterion individually and in combination', async () => {
    const s = await makeScene();

    expect((await get(s.coordinator, { status: 'Pending' })).body.data.requests.map((r) => r.id)).toEqual([s.r1.id]);
    expect((await get(s.coordinator, { status: 'Rejected' })).body.data.requests.map((r) => r.id)).toEqual([s.r4.id]);
    expect((await get(s.coordinator, { advisor: s.advisorB.id })).body.data.requests.map((r) => r.id)).toEqual([s.r4.id]);
    expect((await get(s.coordinator, { course: s.math.id })).body.data.requests.map((r) => r.id)).toEqual([s.r4.id, s.r2.id]);
    expect((await get(s.coordinator, { submittedFrom: '2026-11-19', submittedTo: '2026-11-22' })).body.data.requests.map((r) => r.id))
      .toEqual([s.r1.id, s.r4.id]);

    // Combined: Advisor A + course CSEN 401 + status Withdrawn + date range
    const combined = await get(s.coordinator, {
      advisor: s.advisorA.id,
      course: s.csen.id,
      status: 'Withdrawn',
      submittedFrom: '2026-11-15',
      submittedTo: '2026-11-15',
    });
    expect(combined.status).toBe(200);
    expect(combined.body.data.requests.map((r) => r.id)).toEqual([s.r3.id]);
  });

  it('rejects invalid filter values with 400', async () => {
    const s = await makeScene();
    expect((await get(s.coordinator, { status: 'Bogus' })).status).toBe(400);
    expect((await get(s.coordinator, { advisor: 'not-an-id' })).status).toBe(400);
    expect((await get(s.coordinator, { course: 'not-an-id' })).status).toBe(400);
    expect((await get(s.coordinator, { submittedFrom: '2026-13-99' })).status).toBe(400);
    expect((await get(s.coordinator, { submittedTo: 'bad' })).status).toBe(400);
    expect((await get(s.coordinator, { submittedFrom: '2026-11-25', submittedTo: '2026-11-20' })).status).toBe(400);
  });
});
