// Add missing evaluation starting cases. Never reset existing accounts, workflows or payments.
require('dotenv').config({ quiet: true });
const mongoose = require('mongoose');
const User = require('../models/User');
const Course = require('../models/Course');
const Term = require('../models/AcademicTerm');
const Offering = require('../models/CourseOffering');
const Record = require('../models/StudentCourseRecord');
const Draft = require('../models/AdvisingDraft');
const Plan = require('../models/GraduationPlan');
const Exit = require('../models/ExitExamRequest');
const Removal = require('../models/MandatoryCourseRemovalRequest');
const Wallet = require('../models/Wallet');
const Ledger = require('../models/WalletTransaction');
const Template = require('../models/ScheduleTemplate');
const Assignment = require('../models/ScheduleAssignment');
const Swap = require('../models/SwapRequest');
const drafts = require('../services/advisingScheduleDraftService');
const workflow = require('../services/advisingScheduleWorkflowService');
const plans = require('../services/graduationPlanService');
const exits = require('../services/exitExamService');
const removals = require('../services/mandatoryCourseRemovalService');
const schedules = require('../services/scheduleTemplateService');
const swaps = require('../services/swapRequestService');
const extras = require('../services/extraHoursService');
const ExtraRequest = require('../models/ExtraHoursRequest');
const { UniversityInstallment } = require('../models/ExtraHoursSettlement');
const { nextPlanTerms } = require('../utils/graduationPlanRules');

async function account(number, name, advisor, role = 'advising_student', semester = 3) {
  const studentId = `60-${number}`;
  let user = await User.findOne({ studentId });
  const email = `${name.toLowerCase().replace(/ /g, '.')}@student.guc.edu.eg`;
  if (!user) user = await User.create({ studentId, fullName: name, email, role,
    password: process.env.SEED_PASSWORD || 'Password123!', advisor: advisor._id,
    faculty: 'MET', major: 'CS', gpa: 2.1, academicStanding: 'Good Standing',
    currentSemester: semester, studyGroup: 'G81', enrollmentStatus: 'Enrolled', isActive: true });
  if (user.email !== email || user.role !== role) throw new Error(`Account collision: ${studentId}`);
  console.log(`${studentId}: ${name} (${email})`);
  return user;
}

