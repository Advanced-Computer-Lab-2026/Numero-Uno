const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv(); // must run before the app/services read process.env

const request = require('supertest');
const express = require('express');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const app = require('../app');
const User = require('../models/User');
const { ROLES } = require('../constants/roles');
const { signToken } = require('../services/tokenService');
const { authenticate, authorize } = require('../middleware/auth');
const { errorHandler } = require('../middleware/errorHandler');

const PASSWORD = 'Correct-Horse-1';
const GENERIC_FAILURE = 'Incorrect email or password.';

const login = (body) => request(app).post('/api/auth/login').send(body);

// Goes through the model, so the password is hashed and the email/role rule is enforced.
const createUser = (overrides = {}) =>
  User.create({
    fullName: 'Test Advisor',
    email: 'advisor1@guc.edu.eg',
    password: PASSWORD,
    role: ROLES.ADVISOR,
    ...overrides,
  });

// Bypasses the model's validation to store deliberately bad data (wrong email domain for the role).
const insertRaw = async (doc) =>
  User.collection.insertOne({
    fullName: 'Bad Data',
    password: await bcrypt.hash(PASSWORD, 4),
    isActive: true,
    ...doc,
  });

beforeAll(connect);
beforeEach(clear);
afterAll(async () => {
  await clear();
  await disconnect();
});

describe('POST /api/auth/login', () => {
  describe('successful login', () => {
    it('returns 200 with a JWT and the public user, and never leaks the password', async () => {
      const user = await createUser();

      const res = await login({ email: 'advisor1@guc.edu.eg', password: PASSWORD });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user).toEqual({
        id: user.id,
        fullName: 'Test Advisor',
        email: 'advisor1@guc.edu.eg',
        role: ROLES.ADVISOR,
      });

      const payload = jwt.verify(res.body.data.token, process.env.JWT_SECRET);
      expect(payload.sub).toBe(user.id);

      const raw = JSON.stringify(res.body).toLowerCase();
      expect(raw).not.toContain('password');
      expect(raw).not.toContain('$2'); // no bcrypt hash anywhere
    });

    it('logs a student in with a @student.guc.edu.eg email', async () => {
      await createUser({
        fullName: 'Test Student',
        email: 'stu1@student.guc.edu.eg',
        role: ROLES.ADVISING_STUDENT,
      });

      const res = await login({ email: 'stu1@student.guc.edu.eg', password: PASSWORD });

      expect(res.status).toBe(200);
      expect(res.body.data.user.role).toBe(ROLES.ADVISING_STUDENT);
    });

    it('treats the email as case- and whitespace-insensitive', async () => {
      await createUser();

      const res = await login({ email: '  Advisor1@GUC.edu.eg  ', password: PASSWORD });

      expect(res.status).toBe(200);
      expect(res.body.data.user.email).toBe('advisor1@guc.edu.eg');
    });
  });

  describe('wrong credentials', () => {
    it('rejects a wrong password with 401 and the generic message', async () => {
      await createUser();

      const res = await login({ email: 'advisor1@guc.edu.eg', password: 'wrong-password' });

      expect(res.status).toBe(401);
      expect(res.body).toEqual({ success: false, error: GENERIC_FAILURE });
    });

    it('answers an unknown email exactly like a wrong password (no account enumeration)', async () => {
      const res = await login({ email: 'nobody@guc.edu.eg', password: PASSWORD });

      expect(res.status).toBe(401);
      expect(res.body).toEqual({ success: false, error: GENERIC_FAILURE });
    });
  });

  describe('inactive account', () => {
    it('returns 403 mentioning "inactive" even when the password is correct', async () => {
      await createUser({ isActive: false });

      const res = await login({ email: 'advisor1@guc.edu.eg', password: PASSWORD });

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toMatch(/inactive/i);
      expect(res.body.data).toBeUndefined();
    });

    it('does not reveal the inactive status when the password is wrong', async () => {
      await createUser({ isActive: false });

      const res = await login({ email: 'advisor1@guc.edu.eg', password: 'wrong-password' });

      expect(res.status).toBe(401);
      expect(res.body.error).toBe(GENERIC_FAILURE);
    });
  });

  describe('email domain vs role', () => {
    it('the model refuses to create an advisor with a student email (sanity check)', async () => {
      await expect(createUser({ email: 'adv@student.guc.edu.eg' })).rejects.toThrow(
        /does not match/i,
      );
    });

    it('returns 403 for an advisor stored with a @student.guc.edu.eg email', async () => {
      await insertRaw({ email: 'adv@student.guc.edu.eg', role: ROLES.ADVISOR });

      const res = await login({ email: 'adv@student.guc.edu.eg', password: PASSWORD });

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toMatch(/email domain/i);
      expect(res.body.data).toBeUndefined();
    });

    it('returns 403 for an advising student stored with a @guc.edu.eg email', async () => {
      await insertRaw({ email: 'stu@guc.edu.eg', role: ROLES.ADVISING_STUDENT });

      const res = await login({ email: 'stu@guc.edu.eg', password: PASSWORD });

      expect(res.status).toBe(403);
      expect(res.body.error).toMatch(/email domain/i);
    });

    it.each([
      ['someone@gmail.com'],
      ['x@evilguc.edu.eg'],
      ['x@guc.edu.eg.evil.com'],
      ['not-an-email'],
    ])('rejects the non-GUC email %s with 400 before any DB lookup', async (email) => {
      const findOne = jest.spyOn(User, 'findOne');
      try {
        const res = await login({ email, password: PASSWORD });

        expect(res.status).toBe(400);
        expect(res.body.success).toBe(false);
        expect(res.body.error).toMatch(/GUC email/i);
        expect(findOne).not.toHaveBeenCalled();
      } finally {
        findOne.mockRestore();
      }
    });
  });

  describe('input validation', () => {
    it.each([
      ['missing body', undefined],
      ['empty object', {}],
      ['missing password', { email: 'advisor1@guc.edu.eg' }],
      ['missing email', { password: PASSWORD }],
      ['empty email', { email: '', password: PASSWORD }],
      ['whitespace-only email', { email: '   ', password: PASSWORD }],
      ['empty password', { email: 'advisor1@guc.edu.eg', password: '' }],
      ['numeric password', { email: 'advisor1@guc.edu.eg', password: 12345 }],
      ['object email (NoSQL injection attempt)', { email: { $ne: null }, password: PASSWORD }],
      ['array email', { email: ['advisor1@guc.edu.eg'], password: PASSWORD }],
    ])('returns 400 for %s', async (_label, body) => {
      await createUser();

      const res = await login(body);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(typeof res.body.error).toBe('string');
    });

    it('returns 400 (not 500) for malformed JSON', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .set('Content-Type', 'application/json')
        .send('{"email": "a@guc.edu.eg", ');

      expect(res.status).toBe(400);
      expect(res.body).toEqual({ success: false, error: 'Request body is not valid JSON.' });
    });
  });
});

