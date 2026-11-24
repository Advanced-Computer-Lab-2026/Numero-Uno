// Req 46, 47, and 48: Advisor / Coordinator open slot-change request details, compare current slot with
// alternatives (remaining seats & timetable clashes), and atomically approve or reject with optional note.
const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv();

const request = require('supertest');
const app = require('../app');
const User = require('../models/User');
const AcademicTerm = require('../models/AcademicTerm');
const Course = require('../models/Course');
const CourseOffering = require('../models/CourseOffering');
const AdvisingDraft = require('../models/AdvisingDraft');
const SlotChangeRequest = require('../models/SlotChangeRequest');
const Notification = require('../models/Notification');
const { ROLES } = require('../constants/roles');
const { signToken } = require('../services/tokenService');

const PASSWORD = 'Correct-Horse-1';

const as = (user) => {
  const auth = (req) => req.set('Authorization', `Bearer ${signToken(user)}`);
  return {
    get: (path) => auth(request(app).get(path)),
    patch: (path, body) => auth(request(app).patch(path)).send(body ?? {}),
  };
};

let seq = 0;
const createUser = (role, overrides = {}) => {
  seq += 1;
  const student = role === ROLES.NORMAL_STUDENT || role === ROLES.ADVISING_STUDENT;
  return User.create({
    fullName: `Review48 ${role} ${seq}`,
    email: `review48_${seq}@${student ? 'student.' : ''}guc.edu.eg`,
    password: PASSWORD,
    role,
    ...(role === ROLES.ADVISOR && { isAdvisorInSystem: true }),
    ...(student && {
      studentId: `61-${String(4600 + seq)}`,
      major: 'CS',
      currentSemester: 5,
      academicStanding: 'Good Standing',
      gpa: 2.1,
    }),
    ...overrides,
  });
};

const snap = (slot) => ({
  slotId: slot._id,
  groupNumber: slot.groupNumber,
  day: slot.day,
  startTime: slot.startTime,
  endTime: slot.endTime,
  room: slot.room,
});

