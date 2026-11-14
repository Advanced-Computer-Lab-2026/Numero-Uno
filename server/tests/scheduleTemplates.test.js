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
const ScheduleAssignment = require('../models/ScheduleAssignment');
const Notification = require('../models/Notification');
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

const publishedTemplate = async (scene, overrides = {}) => {
  const template = await createTemplate(scene, overrides);
  const res = await as(scene.coordinator).post(`${URL}/${template.id}/publish`, { published: true });
  expect(res.status).toBe(200);
  return res.body.data.template;
};

const seats = async (offering, type, groupNumber) => {
  const fresh = await CourseOffering.findById(offering._id);
  return fresh.slots.find((s) => s.type === type && s.groupNumber === groupNumber).assignedStudentCount;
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

  it('gives Coordinators published scheduling inputs without granting Administrator access', async () => {
    const scene = await makeScene();
    await CourseOffering.updateOne({ _id: scene.second._id }, { published: false });
    const res = await as(scene.coordinator).get(`${URL}/available-offerings?term=${scene.term.id}`);
    expect(res.status).toBe(200);
    expect(res.body.data.offerings.map((offering) => offering._id)).toEqual([scene.first.id]);
    expect(res.body.data.offerings[0].course.code).toBe('CSEN 401');
    expect(res.body.data.offerings[0]).not.toHaveProperty('instructors');
    expect((await as(scene.coordinator).get('/api/course-offerings')).status).toBe(403);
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
      assignedStudentCount: 0,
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

describe('Req 29 update a standard schedule template', () => {
  it("changes a draft's group and slots", async () => {
    const scene = await makeScene();
    const template = await createTemplate(scene);

    const res = await as(scene.coordinator).patch(`${URL}/${template.id}`, {
      studyGroup: 'G7',
      entries: entriesFor(scene, { firstTutorial: 2 }),
    });

    expect(res.status).toBe(200);
    expect(res.body.data.template).toMatchObject({ studyGroup: 'G7', entries: [{ tutorial: { groupNumber: 2 } }, {}] });
  });

  it('applies the same rules as creating', async () => {
    const scene = await makeScene();
    const template = await createTemplate(scene);
    await createTemplate(scene, { studyGroup: 'G2' });
    const patch = (body) => as(scene.coordinator).patch(`${URL}/${template.id}`, body);

    expect((await patch({ studyGroup: 'G2' })).status).toBe(409);
    expect((await patch({ entries: entriesFor(scene, { secondTutorial: 1 }) })).status).toBe(409);
    expect((await patch({ semester: 5 })).body.error).toMatch(/not offered to CS semester 5/);
    expect((await as(scene.coordinator).patch(`${URL}/${new mongoose.Types.ObjectId()}`, {})).status).toBe(404);
    expect((await ScheduleTemplate.findById(template.id)).studyGroup).toBe('G1');
  });

  it('cannot empty a published template', async () => {
    const scene = await makeScene();
    const template = await publishedTemplate(scene);
    const res = await as(scene.coordinator).patch(`${URL}/${template.id}`, { entries: [] });
    expect(res.status).toBe(400);
  });

  it("moves assigned students' seats to the new slots and notifies them", async () => {
    const scene = await makeScene();
    const template = await publishedTemplate(scene);
    const student = await createStudent();
    await as(scene.coordinator).post(`${URL}/${template.id}/students`, { studentIds: [student.id] });
    expect(await seats(scene.first, 'tutorial', 1)).toBe(1);

    const res = await as(scene.coordinator).patch(`${URL}/${template.id}`, {
      entries: entriesFor(scene, { firstTutorial: 2 }),
    });

    expect(res.status).toBe(200);
    expect(await seats(scene.first, 'tutorial', 1)).toBe(0);
    expect(await seats(scene.first, 'tutorial', 2)).toBe(1);
    expect(await seats(scene.first, 'lecture', 1)).toBe(1);
    expect(await Notification.countDocuments({ recipient: student._id, message: /was updated/ })).toBe(1);
  });

  it('refuses to change the group while students follow it', async () => {
    const scene = await makeScene();
    const template = await publishedTemplate(scene);
    const student = await createStudent();
    await as(scene.coordinator).post(`${URL}/${template.id}/students`, { studentIds: [student.id] });

    const res = await as(scene.coordinator).patch(`${URL}/${template.id}`, { studyGroup: 'G9' });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/Reassign this group's 1 student/);
  });

  it('keeps every seat count unchanged when a new slot is full', async () => {
    const scene = await makeScene();
    const template = await publishedTemplate(scene, { entries: entriesFor(scene, { firstTutorial: 2 }) });
    const students = await Promise.all([createStudent(), createStudent(), createStudent()]);
    await as(scene.coordinator).post(`${URL}/${template.id}/students`, { studentIds: students.map((s) => s.id) });

    // Tutorial 1 has 2 seats, the group has 3 students.
    const res = await as(scene.coordinator).patch(`${URL}/${template.id}`, { entries: entriesFor(scene) });

    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/CSEN 401 tutorial group 1 has 2 seats left, but 3 are needed/);
    expect(await seats(scene.first, 'tutorial', 1)).toBe(0);
    expect(await seats(scene.first, 'tutorial', 2)).toBe(3);
  });
});

describe('publishing a template', () => {
  it('publishes and unpublishes', async () => {
    const scene = await makeScene();
    const template = await publishedTemplate(scene);
    expect(template.published).toBe(true);

    const res = await as(scene.coordinator).post(`${URL}/${template.id}/publish`, { published: false });
    expect(res.body.data.template.published).toBe(false);
  });

  it('needs at least one course and a boolean', async () => {
    const scene = await makeScene();
    const template = await createTemplate(scene, { entries: [] });
    expect((await as(scene.coordinator).post(`${URL}/${template.id}/publish`, { published: true })).status).toBe(400);
    expect((await as(scene.coordinator).post(`${URL}/${template.id}/publish`, { published: 'yes' })).status).toBe(400);
  });

  it('re-checks the courses, which may have changed since they were saved', async () => {
    const scene = await makeScene();
    const template = await createTemplate(scene);
    await CourseOffering.updateOne({ _id: scene.second._id }, { published: false });

    const res = await as(scene.coordinator).post(`${URL}/${template.id}/publish`, { published: true });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/CSEN 402 offering is not published/);
  });

  it('cannot unpublish while students follow the template', async () => {
    const scene = await makeScene();
    const template = await publishedTemplate(scene);
    const student = await createStudent();
    await as(scene.coordinator).post(`${URL}/${template.id}/students`, { studentIds: [student.id] });

    const res = await as(scene.coordinator).post(`${URL}/${template.id}/publish`, { published: false });
    expect(res.status).toBe(409);
  });
});

describe('Req 30 assign or reassign normal students to a standard schedule group', () => {
  it('accepts a full batch of 500 IDs for validation instead of failing at the JSON size limit', async () => {
    const scene = await makeScene();
    const template = await publishedTemplate(scene);
    const studentIds = Array.from({ length: 500 }, () => new mongoose.Types.ObjectId().toString());
    const res = await as(scene.coordinator).post(`${URL}/${template.id}/students`, { studentIds });
    expect(res.status).toBe(404);
    expect(res.body.error).toMatch(/not found or are not active normal students/);
    expect(await ScheduleAssignment.countDocuments()).toBe(0);
  });

  it('only assigns to a published template', async () => {
    const scene = await makeScene();
    const template = await createTemplate(scene);
    const student = await createStudent();

    const res = await as(scene.coordinator).post(`${URL}/${template.id}/students`, { studentIds: [student.id] });
    expect(res.status).toBe(409);
    expect(await ScheduleAssignment.countDocuments()).toBe(0);
  });

  it("assigns students, taking a seat in each of the group's slots", async () => {
    const scene = await makeScene();
    const template = await publishedTemplate(scene);
    const [a, b] = await Promise.all([createStudent(), createStudent()]);

    const res = await as(scene.coordinator).post(`${URL}/${template.id}/students`, { studentIds: [a.id, b.id] });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ assigned: 2, unchanged: 0 });
    expect(res.body.data.students.every((s) => s.assignedTemplate?.studyGroup === 'G1')).toBe(true);
    expect(await seats(scene.first, 'tutorial', 1)).toBe(2);
    expect(await seats(scene.second, 'tutorial', 2)).toBe(2);
    expect(await seats(scene.second, 'tutorial', 1)).toBe(0);
    expect(await User.findById(a.id)).toMatchObject({ studyGroup: 'G1', scheduleStatus: 'Schedule Assigned' });
    expect(await Notification.countDocuments({ recipient: a._id, type: 'schedule' })).toBe(1);
    expect((await as(scene.coordinator).get(`${URL}/${template.id}`)).body.data.template.assignedStudentCount).toBe(2);
  });

  it('reassigns a student to another group, releasing their old seats', async () => {
    const scene = await makeScene();
    const g1 = await publishedTemplate(scene);
    const g2 = await publishedTemplate(scene, { studyGroup: 'G2', entries: entriesFor(scene, { firstTutorial: 2 }) });
    const student = await createStudent();
    await as(scene.coordinator).post(`${URL}/${g1.id}/students`, { studentIds: [student.id] });

    const res = await as(scene.coordinator).post(`${URL}/${g2.id}/students`, { studentIds: [student.id] });

    expect(res.body.data).toMatchObject({ assigned: 1, unchanged: 0 });
    expect(await ScheduleAssignment.countDocuments({ student: student._id })).toBe(1);
    expect(await seats(scene.first, 'tutorial', 1)).toBe(0);
    expect(await seats(scene.first, 'tutorial', 2)).toBe(1);
    expect(await seats(scene.first, 'lecture', 1)).toBe(1); // shared by both groups: still one seat
    expect((await User.findById(student.id)).studyGroup).toBe('G2');
    expect(res.body.data.template.assignedStudentCount).toBe(1);
    const weekly = await as(student).get(`${URL}/weekly`);
    expect(weekly.status).toBe(200);
    expect(weekly.body.data.group.studyGroup).toBe('G2');
    expect(weekly.body.data.schedule.slots.find((s) => s.courseCode === 'CSEN 401' && s.type === 'tutorial').groupNumber).toBe(2);
  });

  it('leaves students who are already in the group as they are', async () => {
    const scene = await makeScene();
    const template = await publishedTemplate(scene);
    const student = await createStudent();
    await as(scene.coordinator).post(`${URL}/${template.id}/students`, { studentIds: [student.id] });

    const res = await as(scene.coordinator).post(`${URL}/${template.id}/students`, { studentIds: [student.id] });
    expect(res.body.data).toMatchObject({ assigned: 0, unchanged: 1 });
    expect(await seats(scene.first, 'tutorial', 1)).toBe(1);
  });

  it('assigns nobody when a slot does not have enough seats', async () => {
    const scene = await makeScene();
    const template = await publishedTemplate(scene);
    const students = await Promise.all([createStudent(), createStudent(), createStudent()]);

    const res = await as(scene.coordinator).post(`${URL}/${template.id}/students`, { studentIds: students.map((s) => s.id) });

    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/tutorial group 1 has 2 seats left, but 3 are needed/);
    expect(await ScheduleAssignment.countDocuments()).toBe(0);
    expect(await seats(scene.first, 'lecture', 1)).toBe(0);
    expect(await seats(scene.first, 'tutorial', 1)).toBe(0);
  });

  it('rolls back seats and assignments if updating the student profile fails', async () => {
    const scene = await makeScene();
    const template = await publishedTemplate(scene);
    const student = await createStudent();
    const failure = jest.spyOn(User, 'updateMany').mockRejectedValueOnce(new Error('Injected profile write failure'));
    try {
      const res = await as(scene.coordinator).post(`${URL}/${template.id}/students`, { studentIds: [student.id] });
      expect(res.status).toBe(500);
      expect(await ScheduleAssignment.countDocuments()).toBe(0);
      expect(await seats(scene.first, 'lecture', 1)).toBe(0);
      expect(await seats(scene.first, 'tutorial', 1)).toBe(0);
      expect((await User.findById(student.id)).scheduleStatus).toBe('Not submitted');
    } finally {
      failure.mockRestore();
    }
  });

  it('does not double-count seats when the same student is assigned concurrently', async () => {
    const scene = await makeScene();
    const template = await publishedTemplate(scene);
    const student = await createStudent();
    const responses = await Promise.all([1, 2].map(() =>
      as(scene.coordinator).post(`${URL}/${template.id}/students`, { studentIds: [student.id] })));
    expect(responses.map((res) => res.status)).toEqual([200, 200]);
    expect(await ScheduleAssignment.countDocuments()).toBe(1);
    expect(await seats(scene.first, 'lecture', 1)).toBe(1);
    expect(await seats(scene.first, 'tutorial', 1)).toBe(1);
  });

  it('only takes active normal students of the same major and semester', async () => {
    const scene = await makeScene();
    const template = await publishedTemplate(scene);
    const assign = (student) =>
      as(scene.coordinator).post(`${URL}/${template.id}/students`, { studentIds: [student.id ?? student] });

    const dmet = await createStudent({ major: 'DMET' });
    const res = await assign(dmet);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/is DMET semester 4, but this group is CS semester 4/);

    expect((await assign(await createStudent({ role: ROLES.ADVISING_STUDENT }))).status).toBe(404);
    expect((await assign(await createStudent({ isActive: false }))).status).toBe(404);
    expect((await assign('not-an-id')).status).toBe(400);
    expect((await as(scene.coordinator).post(`${URL}/${template.id}/students`, { studentIds: [] })).status).toBe(400);
    expect(await ScheduleAssignment.countDocuments()).toBe(0);
  });

  it("lists the group's eligible students with the group each follows", async () => {
    const scene = await makeScene();
    const g1 = await publishedTemplate(scene);
    const g2 = await publishedTemplate(scene, { studyGroup: 'G2', entries: entriesFor(scene, { firstTutorial: 2 }) });
    const inG1 = await createStudent();
    const free = await createStudent();
    await createStudent({ currentSemester: 5 });
    await as(scene.coordinator).post(`${URL}/${g1.id}/students`, { studentIds: [inG1.id] });

    const res = await as(scene.coordinator).get(`${URL}/${g2.id}/students`);

    expect(res.status).toBe(200);
    const byId = Object.fromEntries(res.body.data.students.map((s) => [s.id, s]));
    expect(Object.keys(byId).sort()).toEqual([inG1.id, free.id].sort());
    expect(byId[inG1.id].assignedTemplate).toEqual({ id: g1.id, studyGroup: 'G1' });
    expect(byId[free.id].assignedTemplate).toBeNull();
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
