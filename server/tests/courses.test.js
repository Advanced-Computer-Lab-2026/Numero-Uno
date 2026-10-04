const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv(); // must run before the app/services read process.env

const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../app');
const User = require('../models/User');
const Course = require('../models/Course');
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

// CSEN 102 from the curriculum sheet (semester 1 for both majors, taught in Winter).
const validCourse = (overrides = {}) => ({
  code: 'CSEN 102',
  name: 'Introduction to Computer Science',
  creditHours: 6,
  type: 'core',
  majors: [
    { major: 'CS', semester: 1 },
    { major: 'DMET', semester: 1 },
  ],
  seasons: ['Winter'],
  prerequisites: [],
  ...overrides,
});

const withAuth = (req, token) => (token ? req.set('Authorization', `Bearer ${token}`) : req);

const postCourse = (token, body) => {
  const req = withAuth(request(app).post('/api/courses'), token);
  return body === undefined ? req : req.send(body);
};

const listCourses = (token) => withAuth(request(app).get('/api/courses'), token);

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

describe('POST /api/courses', () => {
  let admin;
  let token;

  beforeEach(async () => {
    admin = await createAdmin();
    token = signToken(admin);
  });

  // Creates a course through the API and returns it as the API sent it back.
  const addCourse = async (overrides) => {
    const res = await postCourse(token, validCourse(overrides));
    expect(res.status).toBe(201);
    return res.body.data.course;
  };

  describe('creating a course', () => {
    it('creates the course, returns 201 with it, and stores it with the admin as creator', async () => {
      const res = await postCourse(token, validCourse());

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.course).toMatchObject({
        code: 'CSEN 102',
        name: 'Introduction to Computer Science',
        creditHours: 6,
        type: 'core',
        faculty: 'MET',
        majors: [
          { major: 'CS', semester: 1 },
          { major: 'DMET', semester: 1 },
        ],
        seasons: ['Winter'],
        prerequisites: [],
      });

      const stored = await Course.find();
      expect(stored).toHaveLength(1);
      expect(stored[0].id).toBe(res.body.data.course.id);
      expect(stored[0].createdBy.toString()).toBe(admin.id);
    });

    it('returns exactly the course fields and nothing internal', async () => {
      const res = await postCourse(token, validCourse());

      expect(Object.keys(res.body.data.course).sort()).toEqual([
        'code',
        'createdAt',
        'creditHours',
        'faculty',
        'id',
        'majors',
        'name',
        'prerequisites',
        'seasons',
        'type',
        'updatedAt',
      ]);
      const raw = JSON.stringify(res.body);
      expect(raw).not.toContain('createdBy');
      expect(raw).not.toContain('"_id"');
      expect(raw).not.toContain('"__v"');
      expect(raw).not.toContain(admin.id);
    });

    it('keeps a different recommended semester per major (DMET 502: DMET 5, CS 7)', async () => {
      const course = await addCourse({
        code: 'DMET 502',
        name: 'Computer Graphics',
        majors: [
          { major: 'DMET', semester: 5 },
          { major: 'CS', semester: 7 },
        ],
      });

      // Always returned in the same order (CS first), whatever order they were sent in.
      expect(course.majors).toEqual([
        { major: 'CS', semester: 7 },
        { major: 'DMET', semester: 5 },
      ]);
    });

    it('links prerequisites and returns their code and name', async () => {
      const intro = await addCourse();
      const programming = await addCourse({
        code: 'CSEN 202',
        name: 'Introduction to Computer Programming',
        prerequisites: [intro.id],
      });

      const res = await postCourse(
        token,
        validCourse({
          code: 'CSEN 301',
          name: 'Data Structures and Algorithms',
          prerequisites: [programming.id, intro.id, intro.id], // repeated id counts once
        }),
      );

      expect(res.status).toBe(201);
      expect(res.body.data.course.prerequisites).toEqual([
        { id: intro.id, code: 'CSEN 102', name: 'Introduction to Computer Science' },
        { id: programming.id, code: 'CSEN 202', name: 'Introduction to Computer Programming' },
      ]);
      const stored = await Course.findById(res.body.data.course.id);
      expect(stored.prerequisites.map(String).sort()).toEqual([intro.id, programming.id].sort());
    });

    it.each([
      ['csen102', 'CSEN 102'],
      ['  csen   102 ', 'CSEN 102'],
      ['dmet 1001', 'DMET 1001'],
      [' CHEMp  102 ', 'CHEMp 102'],
      ['PHYSt 301', 'PHYSt 301'],
    ])('normalizes the code %j to %j', async (code, expected) => {
      expect((await addCourse({ code })).code).toBe(expected);
    });

    it('treats a practical and a theory part as two different courses (CHEMp 102, CHEMt 102)', async () => {
      await addCourse({ code: 'CHEMp 102', name: 'Chemistry', creditHours: 2 });
      await addCourse({ code: 'CHEMt 102', name: 'Chemistry', creditHours: 4 });

      expect(await Course.countDocuments()).toBe(2);
    });

    it('accepts an elective and a humanities course, and a course taught in several seasons', async () => {
      const elective = await addCourse({ code: 'CSEN 911', name: 'Elective I', type: 'elective', seasons: ['Spring', 'Winter'] });
      const huma = await addCourse({ code: 'HUMA 1001', name: 'Project Management', type: 'huma', seasons: ['Summer'] });

      expect(elective).toMatchObject({ type: 'elective', seasons: ['Winter', 'Spring'] }); // fixed season order
      expect(huma).toMatchObject({ type: 'huma', seasons: ['Summer'] });
    });

    it('counts a season sent twice once', async () => {
      expect((await addCourse({ seasons: ['Winter', 'Winter'] })).seasons).toEqual(['Winter']);
    });

    it('ignores createdBy, _id, faculty and unknown fields in the body', async () => {
      const other = await createAdmin({ fullName: 'Other Admin', email: 'admin2@guc.edu.eg' });
      const forcedId = '64b000000000000000000001';

      const res = await postCourse(
        token,
        validCourse({ createdBy: other.id, _id: forcedId, faculty: 'Engineering', isArchived: true }),
      );

      expect(res.status).toBe(201);
      expect(res.body.data.course.faculty).toBe('MET');
      const stored = await Course.findById(res.body.data.course.id).lean();
      expect(stored._id.toString()).not.toBe(forcedId);
      expect(stored.createdBy.toString()).toBe(admin.id);
      expect(stored).not.toHaveProperty('isArchived');
    });

    it('accepts a missing prerequisites list as none', async () => {
      const body = validCourse();
      delete body.prerequisites;

      const res = await postCourse(token, body);

      expect(res.status).toBe(201);
      expect(res.body.data.course.prerequisites).toEqual([]);
    });
  });

  describe('rejected courses are not stored', () => {
    afterEach(async () => {
      expect(await Course.countDocuments()).toBe(0);
    });

    it.each([
      ['code', 'Course code is required.'],
      ['name', 'Course name is required.'],
      ['creditHours', 'Credit hours are required.'],
      ['type', 'Course type is required.'],
      ['majors', 'Choose at least one major.'],
      ['seasons', 'Choose at least one offering season.'],
    ])('returns 400 when %s is missing', async (field, message) => {
      const body = validCourse();
      delete body[field];

      expectRejected(await postCourse(token, body), 400, message);
    });

    it.each(['CSEN', '102', 'CS-102', 'CSEN 10', 'CSEN 12345', 'C 102', 'ABCDEF 102', 102])(
      'returns 400 for the code %j',
      async (code) => {
        expectRejected(await postCourse(token, validCourse({ code })), 400, /Course code must be/);
      },
    );

    it('returns 400 for a blank name and for a name over 100 characters', async () => {
      expectRejected(await postCourse(token, validCourse({ name: '   ' })), 400, 'Course name is required.');
      expectRejected(
        await postCourse(token, validCourse({ name: 'x'.repeat(101) })),
        400,
        'Course name must be at most 100 characters.',
      );
    });

    it.each([0, 21, 2.5, -4, '6', null])('returns 400 for credit hours %j', async (creditHours) => {
      expectRejected(await postCourse(token, validCourse({ creditHours })), 400, /Credit hours/);
    });

    it.each(['lab', 'Core', 'humanities'])('returns 400 for the type %j', async (type) => {
      expectRejected(await postCourse(token, validCourse({ type })), 400, 'Course type must be core, elective or huma.');
    });

    it.each([
      ['no majors', [], 'Choose at least one major.'],
      ['an unknown major', [{ major: 'CE', semester: 1 }], 'Major must be CS or DMET.'],
      ['a major that is not an object', ['CS'], 'Major must be CS or DMET.'],
      [
        'the same major twice',
        [
          { major: 'CS', semester: 1 },
          { major: 'CS', semester: 2 },
        ],
        'CS is listed more than once.',
      ],
      ['semester 0', [{ major: 'CS', semester: 0 }], /Recommended semester for CS/],
      ['semester 11', [{ major: 'DMET', semester: 11 }], /Recommended semester for DMET/],
      ['semester 2.5', [{ major: 'CS', semester: 2.5 }], /Recommended semester for CS/],
      ['a missing semester', [{ major: 'CS' }], /Recommended semester for CS/],
      ['majors that are not a list', 'CS', 'Choose at least one major.'],
    ])('returns 400 for %s', async (_name, majors, message) => {
      expectRejected(await postCourse(token, validCourse({ majors })), 400, message);
    });

    it.each([
      ['no seasons', [], 'Choose at least one offering season.'],
      ['an unknown season', ['Fall'], 'Offering seasons must be Winter, Spring or Summer.'],
      ['a season in the wrong case', ['winter'], 'Offering seasons must be Winter, Spring or Summer.'],
      ['seasons that are not a list', 'Winter', 'Choose at least one offering season.'],
    ])('returns 400 for %s', async (_name, seasons, message) => {
      expectRejected(await postCourse(token, validCourse({ seasons })), 400, message);
    });

    it.each([
      ['not a list', 'CSEN 102', 'Prerequisites must be a list of courses.'],
      ['a malformed id', ['123'], 'One or more prerequisites are not in the catalogue.'],
      ['a course code instead of an id', ['CSEN 102'], 'One or more prerequisites are not in the catalogue.'],
      ['an id that is not in the catalogue', [new mongoose.Types.ObjectId().toString()], 'One or more prerequisites are not in the catalogue.'],
      [
        'more than 10',
        Array.from({ length: 11 }, () => new mongoose.Types.ObjectId().toString()),
        'A course can have at most 10 prerequisites.',
      ],
    ])('returns 400 for prerequisites that are %s', async (_name, prerequisites, message) => {
      expectRejected(await postCourse(token, validCourse({ prerequisites })), 400, message);
    });

    it.each([
      ['no body at all', undefined],
      ['an array', [validCourse()]],
    ])('returns 400 (not 500) for %s', async (_name, body) => {
      expectRejected(await postCourse(token, body), 400, 'Course code is required.');
    });

    describe('who may create a course', () => {
      it.each(OTHER_ROLES)('returns 403 for a %s', async (_name, user) => {
        const other = await createUser({ ...user });

        expectRejected(await postCourse(signToken(other), validCourse()), 403);
      });

      it('returns 401 without a token', async () => {
        expectRejected(await postCourse(undefined, validCourse()), 401);
      });

      it('returns 401 for a garbage token', async () => {
        expectRejected(await postCourse('this.is.not-a-jwt', validCourse()), 401);
      });

      it('returns 401 for a valid token whose admin account has been deactivated', async () => {
        await User.updateOne({ _id: admin._id }, { isActive: false });

        expectRejected(await postCourse(token, validCourse()), 401);
      });
    });
  });

  describe('duplicate codes', () => {
    beforeEach(async () => {
      await addCourse();
    });

    it.each(['CSEN 102', 'csen 102', 'CSEN102', ' Csen  102 '])(
      'returns 409 for %j when CSEN 102 already exists',
      async (code) => {
        expectRejected(await postCourse(token, validCourse({ code, name: 'Another' })), 409, 'CSEN 102 already exists.');
        expect(await Course.countDocuments()).toBe(1);
      },
    );

    it('compares codes ignoring case and names the stored course (chemp 102 vs CHEMp 102)', async () => {
      await addCourse({ code: 'CHEMp 102', name: 'Chemistry', creditHours: 2 });

      expectRejected(
        await postCourse(token, validCourse({ code: 'chemp 102', name: 'Chemistry again' })),
        409,
        'CHEMp 102 already exists.',
      );
      expect(await Course.countDocuments({ name: 'Chemistry again' })).toBe(0);
    });
  });

  it('creates only one course when the same code is submitted twice at the same moment', async () => {
    const responses = await Promise.all([postCourse(token, validCourse()), postCourse(token, validCourse())]);

    expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await Course.countDocuments()).toBe(1);
  });
});

