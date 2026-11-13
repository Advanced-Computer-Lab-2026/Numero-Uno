const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv();

const GraduationPlan = require('../models/GraduationPlan');
const { as, createUser, makeScene } = require('./helpers/graduationPlanScene');
const { ROLES } = require('../constants/roles');

beforeAll(connect);
beforeEach(clear);
afterAll(async () => {
  await clear();
  await disconnect();
});

// Three submitted plans by two Advisors on different days (one accepted), plus a private draft.
async function filterScene() {
  const scene = await makeScene();
  const third = await createUser({
    fullName: 'Hana Third',
    email: 'hana@student.guc.edu.eg',
    role: ROLES.ADVISING_STUDENT,
    studentId: '61-3003',
    major: 'CS',
    advisor: scene.advisor._id,
  });
  const fourth = await createUser({
    fullName: 'Ziad Fourth',
    email: 'ziad@student.guc.edu.eg',
    role: ROLES.ADVISING_STUDENT,
    studentId: '61-4004',
    major: 'CS',
    advisor: scene.advisor._id,
  });
  const plan = (student, createdBy, status, submittedAt) =>
    GraduationPlan.create({ student: student._id, createdBy: createdBy._id, status, submittedAt, terms: [] });
  const p1 = await plan(scene.student, scene.advisor, 'submitted', new Date('2026-11-01T09:00:00Z'));
  const p2 = await plan(scene.otherStudent, scene.otherAdvisor, 'accepted', new Date('2026-11-05T22:30:00Z'));
  const p3 = await plan(third, scene.advisor, 'submitted', new Date('2026-11-10T12:00:00Z'));
  await plan(fourth, scene.advisor, 'draft', null);
  return { ...scene, ids: { p1: p1.id, p2: p2.id, p3: p3.id } };
}

const list = (user, query) => as(user).get('/api/graduation-plans').query(query);

describe('Req 111 filter submitted graduation plans', () => {
  it('filters by status', async () => {
    const { coordinator, ids } = await filterScene();
    expect((await list(coordinator, { status: 'accepted' })).body.data.plans.map((p) => p.id)).toEqual([ids.p2]);
    expect((await list(coordinator, { status: 'submitted' })).body.data.plans.map((p) => p.id)).toEqual([ids.p3, ids.p1]);
  });

  it('filters by Advisor', async () => {
    const { coordinator, otherAdvisor, ids } = await filterScene();
    const res = await list(coordinator, { advisor: otherAdvisor.id });
    expect(res.body.data.plans.map((p) => p.id)).toEqual([ids.p2]);
  });

  it('filters by submission date, including both ends', async () => {
    const { coordinator, ids } = await filterScene();
    const res = await list(coordinator, { submittedFrom: '2026-11-01', submittedTo: '2026-11-05' });
    expect(res.body.data.plans.map((p) => p.id)).toEqual([ids.p2, ids.p1]);
    expect((await list(coordinator, { submittedFrom: '2026-11-06' })).body.data.plans.map((p) => p.id)).toEqual([ids.p3]);
  });

  it('combines filters', async () => {
    const { coordinator, advisor, ids } = await filterScene();
    const res = await list(coordinator, { advisor: advisor.id, status: 'submitted', submittedTo: '2026-11-02' });
    expect(res.body.data.plans.map((p) => p.id)).toEqual([ids.p1]);
  });

  it('never returns drafts, even when asked for', async () => {
    const { coordinator } = await filterScene();
    const res = await list(coordinator, { status: 'draft' });
    expect(res.status).toBe(400);
    const all = await list(coordinator, {});
    expect(all.body.data.plans.every((p) => p.status !== 'draft')).toBe(true);
    expect(all.body.data.plans).toHaveLength(3);
  });

  it('offers the statuses and the Advisors who submitted plans', async () => {
    const { coordinator } = await filterScene();
    const { filterOptions } = (await list(coordinator, {})).body.data;
    expect(filterOptions.statuses).toEqual(['submitted', 'accepted']);
    expect(filterOptions.advisors.map((a) => a.fullName)).toEqual(['Dr. Karim Other', 'Dr. Mona Advisor']);
  });

  it('rejects invalid filter values', async () => {
    const { coordinator } = await filterScene();
    expect((await list(coordinator, { advisor: 'nope' })).status).toBe(400);
    expect((await list(coordinator, { submittedFrom: '2026-13-01' })).status).toBe(400);
    expect((await list(coordinator, { submittedFrom: '2026-11-10', submittedTo: '2026-11-01' })).status).toBe(400);
  });

  it("keeps an Advisor's list to their own plans whatever the filter", async () => {
    const { otherAdvisor, advisor } = await filterScene();
    expect((await list(otherAdvisor, { advisor: advisor.id })).body.data.plans).toEqual([]);
  });
});
