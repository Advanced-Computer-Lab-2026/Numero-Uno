const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv(); // must run before the app/services read process.env

const request = require('supertest');
const app = require('../app');
const User = require('../models/User');
const Course = require('../models/Course');
const AcademicTerm = require('../models/AcademicTerm');
const CourseOffering = require('../models/CourseOffering');
const ScheduleTemplate = require('../models/ScheduleTemplate');
const ScheduleAssignment = require('../models/ScheduleAssignment');
const { ROLES } = require('../constants/roles');
const { signToken } = require('../services/tokenService');

const PASSWORD = 'Correct-Horse-1';
const day = (value) => new Date(`${value}T00:00:00.000Z`);

const createUser = (overrides) => User.create({ password: PASSWORD, ...overrides });
const createStudent = (n, overrides = {}) =>
  createUser({
    fullName: `Student ${n}`,
    email: `student${n}@student.guc.edu.eg`,
    role: ROLES.NORMAL_STUDENT,
    studentId: `58-900${n}`,
    major: 'CS',
    currentSemester: 3,
    ...overrides,
  });

const createTerm = (season, academicYear, [termStart, teachingStart, teachingEnd, termEnd]) =>
  AcademicTerm.create({
    season,
    academicYear,
    termStart: day(termStart),
    teachingStart: day(teachingStart),
    teachingEnd: day(teachingEnd),
    termEnd: day(termEnd),
    advisingDeadline: day(teachingStart),
    swapDeadline: day(teachingStart),
  });

const as = (user) => ({
  get: (path) => {
    const req = request(app).get(path);
    return user ? req.set('Authorization', `Bearer ${signToken(user)}`) : req;
  },
});

beforeAll(connect);
beforeEach(clear);
afterAll(async () => {
  await clear();
  await disconnect();
});

