const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv();

const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../app');
const User = require('../models/User');
const Course = require('../models/Course');
const AcademicTerm = require('../models/AcademicTerm');
const AdvisingDraft = require('../models/AdvisingDraft');
const ScheduleTemplate = require('../models/ScheduleTemplate');
const ScheduleAssignment = require('../models/ScheduleAssignment');
const SwapRequest = require('../models/SwapRequest');
const SlotChangeRequest = require('../models/SlotChangeRequest');
const ExtraHoursRequest = require('../models/ExtraHoursRequest');
const MandatoryCourseRemovalRequest = require('../models/MandatoryCourseRemovalRequest');
const ExitExamRequest = require('../models/ExitExamRequest');
const GraduationPlan = require('../models/GraduationPlan');
const { defaultTerm } = require('../services/pendingWorkService');
const { ROLES } = require('../constants/roles');
const { signToken } = require('../services/tokenService');

// Req 122 only reads these records, so the requests are inserted straight into their collections: each test sets
// up exactly the state a completed action would have left, without replaying the whole workflow that creates it.
const insert = async (Model, doc) => {
  const now = new Date();
  const { insertedId } = await Model.collection.insertOne({ createdAt: now, updatedAt: now, ...doc });
  return insertedId;
};

const PASSWORD = 'Correct-Horse-1';
const auth = (req, user) => req.set('Authorization', `Bearer ${signToken(user)}`);
const getDashboard = (user, query = '') => auth(request(app).get(`/api/pending-work${query}`), user);

const DAY = 86400000;
const createTerm = (season, academicYear, startOffsetDays, { swapDeadlineDays = 20 } = {}) => {
  const start = new Date(Date.now() + startOffsetDays * DAY);
  return AcademicTerm.create({
    season,
    academicYear,
    termStart: start,
    termEnd: new Date(start.getTime() + 90 * DAY),
    teachingStart: new Date(start.getTime() + DAY),
    teachingEnd: new Date(start.getTime() + 89 * DAY),
    advisingDeadline: new Date(start.getTime() + 30 * DAY),
    swapDeadline: new Date(Date.now() + swapDeadlineDays * DAY),
  });
};

let scene;
const makeScene = async () => {
  const advisor = await User.create({ fullName: 'Dr. Salma', email: 'salma@guc.edu.eg', password: PASSWORD, role: ROLES.ADVISOR, isAdvisorInSystem: true });
  const coordinator = await User.create({ fullName: 'Coord', email: 'coord@guc.edu.eg', password: PASSWORD, role: ROLES.COORDINATOR });
  const admin = await User.create({ fullName: 'Admin', email: 'admin@guc.edu.eg', password: PASSWORD, role: ROLES.ADMINISTRATOR });
  const advisingStudent = (studentId, fullName) => User.create({
    fullName, studentId, email: `${studentId}@student.guc.edu.eg`, password: PASSWORD, role: ROLES.ADVISING_STUDENT,
    major: 'CS', currentSemester: 5, advisor: advisor._id,
  });
  const normalStudent = (studentId, fullName) => User.create({
    fullName, studentId, email: `${studentId}@student.guc.edu.eg`, password: PASSWORD, role: ROLES.NORMAL_STUDENT, major: 'CS',
  });
  const term = await createTerm('Winter', '2026/2027', -10);
  const course = await Course.create({ code: 'CSEN 501', name: 'Databases', creditHours: 4, type: 'core', majors: [{ major: 'CS', semester: 5 }], seasons: ['Winter'] });
  return {
    advisor, coordinator, admin, term, course,
    normal: await normalStudent('61-0001', 'Nour Normal'),
    advising: await advisingStudent('61-0002', 'Adam Advising'),
    advisingStudent, normalStudent,
  };
};

const rowOf = (res, studentId) => res.body.data.students.find((s) => s.studentId === studentId);

beforeAll(connect);
beforeEach(async () => {
  await clear();
  scene = await makeScene();
});
afterAll(async () => {
  await clear();
  await disconnect();
});

