const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv();

const AcademicTerm = require('../models/AcademicTerm');
const AdvisingDraft = require('../models/AdvisingDraft');
const SlotChangeRequest = require('../models/SlotChangeRequest');
const User = require('../models/User');
const { ROLES } = require('../constants/roles');
const { as, makeScene, makeReadyScene, requestFor, draftPath, BASE } = require('./helpers/slotChangeScene');

beforeAll(connect);
beforeEach(clear);
afterAll(async () => {
  await clear();
  await disconnect();
});

const submit = async (student, body) => {
  const res = await as(student).post(BASE, body);
  expect(res.status).toBe(201);
  return res.body.data.request;
};

// The Advisor or Coordinator's answer (Req 48 is not built yet): written the way that requirement will store it.
const answer = (requestId, staff, { status, note = null, replacement = null }) =>
  SlotChangeRequest.updateOne(
    { _id: requestId },
    {
      $set: {
        status,
        responseNote: note,
        respondedBy: staff._id,
        respondedAt: new Date('2026-11-21T10:00:00Z'),
        replacementSlot: replacement && {
          slotId: replacement._id,
          groupNumber: replacement.groupNumber,
          day: replacement.day,
          startTime: replacement.startTime,
          endTime: replacement.endTime,
          room: replacement.room,
        },
      },
    },
  );

const withdrawPath = (id) => `${BASE}/${id}/withdraw`;

const SPRING = {
  season: 'Spring',
  academicYear: '2026/2027',
  termStart: '2027-02-14',
  termEnd: '2027-06-30',
  teachingStart: '2027-02-20',
  teachingEnd: '2027-06-15',
  advisingDeadline: '2027-03-01T23:59:00Z',
  swapDeadline: '2027-03-01T23:59:00Z',
};

// The student's schedule for a second term, started through the real route (which sets their status to Draft).
async function startNextTerm({ coordinator, student }) {
  const spring = await AcademicTerm.create(SPRING);
  const created = await as(coordinator).post('/api/advising-drafts', { student: student.id, academicTerm: spring.id });
  expect(created.status).toBe(201);
  return created.body.data.draft.id;
}

// ...then completed and marked ready, written directly in place of Req 76 and 80 for that term (its courses reuse
// the scene's offerings).
async function readyNextTerm(scene) {
  const { student, csen401, csen403, programming, languages, assigned } = scene;
  const draftId = await startNextTerm(scene);
  await AdvisingDraft.updateOne(
    { _id: draftId },
    {
      $set: {
        status: 'Ready for Student Review',
        courses: [
          { course: csen401._id, offering: programming._id, slots: [assigned.csen401.lecture._id, assigned.csen401.tutorial._id] },
          { course: csen403._id, offering: languages._id, slots: [assigned.csen403.lecture._id, assigned.csen403.lab._id] },
        ],
      },
    },
  );
  await User.updateOne({ _id: student._id }, { $set: { scheduleStatus: 'Ready for Student Review', blockingStep: 'Student review' } });
}

