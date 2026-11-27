// Add missing evaluation starting cases. Never reset existing accounts, workflows or payments.
// A rerun also repairs what an earlier version of this script wrote: lecture groups 81-85 move to real periods that
// don't overlap, the prepared normal students lose the Advisor only advising students have, and the prepared advising
// students' records in earlier terms are rebuilt semester by semester.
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
const termService = require('../services/termService');
const offerings = require('../services/courseofferingService');

async function account(number, name, advisor, role = 'advising_student', semester = 3) {
  const studentId = `60-${number}`;
  let user = await User.findOne({ studentId });
  const email = `${name.toLowerCase().replace(/ /g, '.')}@student.guc.edu.eg`;
  const advising = role === 'advising_student';
  if (!user) user = await User.create({ studentId, fullName: name, email, role,
    password: process.env.SEED_PASSWORD || 'Password123!', ...(advising && { advisor: advisor._id }),
    faculty: 'MET', major: 'CS', gpa: 2.1, academicStanding: 'Good Standing',
    currentSemester: semester, studyGroup: 'G81', enrollmentStatus: 'Enrolled', isActive: true });
  if (user.email !== email || user.role !== role) throw new Error(`Account collision: ${studentId}`);
  // Repair an account an earlier version made: only advising students have an Advisor, at the prepared semester.
  const fix = {};
  if (!advising && user.advisor) fix.$unset = { advisor: '' };
  if (user.currentSemester !== semester) fix.$set = { currentSemester: semester };
  if (Object.keys(fix).length) {
    await User.updateOne({ _id: user._id }, fix);
    user = await User.findById(user._id);
  }
  console.log(`${studentId}: ${name} (${email})`);
  return user;
}

// The ten terms before Winter 2026/2027, newest first, with the dates scripts/seedTranscriptHistory.js uses.
const pastTerm = (season, year) => ({ season, academicYear: `${year}/${year + 1}`, ...(season === 'Winter'
  ? { termStart: `${year}-09-20`, teachingStart: `${year}-09-27`, teachingEnd: `${year + 1}-01-10`, termEnd: `${year + 1}-01-31`,
    advisingDeadline: `${year}-09-25T21:59:00.000Z`, swapDeadline: `${year}-10-08T21:59:00.000Z` }
  : { termStart: `${year + 1}-02-10`, teachingStart: `${year + 1}-02-17`, teachingEnd: `${year + 1}-06-05`, termEnd: `${year + 1}-06-20`,
    advisingDeadline: `${year + 1}-02-15T21:59:00.000Z`, swapDeadline: `${year + 1}-02-28T21:59:00.000Z` }) });
const PAST_TERMS = [2025, 2025, 2024, 2024, 2023, 2023, 2022, 2022, 2021, 2021]
  .map((year, i) => pastTerm(i % 2 ? 'Winter' : 'Spring', year));

async function pastTerms(admin) {
  const terms = [];
  for (const input of PAST_TERMS) {
    const key = { season: input.season, academicYear: input.academicYear };
    if (!await Term.exists(key)) {
      try { await termService.createTerm(input, admin); } catch (error) { console.log(`${key.season} ${key.academicYear} not created: ${error.message}`); }
    }
    terms.push(await Term.findOne(key));
  }
  return terms;
}