describe('what students see of their standard schedule (Req 31-34, 49)', () => {
  let winter;
  let spring;
  let one; // in CS 3 G1
  let two; // in CS 3 G2
  let ds; // CSEN 301 offering in Winter
  let maths; // MATH 401 offering in Winter

  // A template of the given term using [offering, lectureIndex, tutorialIndex] entries.
  const template = (term, studyGroup, entries, published = true) =>
    ScheduleTemplate.create({
      academicTerm: term._id,
      major: 'CS',
      semester: 3,
      studyGroup,
      published,
      entries: entries.map(([offering, lecture, tutorial]) => ({
        offering: offering._id,
        lectureSlot: offering.slots[lecture]._id,
        tutorialSlot: offering.slots[tutorial]._id,
      })),
    });

  beforeEach(async () => {
    winter = await createTerm('Winter', '2026/2027', ['2026-09-20', '2026-09-27', '2027-01-07', '2027-01-31']);
    spring = await createTerm('Spring', '2026/2027', ['2027-02-07', '2027-02-14', '2027-05-27', '2027-06-30']);
    const dataStructures = await Course.create({
      code: 'CSEN 301', name: 'Data Structures and Algorithms', creditHours: 6, type: 'core',
      majors: [{ major: 'CS', semester: 3 }], seasons: ['Winter', 'Spring'],
    });
    const probability = await Course.create({
      code: 'MATH 401', name: 'Probability and Statistics', creditHours: 4, type: 'core',
      majors: [{ major: 'CS', semester: 3 }], seasons: ['Winter', 'Spring'],
    });
    const offer = (course, term, slots) =>
      CourseOffering.create({ course: course._id, academicTerm: term._id, published: true, eligibleGroups: [{ major: 'CS', semester: 3 }], slots });
    const dsSlots = [
      { type: 'lecture', groupNumber: 1, day: 'Sunday', startTime: '08:30', endTime: '10:00', room: 'H13', maxCapacity: 100 },
      { type: 'tutorial', groupNumber: 1, day: 'Monday', startTime: '10:15', endTime: '11:45', room: 'C7.01', maxCapacity: 25 },
      { type: 'tutorial', groupNumber: 2, day: 'Monday', startTime: '12:00', endTime: '13:30', room: 'C7.02', maxCapacity: 25 },
    ];
    const mathsSlots = [
      { type: 'lecture', groupNumber: 1, day: 'Saturday', startTime: '10:15', endTime: '11:45', room: 'H14', maxCapacity: 100 },
      { type: 'tutorial', groupNumber: 1, day: 'Sunday', startTime: '12:00', endTime: '13:30', room: 'C6.01', maxCapacity: 25 },
    ];
    ds = await offer(dataStructures, winter, dsSlots);
    maths = await offer(probability, winter, mathsSlots);
    const springDs = await offer(dataStructures, spring, dsSlots);
    const springMaths = await offer(probability, spring, mathsSlots);

    const g1 = await template(winter, 'G1', [[ds, 0, 1], [maths, 0, 1]]);
    const g2 = await template(winter, 'G2', [[ds, 0, 2], [maths, 0, 1]]);
    await template(winter, 'G3', [[ds, 0, 2], [maths, 0, 1]], false); // same courses, unpublished
    await template(winter, 'G4', [[ds, 0, 2]]); // a different set of courses
    await template(spring, 'G5', [[springDs, 0, 1], [springMaths, 0, 1]]); // same codes, another term

    one = await createStudent(1);
    two = await createStudent(2);
    await ScheduleAssignment.create({ student: one._id, academicTerm: winter._id, template: g1._id });
    await ScheduleAssignment.create({ student: two._id, academicTerm: winter._id, template: g2._id });
  });

  const EXPECTED_WEEK = [
    { day: 'Saturday', startTime: '10:15', type: 'lecture', courseCode: 'MATH 401', room: 'H14' },
    { day: 'Sunday', startTime: '08:30', type: 'lecture', courseCode: 'CSEN 301', room: 'H13' },
    { day: 'Sunday', startTime: '12:00', type: 'tutorial', courseCode: 'MATH 401', room: 'C6.01' },
    { day: 'Monday', startTime: '10:15', type: 'tutorial', courseCode: 'CSEN 301', room: 'C7.01' },
  ];

  describe('Req 31 & 49: the weekly schedule', () => {
    it("gives a student their own week from /weekly, every slot with course, time and room, by day and time", async () => {
      const res = await as(one).get('/api/schedule-templates/weekly');

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        status: 'Processed',
        term: 'Winter 2026/2027',
        group: { major: 'CS', semester: 3, studyGroup: 'G1' },
        canPrint: true,
      });
      expect(res.body.data.schedule.slots).toMatchObject(EXPECTED_WEEK);
      expect(res.body.data.schedule.slots[1]).toMatchObject({ courseName: 'Data Structures and Algorithms', endTime: '10:00', groupNumber: 1 });
    });

    it('gives the same week for their own id', async () => {
      const res = await as(one).get(`/api/schedule-templates/weekly/${one.id}`);

      expect(res.status).toBe(200);
      expect(res.body.data.schedule.slots).toMatchObject(EXPECTED_WEEK);
    });

    it("refuses another student's schedule with 403", async () => {
      const res = await as(one).get(`/api/schedule-templates/weekly/${two.id}`);

      expect(res.status).toBe(403);
      expect(res.body).toEqual({ success: false, error: 'You can only view your own schedule.' });
    });

    it.each([
      ['an advisor', { fullName: 'Advisor', email: 'advisor@guc.edu.eg', role: ROLES.ADVISOR }],
      ['a coordinator', { fullName: 'Coordinator', email: 'coord@guc.edu.eg', role: ROLES.COORDINATOR }],
      ['an administrator', { fullName: 'Admin', email: 'admin@guc.edu.eg', role: ROLES.ADMINISTRATOR }],
    ])("lets %s open a student's schedule by id", async (_name, staff) => {
      const res = await as(await createUser(staff)).get(`/api/schedule-templates/weekly/${two.id}`);

      expect(res.status).toBe(200);
      expect(res.body.data.group.studyGroup).toBe('G2');
      expect(res.body.data.student).toMatchObject({ fullName: 'Student 2', studentId: '58-9002' });
    });

    it('answers 404 for an id that is not a student', async () => {
      const admin = await createUser({ fullName: 'Admin', email: 'admin@guc.edu.eg', role: ROLES.ADMINISTRATOR });

      for (const id of ['123', admin.id]) {
        const res = await as(admin).get(`/api/schedule-templates/weekly/${id}`);
        expect(res.status).toBe(404);
        expect(res.body.error).toBe('Student not found.');
      }
    });

    it('gives a student without a group an empty schedule they cannot print', async () => {
      const three = await createStudent(3);

      const res = await as(three).get('/api/schedule-templates/weekly');

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ status: 'No schedule yet', group: null, schedule: { slots: [] }, canPrint: false });
    });

    it("shows the group of the latest term the student is assigned in", async () => {
      const older = await createTerm('Spring', '2025/2026', ['2026-02-07', '2026-02-14', '2026-05-27', '2026-06-30']);
      const oldOffering = await CourseOffering.create({
        course: ds.course, academicTerm: older._id, published: true, eligibleGroups: [{ major: 'CS', semester: 2 }], slots: ds.slots.map((s) => s.toObject()),
      });
      const oldGroup = await template(older, 'G9', [[oldOffering, 0, 1]]);
      await ScheduleAssignment.create({ student: one._id, academicTerm: older._id, template: oldGroup._id });

      const res = await as(one).get('/api/schedule-templates/weekly');

      expect(res.body.data).toMatchObject({ term: 'Winter 2026/2027', group: { studyGroup: 'G1' } });
    });
  });

  describe('Req 32 & 33: registered courses', () => {
    it('lists each course with its credit hours and assigned lecture and tutorial, and the total', async () => {
      const res = await as(one).get('/api/schedule-templates/registered-courses');

      expect(res.status).toBe(200);
      expect(res.body.data.totalCreditHours).toBe(10);
      expect(res.body.data.courses.map((c) => [c.code, c.creditHours])).toEqual([['CSEN 301', 6], ['MATH 401', 4]]);
      expect(res.body.data.courses[0]).toMatchObject({
        name: 'Data Structures and Algorithms',
        lecture: { type: 'lecture', groupNumber: 1, day: 'Sunday', startTime: '08:30', endTime: '10:00', room: 'H13' },
        tutorial: { type: 'tutorial', groupNumber: 1, day: 'Monday', room: 'C7.01' },
        lab: null,
      });
    });

    it('is empty for a student without a group', async () => {
      const res = await as(await createStudent(3)).get('/api/schedule-templates/registered-courses');

      expect(res.body.data).toEqual({ term: null, totalCreditHours: 0, courses: [] });
    });
  });

  describe('Req 34: eligible groups for a whole-schedule swap', () => {
    it('lists only published groups of the same term with exactly the same courses, other than their own', async () => {
      const res = await as(one).get('/api/schedule-templates/eligible-swap-groups');

      expect(res.status).toBe(200);
      expect(res.body.data.eligibleGroups.map((g) => g.group.studyGroup)).toEqual(['G2']);
      const [g2] = res.body.data.eligibleGroups;
      expect(g2.term).toBe('Winter 2026/2027');
      expect(g2.courses[0]).toMatchObject({ code: 'CSEN 301', tutorial: { groupNumber: 2, startTime: '12:00', room: 'C7.02' } });
      expect(g2.slots).toHaveLength(4);
    });

    it('is empty for a student without a group', async () => {
      const res = await as(await createStudent(3)).get('/api/schedule-templates/eligible-swap-groups');

      expect(res.body.data.eligibleGroups).toEqual([]);
    });
  });

  describe('who may use these views', () => {
    it('keeps registered courses and swap groups for students, and swaps for normal students only', async () => {
      const advisor = await createUser({ fullName: 'Advisor', email: 'advisor@guc.edu.eg', role: ROLES.ADVISOR });
      const advising = await createStudent(4, { role: ROLES.ADVISING_STUDENT });

      expect((await as(advisor).get('/api/schedule-templates/registered-courses')).status).toBe(403);
      expect((await as(advisor).get('/api/schedule-templates/weekly')).status).toBe(403);
      expect((await as(advising).get('/api/schedule-templates/eligible-swap-groups')).status).toBe(403);
      expect((await as(advising).get('/api/schedule-templates/registered-courses')).status).toBe(200);
    });

    it('returns 401 without a token', async () => {
      for (const path of ['/weekly', '/registered-courses', '/eligible-swap-groups']) {
        expect((await as(null).get(`/api/schedule-templates${path}`)).status).toBe(401);
      }
    });
  });
});
