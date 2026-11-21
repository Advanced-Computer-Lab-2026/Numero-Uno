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
const SwapRequest = require('../models/SwapRequest');
const SlotChangeRequest = require('../models/SlotChangeRequest');
const ScheduleActivity = require('../models/ScheduleActivity');
const { ROLES } = require('../constants/roles');
const { signToken } = require('../services/tokenService');
const { findRoomConflicts, findInstructorConflicts } = require('../utils/offeringConflicts');

const PASSWORD = 'Correct-Horse-1';
const PATH = '/api/offering-duplications';
const day = (value) => new Date(`${value}T00:00:00.000Z`);

// [academicYear, season, termStart, teachingStart, teachingEnd, termEnd]. None of them overlap (Req 16).
const TERMS = {
  winter2025: ['2025/2026', 'Winter', '2025-09-20', '2025-09-27', '2026-01-07', '2026-01-31'],
  spring2026: ['2025/2026', 'Spring', '2026-02-07', '2026-02-14', '2026-05-27', '2026-06-30'],
  winter2026: ['2026/2027', 'Winter', '2026-09-20', '2026-09-27', '2027-01-07', '2027-01-31'],
  spring2027: ['2026/2027', 'Spring', '2027-02-07', '2027-02-14', '2027-05-27', '2027-06-30'],
};
const createTerm = ([academicYear, season, termStart, teachingStart, teachingEnd, termEnd]) =>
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

const createCourse = (code, overrides = {}) =>
  Course.create({
    code,
    name: `Course ${code}`,
    creditHours: 6,
    type: 'core',
    majors: [{ major: 'CS', semester: 3 }],
    seasons: ['Winter'],
    ...overrides,
  });

const slot = (overrides = {}) => ({
  type: 'lecture',
  groupNumber: 1,
  day: 'Sunday',
  startTime: '08:30',
  endTime: '10:00',
  room: 'H13',
  maxCapacity: 100,
  ...overrides,
});

// Saved straight through the model, the way an offering that already went through Req 22 and scheduling looks.
const createOffering = (course, term, overrides = {}) =>
  CourseOffering.create({
    course: course._id,
    academicTerm: term._id,
    instructors: [],
    eligibleGroups: [{ major: 'CS', semester: 3 }],
    published: false,
    slots: [slot()],
    ...overrides,
  });

const as = (user) => ({
  post: (body) => {
    const req = request(app).post(PATH);
    return (user ? req.set('Authorization', `Bearer ${signToken(user)}`) : req).send(body);
  },
  get: (path) => request(app).get(path).set('Authorization', `Bearer ${signToken(user)}`),
});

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

