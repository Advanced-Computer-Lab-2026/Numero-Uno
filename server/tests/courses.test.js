const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv(); // must run before the app/services read process.env

const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../app');
const User = require('../models/User');
const Course = require('../models/Course');
const AcademicTerm = require('../models/AcademicTerm');
const CourseOffering = require('../models/CourseOffering');
const StudentCourseRecord = require('../models/StudentCourseRecord');
const GraduationPlan = require('../models/GraduationPlan');
const ExtraHoursRequest = require('../models/ExtraHoursRequest');
const MandatoryCourseRemovalRequest = require('../models/MandatoryCourseRemovalRequest');
const ExitExamRequest = require('../models/ExitExamRequest');
const SlotChangeRequest = require('../models/SlotChangeRequest');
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

const patchCourse = (token, id, body) => {
  const req = withAuth(request(app).patch(`/api/courses/${id}`), token);
  return body === undefined ? req : req.send(body);
};

const deleteCourse = (token, id) => withAuth(request(app).delete(`/api/courses/${id}`), token);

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

  it.each(OTHER_ROLES)('rejects catalogue browsing by a %s', async (_name, user) => {
    await postCourse(token, validCourse());
    const other = await createUser({ ...user });

    const res = await listCourses(signToken(other));

    expect(res.status).toBe(403);
  });

  it('returns 401 without a token', async () => {
    expectRejected(await listCourses(undefined), 401);
  });
});

