const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv(); // must run before the app/services read process.env

// Never hit the network (Ethereal/SMTP): the mock records the plaintext OTP, like a real inbox would.
jest.mock('../services/mailService', () => ({ sendPasswordResetOtp: jest.fn() }));

const request = require('supertest');
const bcrypt = require('bcryptjs');
const app = require('../app');
const User = require('../models/User');
const { ROLES } = require('../constants/roles');
const mailService = require('../services/mailService');
const { OTP_MAX_ATTEMPTS, OTP_LENGTH } = require('../services/otpService');
const { INVALID_OTP_MESSAGE, REQUEST_ACCEPTED_MESSAGE } = require('../services/passwordResetService');

jest.setTimeout(20000); // bcrypt is deliberately slow and several tests hash/compare many times

const OLD_PASSWORD = 'Correct-Horse-1';
const NEW_PASSWORD = 'Brand-New-Pass-2';
const EMAIL = 'advisor1@guc.edu.eg';

const forgot = (body) => request(app).post('/api/auth/forgot-password').send(body);
const reset = (body) => request(app).post('/api/auth/reset-password').send(body);
const login = (body) => request(app).post('/api/auth/login').send(body);

// Goes through the model, so the password is hashed and the email/role rule is enforced.
const createUser = (overrides = {}) =>
  User.create({
    fullName: 'Test Advisor',
    email: EMAIL,
    password: OLD_PASSWORD,
    role: ROLES.ADVISOR,
    ...overrides,
  });

// The OTP the user would read from the most recent email (captured from the mocked mail service).
const lastEmailedOtp = () => {
  const { calls } = mailService.sendPasswordResetOtp.mock;
  return calls[calls.length - 1][0].otp;
};

// Asks for a code and returns it, asserting the request itself succeeded.
const requestOtp = async (email = EMAIL) => {
  const res = await forgot({ email });
  expect(res.status).toBe(200);
  return lastEmailedOtp();
};

// A well-formed 6-digit code that is guaranteed to differ from `otp`.
const wrongOtpFor = (otp) => (otp === '000000' ? '000001' : '000000');

// The OTP fields are select:false, so they must be asked for explicitly.
const storedOtpState = (email = EMAIL) =>
  User.findOne({ email }).select('+resetOtpHash +resetOtpExpires +resetOtpAttempts').lean();

const expectOtpCleared = async (email = EMAIL) => {
  const stored = await storedOtpState(email);
  expect(stored.resetOtpHash).toBeUndefined();
  expect(stored.resetOtpExpires).toBeUndefined();
  expect(stored.resetOtpAttempts).toBeUndefined();
};

const expectInvalidOtp = (res) => {
  expect(res.status).toBe(400);
  expect(res.body).toEqual({ success: false, error: INVALID_OTP_MESSAGE });
};

const expectPassword = async (password, shouldWork) => {
  const res = await login({ email: EMAIL, password });
  expect(res.status).toBe(shouldWork ? 200 : 401);
};

beforeAll(connect);
beforeEach(async () => {
  await clear();
  mailService.sendPasswordResetOtp.mockReset();
  mailService.sendPasswordResetOtp.mockResolvedValue({});
});
afterAll(async () => {
  await clear();
  await disconnect();
});