describe('Req 24: duplicating course offerings from a previous term', () => {
  let admin;
  let api;
  let lecturer;
  let assistant;
  let source;
  let target;
  let dsa;
  let networks;

  beforeEach(async () => {
    admin = await User.create({ fullName: 'Test Admin', email: 'admin1@guc.edu.eg', password: PASSWORD, role: ROLES.ADMINISTRATOR });
    api = as(admin);
    lecturer = await User.create({ fullName: 'Dr. Lina Lecturer', email: 'lina@guc.edu.eg', password: PASSWORD, role: ROLES.ADVISOR });
    assistant = await User.create({ fullName: 'Omar Assistant', email: 'omar@guc.edu.eg', password: PASSWORD, role: ROLES.COORDINATOR });
    source = await createTerm(TERMS.winter2025);
    target = await createTerm(TERMS.winter2026);
    dsa = await createCourse('CSEN 301');
    networks = await createCourse('CSEN 503', { majors: [{ major: 'CS', semester: 5 }] });
  });

  const body = (overrides = {}) => ({
    sourceAcademicYear: '2025/2026',
    sourceSeason: 'Winter',
    targetTerm: target.id,
    ...overrides,
  });

  describe('what is copied', () => {
    it('copies courses, instructors, eligible groups and every group as unpublished drafts with full remaining capacity', async () => {
      const original = await createOffering(dsa, source, {
        instructors: [lecturer._id, assistant._id],
        eligibleGroups: [{ major: 'CS', semester: 3 }, { major: 'DMET', semester: 3 }],
        published: true,
        slots: [
          slot({ assignedStudentCount: 60 }),
          slot({ type: 'tutorial', groupNumber: 2, day: 'Monday', startTime: '10:15', endTime: '11:45', room: 'C7.01', maxCapacity: 25, assignedStudentCount: 25 }),
          slot({ type: 'lab', groupNumber: 3, day: 'Tuesday', startTime: '12:00', endTime: '13:30', room: 'C6.203', maxCapacity: 20, assignedStudentCount: 7 }),
        ],
      });
      await createOffering(networks, source, { slots: [slot({ day: 'Wednesday' })], eligibleGroups: [{ major: 'CS', semester: 5 }] });

      const res = await api.post(body());

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      const { duplication } = res.body.data;
      expect(duplication.source).toEqual({ id: source.id, label: 'Winter 2025/2026' });
      expect(duplication.target).toEqual({ id: target.id, label: 'Winter 2026/2027' });
      expect(duplication.copied.map((item) => item.course.code)).toEqual(['CSEN 301', 'CSEN 503']);
      expect(duplication.copied[0].slotCount).toBe(3);
      expect(duplication.skipped).toEqual([]);
      expect(duplication.conflicts).toEqual([]);

      const copy = await CourseOffering.findOne({ course: dsa._id, academicTerm: target._id });
      expect(copy.id).not.toBe(original.id);
      expect(copy.published).toBe(false);
      expect(copy.createdBy.toString()).toBe(admin.id);
      expect(copy.instructors.map(String)).toEqual([lecturer.id, assistant.id]);
      expect(copy.eligibleGroups.map(({ major, semester }) => ({ major, semester }))).toEqual([
        { major: 'CS', semester: 3 },
        { major: 'DMET', semester: 3 },
      ]);
      const fields = ({ type, groupNumber, day: d, startTime, endTime, room, maxCapacity }) => ({ type, groupNumber, day: d, startTime, endTime, room, maxCapacity });
      expect(copy.slots.map(fields)).toEqual(original.slots.map(fields));
      expect(copy.slots.map((s) => s.assignedStudentCount)).toEqual([0, 0, 0]);
      expect(copy.slots.map((s) => s.remainingCapacity)).toEqual([100, 25, 20]);
      // New slot ids, so nothing that points at the source groups (assignments, requests) points at the copy.
      const sourceSlotIds = new Set(original.slots.map((s) => s.id));
      expect(copy.slots.some((s) => sourceSlotIds.has(s.id))).toBe(false);
    });

    it('leaves the source offerings exactly as they were', async () => {
      const original = await createOffering(dsa, source, { published: true, slots: [slot({ assignedStudentCount: 40 })] });
      const before = (await CourseOffering.findById(original._id)).toObject();

      await api.post(body());

      expect((await CourseOffering.findById(original._id)).toObject()).toEqual(before);
    });

    it('shows the copies in the Req 23 offerings view as drafts with system-calculated remaining capacity', async () => {
      await createOffering(dsa, source, { published: true, slots: [slot({ assignedStudentCount: 90 })] });
      await api.post(body());

      const res = await api.get(`/api/course-offerings?term=${target.id}`);

      expect(res.status).toBe(200);
      expect(res.body.data.offerings).toHaveLength(1);
      const [listed] = res.body.data.offerings;
      expect(listed.published).toBe(false);
      expect(listed.academicTerm.label).toBe('Winter 2026/2027');
      expect(listed.slots[0]).toMatchObject({ assignedStudentCount: 0, maxCapacity: 100, remainingCapacity: 100 });
    });

    it('needs the Administrator to publish a copy (Req 27) before scheduling can use it', async () => {
      await createOffering(dsa, source, { published: true });
      await api.post(body());
      expect(await CourseOffering.countDocuments({ academicTerm: target._id, published: true })).toBe(0);

      const res = await request(app)
        .post('/api/course-offerings/publish')
        .set('Authorization', `Bearer ${signToken(admin)}`)
        .send({ academicTerm: target.id, published: true });

      expect(res.status).toBe(200);
      expect(await CourseOffering.countDocuments({ academicTerm: target._id, published: true })).toBe(1);
    });

    it('never copies schedule assignments, swap or slot-change requests, templates or activity history', async () => {
      const original = await createOffering(dsa, source, { slots: [slot({ assignedStudentCount: 1 })] });
      const student = new mongoose.Types.ObjectId();
      const template = new mongoose.Types.ObjectId();
      // Raw documents: only their links to the source term and offering matter here.
      await ScheduleTemplate.collection.insertOne({ academicTerm: source._id, major: 'CS', semester: 3, studyGroup: 'G1', entries: [{ offering: original._id, lectureSlot: original.slots[0]._id }] });
      await ScheduleAssignment.collection.insertOne({ student, academicTerm: source._id, template });
      await SwapRequest.collection.insertOne({ requester: student, academicTerm: source._id, currentTemplate: template });
      await SlotChangeRequest.collection.insertOne({ student, academicTerm: source._id, offering: original._id, from: { slotId: original.slots[0]._id } });
      await ScheduleActivity.collection.insertOne({ student, academicTerm: source._id, offering: original._id });
      const models = [ScheduleTemplate, ScheduleAssignment, SwapRequest, SlotChangeRequest, ScheduleActivity];
      const counts = () => Promise.all(models.map((model) => model.countDocuments()));
      const before = await counts();

      const res = await api.post(body());

      expect(res.status).toBe(201);
      expect(await counts()).toEqual(before);
      for (const model of models) expect(await model.countDocuments({ academicTerm: target._id })).toBe(0);
    });
  });

  describe('skipping instead of overwriting', () => {
    it('skips a course that already has an offering in the target term and leaves that offering untouched', async () => {
      await createOffering(dsa, source, { instructors: [lecturer._id], slots: [slot({ room: 'H14' })] });
      await createOffering(networks, source, { eligibleGroups: [{ major: 'CS', semester: 5 }], slots: [slot({ day: 'Monday' })] });
      const existing = await createOffering(dsa, target, { published: true, instructors: [assistant._id], slots: [slot({ room: 'H1', day: 'Thursday', assignedStudentCount: 12 })] });
      const before = (await CourseOffering.findById(existing._id)).toObject();

      const res = await api.post(body());

      expect(res.status).toBe(201);
      const { duplication } = res.body.data;
      expect(duplication.copied.map((item) => item.course.code)).toEqual(['CSEN 503']);
      expect(duplication.skipped).toEqual([
        expect.objectContaining({ course: expect.objectContaining({ code: 'CSEN 301' }), reason: 'CSEN 301 already has an offering in Winter 2026/2027.' }),
      ]);
      expect((await CourseOffering.findById(existing._id)).toObject()).toEqual(before);
      expect(await CourseOffering.countDocuments({ course: dsa._id, academicTerm: target._id })).toBe(1);
    });

    it('copies nothing new when the same duplication runs twice', async () => {
      await createOffering(dsa, source);
      await createOffering(networks, source, { eligibleGroups: [{ major: 'CS', semester: 5 }], slots: [slot({ day: 'Monday' })] });
      const first = await api.post(body());
      expect(first.status).toBe(201);
      const afterFirst = await CourseOffering.find({ academicTerm: target._id }).lean();

      const second = await api.post(body());

      expect(second.status).toBe(200);
      expect(second.body.data.duplication.copied).toEqual([]);
      expect(second.body.data.duplication.skipped.map((item) => item.reason)).toEqual([
        'CSEN 301 already has an offering in Winter 2026/2027.',
        'CSEN 503 already has an offering in Winter 2026/2027.',
      ]);
      expect(second.body.data.duplication.conflicts).toEqual([]);
      expect(await CourseOffering.find({ academicTerm: target._id }).lean()).toEqual(afterFirst);
    });

    it('creates exactly one copy per course when two duplications run at the same moment', async () => {
      await createOffering(dsa, source);
      await createOffering(networks, source, { eligibleGroups: [{ major: 'CS', semester: 5 }], slots: [slot({ day: 'Monday' })] });

      const results = await Promise.all([api.post(body()), api.post(body())]);

      results.forEach((res) => expect([200, 201, 409]).toContain(res.status));
      expect(await CourseOffering.countDocuments({ academicTerm: target._id })).toBe(2);
      const copied = results.filter((res) => res.status !== 409).flatMap((res) => res.body.data.duplication.copied);
      expect(copied).toHaveLength(2);
    });

    it("skips a course that isn't offered in the target term's season", async () => {
      const spring = await createTerm(TERMS.spring2026);
      const winterOnly = await createCourse('CSEN 401');
      const both = await createCourse('CSEN 402', { seasons: ['Winter', 'Spring'] });
      await createOffering(winterOnly, source);
      await createOffering(both, source, { slots: [slot({ day: 'Monday' })] });

      const res = await api.post(body({ targetTerm: spring.id }));

      expect(res.status).toBe(201);
      expect(res.body.data.duplication.copied.map((item) => item.course.code)).toEqual(['CSEN 402']);
      expect(res.body.data.duplication.skipped.map((item) => item.reason)).toEqual([
        "CSEN 401 is offered in Winter only, so it can't be offered in Spring 2025/2026.",
      ]);
    });

    it("reports an offering whose stored data no longer passes the offering rules instead of failing the whole copy", async () => {
      await createOffering(dsa, source);
      // Written past the model's validation, the way an old import or direct seed could have.
      const broken = await createOffering(networks, source, { eligibleGroups: [{ major: 'CS', semester: 5 }], slots: [slot({ day: 'Monday' })] });
      await CourseOffering.collection.updateOne({ _id: broken._id }, { $set: { eligibleGroups: [] } });

      const res = await api.post(body());

      expect(res.status).toBe(201);
      expect(res.body.data.duplication.copied.map((item) => item.course.code)).toEqual(['CSEN 301']);
      expect(res.body.data.duplication.skipped).toEqual([
        expect.objectContaining({ reason: "CSEN 503 couldn't be copied: At least one eligible group is required." }),
      ]);
    });

    it.each([
      ['a capacity over the limit', [slot({ day: 'Monday', maxCapacity: 5000 })], "lecture group 1's capacity must be a whole number from 1 to 1000."],
      ['a room name over the limit', [slot({ day: 'Monday', room: 'R'.repeat(31) })], "lecture group 1's room is longer than 30 characters."],
      ['a group number over the limit', [slot({ day: 'Monday', groupNumber: 500 })], "lecture group 500's group number must be a whole number from 1 to 99."],
      [
        'a lecture overlapping its own tutorial',
        [slot({ day: 'Monday' }), slot({ type: 'tutorial', day: 'Monday', startTime: '09:00', endTime: '10:30', room: 'C7.01' })],
        'lecture group 1 clashes with tutorial group 1 of the same offering.',
      ],
    ])('skips a source offering with %s, so every copy stays editable under Req 25', async (_name, slots, problem) => {
      await createOffering(dsa, source);
      await createOffering(networks, source, { eligibleGroups: [{ major: 'CS', semester: 5 }], slots });

      const res = await api.post(body());

      expect(res.status).toBe(201);
      expect(res.body.data.duplication.copied.map((item) => item.course.code)).toEqual(['CSEN 301']);
      expect(res.body.data.duplication.skipped.map((item) => item.reason)).toEqual([`CSEN 503 couldn't be copied: ${problem}`]);
      expect(await CourseOffering.countDocuments({ course: networks._id, academicTerm: target._id })).toBe(0);
    });

    it('copies around stored data with a missing room or an empty instructor entry instead of failing', async () => {
      const kept = await createOffering(dsa, source, { instructors: [lecturer._id] });
      await CourseOffering.collection.updateOne({ _id: kept._id }, { $set: { instructors: [lecturer._id, null] } });
      const roomless = await createOffering(networks, source, { eligibleGroups: [{ major: 'CS', semester: 5 }], slots: [slot({ day: 'Monday' })] });
      await CourseOffering.collection.updateOne({ _id: roomless._id }, { $unset: { 'slots.0.room': '' } });
      // An offering already in the target term with a slot missing its room.
      const existing = await createOffering(await createCourse('CSEN 701'), target);
      await CourseOffering.collection.updateOne({ _id: existing._id }, { $unset: { 'slots.0.room': '' } });

      const res = await api.post(body());

      expect(res.status).toBe(201);
      const { duplication } = res.body.data;
      expect(duplication.copied.map((item) => item.course.code)).toEqual(['CSEN 301']);
      expect(duplication.skipped.map((item) => item.reason)).toEqual(["CSEN 503 couldn't be copied: lecture group 1 has no room."]);
      expect(duplication.conflicts).toEqual([]);
      expect(duplication.droppedInstructors).toEqual([]);
      const copy = await CourseOffering.findOne({ course: dsa._id, academicTerm: target._id });
      expect(copy.instructors.map(String)).toEqual([lecturer.id]);
    });
  });

  describe('flagging conflicts', () => {
    it('copies an offering whose room is already taken at that time, and flags the clash', async () => {
      const elsewhere = await createCourse('CSEN 701');
      await createOffering(dsa, source, { slots: [slot({ room: 'H13', startTime: '08:30', endTime: '10:00' })] });
      await createOffering(elsewhere, target, { slots: [slot({ room: ' h13', startTime: '09:00', endTime: '10:30' })] });

      const res = await api.post(body());

      expect(res.status).toBe(201);
      const { duplication } = res.body.data;
      expect(duplication.copied).toHaveLength(1);
      expect(duplication.conflicts).toEqual([
        {
          type: 'room',
          room: 'H13',
          offerings: [
            { id: duplication.copied[0].id, code: 'CSEN 301' },
            { id: expect.any(String), code: 'CSEN 701' },
          ],
          message: 'Room H13 is double-booked: CSEN 301 lecture group 1 (Sunday 08:30–10:00) overlaps CSEN 701 lecture group 1 (Sunday 09:00–10:30).',
        },
      ]);
    });

    it('flags an instructor who would teach two offerings at the same time', async () => {
      const elsewhere = await createCourse('CSEN 701');
      await createOffering(dsa, source, { instructors: [lecturer._id], slots: [slot({ room: 'H13' })] });
      await createOffering(elsewhere, target, {
        instructors: [lecturer._id],
        slots: [slot({ type: 'tutorial', groupNumber: 4, room: 'C7.02', startTime: '09:45', endTime: '11:15' })],
      });

      const res = await api.post(body());

      expect(res.body.data.duplication.conflicts).toEqual([
        expect.objectContaining({
          type: 'instructor',
          instructor: { id: lecturer.id, fullName: 'Dr. Lina Lecturer' },
          message:
            'Dr. Lina Lecturer teaches both CSEN 301 and CSEN 701 at the same time: CSEN 301 lecture group 1 (Sunday 08:30–10:00) overlaps CSEN 701 tutorial group 4 (Sunday 09:45–11:15).',
        }),
      ]);
    });

    it('flags clashes between two copies, but not clashes the target term already had', async () => {
      const a = await createCourse('CSEN 601');
      const b = await createCourse('CSEN 602');
      await createOffering(dsa, source, { instructors: [lecturer._id], slots: [slot({ room: 'H13' })] });
      await createOffering(networks, source, { instructors: [lecturer._id], eligibleGroups: [{ major: 'CS', semester: 5 }], slots: [slot({ room: 'H14' })] });
      // Already clashing in the target before the copy, on another day.
      await createOffering(a, target, { slots: [slot({ day: 'Thursday', room: 'H2' })] });
      await createOffering(b, target, { slots: [slot({ day: 'Thursday', room: 'H2' })] });

      const res = await api.post(body());

      const { conflicts } = res.body.data.duplication;
      expect(conflicts).toHaveLength(1);
      expect(conflicts[0]).toMatchObject({ type: 'instructor', offerings: [{ code: 'CSEN 301' }, { code: 'CSEN 503' }] });
    });

    it('reports no conflict for back-to-back slots or the same time in different rooms', async () => {
      const elsewhere = await createCourse('CSEN 701');
      await createOffering(dsa, source, { instructors: [lecturer._id], slots: [slot({ room: 'H13', startTime: '08:30', endTime: '10:00' })] });
      await createOffering(elsewhere, target, {
        instructors: [lecturer._id],
        slots: [slot({ room: 'H13', startTime: '10:00', endTime: '11:30' }), slot({ type: 'tutorial', room: 'H14', day: 'Monday' })],
      });

      const res = await api.post(body());

      expect(res.status).toBe(201);
      expect(res.body.data.duplication.conflicts).toEqual([]);
    });

    it('leaves off an instructor who is no longer an instructor, and says so', async () => {
      const formerStaff = await User.create({
        fullName: 'Nour Former',
        email: 'nour@student.guc.edu.eg',
        password: PASSWORD,
        role: ROLES.NORMAL_STUDENT,
        studentId: '58-9999',
      });
      const deleted = new mongoose.Types.ObjectId();
      await createOffering(dsa, source, { instructors: [lecturer._id, formerStaff._id, deleted] });

      const res = await api.post(body());

      expect(res.status).toBe(201);
      const copy = await CourseOffering.findOne({ academicTerm: target._id });
      expect(copy.instructors.map(String)).toEqual([lecturer.id]);
      // A note for the Administrator, not a clash.
      expect(res.body.data.duplication.conflicts).toEqual([]);
      expect(res.body.data.duplication.droppedInstructors.map((item) => item.message)).toEqual([
        'Nour Former is no longer an instructor, so they were not assigned to the copy of CSEN 301.',
        'A former instructor is no longer an instructor, so they were not assigned to the copy of CSEN 301.',
      ]);
    });

    it('keeps an instructor listed twice once, and never reports an offering clashing with itself', async () => {
      // Req 22 accepts the same instructor twice, so an older offering can hold it.
      await createOffering(dsa, source, { instructors: [lecturer._id, lecturer._id], slots: [slot(), slot({ type: 'tutorial', day: 'Monday', room: 'C7.01' })] });

      const res = await api.post(body());

      expect(res.status).toBe(201);
      const copy = await CourseOffering.findOne({ academicTerm: target._id });
      expect(copy.instructors.map(String)).toEqual([lecturer.id]);
      expect(res.body.data.duplication.conflicts).toEqual([]);
      expect(res.body.data.duplication.droppedInstructors).toEqual([]);
    });

    it('does not flag an instructor whose only overlap is two parallel tutorial or lab groups', async () => {
      const elsewhere = await createCourse('CSEN 701');
      await createOffering(dsa, source, {
        instructors: [lecturer._id],
        slots: [slot(), slot({ type: 'tutorial', groupNumber: 7, day: 'Monday', room: 'C7.01' })],
      });
      await createOffering(elsewhere, target, {
        instructors: [lecturer._id],
        slots: [slot({ day: 'Tuesday', room: 'H2' }), slot({ type: 'lab', groupNumber: 9, day: 'Monday', room: 'C6.203' })],
      });

      const res = await api.post(body());

      expect(res.status).toBe(201);
      expect(res.body.data.duplication.conflicts).toEqual([]);
    });
  });

  describe('choosing the terms', () => {
    it('refuses to copy a term into itself', async () => {
      await createOffering(dsa, target);

      const res = await api.post(body({ sourceAcademicYear: '2026/2027', sourceSeason: 'Winter' }));

      expectRejected(res, 400, 'The source and target terms are the same. Choose a different target term.');
      expect(await CourseOffering.countDocuments()).toBe(1);
    });

    it('refuses a source term that comes after the target term', async () => {
      const later = await createTerm(TERMS.spring2027);
      await createOffering(dsa, later);

      const res = await api.post(body({ sourceAcademicYear: '2026/2027', sourceSeason: 'Spring' }));

      expectRejected(res, 400, 'Spring 2026/2027 comes after Winter 2026/2027. Copy from an earlier term.');
      expect(await CourseOffering.countDocuments({ academicTerm: target._id })).toBe(0);
    });

    it('says so when the source term has no offerings', async () => {
      const res = await api.post(body());

      expectRejected(res, 404, 'Winter 2025/2026 has no course offerings to copy.');
      expect(await CourseOffering.countDocuments()).toBe(0);
    });

    it('says so when there is no term for the chosen year and season', async () => {
      const res = await api.post(body({ sourceSeason: 'Summer' }));

      expectRejected(res, 400, 'There is no Summer 2025/2026 term to copy from.');
    });

    it.each([
      ['no body', undefined, 'Choose the source academic year.'],
      ['a missing academic year', { sourceAcademicYear: undefined }, 'Choose the source academic year.'],
      ['a malformed academic year', { sourceAcademicYear: '2025-2026' }, 'Academic year must be two consecutive years, like 2025/2026.'],
      ['non-consecutive years', { sourceAcademicYear: '2025/2027' }, 'Academic year must be two consecutive years, like 2025/2026.'],
      ['an academic year that is not a string', { sourceAcademicYear: { $ne: null } }, 'Choose the source academic year.'],
      ['a missing season', { sourceSeason: '' }, 'Choose the source season.'],
      ['an unknown season', { sourceSeason: 'Autumn' }, 'Season must be Winter, Spring or Summer.'],
      ['a missing target term', { targetTerm: undefined }, 'Choose the target term.'],
      ['a malformed target term', { targetTerm: 'not-an-id' }, 'Target term not found.'],
      ['a target term that is an object', { targetTerm: { $ne: null } }, 'Target term not found.'],
      ['an unknown target term', { targetTerm: new mongoose.Types.ObjectId().toString() }, 'Target term not found.'],
    ])('rejects %s with a clear message', async (_name, overrides, message) => {
      await createOffering(dsa, source);

      const res = await api.post(overrides === undefined ? undefined : body(overrides));

      expectRejected(res, 400, message);
      expect(await CourseOffering.countDocuments()).toBe(1);
    });
  });

  describe('who may duplicate', () => {
    it.each([
      ['coordinator', { fullName: 'Test Coordinator', email: 'coord1@guc.edu.eg', role: ROLES.COORDINATOR }],
      ['advisor', { fullName: 'Test Advisor', email: 'advisor1@guc.edu.eg', role: ROLES.ADVISOR }],
      ['normal student', { fullName: 'Normal Student', email: 'stu1@student.guc.edu.eg', role: ROLES.NORMAL_STUDENT, studentId: '58-1001' }],
      ['advising student', { fullName: 'Advising Student', email: 'stu2@student.guc.edu.eg', role: ROLES.ADVISING_STUDENT, studentId: '58-1002' }],
    ])('refuses a %s and copies nothing', async (_role, fields) => {
      const user = await User.create({ ...fields, password: PASSWORD });
      await createOffering(dsa, source);

      const res = await as(user).post(body());

      expectRejected(res, 403, 'You do not have permission to do that.');
      expect(await CourseOffering.countDocuments({ academicTerm: target._id })).toBe(0);
    });

    it('refuses a request without a token', async () => {
      await createOffering(dsa, source);

      const res = await as(null).post(body());

      expectRejected(res, 401, 'You must be logged in to do that.');
      expect(await CourseOffering.countDocuments({ academicTerm: target._id })).toBe(0);
    });

    it('refuses a deactivated Administrator', async () => {
      await createOffering(dsa, source);
      await User.updateOne({ _id: admin._id }, { isActive: false });

      const res = await api.post(body());

      expectRejected(res, 401);
      expect(await CourseOffering.countDocuments({ academicTerm: target._id })).toBe(0);
    });
  });
});

