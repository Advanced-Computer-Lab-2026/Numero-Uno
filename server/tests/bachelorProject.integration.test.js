// Req 60 (add the Bachelor Project, Winter or Spring, with up to two core and two humanities courses) and
// Req 82 (reopen a processed schedule with a reason). Needs the test MongoDB to run as a replica set.
const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');
setTestEnv();
jest.mock('../services/extraHoursGateway', () => ({ create: jest.fn(), retrieve: jest.fn() }));
const request = require('supertest');
const app = require('../app');
const User = require('../models/User');
const Term = require('../models/AcademicTerm');
const Course = require('../models/Course');
const Offering = require('../models/CourseOffering');
const Draft = require('../models/AdvisingDraft');
const Record = require('../models/StudentCourseRecord');
const Extra = require('../models/ExtraHoursRequest');
const ScheduleActivity = require('../models/ScheduleActivity');
const { signToken } = require('../services/tokenService');

const DRAFTS = '/api/advising-drafts';
const SCHEDULE_DRAFTS = '/api/advising-schedule-drafts';
const as = (user) => ({ Authorization: `Bearer ${signToken(user)}` });
const post = (user, url, body = {}) => request(app).post(url).set(as(user)).send(body);
const put = (user, url, body = {}) => request(app).put(url).set(as(user)).send(body);
const get = (user, url) => request(app).get(url).set(as(user));

const termFields = (season, year, start) => ({
  season, academicYear: year, termStart: start.termStart, termEnd: start.termEnd, teachingStart: start.teachingStart,
  teachingEnd: start.teachingEnd, advisingDeadline: start.advisingDeadline, swapDeadline: start.swapDeadline,
});

// A student who finished semesters 1-6 and every English course, so the Bachelor Project is allowed.
async function scene({ completeEverything = true } = {}) {
  const account = (role, name, fields = {}) => User.create({
    role, fullName: name, email: `${name}@${role.includes('student') ? 'student.' : ''}guc.edu.eg`, password: 'Password123!', ...fields,
  });
  const advisor = await account('advisor', 'bpadvisor');
  const coordinator = await account('coordinator', 'bpcoord');
  const admin = await account('administrator', 'bpadmin');
  const student = await account('advising_student', 'bpstudent', {
    studentId: 'BP-1', major: 'CS', currentSemester: 7, gpa: 2, academicStanding: 'Good Standing', advisor: advisor._id,
  });
  const winter = await Term.create(termFields('Winter', '2030/2031', {
    termStart: '2030-09-01', termEnd: '2031-01-31', teachingStart: '2030-09-05', teachingEnd: '2031-01-20', advisingDeadline: '2030-10-01', swapDeadline: '2030-10-15',
  }));
  const spring = await Term.create(termFields('Spring', '2030/2031', {
    termStart: '2031-02-01', termEnd: '2031-06-30', teachingStart: '2031-02-05', teachingEnd: '2031-06-15', advisingDeadline: '2031-03-01', swapDeadline: '2031-03-15',
  }));

  const make = (code, name, semester, type = 'core') => Course.create({
    code, name, creditHours: 3, type, majors: [{ major: 'CS', semester }], seasons: ['Winter', 'Spring'],
  });
  const required = [await make('BPX 101', 'Programming', 1), await make('BPX 301', 'Algorithms', 5), await make('RPW 401', 'Research Paper Writing', 4)];
  await Record.create(required.map((course, i) => ({
    student: student._id, course: course._id, academicTerm: winter._id,
    status: completeEverything || i > 0 ? 'completed' : 'unattended',
  })));

  // Courses that can accompany the project in the winter term (semester 7, published, open to the student's group).
  const offer = async (course, term = winter) => Offering.create({
    course: course._id, academicTerm: term._id, published: true, eligibleGroups: [{ major: 'CS', semester: 7 }],
    slots: [{ type: 'lecture', day: 'Sunday', groupNumber: 1, startTime: '08:30', endTime: '10:30', room: 'R1', maxCapacity: 30 }],
  });
  const core = [await make('BPC 701', 'Core A', 7), await make('BPC 702', 'Core B', 7), await make('BPC 703', 'Core C', 7)];
  const huma = [await make('BPH 701', 'German 1', 7, 'huma'), await make('BPH 702', 'Seminar', 7, 'huma'), await make('BPH 703', 'Introduction to Management', 7, 'huma')];
  const other = await make('BPH 704', 'Art Appreciation', 7, 'huma'); // humanities, but not one of the approved ones
  const elective = await make('BPE 701', 'Elective A', 7, 'elective');
  for (const course of [...core, ...huma, other, elective]) await offer(course);

  const created = await post(advisor, DRAFTS, { student: student.id, academicTerm: winter.id });
  expect(created.status).toBe(201);
  return { advisor, coordinator, admin, student, winter, spring, core, huma, other, elective, draft: created.body.data.draft };
}
const project = (s, user = s.advisor, season = 'Winter') => post(user, `${DRAFTS}/${s.draft.id}/bachelor-project`, { season });
const accompany = (s, courses, purpose = 'bachelor_project') => post(s.advisor, `${DRAFTS}/${s.draft.id}/extra-hours`, {
  courses: courses.map((c) => c.id), requestedHours: courses.reduce((sum, c) => sum + c.creditHours, 0), purpose,
});

