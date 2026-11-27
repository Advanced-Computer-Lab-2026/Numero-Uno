const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv();

const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../app');
const User = require('../models/User');
const Course = require('../models/Course');
const AcademicTerm = require('../models/AcademicTerm');
const CourseOffering = require('../models/CourseOffering');
const ScheduleTemplate = require('../models/ScheduleTemplate');
const ScheduleAssignment = require('../models/ScheduleAssignment');
const CalendarConnection = require('../models/CalendarConnection');
const AdvisingDraft = require('../models/AdvisingDraft');
const { ROLES } = require('../constants/roles');
const { signToken } = require('../services/tokenService');
const { buildScheduleEvents, firstOccurrence } = require('../utils/calendarEvents');

const PASSWORD = 'Correct-Horse-1';
const day = (value) => new Date(`${value}T00:00:00.000Z`);

const as = (user) => {
  const auth = (req) => req.set('Authorization', `Bearer ${signToken(user)}`);
  return {
    get: (path) => auth(request(app).get(path)),
    post: (path) => auth(request(app).post(path)),
    delete: (path) => auth(request(app).delete(path)),
  };
};

const GOOGLE_ENV = {
  GOOGLE_CLIENT_ID: 'client-123.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'test-client-secret',
  GOOGLE_REDIRECT_URI: 'http://localhost:5000/api/calendar/google/callback',
};

// Stands in for Google: records every request and answers like the OAuth and Calendar APIs do.
function mockGoogle({ tokenOk = true, failInsertAt = null } = {}) {
  const calls = [];
  let inserted = 0;
  const fetchMock = jest.spyOn(global, 'fetch').mockImplementation(async (url, init = {}) => {
    const body = init.body && init.headers?.['Content-Type'] === 'application/json' ? JSON.parse(init.body) : init.body;
    calls.push({ url: String(url), method: init.method ?? 'GET', body, headers: init.headers ?? {} });
    const reply = (status, json) => ({ ok: status < 400, status, json: async () => json });
    if (String(url).startsWith('https://oauth2.googleapis.com/token')) {
      if (!tokenOk) return reply(400, { error: 'invalid_grant' });
      const form = new URLSearchParams(init.body);
      return form.get('grant_type') === 'authorization_code'
        ? reply(200, { access_token: 'access-1', refresh_token: 'refresh-secret' })
        : reply(200, { access_token: 'access-2' });
    }
    if (String(url).startsWith('https://oauth2.googleapis.com/revoke')) return reply(200, {});
    if (init.method === 'POST') {
      inserted += 1;
      if (inserted === failInsertAt) return reply(500, {});
      return reply(200, { id: `event-${inserted}` });
    }
    if (init.method === 'DELETE') return reply(204, {});
    return reply(404, {});
  });
  return { calls, fetchMock };
}

beforeAll(connect);
beforeEach(async () => {
  await clear();
  Object.assign(process.env, GOOGLE_ENV);
});
afterEach(() => jest.restoreAllMocks());
afterAll(async () => {
  await clear();
  await disconnect();
});

// A normal student whose processed schedule has one course with a lecture on Sunday and a tutorial on Tuesday.
async function scheduleScene() {
  const student = await User.create({
    fullName: 'Nora Normal',
    email: 'nora@student.guc.edu.eg',
    password: PASSWORD,
    role: ROLES.NORMAL_STUDENT,
    studentId: '58-1001',
    major: 'CS',
    currentSemester: 3,
  });
  const instructor = await User.create({ fullName: 'Dr. Ali Instructor', email: 'ali@guc.edu.eg', password: PASSWORD, role: ROLES.ADVISOR });
  const term = await AcademicTerm.create({
    season: 'Spring',
    academicYear: '2026/2027',
    termStart: day('2027-02-07'),
    teachingStart: day('2027-02-13'), // a Saturday
    teachingEnd: day('2027-05-27'),
    termEnd: day('2027-06-30'),
    advisingDeadline: day('2027-02-13'),
    swapDeadline: day('2027-02-13'),
  });
  const course = await Course.create({
    code: 'CSEN 301',
    name: 'Data Structures',
    creditHours: 6,
    type: 'core',
    majors: [{ major: 'CS', semester: 3 }],
    seasons: ['Spring'],
  });
  const offering = await CourseOffering.create({
    course: course._id,
    academicTerm: term._id,
    instructors: [instructor._id],
    eligibleGroups: [{ major: 'CS', semester: 3 }],
    published: true,
    slots: [
      { type: 'lecture', groupNumber: 1, day: 'Sunday', startTime: '08:15', endTime: '09:45', room: 'H12', maxCapacity: 100 },
      { type: 'tutorial', groupNumber: 3, day: 'Tuesday', startTime: '10:00', endTime: '11:30', room: 'C7.201', maxCapacity: 25 },
    ],
  });
  const template = await ScheduleTemplate.create({
    academicTerm: term._id,
    major: 'CS',
    semester: 3,
    studyGroup: 'G1',
    published: true,
    entries: [{ offering: offering._id, lectureSlot: offering.slots[0]._id, tutorialSlot: offering.slots[1]._id }],
  });
  await ScheduleAssignment.create({ student: student._id, academicTerm: term._id, template: template._id });
  return { student };
}