describe('GET /api/courses', () => {
  let token;

  beforeEach(async () => {
    token = signToken(await createAdmin());
  });

  it('lists the catalogue by code, numbers compared as numbers, with prerequisites filled in', async () => {
    const intro = (await postCourse(token, validCourse())).body.data.course;
    await postCourse(token, validCourse({ code: 'CSEN 1001', name: 'Computer and Network Security', majors: [{ major: 'CS', semester: 10 }] }));
    await postCourse(token, validCourse({ code: 'CSEN 202', name: 'Introduction to Computer Programming', prerequisites: [intro.id] }));
    await postCourse(token, validCourse({ code: 'AS 102', name: 'English for Academic Purposes', creditHours: 2 }));

    const res = await listCourses(token);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.courses.map((c) => c.code)).toEqual(['AS 102', 'CSEN 102', 'CSEN 202', 'CSEN 1001']);
    expect(res.body.data.courses[2].prerequisites).toEqual([
      { id: intro.id, code: 'CSEN 102', name: 'Introduction to Computer Science' },
    ]);
    expect(JSON.stringify(res.body)).not.toContain('createdBy');
  });

  it('returns an empty list when the catalogue is empty', async () => {
    const res = await listCourses(token);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ courses: [] });
  });

  it.each(OTHER_ROLES)('is readable by a %s too', async (_name, user) => {
    await postCourse(token, validCourse());
    const other = await createUser({ ...user });

    const res = await listCourses(signToken(other));

    expect(res.status).toBe(200);
    expect(res.body.data.courses).toHaveLength(1);
  });

  it('returns 401 without a token', async () => {
    expectRejected(await listCourses(undefined), 401);
  });
});

describe('Course model', () => {
  it('rejects a course with no majors or no seasons even when courseService is bypassed', async () => {
    const course = new Course({ code: 'CSEN 102', name: 'Intro', creditHours: 6, type: 'core', majors: [], seasons: [] });

    await expect(course.save()).rejects.toThrow(/at least one major/);
    expect(await Course.countDocuments()).toBe(0);
  });

  it('defaults the faculty to MET', async () => {
    const course = await Course.create({
      code: 'CSEN 102',
      name: 'Intro',
      creditHours: 6,
      type: 'core',
      majors: [{ major: 'CS', semester: 1 }],
      seasons: ['Winter'],
    });

    expect(course.faculty).toBe('MET');
  });
});
