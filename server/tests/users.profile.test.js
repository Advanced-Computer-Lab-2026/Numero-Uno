const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv(); // must run before the app/services read process.env

const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../app');
const User = require('../models/User');
const { ROLES } = require('../constants/roles');
const { signToken } = require('../services/tokenService');

const PASSWORD = 'Correct-Horse-1';

// Goes through the model, so the password is hashed and the email/role rule is enforced.
const createUser = (overrides = {}) =>
  User.create({
    fullName: 'Test Advisor',
    email: 'advisor1@guc.edu.eg',
    password: PASSWORD,
    role: ROLES.ADVISOR,
    ...overrides,
  });

const createAdvisor = (overrides = {}) => createUser(overrides);

const createStudent = (overrides = {}) =>
  createUser({
    fullName: 'Test Student',
    email: 'stu1@student.guc.edu.eg',
    role: ROLES.ADVISING_STUDENT,
    studentId: '58-1001',
    major: 'CS',
    currentSemester: 5,
    academicStanding: 'Good Standing',
    scheduleStatus: 'Pending',
    gpa: 3.1,
    ...overrides,
  });

const getMe = (token, path = '/api/users/me') => {
  const req = request(app).get(path);
  return token ? req.set('Authorization', `Bearer ${token}`) : req;
};

beforeAll(connect);
beforeEach(clear);
afterAll(async () => {
  await clear();
  await disconnect();
});

