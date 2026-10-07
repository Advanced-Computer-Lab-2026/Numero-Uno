const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv();

const mongoose = require('mongoose');
const request = require('supertest');
const app = require('../app');
const User = require('../models/User');
const Course = require('../models/Course');
const AcademicTerm = require('../models/AcademicTerm');
const CourseOffering = require('../models/CourseOffering');
const ScheduleTemplate = require('../models/ScheduleTemplate');
const { ROLES } = require('../constants/roles');
const { signToken } = require('../services/tokenService');

const PASSWORD = 'Correct-Horse-1';
const URL = '/api/schedule-templates';

const createUser = (overrides = {}) =>
  User.create({ fullName: 'Test User', email: 'user@guc.edu.eg', password: PASSWORD, role: ROLES.COORDINATOR, ...overrides });

let studentCount = 0;
const createStudent = (overrides = {}) => {
  studentCount += 1;
  return createUser({
    fullName: `Student ${studentCount}`,
    email: `student${studentCount}@student.guc.edu.eg`,
    role: ROLES.NORMAL_STUDENT,
    studentId: `58-${3000 + studentCount}`,
    major: 'CS',
    currentSemester: 4,
    scheduleStatus: 'Not submitted',
    ...overrides,
  });
};

const as = (user) => {
  const auth = (req) => req.set('Authorization', `Bearer ${signToken(user)}`);
  return {
    get: (path) => auth(request(app).get(path)),
    post: (path, body) => auth(request(app).post(path)).send(body),
    patch: (path, body) => auth(request(app).patch(path)).send(body),
  };
};

