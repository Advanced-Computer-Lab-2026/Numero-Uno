const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv(); // must run before the app/services read process.env

const AcademicTerm = require('../models/AcademicTerm');
const ScheduleAssignment = require('../models/ScheduleAssignment');
const SwapRequest = require('../models/SwapRequest');
const User = require('../models/User');
const { ROLES } = require('../constants/roles');
const { buildSwapScene, createStudent, assign, as } = require('./helpers/swapScene');

beforeAll(connect);
beforeEach(clear);
afterAll(async () => {
  await clear();
  await disconnect();
});

describe('Req 36: view open swap requests I am eligible to complete', () => {
  let scene;
  let requester; // in G1, wants G2 or G3
  let viewer; // in G2

  const submit = (user, groups) => as(user).post('/api/swap-requests', { desiredGroupIds: groups.map((g) => g.id) });
  const openFor = async (user) => {
    const res = await as(user).get('/api/swap-requests/open');
    expect(res.status).toBe(200);
    return res.body.data.requests;
  };

  beforeEach(async () => {
    scene = await buildSwapScene();
    requester = await createStudent({ fullName: 'Hidden Requester' });
    viewer = await createStudent();
    await assign(requester, scene.groups.G1);
    await assign(viewer, scene.groups.G2);
    expect((await submit(requester, [scene.groups.G2, scene.groups.G3])).status).toBe(201);
  });

  it("shows the requester's group, complete schedule and desired groups to a student in a desired group", async () => {
    const [request, ...rest] = await openFor(viewer);

    expect(rest).toEqual([]);
    expect(request).toMatchObject({
      term: 'Winter 2098/2099',
      currentGroup: { id: scene.groups.G1.id, studyGroup: 'G1', totalCreditHours: 10 },
      desiredGroups: [{ studyGroup: 'G2' }, { studyGroup: 'G3' }],
    });
    expect(request.currentGroup.courses.map((c) => [c.code, c.lecture.groupNumber, c.tutorial.groupNumber])).toEqual([
      ['CSEN 301', 1, 1],
      ['MATH 401', 1, 1],
    ]);
    expect(request.currentGroup.slots).toHaveLength(4);
  });

  it("never reveals who made the request", async () => {
    const [request] = await openFor(viewer);
    const sent = JSON.stringify(request);

    expect(Object.keys(request).sort()).toEqual(['createdAt', 'currentGroup', 'desiredGroups', 'id', 'swapDeadline', 'term']);
    for (const secret of [requester.id, requester.fullName, requester.email, requester.studentId]) {
      expect(sent).not.toContain(secret);
    }
  });

  it('is hidden from a student whose group the requester did not ask for', async () => {
    const other = await createStudent();
    await assign(other, scene.groups.G1); // the requester's own group

    expect(await openFor(other)).toEqual([]);
  });

  it('is hidden from the requester themselves', async () => {
    expect(await openFor(requester)).toEqual([]);
  });

  it('is hidden from a student in a desired group of another term', async () => {
    const other = await createStudent();
    await assign(other, scene.groups.G5);

    expect(await openFor(other)).toEqual([]);
  });

  it('is hidden from a student without a processed schedule', async () => {
    expect(await openFor(await createStudent())).toEqual([]);
  });

  it('is hidden once the two groups no longer have exactly the same courses', async () => {
    // The Coordinator dropped MATH 401 from the viewer's group after the request was made (Req 29).
    await scene.groups.G2.constructor.updateOne({ _id: scene.groups.G2._id }, { $pop: { entries: 1 } });

    expect(await openFor(viewer)).toEqual([]);
  });

  it('is hidden once the requester has moved to another group', async () => {
    await ScheduleAssignment.updateOne({ student: requester._id }, { $set: { template: scene.groups.G3._id } });

    expect(await openFor(viewer)).toEqual([]);
  });

  it('is hidden once the requester is no longer an active Normal Student', async () => {
    await User.updateOne({ _id: requester._id }, { $set: { isActive: false } });

    expect(await openFor(viewer)).toEqual([]);
  });

  it.each(['Completed', 'Withdrawn'])('is hidden once the request is %s', async (status) => {
    await SwapRequest.updateOne({}, { $set: { status } });

    expect(await openFor(viewer)).toEqual([]);
  });

  it("is hidden once the term's swap deadline has passed", async () => {
    await AcademicTerm.updateOne({ _id: scene.term._id }, { $set: { swapDeadline: new Date(Date.now() - 60_000) } });

    expect(await openFor(viewer)).toEqual([]);
    expect((await SwapRequest.findOne()).status).toBe('Open'); // Expired is worked out, not stored
  });

  it('lists every eligible request, oldest first', async () => {
    const second = await createStudent();
    await assign(second, scene.groups.G3);
    await submit(second, [scene.groups.G2]);

    const requests = await openFor(viewer);

    expect(requests.map((r) => r.currentGroup.studyGroup)).toEqual(['G1', 'G3']);
  });

  it('is for Normal Students only, and needs a login', async () => {
    const advising = await createStudent({ role: ROLES.ADVISING_STUDENT });

    expect((await as(advising).get('/api/swap-requests/open')).status).toBe(403);
    expect((await as(null).get('/api/swap-requests/open')).status).toBe(401);
  });
});
