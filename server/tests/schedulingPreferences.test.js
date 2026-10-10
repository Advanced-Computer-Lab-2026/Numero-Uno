const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv();

const request = require('supertest');
const app = require('../app');
const User = require('../models/User');
const AcademicTerm = require('../models/AcademicTerm');
const SchedulingPreference = require('../models/SchedulingPreference');
const { ROLES } = require('../constants/roles');
const { signToken } = require('../services/tokenService');

const PASSWORD = 'Correct-Horse-1';
const PATH = '/api/scheduling-preferences/me';

const createUser = (overrides = {}) =>
  User.create({
    fullName: 'Mariam Student', email: 'mariam@student.guc.edu.eg', password: PASSWORD,
    role: ROLES.ADVISING_STUDENT, studentId: '64-12345', major: 'CS', ...overrides,
  });
const get = (user) => request(app).get(PATH).set('Authorization', `Bearer ${signToken(user)}`);
const put = (user, body) => request(app).put(PATH).set('Authorization', `Bearer ${signToken(user)}`).send(body);

const DAY = 24 * 60 * 60 * 1000;
const isoDay = (date) => date.toISOString().slice(0, 10);

// A term whose advising deadline is `deadlineInDays` from now (negative = already passed).
const createTerm = (deadlineInDays, academicYear = '2030/2031', season = 'Winter') => {
  const deadline = new Date(Date.now() + deadlineInDays * DAY);
  return AcademicTerm.create({
    season,
    academicYear,
    termStart: isoDay(new Date(deadline.getTime() - 10 * DAY)),
    teachingStart: isoDay(new Date(deadline.getTime() - 5 * DAY)),
    teachingEnd: isoDay(new Date(deadline.getTime() + 60 * DAY)),
    termEnd: isoDay(new Date(deadline.getTime() + 70 * DAY)),
    advisingDeadline: deadline,
    swapDeadline: deadline,
  });
};

const VALID = {
  items: [
    { type: 'day-off', day: 'Thursday' },
    { type: 'avoided-time', startTime: '08:15', endTime: '10:00' },
    { type: 'preferred-group', groupNumber: 4 },
    { type: 'preferred-day', day: 'Sunday' },
  ],
  note: '  I work part-time on Thursdays.  ',
};

beforeAll(connect);
beforeEach(clear);
afterAll(async () => {
  await clear();
  await disconnect();
});

describe('Req 57 submit or update scheduling preferences', () => {
  it('starts empty and shows the term and its advising deadline', async () => {
    const student = await createUser();
    await createTerm(5);
    const res = await get(student);
    expect(res.status).toBe(200);
    expect(res.body.data.preferences).toBeNull();
    expect(res.body.data.term).toMatchObject({ label: 'Winter 2030/2031', deadlinePassed: false });
  });

  it('saves preferences ranked in the order given', async () => {
    const student = await createUser();
    await createTerm(5);
    const res = await put(student, VALID);
    expect(res.status).toBe(200);

    const { preferences } = res.body.data;
    expect(preferences.items).toEqual([
      { type: 'day-off', priority: 1, day: 'Thursday' },
      { type: 'avoided-time', priority: 2, startTime: '08:15', endTime: '10:00' },
      { type: 'preferred-group', priority: 3, groupNumber: 4 },
      { type: 'preferred-day', priority: 4, day: 'Sunday' },
    ]);
    expect(preferences.note).toBe('I work part-time on Thursdays.');
    expect(preferences.updatedAt).toBeDefined();
    expect((await get(student)).body.data.preferences.items).toHaveLength(4);
  });

  it('updates the same record when submitted again, re-ranking it', async () => {
    const student = await createUser();
    await createTerm(5);
    await put(student, VALID);
    const res = await put(student, { items: [VALID.items[3], VALID.items[0]], note: '' });
    expect(res.status).toBe(200);
    expect(res.body.data.preferences.items.map((item) => [item.type, item.priority])).toEqual([
      ['preferred-day', 1],
      ['day-off', 2],
    ]);
    expect(await SchedulingPreference.countDocuments()).toBe(1);
  });

  it('uses the term whose advising deadline comes next', async () => {
    const student = await createUser();
    await createTerm(-3, '2029/2030');
    await createTerm(40, '2031/2032');
    await createTerm(8, '2030/2031');
    expect((await get(student)).body.data.term.label).toBe('Winter 2030/2031');
  });

  it('blocks changes after the advising deadline but still shows what was submitted', async () => {
    const student = await createUser();
    const term = await createTerm(-1);
    await SchedulingPreference.create({ student: student._id, academicTerm: term._id, items: [], note: 'Earlier' });

    const res = await put(student, VALID);
    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/advising deadline/);

    const view = await get(student);
    expect(view.body.data.term.deadlinePassed).toBe(true);
    expect(view.body.data.preferences.note).toBe('Earlier');
  });

  it('returns 404 when no academic term exists', async () => {
    const student = await createUser();
    expect((await put(student, VALID)).status).toBe(404);
    expect((await get(student)).body.data).toEqual({ term: null, preferences: null });
  });
});

