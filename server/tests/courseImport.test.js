const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv(); // must run before the app/services read process.env

const fs = require('fs');
const path = require('path');
const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../app');
const User = require('../models/User');
const Course = require('../models/Course');
const { ROLES } = require('../constants/roles');
const { signToken } = require('../services/tokenService');

const PASSWORD = 'Correct-Horse-1';
const CURRICULUM = fs.readFileSync(path.join(__dirname, '..', 'data', 'met-curriculum.csv'), 'utf8');
const CURRICULUM_ROWS = CURRICULUM.trim().split('\n').length - 1;
const ELECTIVES = fs.readFileSync(path.join(__dirname, '..', 'data', 'met-electives.csv'), 'utf8');

const HEADER = 'code,name,credit hours,type,major,recommended semester,offering season,prerequisites';
const csvOf = (...rows) => [HEADER, ...rows].join('\n');

const createUser = (overrides = {}) =>
  User.create({
    fullName: 'Test Admin',
    email: 'admin1@guc.edu.eg',
    password: PASSWORD,
    role: ROLES.ADMINISTRATOR,
    ...overrides,
  });

const OTHER_ROLES = [
  ['coordinator', { fullName: 'Test Coordinator', email: 'coord1@guc.edu.eg', role: ROLES.COORDINATOR }],
  ['advisor', { fullName: 'Test Advisor', email: 'advisor1@guc.edu.eg', role: ROLES.ADVISOR }],
  [
    'advising student',
    { fullName: 'Test Student', email: 'stu1@student.guc.edu.eg', role: ROLES.ADVISING_STUDENT, studentId: '58-1001' },
  ],
];

const withAuth = (req, token) => (token ? req.set('Authorization', `Bearer ${token}`) : req);
const postImport = (token, body) => {
  const req = withAuth(request(app).post('/api/courses/import'), token);
  return body === undefined ? req : req.send(body);
};

const stored = async () => (await Course.find().lean()).sort((a, b) => a.code.localeCompare(b.code));
const storedCodes = async () => (await stored()).map((c) => c.code);

beforeAll(connect);
beforeEach(clear);
afterAll(async () => {
  await clear();
  await disconnect();
});