describe('Req 122 — who can see the dashboard', () => {
  it('lets a Coordinator open it', async () => {
    const res = await getDashboard(scene.coordinator);
    expect(res.status).toBe(200);
    expect(res.body.data.term.label).toBe('Winter 2026/2027');
  });

  it.each([['Advisor', 'advisor'], ['Administrator', 'admin'], ['Normal Student', 'normal'], ['Advising Student', 'advising']])(
    'refuses a %s',
    async (_label, who) => {
      const res = await getDashboard(scene[who]);
      expect(res.status).toBe(403);
    },
  );

  it('refuses a request without a login', async () => {
    const res = await request(app).get('/api/pending-work');
    expect(res.status).toBe(401);
  });

  it('has no route to change a status', async () => {
    const res = await auth(request(app).patch('/api/pending-work'), scene.coordinator).send({ workflowStatus: 'Processed' });
    expect(res.status).toBe(404);
  });
});

describe('Req 122 — every student, with type and Advisor', () => {
  it('lists normal and advising students with their type and Advisor', async () => {
    const res = await getDashboard(scene.coordinator);
    expect(res.body.data.students).toHaveLength(2);
    expect(rowOf(res, '61-0001')).toMatchObject({ studentType: 'Normal Student', advisor: null });
    expect(rowOf(res, '61-0002')).toMatchObject({
      studentType: 'Advising Student',
      advisor: { fullName: 'Dr. Salma', email: 'salma@guc.edu.eg' },
    });
  });

  it('leaves out staff and inactive students', async () => {
    await User.updateOne({ _id: scene.normal._id }, { isActive: false });
    const res = await getDashboard(scene.coordinator);
    expect(res.body.data.students.map((s) => s.studentId)).toEqual(['61-0002']);
  });
});

