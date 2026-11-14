const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv();

const mongoose = require('mongoose');
const GraduationPlan = require('../models/GraduationPlan');
const Notification = require('../models/Notification');
const StudentCourseRecord = require('../models/StudentCourseRecord');
const { as, makeScene } = require('./helpers/graduationPlanScene');

beforeAll(connect);
beforeEach(clear);
afterAll(async () => {
  await clear();
  await disconnect();
});

const createDraft = async (scene, terms = scene.completeTerms()) => {
  const res = await as(scene.advisor).post('/api/graduation-plans', { studentId: scene.student.id, terms });
  return res.body.data.plan.id;
};

describe('Req 107 submit a finalized graduation plan', () => {
  it('submits a complete draft, makes it read-only and notifies the Coordinators', async () => {
    const scene = await makeScene();
    const id = await createDraft(scene);
    const res = await as(scene.advisor).post(`/api/graduation-plans/${id}/submit`);
    expect(res.status).toBe(200);
    expect(res.body.data.plan).toMatchObject({ status: 'submitted', submittedAt: expect.any(String) });

    expect((await as(scene.advisor).patch(`/api/graduation-plans/${id}`, { terms: [] })).status).toBe(409);
    expect((await as(scene.advisor).delete(`/api/graduation-plans/${id}`)).status).toBe(409);
    expect((await as(scene.advisor).get('/api/graduation-plans/drafts')).body.data.plans).toEqual([]);

    const notes = await Notification.find({ recipient: scene.coordinator._id });
    expect(notes.map((n) => n.message)).toEqual([
      'Dr. Mona Advisor submitted a graduation plan for Sara Student (61-1001).',
    ]);
  });

  it('refuses while a remaining course is unassigned', async () => {
    const scene = await makeScene();
    const [first, second] = scene.completeTerms();
    const id = await createDraft(scene, [first, second]);
    const res = await as(scene.advisor).post(`/api/graduation-plans/${id}/submit`);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Assign every remaining course to a term: CSEN 903.');
    expect((await GraduationPlan.findById(id)).status).toBe('draft');
  });

  it('checks the plan again against the latest records', async () => {
    const scene = await makeScene();
    const id = await createDraft(scene);
    // The student has since completed a course the plan still places.
    await StudentCourseRecord.create({
      student: scene.student._id,
      course: scene.courses.c._id,
      academicTerm: new mongoose.Types.ObjectId(),
      status: 'completed',
    });
    const res = await as(scene.advisor).post(`/api/graduation-plans/${id}/submit`);
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('CSEN 903 is already completed or being taken.');
  });

  it('submits only once, and only the creating Advisor', async () => {
    const scene = await makeScene();
    const id = await createDraft(scene);
    expect((await as(scene.otherAdvisor).post(`/api/graduation-plans/${id}/submit`)).status).toBe(404);
    expect((await as(scene.coordinator).post(`/api/graduation-plans/${id}/submit`)).status).toBe(403);

    const [first, second] = await Promise.all([
      as(scene.advisor).post(`/api/graduation-plans/${id}/submit`),
      as(scene.advisor).post(`/api/graduation-plans/${id}/submit`),
    ]);
    expect([first.status, second.status].sort()).toEqual([200, 409]);
    expect(await Notification.countDocuments()).toBe(1);
  });
});