describe('Req 57 preference validation', () => {
  let student;
  beforeEach(async () => {
    student = await createUser();
    await createTerm(5);
  });

  const rejects = async (body, message) => {
    const res = await put(student, body);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(message);
    expect(await SchedulingPreference.countDocuments()).toBe(0);
  };

  it('needs a known type and its details', async () => {
    await rejects({ items: [{ type: 'teleport' }] }, /preference type/);
    await rejects({ items: [{ type: 'preferred-day', day: 'Friday' }] }, /choose a day/);
    await rejects({ items: [{ type: 'preferred-time', startTime: '10:00' }] }, /start and end time/);
    await rejects({ items: [{ type: 'avoided-time', startTime: '12:00', endTime: '10:00' }] }, /end time must be after/);
    await rejects({ items: [{ type: 'preferred-group', groupNumber: 0 }] }, /group number/);
  });

  it('rejects duplicates, contradictions and empty submissions', async () => {
    await rejects({ items: [VALID.items[0], VALID.items[0]] }, /repeats/);
    await rejects(
      { items: [{ type: 'preferred-day', day: 'Monday' }, { type: 'day-off', day: 'Monday' }] },
      /Monday cannot be both/,
    );
    await rejects({ items: [], note: '   ' }, /at least one preference or a note/);
    await rejects({ items: [], note: 'x'.repeat(501) }, /at most 500/);
  });

  it('keeps at least one teaching day', async () => {
    const days = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
    await rejects({ items: days.map((day) => ({ type: 'day-off', day })) }, /one teaching day/);
  });
});

describe('Req 57 access', () => {
  it('is only for Advising Students', async () => {
    await createTerm(5);
    const advisor = await createUser({ email: 'adv@guc.edu.eg', role: ROLES.ADVISOR, studentId: undefined });
    const normal = await createUser({ email: 'nora@student.guc.edu.eg', role: ROLES.NORMAL_STUDENT, studentId: '64-99999' });
    expect((await get(advisor)).status).toBe(403);
    expect((await put(normal, VALID)).status).toBe(403);
    expect((await request(app).get(PATH)).status).toBe(401);
  });

  it('keeps each student to their own preferences', async () => {
    await createTerm(5);
    const mine = await createUser();
    const other = await createUser({ email: 'omar@student.guc.edu.eg', studentId: '64-54321' });
    await put(mine, VALID);
    expect((await get(other)).body.data.preferences).toBeNull();
  });
});

describe('Req 58 Advisors and Coordinators view a student\'s preferences', () => {
  const viewPath = (student) => `/api/scheduling-preferences/students/${student.id}`;
  const view = (viewer, student) => request(app).get(viewPath(student)).set('Authorization', `Bearer ${signToken(viewer)}`);

  const makeStaff = async () => ({
    advisor: await createUser({ fullName: 'Dr. Advisor', email: 'adv@guc.edu.eg', role: ROLES.ADVISOR, studentId: undefined }),
    coordinator: await createUser({ fullName: 'Coord', email: 'coord@guc.edu.eg', role: ROLES.COORDINATOR, studentId: undefined }),
  });

  it('shows the latest submitted preferences in priority order with their update time', async () => {
    await createTerm(5);
    const student = await createUser();
    const { advisor, coordinator } = await makeStaff();
    await put(student, VALID);
    await put(student, { items: [VALID.items[2], VALID.items[0]], note: 'Updated' });

    for (const viewer of [advisor, coordinator]) {
      const res = await view(viewer, student);
      expect(res.status).toBe(200);
      expect(res.body.data.term.label).toBe('Winter 2030/2031');
      expect(res.body.data.preferences.items.map((item) => [item.priority, item.type])).toEqual([
        [1, 'preferred-group'],
        [2, 'day-off'],
      ]);
      expect(res.body.data.preferences.note).toBe('Updated');
      expect(res.body.data.preferences.updatedAt).toBeDefined();
    }
  });

  it('returns null preferences when the student submitted none', async () => {
    await createTerm(5);
    const student = await createUser();
    const { advisor } = await makeStaff();
    const res = await view(advisor, student);
    expect(res.status).toBe(200);
    expect(res.body.data.preferences).toBeNull();
  });

  it('is closed to students, administrators and anonymous users', async () => {
    await createTerm(5);
    const student = await createUser();
    const admin = await createUser({ email: 'admin@guc.edu.eg', role: ROLES.ADMINISTRATOR, studentId: undefined });
    expect((await view(student, student)).status).toBe(403);
    expect((await view(admin, student)).status).toBe(403);
    expect((await request(app).get(viewPath(student))).status).toBe(401);
  });

  it('returns 400 for an invalid id and 404 for a non-advising student', async () => {
    await createTerm(5);
    const { advisor } = await makeStaff();
    const res = await request(app)
      .get('/api/scheduling-preferences/students/nope')
      .set('Authorization', `Bearer ${signToken(advisor)}`);
    expect(res.status).toBe(400);
    expect((await view(advisor, advisor)).status).toBe(404);
  });
});
