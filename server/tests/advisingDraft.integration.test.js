const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');
setTestEnv();
jest.mock('../services/extraHoursGateway', () => ({ create: jest.fn(), retrieve: jest.fn() }));
const request = require('supertest');
const app = require('../app');
const User = require('../models/User');
const Term = require('../models/AcademicTerm');
const Course = require('../models/Course');
const Offering = require('../models/CourseOffering');
const Draft = require('../models/AdvisingDraft');
const Extra = require('../models/ExtraHoursRequest');
const Wallet = require('../models/Wallet');
const { ExtraHoursCharge, ExtraHoursEntitlement, UniversityInstallment } = require('../models/ExtraHoursSettlement');
const { signToken } = require('../services/tokenService');
const service = require('../services/advisingDraftService');
const scheduleService = require('../services/scheduleTemplateService');
const post = (user, url, body = {}) => request(app).post(url).set('Authorization', `Bearer ${signToken(user)}`).send(body);
const get = (user, url) => request(app).get(url).set('Authorization', `Bearer ${signToken(user)}`);
const base = '/api/advising-drafts';
async function scene() {
  const user = (role, name, fields = {}) => User.create({ role, fullName: name, email: `${name}@${role.includes('student') ? 'student.' : ''}guc.edu.eg`, password: 'Password123!', ...fields });
  const advisor = await user('advisor', 'draftadvisor'); const coordinator = await user('coordinator', 'draftcoord');
  const admin = await user('administrator', 'draftadmin');
  const student = await user('advising_student', 'draftstudent', { studentId: 'DRAFT-1', major: 'CS', currentSemester: 7, gpa: 2, academicStanding: 'Good Standing' });
  const term = await Term.create({ season: 'Winter', academicYear: '2030/2031', termStart: '2030-09-01', termEnd: '2031-01-31', teachingStart: '2030-09-05', teachingEnd: '2031-01-20', advisingDeadline: '2030-10-01', swapDeadline: '2030-10-15' });
  const courses = []; const offerings = [];
  for (let i = 0; i < 6; i++) {
    const course = await Course.create({ code: `DRAFT ${101 + i}`, name: `Draft course ${i}`, creditHours: i === 5 ? 2 : 7, type: 'core', majors: [{ major: 'CS', semester: 7 }], seasons: ['Winter'] });
    courses.push(course);
    offerings.push(await Offering.create({ course: course._id, academicTerm: term._id, published: true, eligibleGroups: [{ major: 'CS', semester: 7 }],
      slots: [{ type: 'lecture', day: ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'][i], groupNumber: 1, startTime: '08:30', endTime: '10:30', room: `R${i}`, maxCapacity: 1 }] }));
  }
  const created = await post(advisor, base, { student: student.id, academicTerm: term.id });
  expect(created.status).toBe(201);
  return { advisor, coordinator, admin, student, term, courses, offerings, draft: created.body.data.draft };
}
async function fill(s) { for (let i = 0; i < 4; i++) expect((await post(s.advisor, `${base}/${s.draft.id}/add-course`, { course: s.courses[i].id })).status).toBe(200); }
async function submit(s, i = 5) { const r = await post(s.advisor, `${base}/${s.draft.id}/extra-hours`, { courses: [s.courses[i].id], requestedHours: s.courses[i].creditHours }); expect(r.status).toBe(201); return r.body.data.request; }
async function approve(s, row) { expect((await post(s.coordinator, `/api/extra-hours/${row.id}/decision`, { decision: 'Approved', note: 'Checked eligibility and price.' })).status).toBe(200); }
beforeAll(connect); beforeEach(clear); afterAll(async () => { await clear(); await disconnect(); });
it('Req59 calculates semester and probation allowances without accepting browser limits', () => {
  for (const [currentSemester, normal, probation] of [[3,34,26],[4,34,26],[5,30,23],[6,30,23],[7,28,21],[8,24,18],[10,24,18]]) {
    expect(service.standardAllowance({ currentSemester, gpa: 2 })).toBe(normal);
    expect(service.standardAllowance({ currentSemester, gpa: 3.7 })).toBe(probation);
  }
});
it('Req62/74 creates and reloads an incomplete draft without preferences; no student/admin edit access', async () => {
  const s = await scene();
  expect((await get(s.advisor, `${base}/${s.draft.id}`)).body.data.draft).toMatchObject({ status: 'Draft', preferences: null, selectedHours: 0 });
  expect((await get(s.student, `${base}/${s.draft.id}`)).status).toBe(403);
  expect((await post(s.admin, base, { student: s.student.id, academicTerm: s.term.id })).status).toBe(403);
  expect((await post(s.student, `${base}/${s.draft.id}/add-course`, { course: s.courses[0].id })).status).toBe(403);
});
it('Req83 accepts only Advisor server-verified courses/hours, rejects forged hours and probation', async () => {
  const s = await scene(); await fill(s);
  const body = { courses: [s.courses[5].id], requestedHours: 99, allowance: 100, graduatingWithinYear: true };
  expect((await post(s.coordinator, `${base}/${s.draft.id}/extra-hours`, body)).status).toBe(403);
  expect((await post(s.advisor, `${base}/${s.draft.id}/extra-hours`, body)).status).toBe(400);
  const row = await submit(s); expect(row).toMatchObject({ allowance: 28, requestedHours: 2, totalCost: 1600, graduatingWithinYear: false });
  expect((await post(s.advisor, `${base}/${s.draft.id}/extra-hours`, { courses: [s.courses[5].id], requestedHours: 2 })).status).toBe(409);
  await User.updateOne({ _id: s.student._id }, { $set: { gpa: 3.7 } });
  expect((await post(s.advisor, `${base}/${s.draft.id}/extra-hours`, { courses: [s.courses[4].id], requestedHours: 6 })).status).toBe(409);
});
it('unified workspace preserves the original Req83 retake candidates and repeated-course pricing', async () => {
  const s = await scene();
  await require('../models/StudentCourseRecord').create({ student: s.student.id, course: s.courses[5].id,
    academicTerm: s.term.id, status: 'failed', grade: 'F' });
  const main = (await get(s.advisor, `/api/advising-schedule-drafts/${s.draft.id}`)).body.data.draft;
  const ordinary = (await get(s.advisor, `/api/advising-schedule-drafts/${s.draft.id}/eligible-courses`)).body.data.courses;
  expect(ordinary.some(offering => offering.course.id === s.courses[5].id)).toBe(false);
  expect(main.extraHoursCourses).toEqual(expect.arrayContaining([expect.objectContaining({ id: s.courses[5].id, creditHours: 2 })]));
  const result = await submit(s);
  expect(result).toMatchObject({ requestedHours: 2, totalCost: 2000 });
  expect(result.lines[0]).toMatchObject({ repeated: true, pricePerHour: 1000, subtotal: 2000 });
});
it('Req87/91 wallet settlement adds courses atomically, then slots, review, processing and reopening use the actual schedule', async () => {
  const s = await scene(); await fill(s); const row = await submit(s); await approve(s, row);
  expect((await Draft.findById(s.draft.id)).courses).toHaveLength(4);
  expect(await ExtraHoursEntitlement.countDocuments()).toBe(0);
  await Wallet.create({ student: s.student._id, balance: 2000 });
  await post(s.student, `/api/extra-hours/${row.id}/choice`, { option: 'Pay Now' });
  const paid = await post(s.student, `/api/extra-hours/${row.id}/pay-wallet`);
  expect(paid.status).toBe(200); expect(paid.body.data.request.settlementStatus).toBe('Paid');
  const draft = (await get(s.advisor, `${base}/${s.draft.id}`)).body.data.draft;
  expect(draft).toMatchObject({ selectedHours: 30, extraHours: 2 }); expect(draft.courses.map((c) => c.id)).toContain(s.courses[5].id);
  expect((await post(s.advisor, `${base}/${s.draft.id}/ready`)).status).toBe(409);
  for (const i of [0,1,2,3,5]) expect((await post(s.advisor, `${base}/${s.draft.id}/slots`, { course: s.courses[i].id, slots: [s.offerings[i].slots[0].id] })).status).toBe(200);
  expect((await post(s.advisor, `${base}/${s.draft.id}/ready`)).status).toBe(200);
  expect((await get(s.student, `${base}/${s.draft.id}`)).status).toBe(200);
  expect((await scheduleService.getStudentSchedule(s.student.id)).schedule.slots).toHaveLength(5);
  expect((await post(s.coordinator, `${base}/${s.draft.id}/process`)).status).toBe(200);
  expect((await scheduleService.getRegisteredCourses(s.student.id)).totalCreditHours).toBe(30);
  expect((await post(s.advisor, `${base}/${s.draft.id}/reopen`, { reason: '' })).status).toBe(409);
  expect((await post(s.advisor, `${base}/${s.draft.id}/reopen`, { reason: 'Correct timetable.' })).status).toBe(200);
  expect((await get(s.student, `${base}/${s.draft.id}`)).status).toBe(403);
  expect((await scheduleService.getStudentSchedule(s.student.id)).status).toBe('No schedule yet');
});
it('Req92 deferral activates actual draft courses immediately with one outstanding bill charge and no wallet debit', async () => {
  const s = await scene(); await fill(s); const row = await submit(s); await approve(s, row);
  await UniversityInstallment.create({ student: s.student._id, dueDate: '2030-12-01', reference: 'TUITION-NEXT', baseAmount: 10000 });
  const deferred = await post(s.student, `/api/extra-hours/${row.id}/choice`, { option: 'Next Installment' });
  expect(deferred.status).toBe(200); expect(deferred.body.data.request.settlementStatus).toBe('Deferred to Next Installment');
  expect((await Draft.findById(s.draft.id)).courses).toHaveLength(5);
  expect(await ExtraHoursCharge.findOne()).toMatchObject({ status: 'Outstanding', amount: 1600 });
  expect(await Wallet.countDocuments()).toBe(0);
  expect((await get(s.student, '/api/extra-hours/installments/next')).body.data.installment.totalAmountDue).toBe(11600);
});
it('Req91 rolls back wallet and entitlement when an offering becomes unpublished before settlement', async () => {
  const s = await scene(); await fill(s); const row = await submit(s); await approve(s, row);
  await Wallet.create({ student: s.student._id, balance: 2000 });
  await post(s.student, `/api/extra-hours/${row.id}/choice`, { option: 'Pay Now' });
  await Offering.updateOne({ _id: s.offerings[5]._id }, { $set: { published: false } });
  expect((await post(s.student, `/api/extra-hours/${row.id}/pay-wallet`)).status).toBe(409);
  expect((await Wallet.findOne()).balance).toBe(2000); expect(await ExtraHoursCharge.countDocuments()).toBe(0);
  expect(await ExtraHoursEntitlement.countDocuments()).toBe(0); expect((await Draft.findById(s.draft.id)).courses).toHaveLength(4);
});
it('Req76 rejects timetable overlap and reserves the last seat once across two concurrent students', async () => {
  const s = await scene(); await fill(s);
  const second = await User.create({ fullName: 'second', email: 'draftsecond@student.guc.edu.eg', password: 'Password123!', role: 'advising_student', studentId: 'DRAFT-2', currentSemester: 7, major: 'CS', gpa: 2, academicStanding: 'Good Standing' });
  const d = await service.create(s.advisor, { student: second.id, academicTerm: s.term.id });
  await service.mutate(s.advisor, d.id, 'add-course', { course: s.courses[0].id });
  const body = { course: s.courses[0].id, slots: [s.offerings[0].slots[0].id] };
  const results = await Promise.all([post(s.advisor, `${base}/${s.draft.id}/slots`, body), post(s.advisor, `${base}/${d.id}/slots`, body)]);
  expect(results.map((r) => r.status).sort()).toEqual([200,409]);
  expect((await Offering.findById(s.offerings[0].id)).slots[0].assignedStudentCount).toBe(1);
});
it('Req95/102 retains a real refund history, restores wallet once and revokes the schedule addition', async () => {
  const s = await scene(); await fill(s); const row = await submit(s); await approve(s, row);
  await Wallet.create({ student: s.student._id, balance: 2000 });
  await post(s.student, `/api/extra-hours/${row.id}/choice`, { option: 'Pay Now' });
  expect((await post(s.student, `/api/extra-hours/${row.id}/pay-wallet`)).status).toBe(200);
  expect((await post(s.advisor, `/api/extra-hours-finance/${row.id}/reverse`, { reason: 'Cancel course' })).status).toBe(403);
  const reverse = () => post(s.coordinator, `/api/extra-hours-finance/${row.id}/reverse`, { reason: 'Cancelled extra course after review.' });
  expect((await reverse()).status).toBe(200); expect((await reverse()).status).toBe(409);
  expect((await Wallet.findOne()).balance).toBe(2000); expect((await Draft.findById(s.draft.id)).courses).toHaveLength(4);
  expect((await ExtraHoursEntitlement.findOne()).active).toBe(false);
  for (const role of [s.student,s.advisor,s.coordinator]) {
    const detail = (await get(role, `/api/extra-hours/${row.id}`)).body.data.request;
    expect(detail.settlementStatus).toBe('Refunded'); expect(detail.history.map((h) => h.event)).toEqual(['Submitted','Approved','Pay Now confirmed','Paid','Refunded']);
  }
});
it('Req95/102 cancels a deferred charge without wallet credit and removes it from the next bill', async () => {
  const s = await scene(); await fill(s); const row = await submit(s); await approve(s, row);
  await UniversityInstallment.create({ student: s.student._id, dueDate: '2030-12-01', reference: 'NEXT-CANCEL', baseAmount: 10000 });
  expect((await post(s.student, `/api/extra-hours/${row.id}/choice`, { option: 'Next Installment' })).status).toBe(200);
  expect((await post(s.admin, `/api/extra-hours-finance/${row.id}/reverse`, { reason: 'Cancelled deferred course.' })).status).toBe(200);
  expect(await Wallet.countDocuments()).toBe(0);
  expect((await get(s.student, '/api/extra-hours/installments/next')).body.data.installment.totalAmountDue).toBe(10000);
  expect((await get(s.student, `/api/extra-hours/${row.id}`)).body.data.request.settlementStatus).toBe('Cancelled');
});
it('Req102 cancelling a deferred charge revokes the schedule addition and keeps the record, with no wallet credit', async () => {
  const s = await scene(); await fill(s); const row = await submit(s); await approve(s, row);
  await UniversityInstallment.create({ student: s.student._id, dueDate: '2030-12-01', reference: 'NEXT-REVOKE', baseAmount: 10000 });
  await post(s.student, `/api/extra-hours/${row.id}/choice`, { option: 'Next Installment' });
  expect((await Draft.findById(s.draft.id)).courses).toHaveLength(5);
  const charge = await ExtraHoursCharge.findOne();
  expect((await get(s.coordinator, `/api/extra-hours-finance/records/${charge.id}`)).body.data.record.reverseAction).toBe('cancel');
  expect((await post(s.coordinator, `/api/extra-hours-finance/${row.id}/reverse`, { reason: 'Course withdrawn.' })).status).toBe(200);
  const draft = await Draft.findById(s.draft.id);
  expect(draft.courses).toHaveLength(4);
  expect(draft.courses.some((c) => String(c.course) === s.courses[5].id)).toBe(false);
  expect(draft.history.at(-1).event).toBe('Extra hours revoked');
  expect(await Wallet.countDocuments()).toBe(0);
  expect(await ExtraHoursCharge.findById(charge.id)).toMatchObject({ status: 'Cancelled', reversalReason: 'Course withdrawn.' });
});
it('Req102 refuses a reversal while the schedule is processed, changing nothing', async () => {
  const s = await scene(); await fill(s); const row = await submit(s); await approve(s, row);
  await Wallet.create({ student: s.student._id, balance: 2000 });
  await post(s.student, `/api/extra-hours/${row.id}/choice`, { option: 'Pay Now' });
  await post(s.student, `/api/extra-hours/${row.id}/pay-wallet`);
  await Draft.updateOne({ _id: s.draft.id }, { status: 'Processed' });
  const charge = await ExtraHoursCharge.findOne();
  expect((await get(s.admin, `/api/extra-hours-finance/records/${charge.id}`)).body.data.record).toMatchObject({ reverseAction: null, reverseBlockedReason: expect.stringMatching(/Reopen/) });
  expect((await post(s.admin, `/api/extra-hours-finance/${row.id}/reverse`, { reason: 'Cancel.' })).status).toBe(409);
  expect((await Wallet.findOne()).balance).toBe(400);
  expect((await ExtraHoursCharge.findById(charge.id)).status).toBe('Paid');
  expect((await Draft.findById(s.draft.id)).courses).toHaveLength(5);
});
it('Req87 rechecks the current draft instead of approving a stale request snapshot', async () => {
  const s = await scene(); await fill(s); const row = await submit(s);
  await User.updateOne({ _id: s.student._id }, { $set: { currentSemester: 8 } });
  expect((await post(s.coordinator, `/api/extra-hours/${row.id}/decision`, { decision: 'Approved', note: 'Checked.' })).status).toBe(409);
  expect((await Extra.findById(row.id)).decision).toBe('Pending');
});
it('Req84/87 keeps an inactive student request reviewable and rejectable, but never approvable', async () => {
  const s = await scene(); await fill(s); const row = await submit(s);
  await User.updateOne({ _id: s.student._id }, { $set: { isActive: false } });
  const list = await get(s.coordinator, '/api/extra-hours');
  expect(list.status).toBe(200);
  expect(list.body.data.requests[0]).toMatchObject({ id: row.id, eligible: false, decision: 'Pending', totalCost: 1600 });
  expect((await post(s.coordinator, `/api/extra-hours/${row.id}/decision`, { decision: 'Approved', note: 'Checked current eligibility.' })).status).toBe(409);
  expect((await post(s.coordinator, `/api/extra-hours/${row.id}/decision`, { decision: 'Rejected', note: 'Student account is inactive.' })).status).toBe(200);
  expect(await ExtraHoursEntitlement.countDocuments()).toBe(0);
});
it('Req83/91 applies repeated and new rates through separate real submissions and enforces the cumulative three-hour cap', async () => {
  const s = await scene();
  await User.updateOne({ _id: s.student._id }, { $set: { currentSemester: 8 } });
  for (let i = 0; i < 6; i++) {
    await Course.updateOne({ _id: s.courses[i]._id }, { $set: { creditHours: i < 4 ? 6 : i === 4 ? 2 : 1 } });
    await Offering.updateOne({ _id: s.offerings[i]._id }, { $set: { eligibleGroups: [{ major: 'CS', semester: 8 }] } });
  }
  await fill(s);
  // A newly imported failed result makes this course mandatory after the base draft was saved.
  await require('../models/StudentCourseRecord').create({ student: s.student._id, course: s.courses[4]._id, academicTerm: s.term._id, status: 'failed' });
  const repeat = await post(s.advisor, `${base}/${s.draft.id}/extra-hours`, { courses: [s.courses[4].id], requestedHours: 2, pricePerHour: 1 });
  expect(repeat.status).toBe(201);
  expect(repeat.body.data.request).toMatchObject({ requestedHours: 2, totalHours: 26, totalCost: 2000, lines: [{ repeated: true, pricePerHour: 1000, subtotal: 2000 }] });
  await approve(s, repeat.body.data.request);
  await Wallet.create({ student: s.student._id, balance: 2800 });
  await post(s.student, `/api/extra-hours/${repeat.body.data.request.id}/choice`, { option: 'Pay Now' });
  expect((await post(s.student, `/api/extra-hours/${repeat.body.data.request.id}/pay-wallet`)).status).toBe(200);
  const fresh = await post(s.advisor, `${base}/${s.draft.id}/extra-hours`, { courses: [s.courses[5].id], requestedHours: 1 });
  expect(fresh.status).toBe(201);
  expect(fresh.body.data.request).toMatchObject({ totalHours: 27, totalCost: 800, lines: [{ repeated: false, pricePerHour: 800 }] });
  await approve(s, fresh.body.data.request);
  await post(s.student, `/api/extra-hours/${fresh.body.data.request.id}/choice`, { option: 'Pay Now' });
  expect((await post(s.student, `/api/extra-hours/${fresh.body.data.request.id}/pay-wallet`)).status).toBe(200);
  expect((await Wallet.findOne()).balance).toBe(0);
  expect(await ExtraHoursCharge.countDocuments()).toBe(2);
  const hours = (await get(s.advisor, `${base}/${s.draft.id}`)).body.data.draft;
  expect(hours).toMatchObject({ selectedHours: 27, allowance: 24, extraHours: 3, remainingHours: 0 });
  const extra = await Course.create({ code: 'DRAFT 107', name: 'One more hour', creditHours: 1, type: 'core', majors: [{ major: 'CS', semester: 8 }], seasons: ['Winter'] });
  await Offering.create({ course: extra._id, academicTerm: s.term._id, published: true, eligibleGroups: [{ major: 'CS', semester: 8 }] });
  expect((await post(s.advisor, `${base}/${s.draft.id}/extra-hours`, { courses: [extra.id], requestedHours: 1 })).status).toBe(409);
});
it('Req90/92 rolls back deferral when an approved course changes and retains Awaiting Payment Choice', async () => {
  const s = await scene(); await fill(s); const row = await submit(s); await approve(s, row);
  await UniversityInstallment.create({ student: s.student._id, dueDate: '2030-12-01', reference: 'NEXT-CHANGED', baseAmount: 12000 });
  await Course.updateOne({ _id: s.courses[5]._id }, { $set: { creditHours: 3 } });
  const failed = await post(s.student, `/api/extra-hours/${row.id}/choice`, { option: 'Next Installment' });
  expect(failed.status).toBe(409);
  expect(await Extra.findById(row.id)).toMatchObject({ settlementOption: 'None', settlementStatus: 'Awaiting Payment Choice' });
  expect(await ExtraHoursCharge.countDocuments()).toBe(0);
  expect(await ExtraHoursEntitlement.countDocuments()).toBe(0);
  expect((await Draft.findById(s.draft.id)).courses).toHaveLength(4);
  expect((await get(s.student, '/api/extra-hours/installments/next')).body.data.installment.totalAmountDue).toBe(12000);
});
it('Req70/71 excludes completed, unmet-prerequisite, future-semester and unpublished courses', async () => {
  const s = await scene();
  await require('../models/StudentCourseRecord').create({ student: s.student._id, course: s.courses[0]._id, academicTerm: s.term._id, status: 'completed' });
  await Course.updateOne({ _id: s.courses[1]._id }, { $set: { prerequisites: [s.courses[4]._id] } });
  await Course.updateOne({ _id: s.courses[2]._id }, { $set: { majors: [{ major: 'CS', semester: 8 }] } });
  await Offering.updateOne({ _id: s.offerings[3]._id }, { $set: { published: false } });
  const detail = (await get(s.advisor, `${base}/${s.draft.id}`)).body.data.draft;
  expect(detail.eligibleCourses.map((c) => c.id).sort()).toEqual([s.courses[4].id,s.courses[5].id].sort());
  for (const c of s.courses.slice(0,4)) expect((await post(s.advisor, `${base}/${s.draft.id}/add-course`, { course: c.id })).status).toBe(409);
});
it('Req63 requires mandatory courses first and Req79 reports missing mandatory courses', async () => {
  const s = await scene();
  await require('../models/StudentCourseRecord').create({ student: s.student._id, course: s.courses[0]._id, academicTerm: s.term._id, status: 'failed' });
  expect((await post(s.advisor, `${base}/${s.draft.id}/add-course`, { course: s.courses[1].id })).status).toBe(409);
  const detail = (await get(s.advisor, `${base}/${s.draft.id}`)).body.data.draft;
  expect(detail.issues.some((i) => i.includes('Missing mandatory'))).toBe(true);
  expect((await post(s.advisor, `${base}/${s.draft.id}/add-course`, { course: s.courses[0].id })).status).toBe(200);
  expect((await post(s.advisor, `${base}/${s.draft.id}/remove-course`, { course: s.courses[0].id })).status).toBe(409);
});
it.each(['failed', 'unattended'])('allows a %s lower-semester course to be retaken from any published offering in the term', async (status) => {
  const s = await scene();
  const course = s.courses[0];
  const offering = s.offerings[0];
  await User.updateOne({ _id: s.student._id }, { $set: { currentSemester: 3 } });
  await Course.updateOne({ _id: course._id }, { $set: { majors: [{ major: 'CS', semester: 1 }] } });
  await Offering.updateOne({ _id: offering._id }, { $set: { eligibleGroups: [{ major: 'CS', semester: 1 }] } });
  const earlierTerm = await Term.create({
    season: 'Winter', academicYear: '2029/2030', termStart: '2029-09-01', termEnd: '2030-01-31',
    teachingStart: '2029-09-05', teachingEnd: '2030-01-20', advisingDeadline: '2029-09-25', swapDeadline: '2029-10-15',
  });
  await require('../models/StudentCourseRecord').create({ student: s.student._id, course: course._id, academicTerm: earlierTerm._id, status });

  const mandatory = await get(s.advisor, `/api/advising-schedule-drafts/${s.draft.id}/mandatory-courses`);
  expect(mandatory.status).toBe(200);
  expect(mandatory.body.data.courses.map((entry) => entry.id)).toContain(offering.id);

  const added = await post(s.advisor, `/api/advising-schedule-drafts/${s.draft.id}/mandatory-courses`, { offeringId: offering.id });
  expect(added.status).toBe(200);
  expect(added.body.data.draft.entries.map((entry) => entry.offering.course.code)).toContain(course.code);
  expect(added.body.data.draft.issues).not.toEqual(expect.arrayContaining([expect.stringMatching(/not academically eligible/i)]));

  expect((await post(s.advisor, `${base}/${s.draft.id}/slots`, { course: course.id, slots: [offering.slots[0].id] })).status).toBe(200);
  expect((await post(s.advisor, `${base}/${s.draft.id}/ready`)).status).toBe(200);
  expect((await post(s.coordinator, `${base}/${s.draft.id}/process`)).status).toBe(200);
}, 30000);
it('Req79 reports every category of blocking issue without throwing on an unknown credit allowance', async () => {
  const s = await scene();
  await require('../models/StudentCourseRecord').create({ student: s.student._id, course: s.courses[0]._id, academicTerm: s.term._id, status: 'failed' });
  await User.updateOne({ _id: s.student._id }, { $unset: { currentSemester: 1 } });
  await Draft.updateOne({ _id: s.draft.id }, { $push: { courses: {
    course: s.courses[1]._id, offering: s.offerings[1]._id,
    slots: [new (require('mongoose').Types.ObjectId)()],
  } } });
  const detail = (await get(s.advisor, `${base}/${s.draft.id}`)).body.data.draft;
  expect(detail.issues).toEqual(expect.arrayContaining([
    expect.stringMatching(/no verified credit-hour allowance/i),
    expect.stringMatching(/Missing mandatory course/),
    expect.stringMatching(/requires one lecture slot/i),
    expect.stringMatching(/removed slot/i),
  ]));
});
it('Req91 verified gateway payment activates the real draft exactly once without wallet movement', async () => {
  const s = await scene(); await fill(s); const row = await submit(s); await approve(s, row);
  const gateway = require('../services/extraHoursGateway');
  gateway.create.mockResolvedValue({ id: 'cs_test_draft', url: 'https://checkout.stripe.com/c/pay/draft' });
  await post(s.student, `/api/extra-hours/${row.id}/choice`, { option: 'Pay Now' });
  expect((await post(s.student, `/api/extra-hours/${row.id}/checkout`)).status).toBe(200);
  expect((await Draft.findById(s.draft.id)).courses).toHaveLength(4);
  gateway.retrieve.mockResolvedValue({ id: 'cs_test_draft', payment_intent: 'pi_draft', livemode: false, payment_status: 'paid', currency: 'egp', amount_total: 160000,
    metadata: { student: s.student.id, request: row.id } });
  expect((await post(s.student, `/api/extra-hours/${row.id}/confirm-gateway`)).status).toBe(200);
  expect((await Draft.findById(s.draft.id)).courses).toHaveLength(5);
  expect((await post(s.student, `/api/extra-hours/${row.id}/confirm-gateway`)).status).toBe(409);
  expect(await ExtraHoursCharge.countDocuments()).toBe(1); expect(await Wallet.countDocuments()).toBe(0);
});
it('Req76/78 rejects overlap in different rooms and releases a reserved seat when the slot is removed', async () => {
  const s = await scene(); await fill(s);
  await Offering.updateOne({ _id: s.offerings[1]._id }, { $set: { 'slots.0.day': 'Saturday', 'slots.0.room': 'Different-room' } });
  const slot = (i) => ({ course: s.courses[i].id, slots: [s.offerings[i].slots[0].id] });
  expect((await post(s.advisor, `${base}/${s.draft.id}/slots`, slot(0))).status).toBe(200);
  expect((await post(s.advisor, `${base}/${s.draft.id}/slots`, slot(1))).status).toBe(409);
  expect((await Offering.findById(s.offerings[1].id)).slots[0].assignedStudentCount).toBe(0);
  expect((await post(s.advisor, `${base}/${s.draft.id}/slots`, { course: s.courses[0].id, slots: [] })).status).toBe(200);
  expect((await Offering.findById(s.offerings[0].id)).slots[0].assignedStudentCount).toBe(0);
});
it('Req83 grants more than three extra hours only with a verified accepted graduation plan, never above 34', async () => {
  const s = await scene(); await fill(s);
  await Course.updateOne({ _id: s.courses[4]._id }, { $set: { creditHours: 6 } });
  const body = { courses: [s.courses[4].id], requestedHours: 6, graduatingWithinYear: true };
  expect((await post(s.advisor, `${base}/${s.draft.id}/extra-hours`, body)).status).toBe(409);
  await require('../models/GraduationPlan').create({ student: s.student._id, createdBy: s.advisor._id, status: 'accepted', terms: [{ season: 'Spring', academicYear: '2026/2027', courses: [s.courses[4]._id] }] });
  const allowed = await post(s.advisor, `${base}/${s.draft.id}/extra-hours`, body);
  expect(allowed.status).toBe(201); expect(allowed.body.data.request).toMatchObject({ totalHours: 34, maximumHours: 34, graduatingWithinYear: true });
  await Extra.deleteMany(); await Course.updateOne({ _id: s.courses[4]._id }, { $set: { creditHours: 7 } });
  expect((await post(s.advisor, `${base}/${s.draft.id}/extra-hours`, { ...body, requestedHours: 7 })).status).toBe(409);
});
it('main course-draft API and extra-hours settlement share one schedule and cannot remove a paid addition', async () => {
  const s = await scene();
  const mainBase = '/api/advising-schedule-drafts';
  const opened = await post(s.advisor, mainBase, { studentId: s.student.id, academicTermId: s.term.id });
  expect(opened.status).toBe(200); expect(opened.body.data.draft.id).toBe(s.draft.id);
  for (let i = 0; i < 4; i++) expect((await post(s.advisor, `${mainBase}/${s.draft.id}/courses`, { offeringId: s.offerings[i].id })).status).toBe(200);
  expect((await get(s.coordinator, `${base}/${s.draft.id}`)).body.data.draft.selectedHours).toBe(28);
  const row = await submit(s); await approve(s,row);
  await Wallet.create({student:s.student._id,balance:2000});
  await post(s.student,`/api/extra-hours/${row.id}/choice`,{option:'Pay Now'});
  expect((await post(s.student,`/api/extra-hours/${row.id}/pay-wallet`)).status).toBe(200);
  const throughMain = (await get(s.advisor,`${mainBase}/${s.draft.id}`)).body.data.draft;
  expect(throughMain.entries).toHaveLength(5);
  expect(throughMain.creditHours).toEqual({selected:30,allowed:28,extra:2,remaining:0});
  expect(await Draft.countDocuments()).toBe(1);
  const removed=await request(app).delete(`${mainBase}/${s.draft.id}/courses/${s.offerings[5].id}`).set('Authorization',`Bearer ${signToken(s.advisor)}`);
  expect(removed.status).toBe(409);
  for(const i of [0,1,2,3,5])await post(s.advisor,`${base}/${s.draft.id}/slots`,{course:s.courses[i].id,slots:[s.offerings[i].slots[0].id]});
  // Req 80 & 81: a schedule goes to the student for review before it is processed.
  expect((await post(s.advisor,`${base}/${s.draft.id}/process`)).status).toBe(409);
  expect((await post(s.advisor,`${base}/${s.draft.id}/ready`)).status).toBe(200);
  expect((await post(s.advisor,`${base}/${s.draft.id}/process`)).status).toBe(200);
  const saved=await request(app).patch(`${mainBase}/${s.draft.id}/save`).set('Authorization',`Bearer ${signToken(s.advisor)}`).send({});
  expect(saved.status).toBe(409);
});
it('imports an existing main draft once while retaining its original record and prevents a second independent draft', async () => {
  const s=await scene(); await Draft.deleteMany();
  await User.updateOne({_id:s.student._id},{$set:{scheduleStatus:'Processed'}});
  const Legacy=require('../models/AdvisingScheduleDraft');
  const legacy=await Legacy.create({student:s.student._id,academicTerm:s.term._id,createdBy:s.advisor._id,updatedBy:s.advisor._id,entries:[{offering:s.offerings[0]._id}]});
  const url=`/api/advising-schedule-drafts/${legacy.id}`;
  // Opening through the other UI first must also reuse/import the existing course draft.
  const imported=await post(s.advisor,base,{student:s.student.id,academicTerm:s.term.id});
  expect(imported.status).toBe(201);expect(imported.body.data.draft.courses).toHaveLength(1);
  expect((await get(s.coordinator,`${base}/${legacy.id}`)).body.data.draft.selectedHours).toBe(7);
  expect((await get(s.advisor,url)).status).toBe(200);
  expect(await Draft.countDocuments()).toBe(1);expect(await Legacy.countDocuments()).toBe(1);
  expect((await User.findById(s.student._id)).scheduleStatus).toBe('Draft');
  expect((await post(s.advisor,base,{student:s.student.id,academicTerm:s.term.id})).status).toBe(409);
});
it('does not silently overwrite two pre-existing draft versions with different selections', async () => {
  const s=await scene();
  await post(s.advisor,`${base}/${s.draft.id}/add-course`,{course:s.courses[0].id});
  const Legacy=require('../models/AdvisingScheduleDraft');
  const legacy=await Legacy.create({student:s.student._id,academicTerm:s.term._id,createdBy:s.advisor._id,updatedBy:s.advisor._id,entries:[{offering:s.offerings[1]._id}]});
  expect((await get(s.advisor,`/api/advising-schedule-drafts/${legacy.id}`)).status).toBe(409);
  expect((await post(s.advisor,'/api/advising-schedule-drafts',{studentId:s.student.id,academicTermId:s.term.id})).status).toBe(409);
  expect((await Draft.findById(s.draft.id)).courses[0].course.toString()).toBe(s.courses[0].id);
  expect((await Legacy.findById(legacy.id)).entries[0].offering.toString()).toBe(s.offerings[1].id);
});