describe('Req 41: view my slot-change requests, their statuses and the response', () => {
  it('lists my own requests newest first, with course, component, current slot, note and status', async () => {
    const { student, csen401, csen403, assigned } = await makeReadyScene();
    const first = await submit(student, requestFor(csen403, 'lab', assigned.csen403.lab, 'Any Thursday lab'));
    const second = await submit(student, requestFor(csen401, 'tutorial', assigned.csen401.tutorial));

    const res = await as(student).get(`${BASE}/mine`);

    expect(res.status).toBe(200);
    expect(res.body.data.requests.map((request) => request.id)).toEqual([second.id, first.id]);
    expect(res.body.data.requests[1]).toMatchObject({
      status: 'Pending',
      term: 'Winter 2026/2027',
      course: { code: 'CSEN 403', name: 'Concepts of Programming Languages' },
      componentType: 'lab',
      currentSlot: { type: 'lab', groupNumber: 1, day: 'Tuesday', startTime: '12:00', endTime: '13:30', room: 'L1' },
      note: 'Any Thursday lab',
      response: null,
      replacementSlot: null,
    });
  });

  it("shows the Advisor's response and the replacement slot of an Approved request, and the response of a Rejected one", async () => {
    const { student, advisor, coordinator, csen401, csen403, programming, assigned, slotOf } = await makeReadyScene();
    const approved = await submit(student, requestFor(csen401, 'tutorial', assigned.csen401.tutorial));
    const rejected = await submit(student, requestFor(csen403, 'lab', assigned.csen403.lab, 'Thursday please'));
    await answer(approved.id, advisor, { status: 'Approved', note: 'Moved you to tutorial 2.', replacement: slotOf(programming, 'tutorial', 2) });
    await answer(rejected.id, coordinator, { status: 'Rejected', note: 'No other lab group has seats.' });

    const { requests } = (await as(student).get(`${BASE}/mine`)).body.data;
    const byId = new Map(requests.map((request) => [request.id, request]));

    expect(byId.get(approved.id)).toMatchObject({
      status: 'Approved',
      currentSlot: { groupNumber: 1, day: 'Monday' },
      replacementSlot: { type: 'tutorial', groupNumber: 2, day: 'Saturday', startTime: '08:30', endTime: '10:00', room: 'T2' },
      response: {
        note: 'Moved you to tutorial 2.',
        respondedAt: '2026-11-21T10:00:00.000Z',
        respondedBy: { fullName: 'Nadia Farouk', role: 'advisor' },
      },
    });
    expect(byId.get(rejected.id)).toMatchObject({
      status: 'Rejected',
      replacementSlot: null,
      response: { note: 'No other lab group has seats.', respondedBy: { fullName: 'Tarek Zaki', role: 'coordinator' } },
    });
    expect(byId.get(rejected.id).response.respondedBy).not.toHaveProperty('email');
  });

  it("never includes another student's requests", async () => {
    const { student, csen401, assigned } = await makeReadyScene();
    await submit(student, requestFor(csen401, 'lecture', assigned.csen401.lecture));
    const other = await User.create({
      fullName: 'Laila Samir',
      email: 'laila@student.guc.edu.eg',
      password: 'Correct-Horse-1',
      role: ROLES.ADVISING_STUDENT,
      studentId: '58-1002',
    });

    const res = await as(other).get(`${BASE}/mine`);

    expect(res.status).toBe(200);
    expect(res.body.data.requests).toEqual([]);
  });

  describe('what the request form needs: the schedule and whether a request can be made now', () => {
    it('lists every assigned slot of a review-ready schedule, marking those with a pending request', async () => {
      const { student, term, csen401, assigned } = await makeReadyScene();
      const pending = await submit(student, requestFor(csen401, 'tutorial', assigned.csen401.tutorial));

      const { schedule } = (await as(student).get(`${BASE}/mine`)).body.data;

      expect(schedule).toMatchObject({
        term: 'Winter 2026/2027',
        status: 'Ready for Student Review',
        advisingDeadline: term.advisingDeadline.toISOString(),
        advisingDeadlinePassed: false,
        canRequest: true,
        unavailableReason: null,
      });
      expect(schedule.slots.map((item) => [item.course.code, item.componentType, item.slot.groupNumber, item.pendingRequestId])).toEqual([
        ['CSEN 401', 'lecture', 2, null],
        ['CSEN 401', 'tutorial', 1, pending.id],
        ['CSEN 403', 'lecture', 1, null],
        ['CSEN 403', 'lab', 1, null],
      ]);
      expect(schedule.slots[0]).toMatchObject({
        course: { id: csen401.id, code: 'CSEN 401', name: 'Computer Programming Lab' },
        slot: { id: assigned.csen401.lecture.id, day: 'Sunday', startTime: '08:30', endTime: '10:00', room: 'L2' },
      });
      expect(schedule.slots[0].slot).not.toHaveProperty('remainingCapacity');
    });

    it('says nothing about a schedule that is still a draft', async () => {
      const { student } = await makeScene();

      const { schedule } = (await as(student).get(`${BASE}/mine`)).body.data;

      expect(schedule).toEqual({
        term: null,
        status: null,
        advisingDeadline: null,
        advisingDeadlinePassed: false,
        canRequest: false,
        unavailableReason:
          "Your schedule isn't ready for your review yet. You can request a slot change once your Advisor or Coordinator marks it ready.",
        slots: [],
      });
    });

    it('says requests are closed once the schedule is processed', async () => {
      const { coordinator, student, draft } = await makeReadyScene();
      expect((await as(coordinator).post(`${draftPath(draft)}/process`)).status).toBe(200);

      const { schedule } = (await as(student).get(`${BASE}/mine`)).body.data;

      expect(schedule).toMatchObject({
        status: 'Processed',
        canRequest: false,
        unavailableReason: 'Your Winter 2026/2027 schedule is processed, so slot changes can no longer be requested.',
        slots: [],
      });
    });

    it('says requests are closed once the advising deadline has passed', async () => {
      const { student, term } = await makeReadyScene();
      await AcademicTerm.updateOne({ _id: term._id }, { $set: { advisingDeadline: new Date(Date.now() - 60_000) } });

      const { schedule } = (await as(student).get(`${BASE}/mine`)).body.data;

      expect(schedule).toMatchObject({
        status: 'Ready for Student Review',
        advisingDeadlinePassed: true,
        canRequest: false,
        unavailableReason: 'The advising deadline for Winter 2026/2027 has passed.',
        slots: [],
      });
    });
  });

  it('is only for Advising Students', async () => {
    const { coordinator, advisor, admin } = await makeScene();
    for (const user of [advisor, coordinator, admin]) {
      expect((await as(user).get(`${BASE}/mine`)).status).toBe(403);
    }
    expect((await as(null).get(`${BASE}/mine`)).status).toBe(401);
  });
});

