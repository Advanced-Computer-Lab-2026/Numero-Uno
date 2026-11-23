// Idempotent demo seed for Requirement 120 (Coordinator notifications).
// Sets up 5 eligible advising students under Dr. Nadia Farouk (nadia.farouk@guc.edu.eg / Password123!)
// so every part of Req 120 can be exercised end-to-end in the browser and verified as Coordinator
// Dr. Tarek Zaki (tarek.zaki@guc.edu.eg / Password123!):
//   1. Graduation plan submission         -> Req120 GradPlan Student (61-1201)
//   2. Exit-exam request                  -> Req120 ExitExam Student (61-1202)
//   3. Mandatory-course removal request   -> Req120 Removal Student (61-1203)
//   4. Extra-hours request                -> Req120 ExtraHours Student (61-1204)
//   5. Financial-reversal request         -> Req120 Reversal Student (61-1205)
//
// Safe to re-run: resets only these 5 req120.* demo students and their demo records; leaves all other data intact.
require('dotenv').config({ quiet: true });
const mongoose = require('mongoose');
const User = require('../models/User');
const AcademicTerm = require('../models/AcademicTerm');
const Course = require('../models/Course');
const CourseOffering = require('../models/CourseOffering');
const StudentCourseRecord = require('../models/StudentCourseRecord');
const AdvisingDraft = require('../models/AdvisingDraft');
const GraduationPlan = require('../models/GraduationPlan');
const ExitExamRequest = require('../models/ExitExamRequest');
const MandatoryCourseRemovalRequest = require('../models/MandatoryCourseRemovalRequest');
const ExtraHoursRequest = require('../models/ExtraHoursRequest');
const Notification = require('../models/Notification');
const Wallet = require('../models/Wallet');
const { ExtraHoursCharge, ExtraHoursEntitlement } = require('../models/ExtraHoursSettlement');
const { ROLES } = require('../constants/roles');
const { nextPlanTerms } = require('../utils/graduationPlanRules');

const PASSWORD = process.env.SEED_PASSWORD || 'Password123!';

async function upsertUser(filter, data) {
  let user = await User.findOne(filter);
  if (!user) {
    user = new User({ ...data, password: PASSWORD });
  } else {
    Object.assign(user, data);
    user.password = PASSWORD;
  }
  await user.save();
  return user;
}