// The conflict rules on their own, without the database.
describe('offering conflict rules', () => {
  const offering = (id, slots, instructors = []) => ({ id, code: id.toUpperCase(), instructors, slots });

  it('ignores clashes between offerings that were not copied', () => {
    const offerings = [offering('a', [slot()]), offering('b', [slot()])];
    expect(findRoomConflicts(offerings, new Set())).toEqual([]);
    expect(findRoomConflicts(offerings, new Set(['b']))).toHaveLength(1);
  });

  it('only counts the same day as a clash', () => {
    const offerings = [offering('a', [slot()]), offering('b', [slot({ day: 'Monday' })])];
    expect(findRoomConflicts(offerings, new Set(['a']))).toEqual([]);
  });

  it('reports an instructor clash once per pair of offerings, however many slots overlap', () => {
    const person = { id: 'p1', fullName: 'P One' };
    const offerings = [
      offering('a', [slot(), slot({ type: 'tutorial', room: 'X', day: 'Monday' })], [person]),
      offering('b', [slot({ room: 'Y' }), slot({ type: 'lab', room: 'Z', day: 'Monday' })], [person]),
    ];
    expect(findInstructorConflicts(offerings, new Set(['a']))).toHaveLength(1);
  });

  it('needs a lecture on one side for an instructor clash', () => {
    const person = { id: 'p1', fullName: 'P One' };
    const offerings = [
      offering('a', [slot({ type: 'tutorial', room: 'X' })], [person]),
      offering('b', [slot({ type: 'lab', room: 'Y' })], [person]),
    ];
    expect(findInstructorConflicts(offerings, new Set(['a']))).toEqual([]);
  });

  it('never reports an offering clashing with itself', () => {
    const person = { id: 'p1', fullName: 'P One' };
    const a = offering('a', [slot()], [person, person]);
    expect(findInstructorConflicts([a, a], new Set(['a']))).toEqual([]);
  });

  it('leaves out slots it cannot compare instead of failing', () => {
    const person = { id: 'p1', fullName: 'P One' };
    const offerings = [
      offering('a', [slot({ room: undefined }), slot({ startTime: undefined })], [person]),
      offering('b', [slot()], [person]),
    ];
    expect(findRoomConflicts(offerings, new Set(['a']))).toEqual([]);
    expect(findInstructorConflicts(offerings, new Set(['a']))).toHaveLength(1);
  });
});