async function passed(student, courses, past) {
  const existing = new Set((await Record.find({ student: student._id }).select('course')).map(r => String(r.course)));
  const missing = courses.filter(c => !existing.has(c.id));
  if (missing.length) await Record.insertMany(missing.map(course => ({ student: student._id,
    course: course._id, academicTerm: past._id, status: 'completed', grade: 'B', examSession: 'regular' })));
}

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Evaluation seed cannot run in production.');
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });
  const advisor = await User.findOne({ email: 'nadia.farouk@guc.edu.eg' });
  const coordinator = await User.findOne({ role: 'coordinator', isActive: true });
  const term = await Term.findOne({ season: 'Winter', academicYear: '2026/2027' });
  const past = await Term.findOne({ season: 'Spring', academicYear: '2025/2026' });
  if (!advisor || !coordinator || !term || !past) throw new Error('Run the core seed first.');
  if (term.advisingDeadline <= new Date() || term.swapDeadline <= new Date()) throw new Error('Current term deadlines must allow live demonstrations.');
  const all = await Course.find({ 'majors.major': 'CS' });
  const course = all.find(c => c.code === 'CSEN 301');
  const lastCourse = all.find(c => c.code === 'CSEN 1001');
  if (!course || !lastCourse) throw new Error('Missing curriculum courses.');
  let offering = await Offering.findOne({ course: course._id, academicTerm: term._id });
  if (!offering) offering = new Offering({ course: course._id, academicTerm: term._id,
    eligibleGroups: [{ major: 'CS', semester: 3 }], instructors: [advisor._id], published: true });
  if (!offering.published) throw new Error('Publish CSEN 301 before preparing cases.');
  // Reserved group numbers avoid changing the existing timetable. Actual assignment fills group 84.
  const slotSpecs = [
    [81, 'Monday', '08:00', '09:00', 30], [82, 'Tuesday', '08:00', '09:00', 30],
    [83, 'Monday', '08:30', '09:30', 30], [84, 'Thursday', '08:00', '09:00', 1],
  ];
  for (const [groupNumber, day, startTime, endTime, maxCapacity] of slotSpecs) {
    if (!offering.slots.some(s => s.type === 'lecture' && s.groupNumber === groupNumber)) {
      offering.slots.push({ type: 'lecture', groupNumber, day, startTime, endTime,
        room: `H${groupNumber}`, maxCapacity });
    }
  }
  await offering.save();
  const otherCourse = all.find(c => c.code === 'MATH 301');
  if (!otherCourse) throw new Error('MATH 301 is required for non-matching/conflicting cases.');
  let otherOffering = await Offering.findOne({ course: otherCourse._id, academicTerm: term._id });
  if (!otherOffering) otherOffering = new Offering({ course: otherCourse._id, academicTerm: term._id,
    eligibleGroups: [{ major: 'CS', semester: 3 }], published: true, instructors: [advisor._id] });
  if (!otherOffering.slots.some(s => s.type === 'lecture' && s.groupNumber === 85)) {
    otherOffering.slots.push({ type: 'lecture', groupNumber: 85, day: 'Monday', startTime: '08:30',
      endTime: '09:30', room: 'H85', maxCapacity: 30 });
    await otherOffering.save();
  }
  const prerequisites = all.filter(c => course.prerequisites.some(id => String(id) === c.id));
  const students = [];
  for (const [i, name, state] of [[8101, 'Seif Hamdy', 'none'], [8102, 'Hana Fawzy', 'empty'],
    [8103, 'Bassel Nader', 'incomplete'], [8104, 'Malak Ashraf', 'complete'],
    [8105, 'Adham Fouad', 'ready'], [8106, 'Reem Hesham', 'processed']]) {
    const user = await account(i, name, advisor);
    students.push(user);
    await passed(user, prerequisites, past);
    if (state === 'none') continue;
    let draft = await Draft.findOne({ student: user._id, academicTerm: term._id });
    if (!draft) {
      await drafts.createDraft({ studentId: user.id, academicTermId: term.id }, advisor);
      draft = await Draft.findOne({ student: user._id, academicTerm: term._id });
    }
    if (state === 'empty' || draft.status !== 'Draft') continue;
    if (!draft.courses.some(c => String(c.course) === course.id)) {
      await drafts.addNonMandatoryCourse(draft.id, offering.id, advisor);
    }
    if (state === 'incomplete') continue;
    for (const type of new Set(offering.slots.map(s => s.type))) {
      const slot = offering.slots.find(s => s.type === type && (type !== 'lecture' || s.groupNumber === 81));
      await workflow.setCourseSlot(draft.id, offering.id, type, slot.id);
    }
    if (state !== 'complete') await workflow.markReady(draft.id, advisor);
    if (state === 'processed') await workflow.processSchedule(draft.id, advisor);
  }
  // Three complete plans differing only in workflow stage; checked by the application services.
  for (const [number, name, stage] of [[8201, 'Fady Sameh', 'draft'], [8202, 'Nada Sherif', 'submitted'], [8203, 'Amr Raafat', 'accepted']]) {
    const user = await account(number, name, advisor, 'advising_student', 10);
    await passed(user, all.filter(c => c.id !== lastCourse.id), past);
    let plan = await Plan.findOne({ student: user._id });
    if (!plan) {
      const terms = nextPlanTerms().map(t => ({ ...t, courses: t.season === 'Spring' ? [lastCourse.id] : [] }));
      await plans.createPlan(advisor, { studentId: user.id, terms });
      plan = await Plan.findOne({ student: user._id });
      if (stage !== 'draft') await plans.submitPlan(advisor, plan.id);
      if (stage === 'accepted') await plans.decidePlan(coordinator, plan.id, { decision: 'accept', note: 'Remaining course and prerequisites verified for evaluation.' });
    }
  }
  for (const [number, name, state] of [[8301, 'Salma Wael', 'eligible'], [8302, 'Marwan Atef', 'pending'],
    [8303, 'Dina Sherif', 'approved'], [8304, 'Youssef Magdy', 'rejected']]) {
    const user = await account(number, name, advisor, 'advising_student', 10);
    await passed(user, all.filter(c => c.id !== lastCourse.id), past);
    if (!await Record.exists({ student: user._id, course: lastCourse._id })) await Record.create({
      student: user._id, course: lastCourse._id, academicTerm: past._id, status: 'failed', grade: 'F', examSession: 'regular' });
    if (state !== 'eligible' && !await Exit.exists({ student: user._id })) {
      const request = await exits.createRequest(user.id, { courseId: lastCourse.id,
        reason: 'Single remaining failed course; requesting an exit exam to complete graduation requirements.' }, advisor);
      if (state !== 'pending') await exits.decide(request.id, { decision: state === 'approved' ? 'approve' : 'reject',
        note: state === 'approved' ? 'Eligibility reviewed and confirmed.' : 'Please use the next available course offering.' }, coordinator);
    }
  }
  for (const [number, name] of [[8401, 'Omar Sameh'], [8402, 'Laila Hamdy']]) {
    const user = await account(number, name, advisor);
    if (!await Record.exists({ student: user._id, course: course._id })) await Record.create({ student: user._id,
      course: course._id, academicTerm: past._id, status: 'failed', grade: 'F', examSession: 'regular' });
    if (!await Removal.exists({ student: user._id })) await removals.create({ studentId: user.id,
      courseId: course.id, reason: 'Regular exam failed; student is entitled to the first makeup.', grounds: 'first_makeup' }, advisor);
  }
  for (const [number, name, balance] of [[8501, 'Ali Shady', 10000], [8502, 'Menna Tamer', 0],
    [8503, 'Karim Zeyad', 0], [8504, 'Heba Nader', 0], [8505, 'Mostafa Ashraf', 0]]) {
    const user = await account(number, name, advisor);
    if (!await Wallet.exists({ student: user._id })) {
      await mongoose.connection.transaction(async session => {
        await Wallet.create([{ student: user._id, balance }], { session });
        if (balance) await Ledger.create([{ student: user._id, type: 'refund_credit', amount: balance, balanceAfter: balance,
          reference: { kind: 'payment', id: 'EVALUATION-OPENING-CREDIT' }, description: 'Evaluation opening credit; sandbox funds.' }], { session });
      });
    }
    await passed(user, prerequisites, past);
    await UniversityInstallment.updateOne({ reference: `EVAL-NEXT-${number}` }, { $setOnInsert: {
      student: user._id, reference: `EVAL-NEXT-${number}`, dueDate: new Date('2027-01-15T10:00:00Z'), paid: false,
    } }, { upsert: true });
    if (!await ExtraRequest.exists({ student: user._id, academicTerm: term._id })) {
      await drafts.createDraft({ studentId: user.id, academicTermId: term.id }, advisor);
      const draft = await Draft.findOne({ student: user._id, academicTerm: term._id });
      await require('../services/advisingDraftService').submitExtra(advisor, draft.id, {
        courses: [course.id], requestedHours: course.creditHours,
      });
      const request = await ExtraRequest.findOne({ student: user._id, academicTerm: term._id });
      if (number <= 8502) {
        await extras.decide(coordinator, request.id, { decision: 'Approved', note: 'Eligibility and itemized cost verified; prepared for live settlement.' });
        await extras.choose(user, request.id, 'Pay Now');
      }
    }
  }
  const normal = [];
  for (const [index, name, group] of [[8601, 'Ramy Hany', 81], [8602, 'Farah Nabil', 82],
    [8603, 'Hatem Amr', 84], [8604, 'Nour Fady', 83], [8605, 'Mira Yasser', 85]]) {
    const user = await account(index, name, advisor, 'normal_student');
    const selected = group === 85 ? otherOffering : offering;
    const slot = selected.slots.find(s => s.type === 'lecture' && s.groupNumber === group);
    let template = await Template.findOne({ academicTerm: term._id, major: 'CS', semester: 3, studyGroup: `G${group}` });
    if (!template) template = await Template.create({ academicTerm: term._id, major: 'CS', semester: 3,
      studyGroup: `G${group}`, published: true, createdBy: coordinator._id,
      entries: [{ offering: selected._id, lectureSlot: slot._id,
        tutorialSlot: selected.slots.find(s => s.type === 'tutorial')?._id,
        labSlot: selected.slots.find(s => s.type === 'lab')?._id }] });
    if (!await Assignment.exists({ student: user._id, academicTerm: term._id })) await schedules.assignStudents(template.id, [user.id], coordinator);
    normal.push({ user, template });
  }
  if (!await Swap.exists({ requester: normal[0].user._id, academicTerm: term._id })) {
    await swaps.submitRequest(normal[0].user, { desiredGroupIds: [normal[1].template.id] });
  }
  const matches = await swaps.listCompletableRequests(normal[1].user);
  console.log('Swap match verified:', JSON.stringify(matches));
  const nonmatches = await swaps.listCompletableRequests(normal[4].user);
  console.log('Different-course swap results:', JSON.stringify(nonmatches));
  console.log('Evaluation starting cases populated. Existing workflow progress is preserved on reruns.');
}
main().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => mongoose.disconnect());