// A student's earlier-semester courses, each passed in the term they took it (`terms[n - 1]` is n terms back), plus
// `failed` failed in its own semester. Courses that need a failed course are left for later. An even semester in Winter
// is off-cycle, so its earlier semesters shift one term back to stay in their seasons; a semester-10 student has also
// passed the rest of semester 10 and `electives` electives.
const GRADES = ['A', 'B+', 'A-', 'B', 'C+', 'B-'];
const csSemester = (course) => course.majors.find(m => m.major === 'CS')?.semester;
function history(student, catalogue, terms, { skip = [], failed = [], electives = 0 } = {}) {
  const now = student.currentSemester;
  const last = now >= 10 ? 10 : now - 1;
  const left = new Set([...skip, ...failed].map(c => c.id));
  const blocked = (c) => c.prerequisites.some(p => failed.some(f => f.id === String(p)));
  const core = catalogue.filter(c => c.type !== 'elective' && csSemester(c) <= last && !left.has(c.id) && !blocked(c));
  const chosen = catalogue.filter(c => c.type === 'elective' && csSemester(c) <= last)
    .sort((a, b) => a.code.localeCompare(b.code)).slice(0, electives);
  const termOf = (c) => terms[Math.max(1, now - csSemester(c) + (now % 2 === 0 ? 1 : 0)) - 1];
  return [
    ...[...core, ...chosen].map((c, i) => ({ course: c, term: termOf(c), status: 'completed', grade: GRADES[i % GRADES.length] })),
    ...failed.map(c => ({ course: c, term: termOf(c), status: 'failed', grade: 'F' })),
  ].filter(r => r.term);
}

// Makes the student's records in those earlier terms exactly `wanted`; records of other terms are never touched.
async function rebuild(student, terms, wanted) {
  const key = (course, term, status) => `${course}|${term}|${status}`;
  const want = new Map(wanted.map(w => [key(w.course.id, w.term.id, w.status), w]));
  const existing = await Record.find({ student: student._id, academicTerm: { $in: terms.filter(Boolean).map(t => t._id) } });
  const stale = existing.filter(r => !want.has(key(String(r.course), String(r.academicTerm), r.status)));
  if (stale.length) await Record.deleteMany({ _id: { $in: stale.map(r => r._id) } });
  const kept = new Set(existing.map(r => key(String(r.course), String(r.academicTerm), r.status)));
  const missing = [...want].filter(([k]) => !kept.has(k)).map(([, w]) => ({ student: student._id, course: w.course._id,
    academicTerm: w.term._id, status: w.status, grade: w.grade, examSession: 'regular' }));
  if (missing.length) await Record.insertMany(missing);
}

// Extra lecture groups at the university's 90-minute periods, never overlapping another group of the same course.
// CSEN 301 groups 81-83 are alternatives and 84 has one seat; MATH 301 group 85 meets at the same time as CSEN 301
// group 82, so choosing both shows a clash. [group, day, period, room, seats]
const PERIODS = { 1: ['08:30', '10:00'], 2: ['10:15', '11:45'], 3: ['12:00', '13:30'], 4: ['13:45', '15:15'] };
const GROUPS = {
  'CSEN 301': [[81, 'Tuesday', 1, 'H15', 30], [82, 'Wednesday', 3, 'H17', 30], [83, 'Wednesday', 2, 'H18', 30], [84, 'Sunday', 4, 'H19', 1]],
  'MATH 301': [[85, 'Wednesday', 3, 'H20', 30]],
};

async function offeringFor(course, term, admin, advisor) {
  let offering = await Offering.findOne({ course: course._id, academicTerm: term._id });
  if (offering && !offering.published) throw new Error(`Publish ${course.code} before preparing cases.`);
  if (!offering) {
    offering = await offerings.createCourseOffering({ course: course.id, academicTerm: term.id, instructors: [advisor.id],
      eligibleGroups: [{ major: 'CS', semester: 3 }] }, admin);
    await offerings.setPublication({ academicTerm: term.id, offering: offering.id, published: true });
  }
  return Offering.findById(offering._id);
}

// Adds each group through the offering service (its clash and room checks), or moves one an earlier version wrote.
// Moving keeps the group's id, so the schedules and seats that use it stay as they are. A move that clashes with a
// group not moved yet is retried after the others.
async function placeGroup(offeringId, [groupNumber, day, period, room, maxCapacity]) {
  const [startTime, endTime] = PERIODS[period];
  const offering = await Offering.findById(offeringId);
  const slot = offering.slots.find(s => s.type === 'lecture' && s.groupNumber === groupNumber);
  if (!slot) await offerings.addSlot(offering.id, { type: 'lecture', groupNumber, day, startTime, endTime, room, maxCapacity });
  else if (slot.day !== day || slot.startTime !== startTime || slot.endTime !== endTime || slot.room !== room) {
    await offerings.updateSlot(offering.id, slot.id, { day, startTime, endTime, room, maxCapacity: Math.max(maxCapacity, slot.assignedStudentCount) });
  }
}