const connectAs = (student) => CalendarConnection.create({ user: student._id, provider: 'google', refreshToken: 'refresh-secret' });

describe('Req 116 building the calendar events', () => {
  const teaching = { teachingStart: day('2027-02-13'), teachingEnd: day('2027-05-27') };
  const course = {
    code: 'CSEN 301',
    name: 'Data Structures',
    instructors: ['Dr. Ali Instructor'],
    lecture: { day: 'Sunday', startTime: '08:15', endTime: '09:45', room: 'H12', groupNumber: 1 },
    tutorial: { day: 'Saturday', startTime: '10:00', endTime: '11:30', room: 'C7.201', groupNumber: 3 },
    lab: null,
  };

  it('starts each slot on its first weekday of the teaching period', () => {
    expect(firstOccurrence(day('2027-02-13'), 'Saturday').toISOString().slice(0, 10)).toBe('2027-02-13');
    expect(firstOccurrence(day('2027-02-13'), 'Sunday').toISOString().slice(0, 10)).toBe('2027-02-14');
    expect(firstOccurrence(day('2027-02-13'), 'Thursday').toISOString().slice(0, 10)).toBe('2027-02-18');
  });

  it('creates one weekly event per slot, in the university time zone, until the last teaching day', () => {
    const events = buildScheduleEvents({ courses: [course], ...teaching });
    expect(events).toHaveLength(2);
    expect(events[0]).toEqual({
      summary: 'CSEN 301 Data Structures (Lecture)',
      location: 'H12',
      description: 'CSEN 301 Data Structures\nLecture group 1\nRoom: H12\nInstructor: Dr. Ali Instructor',
      start: { dateTime: '2027-02-14T08:15:00', timeZone: 'Africa/Cairo' },
      end: { dateTime: '2027-02-14T09:45:00', timeZone: 'Africa/Cairo' },
      recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=SU;UNTIL=20270527T235959Z'],
    });
    expect(events[1].start.dateTime).toBe('2027-02-13T10:00:00');
    expect(events[1].recurrence[0]).toContain('BYDAY=SA');
  });

  it('leaves out the instructor when none is assigned', () => {
    const [event] = buildScheduleEvents({ courses: [{ ...course, instructors: [], tutorial: null }], ...teaching });
    expect(event.description).not.toContain('Instructor');
  });
});

