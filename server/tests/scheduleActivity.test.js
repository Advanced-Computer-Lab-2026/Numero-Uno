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

describe('Req 124 filter the schedule activity history by action type and date range', () => {
  // Five entries over five days: processed on the 1st, 3rd and 5th, reopened on the 2nd and 4th.
  const seedFive = async () => {
    const ahmed = await createStudent({ studentId: '58-1001' });
    const mariam = await createStudent({ studentId: '58-1002' });
    const advisor = await createStaff(ROLES.ADVISOR);
    const coordinator = await createStaff(ROLES.COORDINATOR);
    const record = async (student, action, version, iso) =>
      at(
        await scheduleActivityService.record({ student, action, scheduleVersion: version, staff: advisor, reason: 'Reason.' }),
        iso,
      );
    await record(ahmed, 'processed', 1, '2026-11-01T10:00:00Z');
    await record(ahmed, 'reopened', 1, '2026-11-02T10:00:00Z');
    await record(mariam, 'processed', 1, '2026-11-03T10:00:00Z');
    await record(mariam, 'reopened', 1, '2026-11-04T10:00:00Z');
    await record(ahmed, 'processed', 2, '2026-11-05T10:00:00Z');
    return { ahmed, mariam, coordinator };
  };

  const days = (res) => res.body.data.entries.map((e) => e.createdAt.slice(8, 10));

  it.each([
    ['processed', ['05', '03', '01']],
    ['reopened', ['04', '02']],
  ])('shows only %s entries', async (action, expected) => {
    const { coordinator } = await seedFive();

    const res = await get(`/api/schedule-activity?action=${action}`, coordinator);

    expect(res.status).toBe(200);
    expect(days(res)).toEqual(expected);
    expect(res.body.data.total).toBe(expected.length);
    expect(res.body.data.entries.every((e) => e.action === action)).toBe(true);
  });

  it('shows entries inside a date range, including both of its ends', async () => {
    const { coordinator } = await seedFive();

    const res = await get('/api/schedule-activity?from=2026-11-02T10:00:00.000Z&to=2026-11-04T10:00:00.000Z', coordinator);

    expect(days(res)).toEqual(['04', '03', '02']);
    expect(res.body.data.total).toBe(3);
  });

  it('accepts only a start date or only an end date', async () => {
    const { coordinator } = await seedFive();

    expect(days(await get('/api/schedule-activity?from=2026-11-04T00:00:00.000Z', coordinator))).toEqual(['05', '04']);
    expect(days(await get('/api/schedule-activity?to=2026-11-02T23:59:59.999Z', coordinator))).toEqual(['02', '01']);
  });

  it('reads a plain day as the whole day: "to" includes entries made during that day', async () => {
    const { coordinator } = await seedFive();

    const res = await get('/api/schedule-activity?from=2026-11-02&to=2026-11-03', coordinator);

    expect(days(res)).toEqual(['03', '02']);
  });

  it('shows a single day when both dates are that day', async () => {
    const { coordinator } = await seedFive();

    expect(days(await get('/api/schedule-activity?from=2026-11-03&to=2026-11-03', coordinator))).toEqual(['03']);
  });

  it('combines the action type with the date range', async () => {
    const { coordinator } = await seedFive();

    const res = await get('/api/schedule-activity?action=processed&from=2026-11-02&to=2026-11-05', coordinator);

    expect(days(res)).toEqual(['05', '03']);
    expect(res.body.data.total).toBe(2);
  });

  it('returns an empty list when nothing matches', async () => {
    const { coordinator } = await seedFive();

    const res = await get('/api/schedule-activity?action=reopened&from=2026-11-05&to=2026-11-06', coordinator);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ entries: [], total: 0 });
  });

  it('treats empty filter values as "no filter"', async () => {
    const { coordinator } = await seedFive();

    const res = await get('/api/schedule-activity?action=&from=&to=', coordinator);

    expect(res.body.data.total).toBe(5);
  });

  it('filters one student\'s history the same way', async () => {
    const { ahmed, coordinator } = await seedFive();

    const res = await get(`/api/schedule-activity/students/${ahmed.id}?action=processed&from=2026-11-02`, coordinator);

    expect(res.status).toBe(200);
    expect(days(res)).toEqual(['05']);
    expect(res.body.data.entries.every((e) => e.student.studentId === '58-1001')).toBe(true);
  });

  it.each([
    ['action=deleted', /action type must be/i],
    ['action=processed&action=reopened', /action type must be/i],
    ['from=yesterday', /"from" date is not a valid date/i],
    ['to=2026-13-45', /"to" date is not a valid date/i],
    ['from=2026-11-05&to=2026-11-01', /must not be after/i],
  ])('refuses the filter %s instead of ignoring it', async (query, message) => {
    const { ahmed, coordinator } = await seedFive();

    for (const path of ['/api/schedule-activity', `/api/schedule-activity/students/${ahmed.id}`]) {
      const res = await get(`${path}?${query}`, coordinator);
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(message);
      expect(res.body.data).toBeUndefined();
    }
  });

  it('never reads a query value as a database operator', async () => {
    const { coordinator } = await seedFive();

    // Bracket keys are not parsed into objects, so these are unknown parameters and filter nothing.
    const res = await get('/api/schedule-activity?action[$ne]=processed&from[$gt]=2026-11-04', coordinator);

    expect(res.status).toBe(200);
    expect(res.body.data.total).toBe(5);
  });

  it('still refuses roles that may not view the history, with or without filters', async () => {
    const advisor = await createStaff(ROLES.ADVISOR);

    expect((await get('/api/schedule-activity?action=processed', advisor)).status).toBe(403);
    expect((await get('/api/schedule-activity?action=processed')).status).toBe(401);
  });
});

