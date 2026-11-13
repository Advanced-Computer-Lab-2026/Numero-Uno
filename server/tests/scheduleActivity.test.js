const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv(); // must run before the app/services read process.env

const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../app');
const User = require('../models/User');
const ScheduleActivity = require('../models/ScheduleActivity');
const scheduleActivityService = require('../services/scheduleActivityService');
const { ROLES } = require('../constants/roles');
const { signToken } = require('../services/tokenService');

const { ACTIVITY_ACTIONS } = ScheduleActivity;

let counter = 0;
const createStudent = (overrides = {}) => {
  counter += 1;
  return User.create({
    fullName: `Student ${counter}`,
    email: `stu${counter}@student.guc.edu.eg`,
    password: 'Correct-Horse-1',
    role: ROLES.ADVISING_STUDENT,
    studentId: `58-${1000 + counter}`,
    major: 'CS',
    currentSemester: 5,
    ...overrides,
  });
};

const createStaff = (role, overrides = {}) => {
  counter += 1;
  return User.create({
    fullName: `Staff ${counter}`,
    email: `staff${counter}@guc.edu.eg`,
    password: 'Correct-Horse-1',
    role,
    ...overrides,
  });
};

const get = (path, user) => {
  const req = request(app).get(path);
  return user ? req.set('Authorization', `Bearer ${signToken(user)}`) : req;
};

// Entries get their time from the database clock, so tests that care about order set it explicitly.
const at = (entry, iso) => ScheduleActivity.collection.updateOne({ _id: entry._id }, { $set: { createdAt: new Date(iso) } });

beforeAll(connect);
beforeEach(clear);
afterAll(async () => {
  await clear();
  await disconnect();
});

