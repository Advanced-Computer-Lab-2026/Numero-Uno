const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv();

const AdvisingDraft = require('../models/AdvisingDraft');
const CourseOffering = require('../models/CourseOffering');
const MandatoryCourseRemovalRequest = require('../models/MandatoryCourseRemovalRequest');
const Notification = require('../models/Notification');
const ScheduleActivity = require('../models/ScheduleActivity');
const User = require('../models/User');
const { as, makeScene } = require('./helpers/advisingScheduleScene');

beforeAll(connect);
beforeEach(clear);
afterAll(async () => {
  await clear();
  await disconnect();
});

const base = (draft) => `/api/advising-schedule-drafts/${draft.id}`;

// Chooses a full, clash-free set of groups: CSEN 401 lecture 2 (Sunday) and tutorial 1 (Monday), CSEN 403
// lecture 1 (Saturday) and lab 1 (Tuesday).
async function completeDraft(scene, user = scene.coordinator) {
  const { draft, programming, languages, slotOf } = scene;
  const lecture2 = slotOf(programming, 'lecture', 2);
  await CourseOffering.updateOne({ _id: programming._id, 'slots._id': lecture2._id }, { $set: { 'slots.$.assignedStudentCount': 0 } });
  const choices = [
    [programming, 'lecture', lecture2],
    [programming, 'tutorial', slotOf(programming, 'tutorial', 1)],
    [languages, 'lecture', slotOf(languages, 'lecture', 1)],
    [languages, 'lab', slotOf(languages, 'lab', 1)],
  ];
  for (const [offering, type, slot] of choices) {
    const res = await as(user).put(`${base(draft)}/courses/${offering.id}/slots/${type}`, { slotId: slot.id });
    expect(res.status).toBe(200);
  }
}