async function makeScene({ lastSeat = true } = {}) {
  const advisor = await createUser(ROLES.ADVISOR, { fullName: 'Dr. Nadia Farouk' });
  const otherAdvisor = await createUser(ROLES.ADVISOR, { fullName: 'Dr. Other Advisor' });
  const coordinator = await createUser(ROLES.COORDINATOR, { fullName: 'Dr. Tarek Zaki' });
  const admin = await createUser(ROLES.ADMINISTRATOR);

  const student = await createUser(ROLES.ADVISING_STUDENT, {
    fullName: 'Mariam Review',
    studentId: '61-4601',
    advisor: advisor._id,
    scheduleStatus: 'Change Request Pending',
    blockingStep: 'Advisor review',
    pendingRequestType: 'Slot change',
  });
  const student2 = await createUser(ROLES.ADVISING_STUDENT, {
    fullName: 'Omar Racer',
    studentId: '61-4602',
    advisor: advisor._id,
    scheduleStatus: 'Change Request Pending',
    blockingStep: 'Advisor review',
    pendingRequestType: 'Slot change',
  });

  const term = await AcademicTerm.create({
    season: 'Winter',
    academicYear: '2030/2031',
    termStart: '2030-09-01',
    termEnd: '2031-01-31',
    teachingStart: '2030-09-10',
    teachingEnd: '2031-01-15',
    advisingDeadline: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
    swapDeadline: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
  });

  const csen = await Course.create({ code: 'CSEN 401', name: 'Data Structures', creditHours: 4, type: 'core', majors: [{ major: 'CS', semester: 5 }], seasons: ['Winter'] });
  const math = await Course.create({ code: 'MATH 402', name: 'Elective Math', creditHours: 2, type: 'elective', majors: [{ major: 'CS', semester: 5 }], seasons: ['Winter'] });

  const csenOffering = await CourseOffering.create({
    course: csen._id,
    academicTerm: term._id,
    eligibleGroups: [{ major: 'CS', semester: 5 }],
    published: true,
    slots: [
      { type: 'lecture', groupNumber: 1, day: 'Sunday', startTime: '08:30', endTime: '10:00', room: 'H13', maxCapacity: 80, assignedStudentCount: 5 },
      { type: 'tutorial', groupNumber: 1, day: 'Monday', startTime: '10:15', endTime: '11:45', room: 'C7.201', maxCapacity: 30, assignedStudentCount: 5 },
      { type: 'tutorial', groupNumber: 2, day: 'Wednesday', startTime: '13:45', endTime: '15:15', room: 'C7.202', maxCapacity: 30, assignedStudentCount: lastSeat ? 29 : 10 },
      { type: 'tutorial', groupNumber: 3, day: 'Tuesday', startTime: '12:00', endTime: '13:30', room: 'C7.203', maxCapacity: 30, assignedStudentCount: 10 },
      { type: 'tutorial', groupNumber: 4, day: 'Thursday', startTime: '10:15', endTime: '11:45', room: 'C7.204', maxCapacity: 30, assignedStudentCount: 30 },
    ],
  });
  const mathOffering = await CourseOffering.create({
    course: math._id,
    academicTerm: term._id,
    eligibleGroups: [{ major: 'CS', semester: 5 }],
    published: true,
    slots: [
      { type: 'tutorial', groupNumber: 2, day: 'Tuesday', startTime: '12:00', endTime: '13:30', room: 'C2.204', maxCapacity: 30, assignedStudentCount: 6 },
    ],
  });

  const [lec1, tutCurrent, tutAvailable, tutClash, tutFull] = csenOffering.slots;
  const [mathTut] = mathOffering.slots;

  const draft = await AdvisingDraft.create({
    student: student._id,
    academicTerm: term._id,
    status: 'Ready for Student Review',
    courses: [
      { course: csen._id, offering: csenOffering._id, slots: [lec1._id, tutCurrent._id] },
      { course: math._id, offering: mathOffering._id, slots: [mathTut._id] },
    ],
  });
  const draft2 = await AdvisingDraft.create({
    student: student2._id,
    academicTerm: term._id,
    status: 'Ready for Student Review',
    courses: [{ course: csen._id, offering: csenOffering._id, slots: [lec1._id, tutCurrent._id] }],
  });

  const req1 = await SlotChangeRequest.create({
    student: student._id,
    draft: draft._id,
    academicTerm: term._id,
    course: csen._id,
    offering: csenOffering._id,
    componentType: 'tutorial',
    currentSlot: snap(tutCurrent),
    note: 'Prefer Wednesday afternoon.',
    status: 'Pending',
  });
  const req2 = await SlotChangeRequest.create({
    student: student2._id,
    draft: draft2._id,
    academicTerm: term._id,
    course: csen._id,
    offering: csenOffering._id,
    componentType: 'tutorial',
    currentSlot: snap(tutCurrent),
    status: 'Pending',
  });

  return {
    advisor, otherAdvisor, coordinator, admin, student, student2, term, csen, math,
    csenOffering, mathOffering, lec1, tutCurrent, tutAvailable, tutClash, tutFull, mathTut,
    draft, draft2, req1, req2,
  };
}

beforeAll(connect);
beforeEach(clear);
afterAll(async () => {
  await clear();
  await disconnect();
});