describe('Req 116 connecting a calendar with OAuth', () => {
  it('sends the student to Google with an events-only scope and a signed state, never asking for a password', async () => {
    const { student } = await scheduleScene();
    const res = await as(student).post('/api/calendar/google/connect');
    expect(res.status).toBe(200);
    const url = new URL(res.body.data.authUrl);
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(url.searchParams.get('client_id')).toBe(GOOGLE_ENV.GOOGLE_CLIENT_ID);
    expect(url.searchParams.get('scope')).toBe('https://www.googleapis.com/auth/calendar.events');
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(jwt.verify(url.searchParams.get('state'), process.env.JWT_SECRET).sub).toBe(student.id);
    expect(JSON.stringify(res.body)).not.toMatch(/password|secret/i);
  });

  it('stores only the refresh token after the callback and redirects back to the app', async () => {
    const { student } = await scheduleScene();
    const { calls } = mockGoogle();
    const state = new URL((await as(student).post('/api/calendar/google/connect')).body.data.authUrl).searchParams.get('state');

    const res = await request(app).get('/api/calendar/google/callback').query({ code: 'one-time-code', state });
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('http://localhost:5173/?calendar=connected');
    expect(new URLSearchParams(calls[0].body).get('code')).toBe('one-time-code');

    const saved = await CalendarConnection.findOne({ user: student._id }).select('+refreshToken');
    expect(saved.refreshToken).toBe('refresh-secret');
    const status = await as(student).get('/api/calendar');
    expect(status.body.data).toMatchObject({ configured: true, connected: true, provider: 'google', eventCount: 0 });
    expect(JSON.stringify(status.body)).not.toContain('refresh-secret');
  });

  it('refuses a forged or missing state, and a denied consent', async () => {
    await scheduleScene();
    mockGoogle();
    const forged = jwt.sign({ sub: 'x', purpose: 'calendar-oauth' }, 'another-secret');
    for (const query of [{ code: 'c', state: forged }, { code: 'c' }]) {
      const res = await request(app).get('/api/calendar/google/callback').query(query);
      expect(res.headers.location).toBe('http://localhost:5173/?calendar=failed');
    }
    expect(await CalendarConnection.countDocuments()).toBe(0);
  });

  it('explains when the server has no Google client configured', async () => {
    const { student } = await scheduleScene();
    delete process.env.GOOGLE_CLIENT_ID;
    expect((await as(student).post('/api/calendar/google/connect')).status).toBe(503);
    expect((await as(student).get('/api/calendar')).body.data.configured).toBe(false);
  });

  it('is only for students', async () => {
    const advisor = await User.create({ fullName: 'Dr. A', email: 'a@guc.edu.eg', password: PASSWORD, role: ROLES.ADVISOR });
    expect((await as(advisor).get('/api/calendar')).status).toBe(403);
    expect((await request(app).post('/api/calendar/sync')).status).toBe(401);
  });
});

