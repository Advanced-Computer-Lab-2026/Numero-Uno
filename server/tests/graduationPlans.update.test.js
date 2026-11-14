const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv();

const GraduationPlan = require('../models/GraduationPlan');
const { as, makeScene } = require('./helpers/graduationPlanScene');

beforeAll(connect);
beforeEach(clear);
afterAll(async () => {
  await clear();
  await disconnect();
});

const createDraft = async (scene, terms = []) => {
  const res = await as(scene.advisor).post('/api/graduation-plans', { studentId: scene.student.id, terms });
  return res.body.data.plan.id;
};

describe('Req 104 update a draft graduation plan', () => {
  it('replaces the placements of my draft', async () => {
    const scene = await makeScene();
    const id = await createDraft(scene);
    const res = await as(scene.advisor).patch(`/api/graduation-plans/${id}`, { terms: scene.completeTerms() });
    expect(res.status).toBe(200);
    expect(res.body.data.plan.unassignedCourses).toEqual([]);
    expect(res.body.data.plan.totalCreditHours).toBe(18);
  });

  it('applies the planning rules to the update', async () => {
    const scene = await makeScene();
    const id = await createDraft(scene);
    const { window, courses } = scene;
    const res = await as(scene.advisor).patch(`/api/graduation-plans/${id}`, {
      terms: [{ ...window[0], courses: [courses.c.id] }],
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain(`CSEN 903 is not offered in ${window[0].season}.`);
  });

  it('cannot update a submitted plan', async () => {
    const scene = await makeScene();
    const id = await createDraft(scene, scene.completeTerms());
    await GraduationPlan.updateOne({ _id: id }, { status: 'submitted' });
    const res = await as(scene.advisor).patch(`/api/graduation-plans/${id}`, { terms: [] });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('A submitted plan cannot be updated.');
    expect((await GraduationPlan.findById(id)).terms[0].courses).toHaveLength(1);
  });

  it("cannot update another Advisor's plan", async () => {
    const scene = await makeScene();
    const id = await createDraft(scene);
    expect((await as(scene.otherAdvisor).patch(`/api/graduation-plans/${id}`, { terms: [] })).status).toBe(404);
    expect((await as(scene.coordinator).patch(`/api/graduation-plans/${id}`, { terms: [] })).status).toBe(403);
  });
});
