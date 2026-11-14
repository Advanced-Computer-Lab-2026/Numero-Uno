const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv();

const GraduationPlan = require('../models/GraduationPlan');
const Notification = require('../models/Notification');
const { as, makeScene } = require('./helpers/graduationPlanScene');

beforeAll(connect);
beforeEach(clear);
afterAll(async () => {
  await clear();
  await disconnect();
});

const mine = async (student) => {
  const res = await as(student).get('/api/graduation-plans/mine');
  expect(res.status).toBe(200);
  return res.body.data.plan;
};

describe('Req 114 view my accepted graduation plan', () => {
  it('shows nothing while the plan is a draft or awaiting a decision, then the accepted plan', async () => {
    const scene = await makeScene();
    const { advisor, coordinator, student } = scene;
    expect(await mine(student)).toBeNull();

    const created = await as(advisor).post('/api/graduation-plans', { studentId: student.id, terms: scene.completeTerms() });
    const id = created.body.data.plan.id;
    expect(await mine(student)).toBeNull();

    await as(advisor).post(`/api/graduation-plans/${id}/submit`);
    expect(await mine(student)).toBeNull();

    await as(coordinator).post(`/api/graduation-plans/${id}/decision`, { decision: 'reject', note: 'Fix it.' });
    expect(await mine(student)).toBeNull();

    await as(advisor).post(`/api/graduation-plans/${id}/submit`);
    await as(coordinator).post(`/api/graduation-plans/${id}/decision`, { decision: 'accept', note: 'Good.' });
    const plan = await mine(student);
    expect(plan).toMatchObject({ id, status: 'accepted', advisor: { fullName: 'Dr. Mona Advisor' } });
    expect(plan.terms.map((t) => t.courses.map((c) => c.code))).toEqual([['CSEN 901'], ['CSEN 902'], ['CSEN 903']]);

    const notes = await Notification.find({ recipient: student._id });
    expect(notes.map((n) => n.message)).toEqual([
      'Your graduation plan was accepted. You can now view it under My graduation plan.',
    ]);
  });

  it("only ever shows the signed-in student's own plan", async () => {
    const scene = await makeScene();
    const { otherAdvisor, coordinator, otherStudent, student } = scene;
    const created = await as(otherAdvisor).post('/api/graduation-plans', { studentId: otherStudent.id, terms: [] });
    const id = created.body.data.plan.id;
    // Accepting an empty plan directly in the database is enough to check whose plan is returned.
    await GraduationPlan.updateOne({ _id: id }, { status: 'accepted' });

    expect(await mine(student)).toBeNull();
    expect((await mine(otherStudent)).id).toBe(id);
    expect((await as(student).get(`/api/graduation-plans/${id}`)).status).toBe(403);
    expect((await as(coordinator).get('/api/graduation-plans/mine')).status).toBe(403);
  });
});