describe('POST /api/auth/forgot-password', () => {
  describe('known active account', () => {
    it('returns 200 with the generic message and emails a 6-digit code to the account', async () => {
      await createUser();

      const res = await forgot({ email: EMAIL });

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ success: true, data: { message: REQUEST_ACCEPTED_MESSAGE } });
      expect(mailService.sendPasswordResetOtp).toHaveBeenCalledTimes(1);
      expect(mailService.sendPasswordResetOtp).toHaveBeenCalledWith({
        to: EMAIL,
        fullName: 'Test Advisor',
        otp: expect.stringMatching(new RegExp(`^\\d{${OTP_LENGTH}}$`)),
        expiresInMinutes: 10,
      });
    });

    it('treats the email as case- and whitespace-insensitive', async () => {
      await createUser();

      const res = await forgot({ email: '  Advisor1@GUC.edu.eg ' });

      expect(res.status).toBe(200);
      expect(mailService.sendPasswordResetOtp).toHaveBeenCalledTimes(1);
      expect(mailService.sendPasswordResetOtp.mock.calls[0][0].to).toBe(EMAIL);
    });

    it('works for a student account (@student.guc.edu.eg)', async () => {
      await createUser({
        fullName: 'Test Student',
        email: 'stu1@student.guc.edu.eg',
        role: ROLES.ADVISING_STUDENT,
      });

      const res = await forgot({ email: 'stu1@student.guc.edu.eg' });

      expect(res.status).toBe(200);
      expect(mailService.sendPasswordResetOtp.mock.calls[0][0].to).toBe('stu1@student.guc.edu.eg');
    });

    it('stores only a bcrypt hash of the OTP, with a ~10 minute expiry and 0 attempts', async () => {
      await createUser();
      const before = Date.now();

      const otp = await requestOtp();

      const stored = await storedOtpState();
      expect(stored.resetOtpHash).toMatch(/^\$2[aby]\$/);
      expect(stored.resetOtpHash).not.toBe(otp);
      expect(await bcrypt.compare(otp, stored.resetOtpHash)).toBe(true);
      expect(stored.resetOtpAttempts).toBe(0);
      const ttlMs = stored.resetOtpExpires.getTime() - before;
      expect(ttlMs).toBeGreaterThan(9 * 60 * 1000);
      expect(ttlMs).toBeLessThanOrEqual(10 * 60 * 1000 + 5000);
    });

    it('never leaks the plaintext OTP in the API response or in the stored user document', async () => {
      await createUser();

      const res = await forgot({ email: EMAIL });
      const otp = lastEmailedOtp();

      expect(JSON.stringify(res.body)).not.toContain(otp);
      expect(JSON.stringify(res.headers)).not.toContain(otp);

      // Everything on the raw document except the (random) id and the two bcrypt hashes.
      const { _id, password, resetOtpHash, ...rest } = await User.collection.findOne({ email: EMAIL });
      expect(JSON.stringify(rest)).not.toContain(otp);
      expect(resetOtpHash).not.toContain(otp);
    });

    it('never exposes the OTP fields or hashes through the login response either', async () => {
      await createUser();
      await requestOtp();

      const res = await login({ email: EMAIL, password: OLD_PASSWORD });

      const raw = JSON.stringify(res.body).toLowerCase();
      expect(res.status).toBe(200);
      expect(raw).not.toContain('resetotp');
      expect(raw).not.toContain('$2');
    });
  });

  describe('no account enumeration', () => {
    it('answers an unknown email with 200 and a body identical to the one for a known email, sending nothing', async () => {
      await createUser();

      const known = await forgot({ email: EMAIL });
      mailService.sendPasswordResetOtp.mockClear();
      const unknown = await forgot({ email: 'nobody@guc.edu.eg' });

      expect(unknown.status).toBe(200);
      expect(unknown.status).toBe(known.status);
      expect(unknown.body).toEqual(known.body);
      expect(mailService.sendPasswordResetOtp).not.toHaveBeenCalled();
    });

    it('answers an inactive account with 200, an identical body, no email and no stored OTP', async () => {
      await createUser(); // active
      await createUser({ email: 'inactive@guc.edu.eg', fullName: 'Inactive Advisor', isActive: false });

      const known = await forgot({ email: EMAIL });
      mailService.sendPasswordResetOtp.mockClear();
      const inactive = await forgot({ email: 'inactive@guc.edu.eg' });

      expect(inactive.status).toBe(200);
      expect(inactive.body).toEqual(known.body);
      expect(mailService.sendPasswordResetOtp).not.toHaveBeenCalled();
      const stored = await storedOtpState('inactive@guc.edu.eg');
      expect(stored.resetOtpHash).toBeUndefined();
    });
  });

  describe('requesting a new code', () => {
    it('invalidates the previous code (old code -> 400, new code -> 200)', async () => {
      await createUser();
      const firstOtp = await requestOtp();
      const secondOtp = await requestOtp();

      // Vanishingly unlikely (1 in 1,000,000) that two random codes collide; skip the assertion then.
      if (firstOtp !== secondOtp) {
        expectInvalidOtp(await reset({ email: EMAIL, otp: firstOtp, newPassword: NEW_PASSWORD }));
        await expectPassword(OLD_PASSWORD, true);
      }

      const res = await reset({ email: EMAIL, otp: secondOtp, newPassword: NEW_PASSWORD });
      expect(res.status).toBe(200);
      await expectPassword(NEW_PASSWORD, true);
    });

    it('resets the attempt counter, so a new code gives a fresh set of guesses', async () => {
      await createUser();
      const firstOtp = await requestOtp();
      for (let i = 0; i < OTP_MAX_ATTEMPTS - 1; i += 1) {
        await reset({ email: EMAIL, otp: wrongOtpFor(firstOtp), newPassword: NEW_PASSWORD });
      }
      expect((await storedOtpState()).resetOtpAttempts).toBe(OTP_MAX_ATTEMPTS - 1);

      const secondOtp = await requestOtp();

      expect((await storedOtpState()).resetOtpAttempts).toBe(0);
      const res = await reset({ email: EMAIL, otp: secondOtp, newPassword: NEW_PASSWORD });
      expect(res.status).toBe(200);
    });
  });

  describe('email send failure', () => {
    it('still returns 200 (and the same body) when the mail service rejects, and logs the failure', async () => {
      await createUser();
      const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
      mailService.sendPasswordResetOtp.mockRejectedValue(new Error('SMTP down'));
      try {
        const res = await forgot({ email: EMAIL });
        await new Promise((resolve) => setImmediate(resolve)); // let the swallowed rejection settle

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ success: true, data: { message: REQUEST_ACCEPTED_MESSAGE } });
        expect(mailService.sendPasswordResetOtp).toHaveBeenCalledTimes(1);
        expect(consoleError).toHaveBeenCalledTimes(1);
        expect(consoleError.mock.calls[0].join(' ')).toContain('SMTP down');
      } finally {
        consoleError.mockRestore();
      }
    });
  });

  describe('input validation', () => {
    it.each([
      ['someone@gmail.com'],
      ['x@evilguc.edu.eg'],
      ['x@guc.edu.eg.evil.com'],
      ['not-an-email'],
    ])('rejects the non-GUC email %s with 400 and sends nothing', async (email) => {
      const res = await forgot({ email });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toMatch(/GUC email/i);
      expect(mailService.sendPasswordResetOtp).not.toHaveBeenCalled();
    });

    it.each([
      ['missing body', undefined],
      ['empty object', {}],
      ['empty email', { email: '' }],
      ['whitespace-only email', { email: '   ' }],
      ['numeric email', { email: 12345 }],
      ['object email (NoSQL injection attempt)', { email: { $ne: null } }],
      ['array email', { email: [EMAIL] }],
    ])('returns 400 (not 500) for %s', async (_label, body) => {
      await createUser();

      const res = await forgot(body);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(typeof res.body.error).toBe('string');
      expect(mailService.sendPasswordResetOtp).not.toHaveBeenCalled();
    });
  });
});

