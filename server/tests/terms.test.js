const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv(); // must run before the app/services read process.env

const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../app');
const User = require('../models/User');
const AcademicTerm = require('../models/AcademicTerm');
const termService = require('../services/termService');
const AppError = require('../utils/AppError');
const { ROLES } = require('../constants/roles');
const { signToken } = require('../services/tokenService');

const PASSWORD = 'Correct-Horse-1';

// Goes through the model, so the password is hashed and the email/role rule is enforced.
const createUser = (overrides = {}) =>
  User.create({
    fullName: 'Test Admin',
    email: 'admin1@guc.edu.eg',
    password: PASSWORD,
    role: ROLES.ADMINISTRATOR,
    ...overrides,
  });

const createAdmin = (overrides = {}) => createUser(overrides);

const OTHER_ROLES = [
  ['coordinator', { fullName: 'Test Coordinator', email: 'coord1@guc.edu.eg', role: ROLES.COORDINATOR }],
  ['advisor', { fullName: 'Test Advisor', email: 'advisor1@guc.edu.eg', role: ROLES.ADVISOR }],
  [
    'advising student',
    { fullName: 'Test Student', email: 'stu1@student.guc.edu.eg', role: ROLES.ADVISING_STUDENT, studentId: '58-1001' },
  ],
  [
    'normal student',
    { fullName: 'Normal Student', email: 'stu2@student.guc.edu.eg', role: ROLES.NORMAL_STUDENT, studentId: '58-1002' },
  ],
];

// A valid Winter term. Deadlines are 23:59 Cairo time (UTC+2 in winter).
const validTerm = (overrides = {}) => ({
  season: 'Winter',
  academicYear: '2026/2027',
  termStart: '2026-09-20',
  termEnd: '2027-01-31',
  teachingStart: '2026-09-27',
  teachingEnd: '2027-01-14',
  advisingDeadline: '2026-09-25T21:59:00.000Z',
  swapDeadline: '2026-10-08T21:59:00.000Z',
  ...overrides,
});

// The Spring term right after validTerm, with no overlap.
const springTerm = (overrides = {}) =>
  validTerm({
    season: 'Spring',
    termStart: '2027-02-01',
    termEnd: '2027-06-30',
    teachingStart: '2027-02-07',
    teachingEnd: '2027-05-27',
    advisingDeadline: '2027-02-04T21:59:00.000Z',
    swapDeadline: '2027-02-18T21:59:00.000Z',
    ...overrides,
  });

const withAuth = (req, token) => (token ? req.set('Authorization', `Bearer ${token}`) : req);

const postTerm = (token, body) => {
  const req = withAuth(request(app).post('/api/terms'), token);
  return body === undefined ? req : req.send(body);
};

const listTerms = (token) => withAuth(request(app).get('/api/terms'), token);

const patchTerm = (token, id, body) => {
  const req = withAuth(request(app).patch(`/api/terms/${id}`), token);
  return body === undefined ? req : req.send(body);
};

const expectRejected = (res, status, message) => {
  expect(res.status).toBe(status);
  expect(res.body.success).toBe(false);
  expect(res.body.data).toBeUndefined();
  if (message) expect(res.body.error).toMatch(message);
};

beforeAll(connect);
beforeEach(clear);
afterAll(async () => {
  await clear();
  await disconnect();
});

