const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv();

jest.mock('../services/mailService', () => ({ sendAdvisorMembershipEmail: jest.fn() }));

const mongoose = require('mongoose');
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
  delete: (path) => request(app).delete(path).set('Authorization', `Bearer ${signToken(user)}`),
});

let coordinator;

beforeAll(connect);
beforeEach(async () => {
  await clear();
  jest.clearAllMocks();
  coordinator = await createUser({ email: 'coordinator@guc.edu.eg', role: ROLES.COORDINATOR });
});
afterAll(async () => {
  await clear();
  await disconnect();
});

describe('Req 11 lookup and add validation', () => {
  it('rejects a missing or non-GUC email on lookup', async () => {
    expect((await asUser(coordinator).get('/api/advisors/lookup')).status).toBe(400);
    expect((await asUser(coordinator).get('/api/advisors/lookup?email=someone@gmail.com')).status).toBe(400);
  });

  it('returns 404 for an unknown email or an email that belongs to a non-advisor', async () => {
    expect((await asUser(coordinator).get('/api/advisors/lookup?email=ghost@guc.edu.eg')).status).toBe(404);
    expect((await asUser(coordinator).get('/api/advisors/lookup?email=coordinator@guc.edu.eg')).status).toBe(404);
  });

  it('rejects adding an unknown email, and sends no email', async () => {
    const res = await asUser(coordinator).post('/api/advisors').send({ email: 'ghost@guc.edu.eg' });
    expect(res.status).toBe(404);
    expect(mailService.sendAdvisorMembershipEmail).not.toHaveBeenCalled();
  });

  it('rejects adding an advisor who is already in the system, and sends no email', async () => {
    const advisor = await createUser({ email: 'in@guc.edu.eg', isAdvisorInSystem: true });
    const res = await asUser(coordinator).post('/api/advisors').send({ email: advisor.email });
    expect(res.status).toBe(409);
    expect(mailService.sendAdvisorMembershipEmail).not.toHaveBeenCalled();
  });

  it('rejects adding an inactive advisor, and sends no email', async () => {
    const advisor = await createUser({ email: 'inactive@guc.edu.eg', isActive: false });
    const res = await asUser(coordinator).post('/api/advisors').send({ email: advisor.email });
    expect(res.status).toBe(409);
    expect((await User.findById(advisor.id)).isAdvisorInSystem).toBe(false);
    expect(mailService.sendAdvisorMembershipEmail).not.toHaveBeenCalled();
  });

  it('lists only active advisors who are in the system', async () => {
    await createUser({ email: 'a@guc.edu.eg', isAdvisorInSystem: true });
    await createUser({ email: 'b@guc.edu.eg', isAdvisorInSystem: false });
    await createUser({ email: 'c@guc.edu.eg', isAdvisorInSystem: true, isActive: false });

    const res = await asUser(coordinator).get('/api/advisors');
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).toContain('a@guc.edu.eg');
    expect(JSON.stringify(res.body)).not.toContain('b@guc.edu.eg');
    expect(JSON.stringify(res.body)).not.toContain('c@guc.edu.eg');
  });
});

describe('Req 12 removal validation', () => {
  it('rejects an invalid id, an unknown advisor and a non-advisor account', async () => {
    const unknownId = new mongoose.Types.ObjectId().toString();
    expect((await asUser(coordinator).delete('/api/advisors/not-an-id')).status).toBe(400);
    expect((await asUser(coordinator).delete(`/api/advisors/${unknownId}`)).status).toBe(404);
    expect((await asUser(coordinator).delete(`/api/advisors/${coordinator.id}`)).status).toBe(404);
  });

  it('rejects removing an advisor who is not in the system, and sends no email', async () => {
    const advisor = await createUser({ email: 'out@guc.edu.eg', isAdvisorInSystem: false });
    const res = await asUser(coordinator).delete(`/api/advisors/${advisor.id}`);
    expect(res.status).toBe(409);
    expect(mailService.sendAdvisorMembershipEmail).not.toHaveBeenCalled();
  });

  it('keeps the account active and allows re-adding after removal', async () => {
    const advisor = await createUser({ fullName: 'Dr. Back', email: 'back@guc.edu.eg', isAdvisorInSystem: true });

    const removed = await asUser(coordinator).delete(`/api/advisors/${advisor.id}`);
    expect(removed.status).toBe(200);
    expect(await User.findById(advisor.id)).toMatchObject({ isActive: true, isAdvisorInSystem: false });

    const readded = await asUser(coordinator).post('/api/advisors').send({ email: advisor.email });
    expect(readded.status).toBe(200);
    expect((await User.findById(advisor.id)).isAdvisorInSystem).toBe(true);
  });
});