describe('Req 46 & 47: open details and compare current slot with alternatives, seats & clashes', () => {
  it('returns current slot seats, available/full/clashing alternatives, and enforces Advisor vs Coordinator access', async () => {
    const s = await makeScene();

    const res = await as(s.advisor).get(`/api/slot-change-requests/${s.req1.id}`);
    expect(res.status).toBe(200);
    expect(res.body.data.canDecide).toBe(true);
    expect(res.body.data.currentSlot).toMatchObject({
      groupNumber: 1,
      assignedStudentCount: 5,
      maxCapacity: 30,
      remainingCapacity: 25,
    });
    expect(res.body.data.alternatives).toMatchObject([
      { groupNumber: 2, remainingCapacity: 1, full: false, clash: null, selectable: true },
      { groupNumber: 3, remainingCapacity: 20, full: false, clash: expect.stringContaining('MATH 402'), selectable: false },
      { groupNumber: 4, remainingCapacity: 0, full: true, clash: null, selectable: false },
    ]);

    // Coordinator can open any student's request; another Advisor cannot (404); Student/Admin get 403.
    expect((await as(s.coordinator).get(`/api/slot-change-requests/${s.req1.id}`)).status).toBe(200);
    expect((await as(s.otherAdvisor).get(`/api/slot-change-requests/${s.req1.id}`)).status).toBe(404);
    expect((await as(s.student).get(`/api/slot-change-requests/${s.req1.id}`)).status).toBe(403);
    expect((await as(s.admin).get(`/api/slot-change-requests/${s.req1.id}`)).status).toBe(403);
    expect((await request(app).get(`/api/slot-change-requests/${s.req1.id}`)).status).toBe(401);
  });
});

