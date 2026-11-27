const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv();

const request = require('supertest');
const app = require('../app');
const User = require('../models/User');
const GraduationPlan = require('../models/GraduationPlan');
const { as, makeScene } = require('./helpers/graduationPlanScene');
const { nextPlanTerms, currentTerm } = require('../utils/graduationPlanRules');

beforeAll(connect);
beforeEach(clear);
afterAll(async () => {
  await clear();
  await disconnect();
});

const label = ({ season, academicYear }) => `${season} ${academicYear}`;

describe('plan window', () => {
  it.each([
    ['2026-11-13', 'Winter 2026/2027', ['Spring 2026/2027', 'Summer 2026/2027', 'Winter 2027/2028']],
    ['2027-01-20', 'Winter 2026/2027', ['Spring 2026/2027', 'Summer 2026/2027', 'Winter 2027/2028']],
    ['2027-03-01', 'Spring 2026/2027', ['Summer 2026/2027', 'Winter 2027/2028', 'Spring 2027/2028']],
    ['2027-08-01', 'Summer 2026/2027', ['Winter 2027/2028', 'Spring 2027/2028', 'Summer 2027/2028']],
  ])('on %s the running term is %s and the plan covers the next three', (day, running, next) => {
    const now = new Date(`${day}T12:00:00Z`);
    expect(label(currentTerm(now))).toBe(running);
    expect(nextPlanTerms(now).map(label)).toEqual(next);
  });
});

describe('Req 103 planning options', () => {
  it('lists the next three terms, the remaining courses and the optional electives', async () => {
    const { advisor, student } = await makeScene();
    const res = await as(advisor).get(`/api/graduation-plans/planning/${student.id}`);
    expect(res.status).toBe(200);
    expect(res.body.data.terms).toHaveLength(3);
    expect(res.body.data.terms[0]).toMatchObject({ creditLimit: expect.any(Number) });
    expect(res.body.data.remainingCourses.map((c) => c.code)).toEqual(['CSEN 901', 'CSEN 902', 'CSEN 903']);
    expect(res.body.data.electives.map((c) => c.code)).toEqual(['CSEN 951']);
    expect(res.body.data.remainingCourses[1].prerequisites).toEqual([expect.objectContaining({ code: 'CSEN 901' })]);
  });

  it("refuses another Advisor's student and non-Advisors", async () => {
    const { advisor, otherStudent, coordinator, student } = await makeScene();
    expect((await as(advisor).get(`/api/graduation-plans/planning/${otherStudent.id}`)).status).toBe(403);
    expect((await as(coordinator).get(`/api/graduation-plans/planning/${student.id}`)).status).toBe(403);
    expect((await as(student).get(`/api/graduation-plans/planning/${student.id}`)).status).toBe(403);
    expect((await request(app).get(`/api/graduation-plans/planning/${student.id}`)).status).toBe(401);
  });
});

