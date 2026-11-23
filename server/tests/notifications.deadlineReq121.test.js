// Req 121: Advisor / Coordinator receive reminders before the advising deadline for assigned schedules
// that remain open.
const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv();

const request = require('supertest');
const app = require('../app');
const User = require('../models/User');
const AcademicTerm = require('../models/AcademicTerm');
const AdvisingDraft = require('../models/AdvisingDraft');
const Notification = require('../models/Notification');
const staffNotificationService = require('../services/staffNotificationService');
const { ROLES } = require('../constants/roles');
const { signToken } = require('../services/tokenService');

const PASSWORD = 'Correct-Horse-1';

const as = (user) => {
  const auth = (req) => req.set('Authorization', `Bearer ${signToken(user)}`);
  return {
    get: (path) => auth(request(app).get(path)),
    post: (path, body) => auth(request(app).post(path)).send(body ?? {}),
  };
};

let seq = 0;
const createUser = (role, overrides = {}) => {
  seq += 1;
  const student = role === ROLES.NORMAL_STUDENT || role === ROLES.ADVISING_STUDENT;
  return User.create({
    fullName: `Req121 ${role} ${seq}`,
    email: `req121_${seq}@${student ? 'student.' : ''}guc.edu.eg`,
    password: PASSWORD,
    role,
    ...(role === ROLES.ADVISOR && { isAdvisorInSystem: true }),
    ...(student && {
      studentId: `61-${String(3000 + seq)}`,
      major: 'CS',
      currentSemester: 5,
      academicStanding: 'Good Standing',
      gpa: 2.2,
    }),
    ...overrides,
  });
};

const createTerm = (overrides = {}) =>
  AcademicTerm.create({
    season: 'Winter',
    academicYear: '2030/2031',
    termStart: '2030-09-01',
    termEnd: '2031-01-31',
    teachingStart: '2030-09-10',
    teachingEnd: '2031-01-15',
    advisingDeadline: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
    swapDeadline: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
    ...overrides,
  });

const notificationsOf = (user) =>
  Notification.find({ recipient: user._id }).sort({ createdAt: 1, _id: 1 }).lean();

beforeAll(connect);
beforeEach(clear);
afterAll(async () => {
  await clear();
  await disconnect();
});

