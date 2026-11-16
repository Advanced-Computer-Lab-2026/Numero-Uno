const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv(); // must run before the app/services read process.env

const AcademicTerm = require('../models/AcademicTerm');
const SwapRequest = require('../models/SwapRequest');
const { ROLES } = require('../constants/roles');
const { buildSwapScene, createStudent, assign, as } = require('./helpers/swapScene');

beforeAll(connect);
beforeEach(clear);
afterAll(async () => {
  await clear();
  await disconnect();
});

describe('Req 35: submit a whole-schedule swap request', () => {
  let scene;
  let me;

  beforeEach(async () => {
    scene = await buildSwapScene();
    me = await createStudent();
    await assign(me, scene.groups.G1);
  });

  const submit = (user, desiredGroupIds) => as(user).post('/api/swap-requests', { desiredGroupIds });

  it('opens a request for the chosen groups, with the current group and full schedule taken from the record', async () => {
    const res = await submit(me, [scene.groups.G2.id, scene.groups.G3.id]);

    expect(res.status).toBe(201);
    const { request } = res.body.data;
    expect(request).toMatchObject({
      status: 'Open',
      term: 'Winter 2098/2099',
      currentGroup: { id: scene.groups.G1.id, major: 'CS', semester: 3, studyGroup: 'G1', totalCreditHours: 10 },
      desiredGroups: [
        { id: scene.groups.G2.id, studyGroup: 'G2' },
        { id: scene.groups.G3.id, studyGroup: 'G3' },
      ],
      movedTo: null,
    });
    expect(request.currentGroup.courses.map((c) => c.code)).toEqual(['CSEN 301', 'MATH 401']);
    expect(request.currentGroup.slots).toHaveLength(4);
    expect(request.currentGroup.courses[0].tutorial).toMatchObject({ groupNumber: 1, day: 'Monday', room: 'C7.01' });
    expect(await SwapRequest.countDocuments({ requester: me._id, status: 'Open' })).toBe(1);
  });

  it('ignores any current group or schedule sent in the body', async () => {
    const res = await as(me).post('/api/swap-requests', {
      desiredGroupIds: [scene.groups.G2.id],
      currentTemplate: scene.groups.G3.id,
      currentGroup: { studyGroup: 'G3' },
      requester: (await createStudent()).id,
      status: 'Completed',
    });

    expect(res.status).toBe(201);
    expect(res.body.data.request).toMatchObject({ status: 'Open', currentGroup: { studyGroup: 'G1' } });
    const saved = await SwapRequest.findOne();
    expect(String(saved.requester)).toBe(me.id);
    expect(String(saved.currentTemplate)).toBe(scene.groups.G1.id);
  });

  it('accepts a group chosen twice as one', async () => {
    const res = await submit(me, [scene.groups.G2.id, scene.groups.G2.id]);

    expect(res.status).toBe(201);
    expect(res.body.data.request.desiredGroups).toHaveLength(1);
  });

  describe('only eligible groups (Req 34) may be chosen', () => {
    it.each([
      ['their own group', (s) => s.groups.G1.id],
      ['a group with different courses', (s) => s.groups.G4.id],
      ['a group of another term', (s) => s.groups.G5.id],
      ['an id that is not a group', () => '64b7f0c2a1b2c3d4e5f60718'],
    ])('rejects %s and saves nothing', async (_name, pick) => {
      const res = await submit(me, [scene.groups.G2.id, pick(scene)]);

      expect(res.status).toBe(400);
      expect(res.body).toEqual({ success: false, error: 'Choose only groups listed as eligible for your swap.' });
      expect(await SwapRequest.countDocuments()).toBe(0);
    });

    it('rejects an unpublished group with the same courses', async () => {
      const unpublished = await scene.groups.G3.constructor.create({
        academicTerm: scene.term._id, major: 'CS', semester: 3, studyGroup: 'G9', published: false, entries: scene.groups.G2.entries,
      });

      const res = await submit(me, [unpublished.id]);

      expect(res.status).toBe(400);
    });

    it.each([
      ['no groups', []],
      ['a missing list', undefined],
      ['a string instead of a list', 'G2'],
      ['a malformed id', ['not-an-id']],
      ['too many groups', Array.from({ length: 21 }, () => '64b7f0c2a1b2c3d4e5f60718')],
    ])('answers 400 for %s', async (_name, value) => {
      const res = await submit(me, value);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(await SwapRequest.countDocuments()).toBe(0);
    });
  });

  describe('only one active request per student', () => {
    it('refuses a second request while the first is open', async () => {
      await submit(me, [scene.groups.G2.id]);

      const res = await submit(me, [scene.groups.G3.id]);

      expect(res.status).toBe(409);
      expect(res.body.error).toBe('You already have an open swap request. Withdraw it before submitting another.');
      expect(await SwapRequest.countDocuments()).toBe(1);
    });

    it('lets exactly one of many simultaneous submissions in', async () => {
      const results = await Promise.all(
        Array.from({ length: 6 }, (_, i) => submit(me, [i % 2 ? scene.groups.G2.id : scene.groups.G3.id])),
      );

      expect(results.filter((r) => r.status === 201)).toHaveLength(1);
      expect(results.filter((r) => r.status === 409)).toHaveLength(5);
      expect(await SwapRequest.countDocuments({ requester: me._id, status: 'Open' })).toBe(1);
    });

    it('allows a new request once the previous one is no longer open', async () => {
      await submit(me, [scene.groups.G2.id]);
      await SwapRequest.updateOne({ requester: me._id }, { $set: { status: 'Withdrawn', closedAt: new Date() } });

      const res = await submit(me, [scene.groups.G3.id]);

      expect(res.status).toBe(201);
      expect(await SwapRequest.countDocuments({ requester: me._id })).toBe(2);
    });
  });

  it("refuses once the term's swap deadline has passed (Req 16)", async () => {
    await AcademicTerm.updateOne({ _id: scene.term._id }, { $set: { swapDeadline: new Date(Date.now() - 60_000) } });

    const res = await submit(me, [scene.groups.G2.id]);

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('The schedule swap deadline for Winter 2098/2099 has passed.');
    expect(await SwapRequest.countDocuments()).toBe(0);
  });

  it('refuses a student without a processed schedule', async () => {
    const unassigned = await createStudent();

    const res = await submit(unassigned, [scene.groups.G2.id]);

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("You don't have a processed schedule yet, so there is nothing to swap.");
  });

  it('is for Normal Students only, and needs a login', async () => {
    const advising = await createStudent({ role: ROLES.ADVISING_STUDENT });
    const coordinator = await createStudent({ role: ROLES.COORDINATOR, email: 'coord.swap@guc.edu.eg', studentId: undefined });

    expect((await submit(advising, [scene.groups.G2.id])).status).toBe(403);
    expect((await submit(coordinator, [scene.groups.G2.id])).status).toBe(403);
    expect((await submit(null, [scene.groups.G2.id])).status).toBe(401);
    expect(await SwapRequest.countDocuments()).toBe(0);
  });
});
