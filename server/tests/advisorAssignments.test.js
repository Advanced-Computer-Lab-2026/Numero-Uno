const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv();

jest.mock('../services/mailService', () => ({ sendAdvisorMembershipEmail: jest.fn() }));

const mongoose = require('mongoose');
const request = require('supertest');
const app = require('../app');
const User = require('../models/User');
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
  patch: (path) => request(app).patch(path).set('Authorization', `Bearer ${signToken(user)}`),
});

const makeScene = async () => {
  const coordinator = await createUser({ email: 'coordinator@guc.edu.eg', role: ROLES.COORDINATOR });
  const first = await createUser({ fullName: 'Dr. First', email: 'first@guc.edu.eg', isAdvisorInSystem: true });
  const second = await createUser({ fullName: 'Dr. Second', email: 'second@guc.edu.eg', isAdvisorInSystem: true });
  const student = await createUser({
    fullName: 'Mariam Student',
    email: 'mariam@student.guc.edu.eg',
    role: ROLES.ADVISING_STUDENT,
    studentId: '58-2001',
    advisor: first._id,
    scheduleStatus: 'Draft kept intact',
  });
  return { coordinator, first, second, student };
};

const assignUrl = (studentId) => `/api/users/students/${studentId}/advisor`;

beforeAll(connect);
beforeEach(clear);
afterAll(async () => {
  await clear();
  await disconnect();
});

describe('Req 14 assign / reassign advisor', () => {
  it('assigns an advisor to an advising student who has none', async () => {
    const { coordinator, first, student } = await makeScene();
    await User.updateOne({ _id: student._id }, { $unset: { advisor: 1 } });

    const res = await asUser(coordinator).patch(assignUrl(student.id)).send({ advisorId: first.id });

    expect(res.status).toBe(200);
    expect(res.body.data.student.advisor).toMatchObject({ id: first.id, fullName: 'Dr. First' });
    expect(String((await User.findById(student.id)).advisor)).toBe(first.id);
  });

  it('reassigns without changing any other student data', async () => {
    const { coordinator, second, student } = await makeScene();
    const before = (await User.findById(student.id)).toObject();

    const res = await asUser(coordinator).patch(assignUrl(student.id)).send({ advisorId: second.id });
    expect(res.status).toBe(200);

    const after = (await User.findById(student.id)).toObject();
    expect(String(after.advisor)).toBe(second.id);
    ['fullName', 'email', 'studentId', 'role', 'isActive', 'scheduleStatus'].forEach((field) => {
      expect(after[field]).toEqual(before[field]);
    });
  });

  it('leaves the previous advisor account intact after reassignment', async () => {
    const { coordinator, first, second, student } = await makeScene();
    await asUser(coordinator).patch(assignUrl(student.id)).send({ advisorId: second.id });

    const oldAdvisor = await User.findById(first.id);
    expect(oldAdvisor).toMatchObject({ email: 'first@guc.edu.eg', isAdvisorInSystem: true, isActive: true });
  });

  it('appends assignment history with actor and time, preserves earlier entries, and ignores unchanged assignments', async () => {
    const { coordinator, first, second, student } = await makeScene();
    await asUser(coordinator).patch(assignUrl(student.id)).send({ advisorId: second.id });
    let stored = await User.findById(student.id);
    expect(stored.advisorHistory).toHaveLength(1);
    expect(String(stored.advisorHistory[0].previousAdvisor)).toBe(first.id);
    expect(String(stored.advisorHistory[0].advisor)).toBe(second.id);
    expect(String(stored.advisorHistory[0].changedBy)).toBe(coordinator.id);
    expect(stored.advisorHistory[0].changedAt).toBeInstanceOf(Date);
    await asUser(coordinator).patch(assignUrl(student.id)).send({ advisorId: first.id });
    await asUser(coordinator).patch(assignUrl(student.id)).send({ advisorId: first.id });
    stored = await User.findById(student.id);
    expect(stored.advisorHistory).toHaveLength(2);
    expect(String(stored.advisorHistory[0].advisor)).toBe(second.id);
    expect(String(stored.advisorHistory[1].advisor)).toBe(first.id);
  });

  it('rejects an inactive advisor', async () => {
    const { coordinator, second, student } = await makeScene();
    await User.updateOne({ _id: second._id }, { isActive: false });

    const res = await asUser(coordinator).patch(assignUrl(student.id)).send({ advisorId: second.id });
    expect(res.status).toBe(404);
    expect(String((await User.findById(student.id)).advisor)).not.toBe(second.id);
  });

  it('rejects an advisor who is not in the advising system', async () => {
    const { coordinator, second, student } = await makeScene();
    await User.updateOne({ _id: second._id }, { isAdvisorInSystem: false });

    const res = await asUser(coordinator).patch(assignUrl(student.id)).send({ advisorId: second.id });
    expect(res.status).toBe(404);
  });

  it('rejects invalid or missing ids', async () => {
    const { coordinator, second, student } = await makeScene();

    expect((await asUser(coordinator).patch(assignUrl('not-an-id')).send({ advisorId: second.id })).status).toBe(400);
    expect((await asUser(coordinator).patch(assignUrl(student.id)).send({ advisorId: 'nope' })).status).toBe(400);
    expect((await asUser(coordinator).patch(assignUrl(student.id)).send({})).status).toBe(400);
  });

  it('returns 404 for an unknown student or a target who is not an advising student', async () => {
    const { coordinator, second } = await makeScene();
    const unknownId = new mongoose.Types.ObjectId().toString();
    const admin = await createUser({ email: 'admin@guc.edu.eg', role: ROLES.ADMINISTRATOR });

    expect((await asUser(coordinator).patch(assignUrl(unknownId)).send({ advisorId: second.id })).status).toBe(404);
    expect((await asUser(coordinator).patch(assignUrl(admin.id)).send({ advisorId: second.id })).status).toBe(404);
  });

  it('only allows coordinators', async () => {
    const { first, second, student } = await makeScene();
    const admin = await createUser({ email: 'admin@guc.edu.eg', role: ROLES.ADMINISTRATOR });

    expect((await asUser(first).patch(assignUrl(student.id)).send({ advisorId: second.id })).status).toBe(403);
    expect((await asUser(student).patch(assignUrl(student.id)).send({ advisorId: second.id })).status).toBe(403);
    expect((await asUser(admin).patch(assignUrl(student.id)).send({ advisorId: second.id })).status).toBe(403);

    const anon = await request(app).patch(assignUrl(student.id)).send({ advisorId: second.id });
    expect([401, 403]).toContain(anon.status);
  });
});

describe('Req 15 student views assigned advisor', () => {
  it('shows only the current advisor name and GUC email, and updates after reassignment', async () => {
    const { coordinator, second, student } = await makeScene();

    const before = await asUser(student).get('/api/users/me');
    expect(before.status).toBe(200);
    expect(before.body.data.profile.student.advisor).toEqual({ fullName: 'Dr. First', email: 'first@guc.edu.eg' });

    await asUser(coordinator).patch(assignUrl(student.id)).send({ advisorId: second.id });

    const after = await asUser(student).get('/api/users/me');
    expect(after.body.data.profile.student.advisor).toEqual({ fullName: 'Dr. Second', email: 'second@guc.edu.eg' });
  });
});
