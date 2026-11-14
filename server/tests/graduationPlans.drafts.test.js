const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv();

const { as, makeScene } = require('./helpers/graduationPlanScene');

beforeAll(connect);
beforeEach(clear);
afterAll(async () => {
  await clear();
  await disconnect();
});

describe('Req 106 save an unfinished plan as a private draft', () => {
  it('saves a plan with unassigned courses, reporting what is still missing', async () => {
    const { advisor, student, completeTerms } = await makeScene();
    const [first] = completeTerms();
    const res = await as(advisor).post('/api/graduation-plans', { studentId: student.id, terms: [first] });
    expect(res.status).toBe(201);
    expect(res.body.data.plan.status).toBe('draft');
    expect(res.body.data.plan.terms).toHaveLength(3);
    expect(res.body.data.plan.unassignedCourses.map((c) => c.code)).toEqual(['CSEN 902', 'CSEN 903']);
  });

  it('still refuses invalid placements in a draft', async () => {
    const { advisor, student, window, courses } = await makeScene();
    const res = await as(advisor).post('/api/graduation-plans', {
      studentId: student.id,
      terms: [{ ...window[0], courses: [courses.b.id] }],
    });
    expect(res.status).toBe(400);
  });

  it("lists only the Advisor's own drafts", async () => {
    const { advisor, otherAdvisor, student, otherStudent, completeTerms } = await makeScene();
    await as(advisor).post('/api/graduation-plans', { studentId: student.id, terms: completeTerms() });
    await as(otherAdvisor).post('/api/graduation-plans', { studentId: otherStudent.id, terms: [] });

    const mine = await as(advisor).get('/api/graduation-plans/drafts');
    expect(mine.status).toBe(200);
    expect(mine.body.data.plans).toEqual([
      expect.objectContaining({ status: 'draft', student: expect.objectContaining({ studentId: '61-1001' }), totalCreditHours: 18 }),
    ]);
    const theirs = await as(otherAdvisor).get('/api/graduation-plans/drafts');
    expect(theirs.body.data.plans.map((p) => p.student.studentId)).toEqual(['61-2002']);
  });

  it('hides a draft from the Coordinator, the student and other Advisors', async () => {
    const { advisor, otherAdvisor, coordinator, student, completeTerms } = await makeScene();
    const created = await as(advisor).post('/api/graduation-plans', { studentId: student.id, terms: completeTerms() });
    const path = `/api/graduation-plans/${created.body.data.plan.id}`;

    expect((await as(advisor).get(path)).status).toBe(200);
    expect((await as(otherAdvisor).get(path)).status).toBe(404);
    expect((await as(coordinator).get(path)).status).not.toBe(200);
    expect((await as(student).get(path)).status).not.toBe(200);
    expect((await as(coordinator).get('/api/graduation-plans/drafts')).status).toBe(403);
  });
});