beforeAll(connect);
beforeEach(clear);
afterAll(async () => { await clear(); await disconnect(); });

describe('Req 60 adding the Bachelor Project', () => {
  it('shows the student as eligible and lets an Advisor add it for Winter', async () => {
    const s = await scene();
    expect((await get(s.advisor, `${DRAFTS}/${s.draft.id}`)).body.data.draft.bachelorProjectEligibility).toMatchObject({ eligible: true });
    const res = await project(s);
    expect(res.status).toBe(200);
    expect(res.body.data.draft.bachelorProject).toMatchObject({ season: 'Winter' });
  });

  it('lets a Coordinator add it for Spring', async () => {
    const s = await scene();
    const res = await project(s, s.coordinator, 'Spring');
    expect(res.status).toBe(200);
    expect(res.body.data.draft.bachelorProject.season).toBe('Spring');
  });

  it('works through the course-draft route too', async () => {
    const s = await scene();
    const res = await put(s.advisor, `${SCHEDULE_DRAFTS}/${s.draft.id}/bachelor-project`, { season: 'Spring' });
    expect(res.status).toBe(200);
    expect((await Draft.findById(s.draft.id)).bachelorProject.season).toBe('Spring');
  });

  it('only Winter or Spring is accepted', async () => {
    const s = await scene();
    // Send undefined directly: the convenience helper defaults it to a valid Winter choice.
    for (const season of ['Summer', '', undefined, 'winter']) {
      expect((await post(s.advisor, `${DRAFTS}/${s.draft.id}/bachelor-project`, { season })).status).toBe(400);
    }
    expect((await Draft.findById(s.draft.id)).bachelorProject?.season).toBeUndefined();
  });

  it('students and administrators cannot add it', async () => {
    const s = await scene();
    expect((await project(s, s.student)).status).toBe(403);
    expect((await project(s, s.admin)).status).toBe(403);
  });

  it('refuses a student who has not completed semesters 1-6', async () => {
    const s = await scene({ completeEverything: false });
    const res = await project(s);
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/not eligible/i);
  });

  it('can be added only once, and only to one term', async () => {
    const s = await scene();
    expect((await project(s)).status).toBe(200);
    expect((await project(s)).status).toBe(409);
    const other = await post(s.advisor, DRAFTS, { student: s.student.id, academicTerm: s.spring.id });
    expect(other.status).toBe(201);
    const second = await post(s.advisor, `${DRAFTS}/${other.body.data.draft.id}/bachelor-project`, { season: 'Spring' });
    expect(second.status).toBe(409);
  });

  it('cannot be added once the schedule is no longer a draft', async () => {
    const s = await scene();
    await Draft.updateOne({ _id: s.draft.id }, { $set: { status: 'Ready for Student Review' } });
    expect((await project(s)).status).toBe(409);
    await Draft.updateOne({ _id: s.draft.id }, { $set: { status: 'Processed' } });
    expect((await project(s)).status).toBe(409);
  });
});