describe('Req 80 & 81: send a ready schedule back to draft', () => {
  const readyScene = async () => {
    const scene = await makeScene();
    await completeDraft(scene);
    expect((await as(scene.coordinator).post(`${base(scene.draft)}/ready`)).status).toBe(200);
    return scene;
  };
  const sendBack = (scene, body, user = scene.advisor) => as(user).post(`${base(scene.draft)}/return-to-draft`, body);

  it('makes it a draft again: hidden from the student, editable, recorded with the reason, and the student is told', async () => {
    const scene = await readyScene();

    const res = await sendBack(scene, { reason: '  A new exam result changed his courses.  ' });

    expect(res.status).toBe(200);
    expect(res.body.data.draft).toMatchObject({ status: 'draft', statusLabel: 'Draft' });
    const saved = await AdvisingDraft.findById(scene.draft._id);
    expect(saved.history.at(-1)).toMatchObject({ event: 'Returned to draft', note: 'A new exam result changed his courses.' });
    expect(String(saved.history.at(-1).actor)).toBe(scene.advisor.id);
    expect(await User.findById(scene.student._id)).toMatchObject({ scheduleStatus: 'Draft', blockingStep: 'Advisor review' });
    expect((await as(scene.student).get('/api/schedule-templates/weekly')).body.data.status).toBe('No schedule yet');
    const [notification] = await Notification.find({ recipient: scene.student._id }).sort({ createdAt: -1 });
    expect(notification).toMatchObject({ type: 'schedule', link: null });
    expect(notification.message).toBe(
      "Your Winter 2026/2027 schedule was sent back to your Advisor for changes, so it is hidden until it is ready for your review again. You'll be notified when it is.",
    );
    const edit = await as(scene.advisor).delete(`${base(scene.draft)}/courses/${scene.languages.id}/slots/lab`);
    expect(edit.status).toBe(200);
    expect(await ScheduleActivity.countDocuments()).toBe(0);
  });

  it('needs a reason of at most 500 characters', async () => {
    const scene = await readyScene();

    expect((await sendBack(scene, {})).body.error).toBe('Give a reason for sending the schedule back to draft.');
    expect((await sendBack(scene, { reason: '   ' })).status).toBe(400);
    expect((await sendBack(scene, { reason: 'x'.repeat(501) })).body.error).toBe('Keep the reason to 500 characters or fewer.');
    expect((await AdvisingDraft.findById(scene.draft._id)).status).toBe('Ready for Student Review');
  });

  it('refuses a draft, a processed schedule, a pending slot-change request and the time after the deadline', async () => {
    const scene = await readyScene();
    const SlotChangeRequest = require('../models/SlotChangeRequest');
    const AcademicTerm = require('../models/AcademicTerm');
    const tutorial = scene.slotOf(scene.programming, 'tutorial', 1);
    const request = await SlotChangeRequest.create({
      student: scene.student._id, draft: scene.draft._id, academicTerm: scene.term._id, course: scene.csen401._id,
      offering: scene.programming._id, componentType: 'tutorial',
      currentSlot: { slotId: tutorial._id, groupNumber: 1, day: tutorial.day, startTime: tutorial.startTime, endTime: tutorial.endTime, room: tutorial.room },
    });
    expect((await sendBack(scene, { reason: 'x' })).body.error).toBe(
      'A slot-change request from the student is still pending. Approve or reject it first.',
    );
    await SlotChangeRequest.updateOne({ _id: request._id }, { $set: { status: 'Rejected' } });

    await AcademicTerm.updateOne({ _id: scene.term._id }, { $set: { advisingDeadline: new Date(Date.now() - 60_000) } });
    expect((await sendBack(scene, { reason: 'x' })).body.error).toBe('The advising deadline for Winter 2026/2027 has passed.');
    await AcademicTerm.updateOne({ _id: scene.term._id }, { $set: { advisingDeadline: new Date('2027-01-15T23:59:00Z') } });

    expect((await as(scene.coordinator).post(`${base(scene.draft)}/process`)).status).toBe(200);
    expect((await sendBack(scene, { reason: 'x' })).body.error).toBe('This schedule is processed. Reopen it with a reason instead.');
    await AdvisingDraft.updateOne({ _id: scene.draft._id }, { $set: { status: 'Draft' } });
    expect((await sendBack(scene, { reason: 'x' })).body.error).toBe('This schedule is already a draft.');
  });

  it('is only for Advisors and Coordinators', async () => {
    const scene = await readyScene();

    expect((await sendBack(scene, { reason: 'x' }, scene.student)).status).toBe(403);
    expect((await sendBack(scene, { reason: 'x' }, scene.admin)).status).toBe(403);
    expect((await AdvisingDraft.findById(scene.draft._id)).status).toBe('Ready for Student Review');
  });
});

describe("Req 79 & 80: the draft page gets the schedule's validation issues", () => {
  it('sends the issues and each course type with the draft, and the issues follow every change', async () => {
    const scene = await makeScene();

    const before = (await as(scene.coordinator).get(base(scene.draft))).body.data.draft;
    expect(before.issues).toEqual([
      'CSEN 401 requires one lecture slot.',
      'CSEN 401 requires one tutorial slot.',
      'CSEN 403 requires one lecture slot.',
      'CSEN 403 requires one lab slot.',
    ]);
    expect(before.entries.map((entry) => entry.offering.course.type)).toEqual(['core', 'core']);

    const res = await as(scene.coordinator).put(`${base(scene.draft)}/courses/${scene.programming.id}/slots/tutorial`, {
      slotId: scene.slotOf(scene.programming, 'tutorial', 1).id,
    });
    expect(res.body.data.draft.issues).not.toContain('CSEN 401 requires one tutorial slot.');

    await completeDraft(scene);
    expect((await as(scene.coordinator).get(base(scene.draft))).body.data.draft.issues).toEqual([]);
  });
});

