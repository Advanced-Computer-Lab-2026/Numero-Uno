const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv();

const GraduationPlan = require('../models/GraduationPlan');
const Notification = require('../models/Notification');
const { as, createUser, makeScene } = require('./helpers/graduationPlanScene');
const { ROLES } = require('../constants/roles');

beforeAll(connect);
beforeEach(clear);
afterAll(async () => {
  await clear();
  await disconnect();
});

async function submittedScene() {
  const scene = await makeScene();
  const created = await as(scene.advisor).post('/api/graduation-plans', { studentId: scene.student.id, terms: scene.completeTerms() });
  const id = created.body.data.plan.id;
  await as(scene.advisor).post(`/api/graduation-plans/${id}/submit`);
  await Notification.deleteMany({});
  return { ...scene, id };
}

const decide = (user, id, body) => as(user).post(`/api/graduation-plans/${id}/decision`, body);

describe('Req 113 accept or reject a submitted graduation plan', () => {
  it('accepts a plan with a response note and tells the Advisor', async () => {
    const { coordinator, advisor, id } = await submittedScene();
    const res = await decide(coordinator, id, { decision: 'accept', note: 'Feasible within one year.' });
    expect(res.status).toBe(200);
    expect(res.body.data.plan.status).toBe('accepted');
    expect(res.body.data.plan.reviewHistory).toEqual([
      expect.objectContaining({
        decision: 'accepted',
        note: 'Feasible within one year.',
        decidedBy: expect.objectContaining({ fullName: 'Coordinator Cee' }),
      }),
    ]);
    const notes = await Notification.find({ recipient: advisor._id });
    expect(notes.map((n) => n.message)).toEqual(['The graduation plan for Sara Student (61-1001) was accepted.']);
  });

  it('rejects a plan back to its Advisor as a private draft that can be corrected and resubmitted', async () => {
    const { coordinator, advisor, id } = await submittedScene();
    const res = await decide(coordinator, id, { decision: 'reject', note: 'Too heavy in Summer.' });
    expect(res.status).toBe(200);
    expect(res.body.data.plan).toMatchObject({ status: 'draft', submittedAt: null });
    expect(res.body.data.plan.reviewHistory.at(-1)).toMatchObject({ decision: 'rejected', note: 'Too heavy in Summer.' });

    // A private draft again: gone from the Coordinator's list, back in the Advisor's drafts, editable.
    expect((await as(coordinator).get('/api/graduation-plans')).body.data.plans).toEqual([]);
    expect((await as(coordinator).get(`/api/graduation-plans/${id}`)).status).toBe(404);
    const drafts = (await as(advisor).get('/api/graduation-plans/drafts')).body.data.plans;
    expect(drafts.map((p) => p.id)).toEqual([id]);
    const opened = await as(advisor).get(`/api/graduation-plans/${id}`);
    expect(opened.body.data.plan.reviewHistory.at(-1).note).toBe('Too heavy in Summer.');
    expect((await as(advisor).patch(`/api/graduation-plans/${id}`, { terms: [] })).status).toBe(200);

    const notes = await Notification.find({ recipient: advisor._id });
    expect(notes[0].message).toBe(
      'The graduation plan for Sara Student (61-1001) was rejected and returned to your drafts: Too heavy in Summer.',
    );
  });

  it('can be resubmitted and decided again, keeping the earlier decisions', async () => {
    const { coordinator, advisor, id } = await submittedScene();
    await decide(coordinator, id, { decision: 'reject', note: 'Fix it.' });
    expect((await as(advisor).post(`/api/graduation-plans/${id}/submit`)).status).toBe(200);
    const res = await decide(coordinator, id, { decision: 'accept', note: 'Good now.' });
    expect(res.body.data.plan.reviewHistory.map((r) => r.decision)).toEqual(['rejected', 'accepted']);
  });

  it('requires a valid decision and a response note', async () => {
    const { coordinator, id } = await submittedScene();
    expect((await decide(coordinator, id, { decision: 'maybe', note: 'x' })).status).toBe(400);
    expect((await decide(coordinator, id, { decision: 'accept', note: '   ' })).body.error).toBe(
      'Write a response note for the Advisor.',
    );
    expect((await decide(coordinator, id, { decision: 'accept', note: 'x'.repeat(1001) })).status).toBe(400);
    expect((await GraduationPlan.findById(id)).status).toBe('submitted');
  });

  it('decides a plan only once, and only as a Coordinator', async () => {
    const { coordinator, advisor, id } = await submittedScene();
    const second = await createUser({ fullName: 'Coordinator Two', email: 'two@guc.edu.eg', role: ROLES.COORDINATOR });
    expect((await decide(advisor, id, { decision: 'accept', note: 'mine' })).status).toBe(403);

    const results = await Promise.all([
      decide(coordinator, id, { decision: 'accept', note: 'Yes.' }),
      decide(second, id, { decision: 'reject', note: 'No.' }),
    ]);
    // Rejection returns the plan to a private draft. A later racing reader may
    // correctly receive 404; a request that read it before the decision receives 409.
    expect([[200, 409], [200, 404]]).toContainEqual(results.map((r) => r.status).sort());
    expect((await GraduationPlan.findById(id)).reviewHistory).toHaveLength(1);
  });

  it('cannot decide a private draft', async () => {
    const scene = await makeScene();
    const created = await as(scene.advisor).post('/api/graduation-plans', { studentId: scene.student.id, terms: [] });
    expect((await decide(scene.coordinator, created.body.data.plan.id, { decision: 'accept', note: 'x' })).status).toBe(404);
  });
});