describe('POST /api/terms', () => {
  let admin;
  let token;

  beforeEach(async () => {
    admin = await createAdmin();
    token = signToken(admin);
  });

  describe('creating a term', () => {
    it('creates the term, returns 201 with the term, and stores it with the admin as creator', async () => {
      const res = await postTerm(token, validTerm());

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.term).toMatchObject({
        season: 'Winter',
        academicYear: '2026/2027',
        label: 'Winter 2026/2027',
        termStart: '2026-09-20',
        termEnd: '2027-01-31',
        teachingStart: '2026-09-27',
        teachingEnd: '2027-01-14',
        advisingDeadline: '2026-09-25T21:59:00.000Z',
        swapDeadline: '2026-10-08T21:59:00.000Z',
      });

      const stored = await AcademicTerm.find();
      expect(stored).toHaveLength(1);
      expect(stored[0].id).toBe(res.body.data.term.id);
      expect(stored[0].createdBy.toString()).toBe(admin.id);
      expect(stored[0].termStart.toISOString()).toBe('2026-09-20T00:00:00.000Z');
      expect(stored[0].advisingDeadline.toISOString()).toBe('2026-09-25T21:59:00.000Z');
    });

    it('returns exactly the term fields and nothing internal', async () => {
      const res = await postTerm(token, validTerm());

      expect(Object.keys(res.body.data.term).sort()).toEqual([
        'academicYear',
        'advisingDeadline',
        'createdAt',
        'id',
        'label',
        'season',
        'swapDeadline',
        'teachingEnd',
        'teachingStart',
        'termEnd',
        'termStart',
        'updatedAt',
      ]);
      const raw = JSON.stringify(res.body);
      expect(raw).not.toContain('createdBy');
      expect(raw).not.toContain('"_id"');
      expect(raw).not.toContain('"__v"');
      expect(raw).not.toContain(admin.id);
    });

    it('ignores createdBy, _id and unknown fields in the body', async () => {
      const other = await createAdmin({ fullName: 'Other Admin', email: 'admin2@guc.edu.eg' });
      const forcedId = '64b000000000000000000001';

      const res = await postTerm(token, validTerm({ createdBy: other.id, _id: forcedId, isPublished: true }));

      expect(res.status).toBe(201);
      const stored = await AcademicTerm.findById(res.body.data.term.id).lean();
      expect(stored._id.toString()).not.toBe(forcedId);
      expect(stored.createdBy.toString()).toBe(admin.id);
      expect(stored).not.toHaveProperty('isPublished');
    });

    it('trims the season and academic year', async () => {
      const res = await postTerm(token, validTerm({ season: ' Winter ', academicYear: ' 2026/2027 ' }));

      expect(res.status).toBe(201);
      expect(res.body.data.term.label).toBe('Winter 2026/2027');
    });

    it('accepts a term in the past (needed to copy offerings from previous terms, Req 24)', async () => {
      const res = await postTerm(
        token,
        validTerm({
          academicYear: '2020/2021',
          termStart: '2020-09-20',
          termEnd: '2021-01-31',
          teachingStart: '2020-09-27',
          teachingEnd: '2021-01-14',
          advisingDeadline: '2020-09-25T21:59:00.000Z',
          swapDeadline: '2020-10-08T21:59:00.000Z',
        }),
      );

      expect(res.status).toBe(201);
    });

    it('accepts a deadline written with a +02:00 offset and stores the same moment', async () => {
      const res = await postTerm(token, validTerm({ advisingDeadline: '2026-09-25T23:59:00+02:00' }));

      expect(res.status).toBe(201);
      expect(res.body.data.term.advisingDeadline).toBe('2026-09-25T21:59:00.000Z');
    });

    it('accepts teaching dates equal to the term start and end', async () => {
      const res = await postTerm(token, validTerm({ teachingStart: '2026-09-20', teachingEnd: '2027-01-31' }));

      expect(res.status).toBe(201);
    });

    it('accepts deadlines up to the very end of the last teaching day', async () => {
      const res = await postTerm(
        token,
        validTerm({ advisingDeadline: '2027-01-14T23:59:59.999Z', swapDeadline: '2027-01-14T00:00:00.000Z' }),
      );

      expect(res.status).toBe(201);
    });

    it('accepts the next term starting the day after the previous one ends', async () => {
      expect((await postTerm(token, validTerm())).status).toBe(201);

      const res = await postTerm(token, springTerm());

      expect(res.status).toBe(201);
      expect(await AcademicTerm.countDocuments()).toBe(2);
    });
  });

  describe('missing or malformed values', () => {
    it.each([
      ['season', 'Season is required.'],
      ['academicYear', 'Academic year is required.'],
      ['termStart', 'Term start is required.'],
      ['termEnd', 'Term end is required.'],
      ['teachingStart', 'Teaching start is required.'],
      ['teachingEnd', 'Teaching end is required.'],
      ['advisingDeadline', 'Advising deadline is required.'],
      ['swapDeadline', 'Swap deadline is required.'],
    ])('returns 400 when %s is missing', async (field, message) => {
      const body = validTerm();
      delete body[field];

      expectRejected(await postTerm(token, body), 400, message);
      expect(await AcademicTerm.countDocuments()).toBe(0);
    });

    it.each(['', '   '])('returns 400 when the season is blank (%j)', async (season) => {
      expectRejected(await postTerm(token, validTerm({ season })), 400, 'Season is required.');
    });

    it.each(['Fall', 'winter', 'WINTER', 'Autumn', 7])('returns 400 for the season %j', async (season) => {
      expectRejected(await postTerm(token, validTerm({ season })), 400, /Season/);
    });

    it.each(['2026', '2026/2028', '2026/2026', '2027/2026', '2026-2027', '26/27', 'abcd/efgh', 20262027])(
      'returns 400 for the academic year %j',
      async (academicYear) => {
        expectRejected(await postTerm(token, validTerm({ academicYear })), 400, /Academic year/);
      },
    );

    it.each(['2026-02-30', '2026-13-01', '20-09-2026', '2026/09/20', '2026-09-20T00:00:00.000Z', 'soon', 20260920])(
      'returns 400 for the term start %j',
      async (termStart) => {
        expectRejected(
          await postTerm(token, validTerm({ termStart })),
          400,
          'Term start must be a valid date (YYYY-MM-DD).',
        );
      },
    );

    it.each([
      '2026-09-25', // no time
      '2026-09-25T21:59', // no time zone
      '2026-02-30T10:00:00.000Z', // not a real day
      '2026-09-25 21:59:00Z',
      'tomorrow',
      1790000000000,
    ])('returns 400 for the advising deadline %j', async (advisingDeadline) => {
      expectRejected(
        await postTerm(token, validTerm({ advisingDeadline })),
        400,
        'Advising deadline must be a valid date and time.',
      );
    });

    it('returns 400 (not 500) when there is no body at all', async () => {
      expectRejected(await postTerm(token), 400, 'Season is required.');
    });

    it('returns 400 (not 500) when the body is an array', async () => {
      expectRejected(await postTerm(token, [validTerm()]), 400, 'Season is required.');
    });
  });

  describe('dates that do not fit together', () => {
    it.each([
      ['term end before term start', { termEnd: '2026-09-19' }, 'Term end must be after term start.'],
      ['term end equal to term start', { termEnd: '2026-09-20' }, 'Term end must be after term start.'],
      ['teaching starting before the term', { teachingStart: '2026-09-19' }, 'Teaching start must be on or after term start.'],
      ['teaching ending after the term', { teachingEnd: '2027-02-01' }, 'Teaching end must be on or before term end.'],
      ['teaching end before teaching start', { teachingEnd: '2026-09-26' }, 'Teaching end must be after teaching start.'],
      [
        'an advising deadline after the last teaching day',
        { advisingDeadline: '2027-01-15T00:00:00.000Z' },
        'Advising deadline must be on or before teaching end.',
      ],
      [
        'a swap deadline after the last teaching day',
        { swapDeadline: '2027-01-20T10:00:00.000Z' },
        'Swap deadline must be on or before teaching end.',
      ],
    ])('returns 400 for %s and stores nothing', async (_name, overrides, message) => {
      expectRejected(await postTerm(token, validTerm(overrides)), 400, message);
      expect(await AcademicTerm.countDocuments()).toBe(0);
    });
  });

  describe('conflicts with existing terms', () => {
    beforeEach(async () => {
      expect((await postTerm(token, validTerm())).status).toBe(201);
    });

    it('returns 409 for a second term with the same season and academic year', async () => {
      const res = await postTerm(
        token,
        validTerm({
          termStart: '2027-08-01',
          termEnd: '2027-08-31',
          teachingStart: '2027-08-02',
          teachingEnd: '2027-08-30',
          advisingDeadline: '2027-08-01T10:00:00.000Z',
          swapDeadline: '2027-08-03T10:00:00.000Z',
        }),
      );

      expectRejected(res, 409, 'Winter 2026/2027 already exists.');
      expect(await AcademicTerm.countDocuments()).toBe(1);
    });

    it('returns 409 naming the other term when the dates overlap it', async () => {
      const res = await postTerm(token, springTerm({ termStart: '2027-01-31', teachingStart: '2027-01-31' }));

      expectRejected(res, 409, 'These dates overlap Winter 2026/2027 (20 Sep 2026 to 31 Jan 2027).');
      expect(await AcademicTerm.countDocuments()).toBe(1);
    });

    it('returns 409 for a term entirely inside another one', async () => {
      const res = await postTerm(
        token,
        springTerm({
          termStart: '2026-11-01',
          termEnd: '2026-11-30',
          teachingStart: '2026-11-02',
          teachingEnd: '2026-11-29',
          advisingDeadline: '2026-11-01T10:00:00.000Z',
          swapDeadline: '2026-11-03T10:00:00.000Z',
        }),
      );

      expectRejected(res, 409, /overlap Winter 2026\/2027/);
    });

    it('allows the same season in a different academic year', async () => {
      const res = await postTerm(
        token,
        validTerm({
          academicYear: '2027/2028',
          termStart: '2027-09-19',
          termEnd: '2028-01-30',
          teachingStart: '2027-09-26',
          teachingEnd: '2028-01-13',
          advisingDeadline: '2027-09-24T21:59:00.000Z',
          swapDeadline: '2027-10-07T21:59:00.000Z',
        }),
      );

      expect(res.status).toBe(201);
    });
  });

  it('creates only one term when the same term is submitted twice at the same moment', async () => {
    const responses = await Promise.all([postTerm(token, validTerm()), postTerm(token, validTerm())]);

    expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await AcademicTerm.countDocuments()).toBe(1);
  });

  describe('who may create a term', () => {
    it.each(OTHER_ROLES)('returns 403 for a %s and stores nothing', async (_name, user) => {
      const other = await createUser({ ...user });

      expectRejected(await postTerm(signToken(other), validTerm()), 403);
      expect(await AcademicTerm.countDocuments()).toBe(0);
    });

    it('returns 401 without a token', async () => {
      expectRejected(await postTerm(undefined, validTerm()), 401);
      expect(await AcademicTerm.countDocuments()).toBe(0);
    });

    it('returns 401 for a garbage token', async () => {
      expectRejected(await postTerm('this.is.not-a-jwt', validTerm()), 401);
    });

    it('returns 401 for a valid token whose admin account has been deactivated', async () => {
      await User.updateOne({ _id: admin._id }, { isActive: false });

      expectRejected(await postTerm(token, validTerm()), 401);
      expect(await AcademicTerm.countDocuments()).toBe(0);
    });
  });
});

