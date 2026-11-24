// Idempotent demo seed for Requirements 43, 44, 45, 46, 47, and 48 (Advisor / Coordinator slot-change review).
// Sets up 5 diverse slot-change requests across 2 Advisors (Dr. Nadia Farouk & Dr. Karim Mansour), 4 students,
// 2 courses (CSEN 401 & MATH 402), all 4 statuses (Pending, Approved, Rejected, Withdrawn), and distinct dates.
// For the Pending CSEN 401 tutorial request (61-4301), the offering has:
//   - Group 1 (current):   Mon 10:15-11:45 (5/30 assigned)
//   - Group 2 (AVAILABLE): Wed 13:45-15:15 (29/30 assigned -> 1 final seat left, no clash)
//   - Group 3 (CLASH):     Tue 12:00-13:30 (10/30 assigned -> clashes with student's MATH 402 tutorial)
//   - Group 4 (FULL):      Thu 10:15-11:45 (30/30 assigned -> 0 seats left)
//
// Safe to re-run anytime before a live evaluation: resets only the req43.* demo students & their requests/drafts.
require('dotenv').config({ quiet: true });
const mongoose = require('mongoose');
const User = require('../models/User');
const AcademicTerm = require('../models/AcademicTerm');
const Course = require('../models/Course');
const CourseOffering = require('../models/CourseOffering');
const AdvisingDraft = require('../models/AdvisingDraft');
const SlotChangeRequest = require('../models/SlotChangeRequest');
const Notification = require('../models/Notification');
const { ROLES } = require('../constants/roles');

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

function ensureSlot(offering, target) {
  let slot = offering.slots.find((s) => s.type === target.type && s.groupNumber === target.groupNumber);
  if (!slot) {
    offering.slots.push(target);
    slot = offering.slots[offering.slots.length - 1];
  } else {
    slot.day = target.day;
    slot.startTime = target.startTime;
    slot.endTime = target.endTime;
    slot.room = target.room;
    slot.maxCapacity = target.maxCapacity;
    slot.assignedStudentCount = target.assignedStudentCount;
  }
  return slot;
}