describe('Req 42: withdraw my pending slot-change request', () => {
  it('withdraws it, puts the workflow back at Student review, and lets the slot be asked about again', async () => {
    const { student, draft, csen401, assigned } = await makeReadyScene();
    const pending = await submit(student, requestFor(csen401, 'lecture', assigned.csen401.lecture));

    const res = await as(student).post(withdrawPath(pending.id));

    expect(res.status).toBe(200);
    expect(res.body.data.request).toMatchObject({ id: pending.id, status: 'Withdrawn' });
    expect(new Date(res.body.data.request.withdrawnAt).getTime()).not.toBeNaN();
    const updated = await User.findById(student._id);
    expect(updated).toMatchObject({ scheduleStatus: 'Ready for Student Review', blockingStep: 'Student review' });
    expect(updated.pendingRequestType).toBeUndefined();
    expect((await AdvisingDraft.findById(draft._id)).status).toBe('Ready for Student Review');

    expect((await as(student).post(BASE, requestFor(csen401, 'lecture', assigned.csen401.lecture))).status).toBe(201);
    expect(await SlotChangeRequest.countDocuments({ status: 'Withdrawn' })).toBe(1);
  });

  it('lets the schedule be processed again once nothing is pending', async () => {
    const { student, coordinator, draft, csen401, assigned } = await makeReadyScene();
    const pending = await submit(student, requestFor(csen401, 'lecture', assigned.csen401.lecture));
    expect((await as(coordinator).post(`${draftPath(draft)}/process`)).status).toBe(409);

    expect((await as(student).post(withdrawPath(pending.id))).status).toBe(200);

    expect((await as(coordinator).post(`${draftPath(draft)}/process`)).status).toBe(200);
  });

  it('keeps the workflow at Change Request Pending while another request is still pending', async () => {
    const { student, csen401, csen403, assigned } = await makeReadyScene();
    const one = await submit(student, requestFor(csen401, 'lecture', assigned.csen401.lecture));
    const two = await submit(student, requestFor(csen403, 'lab', assigned.csen403.lab));

    expect((await as(student).post(withdrawPath(one.id))).status).toBe(200);
    expect((await User.findById(student._id)).scheduleStatus).toBe('Change Request Pending');

    expect((await as(student).post(withdrawPath(two.id))).status).toBe(200);
    expect((await User.findById(student._id)).scheduleStatus).toBe('Ready for Student Review');
  });

  it("keeps it at Change Request Pending while a request on another term's schedule is still pending", async () => {
    const scene = await makeReadyScene();
    const { student, csen401, assigned } = scene;
    const winter = await submit(student, requestFor(csen401, 'lecture', assigned.csen401.lecture));
    await readyNextTerm(scene);
    const spring = await submit(student, requestFor(csen401, 'tutorial', assigned.csen401.tutorial));

    expect((await as(student).post(withdrawPath(winter.id))).status).toBe(200);
    expect(await User.findById(student._id)).toMatchObject({
      scheduleStatus: 'Change Request Pending',
      blockingStep: 'Advisor review',
      pendingRequestType: 'Slot change',
    });

    expect((await as(student).post(withdrawPath(spring.id))).status).toBe(200);
    expect(await User.findById(student._id)).toMatchObject({ scheduleStatus: 'Ready for Student Review', blockingStep: 'Student review' });
  });

  it('clears the Slot change request type once nothing is pending, even if the status moved on meanwhile', async () => {
    const scene = await makeReadyScene();
    const { student, advisor, csen401, assigned } = scene;
    await User.updateOne({ _id: student._id }, { $set: { advisor: advisor._id } });
    // What the Advisor's "Slot change" filter (Req 50-52) lists.
    const flagged = async () =>
      JSON.stringify((await as(advisor).get('/api/advising-students?pendingRequestType=Slot%20change')).body.data);
    const pending = await submit(student, requestFor(csen401, 'lecture', assigned.csen401.lecture));
    await startNextTerm(scene); // sets the status to Draft, leaving the request type
    expect(await User.findById(student._id)).toMatchObject({ scheduleStatus: 'Draft', pendingRequestType: 'Slot change' });
    expect(await flagged()).toContain('Ahmed Hassan');

    expect((await as(student).post(withdrawPath(pending.id))).status).toBe(200);

    const updated = await User.findById(student._id);
    expect(updated.scheduleStatus).toBe('Draft');
    expect(updated.pendingRequestType).toBeUndefined();
    expect(await flagged()).not.toContain('Ahmed Hassan');
  });

  it('refuses an Approved, Rejected or already Withdrawn request, saying why', async () => {
    const { student, advisor, csen401, csen403, programming, assigned, slotOf } = await makeReadyScene();
    const approved = await submit(student, requestFor(csen401, 'tutorial', assigned.csen401.tutorial));
    const rejected = await submit(student, requestFor(csen403, 'lab', assigned.csen403.lab));
    const withdrawn = await submit(student, requestFor(csen401, 'lecture', assigned.csen401.lecture));
    await answer(approved.id, advisor, { status: 'Approved', replacement: slotOf(programming, 'tutorial', 2) });
    await answer(rejected.id, advisor, { status: 'Rejected' });
    expect((await as(student).post(withdrawPath(withdrawn.id))).status).toBe(200);

    const cases = [
      [approved, 'Approved', 'This request has already been approved, so it can no longer be withdrawn.'],
      [rejected, 'Rejected', 'This request has already been rejected, so it can no longer be withdrawn.'],
      [withdrawn, 'Withdrawn', 'This request has already been withdrawn.'],
    ];
    for (const [request, status, error] of cases) {
      const res = await as(student).post(withdrawPath(request.id));
      expect(res.status).toBe(409);
      expect(res.body.error).toBe(error);
      expect((await SlotChangeRequest.findById(request.id)).status).toBe(status);
    }
  });

  it("can't withdraw another student's request: it looks the same as one that doesn't exist", async () => {
    const { student, csen401, assigned } = await makeReadyScene();
    const pending = await submit(student, requestFor(csen401, 'lecture', assigned.csen401.lecture));
    const other = await User.create({
      fullName: 'Laila Samir',
      email: 'laila@student.guc.edu.eg',
      password: 'Correct-Horse-1',
      role: ROLES.ADVISING_STUDENT,
      studentId: '58-1002',
    });

    const theirs = await as(other).post(withdrawPath(pending.id));
    const missing = await as(student).post(withdrawPath('507f1f77bcf86cd799439011'));
    const notAnId = await as(student).post(withdrawPath('not-an-id'));

    for (const res of [theirs, missing, notAnId]) {
      expect(res.status).toBe(404);
      expect(res.body.error).toBe('Slot-change request not found.');
    }
    expect((await SlotChangeRequest.findById(pending.id)).status).toBe('Pending');
    expect((await User.findById(student._id)).scheduleStatus).toBe('Change Request Pending');
  });

  it('withdraws only once when asked twice at the same moment', async () => {
    const { student, csen401, assigned } = await makeReadyScene();
    const pending = await submit(student, requestFor(csen401, 'lecture', assigned.csen401.lecture));

    const results = await Promise.all([as(student).post(withdrawPath(pending.id)), as(student).post(withdrawPath(pending.id))]);

    expect(results.map((res) => res.status).sort()).toEqual([200, 409]);
    expect((await SlotChangeRequest.findById(pending.id)).status).toBe('Withdrawn');
  });

  it('still lets a pending request be withdrawn after the advising deadline', async () => {
    const { student, term, csen401, assigned } = await makeReadyScene();
    const pending = await submit(student, requestFor(csen401, 'lecture', assigned.csen401.lecture));
    await AcademicTerm.updateOne({ _id: term._id }, { $set: { advisingDeadline: new Date(Date.now() - 60_000) } });

    expect((await as(student).post(withdrawPath(pending.id))).status).toBe(200);
  });

  it('is only for Advising Students', async () => {
    const { student, advisor, coordinator, admin, csen401, assigned } = await makeReadyScene();
    const pending = await submit(student, requestFor(csen401, 'lecture', assigned.csen401.lecture));

    for (const user of [advisor, coordinator, admin]) {
      expect((await as(user).post(withdrawPath(pending.id))).status).toBe(403);
    }
    expect((await as(null).post(withdrawPath(pending.id))).status).toBe(401);
    expect((await SlotChangeRequest.findById(pending.id)).status).toBe('Pending');
  });
});
