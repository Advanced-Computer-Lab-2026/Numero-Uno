// Req 64-69: requesting, listing, searching, filtering, opening and deciding mandatory-course removal requests.
// Needs the test MongoDB to run as a replica set (approving a request uses a transaction).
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
const Removal = require('../models/MandatoryCourseRemovalRequest');
const { signToken } = require('../services/tokenService');
const { getMandatoryCandidates } = require('../services/advisingStudentService');

const BASE = '/api/mandatory-course-removal-requests';
const as = (user) => ({ Authorization: `Bearer ${signToken(user)}` });
const post = (user, url, body = {}) => request(app).post(url).set(as(user)).send(body);
const get = (user, url) => request(app).get(url).set(as(user));
const patch = (user, url, body = {}) => request(app).patch(url).set(as(user)).send(body);

async function scene() {
  const account = (role, name, fields = {}) => User.create({
    role, fullName: name, email: `${name}@${role.includes('student') ? 'student.' : ''}guc.edu.eg`, password: 'Password123!', ...fields,
  });
  const advisor = await account('advisor', 'removaladvisor', { isAdvisorInSystem: true });
  const otherAdvisor = await account('advisor', 'otheradvisor', { isAdvisorInSystem: true });
  const coordinator = await account('coordinator', 'removalcoord');
  const student = await account('advising_student', 'removalstudent', {
    studentId: 'RMV-1', major: 'CS', currentSemester: 5, gpa: 2, academicStanding: 'Good Standing', advisor: advisor._id,
  });
  const term = await Term.create({
    season: 'Winter', academicYear: '2030/2031', termStart: '2030-09-01', termEnd: '2031-01-31', teachingStart: '2030-09-05',
    teachingEnd: '2031-01-20', advisingDeadline: '2030-10-01', swapDeadline: '2030-10-15',
  });
  const course = (code, name) => Course.create({ code, name, creditHours: 3, type: 'core', majors: [{ major: 'CS', semester: 3 }], seasons: ['Winter'] });
  const failed = await course('RMV 101', 'Failed course');
  const unattended = await course('RMV 102', 'Unattended course');
  const passed = await course('RMV 103', 'Passed course');
  await Record.create([
    { student: student._id, course: failed._id, academicTerm: term._id, status: 'failed', examSession: 'regular' },
    { student: student._id, course: unattended._id, academicTerm: term._id, status: 'unattended', examSession: 'regular' },
    { student: student._id, course: passed._id, academicTerm: term._id, status: 'completed', examSession: 'regular' },
  ]);
  return { advisor, otherAdvisor, coordinator, student, term, failed, unattended, passed };
}
const submit = (s, over = {}) => post(s.advisor, BASE, { studentId: s.student.id, courseId: s.failed.id, reason: 'Entitled to a makeup.', ...over });

beforeAll(connect);
beforeEach(clear);
afterAll(async () => { await clear(); await disconnect(); });

describe('Req 64 an Advisor requests removal of a mandatory course', () => {
  it('creates a pending request with the valid case that applies', async () => {
    const s = await scene();
    const res = await submit(s);
    expect(res.status).toBe(201);
    expect(res.body.data.request).toMatchObject({
      status: 'pending', reason: 'Entitled to a makeup.',
      grounds: { value: 'first_makeup' },
      course: { code: 'RMV 101' }, student: { studentId: 'RMV-1' },
    });
  });

  it('only an Advisor may create one', async () => {
    const s = await scene();
    expect((await post(s.coordinator, BASE, { studentId: s.student.id, courseId: s.failed.id, reason: 'x' })).status).toBe(403);
  });

  it('requires a reason and valid ids', async () => {
    const s = await scene();
    expect((await submit(s, { reason: '   ' })).status).toBe(400);
    expect((await submit(s, { reason: 'x'.repeat(2001) })).status).toBe(400);
    expect((await submit(s, { studentId: 'nope' })).status).toBe(400);
    expect((await submit(s, { courseId: 'nope' })).status).toBe(400);
  });

  it('only for a student assigned to that Advisor', async () => {
    const s = await scene();
    expect((await post(s.otherAdvisor, BASE, { studentId: s.student.id, courseId: s.failed.id, reason: 'x' })).status).toBe(404);
  });

  it('refuses a course that is not a mandatory candidate', async () => {
    const s = await scene();
    expect((await submit(s, { courseId: s.passed.id })).status).toBe(409);
  });

  it('refuses a case that is not valid (unattended course has no makeup, under 157 hours)', async () => {
    const s = await scene();
    const res = await submit(s, { courseId: s.unattended.id });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/not a valid case/i);
  });

  it('refuses an unknown or inapplicable grounds value', async () => {
    const s = await scene();
    expect((await submit(s, { grounds: 'made_up' })).status).toBe(400);
    expect((await submit(s, { grounds: 'second_makeup' })).status).toBe(409);
  });

  it('refuses a second pending request for the same course', async () => {
    const s = await scene();
    expect((await submit(s)).status).toBe(201);
    expect((await submit(s)).status).toBe(409);
  });
});