describe('PATCH /api/courses/:id', () => {
  let admin;
  let token;
  let intro; // CSEN 102, no prerequisites
  let programming; // CSEN 202, requires CSEN 102

  // Creates a course through the API and returns it as the API sent it back.
  const addCourse = async (overrides) => {
    const res = await postCourse(token, validCourse(overrides));
    expect(res.status).toBe(201);
    return res.body.data.course;
  };

  beforeEach(async () => {
    admin = await createAdmin();
    token = signToken(admin);
    intro = await addCourse();
    programming = await addCourse({
      code: 'CSEN 202',
      name: 'Introduction to Computer Programming',
      majors: [
        { major: 'CS', semester: 2 },
        { major: 'DMET', semester: 2 },
      ],
      seasons: ['Spring'],
      prerequisites: [intro.id],
    });
  });

  const stored = (id) => Course.findById(id).lean();

  describe('updating a course', () => {
    it('updates every field, returns 200 with the course, and keeps the original creator', async () => {
      const maths = await addCourse({ code: 'MATH 103', name: 'Maths', creditHours: 8 });
      const secondAdmin = await createAdmin({ fullName: 'Second Admin', email: 'admin2@guc.edu.eg' });
      const changes = {
        code: 'CSEN 203',
        name: 'Programming II',
        creditHours: 4,
        type: 'elective',
        majors: [{ major: 'CS', semester: 4 }],
        seasons: ['Spring', 'Summer'],
        prerequisites: [maths.id],
      };

      const res = await patchCourse(signToken(secondAdmin), programming.id, changes);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.course).toMatchObject({
        id: programming.id,
        code: 'CSEN 203',
        name: 'Programming II',
        creditHours: 4,
        type: 'elective',
        faculty: 'MET',
        majors: [{ major: 'CS', semester: 4 }],
        seasons: ['Spring', 'Summer'],
        prerequisites: [{ id: maths.id, code: 'MATH 103', name: 'Maths' }],
      });
      expect((await stored(programming.id)).createdBy.toString()).toBe(admin.id);
      expect(await Course.countDocuments()).toBe(3);
    });

    it('changes only the fields that are sent and returns the same shape as create', async () => {
      const res = await patchCourse(token, programming.id, { creditHours: 4 });

      expect(res.status).toBe(200);
      expect(res.body.data.course).toEqual({ ...programming, creditHours: 4, updatedAt: expect.any(String) });
      expect(JSON.stringify(res.body)).not.toContain('createdBy');
    });

    it('keeps the links of courses that require it when its code changes', async () => {
      const res = await patchCourse(token, intro.id, { code: 'csen 103' });

      expect(res.status).toBe(200);
      expect(res.body.data.course.code).toBe('CSEN 103');
      const list = await listCourses(token);
      const listed = list.body.data.courses.find((c) => c.id === programming.id);
      expect(listed.prerequisites).toEqual([{ id: intro.id, code: 'CSEN 103', name: 'Introduction to Computer Science' }]);
    });

    it('accepts the course\'s own current values (a course never conflicts with itself)', async () => {
      const res = await patchCourse(token, intro.id, { code: 'CSEN 102', name: intro.name });

      expect(res.status).toBe(200);
    });

    it('can remove every prerequisite', async () => {
      const res = await patchCourse(token, programming.id, { prerequisites: [] });

      expect(res.status).toBe(200);
      expect(res.body.data.course.prerequisites).toEqual([]);
      expect((await stored(programming.id)).prerequisites).toEqual([]);
    });

    it('ignores createdBy, _id, faculty and unknown fields', async () => {
      const other = await createAdmin({ fullName: 'Other Admin', email: 'admin3@guc.edu.eg' });

      const res = await patchCourse(token, intro.id, {
        name: 'Intro to CS',
        createdBy: other.id,
        _id: '64b000000000000000000001',
        faculty: 'Engineering',
        isArchived: true,
      });

      expect(res.status).toBe(200);
      expect(res.body.data.course).toMatchObject({ id: intro.id, name: 'Intro to CS', faculty: 'MET' });
      const doc = await stored(intro.id);
      expect(doc.createdBy.toString()).toBe(admin.id);
      expect(doc).not.toHaveProperty('isArchived');
    });
  });

  describe('rejected updates leave the course unchanged', () => {
    let before;

    beforeEach(async () => {
      before = await stored(programming.id);
    });

    afterEach(async () => {
      expect(await stored(programming.id)).toEqual(before);
    });

    it.each([
      ['an invalid code', { code: 'CS-202' }, /Course code must be/],
      ['a blank name', { name: '  ' }, 'Course name is required.'],
      ['credit hours of 0', { creditHours: 0 }, /Credit hours/],
      ['an unknown type', { type: 'lab' }, 'Course type must be core, elective or huma.'],
      ['no majors', { majors: [] }, 'Choose at least one major.'],
      ['a semester of 11', { majors: [{ major: 'CS', semester: 11 }] }, /Recommended semester for CS/],
      ['no seasons', { seasons: [] }, 'Choose at least one offering season.'],
      ['a cleared code', { code: null }, 'Course code is required.'],
    ])('returns 400 for %s', async (_name, changes, message) => {
      expectRejected(await patchCourse(token, programming.id, changes), 400, message);
    });

    it.each([
      ['no body', undefined],
      ['an empty object', {}],
      ['only unknown fields', { createdBy: 'someone', faculty: 'ENG', notes: 'x' }],
      ['an array', [validCourse()]],
    ])('returns 400 "Nothing to update." for %s', async (_name, body) => {
      expectRejected(await patchCourse(token, programming.id, body), 400, 'Nothing to update.');
    });

    it('returns 409 for a code another course already uses, in any case', async () => {
      expectRejected(await patchCourse(token, programming.id, { code: 'csen102' }), 409, 'CSEN 102 already exists.');
    });

    it('returns 400 when the course is listed as its own prerequisite', async () => {
      expectRejected(
        await patchCourse(token, programming.id, { prerequisites: [intro.id, programming.id] }),
        400,
        "A course can't be its own prerequisite.",
      );
    });

    it('returns 400 for a prerequisite that is not in the catalogue', async () => {
      expectRejected(
        await patchCourse(token, programming.id, { prerequisites: [new mongoose.Types.ObjectId().toString()] }),
        400,
        'One or more prerequisites are not in the catalogue.',
      );
    });

    it('returns 404 for a well-formed id that does not exist', async () => {
      expectRejected(
        await patchCourse(token, new mongoose.Types.ObjectId().toString(), { name: 'X' }),
        404,
        'Course not found.',
      );
    });

    it.each(['not-an-object-id', '123', 'zzzzzzzzzzzzzzzzzzzzzzzz'])(
      'returns 404 (not 500) for the malformed id "%s"',
      async (badId) => {
        expectRejected(await patchCourse(token, badId, { name: 'X' }), 404, 'Course not found.');
      },
    );

    describe('who may update a course', () => {
      it.each(OTHER_ROLES)('returns 403 for a %s', async (_name, user) => {
        const other = await createUser({ ...user });

        expectRejected(await patchCourse(signToken(other), programming.id, { creditHours: 4 }), 403);
      });

      it('returns 401 without a token', async () => {
        expectRejected(await patchCourse(undefined, programming.id, { creditHours: 4 }), 401);
      });

      it('returns 401 for a valid token whose admin account has been deactivated', async () => {
        await User.updateOne({ _id: admin._id }, { isActive: false });

        expectRejected(await patchCourse(token, programming.id, { creditHours: 4 }), 401);
      });
    });
  });

  describe('prerequisite cycles', () => {
    it('rejects a direct cycle: CSEN 102 cannot require CSEN 202, which requires CSEN 102', async () => {
      const before = await stored(intro.id);

      expectRejected(
        await patchCourse(token, intro.id, { prerequisites: [programming.id] }),
        400,
        "CSEN 202 can't be a prerequisite of CSEN 102, because CSEN 202 already requires CSEN 102.",
      );
      expect(await stored(intro.id)).toEqual(before);
    });

    it('rejects a cycle through a chain: CSEN 102 -> CSEN 301 -> CSEN 202 -> CSEN 102', async () => {
      const dataStructures = await addCourse({
        code: 'CSEN 301',
        name: 'Data Structures and Algorithms',
        prerequisites: [programming.id],
      });

      expectRejected(
        await patchCourse(token, intro.id, { prerequisites: [dataStructures.id] }),
        400,
        "CSEN 301 can't be a prerequisite of CSEN 102, because CSEN 301 already requires CSEN 102.",
      );
    });

    it('allows a prerequisite that shares an ancestor but forms no cycle', async () => {
      const dataStructures = await addCourse({ code: 'CSEN 301', name: 'Data Structures', prerequisites: [intro.id] });

      // CSEN 202 and CSEN 301 both require CSEN 102; CSEN 202 requiring CSEN 301 too is still a valid order.
      const res = await patchCourse(token, programming.id, { prerequisites: [intro.id, dataStructures.id] });

      expect(res.status).toBe(200);
      expect(res.body.data.course.prerequisites.map((p) => p.code)).toEqual(['CSEN 102', 'CSEN 301']);
    });
  });

  it('lets only one of two simultaneous renames claim the same code', async () => {
    const responses = await Promise.all([
      patchCourse(token, intro.id, { code: 'CSEN 999' }),
      patchCourse(token, programming.id, { code: 'CSEN 999' }),
    ]);

    expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await Course.countDocuments({ code: 'CSEN 999' })).toBe(1);
  });
});

