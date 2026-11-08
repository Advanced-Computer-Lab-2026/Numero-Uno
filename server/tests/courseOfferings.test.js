const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv(); // must run before the app/services read process.env

const request = require('supertest');
const mongoose = require('mongoose');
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
    'normal student',
    { fullName: 'Normal Student', email: 'stu1@student.guc.edu.eg', role: ROLES.NORMAL_STUDENT, studentId: '58-1001' },
  ],
];

// [termStart, teachingStart, teachingEnd, termEnd]
const WINTER = ['2026-09-20', '2026-09-27', '2027-01-07', '2027-01-31'];
const SPRING = ['2027-02-07', '2027-02-14', '2027-05-27', '2027-06-30'];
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

const createCourse = (overrides = {}) =>
  Course.create({
    code: 'CSEN 301',
    name: 'Data Structures and Algorithms',
    creditHours: 6,
    type: 'core',
    majors: [{ major: 'CS', semester: 3 }],
    seasons: ['Winter'],
    ...overrides,
  });

const LECTURE = { type: 'lecture', groupNumber: 1, day: 'Sunday', startTime: '08:30', endTime: '10:00', room: 'H13', maxCapacity: 100 };
const TUTORIAL = { type: 'tutorial', groupNumber: 1, day: 'Monday', startTime: '10:15', endTime: '11:45', room: 'C7.01', maxCapacity: 25 };

const as = (user) => {
  const auth = (req) => (user ? req.set('Authorization', `Bearer ${signToken(user)}`) : req);
  return {
    get: (path) => auth(request(app).get(path)),
    post: (path, body) => auth(request(app).post(path)).send(body),
    patch: (path, body) => auth(request(app).patch(path)).send(body),
    delete: (path) => auth(request(app).delete(path)),
  };
};

const expectRejected = (res, status, message) => {
  expect(res.status).toBe(status);
  expect(res.body.success).toBe(false);
  expect(res.body.data).toBeUndefined();
  if (message) expect(res.body.error).toBe(message);
};

beforeAll(connect);
beforeEach(clear);
afterAll(async () => {
  await clear();
  await disconnect();
});