async function ensureGroups(offering, specs) {
  let pending = specs;
  while (pending.length) {
    const deferred = [];
    let lastError;
    for (const spec of pending) {
      try { await placeGroup(offering._id, spec); } catch (error) { deferred.push(spec); lastError = error; }
    }
    if (deferred.length === pending.length) throw new Error(`Lecture group ${deferred[0][0]}: ${lastError.message}`);
    pending = deferred;
  }
  return Offering.findById(offering._id);
}

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Evaluation seed cannot run in production.');
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });
  const advisor = await User.findOne({ email: 'nadia.farouk@guc.edu.eg' });
  const coordinator = await User.findOne({ role: 'coordinator', isActive: true });
  const admin = await User.findOne({ role: 'administrator', isActive: true });
  const term = await Term.findOne({ season: 'Winter', academicYear: '2026/2027' });
  if (!advisor || !coordinator || !admin || !term) throw new Error('Run the core seed first.');
  if (term.advisingDeadline <= new Date() || term.swapDeadline <= new Date()) throw new Error('Current term deadlines must allow live demonstrations.');
  const terms = await pastTerms(admin);
  const all = await Course.find({ 'majors.major': 'CS' });
  const course = all.find(c => c.code === 'CSEN 301');
  const lastCourse = all.find(c => c.code === 'CSEN 1001');
  const otherCourse = all.find(c => c.code === 'MATH 301');
  if (!course || !lastCourse || !otherCourse) throw new Error('Missing curriculum courses (CSEN 301, CSEN 1001, MATH 301).');
  // Reserved group numbers avoid changing the existing timetable. Actual assignment fills group 84.
  const offering = await ensureGroups(await offeringFor(course, term, admin, advisor), GROUPS['CSEN 301']);
  const otherOffering = await ensureGroups(await offeringFor(otherCourse, term, admin, advisor), GROUPS['MATH 301']);
  const students = [];
  for (const [i, name, state] of [[8101, 'Seif Hamdy', 'none'], [8102, 'Hana Fawzy', 'empty'],
    [8103, 'Bassel Nader', 'incomplete'], [8104, 'Malak Ashraf', 'complete'],
    [8105, 'Adham Fouad', 'ready'], [8106, 'Reem Hesham', 'processed']]) {
    const user = await account(i, name, advisor);
    students.push(user);
    await rebuild(user, terms, history(user, all, terms));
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
    await rebuild(user, terms, history(user, all, terms, { skip: [lastCourse], electives: 2 }));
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
    await rebuild(user, terms, history(user, all, terms, { failed: [lastCourse], electives: 2 }));
    if (state !== 'eligible' && !await Exit.exists({ student: user._id })) {
      const request = await exits.createRequest(user.id, { courseId: lastCourse.id,
        reason: 'Single remaining failed course; requesting an exit exam to complete graduation requirements.' }, advisor);
      if (state !== 'pending') await exits.decide(request.id, { decision: state === 'approved' ? 'approve' : 'reject',
        note: state === 'approved' ? 'Eligibility reviewed and confirmed.' : 'Please use the next available course offering.' }, coordinator);
    }
  }
  // Semester-5 students who failed CSEN 301 in semester 3 (last Winter), so it is a mandatory course for them.
  for (const [number, name] of [[8401, 'Omar Sameh'], [8402, 'Laila Hamdy']]) {
    const user = await account(number, name, advisor, 'advising_student', 5);
    await rebuild(user, terms, history(user, all, terms, { failed: [course] }));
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
    await rebuild(user, terms, history(user, all, terms));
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