describe('Req 122 — advising students: status and blocking step derived from records', () => {
  it('shows Not started, waiting on the Advisor, when there is no draft', async () => {
    const res = await getDashboard(scene.coordinator);
    expect(rowOf(res, '61-0002')).toMatchObject({ workflowStatus: 'Not started', waitingOn: 'Advisor', requests: [] });
  });

  it('ignores a status typed onto the student record', async () => {
    await User.updateOne({ _id: scene.advising._id }, { scheduleStatus: 'Processed', blockingStep: '' });
    const res = await getDashboard(scene.coordinator);
    expect(rowOf(res, '61-0002').workflowStatus).toBe('Not started');
  });

  it.each([
    ['Draft', 'Draft', 'Advisor'],
    ['Ready for Student Review', 'Ready for student review', 'Advisor or Coordinator'],
    ['Processed', 'Processed', null],
  ])('a %s schedule shows %s', async (status, label, waitingOn) => {
    await AdvisingDraft.create({ student: scene.advising._id, academicTerm: scene.term._id, status, version: status === 'Processed' ? 1 : 0 });
    const res = await getDashboard(scene.coordinator);
    expect(rowOf(res, '61-0002')).toMatchObject({ workflowStatus: label, waitingOn });
  });

  it('a pending extra-hours request waits on the Coordinator', async () => {
    await AdvisingDraft.create({ student: scene.advising._id, academicTerm: scene.term._id });
    await insert(ExtraHoursRequest, {
      student: scene.advising._id, advisor: scene.advisor._id, academicTerm: scene.term._id,
      courses: [{ course: scene.course._id, code: 'CSEN 501', name: 'Databases', hours: 4, repeated: false }],
      decision: 'Pending', settlementStatus: 'Not Applicable',
    });
    const row = rowOf(await getDashboard(scene.coordinator), '61-0002');
    expect(row).toMatchObject({ workflowStatus: 'Extra hours pending approval', waitingOn: 'Coordinator' });
    expect(row.requests).toEqual([expect.objectContaining({ type: 'Extra hours', waitingOn: 'Coordinator', summary: expect.stringContaining('4 extra credit hour(s) (CSEN 501)') })]);
  });

  it('an approved, unpaid extra-hours request waits on the student', async () => {
    await AdvisingDraft.create({ student: scene.advising._id, academicTerm: scene.term._id });
    await insert(ExtraHoursRequest, {
      student: scene.advising._id, advisor: scene.advisor._id, academicTerm: scene.term._id,
      courses: [], decision: 'Approved', settlementStatus: 'Awaiting Payment Choice',
    });
    const row = rowOf(await getDashboard(scene.coordinator), '61-0002');
    expect(row).toMatchObject({ workflowStatus: 'Awaiting settlement', waitingOn: 'Student' });
    expect(row.requests[0]).toMatchObject({ type: 'Extra-hours payment', status: 'Awaiting Payment Choice' });
  });

  it('settled or rejected extra hours are not awaiting action', async () => {
    await AdvisingDraft.create({ student: scene.advising._id, academicTerm: scene.term._id });
    for (const [decision, settlementStatus] of [['Approved', 'Paid'], ['Rejected', 'Not Applicable'], ['Approved', 'Deferred to Next Installment']]) {
      await insert(ExtraHoursRequest, { student: scene.advising._id, advisor: scene.advisor._id, academicTerm: scene.term._id, courses: [], decision, settlementStatus });
    }
    const row = rowOf(await getDashboard(scene.coordinator), '61-0002');
    expect(row).toMatchObject({ workflowStatus: 'Draft', requests: [] });
  });

  it('a pending slot-change request on a review-ready schedule waits on the Advisor or Coordinator', async () => {
    const draft = await AdvisingDraft.create({ student: scene.advising._id, academicTerm: scene.term._id, status: 'Ready for Student Review' });
    await insert(SlotChangeRequest, {
      student: scene.advising._id, draft: draft._id, academicTerm: scene.term._id, course: scene.course._id,
      offering: new mongoose.Types.ObjectId(), componentType: 'Lab', status: 'Pending',
    });
    const row = rowOf(await getDashboard(scene.coordinator), '61-0002');
    expect(row).toMatchObject({ workflowStatus: 'Change request pending', waitingOn: 'Advisor or Coordinator' });
    expect(row.requests[0]).toMatchObject({ type: 'Slot change', summary: expect.stringContaining('CSEN 501 Lab') });
  });

  it('lists pending removal, exit-exam and graduation-plan requests', async () => {
    await AdvisingDraft.create({ student: scene.advising._id, academicTerm: scene.term._id });
    await insert(MandatoryCourseRemovalRequest, { student: scene.advising._id, course: scene.course._id, advisor: scene.advisor._id, reason: 'x', status: 'pending' });
    await insert(ExitExamRequest, { student: scene.advising._id, course: scene.course._id, requestedBy: scene.advisor._id, reason: 'x', status: 'pending' });
    await insert(GraduationPlan, { student: scene.advising._id, createdBy: scene.advisor._id, status: 'submitted', submittedAt: new Date(), terms: [] });
    // Decided ones are not awaiting anyone.
    await insert(ExitExamRequest, { student: scene.advising._id, course: scene.course._id, requestedBy: scene.advisor._id, reason: 'x', status: 'rejected' });

    const row = rowOf(await getDashboard(scene.coordinator), '61-0002');
    expect(row.requests.map((r) => r.type).sort()).toEqual(['Exit exam', 'Graduation plan', 'Mandatory-course removal']);
    expect(row.requests.every((r) => r.waitingOn === 'Coordinator')).toBe(true);
    expect(row).toMatchObject({ workflowStatus: 'Removal pending approval', waitingOn: 'Coordinator' });
  });

  it('only counts the chosen term for drafts and extra hours', async () => {
    const other = await createTerm('Spring', '2026/2027', 120);
    await AdvisingDraft.create({ student: scene.advising._id, academicTerm: other._id, status: 'Processed' });
    expect(rowOf(await getDashboard(scene.coordinator), '61-0002').workflowStatus).toBe('Not started');
    expect(rowOf(await getDashboard(scene.coordinator, `?term=${other._id}`), '61-0002').workflowStatus).toBe('Processed');
  });
});