describe('Req 13 notification emails', () => {
  it.each([true, false])('restores membership if sending the email fails (adding=%s)', async (added) => {
    const advisor = await createUser({ email: 'failure@guc.edu.eg', isAdvisorInSystem: !added });
    mailService.sendAdvisorMembershipEmail.mockRejectedValueOnce(new Error('SMTP offline'));
    const result = added
      ? await asUser(coordinator).post('/api/advisors').send({ email: advisor.email })
      : await asUser(coordinator).delete(`/api/advisors/${advisor.id}`);
    expect(result.status).toBe(503);
    expect(result.body.error).toMatch(/membership was restored/);
    expect((await User.findById(advisor.id)).isAdvisorInSystem).toBe(!added);
    const retried = added
      ? await asUser(coordinator).post('/api/advisors').send({ email: advisor.email })
      : await asUser(coordinator).delete(`/api/advisors/${advisor.id}`);
    expect(retried.status).toBe(200);
    expect((await User.findById(advisor.id)).isAdvisorInSystem).toBe(added);
  });

  it('sends only one email for concurrent duplicate additions', async () => {
    const advisor = await createUser({ email: 'duplicate@guc.edu.eg' });
    const responses = await Promise.all([1, 2].map(() => asUser(coordinator).post('/api/advisors').send({ email: advisor.email })));
    expect(responses.map((res) => res.status).sort()).toEqual([200, 409]);
    expect(mailService.sendAdvisorMembershipEmail).toHaveBeenCalledTimes(1);
  });

  it('returns development preview status without claiming inbox delivery', async () => {
    const advisor = await createUser({ email: 'preview@guc.edu.eg' });
    mailService.sendAdvisorMembershipEmail.mockResolvedValueOnce({ delivery: { mode: 'preview', previewUrl: 'https://ethereal.email/message/test' } });
    const result = await asUser(coordinator).post('/api/advisors').send({ email: advisor.email });
    expect(result.body.data.advisor.emailNotification.mode).toBe('preview');
  });

  it('sends one email on add and one on removal with the right flag', async () => {
    const advisor = await createUser({ fullName: 'Dr. Mail', email: 'mail@guc.edu.eg' });

    await asUser(coordinator).post('/api/advisors').send({ email: advisor.email });
    await asUser(coordinator).delete(`/api/advisors/${advisor.id}`);

    expect(mailService.sendAdvisorMembershipEmail).toHaveBeenCalledTimes(2);
    expect(mailService.sendAdvisorMembershipEmail).toHaveBeenNthCalledWith(1, { to: advisor.email, fullName: 'Dr. Mail', added: true });
    expect(mailService.sendAdvisorMembershipEmail).toHaveBeenNthCalledWith(2, { to: advisor.email, fullName: 'Dr. Mail', added: false });
  });
});

describe('access control', () => {
  it('only coordinators may use advisor endpoints', async () => {
    const advisor = await createUser({ email: 'adv@guc.edu.eg' });
    const admin = await createUser({ email: 'admin@guc.edu.eg', role: ROLES.ADMINISTRATOR });

    expect((await asUser(advisor).post('/api/advisors').send({ email: advisor.email })).status).toBe(403);
    expect((await asUser(admin).get('/api/advisors')).status).toBe(403);
  });
});