describe('GET /api/users/me', () => {
  describe('students', () => {
    it('returns the extra student fields for an advising student, including the assigned advisor', async () => {
      const advisor = await createAdvisor({
        fullName: 'Dr. Ada Advisor',
        email: 'ada.advisor@guc.edu.eg',
      });
      const student = await createStudent({ advisor: advisor._id });

      const res = await getMe(signToken(student));

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.profile).toEqual({
        fullName: 'Test Student',
        email: 'stu1@student.guc.edu.eg',
        role: ROLES.ADVISING_STUDENT,
        student: {
          studentId: '58-1001',
          studentType: 'Advising',
          major: 'CS',
          currentSemester: 5,
          academicStanding: 'Good Standing',
          advisor: { fullName: 'Dr. Ada Advisor', email: 'ada.advisor@guc.edu.eg' },
          scheduleStatus: 'Pending',
        },
      });
    });

    it('returns studentType "Normal" and advisor null for a normal student without an advisor', async () => {
      const student = await createStudent({
        role: ROLES.NORMAL_STUDENT,
        email: 'stu2@student.guc.edu.eg',
        studentId: '58-1002',
        major: 'DMET',
      });

      const res = await getMe(signToken(student));

      expect(res.status).toBe(200);
      expect(res.body.data.profile.role).toBe(ROLES.NORMAL_STUDENT);
      expect(res.body.data.profile.student.studentType).toBe('Normal');
      expect(res.body.data.profile.student.major).toBe('DMET');
      expect(res.body.data.profile.student.advisor).toBeNull();
    });

    it('exposes only the advisor name and email, not other advisor fields', async () => {
      const advisor = await createAdvisor({ fullName: 'Dr. Ada Advisor', email: 'ada@guc.edu.eg' });
      const student = await createStudent({ advisor: advisor._id });

      const res = await getMe(signToken(student));

      expect(Object.keys(res.body.data.profile.student.advisor).sort()).toEqual([
        'email',
        'fullName',
      ]);
    });
  });

  describe('non-student roles', () => {
    it.each([
      [ROLES.ADVISOR, 'adv@guc.edu.eg'],
      [ROLES.COORDINATOR, 'coord@guc.edu.eg'],
      [ROLES.ADMINISTRATOR, 'admin@guc.edu.eg'],
    ])('returns only fullName, email and role for %s (no student block)', async (role, email) => {
      const user = await createUser({ fullName: `Test ${role}`, email, role });

      const res = await getMe(signToken(user));

      expect(res.status).toBe(200);
      expect(res.body.data.profile).toEqual({ fullName: `Test ${role}`, email, role });
      expect(res.body.data.profile).not.toHaveProperty('student');
    });
  });

  describe('ownership: the client cannot choose whose profile to see', () => {
    let me;
    let other;

    beforeEach(async () => {
      me = await createStudent();
      other = await createStudent({
        fullName: 'Other Student',
        email: 'other@student.guc.edu.eg',
        studentId: '58-2002',
      });
    });

    const expectOwn = (res) => {
      expect(res.status).toBe(200);
      expect(res.body.data.profile.email).toBe('stu1@student.guc.edu.eg');
      expect(res.body.data.profile.fullName).toBe('Test Student');
      expect(res.body.data.profile.student.studentId).toBe('58-1001');
      expect(JSON.stringify(res.body)).not.toContain('Other Student');
    };

    it('ignores ?id=<other user id>', async () => {
      expectOwn(await getMe(signToken(me), `/api/users/me?id=${other.id}`));
    });

    it('ignores ?userId=<other user id>', async () => {
      expectOwn(await getMe(signToken(me), `/api/users/me?userId=${other.id}`));
    });

    it('ignores an id supplied in a request body', async () => {
      const res = await getMe(signToken(me)).send({ id: other.id, userId: other.id });
      expectOwn(res);
    });

    it('ignores an id supplied in custom headers', async () => {
      const res = await getMe(signToken(me))
        .set('X-User-Id', other.id)
        .set('X-Id', other.id);
      expectOwn(res);
    });

    it('has no GET /api/users/:id route (404)', async () => {
      const res = await getMe(signToken(me), `/api/users/${other.id}`);

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(JSON.stringify(res.body)).not.toContain('Other Student');
    });
  });

  describe('authentication', () => {
    it('returns 401 with no Authorization header', async () => {
      const res = await getMe();

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.data).toBeUndefined();
    });

    it('returns 401 for a malformed/garbage token', async () => {
      const res = await getMe('this.is.not-a-jwt');

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.data).toBeUndefined();
    });

    it('returns 401 for an expired token', async () => {
      const user = await createStudent();
      const expired = jwt.sign({ sub: user.id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET, {
        expiresIn: -10,
      });

      const res = await getMe(expired);

      expect(res.status).toBe(401);
      expect(res.body.data).toBeUndefined();
    });

    it('returns 401 for a valid token whose account has been deactivated', async () => {
      const user = await createStudent();
      const token = signToken(user);
      expect((await getMe(token)).status).toBe(200);

      await User.updateOne({ _id: user._id }, { isActive: false });

      const res = await getMe(token);
      expect(res.status).toBe(401);
      expect(res.body.data).toBeUndefined();
    });
  });

  describe('response never leaks sensitive or internal fields', () => {
    const FORBIDDEN = [
      'password',
      'resetOtp',
      'resetOtpHash',
      'resetOtpExpires',
      'resetOtpAttempts',
      'gpa',
      '_id',
      '__v',
      'id',
    ];

    const expectNoLeak = (res) => {
      const raw = JSON.stringify(res.body);
      expect(raw).not.toMatch(/password/i);
      expect(raw).not.toMatch(/resetOtp/i);
      expect(raw).not.toMatch(/"gpa"/i);
      expect(raw).not.toContain('"_id"');
      expect(raw).not.toContain('"__v"');
      expect(raw).not.toContain('$2'); // no bcrypt hash anywhere

      const walk = (value) => {
        if (value && typeof value === 'object') {
          Object.keys(value).forEach((key) => {
            expect(FORBIDDEN).not.toContain(key);
            walk(value[key]);
          });
        }
      };
      walk(res.body.data);
    };

    it('omits password, reset-OTP fields, gpa, _id and __v for a student (with advisor)', async () => {
      const advisor = await createAdvisor({ fullName: 'Dr. Ada Advisor', email: 'ada@guc.edu.eg' });
      const student = await createStudent({ advisor: advisor._id, gpa: 3.7 });
      await User.updateOne(
        { _id: student._id },
        { resetOtpHash: 'hash-value', resetOtpExpires: new Date(Date.now() + 60000), resetOtpAttempts: 2 },
      );

      const res = await getMe(signToken(student));

      expect(res.status).toBe(200);
      expectNoLeak(res);
    });

    it('omits them for a non-student too', async () => {
      const user = await createUser({ gpa: undefined });
      await User.updateOne(
        { _id: user._id },
        { resetOtpHash: 'hash-value', resetOtpExpires: new Date(Date.now() + 60000), resetOtpAttempts: 1 },
      );

      const res = await getMe(signToken(user));

      expect(res.status).toBe(200);
      expectNoLeak(res);
    });
  });
});
