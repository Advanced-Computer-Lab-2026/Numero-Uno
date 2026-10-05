const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv();

jest.mock('../services/mailService', () => ({ sendAdvisorMembershipEmail: jest.fn() }));

const request = require('supertest');
const app = require('../app');
const User = require('../models/User');
const mailService = require('../services/mailService');
const { ROLES } = require('../constants/roles');
const { signToken } = require('../services/tokenService');

const PASSWORD = 'Correct-Horse-1';

const createUser = (overrides = {}) => User.create({
  fullName: 'Test User',
  email: 'user@guc.edu.eg',
  password: PASSWORD,
  role: ROLES.ADVISOR,
  ...overrides,
});

const asUser = (user) => ({
  get: (path) => request(app).get(path).set('Authorization', `Bearer ${signToken(user)}`),
  post: (path) => request(app).post(path).set('Authorization', `Bearer ${signToken(user)}`),
  patch: (path) => request(app).patch(path).set('Authorization', `Bearer ${signToken(user)}`),
  delete: (path) => request(app).delete(path).set('Authorization', `Bearer ${signToken(user)}`),
});

beforeAll(connect);
beforeEach(async () => {
  await clear();
  jest.clearAllMocks();
});
afterAll(async () => {
  await clear();
  await disconnect();
});

describe('Req 11–15 advisor management', () => {
  it('looks up an advisor by GUC email, adds them and emails them', async () => {
    const coordinator = await createUser({ email: 'coordinator@guc.edu.eg', role: ROLES.COORDINATOR });
    const advisor = await createUser({ fullName: 'Dr. Aya Advisor', email: 'aya@guc.edu.eg' });

    const lookup = await asUser(coordinator).get(`/api/advisors/lookup?email=${encodeURIComponent('  AYA@GUC.edu.eg ')}`);
    expect(lookup.status).toBe(200);
    expect(lookup.body.data.advisor).toMatchObject({ id: advisor.id, fullName: 'Dr. Aya Advisor', isAdvisorInSystem: false });

    const added = await asUser(coordinator).post('/api/advisors').send({ email: advisor.email });
    expect(added.status).toBe(200);
    expect(added.body.data.advisor.isAdvisorInSystem).toBe(true);
    expect((await User.findById(advisor.id)).isAdvisorInSystem).toBe(true);
    expect(mailService.sendAdvisorMembershipEmail).toHaveBeenCalledWith({ to: advisor.email, fullName: 'Dr. Aya Advisor', added: true });
  });

  it('does not remove an advisor with advisees, but otherwise preserves their account and sends removal email', async () => {
    const coordinator = await createUser({ email: 'coordinator@guc.edu.eg', role: ROLES.COORDINATOR });
    const advisor = await createUser({ email: 'advisor@guc.edu.eg', isAdvisorInSystem: true });
    await createUser({ email: 'student@student.guc.edu.eg', role: ROLES.ADVISING_STUDENT, studentId: '58-1001', advisor: advisor._id });

    const blocked = await asUser(coordinator).delete(`/api/advisors/${advisor.id}`);
    expect(blocked.status).toBe(409);
    expect(blocked.body.error).toMatch(/Reassign/);
    expect((await User.findById(advisor.id)).isAdvisorInSystem).toBe(true);

    await User.updateMany({ advisor: advisor._id }, { $unset: { advisor: 1 } });
    const removed = await asUser(coordinator).delete(`/api/advisors/${advisor.id}`);
    expect(removed.status).toBe(200);
    const preserved = await User.findById(advisor.id);
    expect(preserved).toMatchObject({ email: 'advisor@guc.edu.eg', isAdvisorInSystem: false });
    expect(mailService.sendAdvisorMembershipEmail).toHaveBeenCalledWith({ to: advisor.email, fullName: 'Test User', added: false });
  });

  it('assigns and reassigns only the advisor field, then exposes the new advisor to the student', async () => {
    const coordinator = await createUser({ email: 'coordinator@guc.edu.eg', role: ROLES.COORDINATOR });
    const firstAdvisor = await createUser({ fullName: 'Dr. First', email: 'first@guc.edu.eg', isAdvisorInSystem: true });
    const secondAdvisor = await createUser({ fullName: 'Dr. Second', email: 'second@guc.edu.eg', isAdvisorInSystem: true });
    const student = await createUser({
      fullName: 'Mariam Student', email: 'mariam@student.guc.edu.eg', role: ROLES.ADVISING_STUDENT,
      studentId: '58-1002', advisor: firstAdvisor._id, scheduleStatus: 'Draft kept intact',
    });

    const reassigned = await asUser(coordinator)
      .patch(`/api/users/students/${student.id}/advisor`)
      .send({ advisorId: secondAdvisor.id });
    expect(reassigned.status).toBe(200);
    expect(reassigned.body.data.student.advisor).toMatchObject({ id: secondAdvisor.id, fullName: 'Dr. Second' });
    expect((await User.findById(student.id)).scheduleStatus).toBe('Draft kept intact');

    const profile = await asUser(student).get('/api/users/me');
    expect(profile.status).toBe(200);
    expect(profile.body.data.profile.student.advisor).toEqual({ fullName: 'Dr. Second', email: 'second@guc.edu.eg' });
  });

  it('rejects non-coordinators and inactive/non-member advisors for assignment', async () => {
    const advisor = await createUser({ email: 'advisor@guc.edu.eg' });
    const student = await createUser({ email: 'student@student.guc.edu.eg', role: ROLES.ADVISING_STUDENT, studentId: '58-1003' });
    const coordinator = await createUser({ email: 'coordinator@guc.edu.eg', role: ROLES.COORDINATOR });

    expect((await asUser(advisor).get('/api/advisors')).status).toBe(403);
    const invalid = await asUser(coordinator).patch(`/api/users/students/${student.id}/advisor`).send({ advisorId: advisor.id });
    expect(invalid.status).toBe(404);
  });
});
