// Req 117: students are notified about their own requests and schedule. One describe per event type, each checking
// who receives the notification (only the student it is about, and only a student of the type the event is for),
// what it says and links to, and that a notification which can't be saved never changes the action's outcome.
const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv(); // must run before the app/services read process.env

jest.mock('../services/extraHoursGateway', () => ({ create: jest.fn(), retrieve: jest.fn() }));

const mongoose = require('mongoose');
const request = require('supertest');
const app = require('../app');
const User = require('../models/User');
const Course = require('../models/Course');
const AdvisingDraft = require('../models/AdvisingDraft');
const ExtraHoursRequest = require('../models/ExtraHoursRequest');
const StudentCourseRecord = require('../models/StudentCourseRecord');
const AcademicTerm = require('../models/AcademicTerm');
const Notification = require('../models/Notification');
const Wallet = require('../models/Wallet');
const { UniversityInstallment } = require('../models/ExtraHoursSettlement');
const gateway = require('../services/extraHoursGateway');
const studentNotifications = require('../services/studentNotificationService');
const { ROLES } = require('../constants/roles');
const { signToken } = require('../services/tokenService');
const { buildSwapScene, createStudent, assign } = require('./helpers/swapScene');
const advisingScene = require('./helpers/advisingScheduleScene');

const PASSWORD = 'Correct-Horse-1';

const call = (user) => {
  const auth = (req) => req.set('Authorization', `Bearer ${signToken(user)}`);
  return {
    get: (path) => auth(request(app).get(path)),
    post: (path, body) => auth(request(app).post(path)).send(body ?? {}),
    patch: (path, body) => auth(request(app).patch(path)).send(body ?? {}),
  };
};

let userCount = 0;
const createUser = (role, overrides = {}) => {
  userCount += 1;
  const student = role === ROLES.NORMAL_STUDENT || role === ROLES.ADVISING_STUDENT;
  return User.create({
    fullName: `User ${userCount}`,
    email: `user${userCount}@${student ? 'student.' : ''}guc.edu.eg`,
    password: PASSWORD,
    role,
    ...(student && { studentId: `58-9${String(userCount).padStart(3, '0')}`, major: 'CS', academicStanding: 'Good Standing' }),
    ...overrides,
  });
};

const notificationsOf = (user) => Notification.find({ recipient: user._id }).sort({ createdAt: 1, _id: 1 }).lean();

// Makes every notification write fail (the database refusing it) for the rest of the test, and quiets the logged
// error the failure produces. Returns the console spy, to check the failure was logged rather than thrown.
function breakNotifications() {
  jest.spyOn(Notification, 'create').mockRejectedValue(new Error('simulated notification write failure'));
  return jest.spyOn(console, 'error').mockImplementation(() => {});
}

beforeAll(connect);
beforeEach(async () => {
  await clear();
  jest.clearAllMocks();
});
afterEach(() => jest.restoreAllMocks());
afterAll(async () => {
  await clear();
  await disconnect();
});

// ---------------------------------------------------------------------------------------------------------
// The shared helper
// ---------------------------------------------------------------------------------------------------------