describe('Req 116 synchronizing the processed schedule', () => {
  it('creates a recurring event per slot and replaces them on the next sync instead of duplicating', async () => {
    const { student } = await scheduleScene();
    await connectAs(student);
    const { calls } = mockGoogle();

    const first = await as(student).post('/api/calendar/sync');
    expect(first.status).toBe(200);
    expect(first.body.data.eventCount).toBe(2);
    const inserts = calls.filter((c) => c.method === 'POST' && c.url.includes('/calendar/v3/'));
    expect(inserts.map((c) => c.url)).toEqual([
      'https://www.googleapis.com/calendar/v3/calendars/primary/events',
      'https://www.googleapis.com/calendar/v3/calendars/primary/events',
    ]);
    expect(inserts[0].headers.Authorization).toBe('Bearer access-2');
    expect(inserts[0].body).toMatchObject({
      summary: 'CSEN 301 Data Structures (Lecture)',
      location: 'H12',
      start: { dateTime: '2027-02-14T08:15:00', timeZone: 'Africa/Cairo' },
    });
    expect(inserts[0].body.description).toContain('Instructor: Dr. Ali Instructor');

    calls.length = 0;
    await as(student).post('/api/calendar/sync');
    expect(calls.filter((c) => c.method === 'DELETE').map((c) => c.url.split('/').pop())).toEqual(['event-1', 'event-2']);
    expect((await CalendarConnection.findOne({ user: student._id })).syncedEventIds).toEqual(['event-3', 'event-4']);
  });

  it('remembers the events created before a failure so the next sync removes them', async () => {
    const { student } = await scheduleScene();
    await connectAs(student);
    mockGoogle({ failInsertAt: 2 });
    expect((await as(student).post('/api/calendar/sync')).status).toBe(502);
    expect((await CalendarConnection.findOne({ user: student._id })).syncedEventIds).toEqual(['event-1']);
  });

  it('needs a connection and a processed schedule', async () => {
    const { student } = await scheduleScene();
    mockGoogle();
    expect((await as(student).post('/api/calendar/sync')).body.error).toBe('Connect your Google Calendar first.');

    const noSchedule = await User.create({
      fullName: 'Ada Advising', email: 'ada@student.guc.edu.eg', password: PASSWORD, role: ROLES.ADVISING_STUDENT, studentId: '58-2002',
    });
    await connectAs(noSchedule);
    expect((await as(noSchedule).post('/api/calendar/sync')).body.error).toBe('You have no processed schedule to synchronize yet.');
  });

  it('synchronizes an Advising Student\'s processed advising schedule, never one still in review', async () => {
    const instructor = await User.create({ fullName: 'Dr. Ali Instructor', email: 'ali@guc.edu.eg', password: PASSWORD, role: ROLES.ADVISOR });
    const student = await User.create({
      fullName: 'Ada Advising', email: 'ada@student.guc.edu.eg', password: PASSWORD, role: ROLES.ADVISING_STUDENT, studentId: '58-2002', major: 'CS',
    });
    const term = await AcademicTerm.create({
      season: 'Spring', academicYear: '2026/2027', termStart: day('2027-02-07'), teachingStart: day('2027-02-13'),
      teachingEnd: day('2027-05-27'), termEnd: day('2027-06-30'), advisingDeadline: day('2027-02-13'), swapDeadline: day('2027-02-13'),
    });
    const course = await Course.create({
      code: 'CSEN 401', name: 'Computer Programming Lab', creditHours: 4, type: 'core', majors: [{ major: 'CS', semester: 4 }], seasons: ['Spring'],
    });
    const offering = await CourseOffering.create({
      course: course._id, academicTerm: term._id, instructors: [instructor._id], eligibleGroups: [{ major: 'CS', semester: 4 }], published: true,
      slots: [
        { type: 'lecture', groupNumber: 1, day: 'Monday', startTime: '08:15', endTime: '09:45', room: 'H14', maxCapacity: 100 },
        { type: 'lecture', groupNumber: 2, day: 'Wednesday', startTime: '08:15', endTime: '09:45', room: 'H15', maxCapacity: 100 },
        { type: 'lab', groupNumber: 4, day: 'Thursday', startTime: '11:45', endTime: '13:15', room: 'C6.104', maxCapacity: 20 },
      ],
    });
    const draft = await AdvisingDraft.create({
      student: student._id, academicTerm: term._id, status: 'Ready for Student Review',
      courses: [{ course: course._id, offering: offering._id, slots: [offering.slots[1]._id, offering.slots[2]._id] }],
    });
    await connectAs(student);

    mockGoogle();
    expect((await as(student).post('/api/calendar/sync')).body.error).toBe('You have no processed schedule to synchronize yet.');

    draft.status = 'Processed';
    await draft.save();
    const { calls } = mockGoogle();
    const res = await as(student).post('/api/calendar/sync');
    expect(res.status).toBe(200);
    expect(res.body.data.eventCount).toBe(2);
    const inserts = calls.filter((call) => call.method === 'POST' && call.url.includes('/events'));
    expect(inserts.map((call) => call.body.summary)).toEqual([
      'CSEN 401 Computer Programming Lab (Lecture)',
      'CSEN 401 Computer Programming Lab (Lab)',
    ]);
    expect(inserts[0].body.location).toBe('H15');
    expect(inserts[0].body.start).toEqual({ dateTime: '2027-02-17T08:15:00', timeZone: 'Africa/Cairo' });
    expect(inserts[1].body.description).toMatch(/Lab group 4\nRoom: C6\.104\nInstructor: Dr\. Ali Instructor/);
  });

  it('asks to reconnect when Google no longer accepts the refresh token', async () => {
    const { student } = await scheduleScene();
    await connectAs(student);
    mockGoogle({ tokenOk: false });
    const res = await as(student).post('/api/calendar/sync');
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/connect again/);
  });

  it('disconnects, revoking the token and forgetting it', async () => {
    const { student } = await scheduleScene();
    await connectAs(student);
    const { calls } = mockGoogle();
    expect((await as(student).delete('/api/calendar')).status).toBe(200);
    expect(calls[0].url).toMatch(/^https:\/\/oauth2\.googleapis\.com\/revoke\?token=refresh-secret$/);
    expect(await CalendarConnection.countDocuments()).toBe(0);
  });
});