async function main() {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is not set in server/.env');
  await mongoose.connect(process.env.MONGO_URI);

  const nadia = await upsertUser(
    { email: 'nadia.farouk@guc.edu.eg' },
    { fullName: 'Dr. Nadia Farouk', email: 'nadia.farouk@guc.edu.eg', role: ROLES.ADVISOR, isActive: true, isAdvisorInSystem: true },
  );
  const karim = await upsertUser(
    { email: 'karim.mansour@guc.edu.eg' },
    { fullName: 'Dr. Karim Mansour', email: 'karim.mansour@guc.edu.eg', role: ROLES.ADVISOR, isActive: true, isAdvisorInSystem: true },
  );
  const tarek = await upsertUser(
    { email: 'tarek.zaki@guc.edu.eg' },
    { fullName: 'Dr. Tarek Zaki', email: 'tarek.zaki@guc.edu.eg', role: ROLES.COORDINATOR, isActive: true },
  );

  let activeTerm = await AcademicTerm.findOne({ advisingDeadline: { $gt: new Date() } }).sort({ advisingDeadline: 1 });
  if (!activeTerm) {
    const now = new Date();
    const year = now.getUTCFullYear();
    activeTerm = await AcademicTerm.create({
      season: 'Winter',
      academicYear: `${year}/${year + 1}`,
      termStart: new Date(`${year}-09-01T00:00:00.000Z`),
      termEnd: new Date(`${year + 1}-01-31T00:00:00.000Z`),
      teachingStart: new Date(`${year}-09-10T00:00:00.000Z`),
      teachingEnd: new Date(`${year + 1}-01-20T00:00:00.000Z`),
      advisingDeadline: new Date(now.getTime() + 10 * 24 * 60 * 60 * 1000),
      swapDeadline: new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000),
    });
  }

  let csen401 = await Course.findOne({ code: 'CSEN 401' });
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
  let math402 = await Course.findOne({ code: 'MATH 402' });
  if (!math402) {
    math402 = await Course.create({
      code: 'MATH 402',
      name: 'Elective Math',
      creditHours: 2,
      type: 'elective',
      majors: [{ major: 'CS', semester: 5 }],
      seasons: ['Winter', 'Spring', 'Summer'],
      prerequisites: [],
    });
  }

  let csenOffering = await CourseOffering.findOne({ course: csen401._id, academicTerm: activeTerm._id });
  if (!csenOffering) {
    csenOffering = new CourseOffering({
      course: csen401._id,
      academicTerm: activeTerm._id,
      eligibleGroups: [{ major: 'CS', semester: 5 }],
      published: true,
      slots: [],
    });
  }
  csenOffering.published = true;
  if (!csenOffering.eligibleGroups.some((g) => g.major === 'CS' && g.semester === 5)) {
    csenOffering.eligibleGroups.push({ major: 'CS', semester: 5 });
  }
  const csenLec1 = ensureSlot(csenOffering, { type: 'lecture', groupNumber: 1, day: 'Sunday', startTime: '08:30', endTime: '10:00', room: 'H13', maxCapacity: 80, assignedStudentCount: 5 });
  const csenTut1 = ensureSlot(csenOffering, { type: 'tutorial', groupNumber: 1, day: 'Monday', startTime: '10:15', endTime: '11:45', room: 'C7.201', maxCapacity: 30, assignedStudentCount: 5 });
  ensureSlot(csenOffering, { type: 'tutorial', groupNumber: 2, day: 'Wednesday', startTime: '13:45', endTime: '15:15', room: 'C7.202', maxCapacity: 30, assignedStudentCount: 29 }); // 1 last seat left (Available)
  ensureSlot(csenOffering, { type: 'tutorial', groupNumber: 3, day: 'Tuesday', startTime: '12:00', endTime: '13:30', room: 'C7.203', maxCapacity: 30, assignedStudentCount: 10 }); // Clashes with MATH 402 Tut 2
  ensureSlot(csenOffering, { type: 'tutorial', groupNumber: 4, day: 'Thursday', startTime: '10:15', endTime: '11:45', room: 'C7.204', maxCapacity: 30, assignedStudentCount: 30 }); // Full (0 seats left)
  await csenOffering.save();

  let mathOffering = await CourseOffering.findOne({ course: math402._id, academicTerm: activeTerm._id });
  if (!mathOffering) {
    mathOffering = new CourseOffering({
      course: math402._id,
      academicTerm: activeTerm._id,
      eligibleGroups: [{ major: 'CS', semester: 5 }],
      published: true,
      slots: [],
    });
  }
  mathOffering.published = true;
  if (!mathOffering.eligibleGroups.some((g) => g.major === 'CS' && g.semester === 5)) {
    mathOffering.eligibleGroups.push({ major: 'CS', semester: 5 });
  }
  const mathTut1 = ensureSlot(mathOffering, { type: 'tutorial', groupNumber: 1, day: 'Saturday', startTime: '08:50', endTime: '10:20', room: 'C2.203', maxCapacity: 30, assignedStudentCount: 4 });
  const mathTut2 = ensureSlot(mathOffering, { type: 'tutorial', groupNumber: 2, day: 'Tuesday', startTime: '12:00', endTime: '13:30', room: 'C2.204', maxCapacity: 30, assignedStudentCount: 6 });
  await mathOffering.save();

  const student1 = await upsertUser(
    { email: 'req43.nadia.one@student.guc.edu.eg' },
    {
      fullName: 'Req43 Nadia StudentOne',
      email: 'req43.nadia.one@student.guc.edu.eg',
      studentId: '61-4301',
      role: ROLES.ADVISING_STUDENT,
      isActive: true,
      faculty: 'MET',
      major: 'CS',
      currentSemester: 5,
      gpa: 2.1,
      academicStanding: 'Good Standing',
      enrollmentStatus: 'Enrolled',
      advisor: nadia._id,
      scheduleStatus: 'Change Request Pending',
      blockingStep: 'Advisor review',
      pendingRequestType: 'Slot change',
      advisingReason: 'Study plan change',
    },
  );
  const student2 = await upsertUser(
    { email: 'req43.nadia.two@student.guc.edu.eg' },
    {
      fullName: 'Req43 Nadia StudentTwo',
      email: 'req43.nadia.two@student.guc.edu.eg',
      studentId: '61-4302',
      role: ROLES.ADVISING_STUDENT,
      isActive: true,
      faculty: 'MET',
      major: 'CS',
      currentSemester: 5,
      gpa: 2.3,
      academicStanding: 'Good Standing',
      enrollmentStatus: 'Enrolled',
      advisor: nadia._id,
      scheduleStatus: 'Ready for Student Review',
      blockingStep: 'Student review',
      advisingReason: 'Study plan change',
    },
  );
  const student3 = await upsertUser(
    { email: 'req43.karim.one@student.guc.edu.eg' },
    {
      fullName: 'Req43 Karim Student',
      email: 'req43.karim.one@student.guc.edu.eg',
      studentId: '61-4303',
      role: ROLES.ADVISING_STUDENT,
      isActive: true,
      faculty: 'MET',
      major: 'CS',
      currentSemester: 5,
      gpa: 2.4,
      academicStanding: 'Good Standing',
      enrollmentStatus: 'Enrolled',
      advisor: karim._id,
      scheduleStatus: 'Ready for Student Review',
      blockingStep: 'Student review',
      advisingReason: 'Study plan change',
    },
  );
  const student4 = await upsertUser(
    { email: 'req43.karim.two@student.guc.edu.eg' },
    {
      fullName: 'Req43 Karim Pending',
      email: 'req43.karim.two@student.guc.edu.eg',
      studentId: '61-4304',
      role: ROLES.ADVISING_STUDENT,
      isActive: true,
      faculty: 'MET',
      major: 'CS',
      currentSemester: 5,
      gpa: 2.5,
      academicStanding: 'Good Standing',
      enrollmentStatus: 'Enrolled',
      advisor: karim._id,
      scheduleStatus: 'Change Request Pending',
      blockingStep: 'Advisor review',
      pendingRequestType: 'Slot change',
      advisingReason: 'Study plan change',
    },
  );

  const demoIds = [student1._id, student2._id, student3._id, student4._id];
  await Promise.all([
    SlotChangeRequest.deleteMany({ student: { $in: demoIds } }),
    AdvisingDraft.deleteMany({ student: { $in: demoIds } }),
    Notification.deleteMany({ recipient: { $in: demoIds }, type: 'slot_change' }),
  ]);

  const [draft1, draft2, draft3, draft4] = await AdvisingDraft.create([
    {
      student: student1._id,
      academicTerm: activeTerm._id,
      status: 'Ready for Student Review',
      courses: [
        { course: csen401._id, offering: csenOffering._id, slots: [csenLec1._id, csenTut1._id] },
        { course: math402._id, offering: mathOffering._id, slots: [mathTut2._id] },
      ],
    },
    {
      student: student2._id,
      academicTerm: activeTerm._id,
      status: 'Ready for Student Review',
      courses: [{ course: math402._id, offering: mathOffering._id, slots: [mathTut2._id] }],
    },
    {
      student: student3._id,
      academicTerm: activeTerm._id,
      status: 'Ready for Student Review',
      courses: [{ course: math402._id, offering: mathOffering._id, slots: [mathTut1._id] }],
    },
    {
      student: student4._id,
      academicTerm: activeTerm._id,
      status: 'Ready for Student Review',
      courses: [{ course: math402._id, offering: mathOffering._id, slots: [mathTut1._id] }],
    },
  ]);

  const snap = (slot) => ({
    slotId: slot._id,
    groupNumber: slot.groupNumber,
    day: slot.day,
    startTime: slot.startTime,
    endTime: slot.endTime,
    room: slot.room,
  });

  await SlotChangeRequest.create([
    {
      student: student1._id,
      draft: draft1._id,
      academicTerm: activeTerm._id,
      course: csen401._id,
      offering: csenOffering._id,
      componentType: 'tutorial',
      currentSlot: snap(csenTut1),
      note: 'Prefer afternoon Wednesday tutorial if available.',
      status: 'Pending',
      createdAt: new Date('2026-11-22T10:00:00.000Z'),
    },
    {
      student: student2._id,
      draft: draft2._id,
      academicTerm: activeTerm._id,
      course: math402._id,
      offering: mathOffering._id,
      componentType: 'tutorial',
      currentSlot: snap(mathTut1),
      note: 'Prefer Tuesday slot if seats are available.',
      status: 'Approved',
      replacementSlot: snap(mathTut2),
      responseNote: 'Moved to tutorial group 2.',
      respondedBy: nadia._id,
      respondedAt: new Date('2026-11-19T09:00:00.000Z'),
      createdAt: new Date('2026-11-18T11:00:00.000Z'),
    },
    {
      student: student1._id,
      draft: draft1._id,
      academicTerm: activeTerm._id,
      course: csen401._id,
      offering: csenOffering._id,
      componentType: 'lecture',
      currentSlot: snap(csenLec1),
      note: 'No longer needed.',
      status: 'Withdrawn',
      withdrawnAt: new Date('2026-11-15T15:00:00.000Z'),
      createdAt: new Date('2026-11-15T09:00:00.000Z'),
    },
    {
      student: student3._id,
      draft: draft3._id,
      academicTerm: activeTerm._id,
      course: math402._id,
      offering: mathOffering._id,
      componentType: 'tutorial',
      currentSlot: snap(mathTut1),
      note: 'Morning slot conflicts with commute.',
      status: 'Rejected',
      responseNote: 'Alternative groups are at capacity.',
      respondedBy: tarek._id,
      respondedAt: new Date('2026-11-21T14:00:00.000Z'),
      createdAt: new Date('2026-11-20T12:00:00.000Z'),
    },
    {
      student: student4._id,
      draft: draft4._id,
      academicTerm: activeTerm._id,
      course: math402._id,
      offering: mathOffering._id,
      componentType: 'tutorial',
      currentSlot: snap(mathTut1),
      note: 'Requesting Tuesday tutorial group.',
      status: 'Pending',
      createdAt: new Date('2026-11-23T10:00:00.000Z'),
    },
  ]);

  console.log('Seeded Req 43-48 demo data successfully!');
  console.log('Advisor 1 login:   nadia.farouk@guc.edu.eg / ' + PASSWORD);
  console.log('Advisor 2 login:   karim.mansour@guc.edu.eg / ' + PASSWORD);
  console.log('Coordinator login: tarek.zaki@guc.edu.eg / ' + PASSWORD);
  console.log('Demo requests:');
  console.log('  1. Req43 Nadia StudentOne (61-4301) | Dr. Nadia Farouk  | CSEN 401 tutorial | Pending   | 2026-11-22 (Great for Req 47 compare & Req 48 APPROVE: Grp 2 has 1 seat left, Grp 3 clashes w/ MATH 402, Grp 4 is Full)');
  console.log('  2. Req43 Nadia StudentTwo (61-4302) | Dr. Nadia Farouk  | MATH 402 tutorial | Approved  | 2026-11-18');
  console.log('  3. Req43 Nadia StudentOne (61-4301) | Dr. Nadia Farouk  | CSEN 401 lecture  | Withdrawn | 2026-11-15');
  console.log('  4. Req43 Karim Student    (61-4303) | Dr. Karim Mansour | MATH 402 tutorial | Rejected  | 2026-11-20');
  console.log('  5. Req43 Karim Pending    (61-4304) | Dr. Karim Mansour | MATH 402 tutorial | Pending   | 2026-11-23 (Great for Dr. Karim / Coordinator to test Req 48 REJECT)');
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error('Failed to seed Req 43-48 demo data:', err);
  process.exit(1);
});
