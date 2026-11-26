const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv();

const AdvisingDraft = require('../models/AdvisingDraft');
const CourseOffering = require('../models/CourseOffering');
const User = require('../models/User');
const { ROLES } = require('../constants/roles');
const { as, makeScene, seatsTaken } = require('./helpers/advisingScheduleScene');

beforeAll(connect);
beforeEach(clear);
afterAll(async () => {
  await clear();
  await disconnect();
});

const base = (draft) => `/api/advising-schedule-drafts/${draft.id}`;

describe("Req 75: view a draft course's lecture, tutorial and lab groups", () => {
  it('lists each slot type with remaining seats, and marks the chosen, full and clashing groups', async () => {
    const { coordinator, draft, programming, languages, slotOf } = await makeScene();
    // CSEN 403's lecture group 1 (Saturday 08:30-10:00) is already chosen and holds one of its seats.
    const chosen = slotOf(languages, 'lecture', 1);
    await AdvisingDraft.updateOne({ _id: draft._id, 'courses.offering': languages._id }, { $set: { 'courses.$.slots': [chosen._id] } });
    await CourseOffering.updateOne({ _id: languages._id, 'slots._id': chosen._id }, { $inc: { 'slots.$.assignedStudentCount': 1 } });

    const res = await as(coordinator).get(`${base(draft)}/courses/${programming.id}/slots`);

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      draftId: draft.id,
      status: 'draft',
      course: { code: 'CSEN 401', name: 'Computer Programming Lab', creditHours: 4 },
      offering: { id: programming.id, published: true },
    });
    const [lecture, tutorial] = res.body.data.types;
    expect(res.body.data.types.map((item) => item.type)).toEqual(['lecture', 'tutorial']);
    expect(lecture.assignedSlotId).toBeNull();
    expect(lecture.slots).toEqual([
      expect.objectContaining({
        groupNumber: 1, day: 'Saturday', startTime: '08:30', endTime: '10:00', room: 'L1',
        maxCapacity: 30, remainingCapacity: 30, assigned: false, full: false,
        clash: 'CSEN 403 lecture group 1 (Saturday 08:30-10:00)',
      }),
      expect.objectContaining({ groupNumber: 2, maxCapacity: 1, remainingCapacity: 0, assigned: false, full: true, clash: null }),
    ]);
    expect(tutorial.slots.map(({ groupNumber, full, clash }) => ({ groupNumber, full, clash }))).toEqual([
      { groupNumber: 1, full: false, clash: null },
      { groupNumber: 2, full: false, clash: 'CSEN 403 lecture group 1 (Saturday 08:30-10:00)' },
    ]);
  });

  it("shows the chosen group as chosen, not full or clashing, even when it holds the slot's last seat", async () => {
    const { advisor, draft, languages, slotOf } = await makeScene();
    const chosen = slotOf(languages, 'lecture', 1);
    await AdvisingDraft.updateOne({ _id: draft._id, 'courses.offering': languages._id }, { $set: { 'courses.$.slots': [chosen._id] } });
    await CourseOffering.updateOne(
      { _id: languages._id, 'slots._id': chosen._id },
      { $set: { 'slots.$.maxCapacity': 1, 'slots.$.assignedStudentCount': 1 } },
    );

    const res = await as(advisor).get(`${base(draft)}/courses/${languages.id}/slots`);

    expect(res.status).toBe(200);
    const [lecture, lab] = res.body.data.types;
    expect(lecture).toMatchObject({ type: 'lecture', assignedSlotId: chosen.id });
    expect(lecture.slots[0]).toMatchObject({ id: chosen.id, assigned: true, full: false, clash: null, remainingCapacity: 0 });
    expect(lab).toMatchObject({ type: 'lab', assignedSlotId: null });
  });

  it('answers 404 for an unknown or malformed draft and for a course that is not in the draft', async () => {
    const { coordinator, draft, programming, languages } = await makeScene();
    await AdvisingDraft.updateOne({ _id: draft._id }, { $pull: { courses: { offering: languages._id } } });

    expect((await as(coordinator).get(`/api/advising-schedule-drafts/${programming.id}/courses/${programming.id}/slots`)).status).toBe(404);
    expect((await as(coordinator).get(`/api/advising-schedule-drafts/not-an-id/courses/${programming.id}/slots`)).status).toBe(404);
    const missing = await as(coordinator).get(`${base(draft)}/courses/${languages.id}/slots`);
    expect(missing.status).toBe(404);
    expect(missing.body.error).toBe('This course is not in the draft.');
    expect((await as(coordinator).get(`${base(draft)}/courses/nope/slots`)).status).toBe(404);
  });

  it('is only for Advisors and Coordinators', async () => {
    const { admin, student, draft, programming } = await makeScene();
    const path = `${base(draft)}/courses/${programming.id}/slots`;

    expect((await as(student).get(path)).status).toBe(403);
    expect((await as(admin).get(path)).status).toBe(403);
    expect((await as(null).get(path)).status).toBe(401);
  });
});