describe('Req 65-68 Coordinator lists, searches, filters and opens requests', () => {
  async function seed(s) {
    const second = await Course.create({ code: 'RMV 201', name: 'Second', creditHours: 3, type: 'core', majors: [{ major: 'CS', semester: 3 }], seasons: ['Winter'] });
    await Record.create({ student: s.student._id, course: second._id, academicTerm: s.term._id, status: 'failed', examSession: 'regular' });
    const other = await User.create({
      role: 'advising_student', fullName: 'Other Student', email: 'otherstudent@student.guc.edu.eg', password: 'Password123!',
      studentId: 'RMV-2', major: 'CS', currentSemester: 5, advisor: s.otherAdvisor._id,
    });
    await Record.create({ student: other._id, course: second._id, academicTerm: s.term._id, status: 'failed', examSession: 'regular' });
    const base = { reason: 'Because.', grounds: 'first_makeup' };
    const a = await Removal.create({ ...base, student: s.student._id, course: s.failed._id, advisor: s.advisor._id, createdAt: new Date('2030-01-10T10:00:00Z') });
    const b = await Removal.create({ ...base, student: other._id, course: second._id, advisor: s.otherAdvisor._id, status: 'approved', createdAt: new Date('2030-02-20T10:00:00Z') });
    return { a, b };
  }
  const ids = (res) => res.body.data.requests.map((r) => r.id).sort();

  it('lists every request for a Coordinator only', async () => {
    const s = await scene(); const { a, b } = await seed(s);
    const res = await get(s.coordinator, BASE);
    expect(res.status).toBe(200);
    expect(ids(res)).toEqual([a.id, b.id].sort());
    expect((await get(s.advisor, BASE)).status).toBe(403);
  });

  it('searches by student ID, course code, Advisor name and Advisor GUC email', async () => {
    const s = await scene(); const { a, b } = await seed(s);
    expect(ids(await get(s.coordinator, `${BASE}?search=RMV-1`))).toEqual([a.id]);
    expect(ids(await get(s.coordinator, `${BASE}?search=RMV%20201`))).toEqual([b.id]);
    expect(ids(await get(s.coordinator, `${BASE}?search=otheradvisor`))).toEqual([b.id]);
    expect(ids(await get(s.coordinator, `${BASE}?search=removaladvisor@guc.edu.eg`))).toEqual([a.id]);
    expect(ids(await get(s.coordinator, `${BASE}?search=zzz`))).toEqual([]);
  });

  it('filters by Advisor, status and submission date, alone or together', async () => {
    const s = await scene(); const { a, b } = await seed(s);
    expect(ids(await get(s.coordinator, `${BASE}?advisor=${s.advisor.id}`))).toEqual([a.id]);
    expect(ids(await get(s.coordinator, `${BASE}?status=approved`))).toEqual([b.id]);
    expect(ids(await get(s.coordinator, `${BASE}?from=2030-02-01`))).toEqual([b.id]);
    expect(ids(await get(s.coordinator, `${BASE}?to=2030-01-31`))).toEqual([a.id]);
    expect(ids(await get(s.coordinator, `${BASE}?to=2030-01-10`))).toEqual([a.id]); // the whole end day counts
    expect(ids(await get(s.coordinator, `${BASE}?from=2030-01-01&to=2030-12-31&status=pending`))).toEqual([a.id]);
  });

  it('rejects invalid filters', async () => {
    const s = await scene();
    expect((await get(s.coordinator, `${BASE}?status=bogus`)).status).toBe(400);
    expect((await get(s.coordinator, `${BASE}?advisor=bogus`)).status).toBe(400);
    expect((await get(s.coordinator, `${BASE}?from=not-a-date`)).status).toBe(400);
    expect((await get(s.coordinator, `${BASE}?from=2030-03-01&to=2030-01-01`)).status).toBe(400);
  });

  it('opens one request with its details, and reports a missing one', async () => {
    const s = await scene(); const { a } = await seed(s);
    const res = await get(s.coordinator, `${BASE}/${a.id}`);
    expect(res.status).toBe(200);
    expect(res.body.data.request).toMatchObject({ id: a.id, reason: 'Because.', advisor: { fullName: 'removaladvisor' }, course: { code: 'RMV 101' } });
    expect((await get(s.coordinator, `${BASE}/000000000000000000000000`)).status).toBe(404);
    expect((await get(s.coordinator, `${BASE}/bogus`)).status).toBe(400);
  });

  it('offers Advisors and statuses for the filters', async () => {
    const s = await scene(); await seed(s);
    const res = await get(s.coordinator, `${BASE}/filter-options`);
    expect(res.status).toBe(200);
    expect(res.body.data.advisors).toHaveLength(2);
    expect(res.body.data.statuses).toEqual(expect.arrayContaining(['pending', 'approved', 'rejected']));
  });
});