describe('Req 48: approve or reject with atomic capacity update, clash revalidation, and workflow state', () => {
  it('approves with replacement slot & optional note, updates schedule & both slot capacities atomically, keeps draft Ready for Student Review, and notifies student', async () => {
    const s = await makeScene();

    const res = await as(s.advisor).patch(`/api/slot-change-requests/${s.req1.id}/decision`, {
      decision: 'approve',
      replacementSlotId: s.tutAvailable.id,
      note: 'Approved for Wednesday tutorial.',
    });
    expect(res.status).toBe(200);
    expect(res.body.data.request).toMatchObject({
      status: 'Approved',
      replacementSlot: { groupNumber: 2, day: 'Wednesday' },
      response: { note: 'Approved for Wednesday tutorial.', respondedBy: { fullName: 'Dr. Nadia Farouk' } },
    });
    expect(res.body.data.canDecide).toBe(false);

    // Offering seat counts updated atomically: old slot 5 -> 4, replacement slot 29 -> 30.
    const refreshedOffering = await CourseOffering.findById(s.csenOffering._id);
    expect(refreshedOffering.slots.id(s.tutCurrent._id).assignedStudentCount).toBe(4);
    expect(refreshedOffering.slots.id(s.tutAvailable._id).assignedStudentCount).toBe(30);

    // Draft updated to the new slot while remaining Ready for Student Review (not Processed).
    const refreshedDraft = await AdvisingDraft.findById(s.draft._id);
    expect(refreshedDraft.status).toBe('Ready for Student Review');
    const csenEntry = refreshedDraft.courses.find((e) => String(e.offering) === s.csenOffering.id);
    expect(csenEntry.slots.map(String)).toContain(s.tutAvailable.id);
    expect(csenEntry.slots.map(String)).not.toContain(s.tutCurrent.id);

    // No other Pending request remains for student -> scheduleStatus returns to Ready for Student Review.
    const refreshedStudent = await User.findById(s.student._id);
    expect(refreshedStudent.scheduleStatus).toBe('Ready for Student Review');
    expect(refreshedStudent.pendingRequestType).toBeUndefined();

    // Student receives in-app notification linking to slot-change-requests.
    const notes = await Notification.find({ recipient: s.student._id, type: 'slot_change' });
    expect(notes).toHaveLength(1);
    expect(notes[0].link).toBe('slot-change-requests');
    expect(notes[0].message).toContain('approved');
  });

  it('prevents assigning the same final seat twice under concurrent approvals', async () => {
    const s = await makeScene({ lastSeat: true }); // tutAvailable has 29/30 (1 final seat left)

    const [first, second] = await Promise.all([
      as(s.advisor).patch(`/api/slot-change-requests/${s.req1.id}/decision`, {
        decision: 'approve',
        replacementSlotId: s.tutAvailable.id,
      }),
      as(s.coordinator).patch(`/api/slot-change-requests/${s.req2.id}/decision`, {
        decision: 'approve',
        replacementSlotId: s.tutAvailable.id,
      }),
    ]);

    expect([first.status, second.status].sort()).toEqual([200, 409]);

    const refreshedOffering = await CourseOffering.findById(s.csenOffering._id);
    expect(refreshedOffering.slots.id(s.tutAvailable._id).assignedStudentCount).toBe(30); // never 31!
    expect(refreshedOffering.slots.id(s.tutCurrent._id).assignedStudentCount).toBe(4); // only 1 student moved out!

    const statuses = (await SlotChangeRequest.find({ _id: { $in: [s.req1._id, s.req2._id] } })).map((r) => r.status).sort();
    expect(statuses).toEqual(['Approved', 'Pending']);
  });

  it('keeps workflow status Change Request Pending while another request for the same student is still Pending', async () => {
    const s = await makeScene({ lastSeat: false });
    // Add a second Pending request (lecture) for the same student.
    await SlotChangeRequest.create({
      student: s.student._id,
      draft: s.draft._id,
      academicTerm: s.term._id,
      course: s.csen._id,
      offering: s.csenOffering._id,
      componentType: 'lecture',
      currentSlot: snap(s.lec1),
      status: 'Pending',
    });

    const res = await as(s.advisor).patch(`/api/slot-change-requests/${s.req1.id}/decision`, {
      decision: 'reject',
    });
    expect(res.status).toBe(200);
    const storedStudent = await User.findById(s.student._id);
    expect(storedStudent.scheduleStatus).toBe('Change Request Pending');
    expect(storedStudent.pendingRequestType).toBe('Slot change');
  });

  it('rejects without requiring a note or replacement slot and leaves schedule & capacities untouched', async () => {
    const s = await makeScene();

    const res = await as(s.coordinator).patch(`/api/slot-change-requests/${s.req1.id}/decision`, {
      decision: 'reject',
    });
    expect(res.status).toBe(200);
    expect(res.body.data.request.status).toBe('Rejected');
    expect(res.body.data.request.response.note).toBeNull();

    const refreshedOffering = await CourseOffering.findById(s.csenOffering._id);
    expect(refreshedOffering.slots.id(s.tutCurrent._id).assignedStudentCount).toBe(5);
    expect(refreshedOffering.slots.id(s.tutAvailable._id).assignedStudentCount).toBe(29);

    const refreshedStudent = await User.findById(s.student._id);
    expect(refreshedStudent.scheduleStatus).toBe('Ready for Student Review');

    // Deciding a second time is refused (409).
    const again = await as(s.coordinator).patch(`/api/slot-change-requests/${s.req1.id}/decision`, {
      decision: 'reject',
    });
    expect(again.status).toBe(409);
  });

  it('refuses approving a full slot, a clashing slot, the same slot, or missing replacementSlotId', async () => {
    const s = await makeScene();

    expect((await as(s.advisor).patch(`/api/slot-change-requests/${s.req1.id}/decision`, { decision: 'approve' })).status).toBe(400);
    expect((await as(s.advisor).patch(`/api/slot-change-requests/${s.req1.id}/decision`, { decision: 'approve', replacementSlotId: s.tutCurrent.id })).status).toBe(400);
    expect((await as(s.advisor).patch(`/api/slot-change-requests/${s.req1.id}/decision`, { decision: 'approve', replacementSlotId: s.lec1.id })).status).toBe(400);

    const clashRes = await as(s.advisor).patch(`/api/slot-change-requests/${s.req1.id}/decision`, {
      decision: 'approve',
      replacementSlotId: s.tutClash.id,
    });
    expect(clashRes.status).toBe(409);
    expect(clashRes.body.error).toMatch(/clashes with/i);

    const fullRes = await as(s.advisor).patch(`/api/slot-change-requests/${s.req1.id}/decision`, {
      decision: 'approve',
      replacementSlotId: s.tutFull.id,
    });
    expect(fullRes.status).toBe(409);
    expect(fullRes.body.error).toMatch(/0 seats left/i);

    // Capacities remain untouched after failed approvals.
    const refreshedOffering = await CourseOffering.findById(s.csenOffering._id);
    expect(refreshedOffering.slots.id(s.tutCurrent._id).assignedStudentCount).toBe(5);
    expect(refreshedOffering.slots.id(s.tutFull._id).assignedStudentCount).toBe(30);
  });
});