describe('GET /api/terms', () => {
  let admin;

  beforeEach(async () => {
    admin = await createAdmin();
  });

  it('lists terms newest first in the same shape as create returns', async () => {
    const token = signToken(admin);
    await postTerm(token, validTerm());
    await postTerm(token, springTerm());

    const res = await listTerms(token);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.terms.map((t) => t.label)).toEqual(['Spring 2026/2027', 'Winter 2026/2027']);
    expect(res.body.data.terms[1]).toMatchObject({ termStart: '2026-09-20', swapDeadline: '2026-10-08T21:59:00.000Z' });
    expect(JSON.stringify(res.body)).not.toContain('createdBy');
  });

  it('returns an empty list when there are no terms', async () => {
    const res = await listTerms(signToken(admin));

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ terms: [] });
  });

  it.each(OTHER_ROLES)('is readable by a %s too', async (_name, user) => {
    await postTerm(signToken(admin), validTerm());
    const other = await createUser({ ...user });

    const res = await listTerms(signToken(other));

    expect(res.status).toBe(200);
    expect(res.body.data.terms).toHaveLength(1);
  });

  it('returns 401 without a token', async () => {
    expectRejected(await listTerms(undefined), 401);
  });
});

describe('PATCH /api/terms/:id', () => {
  let admin;
  let token;
  let winter; // the stored Winter 2026/2027 term, as the API returned it

  beforeEach(async () => {
    admin = await createAdmin();
    token = signToken(admin);
    winter = (await postTerm(token, validTerm())).body.data.term;
  });

  const storedWinter = () => AcademicTerm.findById(winter.id).lean();

  describe('updating a term', () => {
    it('updates every field, returns 200 with the term, and keeps the original creator', async () => {
      const secondAdmin = await createAdmin({ fullName: 'Second Admin', email: 'admin2@guc.edu.eg' });
      const changes = {
        season: 'Spring',
        academicYear: '2027/2028',
        termStart: '2028-02-01',
        termEnd: '2028-06-30',
        teachingStart: '2028-02-06',
        teachingEnd: '2028-05-25',
        advisingDeadline: '2028-02-03T21:59:00.000Z',
        swapDeadline: '2028-02-17T21:59:00.000Z',
      };

      const res = await patchTerm(signToken(secondAdmin), winter.id, changes);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.term).toMatchObject({ id: winter.id, label: 'Spring 2027/2028', ...changes });

      const stored = await storedWinter();
      expect(stored.season).toBe('Spring');
      expect(stored.termStart.toISOString()).toBe('2028-02-01T00:00:00.000Z');
      expect(stored.createdBy.toString()).toBe(admin.id);
      expect(await AcademicTerm.countDocuments()).toBe(1);
    });

    it('changes only the fields that are sent and returns the same shape as create', async () => {
      const res = await patchTerm(token, winter.id, { swapDeadline: '2026-10-15T21:59:00.000Z' });

      expect(res.status).toBe(200);
      expect(res.body.data.term).toEqual({
        ...winter,
        swapDeadline: '2026-10-15T21:59:00.000Z',
        updatedAt: expect.any(String),
      });
      expect(JSON.stringify(res.body)).not.toContain('createdBy');
    });

    it('accepts the term\'s own current values (a term never conflicts with itself)', async () => {
      const res = await patchTerm(token, winter.id, validTerm());

      expect(res.status).toBe(200);
      expect(res.body.data.term.label).toBe('Winter 2026/2027');
    });

    it('lets a term move to dates that overlap only its own old dates', async () => {
      const res = await patchTerm(token, winter.id, { termStart: '2026-09-13', termEnd: '2027-01-24' });

      expect(res.status).toBe(200);
      expect(res.body.data.term).toMatchObject({ termStart: '2026-09-13', termEnd: '2027-01-24' });
    });

    it('extends a deadline that has already passed, so the action is open again', async () => {
      const afterOldDeadline = new Date('2026-09-28T10:00:00.000Z');
      expect(termService.isDeadlinePassed(await AcademicTerm.findById(winter.id), 'advising', afterOldDeadline)).toBe(true);

      const res = await patchTerm(token, winter.id, { advisingDeadline: '2026-09-30T21:59:00.000Z' });

      expect(res.status).toBe(200);
      const updated = await AcademicTerm.findById(winter.id);
      expect(() => termService.assertBeforeDeadline(updated, 'advising', afterOldDeadline)).not.toThrow();
    });

    it('trims the academic year and ignores createdBy, _id and unknown fields', async () => {
      const other = await createAdmin({ fullName: 'Other Admin', email: 'admin3@guc.edu.eg' });

      const res = await patchTerm(token, winter.id, {
        academicYear: ' 2026/2027 ',
        createdBy: other.id,
        _id: '64b000000000000000000001',
        label: 'Hacked label',
        isPublished: true,
      });

      expect(res.status).toBe(200);
      expect(res.body.data.term).toMatchObject({ id: winter.id, label: 'Winter 2026/2027' });
      const stored = await storedWinter();
      expect(stored.createdBy.toString()).toBe(admin.id);
      expect(stored).not.toHaveProperty('isPublished');
    });
  });

  describe('rejected updates leave the term unchanged', () => {
    let before;

    beforeEach(async () => {
      before = await storedWinter();
    });

    afterEach(async () => {
      expect(await storedWinter()).toEqual(before);
    });

    it.each([
      ['a term end before the term start', { termEnd: '2026-09-01' }, 'Term end must be after term start.'],
      // Only termEnd is sent, but the stored teaching end would no longer fit inside the term.
      ['a term end that cuts off teaching', { termEnd: '2027-01-10' }, 'Teaching end must be on or before term end.'],
      ['a teaching end before the stored swap deadline', { teachingEnd: '2026-10-01' }, 'Swap deadline must be on or before teaching end.'],
      ['an unknown season', { season: 'Fall' }, 'Season must be Winter, Spring or Summer.'],
      ['a blank season', { season: '' }, 'Season is required.'],
      ['a cleared deadline', { advisingDeadline: null }, 'Advising deadline is required.'],
      ['an academic year that is not two consecutive years', { academicYear: '2026/2028' }, /Academic year/],
      ['a day that does not exist', { termStart: '2026-02-30' }, 'Term start must be a valid date (YYYY-MM-DD).'],
      ['a deadline without a time zone', { swapDeadline: '2026-10-08T21:59' }, 'Swap deadline must be a valid date and time.'],
    ])('returns 400 for %s', async (_name, changes, message) => {
      expectRejected(await patchTerm(token, winter.id, changes), 400, message);
    });

    it.each([
      ['no body', undefined],
      ['an empty object', {}],
      ['only unknown fields', { createdBy: 'someone', label: 'Spring 2026/2027', notes: 'x' }],
      ['an array', [validTerm()]],
    ])('returns 400 "Nothing to update." for %s', async (_name, body) => {
      expectRejected(await patchTerm(token, winter.id, body), 400, 'Nothing to update.');
    });

    describe('conflicts with another term', () => {
      beforeEach(async () => {
        expect((await postTerm(token, springTerm())).status).toBe(201);
      });

      it('returns 409 when taking the other term\'s season and academic year', async () => {
        expectRejected(await patchTerm(token, winter.id, { season: 'Spring' }), 409, 'Spring 2026/2027 already exists.');
      });

      it('returns 409 naming the other term when the new dates overlap it', async () => {
        expectRejected(
          await patchTerm(token, winter.id, { termEnd: '2027-02-10' }),
          409,
          'These dates overlap Spring 2026/2027 (1 Feb 2027 to 30 Jun 2027).',
        );
      });
    });

    it('returns 404 for a well-formed id that does not exist', async () => {
      const missingId = new mongoose.Types.ObjectId().toString();

      expectRejected(
        await patchTerm(token, missingId, { swapDeadline: '2026-10-15T21:59:00.000Z' }),
        404,
        'Academic term not found.',
      );
    });

    it.each(['not-an-object-id', '123', 'zzzzzzzzzzzzzzzzzzzzzzzz'])(
      'returns 404 (not 500) for the malformed id "%s"',
      async (badId) => {
        expectRejected(
          await patchTerm(token, badId, { swapDeadline: '2026-10-15T21:59:00.000Z' }),
          404,
          'Academic term not found.',
        );
      },
    );

    describe('who may update a term', () => {
      const changes = { swapDeadline: '2026-10-15T21:59:00.000Z' };

      it.each(OTHER_ROLES)('returns 403 for a %s', async (_name, user) => {
        const other = await createUser({ ...user });

        expectRejected(await patchTerm(signToken(other), winter.id, changes), 403);
      });

      it('returns 401 without a token', async () => {
        expectRejected(await patchTerm(undefined, winter.id, changes), 401);
      });

      it('returns 401 for a valid token whose admin account has been deactivated', async () => {
        await User.updateOne({ _id: admin._id }, { isActive: false });

        expectRejected(await patchTerm(token, winter.id, changes), 401);
      });
    });
  });

  it('lets only one of two simultaneous updates claim the same season and academic year', async () => {
    const spring = (await postTerm(token, springTerm())).body.data.term;

    const responses = await Promise.all([
      patchTerm(token, winter.id, { season: 'Summer' }),
      patchTerm(token, spring.id, { season: 'Summer' }),
    ]);

    expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await AcademicTerm.countDocuments({ season: 'Summer' })).toBe(1);
  });
});