describe('Req 122 — normal students: groups and swaps', () => {
  const assign = async (student, studyGroup) => {
    const template = await ScheduleTemplate.create({ academicTerm: scene.term._id, major: 'CS', semester: 3, studyGroup, published: true });
    await ScheduleAssignment.create({ student: student._id, academicTerm: scene.term._id, template: template._id });
    return template;
  };

  it('shows a student without a group as blocked', async () => {
    const row = rowOf(await getDashboard(scene.coordinator), '61-0001');
    expect(row).toMatchObject({ workflowStatus: 'No group assigned', waitingOn: 'Administrator' });
  });

  it('shows an assigned student with nothing pending', async () => {
    await assign(scene.normal, 'G2');
    const row = rowOf(await getDashboard(scene.coordinator), '61-0001');
    expect(row).toMatchObject({ workflowStatus: 'Schedule assigned', group: 'G2', waitingOn: null, requests: [] });
  });

  it('shows an open swap as awaiting another student', async () => {
    const template = await assign(scene.normal, 'G2');
    await insert(SwapRequest, { requester: scene.normal._id, academicTerm: scene.term._id, currentTemplate: template._id, desiredTemplates: [], status: 'Open' });
    const row = rowOf(await getDashboard(scene.coordinator), '61-0001');
    expect(row).toMatchObject({ workflowStatus: 'Swap request open', waitingOn: 'Another student', swaps: { open: 1, completed: 0 } });
    expect(row.requests[0]).toMatchObject({ type: 'Group swap', status: 'Open', summary: expect.stringContaining('G2') });
  });

  it('does not count an open swap whose deadline has passed', async () => {
    await AcademicTerm.updateOne({ _id: scene.term._id }, { swapDeadline: new Date(Date.now() - DAY) });
    const template = await assign(scene.normal, 'G2');
    await insert(SwapRequest, { requester: scene.normal._id, academicTerm: scene.term._id, currentTemplate: template._id, desiredTemplates: [], status: 'Open' });
    const row = rowOf(await getDashboard(scene.coordinator), '61-0001');
    expect(row).toMatchObject({ workflowStatus: 'Schedule assigned', requests: [] });
  });

  it('shows completed swaps for both students in them', async () => {
    const other = await scene.normalStudent('61-0003', 'Omar Other');
    const template = await assign(scene.normal, 'G2');
    await assign(other, 'G3');
    await insert(SwapRequest, {
      requester: scene.normal._id, completedBy: other._id, academicTerm: scene.term._id, currentTemplate: template._id,
      desiredTemplates: [], status: 'Completed', completedAt: new Date(),
    });
    const res = await getDashboard(scene.coordinator);
    expect(rowOf(res, '61-0001')).toMatchObject({ workflowStatus: 'Swap completed', swaps: { open: 0, completed: 1 } });
    expect(rowOf(res, '61-0003')).toMatchObject({ workflowStatus: 'Swap completed', swaps: { open: 0, completed: 1 } });
  });
});

describe('Req 122 — choosing the term', () => {
  it('opens on the running term and lists every term', async () => {
    await createTerm('Spring', '2026/2027', 120);
    const res = await getDashboard(scene.coordinator);
    expect(res.body.data.term.label).toBe('Winter 2026/2027');
    expect(res.body.data.terms.map((t) => t.label)).toEqual(['Spring 2026/2027', 'Winter 2026/2027']);
  });

  it('rejects an invalid or unknown term', async () => {
    expect((await getDashboard(scene.coordinator, '?term=abc')).status).toBe(400);
    expect((await getDashboard(scene.coordinator, `?term=${new mongoose.Types.ObjectId()}`)).status).toBe(404);
  });

  it('between terms, opens on the next term; with none ahead, on the latest', () => {
    const now = new Date('2026-06-01');
    const t = (start, end) => ({ termStart: new Date(start), termEnd: new Date(end) });
    const muchLater = t('2027-02-01', '2027-06-30');
    const next = t('2026-09-01', '2026-12-31');
    const past = t('2026-02-01', '2026-05-30');
    const older = t('2025-09-01', '2026-01-15');
    expect(defaultTerm([muchLater, next, past], now)).toBe(next);
    expect(defaultTerm([past, older], now)).toBe(past);
    expect(defaultTerm([], now)).toBeNull();
  });
});
