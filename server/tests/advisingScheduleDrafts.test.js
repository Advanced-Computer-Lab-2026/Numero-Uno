const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv();

const request = require('supertest');
const app = require('../app');
const User = require('../models/User');
const Course = require('../models/Course');
const AcademicTerm = require('../models/AcademicTerm');
const CourseOffering = require('../models/CourseOffering');
const StudentCourseRecord = require('../models/StudentCourseRecord');
const SchedulingPreference = require('../models/SchedulingPreference');
// Both API contracts now persist to the settlement-aware canonical draft.
const AdvisingScheduleDraft = require('../models/AdvisingDraft');
const { ROLES } = require('../constants/roles');
const { signToken } = require('../services/tokenService');

const staff = (role = ROLES.COORDINATOR) => User.create({
  fullName: 'Staff User',
  email: role === ROLES.ADVISING_STUDENT ? 'advising.student@student.guc.edu.eg' : `${role}@guc.edu.eg`,
  password: 'Correct-Horse-1',
  role,
});
const tokenFor = (user) => signToken(user);
const auth = (user) => ({
  get: (path) => request(app).get(path).set('Authorization', `Bearer ${tokenFor(user)}`),
  post: (path) => request(app).post(path).set('Authorization', `Bearer ${tokenFor(user)}`),
  patch: (path) => request(app).patch(path).set('Authorization', `Bearer ${tokenFor(user)}`),
  put: (path) => request(app).put(path).set('Authorization', `Bearer ${tokenFor(user)}`),
  delete: (path) => request(app).delete(path).set('Authorization', `Bearer ${tokenFor(user)}`),
});

beforeAll(connect);
beforeEach(clear);
afterAll(async () => { await clear(); await disconnect(); });