describe('Req 123 recording schedule processing and reopening', () => {
  it('records a processing entry with the student, schedule version and staff member', async () => {
    const student = await createStudent({ studentId: '58-1001', fullName: 'Ahmed Hassan' });
    const advisor = await createStaff(ROLES.ADVISOR, { fullName: 'Dr. Nadia Farouk', email: 'nadia.farouk@guc.edu.eg' });

    const entry = await scheduleActivityService.recordProcessed({ student, scheduleVersion: 1, staff: advisor });

    expect(entry.action).toBe(ACTIVITY_ACTIONS.PROCESSED);
    expect(entry.studentId).toBe('58-1001');
    expect(entry.studentName).toBe('Ahmed Hassan');
    expect(entry.scheduleVersion).toBe(1);
    expect(entry.staff.toObject()).toEqual({
      user: advisor._id,
      fullName: 'Dr. Nadia Farouk',
      email: 'nadia.farouk@guc.edu.eg',
      role: ROLES.ADVISOR,
    });
    expect(entry.reason).toBeUndefined();
    expect(entry.createdAt).toBeInstanceOf(Date);
  });

  it('records a reopening entry with its reason, and accepts ids instead of documents', async () => {
    const student = await createStudent();
    const coordinator = await createStaff(ROLES.COORDINATOR);

    const entry = await scheduleActivityService.recordReopened({
      student: student.id,
      scheduleVersion: 2,
      staff: coordinator.id,
      reason: '  Student failed a prerequisite.  ',
    });

    expect(entry.action).toBe(ACTIVITY_ACTIONS.REOPENED);
    expect(entry.scheduleVersion).toBe(2);
    expect(entry.reason).toBe('Student failed a prerequisite.');
    expect(entry.staff.role).toBe(ROLES.COORDINATOR);
  });

  it.each([undefined, '', '   '])('refuses a reopening without a reason (%p)', async (reason) => {
    const student = await createStudent();
    const advisor = await createStaff(ROLES.ADVISOR);

    await expect(
      scheduleActivityService.recordReopened({ student, scheduleVersion: 1, staff: advisor, reason }),
    ).rejects.toThrow(/reason is required/i);
    expect(await ScheduleActivity.countDocuments()).toBe(0);
  });

  it('ignores a reason given for processing', async () => {
    const student = await createStudent();
    const advisor = await createStaff(ROLES.ADVISOR);

    const entry = await scheduleActivityService.recordProcessed({ student, scheduleVersion: 1, staff: advisor, reason: 'x' });

    expect(entry.reason).toBeUndefined();
  });

  it.each([0, -1, 1.5, '2', undefined])('refuses the schedule version %p', async (scheduleVersion) => {
    const student = await createStudent();
    const advisor = await createStaff(ROLES.ADVISOR);

    await expect(scheduleActivityService.recordProcessed({ student, scheduleVersion, staff: advisor })).rejects.toThrow(
      /schedule version/i,
    );
    expect(await ScheduleActivity.countDocuments()).toBe(0);
  });

  it('refuses an unknown action', async () => {
    const student = await createStudent();
    const advisor = await createStaff(ROLES.ADVISOR);

    await expect(
      scheduleActivityService.record({ student, action: 'deleted', scheduleVersion: 1, staff: advisor }),
    ).rejects.toThrow(/unknown/i);
  });

  it('only records for an Advising Student', async () => {
    const normal = await createStudent({ role: ROLES.NORMAL_STUDENT });
    const advisor = await createStaff(ROLES.ADVISOR);

    await expect(scheduleActivityService.recordProcessed({ student: normal, scheduleVersion: 1, staff: advisor })).rejects.toThrow(
      /advising student not found/i,
    );
    await expect(
      scheduleActivityService.recordProcessed({ student: new mongoose.Types.ObjectId(), scheduleVersion: 1, staff: advisor }),
    ).rejects.toThrow(/advising student not found/i);
    expect(await ScheduleActivity.countDocuments()).toBe(0);
  });

  it('only records an action taken by an Advisor or a Coordinator', async () => {
    const student = await createStudent();
    const admin = await createStaff(ROLES.ADMINISTRATOR);
    const otherStudent = await createStudent();

    for (const staff of [admin, otherStudent, new mongoose.Types.ObjectId()]) {
      await expect(scheduleActivityService.recordProcessed({ student, scheduleVersion: 1, staff })).rejects.toThrow(
        /only an advisor or a coordinator/i,
      );
    }
    expect(await ScheduleActivity.countDocuments()).toBe(0);
  });

  it('keeps the entry as it was recorded when the accounts change afterwards', async () => {
    const student = await createStudent({ studentId: '58-1001' });
    const advisor = await createStaff(ROLES.ADVISOR, { fullName: 'Dr. Old Name' });
    const entry = await scheduleActivityService.recordProcessed({ student, scheduleVersion: 1, staff: advisor });

    await User.updateOne({ _id: advisor._id }, { fullName: 'Dr. New Name' });
    await User.updateOne({ _id: student._id }, { studentId: '58-9999' });

    const stored = await ScheduleActivity.findById(entry._id);
    expect(stored.staff.fullName).toBe('Dr. Old Name');
    expect(stored.studentId).toBe('58-1001');
  });

  it('does not let a saved entry be changed', async () => {
    const student = await createStudent();
    const advisor = await createStaff(ROLES.ADVISOR);
    const entry = await scheduleActivityService.recordProcessed({ student, scheduleVersion: 1, staff: advisor });

    entry.action = ACTIVITY_ACTIONS.REOPENED;
    entry.scheduleVersion = 9;
    entry.staff.fullName = 'Someone Else';
    await entry.save();

    const stored = await ScheduleActivity.findById(entry._id);
    expect(stored.action).toBe(ACTIVITY_ACTIONS.PROCESSED);
    expect(stored.scheduleVersion).toBe(1);
    expect(stored.staff.fullName).toBe(advisor.fullName);
  });
});

