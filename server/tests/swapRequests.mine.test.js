const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv(); // must run before the app/services read process.env

const AcademicTerm = require('../models/AcademicTerm');
const ScheduleAssignment = require('../models/ScheduleAssignment');
const SwapRequest = require('../models/SwapRequest');
const { ROLES } = require('../constants/roles');
const { buildSwapScene, createStudent, assign, as } = require('./helpers/swapScene');

beforeAll(connect);
beforeEach(clear);
afterAll(async () => {
  await clear();
  await disconnect();
});

const submit = (user, groups) => as(user).post('/api/swap-requests', { desiredGroupIds: groups.map((g) => g.id) });
const complete = (user, id) => as(user).post(`/api/swap-requests/${id}/complete`);
const withdraw = (user, id) => as(user).post(`/api/swap-requests/${id}/withdraw`);
const mine = async (user) => {
  const res = await as(user).get('/api/swap-requests/mine');
  expect(res.status).toBe(200);
  return res.body.data;
};
const expireTerm = (term) =>
  AcademicTerm.updateOne({ _id: term._id }, { $set: { swapDeadline: new Date(Date.now() - 60_000) } });

let scene;
let me; // G1
let other; // G2

beforeEach(async () => {
  scene = await buildSwapScene();
  me = await createStudent();
  other = await createStudent({ fullName: 'Other Student' });
  await assign(me, scene.groups.G1);
  await assign(other, scene.groups.G2);
});

describe('Req 38: view my submitted and completed swap requests', () => {
  it('is empty before any request', async () => {
    expect(await mine(me)).toMatchObject({ submitted: [], completed: [] });
  });

  it("gives the current term's swap deadline, so the page can show it before the student acts", async () => {
    expect((await mine(me)).currentTerm).toEqual({
      label: 'Winter 2098/2099',
      swapDeadline: '2098-10-08T21:59:00.000Z',
      swapDeadlinePassed: false,
    });

    await expireTerm(scene.term);
    expect((await mine(me)).currentTerm.swapDeadlinePassed).toBe(true);

    expect((await mine(await createStudent())).currentTerm).toBeNull(); // no processed schedule yet
  });

  it('lists my requests newest first, each with its groups and status', async () => {
    const first = (await submit(me, [scene.groups.G2])).body.data.request;
    await withdraw(me, first.id);
    await submit(me, [scene.groups.G2, scene.groups.G3]);

    const { submitted, completed } = await mine(me);

    expect(completed).toEqual([]);
    expect(submitted.map((r) => r.status)).toEqual(['Open', 'Withdrawn']);
    expect(submitted[0]).toMatchObject({
      term: 'Winter 2098/2099',
      currentGroup: { studyGroup: 'G1', totalCreditHours: 10 },
      desiredGroups: [{ studyGroup: 'G2' }, { studyGroup: 'G3' }],
      movedTo: null,
      closedReason: null,
    });
    expect(submitted[0].currentGroup.slots).toHaveLength(4);
    expect(submitted[1].closedAt).toEqual(expect.any(String));
  });

  it('shows a Completed request with the group I moved to, but not who completed it', async () => {
    const { id } = (await submit(me, [scene.groups.G2])).body.data.request;
    await complete(other, id);

    const [request] = (await mine(me)).submitted;

    expect(request).toMatchObject({ status: 'Completed', movedTo: { studyGroup: 'G2' } });
    expect(request.completedAt).toEqual(expect.any(String));
    const sent = JSON.stringify(request);
    for (const secret of [other.id, other.fullName, other.email, other.studentId]) expect(sent).not.toContain(secret);
  });

  it('lists the requests I completed for other students, without their identity', async () => {
    const { id } = (await submit(other, [scene.groups.G1])).body.data.request;
    await complete(me, id);

    const { submitted, completed } = await mine(me);

    expect(submitted).toEqual([]);
    expect(completed).toEqual([
      expect.objectContaining({ id, status: 'Completed', tookGroup: expect.objectContaining({ studyGroup: 'G2' }), leftGroup: expect.objectContaining({ studyGroup: 'G1' }) }),
    ]);
    const sent = JSON.stringify(completed);
    for (const secret of [other.id, other.fullName, other.email]) expect(sent).not.toContain(secret);
  });

  it("shows an open request as Expired once the term's swap deadline has passed", async () => {
    await submit(me, [scene.groups.G2]);
    await expireTerm(scene.term);

    const [request] = (await mine(me)).submitted;

    expect(request.status).toBe('Expired');
  });

  it("never shows another student's requests", async () => {
    await submit(other, [scene.groups.G1]);

    expect(await mine(me)).toMatchObject({ submitted: [], completed: [] });
  });

  it('is for Normal Students only, and needs a login', async () => {
    expect((await as(await createStudent({ role: ROLES.ADVISING_STUDENT })).get('/api/swap-requests/mine')).status).toBe(403);
    expect((await as(null).get('/api/swap-requests/mine')).status).toBe(401);
  });
});