describe('Req 103 create a graduation plan', () => {
  it('creates a draft that places every remaining course in the next terms', async () => {
    const { advisor, student, completeTerms } = await makeScene();
    const res = await as(advisor).post('/api/graduation-plans', { studentId: student.id, terms: completeTerms() });
    expect(res.status).toBe(201);
    const { plan } = res.body.data;
    expect(plan).toMatchObject({
      status: 'draft',
      student: { studentId: '61-1001' },
      advisor: { fullName: 'Dr. Mona Advisor' },
    });
    expect(plan.terms.map((t) => t.courses.map((c) => c.code))).toEqual([['CSEN 901'], ['CSEN 902'], ['CSEN 903']]);
    expect(plan.terms[0]).toMatchObject({ creditHours: 6 });
    expect(plan.totalCreditHours).toBe(18);
    expect(plan.unassignedCourses).toEqual([]);
    expect(await GraduationPlan.countDocuments()).toBe(1);
  });

  it('may add electives to the remaining core courses', async () => {
    const { advisor, student, completeTerms, courses } = await makeScene();
    const [first, second, third] = completeTerms();
    const res = await as(advisor).post('/api/graduation-plans', {
      studentId: student.id,
      terms: [{ ...first, courses: [courses.a.id, courses.elective.id] }, second, third],
    });
    expect(res.status).toBe(201);
    expect(res.body.data.plan.terms[0].courses.map((c) => c.code)).toEqual(['CSEN 901', 'CSEN 951']);
    expect(res.body.data.plan.terms[0].creditHours).toBe(10);
  });

  it('respects offering seasons and prerequisite order', async () => {
    const { advisor, student, window, courses } = await makeScene();
    const [first, second, third] = window;
    const res = await as(advisor).post('/api/graduation-plans', {
      studentId: student.id,
      terms: [
        { ...first, courses: [courses.b.id] },
        { ...second, courses: [courses.a.id] },
        { ...third, courses: [courses.c.id] },
      ],
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain(`CSEN 902 is not offered in ${first.season}.`);
    expect(res.body.error).toContain(`CSEN 901 is not offered in ${second.season}.`);
    expect(res.body.error).toContain('CSEN 902 needs CSEN 901 completed or placed in an earlier term.');
  });

  it.each([
    [3, 'Good Academic Standing', 2.5, 34],
    [5, 'Good Academic Standing', 2.5, 30],
    [7, 'Good Academic Standing', 2.5, 28],
    [9, 'Good Academic Standing', 2.5, 24],
    [3, 'Good Academic Standing', 3.7, 26], // probation by GPA: 25% less, rounded up
    [5, 'Probation', 2.0, 23], // probation by standing
    [8, 'Probation', 3.8, 18],
  ])('limits every term to the Req 59 allowance: semester %i, %s, GPA %d -> %i hours (finding 10)', async (
    currentSemester,
    academicStanding,
    gpa,
    limit,
  ) => {
    const { advisor, student } = await makeScene();
    await User.updateOne({ _id: student._id }, { currentSemester, academicStanding, gpa });
    const res = await as(advisor).get(`/api/graduation-plans/planning/${student.id}`);
    expect(res.body.data.terms.map((t) => t.creditLimit)).toEqual([limit, limit, limit]);
  });

  it('caps a separately approved limit at 34 and gives a student on probation no increase', async () => {
    const { advisor, student } = await makeScene();
    const limits = async () =>
      (await as(advisor).get(`/api/graduation-plans/planning/${student.id}`)).body.data.terms.map((t) => t.creditLimit);
    await User.updateOne({ _id: student._id }, { approvedCreditHourLimit: 40 });
    expect(await limits()).toEqual([34, 34, 34]);
    await User.updateOne({ _id: student._id }, { approvedCreditHourLimit: 30, gpa: 3.9 });
    expect(await limits()).toEqual([18, 18, 18]); // semester 9 on probation: 24 less 25%
  });

  it("refuses placements while the student's allowance is unknown, but still shows the plan", async () => {
    const { advisor, student, completeTerms } = await makeScene();
    const created = await as(advisor).post('/api/graduation-plans', { studentId: student.id, terms: completeTerms() });
    await User.updateOne({ _id: student._id }, { $unset: { currentSemester: 1 } });
    const options = await as(advisor).get(`/api/graduation-plans/planning/${student.id}`);
    expect(options.body.data.terms.map((t) => t.creditLimit)).toEqual([null, null, null]);
    const shown = await as(advisor).get(`/api/graduation-plans/${created.body.data.plan.id}`);
    expect(shown.status).toBe(200);
    expect(shown.body.data.plan.terms[0].creditLimit).toBeNull();
    const res = await as(advisor).patch(`/api/graduation-plans/${created.body.data.plan.id}`, { terms: completeTerms() });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('credit-hour allowance is unknown');
  });

  it("keeps each term within the student's standard or approved credit-hour limit", async () => {
    const { advisor, student, completeTerms } = await makeScene();
    await User.updateOne({ _id: student._id }, { approvedCreditHourLimit: 5 });
    const res = await as(advisor).post('/api/graduation-plans', { studentId: student.id, terms: completeTerms() });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/has 6 credit hours, above its 5-hour limit\./);
  });

  it("refuses completed courses, unknown terms, a second plan and other Advisors' students", async () => {
    const { advisor, student, otherStudent, completeTerms, courses, window } = await makeScene();
    const post = (body) => as(advisor).post('/api/graduation-plans', body);

    const withDone = completeTerms();
    withDone[0].courses.push(courses.done.id);
    expect((await post({ studentId: student.id, terms: withDone })).body.error).toContain(
      'CSEN 101 is already completed or being taken.',
    );

    const farTerm = { season: window[0].season, academicYear: '2040/2041', courses: [] };
    expect((await post({ studentId: student.id, terms: [farTerm] })).status).toBe(400);

    expect((await post({ studentId: otherStudent.id, terms: completeTerms() })).status).toBe(403);
    expect((await post({ studentId: student.id, terms: completeTerms() })).status).toBe(201);
    expect((await post({ studentId: student.id, terms: completeTerms() })).status).toBe(409);
  });

  it('opens a plan only for its creating Advisor', async () => {
    const { advisor, otherAdvisor, student, completeTerms } = await makeScene();
    const created = await as(advisor).post('/api/graduation-plans', { studentId: student.id, terms: completeTerms() });
    const id = created.body.data.plan.id;
    expect((await as(advisor).get(`/api/graduation-plans/${id}`)).body.data.plan.id).toBe(id);
    expect((await as(otherAdvisor).get(`/api/graduation-plans/${id}`)).status).toBe(404);
  });
});
