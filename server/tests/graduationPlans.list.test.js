const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv();

const request = require('supertest');
const app = require('../app');
const { as, makeScene } = require('./helpers/graduationPlanScene');

beforeAll(connect);
beforeEach(clear);
afterAll(async () => {
  await clear();
  await disconnect();
});

// The scene's advisor submits a plan for their student; the other advisor keeps a private draft.
async function submittedScene() {
  const scene = await makeScene();
  const created = await as(scene.advisor).post('/api/graduation-plans', { studentId: scene.student.id, terms: scene.completeTerms() });
  const submittedId = created.body.data.plan.id;
  await as(scene.advisor).post(`/api/graduation-plans/${submittedId}/submit`);
  const draft = await as(scene.otherAdvisor).post('/api/graduation-plans', { studentId: scene.otherStudent.id, terms: [] });
  return { ...scene, submittedId, draftId: draft.body.data.plan.id };
}

describe('Req 110 view submitted graduation plans', () => {
  it('shows a Coordinator every submitted plan with its status, but no drafts', async () => {
    const { coordinator, submittedId } = await submittedScene();
    const res = await as(coordinator).get('/api/graduation-plans');
    expect(res.status).toBe(200);
    expect(res.body.data.plans).toEqual([
      expect.objectContaining({
        id: submittedId,
        status: 'submitted',
        submittedAt: expect.any(String),
        student: expect.objectContaining({ studentId: '61-1001' }),
        advisor: expect.objectContaining({ fullName: 'Dr. Mona Advisor' }),
      }),
    ]);
  });

  it('shows an Advisor only the plans they submitted', async () => {
    const { advisor, otherAdvisor, submittedId } = await submittedScene();
    expect((await as(advisor).get('/api/graduation-plans')).body.data.plans.map((p) => p.id)).toEqual([submittedId]);
    expect((await as(otherAdvisor).get('/api/graduation-plans')).body.data.plans).toEqual([]);
  });

  it('lets a Coordinator open a submitted plan but never a private draft', async () => {
    const { coordinator, otherAdvisor, submittedId, draftId } = await submittedScene();
    const res = await as(coordinator).get(`/api/graduation-plans/${submittedId}`);
    expect(res.status).toBe(200);
    expect(res.body.data.plan.terms).toHaveLength(3);
    expect((await as(coordinator).get(`/api/graduation-plans/${draftId}`)).status).toBe(404);
    expect((await as(otherAdvisor).get(`/api/graduation-plans/${submittedId}`)).status).toBe(404);
  });

  it('is not available to students or signed-out users', async () => {
    const { student } = await submittedScene();
    expect((await as(student).get('/api/graduation-plans')).status).toBe(403);
    expect((await request(app).get('/api/graduation-plans')).status).toBe(401);
  });
});