describe('Expired is worked out from the swap deadline, never stored (Req 16, 17)', () => {
  it('an extended deadline brings an Expired request back, however many pages were loaded meanwhile', async () => {
    const { id } = (await submit(me, [scene.groups.G2])).body.data.request;
    await expireTerm(scene.term);

    // While the deadline is past, every view and action treats it as Expired.
    expect((await mine(me)).submitted[0].status).toBe('Expired');
    expect((await as(other).get('/api/swap-requests/open')).body.data.requests).toEqual([]);
    expect((await complete(other, id)).body.error).toBe('This request has expired: the swap deadline passed.');
    expect((await withdraw(me, id)).body.error).toBe('This request has expired, so it can no longer be withdrawn.');

    // The Administrator moves the deadline later (Req 17).
    await AcademicTerm.updateOne({ _id: scene.term._id }, { $set: { swapDeadline: scene.term.swapDeadline } });

    expect((await mine(me)).submitted[0].status).toBe('Open');
    expect((await as(other).get('/api/swap-requests/open')).body.data.requests).toHaveLength(1);
    expect((await complete(other, id)).status).toBe(200);
  });

  it("doesn't let an Expired request from an earlier term block one in the current term", async () => {
    await SwapRequest.create({
      requester: me._id, academicTerm: scene.otherTerm._id, currentTemplate: scene.groups.G5._id, desiredTemplates: [scene.groups.G5._id],
    });
    await expireTerm(scene.otherTerm);

    const res = await submit(me, [scene.groups.G2]);

    expect(res.status).toBe(201);
    expect((await mine(me)).submitted.map((r) => r.status)).toEqual(['Open', 'Expired']);
  });

  it('still counts an Open request of an earlier term as active while its deadline is ahead', async () => {
    await SwapRequest.create({
      requester: me._id, academicTerm: scene.otherTerm._id, currentTemplate: scene.groups.G5._id, desiredTemplates: [scene.groups.G5._id],
    });

    const res = await submit(me, [scene.groups.G2]);

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('You already have an open swap request. Withdraw it before submitting another.');
  });
});

describe('Req 39: withdraw my own open swap request', () => {
  let requestId;

  beforeEach(async () => {
    requestId = (await submit(me, [scene.groups.G2])).body.data.request.id;
  });

  it('withdraws it, so it is no longer offered and a new one can be submitted', async () => {
    const res = await withdraw(me, requestId);

    expect(res.status).toBe(200);
    expect(res.body.data.request).toMatchObject({ id: requestId, status: 'Withdrawn', closedReason: null });
    expect((await as(other).get('/api/swap-requests/open')).body.data.requests).toEqual([]);
    expect((await complete(other, requestId)).status).toBe(409);
    expect((await submit(me, [scene.groups.G3])).status).toBe(201);
  });

  it.each([
    ['Completed', 'This request has already been completed, so it can no longer be withdrawn.'],
    ['Withdrawn', 'This request has already been withdrawn.'],
  ])('refuses a %s request and leaves it as it is', async (status, message) => {
    await SwapRequest.updateOne({ _id: requestId }, { $set: { status } });

    const res = await withdraw(me, requestId);

    expect(res.status).toBe(409);
    expect(res.body).toEqual({ success: false, error: message });
    expect((await SwapRequest.findById(requestId)).status).toBe(status);
  });

  it('refuses a request whose swap deadline has passed: it is Expired', async () => {
    await expireTerm(scene.term);

    const res = await withdraw(me, requestId);

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('This request has expired, so it can no longer be withdrawn.');
  });

  it("answers another student's request exactly like one that doesn't exist", async () => {
    const theirs = await withdraw(other, requestId);
    const missing = await withdraw(other, '64b7f0c2a1b2c3d4e5f60718');
    const malformed = await withdraw(other, 'nope');

    for (const res of [theirs, missing, malformed]) {
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ success: false, error: 'Swap request not found.' });
    }
    expect((await SwapRequest.findById(requestId)).status).toBe('Open');
  });

  it('withdrawing twice at once leaves one success and one refusal', async () => {
    const results = await Promise.all([withdraw(me, requestId), withdraw(me, requestId)]);

    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('racing a completion, exactly one of withdraw and complete wins and nothing is half-applied', async () => {
    const [withdrawn, completed] = await Promise.all([withdraw(me, requestId), complete(other, requestId)]);

    expect([withdrawn.status, completed.status].sort()).toEqual([200, 409]);
    const saved = await SwapRequest.findById(requestId);
    const myGroup = String((await ScheduleAssignment.findOne({ student: me._id })).template);
    if (completed.status === 200) {
      expect(saved.status).toBe('Completed');
      expect(myGroup).toBe(scene.groups.G2.id);
    } else {
      expect(saved.status).toBe('Withdrawn');
      expect(myGroup).toBe(scene.groups.G1.id);
    }
  });

  it('is for Normal Students only, and needs a login', async () => {
    expect((await withdraw(await createStudent({ role: ROLES.ADVISING_STUDENT }), requestId)).status).toBe(403);
    expect((await withdraw(null, requestId)).status).toBe(401);
    expect((await SwapRequest.findById(requestId)).status).toBe('Open');
  });
});
