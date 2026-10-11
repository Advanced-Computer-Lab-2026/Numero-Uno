const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv(); // must run before the app/services read process.env

const request = require('supertest');
const app = require('../app');
const User = require('../models/User');
const { ROLES } = require('../constants/roles');

const PASSWORD = 'Correct-Horse-1';
const EMAIL = 'advisor1@guc.edu.eg';

const login = async (email = EMAIL) => {
  const res = await request(app).post('/api/auth/login').send({ email, password: PASSWORD });
  return res.body.data.token;
};
const logout = (token) => request(app).post('/api/auth/logout').set('Authorization', `Bearer ${token}`);
// A real protected endpoint (Req 4), so the whole authenticate middleware is exercised.
const getMe = (token) => request(app).get('/api/users/me').set('Authorization', `Bearer ${token}`);

beforeAll(connect);
beforeEach(async () => {
  await clear();
  await User.create({ fullName: 'Test Advisor', email: EMAIL, password: PASSWORD, role: ROLES.ADVISOR });
});
afterAll(async () => {
  await clear();
  await disconnect();
});

describe('POST /api/auth/logout (Req 3)', () => {
  it('rejects a token that is used again after logout (401)', async () => {
    const token = await login();
    expect((await getMe(token)).status).toBe(200);

    const out = await logout(token);
    expect(out.status).toBe(200);
    expect(out.body).toEqual({ success: true, data: { message: 'You have been logged out.' } });

    const after = await getMe(token);
    expect(after.status).toBe(401);
    expect(after.body.success).toBe(false);
  });

  it('invalidates a token from a second simultaneous session as well', async () => {
    const laptop = await login();
    // JWTs carry a one-second `iat`; wait so the two sessions really hold two different tokens.
    await new Promise((resolve) => setTimeout(resolve, 1100));
    const phone = await login();
    expect(phone).not.toBe(laptop);
    expect((await getMe(laptop)).status).toBe(200);
    expect((await getMe(phone)).status).toBe(200);

    expect((await logout(laptop)).status).toBe(200);

    expect((await getMe(laptop)).status).toBe(401);
    expect((await getMe(phone)).status).toBe(401);
  });

  it('lets the user log in again afterwards and get a working token', async () => {
    const old = await login();
    await logout(old);

    const fresh = await login();

    expect((await getMe(fresh)).status).toBe(200);
    expect((await getMe(old)).status).toBe(401);
  });

  it('requires a valid token (401 without one, and the version is not bumped)', async () => {
    const res = await request(app).post('/api/auth/logout');

    expect(res.status).toBe(401);
    expect((await User.findOne({ email: EMAIL })).tokenVersion).toBe(0);
  });

  it('answers 401 when the same token logs out twice, without bumping the version again', async () => {
    const token = await login();
    expect((await logout(token)).status).toBe(200);

    expect((await logout(token)).status).toBe(401);
    expect((await User.findOne({ email: EMAIL })).tokenVersion).toBe(1);
  });

  it("only affects the caller: another user's token keeps working", async () => {
    await User.create({
      fullName: 'Other Advisor',
      email: 'advisor2@guc.edu.eg',
      password: PASSWORD,
      role: ROLES.ADVISOR,
    });
    const mine = await login();
    const theirs = await login('advisor2@guc.edu.eg');

    await logout(mine);

    expect((await getMe(theirs)).status).toBe(200);
  });

  it('rejects a token that carries no tokenVersion at all (issued before this check existed)', async () => {
    const jwt = require('jsonwebtoken');
    const user = await User.findOne({ email: EMAIL });
    const legacy = jwt.sign({ sub: user.id }, process.env.JWT_SECRET, { expiresIn: '1h' });

    expect((await getMe(legacy)).status).toBe(401);
  });
});