describe('AcademicTerm model', () => {
  it('rejects dates that do not fit together even when termService is bypassed', async () => {
    const term = new AcademicTerm({
      season: 'Winter',
      academicYear: '2026/2027',
      termStart: new Date('2026-09-20T00:00:00.000Z'),
      termEnd: new Date('2026-09-10T00:00:00.000Z'),
      teachingStart: new Date('2026-09-27T00:00:00.000Z'),
      teachingEnd: new Date('2027-01-14T00:00:00.000Z'),
      advisingDeadline: new Date('2026-09-25T21:59:00.000Z'),
      swapDeadline: new Date('2026-10-08T21:59:00.000Z'),
    });

    await expect(term.save()).rejects.toThrow(/Term end must be after term start/);
    expect(await AcademicTerm.countDocuments()).toBe(0);
  });
});

describe('termService deadlines', () => {
  const term = { season: 'Winter', academicYear: '2026/2027', ...validTerm() };
  const advisingDeadline = new Date(term.advisingDeadline);
  const swapDeadline = new Date(term.swapDeadline);
  const msBefore = (date, ms) => new Date(date.getTime() - ms);
  const msAfter = (date, ms) => new Date(date.getTime() + ms);

  it('is open before the deadline and at the exact deadline, and passed one millisecond after', () => {
    expect(termService.isDeadlinePassed(term, 'advising', msBefore(advisingDeadline, 60000))).toBe(false);
    expect(termService.isDeadlinePassed(term, 'advising', advisingDeadline)).toBe(false);
    expect(termService.isDeadlinePassed(term, 'advising', msAfter(advisingDeadline, 1))).toBe(true);
  });

  it('checks the swap deadline separately from the advising deadline', () => {
    const between = msAfter(advisingDeadline, 60000); // advising closed, swaps still open

    expect(termService.isDeadlinePassed(term, 'advising', between)).toBe(true);
    expect(termService.isDeadlinePassed(term, 'swap', between)).toBe(false);
    expect(termService.isDeadlinePassed(term, 'swap', msAfter(swapDeadline, 1))).toBe(true);
  });

  it('works with a stored AcademicTerm document as well as a DTO', async () => {
    const admin = await createAdmin();
    await postTerm(signToken(admin), validTerm());
    const stored = await AcademicTerm.findOne();

    expect(termService.isDeadlinePassed(stored, 'advising', msBefore(advisingDeadline, 1))).toBe(false);
    expect(termService.isDeadlinePassed(stored, 'advising', msAfter(advisingDeadline, 1))).toBe(true);
  });

  it('assertBeforeDeadline does nothing while open and throws a 403 naming the term once passed', () => {
    expect(() => termService.assertBeforeDeadline(term, 'advising', msBefore(advisingDeadline, 1))).not.toThrow();

    let error;
    try {
      termService.assertBeforeDeadline(term, 'advising', msAfter(advisingDeadline, 1));
    } catch (err) {
      error = err;
    }
    expect(error).toBeInstanceOf(AppError);
    expect(error.status).toBe(403);
    expect(error.message).toBe('The advising deadline for Winter 2026/2027 has passed.');

    expect(() => termService.assertBeforeDeadline(term, 'swap', msAfter(swapDeadline, 1))).toThrow(
      'The schedule swap deadline for Winter 2026/2027 has passed.',
    );
  });

  it('throws for an unknown deadline kind instead of silently allowing the action', () => {
    expect(() => termService.isDeadlinePassed(term, 'registration')).toThrow(/Unknown deadline kind/);
  });
});