describe('notifyStudent', () => {
  const { notifyStudent } = studentNotifications;

  it('saves the notification for a student of the type the event is for, with its link', async () => {
    const normal = await createUser(ROLES.NORMAL_STUDENT);
    const advising = await createUser(ROLES.ADVISING_STUDENT);

    expect(await notifyStudent(normal._id, 'swap', 'Swap news.', 'swap-requests')).toBeTruthy();
    expect(await notifyStudent(advising.id, 'exit_exam', 'Exit-exam news.', 'my-exit-exam')).toBeTruthy();

    expect(await notificationsOf(normal)).toMatchObject([{ type: 'swap', message: 'Swap news.', link: 'swap-requests', read: false }]);
    expect(await notificationsOf(advising)).toMatchObject([{ type: 'exit_exam', message: 'Exit-exam news.', link: 'my-exit-exam' }]);
  });

  it('sends swap notifications only to Normal Students and advising ones only to Advising Students', async () => {
    const normal = await createUser(ROLES.NORMAL_STUDENT);
    const advising = await createUser(ROLES.ADVISING_STUDENT);
    const advisor = await createUser(ROLES.ADVISOR);

    expect(await notifyStudent(advising._id, 'swap', 'Not for you.')).toBeNull();
    for (const type of ['schedule', 'slot_change', 'extra_hours', 'payment', 'graduation_plan', 'exit_exam']) {
      expect(await notifyStudent(normal._id, type, 'Not for you.')).toBeNull();
    }
    for (const type of Object.keys(studentNotifications.AUDIENCE)) {
      expect(await notifyStudent(advisor._id, type, 'Staff are not students.')).toBeNull();
    }
    expect(await Notification.countDocuments()).toBe(0);
  });

  it('sends nothing for a student who does not exist or an id that is not one', async () => {
    expect(await notifyStudent(new mongoose.Types.ObjectId(), 'swap', 'Nobody.')).toBeNull();
    expect(await notifyStudent('not-an-id', 'swap', 'Nobody.')).toBeNull();
    expect(await notifyStudent(undefined, 'swap', 'Nobody.')).toBeNull();
    expect(await Notification.countDocuments()).toBe(0);
  });

  it('keeps the message but drops a link to a page the student does not have or that does not exist', async () => {
    const advising = await createUser(ROLES.ADVISING_STUDENT);
    const normal = await createUser(ROLES.NORMAL_STUDENT);

    await notifyStudent(advising._id, 'schedule', 'Wrong page for an Advising Student.', 'swap-requests');
    await notifyStudent(advising._id, 'schedule', 'Inherited key, not a page.', 'constructor');
    await notifyStudent(normal._id, 'swap', 'An address, not a page.', 'https://example.com');

    expect((await Notification.find().lean()).map((n) => n.link)).toEqual([null, null, null]);
    expect(await Notification.countDocuments()).toBe(3);
  });

  it('shortens a message to the 500 characters a notification holds instead of failing', async () => {
    const normal = await createUser(ROLES.NORMAL_STUDENT);
    await notifyStudent(normal._id, 'swap', 'x'.repeat(800));
    const [saved] = await notificationsOf(normal);
    expect(saved.message).toHaveLength(500);
    expect(saved.message.endsWith('…')).toBe(true);
  });

  it('never throws: an unknown type or a failed write is logged and resolves to null', async () => {
    const normal = await createUser(ROLES.NORMAL_STUDENT);
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {});

    await expect(notifyStudent(normal._id, 'made_up', 'Unknown type.')).resolves.toBeNull();
    jest.spyOn(Notification, 'create').mockRejectedValueOnce(new Error('simulated notification write failure'));
    await expect(notifyStudent(normal._id, 'swap', 'Write fails.')).resolves.toBeNull();

    expect(logged).toHaveBeenCalledTimes(2);
    expect(await Notification.countDocuments()).toBe(0);
  });

  it('is listed with its link by GET /api/notifications, for its recipient only', async () => {
    const normal = await createUser(ROLES.NORMAL_STUDENT);
    const other = await createUser(ROLES.NORMAL_STUDENT);
    await notifyStudent(normal._id, 'swap', 'Your swap request is open.', 'swap-requests');

    const res = await call(normal).get('/api/notifications');
    expect(res.status).toBe(200);
    expect(res.body.data.notifications).toEqual([
      expect.objectContaining({ type: 'swap', message: 'Your swap request is open.', link: 'swap-requests', read: false }),
    ]);
    expect((await call(other).get('/api/notifications')).body.data.notifications).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------
// Req 35 & 37: whole-schedule swaps (Normal Students)
// ---------------------------------------------------------------------------------------------------------

describe('swap requests (Req 35, 37)', () => {
  let scene;
  let requester;
  let completer;
  let bystander;

  const submit = (user, groups) => call(user).post('/api/swap-requests', { desiredGroupIds: groups.map((g) => g.id) });
  const complete = (user, id) => call(user).post(`/api/swap-requests/${id}/complete`);

  // The requester (G1) wants G2, where the completer is; the bystander is in G3 and takes no part.
  beforeEach(async () => {
    scene = await buildSwapScene();
    requester = await createStudent({ fullName: 'Hidden Requester' });
    completer = await createStudent({ fullName: 'Quiet Completer' });
    bystander = await createStudent({ fullName: 'Busy Bystander' });
    await assign(requester, scene.groups.G1);
    await assign(completer, scene.groups.G2);
    await assign(bystander, scene.groups.G3);
  });

  it('tells the requester their request is open, and nobody else', async () => {
    expect((await submit(requester, [scene.groups.G2])).status).toBe(201);

    expect(await notificationsOf(requester)).toMatchObject([
      { type: 'swap', link: 'swap-requests', message: expect.stringContaining('Your Winter 2098/2099 swap request is open') },
    ]);
    for (const other of [completer, bystander]) expect(await notificationsOf(other)).toEqual([]);
  });

  it('tells both students their group changed on completion, without naming each other', async () => {
    const { body } = await submit(requester, [scene.groups.G2]);
    expect((await complete(completer, body.data.request.id)).status).toBe(200);

    const [, completed] = await notificationsOf(requester);
    expect(completed).toMatchObject({ type: 'swap', link: 'my-schedule', message: expect.stringContaining('You are now in group G2') });
    expect(completed.message).not.toContain(completer.fullName);

    const [moved] = await notificationsOf(completer);
    expect(moved).toMatchObject({ type: 'swap', link: 'my-schedule', message: expect.stringContaining('You are now in group G1') });
    expect(moved.message).not.toContain(requester.fullName);
    expect(moved.message).not.toContain('closed');
    expect(await notificationsOf(bystander)).toEqual([]);
  });

  it("tells the completer when the swap closed their own open request", async () => {
    const { body } = await submit(requester, [scene.groups.G2]);
    expect((await submit(completer, [scene.groups.G3])).status).toBe(201);

    expect((await complete(completer, body.data.request.id)).body.data.swap.closedOwnRequest).toBe(true);

    const messages = (await notificationsOf(completer)).map((n) => n.message);
    expect(messages).toHaveLength(2); // their own request opening, then the swap
    expect(messages[1]).toContain('Your own open swap request was closed');
  });

  it('sends nothing when a submission or a completion is refused', async () => {
    expect((await submit(requester, [scene.groups.G4])).status).toBe(400); // not an eligible group
    expect((await complete(completer, new mongoose.Types.ObjectId())).status).toBe(404);
    expect(await Notification.countDocuments()).toBe(0);
  });

  it('submits and completes exactly as usual when notifications cannot be saved', async () => {
    const logged = breakNotifications();

    const submitted = await submit(requester, [scene.groups.G2]);
    expect(submitted.status).toBe(201);
    expect(submitted.body.data.request).toMatchObject({ status: 'Open', currentGroup: { studyGroup: 'G1' } });

    const completed = await complete(completer, submitted.body.data.request.id);
    expect(completed.status).toBe(200);
    expect(completed.body.data.swap).toMatchObject({ movedFrom: { studyGroup: 'G2' }, movedTo: { studyGroup: 'G1' }, closedOwnRequest: false });

    expect(logged).toHaveBeenCalled();
    expect(await Notification.countDocuments()).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------------------------
// Req 82: a processed advising schedule is reopened (Advising Students)
// ---------------------------------------------------------------------------------------------------------

describe('schedule reopening (Req 82)', () => {
  let scene;
  const action = (user, draft, name, body) => call(user).post(`/api/advising-drafts/${draft.id}/${name}`, body);

  beforeEach(async () => {
    scene = await advisingScene.makeScene();
    await AdvisingDraft.updateOne({ _id: scene.draft._id }, { $set: { status: 'Processed', version: 1 } });
  });

  it('tells the student their schedule was reopened, and nobody else', async () => {
    const res = await action(scene.advisor, scene.draft, 'reopen', { reason: 'Correct the timetable.' });
    expect(res.status).toBe(200);

    expect(await notificationsOf(scene.student)).toMatchObject([
      { type: 'schedule', link: null, message: expect.stringContaining('Your Winter 2026/2027 schedule was reopened') },
    ]);
    for (const staff of [scene.advisor, scene.coordinator]) expect(await notificationsOf(staff)).toEqual([]);
  });

  it('sends nothing for a refused reopening or for saving a draft', async () => {
    expect((await action(scene.advisor, scene.draft, 'reopen', { reason: '' })).status).toBe(409);
    await AdvisingDraft.updateOne({ _id: scene.draft._id }, { $set: { status: 'Draft' } });
    expect((await action(scene.advisor, scene.draft, 'save')).status).toBe(200);
    expect(await Notification.countDocuments()).toBe(0);
  });

  it('reopens exactly as usual when the notification cannot be saved', async () => {
    const logged = breakNotifications();

    const res = await action(scene.coordinator, scene.draft, 'reopen', { reason: 'Correct the timetable.' });

    expect(res.status).toBe(200);
    expect(res.body.data.draft).toMatchObject({ id: scene.draft.id, status: 'Draft' });
    expect(res.body.data.draft.history.at(-1)).toMatchObject({ event: 'Reopened', note: 'Correct the timetable.' });
    expect((await User.findById(scene.student._id)).scheduleStatus).toBe('Draft');
    expect(logged).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------------------------------------
// Req 87, 91, 92, 102: extra-hours decisions, payments, deferred charges and refunds (Advising Students)
// ---------------------------------------------------------------------------------------------------------

describe('extra hours (Req 87, 91, 92, 102)', () => {
  let s;
  const extra = (user, action, body) => call(user).post(`/api/extra-hours/${s.row.id}/${action}`, body);
  const reverse = (user) => call(user).post(`/api/extra-hours-finance/${s.row.id}/reverse`, { reason: 'Course cancelled.' });
  const approve = () => extra(s.coordinator, 'decision', { decision: 'Approved', note: 'Eligibility and cost checked.' });
  const lastOf = async (user) => (await notificationsOf(user)).at(-1);

  beforeEach(async () => {
    const term = await AcademicTerm.create({
      season: 'Spring',
      academicYear: '2098/2099',
      termStart: '2099-02-01',
      termEnd: '2099-06-30',
      teachingStart: '2099-02-05',
      teachingEnd: '2099-06-20',
      advisingDeadline: '2099-02-04T23:59:00Z',
      swapDeadline: '2099-02-04T23:59:00Z',
    });
    const student = await createUser(ROLES.ADVISING_STUDENT);
    const advisor = await createUser(ROLES.ADVISOR);
    const coordinator = await createUser(ROLES.COORDINATOR);
    const otherStudent = await createUser(ROLES.ADVISING_STUDENT);
    // As in extraHours.test.js: a request with no advising schedule yet, so settling it changes no draft.
    const row = await ExtraHoursRequest.create({
      student: student._id,
      advisor: advisor._id,
      academicTerm: term._id,
      allowance: 4,
      baseHours: 4,
      graduatingWithinYear: false,
      courses: [
        { course: new mongoose.Types.ObjectId(), code: 'CSEN 202', name: 'Programming', hours: 1, repeated: true },
        { course: new mongoose.Types.ObjectId(), code: 'CSEN 301', name: 'Algorithms', hours: 2, repeated: false },
      ],
      history: [{ actor: advisor._id, event: 'Submitted' }],
    });
    s = { student, advisor, coordinator, otherStudent, row };
  });

  const nobodyElse = async () => {
    for (const user of [s.advisor, s.coordinator, s.otherStudent]) expect(await notificationsOf(user)).toEqual([]);
  };

  it("tells the student the Coordinator's approval, and nobody else", async () => {
    expect((await approve()).status).toBe(200);
    expect(await notificationsOf(s.student)).toMatchObject([
      {
        type: 'extra_hours',
        link: 'extra-hours',
        message: expect.stringMatching(/^The Spring 2098\/2099 extra-hours request for CSEN 202 and CSEN 301 \(3 credit hours\) was approved\./),
      },
    ]);
    await nobodyElse();
  });

  it('tells the student about a rejection', async () => {
    expect((await extra(s.coordinator, 'decision', { decision: 'Rejected', note: 'Not eligible.' })).status).toBe(200);
    expect(await lastOf(s.student)).toMatchObject({ type: 'extra_hours', message: expect.stringContaining('was rejected') });
    await nobodyElse();
  });

  it('tells the student their wallet payment went through', async () => {
    await approve();
    await extra(s.student, 'choice', { option: 'Pay Now' });
    await Wallet.create({ student: s.student._id, balance: 5000 });

    expect((await extra(s.student, 'pay-wallet')).status).toBe(200);
    expect(await lastOf(s.student)).toMatchObject({
      type: 'payment',
      link: 'extra-hours',
      message: 'Payment received: EGP 2,600 for extra hours (CSEN 202 and CSEN 301), paid from your wallet. The extra hours are now active.',
    });
    await nobodyElse();
  });

  it('tells the student their gateway payment went through', async () => {
    await approve();
    await extra(s.student, 'choice', { option: 'Pay Now' });
    gateway.create.mockResolvedValue({ id: 'cs_test_req117', url: 'https://checkout.stripe.com/c/pay/req117' });
    expect((await extra(s.student, 'checkout')).status).toBe(200);
    gateway.retrieve.mockResolvedValue({
      id: 'cs_test_req117',
      payment_intent: 'pi_test_req117',
      livemode: false,
      payment_status: 'paid',
      amount_total: 260000,
      currency: 'egp',
      metadata: { request: s.row.id, student: s.student.id },
    });

    expect((await extra(s.student, 'confirm-gateway')).status).toBe(200);
    expect(await lastOf(s.student)).toMatchObject({ type: 'payment', message: expect.stringContaining('paid through the payment gateway') });
  });

  it('tells the student the amount was deferred to their next installment', async () => {
    await approve();
    await UniversityInstallment.create({ student: s.student._id, reference: 'NEXT-117', dueDate: new Date(Date.now() + 86400000) });

    expect((await extra(s.student, 'choice', { option: 'Next Installment' })).status).toBe(200);
    expect(await lastOf(s.student)).toMatchObject({
      type: 'payment',
      message: 'EGP 2,600 for extra hours (CSEN 202 and CSEN 301) will be added to your next university installment. The extra hours are now active.',
    });
    await nobodyElse();
  });

  it('tells the student about a refund to their wallet', async () => {
    await approve();
    await extra(s.student, 'choice', { option: 'Pay Now' });
    await Wallet.create({ student: s.student._id, balance: 2600 });
    await extra(s.student, 'pay-wallet');

    expect((await reverse(s.coordinator)).status).toBe(200);
    expect(await lastOf(s.student)).toMatchObject({
      type: 'payment',
      link: 'wallet',
      message: expect.stringMatching(/^EGP 2,600 for extra hours \(CSEN 202 and CSEN 301\) was refunded to your wallet\./),
    });
    await nobodyElse();
  });

  it('tells the student about a cancelled deferred charge', async () => {
    await approve();
    await UniversityInstallment.create({ student: s.student._id, reference: 'NEXT-117', dueDate: new Date(Date.now() + 86400000) });
    await extra(s.student, 'choice', { option: 'Next Installment' });
    const admin = await createUser(ROLES.ADMINISTRATOR);

    expect((await reverse(admin)).status).toBe(200);
    expect(await lastOf(s.student)).toMatchObject({
      type: 'payment',
      link: 'extra-hours',
      message: expect.stringContaining('The deferred charge of EGP 2,600 for extra hours (CSEN 202 and CSEN 301) was cancelled'),
    });
    expect(await notificationsOf(admin)).toEqual([]);
  });

  it('sends nothing for a refused decision or payment', async () => {
    expect((await extra(s.coordinator, 'decision', { decision: 'Approved', note: ' ' })).status).toBe(400);
    await approve();
    await extra(s.student, 'choice', { option: 'Pay Now' });
    expect((await extra(s.student, 'pay-wallet')).status).toBe(409); // no wallet balance
    expect((await notificationsOf(s.student)).map((n) => n.type)).toEqual(['extra_hours']);
  });

  it('decides, pays and refunds exactly as usual when notifications cannot be saved', async () => {
    const logged = breakNotifications();

    const decided = await approve();
    expect(decided.status).toBe(200);
    expect(decided.body.data.request).toMatchObject({ decision: 'Approved', settlementStatus: 'Awaiting Payment Choice' });

    await extra(s.student, 'choice', { option: 'Pay Now' });
    await Wallet.create({ student: s.student._id, balance: 2600 });
    const paid = await extra(s.student, 'pay-wallet');
    expect(paid.status).toBe(200);
    expect(paid.body.data.request).toMatchObject({ settlementStatus: 'Paid', activated: true });

    const reversed = await reverse(s.coordinator);
    expect(reversed.status).toBe(200);
    expect(reversed.body.data).toEqual({ request: s.row.id, reversed: true });
    expect((await Wallet.findOne({ student: s.student._id })).balance).toBe(2600);

    expect(logged).toHaveBeenCalled();
    expect(await Notification.countDocuments()).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------------------------
// Req 109: exit-exam decisions (Advising Students)
// ---------------------------------------------------------------------------------------------------------

describe('exit-exam decisions (Req 109)', () => {
  let s;
  const decide = (requestId, body) => call(s.coordinator).patch(`/api/exit-exam-requests/${requestId}/decision`, body);

  beforeEach(async () => {
    const advisor = await createUser(ROLES.ADVISOR, { isAdvisorInSystem: true });
    const coordinator = await createUser(ROLES.COORDINATOR);
    const student = await createUser(ROLES.ADVISING_STUDENT, { currentSemester: 8, advisor: advisor._id });
    const otherStudent = await createUser(ROLES.ADVISING_STUDENT);
    const term = await AcademicTerm.create({
      season: 'Winter',
      academicYear: '2024/2025',
      termStart: '2024-10-01',
      termEnd: '2024-10-28',
      teachingStart: '2024-10-02',
      teachingEnd: '2024-10-27',
      advisingDeadline: '2024-10-02T10:00:00.000Z',
      swapDeadline: '2024-10-03T10:00:00.000Z',
    });
    const failed = await Course.create({
      code: 'CSEN 801',
      name: 'Course CSEN 801',
      creditHours: 4,
      type: 'core',
      majors: [{ major: 'CS', semester: 8 }],
      seasons: ['Winter'],
    });
    await StudentCourseRecord.create({ student: student._id, course: failed._id, academicTerm: term._id, status: 'failed', grade: 'F' });
    const created = await call(advisor).post(`/api/exit-exam-requests/students/${student.id}`, {
      courseId: failed.id,
      reason: 'CSEN 801 is only offered in Winter and the student graduates after Spring.',
    });
    expect(created.status).toBe(201);
    // Req 120 notifies Coordinators on exit-exam creation; clear setup notifications so Req 109 tests isolate the decision.
    await Notification.deleteMany({});
    s = { advisor, coordinator, student, otherStudent, requestId: created.body.data.request.id };
  });

  it('tells the student about an approval, and nobody else', async () => {
    expect((await decide(s.requestId, { decision: 'approve', note: 'Not offered before graduation.' })).status).toBe(200);
    expect(await notificationsOf(s.student)).toMatchObject([
      { type: 'exit_exam', link: 'my-exit-exam', message: expect.stringContaining('The exit-exam request for CSEN 801 was approved') },
    ]);
    for (const user of [s.advisor, s.coordinator, s.otherStudent]) expect(await notificationsOf(user)).toEqual([]);
  });

  it('tells the student about a rejection', async () => {
    expect((await decide(s.requestId, { decision: 'reject', note: 'Offered next Winter.' })).status).toBe(200);
    expect(await notificationsOf(s.student)).toMatchObject([
      { type: 'exit_exam', message: expect.stringContaining('The exit-exam request for CSEN 801 was rejected') },
    ]);
  });

  it('sends nothing for a refused decision', async () => {
    expect((await decide(s.requestId, { decision: 'maybe', note: 'x' })).status).toBe(400);
    expect(await Notification.countDocuments()).toBe(0);
  });

  it('decides exactly as usual when the notification cannot be saved', async () => {
    const logged = breakNotifications();

    const res = await decide(s.requestId, { decision: 'approve', note: 'Not offered before graduation.' });

    expect(res.status).toBe(200);
    expect(res.body.data.request).toMatchObject({ id: s.requestId, status: 'approved', response: { note: 'Not offered before graduation.' } });
    expect(logged).toHaveBeenCalled();
  });
});