describe('Req 121: advising deadline reminders for open assigned schedules', () => {
  it('lists open assigned schedules scoped to an Advisor and across all Advisors for a Coordinator', async () => {
    const advisorA = await createUser(ROLES.ADVISOR, { fullName: 'Dr. Alpha' });
    const advisorB = await createUser(ROLES.ADVISOR, { fullName: 'Dr. Beta' });
    const inactiveAdvisor = await createUser(ROLES.ADVISOR, { fullName: 'Dr. Inactive', isActive: false });
    const coordinator = await createUser(ROLES.COORDINATOR);
    const admin = await createUser(ROLES.ADMINISTRATOR);

    const openA = await createUser(ROLES.ADVISING_STUDENT, { fullName: 'Open A', studentId: '61-3101', advisor: advisorA._id });
    const readyA = await createUser(ROLES.ADVISING_STUDENT, { fullName: 'Ready A', studentId: '61-3102', advisor: advisorA._id });
    const doneA = await createUser(ROLES.ADVISING_STUDENT, { fullName: 'Done A', studentId: '61-3103', advisor: advisorA._id });
    const openB = await createUser(ROLES.ADVISING_STUDENT, { fullName: 'Open B', studentId: '61-3104', advisor: advisorB._id });
    await createUser(ROLES.ADVISING_STUDENT, { fullName: 'Unassigned', studentId: '61-3105' });
    await createUser(ROLES.ADVISING_STUDENT, { fullName: 'Inactive Advisee', studentId: '61-3106', advisor: advisorA._id, isActive: false });
    await createUser(ROLES.ADVISING_STUDENT, { fullName: 'Inactive Advisor Student', studentId: '61-3107', advisor: inactiveAdvisor._id });

    const upcoming = await createTerm();
    // Past deadline term must be excluded.
    await createTerm({
      season: 'Winter',
      academicYear: '2020/2021',
      termStart: '2020-09-01',
      termEnd: '2021-01-31',
      teachingStart: '2020-09-10',
      teachingEnd: '2021-01-15',
      advisingDeadline: '2020-10-01T23:59:00.000Z',
      swapDeadline: '2020-10-05T23:59:00.000Z',
    });

    await AdvisingDraft.create([
      { student: openA._id, academicTerm: upcoming._id, status: 'Draft' },
      { student: readyA._id, academicTerm: upcoming._id, status: 'Ready for Student Review' },
      { student: doneA._id, academicTerm: upcoming._id, status: 'Processed' },
      { student: openB._id, academicTerm: upcoming._id, status: 'Draft' },
    ]);

    const advRes = await as(advisorA).get('/api/notifications/open-schedules');
    expect(advRes.status).toBe(200);
    expect(advRes.body.data.terms).toHaveLength(1);
    expect(advRes.body.data.openSchedules.map((item) => item.student.studentId).sort()).toEqual(['61-3101', '61-3102']);

    const coordRes = await as(coordinator).get('/api/notifications/open-schedules');
    expect(coordRes.status).toBe(200);
    expect(coordRes.body.data.openSchedules.map((item) => item.student.studentId).sort()).toEqual(['61-3101', '61-3102', '61-3104']);

    // Filter by specific termId
    const byTerm = await as(coordinator).get(`/api/notifications/open-schedules?termId=${upcoming.id}`);
    expect(byTerm.status).toBe(200);
    expect(byTerm.body.data.openSchedules).toHaveLength(3);

    // Permissions and input validation
    expect((await request(app).get('/api/notifications/open-schedules')).status).toBe(401);
    expect((await as(openA).get('/api/notifications/open-schedules')).status).toBe(403);
    expect((await as(admin).get('/api/notifications/open-schedules')).status).toBe(403);
    expect((await as(coordinator).get('/api/notifications/open-schedules?termId=bad-id')).status).toBe(400);
  });

  it('sends deduplicated deadline reminders to affected Advisors and active Coordinators with action links', async () => {
    const advisorA = await createUser(ROLES.ADVISOR, { fullName: 'Dr. Alpha' });
    const advisorB = await createUser(ROLES.ADVISOR, { fullName: 'Dr. Beta' });
    const coordinator = await createUser(ROLES.COORDINATOR);
    const inactiveCoord = await createUser(ROLES.COORDINATOR, { isActive: false });
    const studentA = await createUser(ROLES.ADVISING_STUDENT, { fullName: 'Student A', studentId: '61-3201', advisor: advisorA._id });
    const studentB = await createUser(ROLES.ADVISING_STUDENT, { fullName: 'Student B', studentId: '61-3202', advisor: advisorB._id });

    const upcoming = await createTerm();
    await AdvisingDraft.create([
      { student: studentA._id, academicTerm: upcoming._id, status: 'Draft' },
      { student: studentB._id, academicTerm: upcoming._id, status: 'Processed' },
    ]);

    // Advisor A triggers reminders: only Advisor A receives a reminder (not Coordinator, not Advisor B).
    const advFirst = await as(advisorA).post('/api/notifications/deadline-reminders', {});
    expect(advFirst.status).toBe(200);
    expect(advFirst.body.data.openCount).toBe(1);
    expect(advFirst.body.data.remindersSent).toBe(1);
    expect(await notificationsOf(advisorA)).toMatchObject([
      {
        type: 'deadline_reminder',
        link: 'advising-schedule-draft',
        read: false,
        message: expect.stringContaining('Student A (61-3201)'),
      },
    ]);
    expect(await notificationsOf(coordinator)).toEqual([]);
    expect(await notificationsOf(advisorB)).toEqual([]);

    // Coordinator triggers reminders: Advisor A already has the identical unread reminder (deduplicated!),
    // so only the active Coordinator receives a new summary reminder.
    const coordFirst = await as(coordinator).post('/api/notifications/deadline-reminders', {});
    expect(coordFirst.status).toBe(200);
    expect(coordFirst.body.data.openCount).toBe(1);
    expect(coordFirst.body.data.remindersSent).toBe(1);
    expect(await notificationsOf(coordinator)).toMatchObject([
      {
        type: 'deadline_reminder',
        link: 'advising-schedule-draft',
        read: false,
        message: expect.stringContaining('1 assigned schedule(s) across 1 Advisor(s) remain open'),
      },
    ]);
    expect(await notificationsOf(inactiveCoord)).toEqual([]);

    // Triggering again while still unread produces 0 duplicates.
    const coordSecond = await as(coordinator).post('/api/notifications/deadline-reminders', {});
    expect(coordSecond.status).toBe(200);
    expect(coordSecond.body.data.remindersSent).toBe(0);
    expect(await Notification.countDocuments({ type: 'deadline_reminder' })).toBe(2);

    // After marking Advisor A's reminder read, a new reminder can be sent.
    const [advNote] = await notificationsOf(advisorA);
    await Notification.updateOne({ _id: advNote._id }, { $set: { read: true } });
    const advAgain = await as(advisorA).post('/api/notifications/deadline-reminders', {});
    expect(advAgain.status).toBe(200);
    expect(advAgain.body.data.remindersSent).toBe(1);
    expect(await notificationsOf(advisorA)).toHaveLength(2);
  });

  it('returns 0 reminders when all assigned schedules are processed or the deadline has passed', async () => {
    const advisor = await createUser(ROLES.ADVISOR);
    const student = await createUser(ROLES.ADVISING_STUDENT, { advisor: advisor._id });
    const upcoming = await createTerm();
    await AdvisingDraft.create({ student: student._id, academicTerm: upcoming._id, status: 'Processed' });

    const res = await as(advisor).post('/api/notifications/deadline-reminders', {});
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ remindersSent: 0, openCount: 0, openSchedules: [] });
    expect(await Notification.countDocuments()).toBe(0);
  });

  it('runScheduledDeadlineReminders only reminds for upcoming deadlines within windowDays', async () => {
    const advisor = await createUser(ROLES.ADVISOR);
    const coordinator = await createUser(ROLES.COORDINATOR);
    await createUser(ROLES.ADVISING_STUDENT, { fullName: 'Window Student', studentId: '61-3301', advisor: advisor._id });

    const now = new Date('2030-09-28T12:00:00.000Z');
    // Within 7 days (3 days away) -> INCLUDED
    await createTerm({
      season: 'Winter',
      academicYear: '2030/2031',
      advisingDeadline: new Date('2030-10-01T12:00:00.000Z'),
      swapDeadline: new Date('2030-10-05T12:00:00.000Z'),
    });
    // Far future (150 days away) -> EXCLUDED
    await createTerm({
      season: 'Spring',
      academicYear: '2030/2031',
      termStart: '2031-02-01',
      termEnd: '2031-06-30',
      teachingStart: '2031-02-05',
      teachingEnd: '2031-06-20',
      advisingDeadline: new Date('2031-02-25T12:00:00.000Z'),
      swapDeadline: new Date('2031-02-28T12:00:00.000Z'),
    });

    const summary = await staffNotificationService.runScheduledDeadlineReminders({ windowDays: 7, now });
    expect(summary.terms).toHaveLength(1);
    expect(summary.openCount).toBe(1);
    expect(summary.remindersSent).toBe(2);
    expect(await notificationsOf(advisor)).toHaveLength(1);
    expect(await notificationsOf(coordinator)).toHaveLength(1);

    // Running again immediately does not duplicate unread reminders.
    const again = await staffNotificationService.runScheduledDeadlineReminders({ windowDays: 7, now });
    expect(again.remindersSent).toBe(0);
  });
});