async function main() {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is not set in server/.env');
  await mongoose.connect(process.env.MONGO_URI);

  // 1. Ensure Advisor (Dr. Nadia Farouk) and Coordinator (Dr. Tarek Zaki) exist and are active.
  const advisor = await upsertUser(
    { email: 'nadia.farouk@guc.edu.eg' },
    { fullName: 'Dr. Nadia Farouk', email: 'nadia.farouk@guc.edu.eg', role: ROLES.ADVISOR, isActive: true, isAdvisorInSystem: true },
  );
  const coordinator = await upsertUser(
    { email: 'tarek.zaki@guc.edu.eg' },
    { fullName: 'Dr. Tarek Zaki', email: 'tarek.zaki@guc.edu.eg', role: ROLES.COORDINATOR, isActive: true },
  );

  // 2. Ensure a past term (for failed/completed history) and an upcoming active term (advisingDeadline in the future).
  let pastTerm = await AcademicTerm.findOne({ season: 'Spring', academicYear: '2025/2026' });
  if (!pastTerm) {
    pastTerm = await AcademicTerm.create({
      season: 'Spring',
      academicYear: '2025/2026',
      termStart: new Date('2026-02-01T00:00:00.000Z'),
      termEnd: new Date('2026-06-30T00:00:00.000Z'),
      teachingStart: new Date('2026-02-07T00:00:00.000Z'),
      teachingEnd: new Date('2026-06-15T00:00:00.000Z'),
      advisingDeadline: new Date('2026-02-20T21:59:00.000Z'),
      swapDeadline: new Date('2026-02-25T21:59:00.000Z'),
    });
  }

  let activeTerm = await AcademicTerm.findOne({ advisingDeadline: { $gt: new Date() } }).sort({ advisingDeadline: 1 });
  if (!activeTerm) {
    const now = new Date();
    const year = now.getUTCFullYear();
    const in14Days = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);
    const in21Days = new Date(now.getTime() + 21 * 24 * 60 * 60 * 1000);
    activeTerm = await AcademicTerm.create({
      season: 'Winter',
      academicYear: `${year}/${year + 1}`,
      termStart: new Date(`${year}-09-01T00:00:00.000Z`),
      termEnd: new Date(`${year + 1}-01-31T00:00:00.000Z`),
      teachingStart: new Date(`${year}-09-10T00:00:00.000Z`),
      teachingEnd: new Date(`${year + 1}-01-20T00:00:00.000Z`),
      advisingDeadline: in14Days,
      swapDeadline: in21Days,
    });
  }

  // 3. Ensure required CS courses & a published offering for the extra-hours course (MATH 402, 2 credit hours).
  const csCourses = await Course.find({ 'majors.major': 'CS' }).sort({ code: 1 });
  let math402 = csCourses.find((c) => c.code === 'MATH 402');
  if (!math402) {
    math402 = await Course.create({
      code: 'MATH 402',
      name: 'Elective Math',
      creditHours: 2,
      type: 'elective',
      majors: [{ major: 'CS', semester: 5 }, { major: 'DMET', semester: 5 }],
      seasons: ['Winter', 'Spring', 'Summer'],
      prerequisites: [],
    });
  }
  let csen401 = csCourses.find((c) => c.code === 'CSEN 401');
  if (!csen401) {
    csen401 = await Course.create({
      code: 'CSEN 401',
      name: 'Data Structures and Algorithm',
      creditHours: 6,
      type: 'core',
      majors: [{ major: 'CS', semester: 3 }],
      seasons: ['Winter', 'Spring', 'Summer'],
      prerequisites: [],
    });
  }
  let dmet201 = csCourses.find((c) => c.code === 'DMET 201');
  if (!dmet201) {
    dmet201 = await Course.create({
      code: 'DMET 201',
      name: 'Intro to Management',
      creditHours: 4,
      type: 'core',
      majors: [{ major: 'CS', semester: 8 }],
      seasons: ['Winter', 'Spring', 'Summer'],
      prerequisites: [],
    });
  }
  let math801 = csCourses.find((c) => c.code === 'MATH 801');
  if (!math801) {
    math801 = await Course.create({
      code: 'MATH 801',
      name: 'Discrete Mathematics',
      creditHours: 4,
      type: 'core',
      majors: [{ major: 'CS', semester: 9 }],
      seasons: ['Winter', 'Spring', 'Summer'],
      prerequisites: [],
    });
  }

  let math402Offering = await CourseOffering.findOne({ course: math402._id, academicTerm: activeTerm._id });
  if (!math402Offering) {
    math402Offering = await CourseOffering.create({
      course: math402._id,
      academicTerm: activeTerm._id,
      eligibleGroups: [{ major: 'CS', semester: 5 }],
      published: true,
      slots: [
        { type: 'tutorial', groupNumber: 1, day: 'Saturday', startTime: '08:50', endTime: '09:50', room: 'C2.203', maxCapacity: 30 },
      ],
    });
  } else {
    const hasCs5 = math402Offering.eligibleGroups.some((g) => g.major === 'CS' && g.semester === 5);
    if (!hasCs5) math402Offering.eligibleGroups.push({ major: 'CS', semester: 5 });
    math402Offering.published = true;
    await math402Offering.save();
  }

  // 4. Create/reset the 5 dedicated Req 120 advising students under Dr. Nadia Farouk.
  const specs = [
    { email: 'req120.gradplan@student.guc.edu.eg', fullName: 'Req120 GradPlan Student', studentId: '61-1201', currentSemester: 8, gpa: 2.1 },
    { email: 'req120.exitexam@student.guc.edu.eg', fullName: 'Req120 ExitExam Student', studentId: '61-1202', currentSemester: 8, gpa: 2.4 },
    { email: 'req120.removal@student.guc.edu.eg', fullName: 'Req120 Removal Student', studentId: '61-1203', currentSemester: 5, gpa: 2.3 },
    { email: 'req120.extrahours@student.guc.edu.eg', fullName: 'Req120 ExtraHours Student', studentId: '61-1204', currentSemester: 5, gpa: 2.0 },
    { email: 'req120.reversal@student.guc.edu.eg', fullName: 'Req120 Reversal Student', studentId: '61-1205', currentSemester: 5, gpa: 2.0 },
    { email: 'req120.reopen@student.guc.edu.eg', fullName: 'Req120 ReopenReversal Student', studentId: '61-1206', currentSemester: 5, gpa: 2.0 },
  ];

  const students = {};
  for (const spec of specs) {
    const user = await upsertUser(
      { email: spec.email },
      {
        ...spec,
        role: ROLES.ADVISING_STUDENT,
        isActive: true,
        faculty: 'MET',
        major: 'CS',
        academicStanding: 'Good Standing',
        enrollmentStatus: 'Enrolled',
        advisor: advisor._id,
        scheduleStatus: 'Draft',
        blockingStep: 'Advisor review',
        advisingReason: 'Study plan change',
        consecutiveProbationSemesters: 0,
      },
    );
    students[spec.studentId] = user;
  }

  const demoStudentIds = Object.values(students).map((s) => s._id);

  // Clean previous demo records for these 5 students only so re-runs are 100% fresh.
  await Promise.all([
    StudentCourseRecord.deleteMany({ student: { $in: demoStudentIds } }),
    GraduationPlan.deleteMany({ student: { $in: demoStudentIds } }),
    ExitExamRequest.deleteMany({ student: { $in: demoStudentIds } }),
    MandatoryCourseRemovalRequest.deleteMany({ student: { $in: demoStudentIds } }),
    AdvisingDraft.deleteMany({ student: { $in: demoStudentIds } }),
    ExtraHoursRequest.deleteMany({ student: { $in: demoStudentIds } }),
    ExtraHoursCharge.deleteMany({ student: { $in: demoStudentIds } }),
    ExtraHoursEntitlement.deleteMany({ student: { $in: demoStudentIds } }),
    Notification.deleteMany({ message: /Req120 / }),
  ]);

  // --- CASE 1: Graduation Plan ready to submit (61-1201) ---
  const allCsRequired = await Course.find({ 'majors.major': 'CS', type: { $ne: 'elective' } });
  const remainingIds = new Set([String(dmet201._id), String(math801._id)]);
  const completedForGrad = allCsRequired.filter((c) => !remainingIds.has(String(c._id)));
  if (completedForGrad.length > 0) {
    await StudentCourseRecord.create(
      completedForGrad.map((course) => ({
        student: students['61-1201']._id,
        course: course._id,
        academicTerm: pastTerm._id,
        status: 'completed',
        grade: 'B',
        examSession: 'regular',
      })),
    );
  }
  const planWindow = nextPlanTerms();
  await GraduationPlan.create({
    student: students['61-1201']._id,
    createdBy: advisor._id,
    status: 'draft',
    terms: planWindow.map((t, index) => ({
      season: t.season,
      academicYear: t.academicYear,
      courses: index === 0 ? [dmet201._id, math801._id] : [],
    })),
  });

  // --- CASE 2: Exit-Exam Request eligible (61-1202) ---
  // Exactly ONE remaining failed course: DMET 201.
  await StudentCourseRecord.create({
    student: students['61-1202']._id,
    course: dmet201._id,
    academicTerm: pastTerm._id,
    status: 'failed',
    grade: 'F',
    examSession: 'regular',
  });

  // --- CASE 3: Mandatory-Course Removal Request eligible (61-1203) ---
  // Regular-session failure with no makeup -> eligible under first_makeup ground.
  await StudentCourseRecord.create({
    student: students['61-1203']._id,
    course: csen401._id,
    academicTerm: pastTerm._id,
    status: 'failed',
    grade: 'F',
    examSession: 'regular',
  });

  // --- CASE 4: Extra-Hours Request eligible (61-1204) ---
  // Draft in activeTerm, non-probation, no mandatory courses, MATH 402 (2 hrs) eligible & published.
  await AdvisingDraft.create({
    student: students['61-1204']._id,
    academicTerm: activeTerm._id,
    status: 'Draft',
    courses: [],
    history: [{ actor: advisor._id, event: 'Draft created', note: 'Ready for Req 120 extra-hours demo' }],
  });

  // --- CASE 5: Financial-Reversal Request eligible (61-1205) ---
  // Settled Paid extra-hours request + Draft schedule + Wallet so both requesting reversal AND Coordinator refund work.
  await Wallet.findOneAndUpdate(
    { student: students['61-1205']._id },
    { $setOnInsert: { student: students['61-1205']._id, balance: 1000 } },
    { upsert: true },
  );
  const settledRequest = await ExtraHoursRequest.create({
    student: students['61-1205']._id,
    advisor: advisor._id,
    academicTerm: activeTerm._id,
    purpose: 'general',
    courses: [
      {
        course: math402._id,
        code: math402.code,
        name: math402.name,
        hours: math402.creditHours,
        repeated: false,
      },
    ],
    allowance: 30,
    baseHours: 0,
    graduatingWithinYear: false,
    decision: 'Approved',
    responseNote: 'Approved for Req 120 demo.',
    decidedBy: coordinator._id,
    settlementOption: 'Pay Now',
    settlementStatus: 'Paid',
    history: [
      { actor: advisor._id, event: 'Submitted', decision: 'Pending', settlementOption: 'None', settlementStatus: 'Not Applicable' },
      { actor: coordinator._id, event: 'Approved', note: 'Approved for Req 120 demo.', decision: 'Approved', settlementOption: 'None', settlementStatus: 'Awaiting Payment Choice' },
      { actor: students['61-1205']._id, event: 'Paid', note: 'PAY-REQ120-DEMO', decision: 'Approved', settlementOption: 'Pay Now', settlementStatus: 'Paid' },
    ],
  });
  await ExtraHoursCharge.create({
    request: settledRequest._id,
    student: students['61-1205']._id,
    amount: math402.creditHours * 800,
    method: 'Wallet',
    status: 'Paid',
    reference: 'PAY-REQ120-DEMO',
  });
  await ExtraHoursEntitlement.create({
    request: settledRequest._id,
    student: students['61-1205']._id,
    academicTerm: activeTerm._id,
    hours: math402.creditHours,
    courses: [math402._id],
    active: true,
  });
  await AdvisingDraft.create({
    student: students['61-1205']._id,
    academicTerm: activeTerm._id,
    status: 'Draft',
    courses: [{ course: math402._id, offering: math402Offering._id, slots: [], extraRequest: settledRequest._id }],
    history: [{ actor: advisor._id, event: 'Draft created', note: 'Settled extra hours ready for reversal demo' }],
  });

  // --- CASE 5b: Reopening a Processed schedule with an active settled extra-hours charge (61-1206) ---
  await Wallet.findOneAndUpdate(
    { student: students['61-1206']._id },
    { $setOnInsert: { student: students['61-1206']._id, balance: 1000 } },
    { upsert: true },
  );
  const reopenRequest = await ExtraHoursRequest.create({
    student: students['61-1206']._id,
    advisor: advisor._id,
    academicTerm: activeTerm._id,
    purpose: 'general',
    courses: [
      {
        course: math402._id,
        code: math402.code,
        name: math402.name,
        hours: math402.creditHours,
        repeated: false,
      },
    ],
    allowance: 30,
    baseHours: 0,
    graduatingWithinYear: false,
    decision: 'Approved',
    responseNote: 'Approved for Req 120 reopen-reversal demo.',
    decidedBy: coordinator._id,
    settlementOption: 'Pay Now',
    settlementStatus: 'Paid',
    history: [
      { actor: advisor._id, event: 'Submitted', decision: 'Pending', settlementOption: 'None', settlementStatus: 'Not Applicable' },
      { actor: coordinator._id, event: 'Approved', note: 'Approved for Req 120 reopen-reversal demo.', decision: 'Approved', settlementOption: 'None', settlementStatus: 'Awaiting Payment Choice' },
      { actor: students['61-1206']._id, event: 'Paid', note: 'PAY-REQ120-REOPEN', decision: 'Approved', settlementOption: 'Pay Now', settlementStatus: 'Paid' },
    ],
  });
  await ExtraHoursCharge.create({
    request: reopenRequest._id,
    student: students['61-1206']._id,
    amount: math402.creditHours * 800,
    method: 'Wallet',
    status: 'Paid',
    reference: 'PAY-REQ120-REOPEN',
  });
  await ExtraHoursEntitlement.create({
    request: reopenRequest._id,
    student: students['61-1206']._id,
    academicTerm: activeTerm._id,
    hours: math402.creditHours,
    courses: [math402._id],
    active: true,
  });
  await AdvisingDraft.create({
    student: students['61-1206']._id,
    academicTerm: activeTerm._id,
    status: 'Processed',
    version: 1,
    courses: [{ course: math402._id, offering: math402Offering._id, slots: [], extraRequest: reopenRequest._id }],
    history: [
      { actor: advisor._id, event: 'Draft created', note: 'Processed schedule with settled extra hours' },
      { actor: advisor._id, event: 'Processed', note: 'Ready to test Reopen -> Coordinator financial-reversal notification' },
    ],
  });

  console.log('Seeded Req 120 demo data successfully!');
  console.log('Advisor login:     nadia.farouk@guc.edu.eg / ' + PASSWORD);
  console.log('Coordinator login: tarek.zaki@guc.edu.eg / ' + PASSWORD);
  console.log('Active term:      ', `${activeTerm.season} ${activeTerm.academicYear}`, '(deadline:', activeTerm.advisingDeadline.toISOString(), ')');
  console.log('Demo students:');
  console.log('  1.  Graduation plan submission:       Req120 GradPlan Student       (61-1201) — complete draft ready in Graduation plans');
  console.log('  2.  Exit-exam request:                Req120 ExitExam Student       (61-1202) — 1 failed course (DMET 201) ready in Advising students');
  console.log('  3.  Mandatory-course removal request: Req120 Removal Student        (61-1203) — failed CSEN 401 (first_makeup) ready in Academic records');
  console.log('  4.  Extra-hours request:              Req120 ExtraHours Student     (61-1204) — Draft ready in Extra hours & reopening (select MATH 402)');
  console.log('  5a. Financial-reversal request:       Req120 Reversal Student       (61-1205) — Paid request PAY-REQ120-DEMO ready in Extra-hours requests');
  console.log('  5b. Reopen w/ active extra hours:     Req120 ReopenReversal Student (61-1206) — Processed schedule ready to reopen in Extra hours & reopening');
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error('Failed to seed Req 120 demo data:', err);
  process.exit(1);
});