describe("Req 125 search the schedule activity history by student ID or staff member's name or GUC email", () => {
  // Three entries: Ahmed (58-1001) by Dr. Nadia Farouk, Mariam (58-1002) by Dr. Tarek Zaki (twice).
  const seedThree = async () => {
    const ahmed = await createStudent({ studentId: '58-1001', fullName: 'Ahmed Hassan' });
    const mariam = await createStudent({ studentId: '58-1002', fullName: 'Mariam Khaled' });
    const nadia = await createStaff(ROLES.ADVISOR, { fullName: 'Dr. Nadia Farouk', email: 'nadia.farouk@guc.edu.eg' });
    const tarek = await createStaff(ROLES.COORDINATOR, { fullName: 'Dr. Tarek Zaki', email: 'tarek.zaki@guc.edu.eg' });
    await at(await scheduleActivityService.recordProcessed({ student: ahmed, scheduleVersion: 1, staff: nadia }), '2026-11-01T10:00:00Z');
    await at(await scheduleActivityService.recordProcessed({ student: mariam, scheduleVersion: 1, staff: tarek }), '2026-11-02T10:00:00Z');
    await at(
      await scheduleActivityService.recordReopened({ student: mariam, scheduleVersion: 1, staff: tarek, reason: 'Clash with Nadia\'s lab.' }),
      '2026-11-03T10:00:00Z',
    );
    return { ahmed, mariam, tarek };
  };

  const search = (text, user, extra = '') => get(`/api/schedule-activity?search=${encodeURIComponent(text)}${extra}`, user);
  const found = (res) => res.body.data.entries.map((e) => `${e.student.studentId} ${e.action}`);

  it.each([
    ['a whole student ID', '58-1001', ['58-1001 processed']],
    ['part of a student ID', '1002', ['58-1002 reopened', '58-1002 processed']],
    ["a student's name", 'Ahmed', ['58-1001 processed']],
    ["a staff member's full name", 'Dr. Nadia Farouk', ['58-1001 processed']],
    ["part of a staff member's name", 'tarek', ['58-1002 reopened', '58-1002 processed']],
    ["a staff member's GUC email", 'nadia.farouk@guc.edu.eg', ['58-1001 processed']],
    ["part of a staff member's GUC email", 'tarek.z', ['58-1002 reopened', '58-1002 processed']],
    ['text in a different letter case', 'NADIA', ['58-1001 processed']],
    ['text with spaces around it', '  58-1001  ', ['58-1001 processed']],
    ['text shared by every entry', '@guc.edu.eg', ['58-1002 reopened', '58-1002 processed', '58-1001 processed']],
  ])('finds entries by %s', async (_what, text, expected) => {
    const { tarek } = await seedThree();

    const res = await search(text, tarek);

    expect(res.status).toBe(200);
    expect(found(res)).toEqual(expected);
    expect(res.body.data.total).toBe(expected.length);
  });

  it.each([
    ['the reopening reason', 'lab'],
    ['the action', 'processed'],
    ['text that is nowhere', 'zzz'],
  ])('does not search %s', async (_what, text) => {
    const { tarek } = await seedThree();

    const res = await search(text, tarek);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ entries: [], total: 0 });
  });

  it.each(['.', '.*', '58.1001', '(', '[a-z]', '\\', '$'])('matches the text %p as typed, never as a pattern', async (text) => {
    const { tarek } = await seedThree();

    const res = await search(text, tarek);

    expect(res.status).toBe(200);
    // "." appears in every email; nothing else here appears anywhere.
    expect(res.body.data.total).toBe(text === '.' ? 3 : 0);
  });

  it('treats an empty or blank search as "no search"', async () => {
    const { tarek } = await seedThree();

    expect((await search('', tarek)).body.data.total).toBe(3);
    expect((await search('   ', tarek)).body.data.total).toBe(3);
  });

  it('combines with the action type and date range filters', async () => {
    const { tarek } = await seedThree();

    expect(found(await search('tarek', tarek, '&action=processed'))).toEqual(['58-1002 processed']);
    expect(found(await search('58-100', tarek, '&from=2026-11-02&to=2026-11-02'))).toEqual(['58-1002 processed']);
    expect(found(await search('nadia', tarek, '&action=reopened'))).toEqual([]);
  });

  it("searches one student's history the same way", async () => {
    const { mariam, tarek } = await seedThree();

    const mine = await get(`/api/schedule-activity/students/${mariam.id}?search=tarek`, tarek);
    const none = await get(`/api/schedule-activity/students/${mariam.id}?search=nadia.farouk`, tarek);

    expect(found(mine)).toEqual(['58-1002 reopened', '58-1002 processed']);
    expect(none.body.data.entries).toEqual([]);
  });

  it('refuses search text that is too long or sent more than once', async () => {
    const { tarek } = await seedThree();

    const tooLong = await search('a'.repeat(101), tarek);
    const twice = await get('/api/schedule-activity?search=a&search=b', tarek);

    expect(tooLong.status).toBe(400);
    expect(tooLong.body.error).toMatch(/100 characters or fewer/i);
    expect(twice.status).toBe(400);
    expect((await search('a'.repeat(100), tarek)).status).toBe(200);
  });

  it('still refuses roles that may not view the history', async () => {
    const advisor = await createStaff(ROLES.ADVISOR);

    expect((await search('58-1001', advisor)).status).toBe(403);
    expect((await search('58-1001')).status).toBe(401);
  });
});