describe('POST /api/auth/reset-password', () => {
  describe('successful reset', () => {
    it('resets the password: 200, new password logs in, old password is rejected, OTP is cleared', async () => {
      await createUser();
      const otp = await requestOtp();

      const res = await reset({ email: EMAIL, otp, newPassword: NEW_PASSWORD });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.message).toMatch(/password has been reset/i);
      expect(JSON.stringify(res.body)).not.toContain(NEW_PASSWORD);

      await expectPassword(NEW_PASSWORD, true);
      const oldRes = await login({ email: EMAIL, password: OLD_PASSWORD });
      expect(oldRes.status).toBe(401);
      expect(oldRes.body).toEqual({ success: false, error: 'Incorrect email or password.' });
      await expectOtpCleared();
    });

    it('stores the new password hashed, not in plaintext', async () => {
      await createUser();
      const otp = await requestOtp();

      await reset({ email: EMAIL, otp, newPassword: NEW_PASSWORD });

      const stored = await User.findOne({ email: EMAIL }).select('+password').lean();
      expect(stored.password).toMatch(/^\$2[aby]\$/);
      expect(stored.password).not.toBe(NEW_PASSWORD);
      expect(await bcrypt.compare(NEW_PASSWORD, stored.password)).toBe(true);
    });

    it('accepts the email in a different case and with surrounding whitespace', async () => {
      await createUser();
      const otp = await requestOtp();

      const res = await reset({ email: '  ADVISOR1@guc.edu.eg ', otp, newPassword: NEW_PASSWORD });

      expect(res.status).toBe(200);
      await expectPassword(NEW_PASSWORD, true);
    });

    it('works for a student account', async () => {
      const studentEmail = 'stu1@student.guc.edu.eg';
      await createUser({ fullName: 'Test Student', email: studentEmail, role: ROLES.NORMAL_STUDENT });
      const otp = await requestOtp(studentEmail);

      const res = await reset({ email: studentEmail, otp, newPassword: NEW_PASSWORD });

      expect(res.status).toBe(200);
      const loginRes = await login({ email: studentEmail, password: NEW_PASSWORD });
      expect(loginRes.status).toBe(200);
    });
  });

  describe('expired OTP', () => {
    it('rejects an expired code with the generic 400, keeps the password and clears the OTP', async () => {
      await createUser();
      const otp = await requestOtp();
      await User.updateOne({ email: EMAIL }, { resetOtpExpires: new Date(Date.now() - 1000) });

      const res = await reset({ email: EMAIL, otp, newPassword: NEW_PASSWORD });

      expectInvalidOtp(res);
      await expectPassword(OLD_PASSWORD, true);
      await expectPassword(NEW_PASSWORD, false);
      await expectOtpCleared();
    });

    it('still rejects the expired code on a second try (it was cleared, not just refused once)', async () => {
      await createUser();
      const otp = await requestOtp();
      await User.updateOne({ email: EMAIL }, { resetOtpExpires: new Date(Date.now() - 1000) });
      await reset({ email: EMAIL, otp, newPassword: NEW_PASSWORD });

      // Even if it were "un-expired" the hash is gone, so the code cannot come back to life.
      await User.updateOne({ email: EMAIL }, { resetOtpExpires: new Date(Date.now() + 60000) });
      const res = await reset({ email: EMAIL, otp, newPassword: NEW_PASSWORD });

      expectInvalidOtp(res);
      await expectPassword(OLD_PASSWORD, true);
    });

    it('rejects a code that expires exactly now (boundary: expiry is not inclusive)', async () => {
      await createUser();
      const otp = await requestOtp();
      await User.updateOne({ email: EMAIL }, { resetOtpExpires: new Date(Date.now()) });

      const res = await reset({ email: EMAIL, otp, newPassword: NEW_PASSWORD });

      expectInvalidOtp(res);
    });
  });

  describe('wrong OTP', () => {
    it('rejects a wrong code with the exact generic 400 and leaves the password unchanged', async () => {
      await createUser();
      const otp = await requestOtp();

      const res = await reset({ email: EMAIL, otp: wrongOtpFor(otp), newPassword: NEW_PASSWORD });

      expectInvalidOtp(res);
      await expectPassword(OLD_PASSWORD, true);
      await expectPassword(NEW_PASSWORD, false);
    });

    it('does not burn the code: the correct code still works after one wrong guess', async () => {
      await createUser();
      const otp = await requestOtp();
      expectInvalidOtp(await reset({ email: EMAIL, otp: wrongOtpFor(otp), newPassword: NEW_PASSWORD }));
      expect((await storedOtpState()).resetOtpAttempts).toBe(1);

      const res = await reset({ email: EMAIL, otp, newPassword: NEW_PASSWORD });

      expect(res.status).toBe(200);
      await expectPassword(NEW_PASSWORD, true);
    });

    it('uses the same generic message for expired, wrong, reused and unknown-email cases', async () => {
      await createUser();
      const otp = await requestOtp();
      const wrong = await reset({ email: EMAIL, otp: wrongOtpFor(otp), newPassword: NEW_PASSWORD });
      const unknown = await reset({ email: 'nobody@guc.edu.eg', otp, newPassword: NEW_PASSWORD });

      expect(wrong.status).toBe(unknown.status);
      expect(wrong.body).toEqual(unknown.body);
      expect(wrong.body.error).toBe(INVALID_OTP_MESSAGE);
    });

    it('treats a malformed code (too short, letters, padded) as simply wrong, not a different error', async () => {
      await createUser();
      const otp = await requestOtp();

      for (const bad of ['', '123', 'abcdef', `${otp} `, `${otp}0`]) {
        // eslint-disable-next-line no-await-in-loop
        expectInvalidOtp(await reset({ email: EMAIL, otp: bad, newPassword: NEW_PASSWORD }));
      }
      await expectPassword(OLD_PASSWORD, true);
    });

    it(`locks the code after ${OTP_MAX_ATTEMPTS} wrong guesses: even the correct code is then rejected`, async () => {
      await createUser();
      const otp = await requestOtp();

      for (let i = 0; i < OTP_MAX_ATTEMPTS; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        expectInvalidOtp(await reset({ email: EMAIL, otp: wrongOtpFor(otp), newPassword: NEW_PASSWORD }));
      }
      const res = await reset({ email: EMAIL, otp, newPassword: NEW_PASSWORD });

      expectInvalidOtp(res);
      await expectPassword(OLD_PASSWORD, true);
      await expectPassword(NEW_PASSWORD, false);
      await expectOtpCleared();
    });

    it(`still accepts the correct code on guess number ${OTP_MAX_ATTEMPTS} (the last allowed attempt)`, async () => {
      await createUser();
      const otp = await requestOtp();
      for (let i = 0; i < OTP_MAX_ATTEMPTS - 1; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        await reset({ email: EMAIL, otp: wrongOtpFor(otp), newPassword: NEW_PASSWORD });
      }

      const res = await reset({ email: EMAIL, otp, newPassword: NEW_PASSWORD });

      expect(res.status).toBe(200);
      await expectPassword(NEW_PASSWORD, true);
    });

    it('after a lockout, requesting a new code works again', async () => {
      await createUser();
      const otp = await requestOtp();
      for (let i = 0; i < OTP_MAX_ATTEMPTS; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        await reset({ email: EMAIL, otp: wrongOtpFor(otp), newPassword: NEW_PASSWORD });
      }

      const freshOtp = await requestOtp();
      const res = await reset({ email: EMAIL, otp: freshOtp, newPassword: NEW_PASSWORD });

      expect(res.status).toBe(200);
      await expectPassword(NEW_PASSWORD, true);
    });
  });

  describe('reused OTP', () => {
    it('rejects the same code a second time and keeps the password from the first reset', async () => {
      await createUser();
      const otp = await requestOtp();
      expect((await reset({ email: EMAIL, otp, newPassword: NEW_PASSWORD })).status).toBe(200);

      const second = await reset({ email: EMAIL, otp, newPassword: 'Another-Pass-3' });

      expectInvalidOtp(second);
      await expectPassword(NEW_PASSWORD, true);
      await expectPassword('Another-Pass-3', false);
      await expectPassword(OLD_PASSWORD, false);
    });

    it('lets only one of two simultaneous requests with the same code succeed', async () => {
      await createUser();
      const otp = await requestOtp();

      const results = await Promise.all([
        reset({ email: EMAIL, otp, newPassword: 'Racer-One-1' }),
        reset({ email: EMAIL, otp, newPassword: 'Racer-Two-2' }),
      ]);

      const statuses = results.map((r) => r.status).sort();
      expect(statuses).toEqual([200, 400]);
      const winner = results.findIndex((r) => r.status === 200);
      await expectPassword(winner === 0 ? 'Racer-One-1' : 'Racer-Two-2', true);
      await expectPassword(winner === 0 ? 'Racer-Two-2' : 'Racer-One-1', false);
    });
  });

  describe('unknown or ineligible account', () => {
    it('answers an unknown email with the same 400 generic message as a wrong code', async () => {
      const res = await reset({ email: 'nobody@guc.edu.eg', otp: '123456', newPassword: NEW_PASSWORD });

      expectInvalidOtp(res);
    });

    it('answers a known account that never requested a code with the same generic 400', async () => {
      await createUser();

      const res = await reset({ email: EMAIL, otp: '123456', newPassword: NEW_PASSWORD });

      expectInvalidOtp(res);
      await expectPassword(OLD_PASSWORD, true);
    });

    it('rejects a valid code if the account was deactivated after the code was issued', async () => {
      await createUser();
      const otp = await requestOtp();
      await User.updateOne({ email: EMAIL }, { isActive: false });

      const res = await reset({ email: EMAIL, otp, newPassword: NEW_PASSWORD });

      expectInvalidOtp(res);
      const stored = await User.findOne({ email: EMAIL }).select('+password').lean();
      expect(await bcrypt.compare(OLD_PASSWORD, stored.password)).toBe(true);
    });

    it("does not let one user's code reset another user's password", async () => {
      await createUser();
      await createUser({ email: 'advisor2@guc.edu.eg', fullName: 'Other Advisor' });
      const otp = await requestOtp(EMAIL);

      const res = await reset({ email: 'advisor2@guc.edu.eg', otp, newPassword: NEW_PASSWORD });

      expectInvalidOtp(res);
      const other = await login({ email: 'advisor2@guc.edu.eg', password: OLD_PASSWORD });
      expect(other.status).toBe(200);
    });
  });

  describe('new password rules', () => {
    it.each([
      ['too short', 'abc123'],
      ['no number', 'onlyletters'],
      ['no letter', '1234567890'],
      ['longer than 72 bytes', `a1${'x'.repeat(80)}`],
    ])('rejects a weak password (%s) with 400 mentioning the requirements, without consuming the OTP', async (_label, weak) => {
      await createUser();
      const otp = await requestOtp();

      const res = await reset({ email: EMAIL, otp, newPassword: weak });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toMatch(/too weak/i);
      expect(res.body.error).toMatch(/at least 8 characters/i);
      await expectPassword(OLD_PASSWORD, true);

      // The code was not used up and no attempt was counted against it.
      expect((await storedOtpState()).resetOtpAttempts).toBe(0);
      const retry = await reset({ email: EMAIL, otp, newPassword: NEW_PASSWORD });
      expect(retry.status).toBe(200);
      await expectPassword(NEW_PASSWORD, true);
    });

    it('does not reveal whether the account exists when the password is weak (checked first for everyone)', async () => {
      const res = await reset({ email: 'nobody@guc.edu.eg', otp: '123456', newPassword: 'weak' });

      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/too weak/i);
    });

    it('allows the new password to equal the old one (no history rule specified)', async () => {
      await createUser();
      const otp = await requestOtp();

      const res = await reset({ email: EMAIL, otp, newPassword: OLD_PASSWORD });

      expect(res.status).toBe(200);
      await expectPassword(OLD_PASSWORD, true);
    });
  });

  describe('input validation', () => {
    it.each([
      ['someone@gmail.com'],
      ['x@evilguc.edu.eg'],
      ['x@guc.edu.eg.evil.com'],
      ['not-an-email'],
    ])('rejects the non-GUC email %s with 400 before any DB lookup', async (email) => {
      const findOneAndUpdate = jest.spyOn(User, 'findOneAndUpdate');
      try {
        const res = await reset({ email, otp: '123456', newPassword: NEW_PASSWORD });

        expect(res.status).toBe(400);
        expect(res.body.success).toBe(false);
        expect(res.body.error).toMatch(/GUC email/i);
        expect(findOneAndUpdate).not.toHaveBeenCalled();
      } finally {
        findOneAndUpdate.mockRestore();
      }
    });

    it.each([
      ['missing body', undefined],
      ['empty object', {}],
      ['missing otp', { email: EMAIL, newPassword: NEW_PASSWORD }],
      ['missing newPassword', { email: EMAIL, otp: '123456' }],
      ['missing email', { otp: '123456', newPassword: NEW_PASSWORD }],
      ['numeric otp', { email: EMAIL, otp: 123456, newPassword: NEW_PASSWORD }],
      ['numeric newPassword', { email: EMAIL, otp: '123456', newPassword: 12345678 }],
      ['empty email', { email: '', otp: '123456', newPassword: NEW_PASSWORD }],
      ['object email (NoSQL injection attempt)', { email: { $ne: null }, otp: '123456', newPassword: NEW_PASSWORD }],
      ['array email', { email: [EMAIL], otp: '123456', newPassword: NEW_PASSWORD }],
      ['object otp (NoSQL injection attempt)', { email: EMAIL, otp: { $ne: null }, newPassword: NEW_PASSWORD }],
      ['array otp', { email: EMAIL, otp: ['123456'], newPassword: NEW_PASSWORD }],
    ])('returns 400 (not 500) for %s', async (_label, body) => {
      await createUser();
      await requestOtp();

      const res = await reset(body);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(typeof res.body.error).toBe('string');
      await expectPassword(OLD_PASSWORD, true);
    });

    it('does not count malformed-type requests as guesses against the stored code', async () => {
      await createUser();
      await requestOtp();

      await reset({ email: EMAIL, otp: 123456, newPassword: NEW_PASSWORD });
      await reset({ email: EMAIL, otp: { $ne: null }, newPassword: NEW_PASSWORD });

      expect((await storedOtpState()).resetOtpAttempts).toBe(0);
    });

    it('returns 400 (not 500) for malformed JSON', async () => {
      const res = await request(app)
        .post('/api/auth/reset-password')
        .set('Content-Type', 'application/json')
        .send('{"email": "a@guc.edu.eg", ');

      expect(res.status).toBe(400);
      expect(res.body).toEqual({ success: false, error: 'Request body is not valid JSON.' });
    });
  });
});