// Req 17: a term keeps its season while it has course offerings (they are only offered in their courses' seasons, and
// advising schedules check the term's season), but every other field may still change.
describe('PATCH /api/terms/:id when the term has course offerings', () => {
  const Course = require('../models/Course');
  const CourseOffering = require('../models/CourseOffering');
  let token;
  let winter;

  beforeEach(async () => {
    token = signToken(await createAdmin());
    winter = (await postTerm(token, validTerm())).body.data.term;
    const course = await Course.create({ code: 'CSEN 301', name: 'Data Structures and Algorithms', creditHours: 6, type: 'core', majors: [{ major: 'CS', semester: 3 }], seasons: ['Winter', 'Spring'] });
    await CourseOffering.create({ course: course._id, academicTerm: winter.id, eligibleGroups: [{ major: 'CS', semester: 3 }] });
  });

  it('refuses to change the season and leaves the term unchanged', async () => {
    expectRejected(
      await patchTerm(token, winter.id, { season: 'Spring' }),
      409,
      "Winter 2026/2027 has 1 course offering, so its season can't change. Delete it first, or create a new term instead.",
    );
    expect((await AcademicTerm.findById(winter.id)).season).toBe('Winter');
  });

  it('still allows its dates, deadlines and academic year to change', async () => {
    const res = await patchTerm(token, winter.id, { advisingDeadline: '2026-09-26T21:59:00.000Z', academicYear: '2027/2028' });

    expect(res.status).toBe(200);
    expect(res.body.data.term).toMatchObject({ season: 'Winter', academicYear: '2027/2028', advisingDeadline: '2026-09-26T21:59:00.000Z' });
  });

  it('allows the season to change again once the term has no offerings', async () => {
    await CourseOffering.deleteMany({});

    expect((await patchTerm(token, winter.id, { season: 'Spring' })).status).toBe(200);
  });
});
