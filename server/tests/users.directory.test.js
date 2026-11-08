const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv(); // must run before the app/services read process.env

const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../app');
const User = require('../models/User');
const { ROLES } = require('../constants/roles');
const { signToken } = require('../services/tokenService');

const PASSWORD = 'Correct-Horse-1';
const createUser = (overrides) => User.create({ password: PASSWORD, ...overrides });

const as = (user) => ({
  get: (path) => {
    const req = request(app).get(path);
    return user ? req.set('Authorization', `Bearer ${signToken(user)}`) : req;
  },
});

beforeAll(connect);
beforeEach(clear);
afterAll(async () => {
  await clear();
  await disconnect();
});

describe('student directory (Req 6-9)', () => {
  let coordinator;
  let admin;
  let nadia;
  let omar;
  let ahmed;
  let rana;

  beforeEach(async () => {
    coordinator = await createUser({ fullName: 'Cara Coordinator', email: 'cara@guc.edu.eg', role: ROLES.COORDINATOR });
    admin = await createUser({ fullName: 'Mona Admin', email: 'mona@guc.edu.eg', role: ROLES.ADMINISTRATOR });
    nadia = await createUser({ fullName: 'Dr. Nadia Farouk', email: 'nadia@guc.edu.eg', role: ROLES.ADVISOR, isAdvisorInSystem: true });
    omar = await createUser({ fullName: 'Dr. Omar Hegazy', email: 'omar@guc.edu.eg', role: ROLES.ADVISOR, isAdvisorInSystem: false });
    ahmed = await createUser({
      fullName: 'Ahmed Hassan', email: 'ahmed@student.guc.edu.eg', role: ROLES.ADVISING_STUDENT, studentId: '58-1001',
      major: 'CS', currentSemester: 3, academicStanding: 'Probation', advisor: nadia._id, scheduleStatus: 'Draft',
      blockingStep: 'Advisor review', gpa: 3.8, faculty: 'MET', studyGroup: 'G2', enrollmentStatus: 'Enrolled',
    });
    rana = await createUser({
      fullName: 'Rana Wael', email: 'rana@student.guc.edu.eg', role: ROLES.NORMAL_STUDENT, studentId: '58-2001',
      major: 'DMET', currentSemester: 5, academicStanding: 'Good Academic Standing', scheduleStatus: 'Schedule Assigned',
    });
    await createUser({
      fullName: 'Inactive Student', email: 'inactive@student.guc.edu.eg', role: ROLES.NORMAL_STUDENT, studentId: '58-2002',
      major: 'CS', currentSemester: 3, isActive: false,
    });
  });

  const list = (query = '', user = coordinator) => as(user).get(`/api/users/students${query}`);
  const names = (res) => res.body.data.students.map((s) => s.fullName);

  describe('Req 6: the list', () => {
    it('shows and filters legacy normal assignments as Schedule Assigned without mixing advising Processed schedules', async () => {
      await User.updateOne({ _id: rana._id }, { scheduleStatus: 'Processed' });
      await User.updateOne({ _id: ahmed._id }, { scheduleStatus: 'Processed' });
      const assigned = await list('?scheduleStatus=Schedule%20Assigned');
      expect(names(assigned)).toEqual(['Rana Wael']);
      expect(assigned.body.data.students[0].scheduleStatus).toBe('Schedule Assigned');
      expect(names(await list('?scheduleStatus=Processed'))).toEqual(['Ahmed Hassan']);
    });

    it('lists every student (never staff), by name, with the directory fields and no private data', async () => {
      const res = await list();

      expect(res.status).toBe(200);
      expect(names(res)).toEqual(['Ahmed Hassan', 'Inactive Student', 'Rana Wael']);
      expect(res.body.data.students[0]).toEqual({
        id: ahmed.id,
        fullName: 'Ahmed Hassan',
        email: 'ahmed@student.guc.edu.eg',
        studentId: '58-1001',
        role: ROLES.ADVISING_STUDENT,
        major: 'CS',
        currentSemester: 3,
        academicStanding: 'Probation',
        advisor: { id: nadia.id, fullName: 'Dr. Nadia Farouk', email: 'nadia@guc.edu.eg' },
        scheduleStatus: 'Draft',
        blockingStep: 'Advisor review',
        isActive: true,
        updatedAt: expect.any(String),
      });
      expect(JSON.stringify(res.body)).not.toMatch(/password|resetOtp/i);
    });

    it('works for administrators too', async () => {
      expect((await list('', admin)).status).toBe(200);
    });
  });

  describe('Req 7: search', () => {
    it.each([
      ['student ID', '58-2001', ['Rana Wael']],
      ['part of a name, any case', 'hass', ['Ahmed Hassan']],
      ['email', 'rana@student', ['Rana Wael']],
    ])('matches by %s', async (_name, search, expected) => {
      expect(names(await list(`?search=${encodeURIComponent(search)}`))).toEqual(expected);
    });

    it('treats regular-expression characters literally instead of failing with 500', async () => {
      for (const search of ['(', '.*', '[a-z']) {
        const res = await list(`?search=${encodeURIComponent(search)}`);
        expect(res.status).toBe(200);
        expect(names(res)).toEqual([]);
      }
    });
  });

  describe('Req 8: filters', () => {
    it.each([
      ['student type', `?role=${ROLES.NORMAL_STUDENT}`, ['Inactive Student', 'Rana Wael']],
      ['major', '?major=DMET', ['Rana Wael']],
      ['current semester', '?currentSemester=3', ['Ahmed Hassan', 'Inactive Student']],
      ['academic standing', '?academicStanding=Probation', ['Ahmed Hassan']],
      ['workflow status', '?scheduleStatus=Schedule%20Assigned', ['Rana Wael']],
      ['blocking step', '?blockingStep=Advisor%20review', ['Ahmed Hassan']],
      ['account status', '?isActive=false', ['Inactive Student']],
    ])('filters by %s', async (_name, query, expected) => {
      expect(names(await list(query))).toEqual(expected);
    });

    it('filters by advisor', async () => {
      expect(names(await list(`?advisor=${nadia.id}`))).toEqual(['Ahmed Hassan']);
    });

    it('combines filters and search, and ignores empty ones', async () => {
      expect(names(await list(`?role=${ROLES.NORMAL_STUDENT}&currentSemester=3&isActive=false&major=`))).toEqual(['Inactive Student']);
      expect(names(await list('?search=student&major=CS'))).toEqual(['Ahmed Hassan', 'Inactive Student']);
    });

    it.each([
      ['a non-student type', `?role=${ROLES.ADMINISTRATOR}`, 'Student type must be normal or advising.'],
      ['a malformed advisor id', '?advisor=123', 'Invalid advisor id.'],
      ['a semester out of range', '?currentSemester=11', 'Current semester must be a whole number from 1 to 10.'],
      ['an unknown account status', '?isActive=maybe', 'Account status must be active or inactive.'],
    ])('answers 400 for %s', async (_name, query, message) => {
      const res = await list(query);

      expect(res.status).toBe(400);
      expect(res.body).toEqual({ success: false, error: message });
    });

    it('offers the filter values: student types, advisors in the system and the values in use', async () => {
      const res = await as(coordinator).get('/api/users/students/filters');

      expect(res.status).toBe(200);
      expect(res.body.data.filters).toEqual({
        studentTypes: [ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT],
        advisors: [{ id: nadia.id, fullName: 'Dr. Nadia Farouk', email: 'nadia@guc.edu.eg' }],
        majors: ['CS', 'DMET'],
        academicStandings: ['Good Academic Standing', 'Probation'],
        scheduleStatuses: ['Draft', 'Schedule Assigned'],
        blockingSteps: ['Advisor review'],
      });
      expect(omar).toBeDefined(); // removed from the advising system, so not offered
    });
  });

  describe('Req 9: one student', () => {
    it('opens a student with every detail', async () => {
      const res = await as(coordinator).get(`/api/users/students/${ahmed.id}`);

      expect(res.status).toBe(200);
      expect(res.body.data.student).toMatchObject({
        id: ahmed.id,
        studentId: '58-1001',
        gpa: 3.8,
        faculty: 'MET',
        studyGroup: 'G2',
        enrollmentStatus: 'Enrolled',
        advisor: { fullName: 'Dr. Nadia Farouk' },
      });
      expect(JSON.stringify(res.body)).not.toMatch(/password|resetOtp/i);
    });

    it.each(['123', 'not-an-id', new mongoose.Types.ObjectId().toString()])(
      'answers 404 (not 500) for the id "%s"',
      async (id) => {
        const res = await as(coordinator).get(`/api/users/students/${id}`);

        expect(res.status).toBe(404);
        expect(res.body).toEqual({ success: false, error: 'Student not found.' });
      },
    );

    it('answers 404 for a user who is not a student', async () => {
      expect((await as(coordinator).get(`/api/users/students/${admin.id}`)).status).toBe(404);
    });
  });

  describe('who may use the directory', () => {
    it.each([
      ['an advisor', () => nadia],
      ['a student', () => rana],
    ])('returns 403 to %s', async (_name, who) => {
      expect((await list('', who())).status).toBe(403);
      expect((await as(who()).get('/api/users/students/filters')).status).toBe(403);
      expect((await as(who()).get(`/api/users/students/${ahmed.id}`)).status).toBe(403);
    });

    it('returns 401 without a token', async () => {
      expect((await as(null).get('/api/users/students')).status).toBe(401);
    });
  });
});
