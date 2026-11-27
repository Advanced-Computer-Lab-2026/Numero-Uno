// Idempotent demo seed for Requirements 35-42:
//   Req 40-42: Advising Students' slot-change requests (student side: submit, view, withdraw)
//   Req 35-39: Normal Students' whole-schedule swap requests (submit, view, complete, withdraw)
//
// Creates:
//   • 5 pending slot-change requests across 3 advisors and 3 courses, including Dr. Salma Adel.
//     None for student 58-1008 (Mahmoud Tawfik).
//   • 2 open swap requests:
//       - req3539.match.a (G-R35M1) wants req3539.match.b's group (G-R35M2) — same courses, accept succeeds.
//       - req3539.mismatch.a (G-R35X1) wants req3539.mismatch.b's group (G-R35X2) — different courses, accept fails.
//
// Safe to re-run: only touches req3542.* (slot-change) and req3539.* (swap) student records.
// Never deletes records for any other student, advisor, course, offering, or term.
// Run on the local replica set only (MONGO_URI from server/.env).
require('dotenv').config({ quiet: true });
const mongoose = require('mongoose');
const User = require('../models/User');
const AcademicTerm = require('../models/AcademicTerm');
const Course = require('../models/Course');
const CourseOffering = require('../models/CourseOffering');
const AdvisingDraft = require('../models/AdvisingDraft');
const SlotChangeRequest = require('../models/SlotChangeRequest');
const ScheduleTemplate = require('../models/ScheduleTemplate');
const ScheduleAssignment = require('../models/ScheduleAssignment');
const SwapRequest = require('../models/SwapRequest');
const { ROLES } = require('../constants/roles');
const { SWAP_STATUS } = require('../utils/swapRules');

const PASSWORD = process.env.SEED_PASSWORD || 'Password123!';

// Upsert a user: create or update, always rehash the password via the save hook.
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

// Upsert a slot inside an offering's slots array (find by type + groupNumber, update if found).
function ensureSlot(offering, target) {
  let slot = offering.slots.find((s) => s.type === target.type && s.groupNumber === target.groupNumber);
  if (!slot) {
    offering.slots.push(target);
    slot = offering.slots[offering.slots.length - 1];
  } else {
    Object.assign(slot, target);
  }
  return slot;
}

// Snapshot of an offering slot for a SlotChangeRequest's currentSlot field.
const snap = (slot) => ({
  slotId: slot._id,
  groupNumber: slot.groupNumber,
  day: slot.day,
  startTime: slot.startTime,
  endTime: slot.endTime,
  room: slot.room,
});

