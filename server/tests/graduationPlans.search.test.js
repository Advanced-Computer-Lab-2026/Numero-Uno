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

// Two submitted plans, one per Advisor.
async function searchScene() {
  const scene = await makeScene();
  const plan = (student, createdBy, submittedAt) =>
    GraduationPlan.create({ student: student._id, createdBy: createdBy._id, status: 'submitted', submittedAt, terms: [] });
  const mine = await plan(scene.student, scene.advisor, new Date('2026-11-01T09:00:00Z'));
  const theirs = await plan(scene.otherStudent, scene.otherAdvisor, new Date('2026-11-02T09:00:00Z'));
  return { ...scene, ids: { mine: mine.id, theirs: theirs.id } };
}

const search = async (user, text, extra = {}) =>
  (await as(user).get('/api/graduation-plans').query({ search: text, ...extra })).body.data.plans.map((p) => p.id);

describe('Req 112 search submitted graduation plans', () => {
  it.each([
    ['a student ID', '61-2002'],
    ['part of a student ID', '2002'],
    ["the Advisor's name in any case", 'karim other'],
    ["the Advisor's GUC email", 'KARIM@guc.edu.eg'],
  ])('finds a plan by %s', async (_label, text) => {
    const { coordinator, ids } = await searchScene();
    expect(await search(coordinator, text)).toEqual([ids.theirs]);
  });

  it('treats the search as plain text and finds nothing for unknown values', async () => {
    const { coordinator } = await searchScene();
    expect(await search(coordinator, '.*')).toEqual([]);
    expect(await search(coordinator, 'nobody')).toEqual([]);
  });

  it('does not match student names, only IDs', async () => {
    const { coordinator } = await searchScene();
    expect(await search(coordinator, 'Omar Other')).toEqual([]);
  });

  it('combines with the filters', async () => {
    const { coordinator, otherAdvisor } = await searchScene();
    expect(await search(coordinator, '61-', { advisor: otherAdvisor.id })).toHaveLength(1);
    expect(await search(coordinator, '61-', { status: 'accepted' })).toEqual([]);
  });
});
