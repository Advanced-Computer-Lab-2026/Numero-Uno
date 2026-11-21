const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv();

const AcademicTerm = require('../models/AcademicTerm');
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