async function main() {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is not set in server/.env');
  await mongoose.connect(process.env.MONGO_URI);

  // ---- Advisors ----------------------------------------------------------------
  const salma = await upsertUser(
    { email: 'salma.adel@guc.edu.eg' },
    { fullName: 'Dr. Salma Adel', email: 'salma.adel@guc.edu.eg', role: ROLES.ADVISOR, isActive: true, isAdvisorInSystem: true },
  );
  const nadia = await upsertUser(
    { email: 'nadia.farouk@guc.edu.eg' },
    { fullName: 'Dr. Nadia Farouk', email: 'nadia.farouk@guc.edu.eg', role: ROLES.ADVISOR, isActive: true, isAdvisorInSystem: true },
  );
  const karim = await upsertUser(
    { email: 'karim.mansour@guc.edu.eg' },
    { fullName: 'Dr. Karim Mansour', email: 'karim.mansour@guc.edu.eg', role: ROLES.ADVISOR, isActive: true, isAdvisorInSystem: true },
  );

  // ---- Active term (slot-change and swap both need their deadlines in the future) ----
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
  if (activeTerm.swapDeadline <= new Date()) {
    throw new Error(
      `Active term "${activeTerm.season} ${activeTerm.academicYear}" swapDeadline has passed. ` +
        'Update the term first so live swap demos work.',
    );
  }

  // Timestamps for demo records: spread over the past few days relative to when the script runs,
  // so they always fall within (or just before) whatever the active term is.
  const daysAgo = (n, extraHours = 0) =>
    new Date(Date.now() - (n * 24 + extraHours) * 60 * 60 * 1000);

  // =========================================================================
  // SLOT-CHANGE REQUESTS (Req 40-42)
  // =========================================================================

  // ---- Courses for slot-change demos ----
  let csen401 = await Course.findOne({ code: 'CSEN 401' });
  if (!csen401) {
    csen401 = await Course.create({
      code: 'CSEN 401',
      name: 'Data Structures and Algorithm',
      creditHours: 6,
      type: 'core',
      majors: [{ major: 'CS', semester: 5 }],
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

  // ---- CSEN 401 offering (slot-change demo uses groups 1-2) ----
  let csen401Offering = await CourseOffering.findOne({ course: csen401._id, academicTerm: activeTerm._id });
  if (!csen401Offering) {
    csen401Offering = new CourseOffering({
      course: csen401._id,
      academicTerm: activeTerm._id,
      eligibleGroups: [{ major: 'CS', semester: 5 }],
      published: true,
      slots: [],
    });
  }
  csen401Offering.published = true;
  if (!csen401Offering.eligibleGroups.some((g) => g.major === 'CS' && g.semester === 5)) {
    csen401Offering.eligibleGroups.push({ major: 'CS', semester: 5 });
  }
  const c401Lec1 = ensureSlot(csen401Offering, {
    type: 'lecture', groupNumber: 1, day: 'Sunday', startTime: '08:30', endTime: '10:00',
    room: 'H13', maxCapacity: 80, assignedStudentCount: 5,
  });
  const c401Tut1 = ensureSlot(csen401Offering, {
    type: 'tutorial', groupNumber: 1, day: 'Monday', startTime: '10:15', endTime: '11:45',
    room: 'C7.201', maxCapacity: 30, assignedStudentCount: 5,
  });
  const c401Tut2 = ensureSlot(csen401Offering, {
    type: 'tutorial', groupNumber: 2, day: 'Wednesday', startTime: '13:45', endTime: '15:15',
    room: 'C7.202', maxCapacity: 30, assignedStudentCount: 10,
  });
  await csen401Offering.save();

  // ---- MATH 402 offering (tutorial groups 1-2) ----
  let math402Offering = await CourseOffering.findOne({ course: math402._id, academicTerm: activeTerm._id });
  if (!math402Offering) {
    math402Offering = new CourseOffering({
      course: math402._id,
      academicTerm: activeTerm._id,
      eligibleGroups: [{ major: 'CS', semester: 5 }],
      published: true,
      slots: [],
    });
  }
  math402Offering.published = true;
  if (!math402Offering.eligibleGroups.some((g) => g.major === 'CS' && g.semester === 5)) {
    math402Offering.eligibleGroups.push({ major: 'CS', semester: 5 });
  }
  const m402Tut1 = ensureSlot(math402Offering, {
    type: 'tutorial', groupNumber: 1, day: 'Saturday', startTime: '08:50', endTime: '10:20',
    room: 'C2.203', maxCapacity: 30, assignedStudentCount: 4,
  });
  const m402Tut2 = ensureSlot(math402Offering, {
    type: 'tutorial', groupNumber: 2, day: 'Tuesday', startTime: '12:00', endTime: '13:30',
    room: 'C2.204', maxCapacity: 30, assignedStudentCount: 6,
  });
  await math402Offering.save();

  // ---- Advising students for slot-change requests ----
  const sc1 = await upsertUser(
    { email: 'hana.ragab@student.guc.edu.eg' },
    {
      fullName: 'Hana Ragab', email: 'hana.ragab@student.guc.edu.eg',
      studentId: '61-3541', role: ROLES.ADVISING_STUDENT, isActive: true,
      faculty: 'MET', major: 'CS', currentSemester: 5, gpa: 2.2,
      academicStanding: 'Good Standing', enrollmentStatus: 'Enrolled',
      advisor: salma._id, scheduleStatus: 'Change Request Pending',
      blockingStep: 'Advisor review', pendingRequestType: 'Slot change',
      advisingReason: 'Part-time job scheduling conflict',
    },
  );
  const sc2 = await upsertUser(
    { email: 'sherif.badr@student.guc.edu.eg' },
    {
      fullName: 'Sherif Badr', email: 'sherif.badr@student.guc.edu.eg',
      studentId: '61-3542', role: ROLES.ADVISING_STUDENT, isActive: true,
      faculty: 'MET', major: 'CS', currentSemester: 5, gpa: 2.5,
      academicStanding: 'Good Standing', enrollmentStatus: 'Enrolled',
      advisor: salma._id, scheduleStatus: 'Change Request Pending',
      blockingStep: 'Advisor review', pendingRequestType: 'Slot change',
      advisingReason: 'Tutorial clash with another course',
    },
  );
  const sc3 = await upsertUser(
    { email: 'iman.zaki@student.guc.edu.eg' },
    {
      fullName: 'Iman Zaki', email: 'iman.zaki@student.guc.edu.eg',
      studentId: '61-3543', role: ROLES.ADVISING_STUDENT, isActive: true,
      faculty: 'MET', major: 'CS', currentSemester: 5, gpa: 2.8,
      academicStanding: 'Good Standing', enrollmentStatus: 'Enrolled',
      advisor: nadia._id, scheduleStatus: 'Change Request Pending',
      blockingStep: 'Advisor review', pendingRequestType: 'Slot change',
      advisingReason: 'Early-morning commute difficulty',
    },
  );
  const sc4 = await upsertUser(
    { email: 'ramy.abdelaziz@student.guc.edu.eg' },
    {
      fullName: 'Ramy Abdelaziz', email: 'ramy.abdelaziz@student.guc.edu.eg',
      studentId: '61-3544', role: ROLES.ADVISING_STUDENT, isActive: true,
      faculty: 'MET', major: 'CS', currentSemester: 5, gpa: 2.1,
      academicStanding: 'Good Standing', enrollmentStatus: 'Enrolled',
      advisor: karim._id, scheduleStatus: 'Change Request Pending',
      blockingStep: 'Advisor review', pendingRequestType: 'Slot change',
      advisingReason: 'Tuesday slot overlaps an approved commitment',
    },
  );
  const sc5 = await upsertUser(
    { email: 'dina.khalifa@student.guc.edu.eg' },
    {
      fullName: 'Dina Khalifa', email: 'dina.khalifa@student.guc.edu.eg',
      studentId: '61-3545', role: ROLES.ADVISING_STUDENT, isActive: true,
      faculty: 'MET', major: 'CS', currentSemester: 5, gpa: 2.9,
      academicStanding: 'Good Standing', enrollmentStatus: 'Enrolled',
      advisor: karim._id, scheduleStatus: 'Change Request Pending',
      blockingStep: 'Advisor review', pendingRequestType: 'Slot change',
      advisingReason: 'Prefers Wednesday afternoon over Monday morning',
    },
  );
  const scStudents = [sc1, sc2, sc3, sc4, sc5];

  // ---- AdvisingDrafts (Ready for Student Review) — skip if already exists ----
  // draft.courses[n].slots must include the slotId the student is changing FROM.
  async function ensureDraft(student, courses) {
    let draft = await AdvisingDraft.findOne({ student: student._id, academicTerm: activeTerm._id });
    if (!draft) {
      draft = await AdvisingDraft.create({ student: student._id, academicTerm: activeTerm._id, status: 'Ready for Student Review', courses });
    }
    return draft;
  }
  const draft1 = await ensureDraft(sc1, [{ course: csen401._id, offering: csen401Offering._id, slots: [c401Tut1._id] }]);
  const draft2 = await ensureDraft(sc2, [{ course: math402._id, offering: math402Offering._id, slots: [m402Tut1._id] }]);
  const draft3 = await ensureDraft(sc3, [{ course: csen401._id, offering: csen401Offering._id, slots: [c401Lec1._id, c401Tut2._id] }]);
  const draft4 = await ensureDraft(sc4, [{ course: math402._id, offering: math402Offering._id, slots: [m402Tut2._id] }]);
  const draft5 = await ensureDraft(sc5, [
    { course: csen401._id, offering: csen401Offering._id, slots: [c401Tut2._id, c401Lec1._id] },
    { course: math402._id, offering: math402Offering._id, slots: [m402Tut1._id] },
  ]);

  // ---- 5 Pending slot-change requests — skip if already exists ----
  async function ensureSlotChangeRequest(fields) {
    const existing = await SlotChangeRequest.findOne({ draft: fields.draft, offering: fields.offering, componentType: fields.componentType, status: 'Pending' });
    if (!existing) await SlotChangeRequest.create(fields);
  }
  await ensureSlotChangeRequest({ student: sc1._id, draft: draft1._id, academicTerm: activeTerm._id, course: csen401._id, offering: csen401Offering._id, componentType: 'tutorial', currentSlot: snap(c401Tut1), note: 'Tuesday afternoon would fit better with my part-time job.', status: 'Pending', createdAt: daysAgo(3, 9) });
  await ensureSlotChangeRequest({ student: sc2._id, draft: draft2._id, academicTerm: activeTerm._id, course: math402._id, offering: math402Offering._id, componentType: 'tutorial', currentSlot: snap(m402Tut1), note: 'Group 2 on Tuesday avoids a clash with my CSEN course.', status: 'Pending', createdAt: daysAgo(3, 7) });
  await ensureSlotChangeRequest({ student: sc3._id, draft: draft3._id, academicTerm: activeTerm._id, course: csen401._id, offering: csen401Offering._id, componentType: 'lecture', currentSlot: snap(c401Lec1), note: 'Sunday 08:30 is very early given my commute; any later slot would help.', status: 'Pending', createdAt: daysAgo(2, 8) });
  await ensureSlotChangeRequest({ student: sc4._id, draft: draft4._id, academicTerm: activeTerm._id, course: math402._id, offering: math402Offering._id, componentType: 'tutorial', currentSlot: snap(m402Tut2), note: 'Tuesday 12:00 overlaps an approved external commitment. Saturday group 1 preferred.', status: 'Pending', createdAt: daysAgo(2, 5) });
  await ensureSlotChangeRequest({ student: sc5._id, draft: draft5._id, academicTerm: activeTerm._id, course: csen401._id, offering: csen401Offering._id, componentType: 'tutorial', currentSlot: snap(c401Tut2), note: 'Group 1 on Monday would work better with the rest of my schedule.', status: 'Pending', createdAt: daysAgo(1, 2) });

  // =========================================================================
  // SWAP REQUESTS (Req 35-39)
  // =========================================================================

  // ---- CSEN 301 for swap templates ----
  let csen301 = await Course.findOne({ code: 'CSEN 301' });
  if (!csen301) {
    csen301 = await Course.create({
      code: 'CSEN 301',
      name: 'Data Structures and Algorithms',
      creditHours: 6,
      type: 'core',
      majors: [{ major: 'CS', semester: 3 }],
      seasons: ['Winter', 'Spring', 'Summer'],
      prerequisites: [],
    });
  }

  // ---- CSEN 301 offering (may already exist from seedEvaluationReadiness) ----
  // Ensure at least 2 lecture slots so the two match templates can reference different ones.
  let csen301Offering = await CourseOffering.findOne({ course: csen301._id, academicTerm: activeTerm._id });
  if (!csen301Offering) {
    csen301Offering = new CourseOffering({
      course: csen301._id,
      academicTerm: activeTerm._id,
      eligibleGroups: [{ major: 'CS', semester: 3 }],
      published: true,
      slots: [],
    });
  }
  csen301Offering.published = true;
  if (!csen301Offering.eligibleGroups.some((g) => g.major === 'CS' && g.semester === 3)) {
    csen301Offering.eligibleGroups.push({ major: 'CS', semester: 3 });
  }
  // Groups 10 and 11 are reserved for this seed; they never collide with the evaluation-readiness groups (81-84).
  const c301Lec10 = ensureSlot(csen301Offering, {
    type: 'lecture', groupNumber: 10, day: 'Sunday', startTime: '10:15', endTime: '11:45',
    room: 'H10', maxCapacity: 30, assignedStudentCount: 1,
  });
  const c301Lec11 = ensureSlot(csen301Offering, {
    type: 'lecture', groupNumber: 11, day: 'Tuesday', startTime: '10:15', endTime: '11:45',
    room: 'H11', maxCapacity: 30, assignedStudentCount: 2,
  });
  await csen301Offering.save();

  // ---- Normal students for swap requests ----
  const sw1 = await upsertUser(
    { email: 'req3539.match.a@student.guc.edu.eg' },
    {
      fullName: 'Req3539 Match Student-A', email: 'req3539.match.a@student.guc.edu.eg',
      studentId: '58-3501', role: ROLES.NORMAL_STUDENT, isActive: true,
      faculty: 'MET', major: 'CS', currentSemester: 3, gpa: 2.6,
      academicStanding: 'Good Standing', enrollmentStatus: 'Enrolled',
      scheduleStatus: 'Schedule Assigned', studyGroup: 'G-R35M1',
    },
  );
  const sw2 = await upsertUser(
    { email: 'req3539.match.b@student.guc.edu.eg' },
    {
      fullName: 'Req3539 Match Student-B', email: 'req3539.match.b@student.guc.edu.eg',
      studentId: '58-3502', role: ROLES.NORMAL_STUDENT, isActive: true,
      faculty: 'MET', major: 'CS', currentSemester: 3, gpa: 2.3,
      academicStanding: 'Good Standing', enrollmentStatus: 'Enrolled',
      scheduleStatus: 'Schedule Assigned', studyGroup: 'G-R35M2',
    },
  );
  const sw3 = await upsertUser(
    { email: 'req3539.mismatch.a@student.guc.edu.eg' },
    {
      fullName: 'Req3539 Mismatch Student-A', email: 'req3539.mismatch.a@student.guc.edu.eg',
      studentId: '58-3503', role: ROLES.NORMAL_STUDENT, isActive: true,
      faculty: 'MET', major: 'CS', currentSemester: 3, gpa: 2.0,
      academicStanding: 'Good Standing', enrollmentStatus: 'Enrolled',
      scheduleStatus: 'Schedule Assigned', studyGroup: 'G-R35X1',
    },
  );
  const sw4 = await upsertUser(
    { email: 'req3539.mismatch.b@student.guc.edu.eg' },
    {
      fullName: 'Req3539 Mismatch Student-B', email: 'req3539.mismatch.b@student.guc.edu.eg',
      studentId: '58-3504', role: ROLES.NORMAL_STUDENT, isActive: true,
      faculty: 'MET', major: 'CS', currentSemester: 3, gpa: 2.7,
      academicStanding: 'Good Standing', enrollmentStatus: 'Enrolled',
      scheduleStatus: 'Schedule Assigned', studyGroup: 'G-R35X2',
    },
  );
  const swStudents = [sw1, sw2, sw3, sw4];

  // ---- ScheduleTemplates for swap demo ----
  // Match pair: G-R35M1 and G-R35M2 have exactly the same course codes (CSEN 301 + MATH 402).
  // Mismatch pair: G-R35X1 has CSEN 301 only; G-R35X2 has CSEN 301 + MATH 402.
  async function upsertTemplate(studyGroup, entries) {
    return ScheduleTemplate.findOneAndUpdate(
      { academicTerm: activeTerm._id, major: 'CS', semester: 3, studyGroup },
      { $set: { academicTerm: activeTerm._id, major: 'CS', semester: 3, studyGroup, published: true, entries } },
      { upsert: true, new: true },
    );
  }

  const tmplM1 = await upsertTemplate('G-R35M1', [
    { offering: csen301Offering._id, lectureSlot: c301Lec10._id, tutorialSlot: null, labSlot: null },
    { offering: math402Offering._id, lectureSlot: null, tutorialSlot: m402Tut1._id, labSlot: null },
  ]);
  const tmplM2 = await upsertTemplate('G-R35M2', [
    { offering: csen301Offering._id, lectureSlot: c301Lec11._id, tutorialSlot: null, labSlot: null },
    { offering: math402Offering._id, lectureSlot: null, tutorialSlot: m402Tut2._id, labSlot: null },
  ]);
  const tmplX1 = await upsertTemplate('G-R35X1', [
    { offering: csen301Offering._id, lectureSlot: c301Lec10._id, tutorialSlot: null, labSlot: null },
  ]);
  const tmplX2 = await upsertTemplate('G-R35X2', [
    { offering: csen301Offering._id, lectureSlot: c301Lec11._id, tutorialSlot: null, labSlot: null },
    { offering: math402Offering._id, lectureSlot: null, tutorialSlot: m402Tut2._id, labSlot: null },
  ]);

  // ---- ScheduleAssignments — skip if already exists ----
  async function ensureAssignment(student, template) {
    const existing = await ScheduleAssignment.findOne({ student: student._id, academicTerm: activeTerm._id });
    if (!existing) await ScheduleAssignment.create({ student: student._id, academicTerm: activeTerm._id, template: template._id });
  }
  await ensureAssignment(sw1, tmplM1);
  await ensureAssignment(sw2, tmplM2);
  await ensureAssignment(sw3, tmplX1);
  await ensureAssignment(sw4, tmplX2);

  // ---- Open SwapRequests ----
  // Match:    sw1 (G-R35M1) wants G-R35M2  → both have CSEN 301 + MATH 402 → accept succeeds.
  // Mismatch: sw3 (G-R35X1) wants G-R35X2  → G-R35X1 has only CSEN 301 vs. G-R35X2 CSEN 301 + MATH 402 → accept fails.
  // The mismatch request is inserted directly (not via service) because the service would correctly refuse
  // submitting a request for an ineligible group at submission time.
  // ---- Open SwapRequests — skip if already exists ----
  async function ensureSwapRequest(fields) {
    const existing = await SwapRequest.findOne({ requester: fields.requester, academicTerm: fields.academicTerm, status: SWAP_STATUS.OPEN });
    if (!existing) await SwapRequest.create(fields);
  }
  await ensureSwapRequest({ requester: sw1._id, academicTerm: activeTerm._id, currentTemplate: tmplM1._id, desiredTemplates: [tmplM2._id], status: SWAP_STATUS.OPEN, createdAt: daysAgo(2, 6) });
  await ensureSwapRequest({ requester: sw3._id, academicTerm: activeTerm._id, currentTemplate: tmplX1._id, desiredTemplates: [tmplX2._id], status: SWAP_STATUS.OPEN, createdAt: daysAgo(1, 4) });

  // =========================================================================
  // Summary
  // =========================================================================
  console.log('\n=== Req 35-42 Demo Data Created ===\n');
  console.log('Advisor logins (password: ' + PASSWORD + '):');
  console.log('  salma.adel@guc.edu.eg     Dr. Salma Adel');
  console.log('  nadia.farouk@guc.edu.eg   Dr. Nadia Farouk');
  console.log('  karim.mansour@guc.edu.eg  Dr. Karim Mansour');
  console.log('\nActive term:', `${activeTerm.season} ${activeTerm.academicYear}`,
    '| advisingDeadline:', activeTerm.advisingDeadline.toISOString(),
    '| swapDeadline:', activeTerm.swapDeadline.toISOString());

  console.log('\n--- Slot-change requests (Req 40-42) ---');
  console.log('All 5 are Pending. Advisor can approve/reject via Req 48 (run seed:req43 for that side).');
  console.log('');
  console.log('  #  Student (ID)              Email                                      Advisor            Course     Type      Slot                 Note');
  console.log('  -  ------------------------  -----------------------------------------  -----------------  ---------  --------  -------------------  -----');
  console.log(`  1  ${sc1.fullName.padEnd(24)}  ${sc1.email.padEnd(41)}  Dr. Salma Adel     CSEN 401   tutorial  Mon 10:15 Grp 1      Part-time job`);
  console.log(`  2  ${sc2.fullName.padEnd(24)}  ${sc2.email.padEnd(41)}  Dr. Salma Adel     MATH 402   tutorial  Sat 08:50 Grp 1      Course clash`);
  console.log(`  3  ${sc3.fullName.padEnd(24)}  ${sc3.email.padEnd(41)}  Dr. Nadia Farouk   CSEN 401   lecture   Sun 08:30 Grp 1      Early commute`);
  console.log(`  4  ${sc4.fullName.padEnd(24)}  ${sc4.email.padEnd(41)}  Dr. Karim Mansour  MATH 402   tutorial  Tue 12:00 Grp 2      External clash`);
  console.log(`  5  ${sc5.fullName.padEnd(24)}  ${sc5.email.padEnd(41)}  Dr. Karim Mansour  CSEN 401   tutorial  Wed 13:45 Grp 2      Prefers Grp 1`);

  console.log('\n--- Swap requests (Req 35-39) ---');
  console.log('');
  console.log('  #  Requester (ID)                          Group    Wants     Courses                   Accept result');
  console.log('  -  ----------------------------------------  -------  --------  ------------------------  -------------------------');
  console.log('  1  Req3539 Match Student-A    (58-3501)      G-R35M1  G-R35M2   CSEN 301 + MATH 402       SUCCESS (same courses)');
  console.log('     Completer would be:        (58-3502)      G-R35M2                                       Log in as Match-B to try');
  console.log('  2  Req3539 Mismatch Student-A (58-3503)      G-R35X1  G-R35X2   CSEN 301 only vs. +MATH402 FAIL (different courses)');
  console.log('     Completer would be:        (58-3504)      G-R35X2                                       Log in as Mismatch-B to see error');

  console.log('\nAll swap students login: req3539.<role>.<a|b>@student.guc.edu.eg / ' + PASSWORD);
  console.log('Slot-change student password: ' + PASSWORD);
  console.log('');

  await mongoose.disconnect();
}

main().catch((err) => {
  console.error('Failed to seed Req 35-42 demo data:', err);
  process.exit(1);
});