describe('Req 69 Coordinator approves or rejects a request', () => {
  async function withDraft(s, status = 'Ready for Student Review') {
    const offering = await Offering.create({
      course: s.failed._id, academicTerm: s.term._id, published: true, eligibleGroups: [{ major: 'CS', semester: 5 }],
      slots: [{ type: 'lecture', day: 'Sunday', groupNumber: 1, startTime: '08:30', endTime: '10:30', room: 'R1', maxCapacity: 5, assignedStudentCount: 1 }],
    });
    const draft = await Draft.create({
      student: s.student._id, academicTerm: s.term._id, status,
      courses: [{ course: s.failed._id, offering: offering._id, slots: [offering.slots[0]._id] }],
    });
    return { offering, draft };
  }
  const decide = (s, id, body) => patch(s.coordinator, `${BASE}/${id}/decision`, body);

  it('requires a decision and a response note, and only a Coordinator may decide', async () => {
    const s = await scene(); const id = (await submit(s)).body.data.request.id;
    expect((await decide(s, id, { decision: 'maybe', note: 'x' })).status).toBe(400);
    expect((await decide(s, id, { decision: 'approve', note: '   ' })).status).toBe(400);
    expect((await decide(s, id, { decision: 'approve', note: 'x'.repeat(1001) })).status).toBe(400);
    expect((await patch(s.advisor, `${BASE}/${id}/decision`, { decision: 'approve', note: 'x' })).status).toBe(403);
    expect((await Removal.findById(id)).status).toBe('pending');
  });

  it('approval removes the course from the mandatory list and an unprocessed draft, and frees its seat', async () => {
    const s = await scene(); const id = (await submit(s)).body.data.request.id;
    const { offering, draft } = await withDraft(s);
    expect((await getMandatoryCandidates(s.student.id)).map((c) => c.id)).toContain(s.failed.id);

    const res = await decide(s, id, { decision: 'approve', note: 'Approved: first makeup applies.' });
    expect(res.status).toBe(200);
    expect(res.body.data.request).toMatchObject({ status: 'approved', response: { note: 'Approved: first makeup applies.' } });

    expect((await getMandatoryCandidates(s.student.id)).map((c) => c.id)).not.toContain(s.failed.id);
    expect((await Draft.findById(draft.id)).courses).toHaveLength(0);
    expect((await Offering.findById(offering.id)).slots[0].assignedStudentCount).toBe(0);
  });

  it('approval leaves a processed schedule alone', async () => {
    const s = await scene(); const id = (await submit(s)).body.data.request.id;
    const { offering, draft } = await withDraft(s, 'Processed');
    expect((await decide(s, id, { decision: 'approve', note: 'ok' })).status).toBe(200);
    expect((await Draft.findById(draft.id)).courses).toHaveLength(1);
    expect((await Offering.findById(offering.id)).slots[0].assignedStudentCount).toBe(1);
  });

  it('rejection keeps the course mandatory and its draft entry', async () => {
    const s = await scene(); const id = (await submit(s)).body.data.request.id;
    const { draft } = await withDraft(s, 'Draft');
    const res = await decide(s, id, { decision: 'reject', note: 'No valid case.' });
    expect(res.status).toBe(200);
    expect(res.body.data.request.status).toBe('rejected');
    expect((await getMandatoryCandidates(s.student.id)).map((c) => c.id)).toContain(s.failed.id);
    expect((await Draft.findById(draft.id)).courses).toHaveLength(1);
  });

  it('a request can be decided only once, and a seat is never freed twice', async () => {
    const s = await scene(); const id = (await submit(s)).body.data.request.id;
    const { offering } = await withDraft(s);
    expect((await decide(s, id, { decision: 'approve', note: 'ok' })).status).toBe(200);
    expect((await decide(s, id, { decision: 'approve', note: 'again' })).status).toBe(409);
    expect((await decide(s, id, { decision: 'reject', note: 'flip' })).status).toBe(409);
    expect((await Offering.findById(offering.id)).slots[0].assignedStudentCount).toBe(0);
    expect((await Removal.findById(id)).status).toBe('approved');
  });

  it('reports an unknown request', async () => {
    const s = await scene();
    expect((await decide(s, '000000000000000000000000', { decision: 'approve', note: 'ok' })).status).toBe(404);
  });
});
