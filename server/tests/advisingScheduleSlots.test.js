const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv();

const AdvisingScheduleDraft = require('../models/AdvisingScheduleDraft');
const CourseOffering = require('../models/CourseOffering');
const { as, makeScene } = require('./helpers/advisingScheduleScene');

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
    await AdvisingScheduleDraft.updateOne({ _id: draft._id, 'entries.offering': languages._id }, { $set: { 'entries.$.lectureSlot': chosen._id } });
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
    await AdvisingScheduleDraft.updateOne({ _id: draft._id, 'entries.offering': languages._id }, { $set: { 'entries.$.lectureSlot': chosen._id } });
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
    await AdvisingScheduleDraft.updateOne({ _id: draft._id }, { $pull: { entries: { offering: languages._id } } });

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