const createTerm = (overrides = {}) =>
  AcademicTerm.create({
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

const slot = (type, groupNumber, day, startTime, endTime, extra = {}) => ({
  type,
  groupNumber,
  day,
  startTime,
  endTime,
  room: `${type[0].toUpperCase()}${groupNumber}-${day.slice(0, 3)}`,
  maxCapacity: 30,
  ...extra,
});

const createOffering = async (term, code, slots, extra = {}) => {
  const course = await Course.create({
    code,
    name: `Course ${code}`,
    creditHours: 4,
    type: 'core',
    majors: [{ major: 'CS', semester: 4 }],
    seasons: ['Winter'],
  });
  return CourseOffering.create({
    course: course._id,
    academicTerm: term._id,
    eligibleGroups: [{ major: 'CS', semester: 4 }],
    published: true,
    slots,
    ...extra,
  });
};

const slotOf = (offering, type, groupNumber) =>
  offering.slots.find((s) => s.type === type && s.groupNumber === groupNumber).id;

// CSEN 401: lecture, two tutorials (the first with only 2 seats) and a lab.
// CSEN 402: lecture and two tutorials; its tutorial 1 overlaps CSEN 401's tutorial 1.
const makeScene = async () => {
  const coordinator = await createUser({ email: 'coordinator@guc.edu.eg' });
  const term = await createTerm();
  const first = await createOffering(term, 'CSEN 401', [
    slot('lecture', 1, 'Saturday', '08:30', '10:00'),
    slot('tutorial', 1, 'Sunday', '08:30', '10:00', { maxCapacity: 2 }),
    slot('tutorial', 2, 'Sunday', '10:15', '11:45'),
    slot('lab', 1, 'Monday', '08:30', '10:00'),
  ]);
  const second = await createOffering(term, 'CSEN 402', [
    slot('lecture', 1, 'Saturday', '10:15', '11:45'),
    slot('tutorial', 1, 'Sunday', '09:00', '10:30'),
    slot('tutorial', 2, 'Monday', '12:00', '13:30'),
  ]);
  return { coordinator, term, first, second };
};

const entriesFor = ({ first, second }, { firstTutorial = 1, secondTutorial = 2 } = {}) => [
  {
    offering: first.id,
    lecture: slotOf(first, 'lecture', 1),
    tutorial: slotOf(first, 'tutorial', firstTutorial),
    lab: slotOf(first, 'lab', 1),
  },
  { offering: second.id, lecture: slotOf(second, 'lecture', 1), tutorial: slotOf(second, 'tutorial', secondTutorial) },
];

const templateBody = (scene, overrides = {}) => ({
  academicTerm: scene.term.id,
  major: 'CS',
  semester: 4,
  studyGroup: 'G1',
  entries: entriesFor(scene),
  ...overrides,
});

const createTemplate = async (scene, overrides = {}) => {
  const res = await as(scene.coordinator).post(URL, templateBody(scene, overrides));
  expect(res.status).toBe(201);
  return res.body.data.template;
};

beforeAll(connect);
beforeEach(clear);
afterAll(async () => {
  await clear();
  await disconnect();
});

describe('access', () => {
  it('is for Coordinators only', async () => {
    const scene = await makeScene();
    const admin = await createUser({ email: 'admin@guc.edu.eg', role: ROLES.ADMINISTRATOR });
    const student = await createStudent();

    expect((await request(app).get(URL)).status).toBe(401);
    expect((await as(admin).get(URL)).status).toBe(403);
    expect((await as(student).post(URL, templateBody(scene))).status).toBe(403);
    expect(await ScheduleTemplate.countDocuments()).toBe(0);
  });
});

describe('Req 28 create a standard schedule template', () => {
  it('creates a draft with the chosen slots and total credit hours', async () => {
    const scene = await makeScene();
    const template = await createTemplate(scene);

    expect(template).toMatchObject({
      major: 'CS',
      semester: 4,
      studyGroup: 'G1',
      published: false,
      totalCreditHours: 8,
      academicTerm: { id: scene.term.id, label: 'Winter 2026/2027' },
    });
    expect(template.entries).toHaveLength(2);
    expect(template.entries[0]).toMatchObject({
      course: { code: 'CSEN 401' },
      lecture: { day: 'Saturday', startTime: '08:30' },
      tutorial: { groupNumber: 1, remainingCapacity: 2 },
      lab: { groupNumber: 1 },
    });
    expect(template.entries[1].lab).toBeNull();
    expect(await ScheduleTemplate.countDocuments()).toBe(1);
  });

  it('creates an empty draft and tidies the study group name', async () => {
    const scene = await makeScene();
    const template = await createTemplate(scene, { studyGroup: '  t-12 ', entries: undefined });
    expect(template).toMatchObject({ studyGroup: 'T-12', entries: [], totalCreditHours: 0 });
  });

  it('allows one template per study group per term', async () => {
    const scene = await makeScene();
    await createTemplate(scene);

    const res = await as(scene.coordinator).post(URL, templateBody(scene, { studyGroup: 'g1' }));
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/CS semester 4 group G1 already has a template/);

    // Another group, semester or term is fine.
    await createTemplate(scene, { studyGroup: 'G2' });
    const spring = await createTerm({
      season: 'Spring',
      termStart: '2027-02-01',
      termEnd: '2027-06-30',
      teachingStart: '2027-02-07',
      teachingEnd: '2027-05-27',
      advisingDeadline: '2027-02-04T21:59:00.000Z',
      swapDeadline: '2027-02-18T21:59:00.000Z',
    });
    await createTemplate(scene, { academicTerm: spring.id, entries: [] });
  });

  it.each([
    [{ academicTerm: undefined }, 400, /academic term/],
    [{ academicTerm: new mongoose.Types.ObjectId().toString() }, 404, /Academic term not found/],
    [{ major: 'EE' }, 400, /Major/],
    [{ semester: 0 }, 400, /Semester/],
    [{ semester: '4' }, 400, /Semester/],
    [{ studyGroup: '' }, 400, /Study group/],
    [{ studyGroup: 'G1; drop' }, 400, /Study group/],
    [{ entries: 'CSEN 401' }, 400, /list of courses/],
    [{ entries: [{ offering: 'nope' }] }, 400, /course offering/],
  ])('rejects bad input %o', async (overrides, status, message) => {
    const scene = await makeScene();
    const res = await as(scene.coordinator).post(URL, templateBody(scene, overrides));
    expect(res.status).toBe(status);
    expect(res.body.error).toMatch(message);
    expect(await ScheduleTemplate.countDocuments()).toBe(0);
  });

  it('only uses published offerings of the same term that are open to the group', async () => {
    const scene = await makeScene();
    const post = (entries, overrides) => as(scene.coordinator).post(URL, templateBody(scene, { entries, ...overrides }));
    const [entry] = entriesFor(scene);

    await CourseOffering.updateOne({ _id: scene.first._id }, { published: false });
    expect((await post([entry])).body.error).toMatch(/CSEN 401 offering is not published/);
    await CourseOffering.updateOne({ _id: scene.first._id }, { published: true });

    expect((await post([entry], { semester: 5 })).body.error).toMatch(/CSEN 401 is not offered to CS semester 5/);
    expect((await post([entry], { major: 'DMET' })).body.error).toMatch(/not offered to DMET semester 4/);

    await CourseOffering.updateOne({ _id: scene.first._id }, { academicTerm: new mongoose.Types.ObjectId() });
    expect((await post([entry])).body.error).toMatch(/different academic term/);
    expect(await ScheduleTemplate.countDocuments()).toBe(0);
  });

  it('needs exactly one group of every slot type the offering has', async () => {
    const scene = await makeScene();
    const [entry, other] = entriesFor(scene);
    const post = (entries) => as(scene.coordinator).post(URL, templateBody(scene, { entries }));

    expect((await post([{ ...entry, tutorial: null }])).body.error).toMatch(/Choose a tutorial group for CSEN 401/);
    expect((await post([{ ...other, lab: slotOf(scene.first, 'lab', 1) }])).body.error).toMatch(/CSEN 402 has no lab groups/);
    expect((await post([{ ...entry, tutorial: entry.lab }])).body.error).toMatch(/Choose one of CSEN 401's tutorial groups/);
    expect((await post([entry, entry])).body.error).toMatch(/CSEN 401 is in the template more than once/);
    expect(await ScheduleTemplate.countDocuments()).toBe(0);
  });

  it('refuses slots that overlap in time', async () => {
    const scene = await makeScene();
    const res = await as(scene.coordinator).post(
      URL,
      templateBody(scene, { entries: entriesFor(scene, { firstTutorial: 1, secondTutorial: 1 }) }),
    );
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/CSEN 401 tutorial group 1 .* clashes with CSEN 402 tutorial group 1/);
  });
});

describe('listing templates', () => {
  it('filters by term, major and semester and sorts by group', async () => {
    const scene = await makeScene();
    await createTemplate(scene, { studyGroup: 'G10', entries: [] });
    await createTemplate(scene, { studyGroup: 'G2', entries: [] });
    await createTemplate(scene, { semester: 5, entries: [] });

    const res = await as(scene.coordinator).get(`${URL}?term=${scene.term.id}&major=CS&semester=4`);
    expect(res.body.data.templates.map((t) => t.studyGroup)).toEqual(['G2', 'G10']);
    expect((await as(scene.coordinator).get(`${URL}?semester=x`)).status).toBe(400);
  });
});
