const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv(); // must run before the app/services read process.env

const AcademicTerm = require('../models/AcademicTerm');
const Notification = require('../models/Notification');
const ScheduleAssignment = require('../models/ScheduleAssignment');
const ScheduleTemplate = require('../models/ScheduleTemplate');
const SwapRequest = require('../models/SwapRequest');
const User = require('../models/User');
const { ROLES } = require('../constants/roles');
const { buildSwapScene, createStudent, assign, as, seatCounts } = require('./helpers/swapScene');

beforeAll(connect);
beforeEach(clear);
afterAll(async () => {
  await clear();
  await disconnect();
});

const submit = (user, groups) => as(user).post('/api/swap-requests', { desiredGroupIds: groups.map((g) => g.id) });
const complete = (user, id) => as(user).post(`/api/swap-requests/${id}/complete`);
const groupOf = async (student) => String((await ScheduleAssignment.findOne({ student: student._id })).template);
// How many students each group has, as { templateId: count }.
const headCounts = async () =>
  Object.fromEntries(
    (await ScheduleAssignment.aggregate([{ $group: { _id: '$template', n: { $sum: 1 } } }])).map(({ _id, n }) => [String(_id), n]),
  );

describe('Req 37: complete an eligible open swap request', () => {
  let scene;
  let requester; // G1, wants G2
  let completer; // G2
  let requestId;

  beforeEach(async () => {
    scene = await buildSwapScene();
    requester = await createStudent({ fullName: 'Hidden Requester' });
    completer = await createStudent({ fullName: 'Quiet Completer' });
    await assign(requester, scene.groups.G1);
    await assign(completer, scene.groups.G2);
    const res = await submit(requester, [scene.groups.G2]);
    requestId = res.body.data.request.id;
  });

  describe('a valid completion', () => {
    it('exchanges the two groups and every slot, and marks the request Completed', async () => {
      const seatsBefore = await seatCounts();
      const headsBefore = await headCounts();

      const res = await complete(completer, requestId);

      expect(res.status).toBe(200);
      expect(res.body.data.swap).toEqual({
        term: 'Winter 2098/2099',
        movedFrom: { id: scene.groups.G2.id, major: 'CS', semester: 3, studyGroup: 'G2' },
        movedTo: { id: scene.groups.G1.id, major: 'CS', semester: 3, studyGroup: 'G1' },
        closedOwnRequest: false,
      });
      expect(await groupOf(completer)).toBe(scene.groups.G1.id);
      expect(await groupOf(requester)).toBe(scene.groups.G2.id);
      expect((await User.findById(completer._id)).studyGroup).toBe('G1');
      expect((await User.findById(requester._id)).studyGroup).toBe('G2');

      const saved = await SwapRequest.findById(requestId);
      expect(saved).toMatchObject({ status: 'Completed', closedReason: null });
      expect(String(saved.completedBy)).toBe(completer.id);
      expect(String(saved.completedTemplate)).toBe(scene.groups.G2.id);
      expect(saved.completedAt).toBeInstanceOf(Date);

      // Each slot lost one student and gained one; each group still has one.
      expect(await seatCounts()).toEqual(seatsBefore);
      expect(await headCounts()).toEqual(headsBefore);
    });

    it("gives each student the other's weekly schedule and leaves their registered courses as they were", async () => {
      const weekOf = async (user) => (await as(user).get('/api/schedule-templates/weekly')).body.data;
      const coursesOf = async (user) =>
        (await as(user).get('/api/schedule-templates/registered-courses')).body.data.courses.map((c) => c.code);
      const [requesterWeek, completerWeek] = [await weekOf(requester), await weekOf(completer)];
      const coursesBefore = await coursesOf(completer);

      await complete(completer, requestId);

      expect(await weekOf(completer)).toMatchObject({ group: { studyGroup: 'G1' }, schedule: requesterWeek.schedule });
      expect(await weekOf(requester)).toMatchObject({ group: { studyGroup: 'G2' }, schedule: completerWeek.schedule });
      expect(await coursesOf(completer)).toEqual(coursesBefore);
      expect(await coursesOf(requester)).toEqual(coursesBefore);
    });

    it('tells the requester their schedule changed, without saying who completed it', async () => {
      await complete(completer, requestId);

      // Req 117: the first is the one they got when their request opened.
      const notes = await Notification.find({ recipient: requester._id }).sort({ createdAt: 1, _id: 1 });
      expect(notes).toHaveLength(2);
      expect(notes[1].type).toBe('swap');
      expect(notes[1].message).toContain('You are now in group G2');
      expect(notes[1].message).not.toContain(completer.fullName);
    });

    it('notifies both participants exactly once of their new groups without disclosing the other student', async () => {
      expect((await complete(completer, requestId)).status).toBe(200);
      for (const [student, other, newGroup] of [[requester, completer, 'G2'], [completer, requester, 'G1']]) {
        const notes = await Notification.find({ recipient: student._id, type: 'swap', link: 'my-schedule' });
        expect(notes).toHaveLength(1);
        expect(notes[0].message).toContain(`You are now in group ${newGroup}`);
        expect(notes[0].message).not.toContain(other.fullName);
        expect(notes[0].message).not.toContain(other.email);
        expect(notes[0].read).toBe(false);
      }
      expect((await complete(completer, requestId)).status).toBe(409);
      expect(await Notification.countDocuments({ type: 'swap', link: 'my-schedule' })).toBe(2);
    });

    it('retains the completer notification after a delivery failure and delivers it on the next inbox read', async () => {
      const createNotification = Notification.create.bind(Notification);
      const failing = jest.spyOn(Notification, 'create').mockImplementation((docs, ...args) => {
        const batch = Array.isArray(docs) ? docs : [docs];
        if (batch.some(doc => String(doc.recipient) === completer.id)) return Promise.reject(new Error('Notification write unavailable'));
        return createNotification(docs, ...args);
      });
      try {
        const res = await complete(completer, requestId);
        expect(res.status).toBe(200);
        expect(await groupOf(completer)).toBe(scene.groups.G1.id);
        expect(await groupOf(requester)).toBe(scene.groups.G2.id);
        expect((await SwapRequest.findById(requestId)).status).toBe('Completed');
        expect(await Notification.countDocuments({ recipient: completer._id, type: 'swap', link: 'my-schedule' })).toBe(0);
      } finally {
        failing.mockRestore();
      }
      // No second swap is needed: reading the inbox retries the committed delivery intent.
      const inbox = await as(completer).get('/api/notifications');
      expect(inbox.body.data.notifications).toEqual(expect.arrayContaining([
        expect.objectContaining({ type: 'swap', link: 'my-schedule', message: expect.stringContaining('You are now in group G1') }),
      ]));
      await as(completer).get('/api/notifications');
      expect(await Notification.countDocuments({ recipient: completer._id, type: 'swap', link: 'my-schedule' })).toBe(1);
    });

    it("closes the completer's own open request, since it offered the group they just left", async () => {
      expect((await submit(completer, [scene.groups.G3])).status).toBe(201);

      const res = await complete(completer, requestId);

      expect(res.body.data.swap.closedOwnRequest).toBe(true);
      const own = await SwapRequest.findOne({ requester: completer._id });
      expect(own).toMatchObject({ status: 'Withdrawn', closedReason: 'moved_by_another_swap' });
    });
  });

  it("leaves the completer's later term alone when the swap is in an earlier term", async () => {
    // The completer also has a group, and an open request, in a later term.
    const spring = await AcademicTerm.create({
      season: 'Spring', academicYear: '2098/2099',
      termStart: new Date('2099-02-07'), teachingStart: new Date('2099-02-14'), teachingEnd: new Date('2099-05-27'), termEnd: new Date('2099-06-30'),
      advisingDeadline: new Date('2099-02-14'), swapDeadline: new Date('2099-02-21'),
    });
    const springGroup = (studyGroup) =>
      ScheduleTemplate.create({ academicTerm: spring._id, major: 'CS', semester: 3, studyGroup, published: true, entries: scene.groups.G1.entries });
    const [h1, h2] = [await springGroup('H1'), await springGroup('H2')];
    await ScheduleAssignment.create({ student: completer._id, academicTerm: spring._id, template: h1._id });
    await User.updateOne({ _id: completer._id }, { $set: { studyGroup: 'H1' } });
    const springRequest = await SwapRequest.create({
      requester: completer._id, academicTerm: spring._id, currentTemplate: h1._id, desiredTemplates: [h2._id],
    });

    const res = await complete(completer, requestId); // the Winter request, by id

    expect(res.status).toBe(200);
    expect(res.body.data.swap.closedOwnRequest).toBe(false);
    const winter = await ScheduleAssignment.findOne({ student: completer._id, academicTerm: scene.term._id });
    expect(String(winter.template)).toBe(scene.groups.G1.id); // the Winter swap happened
    expect((await User.findById(completer._id)).studyGroup).toBe('H1'); // still their latest term's group
    expect((await User.findById(requester._id)).studyGroup).toBe('G2'); // Winter is the requester's latest term
    expect((await SwapRequest.findById(springRequest._id)).status).toBe('Open'); // it still offers H1, which they're in
  });

  describe('revalidated immediately before completing', () => {
    const expectNothingChanged = async () => {
      expect(await groupOf(requester)).toBe(scene.groups.G1.id);
      expect(await groupOf(completer)).toBe(scene.groups.G2.id);
    };

    it.each([
      ['Completed', 'This request has already been completed by another student.'],
      ['Withdrawn', 'This request was withdrawn by the student who made it.'],
    ])('refuses a %s request', async (status, message) => {
      await SwapRequest.updateOne({ _id: requestId }, { $set: { status } });

      const res = await complete(completer, requestId);

      expect(res.status).toBe(409);
      expect(res.body).toEqual({ success: false, error: message });
      await expectNothingChanged();
    });

    it("refuses an Expired request: one still Open once the term's swap deadline has passed", async () => {
      await AcademicTerm.updateOne({ _id: scene.term._id }, { $set: { swapDeadline: new Date(Date.now() - 60_000) } });

      const res = await complete(completer, requestId);

      expect(res.status).toBe(409);
      expect(res.body.error).toBe('This request has expired: the swap deadline passed.');
      expect((await SwapRequest.findById(requestId)).status).toBe('Open'); // Expired is worked out, not stored
      await expectNothingChanged();
    });

    it("refuses a student whose group the request doesn't ask for", async () => {
      const outsider = await createStudent();
      await assign(outsider, scene.groups.G3);

      const res = await complete(outsider, requestId);

      expect(res.status).toBe(409);
      expect(res.body.error).toBe('Your group is not one of the groups this request asks for.');
      expect(await groupOf(outsider)).toBe(scene.groups.G3.id);
      await expectNothingChanged();
    });

    it("refuses the requester's own request", async () => {
      const res = await complete(requester, requestId);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("You can't complete your own swap request.");
    });

    it('refuses once the requester has changed group', async () => {
      await ScheduleAssignment.updateOne({ student: requester._id }, { $set: { template: scene.groups.G3._id } });

      const res = await complete(completer, requestId);

      expect(res.status).toBe(409);
      expect(res.body.error).toBe('This request no longer stands: the student who made it has since changed group.');
    });

    it('refuses once the two groups no longer have exactly the same courses', async () => {
      await ScheduleTemplate.updateOne({ _id: scene.groups.G2._id }, { $pop: { entries: 1 } });

      const res = await complete(completer, requestId);

      expect(res.status).toBe(409);
      expect(res.body.error).toBe("You and the student who made this request don't have exactly the same courses.");
      await expectNothingChanged();
    });

    it('refuses once the requester is no longer active', async () => {
      await User.updateOne({ _id: requester._id }, { $set: { isActive: false } });

      const res = await complete(completer, requestId);

      expect(res.status).toBe(409);
      await expectNothingChanged();
    });

    it('refuses a student without a processed schedule in that term', async () => {
      const res = await complete(await createStudent(), requestId);

      expect(res.status).toBe(409);
      expect(res.body.error).toBe("You don't have a processed schedule in Winter 2098/2099.");
    });

    it.each([
      ['an unknown id', '64b7f0c2a1b2c3d4e5f60718'],
      ['a malformed id', 'not-an-id'],
    ])('answers 404 for %s', async (_name, id) => {
      const res = await complete(completer, id);

      expect(res.status).toBe(404);
      expect(res.body.error).toBe('Swap request not found.');
    });

    it('is for Normal Students only, and needs a login', async () => {
      const advising = await createStudent({ role: ROLES.ADVISING_STUDENT });

      expect((await complete(advising, requestId)).status).toBe(403);
      expect((await complete(null, requestId)).status).toBe(401);
      await expectNothingChanged();
    });
  });

  describe('only the first valid completion succeeds', () => {
    it('lets exactly one of five students in a desired group complete the same request at once', async () => {
      const rivals = [completer];
      for (let i = 0; i < 4; i += 1) {
        const rival = await createStudent();
        await assign(rival, scene.groups.G2);
        rivals.push(rival);
      }
      const seatsBefore = await seatCounts();
      const headsBefore = await headCounts();

      const results = await Promise.all(rivals.map((rival) => complete(rival, requestId)));

      const winners = results.filter((r) => r.status === 200);
      expect(winners).toHaveLength(1);
      for (const loser of results.filter((r) => r.status !== 200)) {
        expect(loser.status).toBe(409);
        expect(loser.body.error).toBe('This request has already been completed by another student.');
      }
      expect(await groupOf(requester)).toBe(scene.groups.G2.id);
      const movedToG1 = [];
      for (const rival of rivals) if ((await groupOf(rival)) === scene.groups.G1.id) movedToG1.push(rival.id);
      expect(movedToG1).toHaveLength(1);
      expect(await seatCounts()).toEqual(seatsBefore);
      expect(await headCounts()).toEqual(headsBefore);
      // One for the request opening (Req 117) and one for the single completion.
      expect(await Notification.countDocuments({ recipient: requester._id, message: /was completed/ })).toBe(1);
    });

    it("never leaves a student's own new request offering a group a simultaneous swap just moved them out of", async () => {
      // The completer submits their own request at the same moment as they complete someone else's. Whichever
      // commits second re-runs against the first: either the submission is refused (their group changed) or it is
      // saved first and the swap then closes it. Repeated, since the bad interleaving depends on timing.
      for (let round = 0; round < 8; round += 1) {
        const p = await createStudent();
        const c = await createStudent();
        await assign(p, scene.groups.G1);
        await assign(c, scene.groups.G2);
        const { id } = (await submit(p, [scene.groups.G2])).body.data.request;

        const [submitted, completed] = await Promise.all([submit(c, [scene.groups.G3]), complete(c, id)]);

        expect(completed.status).toBe(200);
        expect([201, 409]).toContain(submitted.status);
        const stillOpen = await SwapRequest.find({ requester: c._id, status: 'Open' });
        for (const own of stillOpen) expect(String(own.currentTemplate)).toBe(await groupOf(c));
        // Nothing blocks the student from asking again from their new group.
        await SwapRequest.updateMany({ requester: c._id, status: 'Open' }, { $set: { status: 'Withdrawn' } });
        expect((await submit(c, [scene.groups.G3])).status).toBe(201);
      }
    });

    it('lets only one of two conflicting completions that would both move the same student succeed', async () => {
      // The completer (G2) also asked to leave for G3, and a G3 student answers that at the same moment as the
      // completer answers the G1 request: both swaps would move the completer, so only one may happen.
      expect((await submit(completer, [scene.groups.G3])).status).toBe(201);
      const theirs = await SwapRequest.findOne({ requester: completer._id });
      const g3Student = await createStudent();
      await assign(g3Student, scene.groups.G3);
      const seatsBefore = await seatCounts();
      const headsBefore = await headCounts();

      const [first, second] = await Promise.all([complete(completer, requestId), complete(g3Student, theirs.id)]);

      expect([first.status, second.status].sort()).toEqual([200, 409]);
      // Whichever won, nobody is duplicated or lost and every slot keeps its seat count.
      expect(await headCounts()).toEqual(headsBefore);
      expect(await seatCounts()).toEqual(seatsBefore);
      const statuses = (await SwapRequest.find().sort({ createdAt: 1 })).map((r) => r.status);
      if (first.status === 200) {
        expect(await groupOf(completer)).toBe(scene.groups.G1.id);
        expect(await groupOf(g3Student)).toBe(scene.groups.G3.id);
        expect(statuses).toEqual(['Completed', 'Withdrawn']); // the completer's own request closed as they moved
      } else {
        expect(await groupOf(completer)).toBe(scene.groups.G3.id);
        expect(await groupOf(g3Student)).toBe(scene.groups.G2.id);
        expect(await groupOf(requester)).toBe(scene.groups.G1.id);
        expect(statuses).toEqual(['Open', 'Completed']);
      }
    });
  });
});
