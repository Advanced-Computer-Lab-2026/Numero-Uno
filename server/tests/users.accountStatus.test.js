const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv();

const request = require('supertest');
const app = require('../app');
const User = require('../models/User');
const { ROLES } = require('../constants/roles');
const { signToken } = require('../services/tokenService');

const PASSWORD = 'Correct-Horse-1';

const createUser = (overrides = {}) =>
  User.create({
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

beforeAll(connect);
beforeEach(clear);
afterAll(async () => {
  await clear();
  await disconnect();
});

describe('Req 10 account-status management', () => {
  it('lets an administrator list public-safe account summaries', async () => {
    const admin = await createUser({ fullName: 'Admin User', email: 'admin@guc.edu.eg', role: ROLES.ADMINISTRATOR });
    await createUser({ fullName: 'Inactive Student', email: 'inactive@student.guc.edu.eg', role: ROLES.NORMAL_STUDENT, isActive: false });

    const res = await asUser(admin).get('/api/users/account-management');

    expect(res.status).toBe(200);
    expect(res.body.data.users).toEqual(expect.arrayContaining([
      expect.objectContaining({ email: 'admin@guc.edu.eg', role: ROLES.ADMINISTRATOR, isActive: true }),
      expect.objectContaining({ email: 'inactive@student.guc.edu.eg', role: ROLES.NORMAL_STUDENT, isActive: false }),
    ]));
    expect(JSON.stringify(res.body)).not.toMatch(/password|resetOtp|gpa/i);
  });

  it('lets an administrator deactivate then reactivate an account without deleting it', async () => {
    const admin = await createUser({ email: 'admin@guc.edu.eg', role: ROLES.ADMINISTRATOR });
    const target = await createUser({ fullName: 'Student Kept Intact', email: 'student@student.guc.edu.eg', role: ROLES.ADVISING_STUDENT, studentId: '58-9911' });

    const deactivate = await asUser(admin)
      .patch(`/api/users/${target.id}/active`)
      .send({ isActive: false });
    expect(deactivate.status).toBe(200);
    expect(deactivate.body.data.user).toMatchObject({ id: target.id, isActive: false });

    let persisted = await User.findById(target.id);
    expect(persisted).toMatchObject({ fullName: 'Student Kept Intact', studentId: '58-9911', isActive: false });

    const reactivate = await asUser(admin)
      .patch(`/api/users/${target.id}/active`)
      .send({ isActive: true });
    expect(reactivate.status).toBe(200);
    expect(reactivate.body.data.user.isActive).toBe(true);
    persisted = await User.findById(target.id);
    expect(persisted.isActive).toBe(true);
  });

  it("refuses to let an administrator deactivate their own account, and keeps it active", async () => {
    const admin = await createUser({ email: 'admin@guc.edu.eg', role: ROLES.ADMINISTRATOR });

    const res = await asUser(admin).patch(`/api/users/${admin.id}/active`).send({ isActive: false });

    expect(res.status).toBe(409);
    expect(res.body).toEqual({ success: false, error: "You can't deactivate your own account." });
    expect((await User.findById(admin.id)).isActive).toBe(true);
  });

  it('rejects non-administrators and malformed status values', async () => {
    const advisor = await createUser();
    const target = await createUser({ email: 'target@guc.edu.eg' });

    expect((await asUser(advisor).get('/api/users/account-management')).status).toBe(403);
    expect((await asUser(advisor).patch(`/api/users/${target.id}/active`).send({ isActive: false })).status).toBe(403);

    const admin = await createUser({ email: 'admin@guc.edu.eg', role: ROLES.ADMINISTRATOR });
    const invalid = await asUser(admin).patch(`/api/users/${target.id}/active`).send({ isActive: 'false' });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error).toBe('isActive must be true or false.');
  });
});