describe('course offerings (Req 22-27)', () => {
  let admin;
  let api;
  let winter;
  let course;

  beforeEach(async () => {
    admin = await createUser();
    api = as(admin);
    winter = await createTerm('Winter', WINTER);
    course = await createCourse();
  });

  const offeringBody = (overrides = {}) => ({
    course: course.id,
    academicTerm: winter.id,
    eligibleGroups: [{ major: 'CS', semester: 3 }],
    slots: [LECTURE, TUTORIAL],
    ...overrides,
  });
  const createOffering = async (overrides) => {
    const res = await api.post('/api/course-offerings', offeringBody(overrides));
    expect(res.status).toBe(201);
    return res.body.data.offering;
  };
  // A schedule template (Req 28) using the offering's lecture and tutorial.
  const createTemplate = (offering, overrides = {}) =>
    ScheduleTemplate.create({
      academicTerm: winter._id,
      major: 'CS',
      semester: 3,
      studyGroup: 'G1',
      published: false,
      entries: [{ offering: offering._id, lectureSlot: offering.slots[0]._id, tutorialSlot: offering.slots[1]._id }],
      ...overrides,
    });

  describe('Req 22: creating an offering', () => {
    it.each(['assignedStudentCount', 'remainingCapacity'])('rejects a client-supplied %s', async (field) => {
      const result = await api.post('/api/course-offerings', offeringBody({ slots: [{ ...LECTURE, [field]: 5 }] }));
      expectRejected(result, 400, 'Student counts and remaining capacity are calculated by the system.');
      expect(await CourseOffering.countDocuments()).toBe(0);
    });

    it('accepts several eligible semesters of the same major', async () => {
      const offering = await createOffering({ eligibleGroups: [{ major: 'CS', semester: 3 }, { major: 'CS', semester: 5 }] });
      expect(offering.eligibleGroups).toHaveLength(2);
    });

    it('creates an unpublished offering with its slots and no assigned students', async () => {
      const offering = await createOffering();

      expect(offering).toMatchObject({ course: { _id: course.id, code: course.code }, academicTerm: { _id: winter.id, label: 'Winter 2026/2027' }, published: false });
      expect(offering.slots).toHaveLength(2);
      expect(offering.slots.map((s) => s.assignedStudentCount)).toEqual([0, 0]);
      expect(offering.slots.map((s) => s.remainingCapacity)).toEqual([100, 25]);
      expect(await CourseOffering.countDocuments()).toBe(1);
    });

    it.each([
      ['no course', { course: undefined }, 'Course and academic term are required.'],
      ['no term', { academicTerm: undefined }, 'Course and academic term are required.'],
      ['no eligible groups', { eligibleGroups: [] }, 'At least one eligible group is required.'],
      ['an unknown course', { course: new mongoose.Types.ObjectId().toString() }, 'Course not found.'],
      ['a malformed term id', { academicTerm: 'not-an-id' }, 'Academic term not found.'],
      ['an invalid major', { eligibleGroups: [{ major: 'EE', semester: 3 }] }, 'Each eligible group needs a major: CS or DMET.'],
      ['an invalid slot time', { slots: [{ ...LECTURE, startTime: '25:00' }] }, 'Use HH:MM for slot times.'],
      ['a slot without a room', { slots: [{ ...LECTURE, room: ' ' }] }, 'Room is required.'],
      ['malformed instructor ids', { instructors: ['nope'] }, 'One or more instructors were not found or are not valid instructors.'],
    ])('answers 400 (not 500) for %s, and creates nothing', async (_name, overrides, message) => {
      expectRejected(await api.post('/api/course-offerings', offeringBody(overrides)), 400, message);
      expect(await CourseOffering.countDocuments()).toBe(0);
    });

    it("refuses a term whose season isn't one of the course's offering seasons", async () => {
      const spring = await createTerm('Spring', SPRING);

      expectRejected(
        await api.post('/api/course-offerings', offeringBody({ academicTerm: spring.id })),
        400,
        "CSEN 301 is offered in Winter only, so it can't be offered in Spring 2026/2027.",
      );
    });

    it('answers 409 for a second offering of the same course in the same term', async () => {
      await createOffering();

      expectRejected(
        await api.post('/api/course-offerings', offeringBody({ slots: [] })),
        409,
        'CSEN 301 already has an offering in Winter 2026/2027.',
      );
    });

    it('answers 409 when two of its own slots clash', async () => {
      const clashing = { ...TUTORIAL, day: 'Sunday', startTime: '09:00', endTime: '10:30', room: 'C7.02' };

      expectRejected(
        await api.post('/api/course-offerings', offeringBody({ slots: [LECTURE, clashing] })),
        409,
        'This slot clashes with the lecture group 1 on Sunday 08:30-10:00 of the same offering.',
      );
    });

    it('answers 409 when a room is already taken by another offering of the same term at that time', async () => {
      await createOffering();
      const other = await createCourse({ code: 'CSEN 202', name: 'Introduction to Computer Programming' });

      expectRejected(
        await api.post(
          '/api/course-offerings',
          offeringBody({ course: other.id, slots: [{ ...LECTURE, startTime: '09:00', endTime: '10:30', room: 'h13' }] }),
        ),
        409,
        'Room h13 is already used by CSEN 301 lecture group 1 on Sunday 08:30-10:00.',
      );
    });

    it('allows the same room at the same time in a different term', async () => {
      await createOffering();
      const spring = await createTerm('Spring', SPRING);
      await Course.updateOne({ _id: course._id }, { seasons: ['Winter', 'Spring'] });

      const res = await api.post('/api/course-offerings', offeringBody({ academicTerm: spring.id }));

      expect(res.status).toBe(201);
    });
  });

  describe('Req 23: listing and viewing offerings', () => {
    let published;
    let draft;

    beforeEach(async () => {
      draft = await createOffering();
      const other = await createCourse({ code: 'CSEN 202', name: 'Introduction to Computer Programming' });
      published = await createOffering({ course: other.id, slots: [] });
      await CourseOffering.updateOne({ _id: published._id }, { published: true });
    });

    it('shows administrators every offering of the term, with course and term details', async () => {
      const res = await api.get(`/api/course-offerings?term=${winter.id}`);

      expect(res.status).toBe(200);
      expect(res.body.data.offerings.map((o) => o.course.code).sort()).toEqual(['CSEN 202', 'CSEN 301']);
      expect(res.body.data.offerings[0].academicTerm).toMatchObject({ season: 'Winter', academicYear: '2026/2027' });
    });

    it.each(OTHER_ROLES)('blocks a %s from the Administrator offering browser', async (_name, user) => {
      const other = as(await createUser(user));

      expect((await other.get(`/api/course-offerings?term=${winter.id}`)).status).toBe(403);
      expect((await other.get(`/api/course-offerings/${published._id}`)).status).toBe(403);
      expect((await other.get(`/api/course-offerings/${draft._id}`)).status).toBe(403);
    });

    it('opens one offering with all its slots', async () => {
      const res = await api.get(`/api/course-offerings/${draft._id}`);

      expect(res.status).toBe(200);
      expect(res.body.data.offering.slots.map((s) => s.type)).toEqual(['lecture', 'tutorial']);
    });

    it.each(['not-an-id', '123', new mongoose.Types.ObjectId().toString()])(
      'answers 404 (not 500) for the offering id "%s"',
      async (id) => {
        expectRejected(await api.get(`/api/course-offerings/${id}`), 404, 'Course offering not found.');
      },
    );

    it('answers 400 (not 500) for a malformed term filter', async () => {
      expectRejected(await api.get('/api/course-offerings?term=nope'), 400, 'Choose a valid academic term.');
    });
  });

  describe('Req 25: updating an offering or a slot', () => {
    let offering;

    beforeEach(async () => {
      offering = await createOffering();
    });

    it('rejects changing the type of a group referenced by a template', async () => {
      await createTemplate(offering);
      const result = await api.patch(`/api/course-offerings/${offering._id}/slots/${offering.slots[0]._id}`, { type: 'lab' });
      expect(result.status).toBe(409);
      expect((await CourseOffering.findById(offering._id)).slots[0].type).toBe('lecture');
    });

    it('rejects excluding the major/semester of a template that uses the offering', async () => {
      await createTemplate(offering);
      const result = await api.patch(`/api/course-offerings/${offering._id}`, { eligibleGroups: [{ major: 'DMET', semester: 3 }] });
      expect(result.status).toBe(409);
      expect((await CourseOffering.findById(offering._id)).eligibleGroups[0].major).toBe('CS');
    });

    it('rejects a slot change that clashes with a different course in an existing template', async () => {
      const otherCourse = await createCourse({ code: 'CSEN 302', name: 'Other course' });
      const other = await createOffering({ course: otherCourse.id, slots: [{ ...LECTURE, day: 'Wednesday', room: 'R99' }] });
      const template = await createTemplate(offering);
      template.entries.push({ offering: other._id, lectureSlot: other.slots[0]._id });
      await template.save();
      const result = await api.patch(`/api/course-offerings/${offering._id}/slots/${offering.slots[0]._id}`, { day: 'Wednesday' });
      expect(result.status).toBe(409);
      expect(result.body.error).toMatch(/clash/);
      expect((await CourseOffering.findById(offering._id)).slots[0].day).toBe('Sunday');
    });

    it('updates instructors and eligible groups', async () => {
      const advisor = await createUser(OTHER_ROLES[1][1]);

      const res = await api.patch(`/api/course-offerings/${offering._id}`, {
        instructors: [advisor.id],
        eligibleGroups: [{ major: 'DMET', semester: 3 }],
      });

      expect(res.status).toBe(200);
      const stored = await CourseOffering.findById(offering._id);
      expect(stored.instructors.map(String)).toEqual([advisor.id]);
      expect(stored.eligibleGroups.map(({ major, semester }) => ({ major, semester }))).toEqual([{ major: 'DMET', semester: 3 }]);
    });

    it('updates a slot', async () => {
      const res = await api.patch(`/api/course-offerings/${offering._id}/slots/${offering.slots[1]._id}`, { room: 'C7.03', maxCapacity: 30 });

      expect(res.status).toBe(200);
      expect((await CourseOffering.findById(offering._id)).slots[1]).toMatchObject({ room: 'C7.03', maxCapacity: 30 });
    });

    it("refuses to lower a slot's capacity below its assigned students", async () => {
      await CourseOffering.updateOne({ _id: offering._id }, { 'slots.0.assignedStudentCount': 5 });

      expectRejected(
        await api.patch(`/api/course-offerings/${offering._id}/slots/${offering.slots[0]._id}`, { maxCapacity: 3 }),
        409,
        "Capacity can't be below the 5 students already assigned to this slot.",
      );
      expect((await CourseOffering.findById(offering._id)).slots[0].maxCapacity).toBe(100);
    });

    it('refuses to change the assigned-student count directly', async () => {
      expectRejected(
        await api.patch(`/api/course-offerings/${offering._id}/slots/${offering.slots[0]._id}`, { assignedStudentCount: 3 }),
        400,
        'The assigned-student count is updated by the system and cannot be changed here.',
      );
    });

    it('adds a slot, and refuses one whose room is taken by another offering at that time', async () => {
      const added = await api.post(`/api/course-offerings/${offering._id}/slots`, { ...TUTORIAL, groupNumber: 2, room: 'C7.02' });
      expect(added.status).toBe(201);
      expect(added.body.data.offering.slots).toHaveLength(3);

      const other = await createCourse({ code: 'CSEN 202', name: 'Introduction to Computer Programming' });
      const otherOffering = await createOffering({ course: other.id, slots: [] });
      expectRejected(
        await api.post(`/api/course-offerings/${otherOffering._id}/slots`, { ...TUTORIAL, startTime: '11:00', endTime: '12:30' }),
        409,
        'Room C7.01 is already used by CSEN 301 tutorial group 1 on Monday 10:15-11:45.',
      );
    });

    it.each(['not-an-id', new mongoose.Types.ObjectId().toString()])('answers 404 for the slot id "%s"', async (slotId) => {
      expectRejected(await api.patch(`/api/course-offerings/${offering._id}/slots/${slotId}`, { room: 'X' }), 404, 'Slot not found.');
    });

    it('refuses to change the course or term while a schedule template uses the offering', async () => {
      await createTemplate(offering);
      const spring = await createTerm('Spring', SPRING);

      expectRejected(
        await api.patch(`/api/course-offerings/${offering._id}`, { academicTerm: spring.id }),
        409,
        'This offering is used by the schedule template CS semester 3 group G1. Remove it from that template before changing its course or term.',
      );
    });
  });

  describe('Req 26: deleting an offering or a slot', () => {
    let offering;

    beforeEach(async () => {
      offering = await createOffering();
    });

    it('deletes an offering with no assigned students and no template', async () => {
      expect((await api.delete(`/api/course-offerings/${offering._id}`)).status).toBe(200);
      expect(await CourseOffering.countDocuments()).toBe(0);
    });

    it('refuses while students are assigned to its slots', async () => {
      await CourseOffering.updateOne({ _id: offering._id }, { 'slots.0.assignedStudentCount': 2 });

      expectRejected(
        await api.delete(`/api/course-offerings/${offering._id}`),
        409,
        "This offering can't be deleted while students are assigned to its slots. Move or remove them first.",
      );
      expect(await CourseOffering.countDocuments()).toBe(1);
    });

    it('refuses while a schedule template uses it, naming the template', async () => {
      await createTemplate(offering);

      expectRejected(
        await api.delete(`/api/course-offerings/${offering._id}`),
        409,
        'This offering is used by the schedule template CS semester 3 group G1. Remove it from that template first.',
      );
    });

    it('deletes a free slot, but not one with students or one a template uses', async () => {
      const extra = await api.post(`/api/course-offerings/${offering._id}/slots`, { ...TUTORIAL, groupNumber: 2, room: 'C7.02' });
      const extraSlot = extra.body.data.offering.slots[2];
      await createTemplate(offering);

      expectRejected(
        await api.delete(`/api/course-offerings/${offering._id}/slots/${offering.slots[1]._id}`),
        409,
        'This slot is used by the schedule template CS semester 3 group G1. Choose another slot in that template first.',
      );

      await CourseOffering.updateOne({ _id: offering._id }, { 'slots.2.assignedStudentCount': 1 });
      expectRejected(
        await api.delete(`/api/course-offerings/${offering._id}/slots/${extraSlot._id}`),
        409,
        "This slot can't be deleted while students are assigned to it. Move or remove them first.",
      );

      await CourseOffering.updateOne({ _id: offering._id }, { 'slots.2.assignedStudentCount': 0 });
      expect((await api.delete(`/api/course-offerings/${offering._id}/slots/${extraSlot._id}`)).status).toBe(200);
      expect((await CourseOffering.findById(offering._id)).slots).toHaveLength(2);
    });

    it('answers 404 (not 500) for a malformed offering id', async () => {
      expectRejected(await api.delete('/api/course-offerings/123'), 404, 'Course offering not found.');
    });
  });

  describe('Req 27: publishing and unpublishing', () => {
    it('blocks an entire term when any offering has assigned seats, even without a template', async () => {
      await CourseOffering.updateOne({ _id: offering._id }, { published: true, 'slots.0.assignedStudentCount': 1 });
      const result = await api.post('/api/course-offerings/publish', { academicTerm: winter.id, published: false });
      expect(result.status).toBe(409);
      expect((await CourseOffering.findById(offering._id)).published).toBe(true);
    });

    it('blocks unpublishing a draft template with an existing processed assignment', async () => {
      await CourseOffering.updateOne({ _id: offering._id }, { published: true });
      const template = await createTemplate(offering);
      const student = await createUser(OTHER_ROLES[2][1]);
      await ScheduleAssignment.create({ student: student._id, template: template._id, academicTerm: winter._id, assignedBy: admin._id });
      const result = await api.post('/api/course-offerings/publish', { academicTerm: winter.id, published: false });
      expect(result.status).toBe(409);
      expect((await CourseOffering.findById(offering._id)).published).toBe(true);
    });

    let offering;

    beforeEach(async () => {
      offering = await createOffering();
    });

    const publish = (body) => api.post('/api/course-offerings/publish', body);

    it('publishes and unpublishes one offering', async () => {
      expect((await publish({ academicTerm: winter.id, offering: offering._id, published: true })).status).toBe(200);
      expect((await CourseOffering.findById(offering._id)).published).toBe(true);

      expect((await publish({ academicTerm: winter.id, offering: offering._id, published: false })).status).toBe(200);
      expect((await CourseOffering.findById(offering._id)).published).toBe(false);
    });

    it('publishes every offering of a term', async () => {
      const other = await createCourse({ code: 'CSEN 202', name: 'Introduction to Computer Programming' });
      await createOffering({ course: other.id, slots: [] });

      const res = await publish({ academicTerm: winter.id, published: true });

      expect(res.status).toBe(200);
      expect(await CourseOffering.countDocuments({ published: true })).toBe(2);
    });

    it('refuses to unpublish an offering a published template uses, and changes nothing', async () => {
      await CourseOffering.updateMany({}, { published: true });
      await createTemplate(offering, { published: true });
      const message =
        "Can't unpublish: CSEN 301 is used by the published schedule template CS semester 3 group G1. Unpublish that template first.";

      expectRejected(await publish({ academicTerm: winter.id, offering: offering._id, published: false }), 409, message);
      expectRejected(await publish({ academicTerm: winter.id, published: false }), 409, message);
      expect((await CourseOffering.findById(offering._id)).published).toBe(true);
    });

    it('allows unpublishing when only an unpublished template uses it', async () => {
      await CourseOffering.updateMany({}, { published: true });
      await createTemplate(offering, { published: false });

      expect((await publish({ academicTerm: winter.id, offering: offering._id, published: false })).status).toBe(200);
    });

    it('answers 400 for a missing term or a non-boolean value, and 404 for a term with no offerings', async () => {
      expectRejected(await publish({ published: true }), 400, 'Academic term is required.');
      expectRejected(await publish({ academicTerm: winter.id, published: 'yes' }), 400, 'Published must be true or false.');
      const spring = await createTerm('Spring', SPRING);
      expectRejected(await publish({ academicTerm: spring.id, published: true }), 404, 'This term has no course offerings yet.');
    });
  });

  describe('who may manage offerings', () => {
    it.each(OTHER_ROLES)('returns 403 to a %s for every change', async (_name, user) => {
      const offering = await createOffering();
      const other = as(await createUser(user));

      expect((await other.post('/api/course-offerings', offeringBody())).status).toBe(403);
      expect((await other.patch(`/api/course-offerings/${offering._id}`, { instructors: [] })).status).toBe(403);
      expect((await other.delete(`/api/course-offerings/${offering._id}`)).status).toBe(403);
      expect((await other.post('/api/course-offerings/publish', { academicTerm: winter.id, published: true })).status).toBe(403);
      expect(await CourseOffering.countDocuments({ published: true })).toBe(0);
    });

    it('returns 401 without a token', async () => {
      expect((await as(null).get('/api/course-offerings')).status).toBe(401);
      expect((await as(null).post('/api/course-offerings', offeringBody())).status).toBe(401);
    });
  });
});