describe('auth middleware (authenticate + authorize)', () => {
  // Throwaway app: no real protected route exists yet.
  const guarded = express();
  guarded.get('/me', authenticate, (req, res) =>
    res.json({ success: true, data: { id: req.auth.id, role: req.auth.role } }),
  );
  guarded.get('/advisor-only', authenticate, authorize(ROLES.ADVISOR), (_req, res) =>
    res.json({ success: true, data: 'ok' }),
  );
  guarded.use(errorHandler);

  const get = (path, token) => {
    const req = request(guarded).get(path);
    return token ? req.set('Authorization', `Bearer ${token}`) : req;
  };

  it('accepts a token obtained from the real login endpoint', async () => {
    const user = await createUser();
    const { body } = await login({ email: 'advisor1@guc.edu.eg', password: PASSWORD });

    const res = await get('/me', body.data.token);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ id: user.id, role: ROLES.ADVISOR });
  });

  it('rejects a request with no token (401)', async () => {
    const res = await get('/me');

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });

  it('rejects a non-Bearer Authorization header (401)', async () => {
    const res = await request(guarded).get('/me').set('Authorization', 'Basic abc123');

    expect(res.status).toBe(401);
  });

  it('rejects a garbage token (401)', async () => {
    const res = await get('/me', 'this.is.not-a-jwt');

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });

  it('rejects a token signed with a different secret (401)', async () => {
    const user = await createUser();
    const forged = jwt.sign({ sub: user.id, tokenVersion: user.tokenVersion }, 'some-other-secret', {
      expiresIn: '1h',
    });

    const res = await get('/me', forged);

    expect(res.status).toBe(401);
  });

  it('rejects an expired token (401)', async () => {
    const user = await createUser();
    const expired = jwt.sign({ sub: user.id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET, {
      expiresIn: -10,
    });

    const res = await get('/me', expired);

    expect(res.status).toBe(401);
  });

  it('rejects a valid token for a user who has since been deactivated (401)', async () => {
    const user = await createUser();
    const token = signToken(user);
    expect((await get('/me', token)).status).toBe(200);

    await User.updateOne({ _id: user._id }, { isActive: false });

    const res = await get('/me', token);
    expect(res.status).toBe(401);
  });

  it('rejects a valid token for a user who no longer exists (401)', async () => {
    const user = await createUser();
    const token = signToken(user);
    await User.deleteOne({ _id: user._id });

    const res = await get('/me', token);

    expect(res.status).toBe(401);
  });

  it('authorize() lets the right role through', async () => {
    const user = await createUser({ role: ROLES.ADVISOR });

    const res = await get('/advisor-only', signToken(user));

    expect(res.status).toBe(200);
  });

  it('authorize() rejects the wrong role with 403', async () => {
    const student = await createUser({
      fullName: 'Test Student',
      email: 'stu1@student.guc.edu.eg',
      role: ROLES.NORMAL_STUDENT,
    });

    const res = await get('/advisor-only', signToken(student));

    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
  });

  it('authorize() uses the role in the DB, not anything in the token', async () => {
    const student = await createUser({
      fullName: 'Test Student',
      email: 'stu1@student.guc.edu.eg',
      role: ROLES.NORMAL_STUDENT,
    });
    const tampered = jwt.sign(
      { sub: student.id, tokenVersion: student.tokenVersion, role: ROLES.ADVISOR },
      process.env.JWT_SECRET,
    );

    const res = await get('/advisor-only', tampered);

    expect(res.status).toBe(403);
  });
});