describe("Req 76 & 77: choose and change a draft course's groups", () => {
  const choose = (user, draft, offering, type, slot) =>
    as(user).put(`${base(draft)}/courses/${offering.id}/slots/${type}`, { slotId: slot?.id ?? slot });

  it('chooses a group: the draft records it and the group gives up one seat', async () => {
    const { coordinator, draft, programming, slotOf } = await makeScene();
    const lecture = slotOf(programming, 'lecture', 1);

    const res = await choose(coordinator, draft, programming, 'lecture', lecture);

    expect(res.status).toBe(200);
    const [entry] = res.body.data.draft.entries;
    expect(entry.slots).toMatchObject({ lecture: { id: lecture.id, groupNumber: 1, remainingCapacity: 29 }, tutorial: null, lab: null });
    expect(await seatsTaken(programming._id, lecture._id)).toBe(1);
    const saved = await AdvisingDraft.findById(draft._id);
    expect(saved.courses[0].slots.map(String)).toEqual([lecture.id]);
  });

  it('changes a group: the new one takes a seat and the old one gets its seat back', async () => {
    const { advisor, draft, programming, slotOf } = await makeScene();
    const [first, second] = [slotOf(programming, 'tutorial', 1), slotOf(programming, 'tutorial', 2)];
    expect((await choose(advisor, draft, programming, 'tutorial', first)).status).toBe(200);

    const res = await choose(advisor, draft, programming, 'tutorial', second);

    expect(res.status).toBe(200);
    expect(res.body.data.draft.entries[0].slots.tutorial).toMatchObject({ id: second.id, groupNumber: 2 });
    expect(await seatsTaken(programming._id, first._id)).toBe(0);
    expect(await seatsTaken(programming._id, second._id)).toBe(1);

    // Choosing the group that is already chosen changes nothing.
    expect((await choose(advisor, draft, programming, 'tutorial', second)).status).toBe(200);
    expect(await seatsTaken(programming._id, second._id)).toBe(1);
  });

  it('refuses a group that overlaps another chosen slot, and changes no seats', async () => {
    const { coordinator, draft, programming, languages, slotOf } = await makeScene();
    expect((await choose(coordinator, draft, languages, 'lecture', slotOf(languages, 'lecture', 1))).status).toBe(200);
    const clashing = slotOf(programming, 'lecture', 1);

    const res = await choose(coordinator, draft, programming, 'lecture', clashing);

    expect(res.status).toBe(409);
    expect(res.body.error).toBe(
      'CSEN 401 lecture group 1 (Saturday 08:30-10:00) clashes with CSEN 403 lecture group 1 (Saturday 08:30-10:00).',
    );
    expect(await seatsTaken(programming._id, clashing._id)).toBe(0);
    expect((await AdvisingDraft.findById(draft._id)).courses[0].slots).toHaveLength(0);
  });

  it('refuses a full group', async () => {
    const { coordinator, draft, programming, slotOf } = await makeScene();

    const res = await choose(coordinator, draft, programming, 'lecture', slotOf(programming, 'lecture', 2));

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('CSEN 401 lecture group 2 has 0 seats left, but 1 is needed.');
    expect((await AdvisingDraft.findById(draft._id)).courses[0].slots).toHaveLength(0);
  });

  it('gives the last seat to only one of two students chosen at the same moment', async () => {
    const { coordinator, advisor, draft, programming, term, csen401, slotOf } = await makeScene();
    const lastSeat = slotOf(programming, 'lecture', 2); // capacity 1
    await CourseOffering.updateOne({ _id: programming._id, 'slots._id': lastSeat._id }, { $set: { 'slots.$.assignedStudentCount': 0 } });
    const other = await User.create({
      fullName: 'Mariam Khaled', email: 'mariam@student.guc.edu.eg', password: 'Correct-Horse-1', role: ROLES.ADVISING_STUDENT,
      studentId: '58-1002', major: 'CS', currentSemester: 4,
    });
    const otherDraft = await AdvisingDraft.create({
      student: other._id, academicTerm: term._id, courses: [{ course: csen401._id, offering: programming._id }],
    });

    const results = await Promise.all([
      choose(coordinator, draft, programming, 'lecture', lastSeat),
      choose(advisor, otherDraft, programming, 'lecture', lastSeat),
    ]);

    expect(results.map((res) => res.status).sort()).toEqual([200, 409]);
    expect(results.find((res) => res.status === 409).body.error).toBe('CSEN 401 lecture group 2 has 0 seats left, but 1 is needed.');
    expect(await seatsTaken(programming._id, lastSeat._id)).toBe(1);
    expect(await AdvisingDraft.countDocuments({ 'courses.slots': lastSeat._id })).toBe(1);
  });

  it('checks the slot type, the group, the offering and the course', async () => {
    const { coordinator, draft, programming, languages, slotOf } = await makeScene();
    const tutorial = slotOf(programming, 'tutorial', 1);

    expect((await choose(coordinator, draft, programming, 'seminar', tutorial)).status).toBe(400);
    expect((await choose(coordinator, draft, programming, 'lecture', 'not-an-id')).status).toBe(400);
    const wrongType = await choose(coordinator, draft, programming, 'lecture', tutorial);
    expect(wrongType.status).toBe(400);
    expect(wrongType.body.error).toBe("Choose one of CSEN 401's lecture groups.");
    expect((await choose(coordinator, draft, programming, 'lab', slotOf(languages, 'lab', 1))).status).toBe(400);

    await CourseOffering.updateOne({ _id: languages._id }, { $set: { published: false } });
    const unpublished = await choose(coordinator, draft, languages, 'lab', slotOf(languages, 'lab', 1));
    expect(unpublished.status).toBe(409);
    expect(unpublished.body.error).toBe("The CSEN 403 offering isn't published, so its groups can't be chosen.");

    await AdvisingDraft.updateOne({ _id: draft._id }, { $pull: { courses: { offering: languages._id } } });
    expect((await choose(coordinator, draft, languages, 'lab', slotOf(languages, 'lab', 1))).status).toBe(404);
  });

  it('refuses after the advising deadline, naming the term like every other deadline', async () => {
    const { coordinator, draft, programming, slotOf, term } = await makeScene();
    await require('../models/AcademicTerm').updateOne({ _id: term._id }, { $set: { advisingDeadline: new Date(Date.now() - 60_000) } });

    const res = await as(coordinator).put(`${base(draft)}/courses/${programming.id}/slots/tutorial`, { slotId: slotOf(programming, 'tutorial', 1).id });

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('The advising deadline for Winter 2026/2027 has passed.');
  });

  it('is only for Advisors and Coordinators', async () => {
    const { admin, student, draft, programming, slotOf } = await makeScene();
    const lecture = slotOf(programming, 'lecture', 1);

    expect((await choose(student, draft, programming, 'lecture', lecture)).status).toBe(403);
    expect((await choose(admin, draft, programming, 'lecture', lecture)).status).toBe(403);
    expect(await seatsTaken(programming._id, lecture._id)).toBe(0);
  });
});