describe('POST /api/courses/import', () => {
  let admin;
  let token;

  beforeEach(async () => {
    admin = await createUser();
    token = signToken(admin);
  });

  // Imports and returns the report, expecting it to succeed.
  const importOk = async (csv) => {
    const res = await postImport(token, { csv });
    expect(res.status).toBe(200);
    expect(res.body.data.report.errors).toEqual([]);
    expect(res.body.data.report.imported).toBe(true);
    return res.body.data.report;
  };

  // Imports, expecting the report to list problems and nothing to be written; returns the errors.
  const importRejected = async (csv) => {
    const before = await stored();
    const res = await postImport(token, { csv });
    expect(res.status).toBe(200);
    expect(res.body.data.report.imported).toBe(false);
    expect(res.body.data.report.errors.length).toBeGreaterThan(0);
    expect(await stored()).toEqual(before);
    return res.body.data.report.errors;
  };

  describe('importing', () => {
    it('creates the courses in the file and reports them', async () => {
      const report = await importOk(
        csvOf(
          'CSEN 102,Introduction to Computer Science,6,core,CS;DMET,1,Winter,',
          'CSEN 202,Introduction to Computer Programming,6,core,CS;DMET,2,Spring,CSEN 102',
        ),
      );

      expect(report).toEqual({
        imported: true,
        rowCount: 2,
        newCourses: ['CSEN 102', 'CSEN 202'],
        updatedCourses: [],
        errors: [],
      });
      const [intro, programming] = await stored();
      expect(intro).toMatchObject({
        code: 'CSEN 102',
        name: 'Introduction to Computer Science',
        creditHours: 6,
        type: 'core',
        faculty: 'MET',
        seasons: ['Winter'],
        prerequisites: [],
      });
      expect(intro.majors).toEqual([
        { major: 'CS', semester: 1 },
        { major: 'DMET', semester: 1 },
      ]);
      expect(intro.createdBy.toString()).toBe(admin.id);
      expect(programming.prerequisites.map(String)).toEqual([intro._id.toString()]);
    });

    it('updates a course whose code is already in the catalogue, keeping its stored spelling and creator', async () => {
      await importOk(csvOf('CHEMp 102,Chemistry,2,core,CS;DMET,1,Winter,'));
      const otherAdmin = await createUser({ fullName: 'Other Admin', email: 'admin2@guc.edu.eg' });

      const res = await postImport(signToken(otherAdmin), {
        csv: csvOf('chemp102,Chemistry (practical),2,core,CS,2,Spring,'),
      });

      expect(res.body.data.report).toMatchObject({ imported: true, newCourses: [], updatedCourses: ['CHEMp 102'] });
      const [course] = await stored();
      expect(await Course.countDocuments()).toBe(1);
      expect(course).toMatchObject({ code: 'CHEMp 102', name: 'Chemistry (practical)', seasons: ['Spring'] });
      expect(course.majors).toEqual([{ major: 'CS', semester: 2 }]);
      expect(course.createdBy.toString()).toBe(admin.id);
    });

    it('resolves prerequisites that point to rows further down the file', async () => {
      await importOk(
        csvOf(
          'CSEN 301,Data Structures and Algorithms,6,core,CS;DMET,3,Winter,CSEN 102;CSEN 202',
          'CSEN 202,Introduction to Computer Programming,6,core,CS;DMET,2,Spring,CSEN 102',
          'CSEN 102,Introduction to Computer Science,6,core,CS;DMET,1,Winter,',
        ),
      );

      const byCode = Object.fromEntries((await stored()).map((c) => [c.code, c]));
      expect(byCode['CSEN 301'].prerequisites.map(String).sort()).toEqual(
        [byCode['CSEN 102']._id.toString(), byCode['CSEN 202']._id.toString()].sort(),
      );
    });

    it('links prerequisites to courses already in the catalogue', async () => {
      await importOk(csvOf('MATH 103,Maths,8,core,CS;DMET,1,Winter,'));

      await importOk(csvOf('MATH 203,Mathematics I,8,core,CS;DMET,2,Spring,math103'));

      const byCode = Object.fromEntries((await stored()).map((c) => [c.code, c]));
      expect(byCode['MATH 203'].prerequisites.map(String)).toEqual([byCode['MATH 103']._id.toString()]);
    });

    it('reads a semester per major, loose spellings, a quoted name and lists in any case', async () => {
      await importOk(
        csvOf(
          'CSEN 202,Introduction to Computer Programming,6,core,CS;DMET,2,Spring,',
          'CSEN 301,Data Structures,6,core,CS;DMET,3,Winter,',
          ' dmet502 ,"Computer Graphics, Animation",6,CORE,dmet; cs,DMET:5; CS:7,winter;SPRING,csen 202; CSEN301',
        ),
      );

      const graphics = (await stored()).find((c) => c.code === 'DMET 502');
      expect(graphics).toMatchObject({ name: 'Computer Graphics, Animation', type: 'core', seasons: ['Winter', 'Spring'] });
      expect(graphics.majors).toEqual([
        { major: 'DMET', semester: 5 },
        { major: 'CS', semester: 7 },
      ]);
      expect(graphics.prerequisites).toHaveLength(2);
    });

    it('accepts header spellings in any case, an optional MET faculty column, and ignores unknown columns', async () => {
      const csv = [
        'Course Code, Course Name ,Credits,Course Type,Faculty/Major,Semester,Seasons,Prerequisite,Faculty,Notes',
        'CSEN 911,Advanced Topics in AI,4,Elective,MET/CS,9,Winter;Spring,,MET,taught by guests',
      ].join('\r\n');

      await importOk(csv);

      const [course] = await stored();
      expect(course).toMatchObject({ code: 'CSEN 911', type: 'elective', faculty: 'MET' });
      expect(course.majors).toEqual([{ major: 'CS', semester: 9 }]);
    });

    it('leaves courses that are not in the file untouched', async () => {
      await importOk(csvOf('MATH 103,Maths,8,core,CS;DMET,1,Winter,'));
      const before = (await stored())[0];

      await importOk(csvOf('CSEN 102,Introduction to Computer Science,6,core,CS;DMET,1,Winter,'));

      const maths = (await stored()).find((c) => c.code === 'MATH 103');
      expect(maths).toEqual(before);
    });

    it('updates instead of duplicating when the same file is imported twice', async () => {
      const csv = csvOf('CSEN 102,Introduction to Computer Science,6,core,CS;DMET,1,Winter,');
      await importOk(csv);

      const second = await importOk(csv);

      expect(second).toMatchObject({ newCourses: [], updatedCourses: ['CSEN 102'] });
      expect(await Course.countDocuments()).toBe(1);
    });

    it('accepts a file larger than the 10 KB limit of the other routes', async () => {
      const rows = Array.from({ length: 300 }, (_, i) => `TEST ${1000 + i},Course number ${i} with a longer name,4,core,CS,5,Winter,`);
      const csv = csvOf(...rows);
      expect(csv.length).toBeGreaterThan(10 * 1024);

      const res = await postImport(token, { csv, dryRun: true });

      expect(res.status).toBe(200);
      expect(res.body.data.report).toMatchObject({ rowCount: 300, errors: [] });
    });
  });

  describe('when the catalogue changes while the courses are being written', () => {
    const CHANGED = { success: false, error: 'The catalogue changed while importing. Check the file again.' };
    const FILE = csvOf(
      'CSEN 102,Introduction to Computer Science,6,core,CS;DMET,1,Winter;Spring,',
      'CSEN 202,Introduction to Computer Programming,6,core,CS;DMET,2,Spring,CSEN 102',
    );

    // Runs `change` right before the import writes, outside its transaction, as another admin would.
    const changeJustBeforeWriting = (change) => {
      const bulkSave = Course.bulkSave.bind(Course);
      jest.spyOn(Course, 'bulkSave').mockImplementationOnce(async (docs, options) => {
        await change();
        return bulkSave(docs, options);
      });
    };
    // A replica set (MongoDB Atlas) runs the write as a transaction; a single local server can't.
    const isReplicaSet = async () => Boolean((await mongoose.connection.db.admin().command({ hello: 1 })).setName);

    afterEach(() => jest.restoreAllMocks());

    it('answers 409, not 500, when a course in the file was deleted meanwhile', async () => {
      await importOk(csvOf('CSEN 102,Introduction to Computer Science,6,core,CS;DMET,1,Winter,'));
      changeJustBeforeWriting(() => Course.deleteOne({ code: 'CSEN 102' }));

      const res = await postImport(token, { csv: FILE });

      expect(res.status).toBe(409);
      expect(res.body).toEqual(CHANGED);
      // In a transaction the new course from the file is not kept either.
      if (await isReplicaSet()) expect(await storedCodes()).toEqual([]);
    });

    it('answers 409 when another admin added one of the new codes meanwhile', async () => {
      changeJustBeforeWriting(() =>
        Course.create({
          code: 'CSEN 202',
          name: 'Added meanwhile',
          creditHours: 6,
          type: 'core',
          majors: [{ major: 'CS', semester: 2 }],
          seasons: ['Spring'],
        }),
      );

      const res = await postImport(token, { csv: FILE });

      expect(res.status).toBe(409);
      expect(res.body).toEqual(CHANGED);
      if (await isReplicaSet()) {
        expect(await storedCodes()).toEqual(['CSEN 202']);
        expect((await stored())[0].name).toBe('Added meanwhile');
      }
    });
  });

  describe('dry run (check only)', () => {
    it('reports what would be created and updated, and writes nothing', async () => {
      await importOk(csvOf('MATH 103,Maths,8,core,CS;DMET,1,Winter,'));
      const before = await stored();

      const res = await postImport(token, {
        csv: csvOf('MATH 103,Maths,8,core,CS;DMET,1,Winter,', 'MATH 203,Mathematics I,8,core,CS;DMET,2,Spring,MATH 103'),
        dryRun: true,
      });

      expect(res.status).toBe(200);
      expect(res.body.data.report).toEqual({
        imported: false,
        rowCount: 2,
        newCourses: ['MATH 203'],
        updatedCourses: ['MATH 103'],
        errors: [],
      });
      expect(await stored()).toEqual(before);
    });
  });

  describe('the MET curriculum file', () => {
    it('imports cleanly into an empty catalogue, then updates every course on a second import', async () => {
      const first = await importOk(CURRICULUM);

      expect(first.rowCount).toBe(CURRICULUM_ROWS);
      expect(first.newCourses).toHaveLength(CURRICULUM_ROWS);
      expect(await Course.countDocuments()).toBe(CURRICULUM_ROWS);

      const graphics = await Course.findOne({ code: 'DMET 502' }).populate('prerequisites', 'code');
      expect(graphics.majors.map(({ major, semester }) => ({ major, semester }))).toEqual([
        { major: 'CS', semester: 7 },
        { major: 'DMET', semester: 5 },
      ]);
      expect(graphics.prerequisites.map((p) => p.code).sort()).toEqual(['CSEN 202', 'CSEN 301']);

      const second = await importOk(CURRICULUM);
      expect(second.newCourses).toEqual([]);
      expect(second.updatedCourses).toHaveLength(CURRICULUM_ROWS);
      expect(await Course.countDocuments()).toBe(CURRICULUM_ROWS);
    });

    it("then takes GUC's 10 electives, whose prerequisites are all curriculum courses", async () => {
      await importOk(CURRICULUM);

      const electives = await importOk(ELECTIVES);

      expect(electives.newCourses).toHaveLength(10);
      expect(await Course.countDocuments({ type: 'elective' })).toBe(10);
      const constraints = await Course.findOne({ code: 'CSEN 906' }).populate('prerequisites', 'code');
      expect(constraints.name).toBe('Constraint Programming');
      expect(constraints.majors.map(({ major, semester }) => ({ major, semester }))).toEqual([
        { major: 'CS', semester: 9 },
        { major: 'DMET', semester: 9 },
      ]);
      expect(constraints.prerequisites.map((p) => p.code)).toEqual(['CSEN 403']);
    });

    it('includes the semester-10 Seminar for each major', async () => {
      await importOk(CURRICULUM);

      const seminars = await Course.find({ name: /^Seminar/ }).sort({ code: 1 });
      expect(seminars.map(({ code, creditHours, type }) => ({ code, creditHours, type }))).toEqual([
        { code: 'CSEN 1009', creditHours: 2, type: 'huma' },
        { code: 'DMET 1004', creditHours: 2, type: 'huma' },
      ]);
    });
  });

  describe('problems: reported by row, and nothing is imported', () => {
    it.each([
      ['code', 'name,credit hours,type,major,recommended semester,offering season,prerequisites'],
      ['offering season', 'code,name,credit hours,type,major,recommended semester,prerequisites'],
      ['prerequisites', 'code,name,credit hours,type,major,recommended semester,offering season'],
    ])('reports a missing "%s" column on row 1', async (column, header) => {
      const errors = await importRejected(`${header}\nCSEN 102,Intro,6,core,CS,1,Winter,`);

      expect(errors).toContainEqual({ row: 1, code: null, message: `Missing column: ${column}.` });
    });

    it('reports two columns for the same field', async () => {
      const errors = await importRejected(`${HEADER},Course Code\nCSEN 102,Intro,6,core,CS,1,Winter,,CSEN 103`);

      expect(errors).toContainEqual({ row: 1, code: null, message: 'There are two "code" columns.' });
    });

    it.each([
      ['an empty file', '', 'The file is empty.'],
      ['a header with no courses', `${HEADER}\n`, 'The file has no courses below the header row.'],
      ['a quote that is never closed', csvOf('CSEN 102,"Intro,6,core,CS,1,Winter,'), 'A quoted cell that starts in row 2 is never closed.'],
    ])('reports %s', async (_name, csv, message) => {
      expect(await importRejected(csv)).toEqual([{ row: null, code: null, message }]);
    });

    it('refuses more than 500 courses', async () => {
      const rows = Array.from({ length: 501 }, (_, i) => `TEST ${1000 + i},Course ${i},4,core,CS,5,Winter,`);

      const errors = await importRejected(csvOf(...rows));

      expect(errors).toEqual([
        { row: null, code: null, message: 'A file can have at most 500 courses; this one has 501.' },
      ]);
    });

    it('reports every problem in a row, each with its row number', async () => {
      const errors = await importRejected(
        csvOf('CSEN 102,Intro,6,core,CS;DMET,1,Winter,', 'CS-1,,0,lab,CE,1,Fall,not a code', 'MATH 103,Maths,8,core,CS,1,Winter,'),
      );

      expect(errors).toEqual([
        { row: 3, code: null, message: '"CS-1" isn\'t a course code. Use department letters and a number, like CSEN 102.' },
        { row: 3, code: null, message: 'Course name is missing.' },
        { row: 3, code: null, message: 'Credit hours must be a whole number from 1 to 20, not "0".' },
        { row: 3, code: null, message: 'Course type must be core, elective or huma, not "lab".' },
        { row: 3, code: null, message: 'Major must be CS or DMET, not "CE".' },
        { row: 3, code: null, message: '"Fall" isn\'t an offering season. Use Winter, Spring or Summer.' },
        { row: 3, code: null, message: 'Prerequisite "not a code" isn\'t a course code.' },
      ]);
    });

    it.each([
      ['missing credit hours', 'CSEN 102,Intro,,core,CS,1,Winter,', 'Credit hours are missing.'],
      ['credit hours that are not a whole number', 'CSEN 102,Intro,2.5,core,CS,1,Winter,', 'Credit hours must be a whole number from 1 to 20, not "2.5".'],
      ['a missing major', 'CSEN 102,Intro,6,core,,1,Winter,', 'Major is missing. Use CS, DMET or CS;DMET.'],
      ['a major listed twice', 'CSEN 102,Intro,6,core,CS;cs,1,Winter,', 'CS is listed more than once in the major column.'],
      ['a semester above 10', 'CSEN 102,Intro,6,core,CS,11,Winter,', 'Recommended semester must be a whole number from 1 to 10, not "11".'],
      ['a semester for a major not in the major column', 'CSEN 102,Intro,6,core,CS,DMET:5,Winter,', "The recommended semester gives DMET, which isn't in the major column."],
      ['a missing semester for one major', 'CSEN 102,Intro,6,core,CS;DMET,CS:5,Winter,', 'The recommended semester is missing for DMET.'],
      ['a semester cell that makes no sense', 'CSEN 102,Intro,6,core,CS,fifth,Winter,', 'Recommended semester must be one number, or one per major like CS:7;DMET:5, not "fifth".'],
      ['a missing season', 'CSEN 102,Intro,6,core,CS,1,,', 'Offering season is missing. Use Winter, Spring and/or Summer, separated by ;.'],
    ])('reports %s', async (_name, row, message) => {
      expect(await importRejected(csvOf(row))).toEqual([{ row: 2, code: 'CSEN 102', message }]);
    });

    it('reports a faculty other than MET', async () => {
      const errors = await importRejected(`${HEADER},faculty\nCSEN 102,Intro,6,core,CS,1,Winter,,Engineering`);

      expect(errors).toEqual([{ row: 2, code: 'CSEN 102', message: 'Faculty must be MET, not "Engineering".' }]);
    });

    it('reports a code that appears twice in the file, in any spelling', async () => {
      const errors = await importRejected(
        csvOf('CSEN 102,Intro,6,core,CS,1,Winter,', 'MATH 103,Maths,8,core,CS,1,Winter,', 'csen102,Intro again,6,core,CS,1,Winter,'),
      );

      expect(errors).toEqual([{ row: 4, code: 'CSEN 102', message: 'CSEN 102 is already in row 2.' }]);
    });

    it('reports a prerequisite that is in neither the catalogue nor the file, and a course as its own prerequisite', async () => {
      const errors = await importRejected(
        csvOf('CSEN 202,Programming,6,core,CS,2,Spring,CSEN 102', 'CSEN 301,Data Structures,6,core,CS,3,Winter,CSEN 301'),
      );

      expect(errors).toEqual([
        { row: 2, code: 'CSEN 202', message: "Prerequisite CSEN 102 isn't in the catalogue or in this file." },
        { row: 3, code: 'CSEN 301', message: "A course can't be its own prerequisite." },
      ]);
    });

    it('reports a loop between rows of the file', async () => {
      const errors = await importRejected(
        csvOf('LOOP 101,A,4,core,CS,1,Winter,LOOP 103', 'LOOP 102,B,4,core,CS,1,Winter,LOOP 101', 'LOOP 103,C,4,core,CS,1,Winter,LOOP 102'),
      );

      expect(errors.map((e) => e.row)).toEqual([2, 3, 4]);
      expect(errors[0].message).toBe("LOOP 103 can't be a prerequisite of LOOP 101, because LOOP 103 already requires LOOP 101.");
    });

    it('reports a loop through a course already in the catalogue', async () => {
      await importOk(
        csvOf('CSEN 102,Intro,6,core,CS,1,Winter,', 'CSEN 202,Programming,6,core,CS,2,Spring,CSEN 102'),
      );

      const errors = await importRejected(csvOf('CSEN 102,Intro,6,core,CS,1,Winter,CSEN 202'));

      expect(errors).toEqual([
        {
          row: 2,
          code: 'CSEN 102',
          message: "CSEN 202 can't be a prerequisite of CSEN 102, because CSEN 202 already requires CSEN 102.",
        },
      ]);
    });

    it('imports nothing when only one row of many is invalid', async () => {
      const rows = CURRICULUM.trim().split('\n');
      rows[10] = rows[10].replace(/,core,/, ',lab,');

      const errors = await importRejected(rows.join('\n'));

      expect(errors).toHaveLength(1);
      expect(errors[0]).toMatchObject({ row: 11, message: 'Course type must be core, elective or huma, not "lab".' });
      expect(await Course.countDocuments()).toBe(0);
    });
  });

  describe('requests that are not a CSV file', () => {
    it.each([
      ['no body', undefined],
      ['no csv', { dryRun: true }],
      ['csv that is not text', { csv: 42 }],
      ['an array', ['code,name']],
    ])('returns 400 for %s', async (_name, body) => {
      const res = await postImport(token, body);

      expect(res.status).toBe(400);
      expect(res.body).toEqual({ success: false, error: 'Send the text of the CSV file as "csv".' });
    });
  });

  describe('who may import', () => {
    const csv = csvOf('CSEN 102,Intro,6,core,CS,1,Winter,');

    afterEach(async () => {
      expect(await Course.countDocuments()).toBe(0);
    });

    it.each(OTHER_ROLES)('returns 403 for a %s', async (_name, user) => {
      const other = await createUser({ ...user });

      const res = await postImport(signToken(other), { csv });

      expect(res.status).toBe(403);
    });

    it('returns 401 without a token', async () => {
      expect((await postImport(undefined, { csv })).status).toBe(401);
    });
  });
});