describe('Req 123 GET /api/schedule-activity (global history)', () => {
  it('shows every advising student\'s entries, newest first, each with all the required details', async () => {
    const ahmed = await createStudent({ studentId: '58-1001', fullName: 'Ahmed Hassan' });
    const mariam = await createStudent({ studentId: '58-1002', fullName: 'Mariam Khaled' });
    const advisor = await createStaff(ROLES.ADVISOR, { fullName: 'Dr. Nadia Farouk', email: 'nadia.farouk@guc.edu.eg' });
    const coordinator = await createStaff(ROLES.COORDINATOR, { fullName: 'Dr. Tarek Zaki', email: 'tarek.zaki@guc.edu.eg' });

    await at(await scheduleActivityService.recordProcessed({ student: ahmed, scheduleVersion: 1, staff: advisor }), '2026-11-01T09:00:00Z');
    await at(
      await scheduleActivityService.recordReopened({ student: ahmed, scheduleVersion: 1, staff: coordinator, reason: 'Wrong lab group.' }),
      '2026-11-02T09:00:00Z',
    );
    await at(await scheduleActivityService.recordProcessed({ student: mariam, scheduleVersion: 1, staff: advisor }), '2026-11-03T09:00:00Z');

    const res = await get('/api/schedule-activity', coordinator);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.total).toBe(3);
    const { entries } = res.body.data;
    expect(entries.map((e) => [e.student.studentId, e.action, e.scheduleVersion])).toEqual([
      ['58-1002', 'processed', 1],
      ['58-1001', 'reopened', 1],
      ['58-1001', 'processed', 1],
    ]);

    expect(entries[1]).toEqual({
      id: expect.any(String),
      student: { id: ahmed.id, studentId: '58-1001', fullName: 'Ahmed Hassan' },
      action: 'reopened',
      scheduleVersion: 1,
      staff: { fullName: 'Dr. Tarek Zaki', email: 'tarek.zaki@guc.edu.eg', role: ROLES.COORDINATOR },
      reason: 'Wrong lab group.',
      createdAt: '2026-11-02T09:00:00.000Z',
    });
    expect(entries[2].reason).toBeNull();
    expect(entries[2].staff).toEqual({ fullName: 'Dr. Nadia Farouk', email: 'nadia.farouk@guc.edu.eg', role: ROLES.ADVISOR });
  });

  it('returns an empty history when nothing has been recorded', async () => {
    const admin = await createStaff(ROLES.ADMINISTRATOR);

    const res = await get('/api/schedule-activity', admin);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ entries: [], total: 0 });
  });

  it('returns only the newest entries when there are more than the limit, with the full total', async () => {
    const student = await createStudent();
    const advisor = await createStaff(ROLES.ADVISOR);
    const coordinator = await createStaff(ROLES.COORDINATOR);
    const extra = 3;
    const rows = Array.from({ length: scheduleActivityService.LIST_LIMIT + extra }, (_, i) => ({
      student: student._id,
      studentId: student.studentId,
      studentName: student.fullName,
      action: ACTIVITY_ACTIONS.PROCESSED,
      scheduleVersion: i + 1,
      staff: { user: advisor._id, fullName: advisor.fullName, email: advisor.email, role: advisor.role },
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)),
    }));
    await ScheduleActivity.insertMany(rows);

    const res = await get('/api/schedule-activity', coordinator);

    expect(res.body.data.total).toBe(scheduleActivityService.LIST_LIMIT + extra);
    expect(res.body.data.entries).toHaveLength(scheduleActivityService.LIST_LIMIT);
    expect(res.body.data.entries[0].scheduleVersion).toBe(scheduleActivityService.LIST_LIMIT + extra);
  });

  it.each([ROLES.COORDINATOR, ROLES.ADMINISTRATOR])('is open to a %s', async (role) => {
    const res = await get('/api/schedule-activity', await createStaff(role));

    expect(res.status).toBe(200);
  });

  it.each([ROLES.ADVISOR, ROLES.ADVISING_STUDENT, ROLES.NORMAL_STUDENT])('returns 403 for a %s', async (role) => {
    const user = role === ROLES.ADVISOR ? await createStaff(role) : await createStudent({ role });

    const res = await get('/api/schedule-activity', user);

    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
    expect(res.body.data).toBeUndefined();
  });

  it('returns 401 without a token', async () => {
    const res = await get('/api/schedule-activity');

    expect(res.status).toBe(401);
    expect(res.body.data).toBeUndefined();
  });

  it.each(['post', 'put', 'patch', 'delete'])('has no %s route: history cannot be written or removed by a request', async (method) => {
    const student = await createStudent();
    const advisor = await createStaff(ROLES.ADVISOR);
    const coordinator = await createStaff(ROLES.COORDINATOR);
    const entry = await scheduleActivityService.recordProcessed({ student, scheduleVersion: 1, staff: advisor });
    const auth = { Authorization: `Bearer ${signToken(coordinator)}` };

    const onCollection = await request(app)[method]('/api/schedule-activity').set(auth).send({ action: 'processed' });
    const onEntry = await request(app)[method](`/api/schedule-activity/${entry.id}`).set(auth).send({ action: 'reopened' });

    expect(onCollection.status).toBe(404);
    expect(onEntry.status).toBe(404);
    expect(await ScheduleActivity.countDocuments()).toBe(1);
    expect((await ScheduleActivity.findById(entry._id)).action).toBe(ACTIVITY_ACTIONS.PROCESSED);
  });
});

