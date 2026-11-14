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

const createDraft = async (scene) => {
  const res = await as(scene.advisor).post('/api/graduation-plans', { studentId: scene.student.id, terms: scene.completeTerms() });
  return res.body.data.plan.id;
};

describe('Req 105 delete a draft graduation plan', () => {
  it('deletes my draft, after which a new plan can be created for the student', async () => {
    const scene = await makeScene();
    const id = await createDraft(scene);
    const res = await as(scene.advisor).delete(`/api/graduation-plans/${id}`);
    expect(res.status).toBe(200);
    expect(await GraduationPlan.countDocuments()).toBe(0);
    expect((await as(scene.advisor).get(`/api/graduation-plans/${id}`)).status).toBe(404);
    expect(await createDraft(scene)).toEqual(expect.any(String));
  });

  it('cannot delete a submitted plan', async () => {
    const scene = await makeScene();
    const id = await createDraft(scene);
    await GraduationPlan.updateOne({ _id: id }, { status: 'submitted' });
    const res = await as(scene.advisor).delete(`/api/graduation-plans/${id}`);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('A submitted plan cannot be deleted.');
    expect(await GraduationPlan.countDocuments()).toBe(1);
  });

  it("cannot delete another Advisor's plan", async () => {
    const scene = await makeScene();
    const id = await createDraft(scene);
    expect((await as(scene.otherAdvisor).delete(`/api/graduation-plans/${id}`)).status).toBe(404);
    expect((await as(scene.student).delete(`/api/graduation-plans/${id}`)).status).toBe(403);
    expect(await GraduationPlan.countDocuments()).toBe(1);
  });
});
