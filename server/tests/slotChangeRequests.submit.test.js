const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv();

const AcademicTerm = require('../models/AcademicTerm');
const AdvisingDraft = require('../models/AdvisingDraft');
const CourseOffering = require('../models/CourseOffering');
const SlotChangeRequest = require('../models/SlotChangeRequest');
const User = require('../models/User');
const { ROLES } = require('../constants/roles');
const { BLOCKING_WORKFLOW_STATUSES } = require('../utils/advisingScheduleRules');
const { CHANGE_REQUEST_PENDING } = require('../utils/slotChangeRules');
const { as, makeScene, makeReadyScene, requestFor, seatsTaken, draftPath, BASE } = require('./helpers/slotChangeScene');

beforeAll(connect);
beforeEach(clear);
afterAll(async () => {
  await clear();
  await disconnect();
});

describe('Req 40: request a change to one assigned slot of my completed schedule', () => {
  it('records the course, component type and current slot with the note, without changing the schedule', async () => {
    const { student, csen401, programming, assigned, draft } = await makeReadyScene();
    const tutorial = assigned.csen401.tutorial;
    const seatsBefore = await seatsTaken(programming._id, tutorial._id);

    const res = await as(student).post(BASE, requestFor(csen401, 'tutorial', tutorial, '  Group 2 on Saturday if possible.  '));

    expect(res.status).toBe(201);
    expect(res.body.data.request).toMatchObject({
      status: 'Pending',
      term: 'Winter 2026/2027',
      course: { id: csen401.id, code: 'CSEN 401', name: 'Computer Programming Lab' },
      componentType: 'tutorial',
      currentSlot: { id: tutorial.id, type: 'tutorial', groupNumber: 1, day: 'Monday', startTime: '10:15', endTime: '11:45', room: 'T1' },
      note: 'Group 2 on Saturday if possible.',
      response: null,
      replacementSlot: null,
      withdrawnAt: null,
    });
    expect(res.body.data.request.currentSlot).not.toHaveProperty('maxCapacity');

    const [saved] = await SlotChangeRequest.find();
    expect(String(saved.student)).toBe(student.id);
    expect(String(saved.draft)).toBe(draft.id);
    expect(String(saved.offering)).toBe(programming.id);

    // The student only asks: the schedule, its status and the seat counts stay exactly as they were.
    const savedDraft = await AdvisingDraft.findById(draft._id);
    expect(savedDraft.status).toBe('Ready for Student Review');
    expect(savedDraft.courses[0].slots.map(String)).toContain(tutorial.id);
    expect(await seatsTaken(programming._id, tutorial._id)).toBe(seatsBefore);
  });

  it("moves the student's workflow to Change Request Pending, waiting on the Advisor (Req 6)", async () => {
    const { student, csen403, assigned } = await makeReadyScene();

    expect((await as(student).post(BASE, requestFor(csen403, 'lab', assigned.csen403.lab))).status).toBe(201);

    expect(await User.findById(student._id)).toMatchObject({
      scheduleStatus: CHANGE_REQUEST_PENDING,
      blockingStep: 'Advisor review',
      pendingRequestType: 'Slot change',
    });
    expect(BLOCKING_WORKFLOW_STATUSES).toContain(CHANGE_REQUEST_PENDING);
  });

  it('leaves an unrelated workflow status alone', async () => {
    const { student, csen403, assigned } = await makeReadyScene();
    await User.updateOne({ _id: student._id }, { $set: { scheduleStatus: 'Pending Approval' } });

    expect((await as(student).post(BASE, requestFor(csen403, 'lab', assigned.csen403.lab))).status).toBe(201);

    expect((await User.findById(student._id)).scheduleStatus).toBe('Pending Approval');
  });

  it('makes the note optional, and treats a blank one as none', async () => {
    const { student, csen401, csen403, assigned } = await makeReadyScene();

    const none = await as(student).post(BASE, requestFor(csen401, 'lecture', assigned.csen401.lecture));
    const blank = await as(student).post(BASE, requestFor(csen403, 'lab', assigned.csen403.lab, '   '));

    expect(none.status).toBe(201);
    expect(none.body.data.request.note).toBeNull();
    expect(blank.status).toBe(201);
    expect(blank.body.data.request.note).toBeNull();
  });

  it('refuses a note that is too long or not text', async () => {
    const { student, csen401, assigned } = await makeReadyScene();
    const slot = assigned.csen401.lecture;

    const long = await as(student).post(BASE, requestFor(csen401, 'lecture', slot, 'x'.repeat(501)));
    const notText = await as(student).post(BASE, requestFor(csen401, 'lecture', slot, { group: 3 }));

    expect(long.status).toBe(400);
    expect(long.body.error).toBe('Keep the preference note to 500 characters or fewer.');
    expect(notText.status).toBe(400);
    expect(notText.body.error).toBe('The preference note must be text.');
    expect((await as(student).post(BASE, requestFor(csen401, 'lecture', slot, 'x'.repeat(500)))).status).toBe(201);
  });

  describe('only while the schedule is Ready for Student Review and before the advising deadline', () => {
    it("refuses while the schedule is still a draft, without describing it", async () => {
      const { student, csen401, programming, slotOf } = await makeScene();

      const res = await as(student).post(BASE, requestFor(csen401, 'lecture', slotOf(programming, 'lecture', 1)));

      expect(res.status).toBe(409);
      expect(res.body.error).toBe(
        "Your schedule isn't ready for your review yet. You can request a slot change once your Advisor or Coordinator marks it ready.",
      );
      expect(await SlotChangeRequest.countDocuments()).toBe(0);
    });

    it('refuses a student who has no advising schedule at all', async () => {
      const { student, csen401, assigned } = await makeReadyScene();
      const other = await User.create({
        fullName: 'Laila Samir',
        email: 'laila@student.guc.edu.eg',
        password: 'Correct-Horse-1',
        role: ROLES.ADVISING_STUDENT,
        studentId: '58-1002',
      });

      const res = await as(other).post(BASE, requestFor(csen401, 'lecture', assigned.csen401.lecture));

      expect(res.status).toBe(409);
      expect(res.body.error).toMatch(/isn't ready for your review yet/);
      expect(await SlotChangeRequest.countDocuments({ student: student._id })).toBe(0);
    });

    it('refuses once the schedule is processed', async () => {
      const { coordinator, student, draft, csen401, assigned } = await makeReadyScene();
      expect((await as(coordinator).post(`${draftPath(draft)}/process`)).status).toBe(200);

      const res = await as(student).post(BASE, requestFor(csen401, 'lecture', assigned.csen401.lecture));

      expect(res.status).toBe(409);
      expect(res.body.error).toBe('Your Winter 2026/2027 schedule is processed, so slot changes can no longer be requested.');
    });

    it('refuses after the advising deadline', async () => {
      const { student, term, csen401, assigned } = await makeReadyScene();
      await AcademicTerm.updateOne({ _id: term._id }, { $set: { advisingDeadline: new Date(Date.now() - 60_000) } });

      const res = await as(student).post(BASE, requestFor(csen401, 'lecture', assigned.csen401.lecture));

      expect(res.status).toBe(403);
      expect(res.body.error).toBe('The advising deadline for Winter 2026/2027 has passed.');
      expect(await SlotChangeRequest.countDocuments()).toBe(0);
    });

    it("refuses when the course's offering was unpublished", async () => {
      const { student, csen403, languages, assigned } = await makeReadyScene();
      await CourseOffering.updateOne({ _id: languages._id }, { $set: { published: false } });

      const res = await as(student).post(BASE, requestFor(csen403, 'lab', assigned.csen403.lab));

      expect(res.status).toBe(409);
      expect(res.body.error).toBe("The CSEN 403 offering isn't published, so its slots can't be changed right now.");
    });
  });

  describe('the request must name one of my own current slots', () => {
    it('refuses ids that are not ids, and an unknown component type', async () => {
      const { student, csen401, assigned } = await makeReadyScene();
      const slot = assigned.csen401.lecture;

      const cases = [
        [{ ...requestFor(csen401, 'lecture', slot), courseId: 'CSEN 401' }, 'Choose a course from your schedule.'],
        [{ ...requestFor(csen401, 'lecture', slot), courseId: { $ne: null } }, 'Choose a course from your schedule.'],
        [{ ...requestFor(csen401, 'lecture', slot), currentSlotId: '1' }, 'Choose the slot you want changed.'],
        [{ ...requestFor(csen401, 'lecture', slot), componentType: 'seminar' }, 'Component type must be lecture, tutorial or lab.'],
        [{}, 'Choose a course from your schedule.'],
      ];
      for (const [body, error] of cases) {
        const res = await as(student).post(BASE, body);
        expect(res.status).toBe(400);
        expect(res.body.error).toBe(error);
      }
      expect(await SlotChangeRequest.countDocuments()).toBe(0);
    });

    it('refuses a course that is not in the schedule', async () => {
      const { student, assigned, programming } = await makeReadyScene();

      const res = await as(student).post(BASE, {
        courseId: programming.id, // an offering id, not a course id
        componentType: 'lecture',
        currentSlotId: assigned.csen401.lecture.id,
      });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Choose a course from your schedule.');
    });

    it("refuses a slot that isn't the one assigned: another group, another type or another course's", async () => {
      const { student, csen401, programming, assigned, slotOf } = await makeReadyScene();

      const cases = [
        [requestFor(csen401, 'lecture', slotOf(programming, 'lecture', 1)), 'lecture'], // a group they don't have
        [requestFor(csen401, 'tutorial', assigned.csen401.lecture), 'tutorial'], // their lecture, called a tutorial
        [requestFor(csen401, 'lecture', assigned.csen403.lecture), 'lecture'], // CSEN 403's lecture
      ];
      for (const [body, type] of cases) {
        const res = await as(student).post(BASE, body);
        expect(res.status).toBe(409);
        expect(res.body.error).toBe(`That isn't your current CSEN 401 ${type} slot.`);
      }
      expect(await SlotChangeRequest.countDocuments()).toBe(0);
    });

    it("can't reach another student's schedule: only the signed-in student's own is ever used", async () => {
      const { student, csen401, csen403, programming, languages, term, coordinator, assigned, slotOf } = await makeReadyScene();
      const other = await User.create({
        fullName: 'Laila Samir',
        email: 'laila@student.guc.edu.eg',
        password: 'Correct-Horse-1',
        role: ROLES.ADVISING_STUDENT,
        studentId: '58-1002',
        scheduleStatus: 'Ready for Student Review',
      });
      // Laila's schedule has CSEN 401 lecture group 1 where Ahmed has group 2.
      await AdvisingDraft.create({
        student: other._id,
        academicTerm: term._id,
        status: 'Ready for Student Review',
        courses: [
          { course: csen401._id, offering: programming._id, slots: [slotOf(programming, 'lecture', 1)._id, assigned.csen401.tutorial._id] },
          { course: csen403._id, offering: languages._id, slots: [assigned.csen403.lecture._id, assigned.csen403.lab._id] },
        ],
        history: [{ actor: coordinator._id, event: 'Ready for Student Review' }],
      });

      const res = await as(other).post(BASE, requestFor(csen401, 'lecture', assigned.csen401.lecture));

      expect(res.status).toBe(409);
      expect(res.body.error).toBe("That isn't your current CSEN 401 lecture slot.");
      expect(await SlotChangeRequest.countDocuments({ student: student._id })).toBe(0);
    });
  });

  describe('one pending request per slot', () => {
    it('refuses a second pending request for the same slot, but not for a different one', async () => {
      const { student, csen401, assigned } = await makeReadyScene();
      expect((await as(student).post(BASE, requestFor(csen401, 'tutorial', assigned.csen401.tutorial))).status).toBe(201);

      const again = await as(student).post(BASE, requestFor(csen401, 'tutorial', assigned.csen401.tutorial, 'Please'));
      const other = await as(student).post(BASE, requestFor(csen401, 'lecture', assigned.csen401.lecture));

      expect(again.status).toBe(409);
      expect(again.body.error).toBe(
        'You already have a pending request to change your CSEN 401 tutorial slot. Withdraw it before submitting another.',
      );
      expect(other.status).toBe(201);
      expect(await SlotChangeRequest.countDocuments()).toBe(2);
    });

    it('lets only one of two identical submissions sent at the same moment through', async () => {
      const { student, csen403, assigned } = await makeReadyScene();
      const body = requestFor(csen403, 'lab', assigned.csen403.lab);

      const results = await Promise.all([as(student).post(BASE, body), as(student).post(BASE, body)]);

      expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
      expect(await SlotChangeRequest.countDocuments()).toBe(1);
    });
  });

  it('is only for Advising Students', async () => {
    const { coordinator, advisor, admin, csen401, assigned } = await makeReadyScene();
    const normal = await User.create({
      fullName: 'Omar Normal',
      email: 'omar@student.guc.edu.eg',
      password: 'Correct-Horse-1',
      role: ROLES.NORMAL_STUDENT,
      studentId: '58-2001',
    });
    const body = requestFor(csen401, 'lecture', assigned.csen401.lecture);

    for (const user of [normal, advisor, coordinator, admin]) {
      expect((await as(user).post(BASE, body)).status).toBe(403);
    }
    expect((await as(null).post(BASE, body)).status).toBe(401);
    expect(await SlotChangeRequest.countDocuments()).toBe(0);
  });
});

describe('Req 81: a schedule with a pending slot-change request cannot be processed', () => {
  it('refuses to process it, even if the workflow status was changed by something else', async () => {
    const { coordinator, student, draft, csen401, assigned } = await makeReadyScene();
    expect((await as(student).post(BASE, requestFor(csen401, 'lecture', assigned.csen401.lecture))).status).toBe(201);

    const blocked = await as(coordinator).post(`${draftPath(draft)}/process`);
    expect(blocked.status).toBe(409);
    expect(blocked.body.error).toBe(
      'This schedule can\'t be processed yet. The student\'s schedule status is "Change Request Pending". Resolve that first. ' +
        'A slot-change request from the student is still pending.',
    );

    await User.updateOne({ _id: student._id }, { $set: { scheduleStatus: 'Ready for Student Review' } });
    const stillBlocked = await as(coordinator).post(`${draftPath(draft)}/process`);
    expect(stillBlocked.status).toBe(409);
    expect(stillBlocked.body.error).toBe("This schedule can't be processed yet. A slot-change request from the student is still pending.");
    expect((await AdvisingDraft.findById(draft._id)).status).toBe('Ready for Student Review');
  });
});