describe('Req 123 GET /api/schedule-activity/students/:studentId (one student\'s history)', () => {
  it('shows only the selected student\'s entries, newest first', async () => {
    const ahmed = await createStudent({ studentId: '58-1001', fullName: 'Ahmed Hassan' });
    const mariam = await createStudent({ studentId: '58-1002' });
    const advisor = await createStaff(ROLES.ADVISOR);
    const admin = await createStaff(ROLES.ADMINISTRATOR);

    await at(await scheduleActivityService.recordProcessed({ student: ahmed, scheduleVersion: 1, staff: advisor }), '2026-11-01T09:00:00Z');
    await at(await scheduleActivityService.recordProcessed({ student: mariam, scheduleVersion: 1, staff: advisor }), '2026-11-02T09:00:00Z');
    await at(
      await scheduleActivityService.recordReopened({ student: ahmed, scheduleVersion: 1, staff: advisor, reason: 'Late registration.' }),
      '2026-11-03T09:00:00Z',
    );

    const res = await get(`/api/schedule-activity/students/${ahmed.id}`, admin);

    expect(res.status).toBe(200);
    expect(res.body.data.student).toEqual({ id: ahmed.id, studentId: '58-1001', fullName: 'Ahmed Hassan' });
    expect(res.body.data.total).toBe(2);
    expect(res.body.data.entries.map((e) => [e.student.studentId, e.action])).toEqual([
      ['58-1001', 'reopened'],
      ['58-1001', 'processed'],
    ]);
  });

  it('returns an empty history for an advising student with no entries', async () => {
    const student = await createStudent();
    const coordinator = await createStaff(ROLES.COORDINATOR);

    const res = await get(`/api/schedule-activity/students/${student.id}`, coordinator);

    expect(res.status).toBe(200);
    expect(res.body.data.entries).toEqual([]);
    expect(res.body.data.total).toBe(0);
  });

  it('returns 404 for a normal student, a staff account, an unknown id and a malformed id', async () => {
    const coordinator = await createStaff(ROLES.COORDINATOR);
    const normal = await createStudent({ role: ROLES.NORMAL_STUDENT });
    const advisor = await createStaff(ROLES.ADVISOR);

    for (const id of [normal.id, advisor.id, new mongoose.Types.ObjectId().toString(), 'not-an-id']) {
      const res = await get(`/api/schedule-activity/students/${id}`, coordinator);
      expect(res.status).toBe(404);
      expect(res.body.error).toMatch(/advising student not found/i);
    }
  });

  it.each([ROLES.ADVISOR, ROLES.ADVISING_STUDENT, ROLES.NORMAL_STUDENT])('returns 403 for a %s, even for their own id', async (role) => {
    const user = role === ROLES.ADVISOR ? await createStaff(role) : await createStudent({ role });
    const student = role === ROLES.ADVISING_STUDENT ? user : await createStudent();

    const res = await get(`/api/schedule-activity/students/${student.id}`, user);

    expect(res.status).toBe(403);
    expect(res.body.data).toBeUndefined();
  });

  it('returns 401 without a token', async () => {
    const student = await createStudent();

    expect((await get(`/api/schedule-activity/students/${student.id}`)).status).toBe(401);
  });
});