describe('Req 60 courses taken with the Bachelor Project', () => {
  it('needs the Bachelor Project on the schedule first', async () => {
    const s = await scene();
    expect((await accompany(s, [s.core[0]])).status).toBe(409);
  });

  it('accepts up to two core and two approved humanities courses as extra hours', async () => {
    const s = await scene(); await project(s);
    const res = await accompany(s, [s.core[0], s.core[1], s.huma[0], s.huma[1]]);
    expect(res.status).toBe(201);
    const row = await Extra.findOne({ student: s.student._id });
    expect(row.purpose).toBe('bachelor_project');
    expect(row.courses).toHaveLength(4);
    expect(row.decision).toBe('Pending'); // follows the normal extra-hours approval flow
  });

  it('refuses a third core course, alone or across requests', async () => {
    const s = await scene(); await project(s);
    expect((await accompany(s, [s.core[0], s.core[1], s.core[2]])).status).toBe(409);
    expect((await accompany(s, [s.core[0], s.core[1]])).status).toBe(201);
    expect((await accompany(s, [s.core[2]])).status).toBe(409);
  });

  it('refuses a third humanities course across requests', async () => {
    const s = await scene(); await project(s);
    expect((await accompany(s, [s.huma[0], s.huma[1]])).status).toBe(201);
    expect((await accompany(s, [s.huma[2]])).status).toBe(409);
  });

  it('refuses a course that is already in an active request', async () => {
    const s = await scene(); await project(s);
    expect((await accompany(s, [s.core[0]])).status).toBe(201);
    expect((await accompany(s, [s.core[0]])).status).toBe(409);
  });

  it('refuses humanities courses that are not German, Seminar, Introduction to Management or Project Management', async () => {
    const s = await scene(); await project(s);
    expect((await accompany(s, [s.other])).status).toBe(400);
    expect((await accompany(s, [s.elective])).status).toBe(400);
  });

  it('keeps core and approved humanities courses out of a general extra-hours request once the project is added', async () => {
    const s = await scene(); await project(s);
    expect((await accompany(s, [s.core[0]], 'general')).status).toBe(400);
    expect((await accompany(s, [s.huma[0]], 'general')).status).toBe(400);
  });

  it('refuses an unknown purpose', async () => {
    const s = await scene(); await project(s);
    expect((await accompany(s, [s.core[0]], 'anything')).status).toBe(400);
  });

  it('is blocked for a probation student, as with any extra hours', async () => {
    const s = await scene(); await project(s);
    await User.updateOne({ _id: s.student._id }, { $set: { gpa: 3.8 } });
    expect((await accompany(s, [s.core[0]])).status).toBe(409);
  });
});

describe('Req 82 reopening a processed schedule', () => {
  const processed = async () => { const s = await scene(); await Draft.updateOne({ _id: s.draft.id }, { $set: { status: 'Processed', version: 1 } }); return s; };
  const reopen = (s, user, reason) => post(user, `${DRAFTS}/${s.draft.id}/reopen`, { reason });

  it('returns the schedule to Draft, records the reason and hides it from the student', async () => {
    const s = await processed();
    expect((await get(s.student, `${DRAFTS}/${s.draft.id}`)).status).toBe(200);
    const res = await reopen(s, s.advisor, 'Wrong lab group.');
    expect(res.status).toBe(200);
    expect(res.body.data.draft.status).toBe('Draft');
    expect((await get(s.student, `${DRAFTS}/${s.draft.id}`)).status).toBe(403);
    const entry = await ScheduleActivity.findOne({ action: 'reopened' });
    expect(entry).toBeTruthy();
    expect(entry.reason).toBe('Wrong lab group.');
    expect((await User.findById(s.student._id)).scheduleStatus).toBe('Draft');
  });

  it('lets a Coordinator reopen too', async () => {
    const s = await processed();
    expect((await reopen(s, s.coordinator, 'Coordinator fix.')).status).toBe(200);
  });

  it('requires a reason, up to 500 characters', async () => {
    const s = await processed();
    expect((await reopen(s, s.advisor, '')).status).toBe(409);
    expect((await reopen(s, s.advisor, '   ')).status).toBe(409);
    expect((await reopen(s, s.advisor, undefined)).status).toBe(409);
    const tooLong = await reopen(s, s.advisor, 'x'.repeat(501));
    expect(tooLong.status).toBe(409);
    expect(tooLong.body.error).toMatch(/500/);
    expect((await Draft.findById(s.draft.id)).status).toBe('Processed');
    expect(await ScheduleActivity.countDocuments()).toBe(0);
    expect((await reopen(s, s.advisor, 'x'.repeat(500))).status).toBe(200);
  });

  it('only a processed schedule can be reopened', async () => {
    const s = await scene();
    for (const status of ['Draft', 'Ready for Student Review']) {
      await Draft.updateOne({ _id: s.draft.id }, { $set: { status } });
      const res = await reopen(s, s.advisor, 'Because.');
      expect(res.status).toBe(409);
      expect(res.body.error).toMatch(/only a processed schedule/i);
    }
  });

  it('students and administrators cannot reopen', async () => {
    const s = await processed();
    expect((await reopen(s, s.student, 'Please.')).status).toBe(403);
    expect((await reopen(s, s.admin, 'Please.')).status).toBe(403);
    expect((await Draft.findById(s.draft.id)).status).toBe('Processed');
  });
});