describe("Req 78: remove a draft course's chosen group", () => {
  const choose = (user, draft, offering, type, slot) =>
    as(user).put(`${base(draft)}/courses/${offering.id}/slots/${type}`, { slotId: slot.id });
  const remove = (user, draft, offering, type) => as(user).delete(`${base(draft)}/courses/${offering.id}/slots/${type}`);

  it('removes the chosen group and gives its seat back', async () => {
    const { advisor, draft, programming, slotOf } = await makeScene();
    const tutorial = slotOf(programming, 'tutorial', 1);
    expect((await choose(advisor, draft, programming, 'tutorial', tutorial)).status).toBe(200);
    expect(await seatsTaken(programming._id, tutorial._id)).toBe(1);

    const res = await remove(advisor, draft, programming, 'tutorial');

    expect(res.status).toBe(200);
    expect(res.body.data.draft.entries[0].slots.tutorial).toBeNull();
    expect(await seatsTaken(programming._id, tutorial._id)).toBe(0);
    expect((await AdvisingDraft.findById(draft._id)).courses[0].slots).toHaveLength(0);
  });

  it('answers 404 when no group of that type is chosen, and 400 for an unknown type', async () => {
    const { coordinator, draft, programming } = await makeScene();

    const none = await remove(coordinator, draft, programming, 'lecture');
    expect(none.status).toBe(404);
    expect(none.body.error).toBe('No CSEN 401 lecture group is chosen.');
    expect((await remove(coordinator, draft, programming, 'seminar')).status).toBe(400);
  });

  it("gives back every seat of a course that is removed from the draft (Ziad Khaled's Req 72)", async () => {
    const { coordinator, draft, programming, slotOf } = await makeScene();
    const [lecture, tutorial] = [slotOf(programming, 'lecture', 1), slotOf(programming, 'tutorial', 1)];
    expect((await choose(coordinator, draft, programming, 'lecture', lecture)).status).toBe(200);
    expect((await choose(coordinator, draft, programming, 'tutorial', tutorial)).status).toBe(200);

    const res = await as(coordinator).delete(`${base(draft)}/courses/${programming.id}`);

    expect(res.status).toBe(200);
    expect(res.body.data.draft.entries.map((entry) => entry.offering.course.code)).toEqual(['CSEN 403']);
    expect(await seatsTaken(programming._id, lecture._id)).toBe(0);
    expect(await seatsTaken(programming._id, tutorial._id)).toBe(0);
  });

  it('is only for Advisors and Coordinators', async () => {
    const { coordinator, admin, student, draft, programming, slotOf } = await makeScene();
    const lecture = slotOf(programming, 'lecture', 1);
    expect((await choose(coordinator, draft, programming, 'lecture', lecture)).status).toBe(200);

    expect((await remove(student, draft, programming, 'lecture')).status).toBe(403);
    expect((await remove(admin, draft, programming, 'lecture')).status).toBe(403);
    expect(await seatsTaken(programming._id, lecture._id)).toBe(1);
  });
});