describe("Req 80: mark a complete schedule ready for the student's review", () => {
  it('refuses an incomplete schedule and names every missing group', async () => {
    const { coordinator, draft } = await makeScene();

    const res = await as(coordinator).post(`${base(draft)}/ready`);

    expect(res.status).toBe(409);
    expect(res.body.error).toBe(
      "This schedule isn't ready for review yet. CSEN 401 requires one lecture slot. CSEN 401 requires one tutorial slot. " +
        'CSEN 403 requires one lecture slot. CSEN 403 requires one lab slot.',
    );
    expect((await AdvisingDraft.findById(draft._id)).status).toBe('Draft');
  });

  it('refuses an empty schedule and one whose offering was unpublished', async () => {
    const scene = await makeScene();
    await completeDraft(scene);
    await CourseOffering.updateOne({ _id: scene.languages._id }, { $set: { published: false } });

    const unpublished = await as(scene.advisor).post(`${base(scene.draft)}/ready`);
    expect(unpublished.status).toBe(409);
    expect(unpublished.body.error).toBe("This schedule isn't ready for review yet. CSEN 403 has no matching published offering in this term.");

    await AdvisingDraft.updateOne({ _id: scene.draft._id }, { $set: { courses: [] } });
    const empty = await as(scene.advisor).post(`${base(scene.draft)}/ready`);
    expect(empty.status).toBe(409);
    expect(empty.body.error).toBe("This schedule isn't ready for review yet. Select at least one course.");
  });

  it("marks a complete schedule ready: the student's status changes, they are notified, and slots are locked", async () => {
    const scene = await makeScene();
    const { advisor, draft, student, programming, slotOf } = scene;
    await completeDraft(scene, advisor);

    const res = await as(advisor).post(`${base(draft)}/ready`);

    expect(res.status).toBe(200);
    expect(res.body.data.draft).toMatchObject({ status: 'ready_for_review', statusLabel: 'Ready for Student Review', version: 0 });
    const saved = await AdvisingDraft.findById(draft._id);
    expect(saved.status).toBe('Ready for Student Review');
    expect(saved.history.at(-1)).toMatchObject({ event: 'Ready for Student Review' });
    expect(String(saved.history.at(-1).actor)).toBe(advisor.id);
    expect(await User.findById(student._id)).toMatchObject({ scheduleStatus: 'Ready for Student Review', blockingStep: 'Student review' });
    const [notification] = await Notification.find({ recipient: student._id });
    expect(notification).toMatchObject({ type: 'schedule', read: false, link: 'my-schedule' });
    expect(notification.message).toBe('Your Winter 2026/2027 schedule is ready for your review. Open My schedule to see it.');

    const locked = await as(advisor).put(`${base(draft)}/courses/${programming.id}/slots/tutorial`, { slotId: slotOf(programming, 'tutorial', 2).id });
    expect(locked.status).toBe(409);
    expect(locked.body.error).toBe(
      "This schedule is ready for the student's review, so its slots can only change through a slot-change request.",
    );
    expect((await as(advisor).delete(`${base(draft)}/courses/${programming.id}`)).status).toBe(409);
    expect((await as(advisor).post(`${base(draft)}/ready`)).status).toBe(409);
  });

  it('shows the schedule to the student only once it is ready, read-only; staff see the draft', async () => {
    const scene = await makeScene();
    const { coordinator, advisor, admin, draft, student } = scene;
    await completeDraft(scene);

    const hidden = await as(student).get('/api/schedule-templates/weekly');
    expect(hidden.status).toBe(200);
    expect(hidden.body.data).toMatchObject({ status: 'No schedule yet', term: null, schedule: { slots: [] }, canPrint: false });
    expect((await as(student).get('/api/schedule-templates/registered-courses')).body.data.courses).toEqual([]);
    const staffView = await as(advisor).get(`/api/schedule-templates/weekly/${student.id}`);
    expect(staffView.body.data).toMatchObject({ status: 'Draft', term: 'Winter 2026/2027', group: null, canPrint: false });
    expect(staffView.body.data.schedule.slots).toHaveLength(4);

    expect((await as(coordinator).post(`${base(draft)}/ready`)).status).toBe(200);

    const week = await as(student).get('/api/schedule-templates/weekly');
    expect(week.body.data).toMatchObject({ status: 'Ready for Student Review', term: 'Winter 2026/2027', canPrint: false });
    expect(week.body.data.schedule.slots.map((slot) => `${slot.day} ${slot.courseCode} ${slot.type}`)).toEqual([
      'Saturday CSEN 403 lecture',
      'Sunday CSEN 401 lecture',
      'Monday CSEN 401 tutorial',
      'Tuesday CSEN 403 lab',
    ]);
    const registered = await as(student).get('/api/schedule-templates/registered-courses');
    expect(registered.body.data).toMatchObject({ term: 'Winter 2026/2027', totalCreditHours: 8 });
    expect(registered.body.data.courses.map((course) => course.code)).toEqual(['CSEN 401', 'CSEN 403']);
    expect((await as(admin).get(`/api/schedule-templates/weekly/${student.id}`)).body.data.status).toBe('Ready for Student Review');
  });

  it('is only for Advisors and Coordinators', async () => {
    const scene = await makeScene();
    await completeDraft(scene);

    expect((await as(scene.student).post(`${base(scene.draft)}/ready`)).status).toBe(403);
    expect((await as(scene.admin).post(`${base(scene.draft)}/ready`)).status).toBe(403);
    expect((await as(null).post(`${base(scene.draft)}/ready`)).status).toBe(401);
    expect((await as(scene.coordinator).post('/api/advising-schedule-drafts/not-an-id/ready')).status).toBe(404);
  });
});