describe('DELETE /api/courses/:id', () => {
  let admin;
  let token;
  let intro; // CSEN 102, required by CSEN 202 and CSEN 301
  let programming; // CSEN 202, requires CSEN 102
  let dataStructures; // CSEN 301, requires CSEN 102
  let maths; // MATH 103, required by nothing

  const addCourse = async (overrides) => {
    const res = await postCourse(token, validCourse(overrides));
    expect(res.status).toBe(201);
    return res.body.data.course;
  };

  beforeEach(async () => {
    admin = await createAdmin();
    token = signToken(admin);
    intro = await addCourse();
    programming = await addCourse({ code: 'CSEN 202', name: 'Introduction to Computer Programming', prerequisites: [intro.id] });
    dataStructures = await addCourse({ code: 'CSEN 301', name: 'Data Structures and Algorithms', prerequisites: [intro.id] });
    maths = await addCourse({ code: 'MATH 103', name: 'Maths', creditHours: 8 });
  });

  it('deletes a course no other course requires and responds with what was deleted', async () => {
    const res = await deleteCourse(token, maths.id);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: { course: { id: maths.id, code: 'MATH 103' } } });
    expect(await Course.findById(maths.id)).toBeNull();
    expect(await Course.countDocuments()).toBe(3);
  });

  it('leaves the deleted course out of the catalogue and frees its code', async () => {
    await deleteCourse(token, maths.id);

    const list = await listCourses(token);
    expect(list.body.data.courses.map((c) => c.code)).toEqual(['CSEN 102', 'CSEN 202', 'CSEN 301']);
    expect((await postCourse(token, validCourse({ code: 'MATH 103', name: 'Maths' }))).status).toBe(201);
  });

  it('returns 409 naming every course that requires it, and keeps it', async () => {
    expectRejected(
      await deleteCourse(token, intro.id),
      409,
      'CSEN 102 is a prerequisite of CSEN 202 and CSEN 301. Remove it from those courses first.',
    );
    expect(await Course.findById(intro.id)).not.toBeNull();
  });

  it('can delete a course once the courses that required it no longer do', async () => {
    await patchCourse(token, programming.id, { prerequisites: [] });
    expectRejected(
      await deleteCourse(token, intro.id),
      409,
      'CSEN 102 is a prerequisite of CSEN 301. Remove it from that course first.',
    );

    await patchCourse(token, dataStructures.id, { prerequisites: [] });
    const res = await deleteCourse(token, intro.id);

    expect(res.status).toBe(200);
    expect(await Course.findById(intro.id)).toBeNull();
  });

  it('can delete a course that has prerequisites itself; they stay', async () => {
    const res = await deleteCourse(token, programming.id);

    expect(res.status).toBe(200);
    expect(await Course.findById(intro.id)).not.toBeNull();
  });

  describe('a course that is offered in a term', () => {
    const day = (value) => new Date(`${value}T00:00:00.000Z`);
    // Created straight through the model: deleting a course only needs the term and the offering to exist.
    const createTerm = (season, [termStart, teachingStart, teachingEnd, termEnd]) =>
      AcademicTerm.create({
        season,
        academicYear: '2026/2027',
        termStart: day(termStart),
        teachingStart: day(teachingStart),
        teachingEnd: day(teachingEnd),
        termEnd: day(termEnd),
        advisingDeadline: day(teachingStart),
        swapDeadline: day(teachingStart),
      });
    const offer = (course, term) =>
      CourseOffering.create({ course: course.id, academicTerm: term._id, eligibleGroups: [{ major: 'CS', semester: 1 }] });

    let winter;
    let spring;

    beforeEach(async () => {
      winter = await createTerm('Winter', ['2026-09-20', '2026-09-27', '2027-01-07', '2027-01-31']);
      spring = await createTerm('Spring', ['2027-02-07', '2027-02-14', '2027-05-27', '2027-06-30']);
    });

    it('returns 409 naming the term, and keeps the course and its offering', async () => {
      const offering = await offer(maths, winter);

      expectRejected(
        await deleteCourse(token, maths.id),
        409,
        'MATH 103 is offered in Winter 2026/2027. Delete that offering first.',
      );
      expect(await Course.findById(maths.id)).not.toBeNull();
      expect(await CourseOffering.findById(offering._id)).not.toBeNull();
    });

    it('names every term it is offered in, earliest first', async () => {
      await offer(maths, spring);
      await offer(maths, winter);

      expectRejected(
        await deleteCourse(token, maths.id),
        409,
        'MATH 103 is offered in Winter 2026/2027 and Spring 2026/2027. Delete those offerings first.',
      );
    });

    it('can delete the course once its offerings are deleted', async () => {
      const offering = await offer(maths, winter);
      await CourseOffering.deleteOne({ _id: offering._id });

      expect((await deleteCourse(token, maths.id)).status).toBe(200);
      expect(await Course.findById(maths.id)).toBeNull();
    });

    it("isn't blocked by other courses' offerings", async () => {
      await offer(programming, winter);

      expect((await deleteCourse(token, maths.id)).status).toBe(200);
      expect(await CourseOffering.countDocuments()).toBe(1);
    });
  });

  describe('a course that student data uses', () => {
    const id = () => new mongoose.Types.ObjectId();
    const slotSnapshot = () => ({ slotId: id(), groupNumber: 1, day: 'Sunday', startTime: '08:30', endTime: '10:00', room: 'H1' });
    const record = (course, status) =>
      StudentCourseRecord.create({
        student: id(),
        course: course.id,
        academicTerm: id(),
        status,
        grade: status === 'failed' ? '5.0' : '2.0',
      });
    const plan = (course) =>
      GraduationPlan.create({
        student: id(),
        createdBy: id(),
        terms: [{ season: 'Winter', academicYear: '2026/2027', courses: [course.id] }],
      });

    const USES = [
      ['student course records', (course) => record(course, 'completed')],
      ['graduation plans', plan],
      [
        'extra-hours requests',
        (course) =>
          ExtraHoursRequest.create({
            student: id(),
            advisor: id(),
            academicTerm: id(),
            courses: [{ course: course.id, code: course.code, name: course.name, hours: 8, repeated: false }],
            allowance: 34,
            baseHours: 30,
            graduatingWithinYear: false,
          }),
      ],
      [
        'mandatory-course removal requests',
        (course) =>
          MandatoryCourseRemovalRequest.create({ student: id(), course: course.id, advisor: id(), reason: 'Deferral' }),
      ],
      [
        'exit-exam requests',
        (course) =>
          ExitExamRequest.create({ student: id(), course: course.id, reason: 'Not offered', requestedBy: id() }),
      ],
      [
        'slot-change requests',
        (course) =>
          SlotChangeRequest.create({
            student: id(),
            draft: id(),
            academicTerm: id(),
            course: course.id,
            offering: id(),
            componentType: 'lecture',
            currentSlot: slotSnapshot(),
          }),
      ],
    ];

    it.each(USES)('returns 409 while it is used in %s, and keeps it', async (name, use) => {
      await use(maths);

      expectRejected(
        await deleteCourse(token, maths.id),
        409,
        `MATH 103 can't be deleted because it is used in ${name}.`,
      );
      expect(await Course.findById(maths.id)).not.toBeNull();
    });

    it.each(['completed', 'current', 'failed', 'unattended'])('keeps a course with a %s record', async (status) => {
      const saved = await record(maths, status);

      expect((await deleteCourse(token, maths.id)).status).toBe(409);
      const kept = await StudentCourseRecord.findById(saved._id).populate('course');
      expect(kept.course.code).toBe('MATH 103');
    });

    it('names every kind of data that uses it', async () => {
      await record(maths, 'failed');
      await plan(maths);

      expectRejected(
        await deleteCourse(token, maths.id),
        409,
        "MATH 103 can't be deleted because it is used in student course records and graduation plans.",
      );
    });

    it("isn't blocked by other courses' data", async () => {
      await record(programming, 'completed');
      await plan(programming);

      expect((await deleteCourse(token, maths.id)).status).toBe(200);
    });
  });

  it('returns 404 for a course that was already deleted', async () => {
    await deleteCourse(token, maths.id);

    expectRejected(await deleteCourse(token, maths.id), 404, 'Course not found.');
  });

  it('returns 404 for a well-formed id that does not exist', async () => {
    expectRejected(await deleteCourse(token, new mongoose.Types.ObjectId().toString()), 404, 'Course not found.');
    expect(await Course.countDocuments()).toBe(4);
  });

  it.each(['not-an-object-id', '123', 'zzzzzzzzzzzzzzzzzzzzzzzz'])(
    'returns 404 (not 500) for the malformed id "%s"',
    async (badId) => {
      expectRejected(await deleteCourse(token, badId), 404, 'Course not found.');
    },
  );

  describe('who may delete a course', () => {
    afterEach(async () => {
      expect(await Course.findById(maths.id)).not.toBeNull();
    });

    it.each(OTHER_ROLES)('returns 403 for a %s', async (_name, user) => {
      const other = await createUser({ ...user });

      expectRejected(await deleteCourse(signToken(other), maths.id), 403);
    });

    it('returns 401 without a token', async () => {
      expectRejected(await deleteCourse(undefined, maths.id), 401);
    });

    it('returns 401 for a valid token whose admin account has been deactivated', async () => {
      await User.updateOne({ _id: admin._id }, { isActive: false });

      expectRejected(await deleteCourse(token, maths.id), 401);
    });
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

// Req 20: an update may not take a course away from an offering or an advising schedule that uses it, in a term that
// hasn't ended. The scene: Winter 2026/2027 offers CSEN 401 and CSEN 403 (CS semester 4), and Ahmed Hassan (CS
// semester 4) has both in his unprocessed advising schedule.
describe('PATCH /api/courses/:id: offerings and advising schedules that use the course', () => {
  const { makeScene } = require('./helpers/advisingScheduleScene');
  const AdvisingDraft = require('../models/AdvisingDraft');
  let scene;
  let token;
  const patchAs = (id, body) => patchCourse(token, id, body);

  beforeEach(async () => {
    scene = await makeScene();
    token = signToken(scene.admin);
  });

  it('refuses to remove a season the course is offered in, and keeps the course', async () => {
    expectRejected(
      await patchAs(scene.csen401.id, { seasons: ['Spring'] }),
      409,
      "CSEN 401 is offered in Winter 2026/2027, so Winter can't be removed from its offering seasons. Delete that offering first.",
    );
    expect((await Course.findById(scene.csen401._id)).seasons).toEqual(['Winter']);
  });

  it('allows adding a season and removing one the course is not offered in', async () => {
    expect((await patchAs(scene.csen401.id, { seasons: ['Winter', 'Spring'] })).status).toBe(200);
    expect((await patchAs(scene.csen401.id, { seasons: ['Winter'] })).status).toBe(200);
  });

  it('ignores offerings and schedules in terms that have ended', async () => {
    await AcademicTerm.updateOne(
      { _id: scene.term._id },
      { $set: { termStart: new Date('2025-10-01'), teachingStart: new Date('2025-10-05'), teachingEnd: new Date('2026-01-20'), termEnd: new Date('2026-01-31') } },
    );

    expect((await patchAs(scene.csen401.id, { seasons: ['Spring'] })).status).toBe(200);
    expect((await patchAs(scene.csen403.id, { majors: [{ major: 'CS', semester: 6 }] })).status).toBe(200);
  });

  it("refuses a semester after the student's when their unprocessed schedule has the course", async () => {
    expectRejected(
      await patchAs(scene.csen401.id, { majors: [{ major: 'CS', semester: 5 }] }),
      409,
      'CSEN 401 is in the advising schedule of Ahmed Hassan, who would no longer be eligible for it. Keep its majors, ' +
        'semesters and prerequisites, or remove it from that schedule first.',
    );
    expect((await Course.findById(scene.csen401._id)).majors.map(({ major, semester }) => ({ major, semester }))).toEqual([
      { major: 'CS', semester: 4 },
    ]);
  });

  it('refuses a new prerequisite the student has not completed, and a major the student is not in', async () => {
    const intro = await Course.create({ code: 'CSEN 202', name: 'Introduction to Computer Programming', creditHours: 6, type: 'core', majors: [{ major: 'CS', semester: 2 }], seasons: ['Spring'] });

    expectRejected(await patchAs(scene.csen403.id, { prerequisites: [intro.id] }), 409, /CSEN 403 is in the advising schedule of Ahmed Hassan/);
    expectRejected(await patchAs(scene.csen403.id, { majors: [{ major: 'DMET', semester: 4 }] }), 409, /CSEN 403 is in the advising schedule/);
  });

  it('allows changes that keep the student eligible, and any change once the schedule is processed', async () => {
    expect((await patchAs(scene.csen401.id, { majors: [{ major: 'CS', semester: 3 }, { major: 'DMET', semester: 4 }] })).status).toBe(200);

    await AdvisingDraft.updateOne({ _id: scene.draft._id }, { $set: { status: 'Processed' } });
    expect((await patchAs(scene.csen401.id, { majors: [{ major: 'CS', semester: 6 }] })).status).toBe(200);
  });

  it('does not count a student who was not eligible before the change', async () => {
    await User.updateOne({ _id: scene.student._id }, { $set: { currentSemester: 2 } });

    expect((await patchAs(scene.csen401.id, { majors: [{ major: 'CS', semester: 5 }] })).status).toBe(200);
  });
});