describe('advising schedule draft requirements 62, 70, 71, 72 and 74', () => {
  it('creates a draft even without preferences and can reopen it later', async () => {
    const coordinator = await staff();
    const student = await staff(ROLES.ADVISING_STUDENT);
    const term = await AcademicTerm.create({ season: 'Winter', academicYear: '2026/2027', termStart: '2026-10-01', termEnd: '2027-01-31', teachingStart: '2026-10-05', teachingEnd: '2027-01-20', advisingDeadline: '2027-01-15T23:59:00Z', swapDeadline: '2027-01-15T23:59:00Z' });

    const created = await auth(coordinator).post('/api/advising-schedule-drafts').send({ studentId: student.id, academicTermId: term.id });
    expect(created.status).toBe(200);
    expect(created.body.data.draft).toMatchObject({ status: 'draft', preferences: null, entries: [], term: { id: term.id } });
    expect((await User.findById(student.id)).scheduleStatus).toBe('Draft');

    const reopened = await auth(coordinator).post('/api/advising-schedule-drafts').send({ studentId: student.id, academicTermId: term.id });
    expect(reopened.body.data.draft.id).toBe(created.body.data.draft.id);
    expect(await AdvisingScheduleDraft.countDocuments()).toBe(1);
  });

  it('shows the student preferences, filters eligible offerings, adds/removes a course and persists edits', async () => {
    const coordinator = await staff();
    const student = await User.create({ fullName: 'Advising Student', email: 'student@student.guc.edu.eg', password: 'Correct-Horse-1', role: ROLES.ADVISING_STUDENT, studentId: '58-1001', major: 'CS', currentSemester: 4 });
    const term = await AcademicTerm.create({ season: 'Winter', academicYear: '2026/2027', termStart: '2026-10-01', termEnd: '2027-01-31', teachingStart: '2026-10-05', teachingEnd: '2027-01-20', advisingDeadline: '2027-01-15T23:59:00Z', swapDeadline: '2027-01-15T23:59:00Z' });
    const prereq = await Course.create({ code: 'CSEN 101', name: 'Prerequisite', creditHours: 4, type: 'core', majors: [{ major: 'CS', semester: 1 }], seasons: ['Winter'] });
    const available = await Course.create({ code: 'CSEN 401', name: 'Available Course', creditHours: 4, type: 'core', majors: [{ major: 'CS', semester: 4 }], seasons: ['Winter'], prerequisites: [prereq._id] });
    const missingPrerequisite = await Course.create({ code: 'CSEN 103', name: 'Uncompleted Prerequisite', creditHours: 4, type: 'core', majors: [{ major: 'CS', semester: 2 }], seasons: ['Winter'] });
    const blocked = await Course.create({ code: 'CSEN 402', name: 'Blocked Course', creditHours: 4, type: 'core', majors: [{ major: 'CS', semester: 4 }], seasons: ['Winter'], prerequisites: [missingPrerequisite._id] });
    const outOfProgression = await Course.create({ code: 'CSEN 501', name: 'Later Course', creditHours: 4, type: 'core', majors: [{ major: 'CS', semester: 5 }], seasons: ['Winter'] });
    const makeOffering = (course) => CourseOffering.create({ course: course._id, academicTerm: term._id, eligibleGroups: [{ major: 'CS', semester: 4 }], published: true, slots: [{ type: 'lecture', groupNumber: 1, day: 'Saturday', startTime: '08:30', endTime: '10:00', room: 'A1', maxCapacity: 30 }] });
    const [availableOffering, blockedOffering, laterOffering] = await Promise.all([makeOffering(available), makeOffering(blocked), makeOffering(outOfProgression)]);
    await StudentCourseRecord.create({ student: student._id, course: prereq._id, academicTerm: term._id, status: 'completed' });
    await SchedulingPreference.create({ student: student._id, academicTerm: term._id, items: [{ type: 'preferred-day', priority: 1, day: 'Monday' }], note: 'Morning preferred' });

    const created = await auth(coordinator).post('/api/advising-schedule-drafts').send({ studentId: student.id, academicTermId: term.id });
    expect(created.status).toBe(200);
    const id = created.body.data.draft.id;
    expect(created.body.data.draft.preferences.items[0]).toMatchObject({ type: 'preferred-day', priority: 1, day: 'Monday' });

    const courses = await auth(coordinator).get(`/api/advising-schedule-drafts/${id}/eligible-courses`);
    expect(courses.body.data.courses.map((item) => item.id)).toEqual([availableOffering.id]);
    expect(courses.body.data.courses.map((item) => item.id)).not.toContain(blockedOffering.id);
    expect(courses.body.data.courses.map((item) => item.id)).not.toContain(laterOffering.id);

    const added = await auth(coordinator).post(`/api/advising-schedule-drafts/${id}/courses`).send({ offeringId: availableOffering.id });
    expect(added.body.data.draft.entries).toHaveLength(1);
    expect(added.body.data.draft.entries[0].mandatory).toBe(false);
    expect((await auth(coordinator).get(`/api/advising-schedule-drafts/${id}/eligible-courses`)).body.data.courses).toHaveLength(0);

    const saved = await auth(coordinator).patch(`/api/advising-schedule-drafts/${id}/save`).send({});
    const reloaded = await auth(coordinator).get(`/api/advising-schedule-drafts/${id}`);
    expect(saved.body.data.draft.entries).toHaveLength(1);
    expect(reloaded.body.data.draft.entries[0].offering.course.code).toBe('CSEN 401');

    const removed = await auth(coordinator).delete(`/api/advising-schedule-drafts/${id}/courses/${availableOffering.id}`);
    expect(removed.status).toBe(200);
    expect(removed.body.data.draft.entries).toHaveLength(0);
  });


  it('adds the Bachelor Project for an eligible student and records the selected season', async () => {
    const advisor = await staff(ROLES.ADVISOR);
    const student = await User.create({ fullName: 'Eligible Student', email: 'eligible@student.guc.edu.eg', password: 'Correct-Horse-1', role: ROLES.ADVISING_STUDENT, studentId: '58-2001', major: 'CS', currentSemester: 7 });
    const term = await AcademicTerm.create({ season: 'Winter', academicYear: '2026/2027', termStart: '2026-10-01', termEnd: '2027-01-31', teachingStart: '2026-10-05', teachingEnd: '2027-01-20', advisingDeadline: '2027-01-15T23:59:00Z', swapDeadline: '2027-01-15T23:59:00Z' });
    const completed = await Course.create({ code: 'CSEN 101', name: 'Completed Semester One', creditHours: 4, type: 'core', majors: [{ major: 'CS', semester: 1 }], seasons: ['Winter'] });
    await StudentCourseRecord.create({ student: student._id, course: completed._id, academicTerm: term._id, status: 'completed' });
    const created = await auth(advisor).post('/api/advising-schedule-drafts').send({ studentId: student.id, academicTermId: term.id });
    const id = created.body.data.draft.id;

    const added = await auth(advisor).put(`/api/advising-schedule-drafts/${id}/bachelor-project`).send({ season: 'Spring' });
    expect(added.status).toBe(200);
    expect(added.body.data.draft.bachelorProject).toMatchObject({ season: 'Spring' });

    const duplicate = await auth(advisor).put(`/api/advising-schedule-drafts/${id}/bachelor-project`).send({ season: 'Winter' });
    expect(duplicate.status).toBe(409);
  });

  it('does not allow an ineligible student to add the Bachelor Project', async () => {
    const advisor = await staff(ROLES.ADVISOR);
    const student = await User.create({ fullName: 'Ineligible Student', email: 'ineligible@student.guc.edu.eg', password: 'Correct-Horse-1', role: ROLES.ADVISING_STUDENT, studentId: '58-2002', major: 'CS', currentSemester: 7 });
    const term = await AcademicTerm.create({ season: 'Winter', academicYear: '2026/2027', termStart: '2026-10-01', termEnd: '2027-01-31', teachingStart: '2026-10-05', teachingEnd: '2027-01-20', advisingDeadline: '2027-01-15T23:59:00Z', swapDeadline: '2027-01-15T23:59:00Z' });
    const course = await Course.create({ code: 'CSEN 102', name: 'Incomplete Semester One', creditHours: 4, type: 'core', majors: [{ major: 'CS', semester: 1 }], seasons: ['Winter'] });
    const created = await auth(advisor).post('/api/advising-schedule-drafts').send({ studentId: student.id, academicTermId: term.id });
    const response = await auth(advisor).put(`/api/advising-schedule-drafts/${created.body.data.draft.id}/bachelor-project`).send({ season: 'Winter' });
    expect(response.status).toBe(409);
    expect(response.body.error).toMatch(/not eligible/i);
  });

  it('permits only advisors and coordinators to manage drafts', async () => {
    const student = await staff(ROLES.ADVISING_STUDENT);
    expect((await auth(student).get('/api/advising-schedule-drafts/context')).status).toBe(403);
  });
});
