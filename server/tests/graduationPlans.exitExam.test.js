const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv();

const ExitExamRequest = require('../models/ExitExamRequest');
const { as, makeScene } = require('./helpers/graduationPlanScene');

beforeAll(connect);
beforeEach(clear);
afterAll(async () => {
  await clear();
  await disconnect();
});

// An exit-exam request for CSEN 903 (the scene's third remaining course) in the given status.
const exitExam = (scene, status) =>
  ExitExamRequest.create({
    student: scene.student._id,
    course: scene.courses.c._id,
    reason: 'Not offered in a valid term before graduation.',
    requestedBy: scene.advisor._id,
    status,
  });

// Every remaining course placed except CSEN 903.
const withoutC = (scene) => scene.completeTerms().slice(0, 2);

describe('Req 103, 107 an approved exit exam replaces its course in the plan', () => {
  it('no longer lists the covered course as remaining', async () => {
    const scene = await makeScene();
    await exitExam(scene, 'approved');
    const res = await as(scene.advisor).get(`/api/graduation-plans/planning/${scene.student.id}`);
    expect(res.body.data.remainingCourses.map((c) => c.code)).toEqual(['CSEN 901', 'CSEN 902']);
  });

  it('lets the plan be submitted without placing the covered course', async () => {
    const scene = await makeScene();
    await exitExam(scene, 'approved');
    const created = await as(scene.advisor).post('/api/graduation-plans', { studentId: scene.student.id, terms: withoutC(scene) });
    expect(created.body.data.plan.unassignedCourses).toEqual([]);
    const res = await as(scene.advisor).post(`/api/graduation-plans/${created.body.data.plan.id}/submit`);
    expect(res.status).toBe(200);
    expect(res.body.data.plan.status).toBe('submitted');
  });

  it.each(['pending', 'rejected'])('still requires the course when the exit exam is %s', async (status) => {
    const scene = await makeScene();
    await exitExam(scene, status);
    const created = await as(scene.advisor).post('/api/graduation-plans', { studentId: scene.student.id, terms: withoutC(scene) });
    const res = await as(scene.advisor).post(`/api/graduation-plans/${created.body.data.plan.id}/submit`);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Assign every remaining course to a term: CSEN 903.');
  });
});