describe('Req 81: process a valid schedule', () => {
  const readyScene = async () => {
    const scene = await makeScene();
    await completeDraft(scene);
    expect((await as(scene.coordinator).post(`${base(scene.draft)}/ready`)).status).toBe(200);
    return scene;
  };

  it('refuses a schedule that is still a draft', async () => {
    const scene = await makeScene();
    await completeDraft(scene);

    const res = await as(scene.coordinator).post(`${base(scene.draft)}/process`);

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("Mark this schedule ready for the student's review before processing it.");
  });

  it("refuses while the student's workflow waits on a request, an approval or a payment choice", async () => {
    const { coordinator, draft, student } = await readyScene();
    await User.updateOne({ _id: student._id }, { $set: { scheduleStatus: 'Change Request Pending' } });

    const res = await as(coordinator).post(`${base(draft)}/process`);

    expect(res.status).toBe(409);
    expect(res.body.error).toBe(
      'This schedule can\'t be processed yet. The student\'s schedule status is "Change Request Pending". Resolve that first.',
    );
    expect((await AdvisingDraft.findById(draft._id)).status).toBe('Ready for Student Review');
    expect(await ScheduleActivity.countDocuments()).toBe(0);
  });

  it('refuses while a mandatory-course removal request is pending, and processes once it is decided', async () => {
    const { advisor, coordinator, draft, student, csen401, csen403 } = await readyScene();
    const request = (course, fields) =>
      MandatoryCourseRemovalRequest.create({
        student: student._id,
        course: course._id,
        advisor: advisor._id,
        reason: 'Deferral',
        ...fields,
      });
    await request(csen403, { status: 'rejected' });
    await request(csen401);

    const res = await as(coordinator).post(`${base(draft)}/process`);

    expect(res.status).toBe(409);
    expect(res.body.error).toBe(
      "This schedule can't be processed yet. The request to remove mandatory course CSEN 401 is still pending.",
    );
    expect((await AdvisingDraft.findById(draft._id)).status).toBe('Ready for Student Review');
    expect(await ScheduleActivity.countDocuments()).toBe(0);

    await request(csen403);
    expect((await as(coordinator).post(`${base(draft)}/process`)).body.error).toBe(
      "This schedule can't be processed yet. The requests to remove mandatory courses CSEN 401, CSEN 403 are still pending.",
    );

    await MandatoryCourseRemovalRequest.updateMany({ status: 'pending' }, { $set: { status: 'rejected' } });
    expect((await as(coordinator).post(`${base(draft)}/process`)).status).toBe(200);
  });

  it("isn't blocked by another student's pending removal request", async () => {
    const { advisor, coordinator, draft, csen401 } = await readyScene();
    const otherStudent = await User.create({
      fullName: 'Mariam Khaled',
      email: 'mariam@student.guc.edu.eg',
      password: 'Correct-Horse-1',
      role: 'advising_student',
      studentId: '58-1002',
    });
    await MandatoryCourseRemovalRequest.create({
      student: otherStudent._id,
      course: csen401._id,
      advisor: advisor._id,
      reason: 'Deferral',
    });

    expect((await as(coordinator).post(`${base(draft)}/process`)).status).toBe(200);
  });

  it('processes a ready schedule after the advising deadline, while marking ready stays closed', async () => {
    const scene = await readyScene();
    const AcademicTerm = require('../models/AcademicTerm');
    await AcademicTerm.updateOne({ _id: scene.term._id }, { $set: { advisingDeadline: new Date(Date.now() - 60_000) } });

    expect((await as(scene.coordinator).post(`${base(scene.draft)}/process`)).status).toBe(200);

    // Marking ready is still closed: put the same schedule back to Draft and try.
    await AdvisingDraft.updateOne({ _id: scene.draft._id }, { $set: { status: 'Draft' } });
    const ready = await as(scene.coordinator).post(`${base(scene.draft)}/ready`);
    expect(ready.status).toBe(409);
    expect(ready.body.error).toBe('The advising deadline for Winter 2026/2027 has passed.');
  });

  it('refuses when the schedule stopped being valid since it was marked ready', async () => {
    const { coordinator, draft, languages } = await readyScene();
    await CourseOffering.updateOne({ _id: languages._id }, { $set: { published: false } });

    const res = await as(coordinator).post(`${base(draft)}/process`);

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("This schedule can't be processed yet. CSEN 403 has no matching published offering in this term.");
  });

  it('processes it: version 1, the student is notified and can print it, and the history records who did it', async () => {
    const { advisor, draft, student, programming } = await readyScene();

    const res = await as(advisor).post(`${base(draft)}/process`);

    expect(res.status).toBe(200);
    expect(res.body.data.draft).toMatchObject({ status: 'processed', statusLabel: 'Processed', version: 1 });
    const saved = await AdvisingDraft.findById(draft._id);
    expect(saved).toMatchObject({ status: 'Processed', version: 1 });
    expect(String(saved.history.at(-1).actor)).toBe(advisor.id);
    const updatedStudent = await User.findById(student._id);
    expect(updatedStudent.scheduleStatus).toBe('Processed');
    expect(updatedStudent.blockingStep).toBeUndefined();

    const [entry] = await ScheduleActivity.find();
    expect(entry).toMatchObject({
      action: 'processed',
      scheduleVersion: 1,
      studentId: '58-1001',
      studentName: 'Ahmed Hassan',
      staff: { fullName: 'Nadia Farouk', email: 'advisor@guc.edu.eg', role: 'advisor' },
    });
    const notifications = await Notification.find({ recipient: student._id });
    expect(notifications.map((n) => n.message)).toContain(
      'Your Winter 2026/2027 schedule is processed. You can view and print it in My schedule.',
    );
    expect(notifications.map((n) => n.link)).toEqual(['my-schedule', 'my-schedule']);

    const week = await as(student).get('/api/schedule-templates/weekly');
    expect(week.body.data).toMatchObject({ status: 'Processed', canPrint: true });

    expect((await as(advisor).post(`${base(draft)}/process`)).status).toBe(409);
    const locked = await as(advisor).delete(`${base(draft)}/courses/${programming.id}/slots/tutorial`);
    expect(locked.status).toBe(409);
    expect(locked.body.error).toBe('This schedule is processed. Reopen it before changing its slots.');
  });

  it('is only for Advisors and Coordinators', async () => {
    const { student, admin, draft } = await readyScene();

    expect((await as(student).post(`${base(draft)}/process`)).status).toBe(403);
    expect((await as(admin).post(`${base(draft)}/process`)).status).toBe(403);
    expect((await AdvisingDraft.findById(draft._id)).status).toBe('Ready for Student Review');
  });
});