// Req 128 uses the same rule as editing one course (Req 20): an update row may not take a course away from an offering
// or an advising schedule that uses it, and a file in another spreadsheet format is explained in one sentence.
describe('POST /api/courses/import: courses that offerings and advising schedules use', () => {
  const { makeScene } = require('./helpers/advisingScheduleScene');
  let scene;
  let token;

  beforeEach(async () => {
    scene = await makeScene();
    token = signToken(scene.admin);
  });

  it('reports a row that removes an offered season or makes a scheduled student ineligible, and imports nothing', async () => {
    const res = await postImport(token, {
      csv: csvOf(
        'CSEN 401,Computer Programming Lab,4,core,CS,4,Spring,',
        'CSEN 403,Concepts of Programming Languages,4,core,CS,5,Winter,',
        'CSEN 990,New Course,4,elective,CS,9,Winter,',
      ),
    });

    expect(res.status).toBe(200);
    expect(res.body.data.report.imported).toBe(false);
    expect(res.body.data.report.errors).toEqual([
      { row: 2, code: 'CSEN 401', message: "CSEN 401 is offered in Winter 2026/2027, so Winter can't be removed from its offering seasons. Delete that offering first." },
      { row: 3, code: 'CSEN 403', message: 'CSEN 403 is in the advising schedule of Ahmed Hassan, who would no longer be eligible for it. Keep its majors, semesters and prerequisites, or remove it from that schedule first.' },
    ]);
    expect(await Course.countDocuments({ code: 'CSEN 990' })).toBe(0);
    expect((await Course.findById(scene.csen401._id)).seasons).toEqual(['Winter']);
  });

  it('still updates offered courses when nothing that uses them breaks', async () => {
    const res = await postImport(token, { csv: csvOf('CSEN 401,Computer Programming Lab II,4,core,CS,4,Winter;Spring,') });

    expect(res.body.data.report).toMatchObject({ imported: true, updatedCourses: ['CSEN 401'], errors: [] });
    expect((await Course.findById(scene.csen401._id)).name).toBe('Computer Programming Lab II');
  });

  it.each([
    ['semicolons', ';'],
    ['tabs', '\t'],
  ])('explains a file whose columns are separated by %s in one message', async (name, separator) => {
    const csv = [HEADER, 'CSEN 990,New Course,4,elective,CS,9,Winter,'].map((line) => line.split(',').join(separator)).join('\n');

    const res = await postImport(token, { csv });

    expect(res.body.data.report.errors).toEqual([
      { row: 1, code: null, message: `The columns are separated by ${name}, not commas. Save the file as "CSV UTF-8 (Comma delimited)" and choose it again.` },
    ]);
    expect(res.body.data.report.imported).toBe(false);
  });
});
