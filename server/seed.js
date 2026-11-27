// Seeds test data for local development / evaluation: `npm run seed` (from /server).
//
// Safe to re-run: users are matched by email and updated in place (nothing is deleted),
// so it won't wipe teammates' data if MONGO_URI points at a shared database.
require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const User = require('./models/User');
const Notification = require('./models/Notification');
const Wallet = require('./models/Wallet');
const WalletTransaction = require('./models/WalletTransaction');
const AcademicTerm = require('./models/AcademicTerm');
const AdvisingDraft = require('./models/AdvisingDraft');
const Course = require('./models/Course');
const CourseOffering = require('./models/CourseOffering');
const StudentCourseRecord = require('./models/StudentCourseRecord');
const termService = require('./services/termService');
const { importCourses } = require('./services/courseImportService');
const offeringService = require('./services/courseofferingService');
const draftService = require('./services/advisingScheduleDraftService');
const workflow = require('./services/advisingScheduleWorkflowService');
const { DRAFT_STATUS } = require('./utils/advisingScheduleRules');
const { ROLES } = require('./constants/roles');

const PASSWORD = process.env.SEED_PASSWORD || 'Password123!';

const advisors = [
  ['Dr. Nadia Farouk', 'nadia.farouk'],
  ['Dr. Karim Mansour', 'karim.mansour'],
  ['Dr. Salma Adel', 'salma.adel'],
  ['Dr. Omar Hegazy', 'omar.hegazy'],
  ['Dr. Heba Samir', 'heba.samir'],
].map(([fullName, handle]) => ({
  fullName,
  email: `${handle}@guc.edu.eg`,
  role: ROLES.ADVISOR,
  isAdvisorInSystem: true,
}));

const staff = [
  { fullName: 'Dr. Tarek Zaki', email: 'tarek.zaki@guc.edu.eg', role: ROLES.COORDINATOR },
  { fullName: 'Mona Ibrahim', email: 'mona.ibrahim@guc.edu.eg', role: ROLES.ADMINISTRATOR },
];

const STANDINGS = ['Good Standing', 'Good Standing', 'Good Standing', 'Academic Warning', 'Probation'];

const ADVISING_STATUSES = ['Not Started', 'Draft', 'Ready for Student Review', 'Change Request Pending', 'Processed'];
const ADVISING_REASONS = ['Failed course', 'Late registration', 'Study plan change'];

// 10 advising students, each assigned to one of the 5 advisors (2 per advisor).
const advisingStudents = [
  ['Ahmed Hassan', 'ahmed.hassan'],
  ['Mariam Khaled', 'mariam.khaled'],
  ['Youssef Nabil', 'youssef.nabil'],
  ['Laila Mostafa', 'laila.mostafa'],
  ['Hossam Fathy', 'hossam.fathy'],
  ['Nour El-Din', 'nour.eldin'],
  ['Farida Sherif', 'farida.sherif'],
  ['Mahmoud Tawfik', 'mahmoud.tawfik'],
  ['Jana Essam', 'jana.essam'],
  ['Adam Raafat', 'adam.raafat'],
].map(([fullName, handle], i) => ({
  fullName,
  email: `${handle}@student.guc.edu.eg`,
  role: ROLES.ADVISING_STUDENT,
  studentId: `58-${1001 + i}`,
  gpa: Number((1.0 + (i % 6) * 0.35).toFixed(2)),
  faculty: 'MET',
  major: i % 2 === 0 ? 'CS' : 'DMET',
  currentSemester: 3 + (i % 5),
  academicStanding: STANDINGS[i % STANDINGS.length],
  // Req 118: Hossam Fathy has 2 consecutive probation semesters (eligible); Adam Raafat has 1 (not eligible yet).
  consecutiveProbationSemesters: i === 4 ? 2 : i === 9 ? 1 : 0,
  probationWarningSentAt: null,
  studyGroup: `G${(i % 4) + 1}`,
  enrollmentStatus: 'Enrolled',
  scheduleStatus: ADVISING_STATUSES[i % ADVISING_STATUSES.length],
  blockingStep: i % 3 === 0 ? 'Advisor review' : undefined,
  advisingReason: ADVISING_REASONS[i % ADVISING_REASONS.length],
  pendingRequestType: i % 4 === 1 ? 'Slot change' : undefined,
  advisorIndex: i % advisors.length,
}));

// Extra accounts for testing the other student type and the "inactive account" rule.
const otherStudents = [
  {
    fullName: 'Rana Wael',
    email: 'rana.wael@student.guc.edu.eg',
    role: ROLES.NORMAL_STUDENT,
    studentId: '58-2001',
    gpa: 1.8,
    faculty: 'MET',
    major: 'CS',
    currentSemester: 2,
    academicStanding: 'Good Standing',
    studyGroup: 'G1',
    enrollmentStatus: 'Enrolled',
    scheduleStatus: 'Not submitted',
  },
  {
    fullName: 'Sherif Anwar',
    email: 'sherif.anwar@student.guc.edu.eg',
    role: ROLES.NORMAL_STUDENT,
    studentId: '58-2002',
    gpa: 2.4,
    faculty: 'MET',
    major: 'DMET',
    currentSemester: 4,
    academicStanding: 'Good Standing',
    studyGroup: 'G2',
    enrollmentStatus: 'Enrolled',
    scheduleStatus: 'Not submitted',
  },
  // Dedicated account for trying password reset (Req 2), so demo accounts keep their known password.
  // Re-running the seed puts its password back and discards any unused reset code.
  {
    fullName: 'Reset Tester',
    email: 'reset.tester@student.guc.edu.eg',
    role: ROLES.NORMAL_STUDENT,
    studentId: '58-2004',
    gpa: 2.0,
    faculty: 'MET',
    major: 'CS',
    currentSemester: 3,
    academicStanding: 'Good Standing',
    studyGroup: 'G2',
    enrollmentStatus: 'Enrolled',
    scheduleStatus: 'Not submitted',
  },
  {
    fullName: 'Inactive Student',
    email: 'inactive.student@student.guc.edu.eg',
    role: ROLES.NORMAL_STUDENT,
    isActive: false,
    studentId: '58-2003',
    gpa: 3.0,
    faculty: 'MET',
    major: 'CS',
    currentSemester: 1,
    academicStanding: 'Probation',
    studyGroup: 'G3',
    enrollmentStatus: 'Withdrawn',
    scheduleStatus: 'Not submitted',
  },
];

// Create the user if the email is new, otherwise update it; the password hook re-hashes either way.
async function upsertUser(data) {
  // Prefer the stable student ID when an older evaluation seed used a different email.
  const user = (await User.findOne(data.studentId
    ? { $or: [{ email: data.email }, { studentId: data.studentId }] }
    : { email: data.email })) ?? new User();
  user.set({ isActive: true, ...data, password: PASSWORD });
  // Drop any reset code left over from earlier testing (the fields are select:false, so unset explicitly).
  user.set({ resetOtpHash: undefined, resetOtpExpires: undefined, resetOtpAttempts: 0 });
  await user.save();
  return user;
}

// Sample inbox contents (Req 5), keyed by account email. `hoursAgo` only spreads out the timestamps so
// the newest-first order is visible; `read` is the state the sample starts in.
// Mariam Khaled deliberately has none, so the empty state can be seen.
const sampleNotifications = {
  'ahmed.hassan@student.guc.edu.eg': [
    { message: 'Welcome to the University Scheduling System. Your account is ready to use.', type: 'general', read: true, hoursAgo: 72 },
    { message: 'Course registration for next semester opens on Sunday. Check your schedule status on your profile.', type: 'announcement', read: false, hoursAgo: 30 },
    { message: 'Your advisor has updated your advising notes.', type: 'general', read: false, hoursAgo: 5 },
    { message: 'Reminder: please review your academic standing before your next advising meeting.', type: 'general', read: true, hoursAgo: 48 },
    { message: 'The advising schedule for Winter 2026 has been published.', type: 'announcement', read: false, hoursAgo: 1 },
  ],
  'rana.wael@student.guc.edu.eg': [
    { message: 'Welcome to the University Scheduling System. Your account is ready to use.', type: 'general', read: true, hoursAgo: 96 },
    { message: 'Registration for elective courses opens next week.', type: 'announcement', read: false, hoursAgo: 12 },
  ],
  'nadia.farouk@guc.edu.eg': [
    { message: 'You have been assigned two advisees for Winter 2026.', type: 'general', read: true, hoursAgo: 120 },
    { message: 'The advising schedule for Winter 2026 has been published.', type: 'announcement', read: false, hoursAgo: 2 },
    { message: 'Reminder: advising meetings begin next week.', type: 'general', read: false, hoursAgo: 20 },
  ],
  'tarek.zaki@guc.edu.eg': [
    { message: 'The advising schedule for Winter 2026 has been published.', type: 'announcement', read: false, hoursAgo: 3 },
  ],
  'mona.ibrahim@guc.edu.eg': [
    { message: 'Welcome to the University Scheduling System. Your account is ready to use.', type: 'general', read: true, hoursAgo: 150 },
  ],
};

// Matched by (recipient, message) so re-running updates in place instead of duplicating. Re-running also
// puts each sample back to its starting read/unread state, which makes "mark as read" easy to retest.
async function seedNotifications() {
  for (const [email, items] of Object.entries(sampleNotifications)) {
    const recipient = await User.findOne({ email });
    if (!recipient) continue;
    for (const { hoursAgo, ...item } of items) {
      const existing = await Notification.findOne({ recipient: recipient._id, message: item.message });
      if (existing) {
        existing.set(item);
        await existing.save();
      } else {
        await Notification.create({ ...item, recipient: recipient._id, createdAt: new Date(Date.now() - hoursAgo * 3600 * 1000) });
      }
    }
  }
}

// Sample wallet history (Req 89), oldest first, keyed by account email. Mariam Khaled deliberately has
// none, so the empty wallet can be seen. Balances are worked out here, the same way walletService does.
const { TRANSACTION_TYPES, REFERENCE_KINDS } = WalletTransaction;
const sampleWallets = {
  'ahmed.hassan@student.guc.edu.eg': [
    { type: TRANSACTION_TYPES.REFUND_CREDIT, amount: 4500, reference: { kind: REFERENCE_KINDS.EXTRA_HOURS_REQUEST, id: 'EHR-1001' }, description: 'Refund for cancelled extra-hours request', daysAgo: 40 },
    { type: TRANSACTION_TYPES.PAYMENT_DEBIT, amount: 3000, reference: { kind: REFERENCE_KINDS.PAYMENT, id: 'PAY-2001' }, description: 'Wallet payment for extra-hours request EHR-1004', daysAgo: 21 },
    { type: TRANSACTION_TYPES.REFUND_CREDIT, amount: 1500, reference: { kind: REFERENCE_KINDS.EXTRA_HOURS_REQUEST, id: 'EHR-1006' }, description: 'Refund for cancelled extra-hours request', daysAgo: 9 },
    { type: TRANSACTION_TYPES.PAYMENT_DEBIT, amount: 750, reference: { kind: REFERENCE_KINDS.PAYMENT, id: 'PAY-2007' }, description: 'Wallet payment for extra-hours request EHR-1008', daysAgo: 2 },
  ],
};

// Matched by (student, type, reference id) so re-running updates in place instead of duplicating,
// and puts the balance back to what the sample history adds up to.
async function seedWallets() {
  for (const [email, items] of Object.entries(sampleWallets)) {
    const student = await User.findOne({ email });
    if (!student) continue;
    let balance = 0;
    for (const { daysAgo, ...item } of items) {
      balance += item.type === TRANSACTION_TYPES.REFUND_CREDIT ? item.amount : -item.amount;
      await WalletTransaction.findOneAndUpdate(
        { student: student._id, type: item.type, 'reference.id': item.reference.id },
        { ...item, student: student._id, balanceAfter: balance, createdAt: new Date(Date.now() - daysAgo * 86400 * 1000) },
        { upsert: true, timestamps: false },
      );
    }
    await Wallet.findOneAndUpdate({ student: student._id }, { balance }, { upsert: true });
  }
}

// --- Terms, course catalogue and advising schedules (Req 16-21, 128 and 75-81) ---
// Built through the services the app itself uses, so every rule is checked and the seat counts, schedule history,
// notifications and each student's schedule status agree. Safe to re-run: terms are matched by season and academic
// year, courses by code, offerings by course and term, groups by type and number, and course records by student and
// course. A student who already has a schedule for the term keeps it as it is. Nothing is deleted.

// Steps the data already in the database didn't allow, reported at the end instead of stopping the seed.
const skipped = [];
const skip = (what, err) => skipped.push(`${what}: ${err.message}`);

// The current term. Its advising deadline must still be ahead when the schedules are demonstrated; if it has
// passed, move it on the Terms page (Req 17). Spring 2026/2027 is left out so a term can be created live (Req 16).
// Deadlines are 23:59 in Cairo (21:59 UTC), the same as the other terms.
const CURRENT_TERM = {
  season: 'Winter',
  academicYear: '2026/2027',
  termStart: '2026-10-01',
  termEnd: '2027-01-31',
  teachingStart: '2026-10-05',
  teachingEnd: '2027-01-20',
  advisingDeadline: '2027-01-15T21:59:00.000Z',
  swapDeadline: '2027-01-15T21:59:00.000Z',
};

// Earlier terms, in which the demo students passed their earlier semesters (the same dates as
// scripts/seedTranscriptHistory.js). PAST_TERMS[n - 1] is the term n terms before the current one.
const pastTerm = (season, startYear) => ({
  season,
  academicYear: `${startYear}/${startYear + 1}`,
  ...(season === 'Winter'
    ? {
        termStart: `${startYear}-09-20`,
        teachingStart: `${startYear}-09-27`,
        teachingEnd: `${startYear + 1}-01-10`,
        termEnd: `${startYear + 1}-01-31`,
        advisingDeadline: `${startYear}-09-25T21:59:00.000Z`,
        swapDeadline: `${startYear}-10-08T21:59:00.000Z`,
      }
    : {
        termStart: `${startYear + 1}-02-10`,
        teachingStart: `${startYear + 1}-02-17`,
        teachingEnd: `${startYear + 1}-06-05`,
        termEnd: `${startYear + 1}-06-20`,
        advisingDeadline: `${startYear + 1}-02-15T21:59:00.000Z`,
        swapDeadline: `${startYear + 1}-02-28T21:59:00.000Z`,
      }),
});
const PAST_TERMS = [pastTerm('Spring', 2025), pastTerm('Winter', 2025), pastTerm('Spring', 2024), pastTerm('Winter', 2024)];

const TERM_DATES = ['termStart', 'termEnd', 'teachingStart', 'teachingEnd', 'advisingDeadline', 'swapDeadline'];
const termKey = ({ season, academicYear }) => ({ season, academicYear });

// Req 16-17: creates the term if it is missing. With `update`, an existing term is moved to these dates; earlier
// terms that already exist are kept as they are, since other records may depend on them.
async function seedTerm(input, admin, { update = false } = {}) {
  try {
    const existing = await AcademicTerm.findOne(termKey(input));
    if (!existing) {
      await termService.createTerm(input, admin);
    } else if (update) {
      const wanted = termService.parseTermInput(input);
      if (TERM_DATES.some((field) => existing[field]?.getTime() !== wanted[field].getTime())) {
        await termService.updateTerm(existing.id, input);
      }
    }
  } catch (err) {
    skip(`${input.season} ${input.academicYear}`, err);
  }
  return AcademicTerm.findOne(termKey(input));
}

// Req 128: the MET curriculum and its 10 electives, through the CSV import (it adds new codes and updates existing
// ones to the file's values).
async function seedCatalogue(admin) {
  for (const file of ['met-curriculum.csv', 'met-electives.csv']) {
    try {
      const report = await importCourses({ csv: fs.readFileSync(path.join(__dirname, 'data', file), 'utf8') }, admin);
      if (!report.imported) {
        const [first] = report.errors;
        throw new Error(`${report.errors.length} problem(s), first: ${first.row ? `row ${first.row}, ` : ''}${first.message}`);
      }
    } catch (err) {
      skip(`Courses from ${file}`, err);
    }
  }
}

// Winter 2026/2027 offerings for semesters 3 and 5. Each group is "type number day period room seats", where the
// periods are the university's 90-minute slots.
const PERIODS = { 1: ['08:30', '10:00'], 2: ['10:15', '11:45'], 3: ['12:00', '13:30'], 4: ['13:45', '15:15'] };
const toSlot = (text) => {
  const [type, groupNumber, day, period, room, seats] = text.split(' ');
  const [startTime, endTime] = PERIODS[period];
  return { type, groupNumber: Number(groupNumber), day, startTime, endTime, room, maxCapacity: Number(seats) };
};
const SEMESTER_3 = [{ major: 'CS', semester: 3 }, { major: 'DMET', semester: 3 }];
const SEMESTER_5 = [{ major: 'CS', semester: 5 }, { major: 'DMET', semester: 5 }];
const OFFERINGS = [
  // Semester 3, for choosing groups (Req 75-78). MATH 301 lecture 2 has one seat, taken by Nour El-Din's schedule,
  // so it shows as full. CSEN 301 lecture 1 clashes with MATH 301 lecture 1. CSEN 301 lab 2 has one seat that
  // Ahmed Hassan's and Nour El-Din's schedules can compete for.
  { code: 'MATH 301', groups: SEMESTER_3,
    slots: ['lecture 1 Saturday 1 H1 60', 'lecture 2 Sunday 1 H2 1', 'tutorial 1 Monday 2 C3.101 25',
      'tutorial 2 Tuesday 3 C3.102 25'] },
  { code: 'ELCT 301', groups: SEMESTER_3,
    slots: ['lecture 1 Tuesday 1 H5 60', 'tutorial 1 Tuesday 2 C4.201 25', 'tutorial 2 Thursday 1 C4.202 25',
      'lab 1 Wednesday 3 C6.L1 20', 'lab 2 Thursday 3 C6.L2 2'] },
  { code: 'CSEN 301', groups: SEMESTER_3,
    slots: ['lecture 1 Saturday 1 H13 60', 'lecture 2 Monday 1 H14 60', 'tutorial 1 Sunday 2 C7.201 25',
      'lab 1 Wednesday 4 C7.L3 20', 'lab 2 Thursday 4 C7.L4 1'] },
  { code: 'PHYSt 301', groups: SEMESTER_3, slots: ['lecture 1 Sunday 4 H9 60', 'tutorial 1 Monday 3 C2.110 25'] },
  { code: 'PHYSp 301', groups: SEMESTER_3, slots: ['lab 1 Saturday 3 C2.L1 20', 'lab 2 Sunday 3 C2.L2 20'] },
  // Semester 5: a full timetable without clashes, with a second MATH 501 tutorial and CSEN 501 lab.
  { code: 'MATH 501', groups: SEMESTER_5,
    slots: ['lecture 1 Saturday 2 H3 60', 'tutorial 1 Saturday 3 C5.101 25', 'tutorial 2 Monday 4 C5.102 25'] },
  { code: 'DMET 501', groups: SEMESTER_5, slots: ['lecture 1 Sunday 1 H4 60', 'tutorial 1 Sunday 2 C5.103 25'] },
  { code: 'CSEN 501', groups: SEMESTER_5,
    slots: ['lecture 1 Monday 1 H6 60', 'tutorial 1 Monday 2 C5.104 25', 'lab 1 Monday 3 C6.L5 20',
      'lab 2 Thursday 3 C6.L6 20'] },
  { code: 'CSEN 503', groups: SEMESTER_5, slots: ['lecture 1 Tuesday 1 H7 60', 'tutorial 1 Tuesday 2 C5.105 25'] },
  { code: 'CSEN 605', groups: SEMESTER_5, slots: ['lecture 1 Wednesday 1 H8 60', 'tutorial 1 Wednesday 2 C5.106 25'] },
  { code: 'CSEN 502', groups: [{ major: 'CS', semester: 5 }],
    slots: ['lecture 1 Thursday 1 H10 60', 'tutorial 1 Thursday 2 C5.107 25'] },
  { code: 'DMET 502', groups: [{ major: 'DMET', semester: 5 }, { major: 'CS', semester: 7 }],
    slots: ['lecture 1 Saturday 4 H11 60', 'tutorial 1 Sunday 3 C5.108 25', 'lab 1 Tuesday 3 C6.L7 20'] },
];

// Req 22-27, used by Req 75-78: creates each offering, or gives an existing one the eligible groups and groups it is
// missing, then publishes it. Groups that already exist are never changed, since schedules may use them.
async function seedOfferings(term, admin, instructors) {
  const offerings = new Map();
  for (const [index, { code, groups, slots }] of OFFERINGS.entries()) {
    try {
      const course = await Course.findOne({ code });
      if (!course) throw new Error('the course is not in the catalogue');
      let offering = await CourseOffering.findOne({ course: course._id, academicTerm: term._id });
      if (!offering) {
        offering = await offeringService.createCourseOffering({
          course: course.id,
          academicTerm: term.id,
          instructors: [instructors[index % instructors.length].id],
          eligibleGroups: groups,
          slots: slots.map(toSlot),
        }, admin);
      } else {
        const has = (g) => offering.eligibleGroups.some((e) => e.major === g.major && e.semester === g.semester);
        if (!groups.every(has)) {
          const eligibleGroups = offering.eligibleGroups.map(({ major, semester }) => ({ major, semester }));
          offering = await offeringService.updateCourseOffering(offering.id, {
            eligibleGroups: [...eligibleGroups, ...groups.filter((g) => !has(g))],
          });
        }
        for (const slot of slots.map(toSlot)) {
          if (offering.slots.some((s) => s.type === slot.type && s.groupNumber === slot.groupNumber)) continue;
          try {
            offering = await offeringService.addSlot(offering.id, slot);
          } catch (err) {
            skip(`${code} ${slot.type} group ${slot.groupNumber}`, err);
          }
        }
      }
      if (!offering.published) {
        await offeringService.setPublication({ academicTerm: term.id, offering: offering.id, published: true });
      }
      offerings.set(code, await CourseOffering.findById(offering._id));
    } catch (err) {
      skip(`${code} offering`, err);
    }
  }
  return offerings;
}

// The demo students passed every course of their earlier semesters, so this semester's courses are academically
// eligible for them. A course the student already has any record of is left alone.
const GRADES = ['A', 'B+', 'A-', 'B', 'C+', 'B-'];
async function seedPassedCourses(student, pastTerms) {
  const earlier = { $elemMatch: { major: student.major, semester: { $lt: student.currentSemester } } };
  for (const [index, course] of (await Course.find({ majors: earlier })).entries()) {
    if (await StudentCourseRecord.exists({ student: student._id, course: course._id })) continue;
    const { semester } = course.majors.find((m) => m.major === student.major && m.semester < student.currentSemester);
    const term = pastTerms[student.currentSemester - semester - 1];
    if (!term) continue;
    await StudentCourseRecord.create({
      student: student._id,
      course: course._id,
      academicTerm: term._id,
      status: 'completed',
      grade: GRADES[index % GRADES.length],
    });
  }
}

// Req 75-81: four advising schedules in the current term, each at a different step. `groups` picks a group number
// per course and type (group 1 otherwise); `complete` gives every course one group of each type it has.
const SEMESTER_5_COURSES = ['MATH 501', 'DMET 501', 'CSEN 501', 'CSEN 503', 'CSEN 605'];
const SCHEDULES = [
  // Courses chosen but no groups yet: view, choose, change and remove groups (Req 75-78).
  { email: 'ahmed.hassan@student.guc.edu.eg', courses: ['MATH 301', 'ELCT 301', 'CSEN 301'] },
  // Holds MATH 301 lecture 2's only seat; CSEN 301 still needs its groups.
  { email: 'nour.eldin@student.guc.edu.eg', courses: ['MATH 301', 'CSEN 301'], groups: { 'MATH 301': { lecture: 2 } } },
  // Ready for the student's review (Req 80): the student sees it read-only; staff can process it or send it back.
  { email: 'mahmoud.tawfik@student.guc.edu.eg', courses: [...SEMESTER_5_COURSES, 'DMET 502'], complete: true,
    groups: { 'MATH 501': { tutorial: 2 }, 'CSEN 501': { lab: 2 } }, step: DRAFT_STATUS.READY },
  // Processed (Req 81): the student can print it, and Schedule activity shows version 1.
  { email: 'youssef.nabil@student.guc.edu.eg', courses: [...SEMESTER_5_COURSES, 'CSEN 502'], complete: true,
    step: DRAFT_STATUS.PROCESSED },
];

// The schedule status each step gives the student, as the workflow writes it.
const STUDENT_STATUS = {
  [DRAFT_STATUS.DRAFT]: { $set: { scheduleStatus: DRAFT_STATUS.DRAFT, blockingStep: 'Advisor review' } },
  [DRAFT_STATUS.READY]: { $set: { scheduleStatus: DRAFT_STATUS.READY, blockingStep: 'Student review' } },
  [DRAFT_STATUS.PROCESSED]: { $set: { scheduleStatus: DRAFT_STATUS.PROCESSED }, $unset: { blockingStep: '' } },
};

async function buildSchedule(plan, student, advisor, term, offerings) {
  await draftService.createDraft({ studentId: student.id, academicTermId: term.id }, advisor);
  const draft = await AdvisingDraft.findOne({ student: student._id, academicTerm: term._id });
  // Courses the student failed come first (Req 63).
  for (const mandatory of await draftService.getMandatoryCourses(draft.id, advisor)) {
    await draftService.addMandatoryCourse(draft.id, mandatory.id, advisor);
  }
  for (const code of plan.courses) {
    const offering = offerings.get(code);
    if (!offering) throw new Error(`${code} has no offering in ${term.season} ${term.academicYear}`);
    await draftService.addNonMandatoryCourse(draft.id, offering.id, advisor);
    const types = plan.complete ? [...new Set(offering.slots.map((s) => s.type))] : Object.keys(plan.groups?.[code] ?? {});
    for (const type of types) {
      const number = plan.groups?.[code]?.[type] ?? 1;
      const slot = offering.slots.find((s) => s.type === type && s.groupNumber === number);
      if (!slot) throw new Error(`${code} has no ${type} group ${number}`);
      await workflow.setCourseSlot(draft.id, offering.id, type, slot.id);
    }
  }
  if (plan.step) await workflow.markReady(draft.id, advisor);
  if (plan.step === DRAFT_STATUS.PROCESSED) await workflow.processSchedule(draft.id, advisor);
}

async function seedSchedule(plan, term, offerings, pastTerms) {
  const student = await User.findOne({ email: plan.email });
  if (!student) return;
  try {
    await seedPassedCourses(student, pastTerms);
    const advisor = await User.findById(student.advisor);
    if (!advisor) throw new Error('the student has no Advisor');
    if (!(await AdvisingDraft.exists({ student: student._id, academicTerm: term._id }))) {
      await buildSchedule(plan, student, advisor, term, offerings);
    }
  } catch (err) {
    skip(`${student.fullName}'s schedule`, err);
  }
  // upsertUser resets the schedule status on every run, so put back the status the schedule really has.
  const draft = await AdvisingDraft.findOne({ student: student._id, academicTerm: term._id });
  if (draft) await User.updateOne({ _id: student._id }, STUDENT_STATUS[draft.status]);
}

async function seedTermsCatalogueAndSchedules(admin, advisors) {
  for (const term of [...PAST_TERMS].reverse()) await seedTerm(term, admin);
  const current = await seedTerm(CURRENT_TERM, admin, { update: true });
  await seedCatalogue(admin);
  if (!current) return;
  const offerings = await seedOfferings(current, admin, advisors);
  const pastTerms = await Promise.all(PAST_TERMS.map((term) => AcademicTerm.findOne(termKey(term))));
  for (const plan of SCHEDULES) await seedSchedule(plan, current, offerings, pastTerms);
}

async function seed() {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is not set. See server/.env.example.');
  if (process.env.NODE_ENV === 'production') throw new Error('Refusing to seed in production.');

  await mongoose.connect(process.env.MONGO_URI);

  const savedAdvisors = [];
  for (const advisor of advisors) savedAdvisors.push(await upsertUser(advisor));
  for (const member of staff) await upsertUser(member);

  for (const { advisorIndex, ...student } of advisingStudents) {
    await upsertUser({ ...student, advisor: savedAdvisors[advisorIndex]._id });
  }
  for (const student of otherStudents) await upsertUser(student);
  await seedNotifications();
  await seedWallets();
  await seedTermsCatalogueAndSchedules(await User.findOne({ email: 'mona.ibrahim@guc.edu.eg' }), savedAdvisors);

  const counts = await User.aggregate([{ $group: { _id: '$role', n: { $sum: 1 } } }]);
  console.log('Seeded users by role:', Object.fromEntries(counts.map((c) => [c._id, c.n])));
  console.log('Sample notifications: ahmed.hassan has 5 (3 unread); mariam.khaled has none (empty state).');
  console.log('Sample wallet (Req 89): ahmed.hassan has 4 transactions (balance EGP 2,250); mariam.khaled has none.');
  console.log('Probation warning (Req 118): hossam.fathy has 2 consecutive probation semesters (eligible); adam.raafat has 1.');
  console.log(`All seeded accounts use the password: ${PASSWORD}`);
  console.log('Try: ahmed.hassan@student.guc.edu.eg (advising student), nadia.farouk@guc.edu.eg (advisor),');
  console.log('     tarek.zaki@guc.edu.eg (coordinator), mona.ibrahim@guc.edu.eg (administrator),');
  console.log('     inactive.student@student.guc.edu.eg (should be rejected as inactive).');
  console.log('Password reset: reset.tester@student.guc.edu.eg (the code arrives as an Ethereal preview URL in the server console).');
  console.log('Terms (Req 16-17): Winter 2024/2025 to Winter 2026/2027 (current); Spring 2026/2027 is left for creating a term.');
  console.log('Courses (Req 18-21, 128): the MET curriculum and 10 electives from data/met-curriculum.csv and met-electives.csv.');
  console.log('Advising schedules for Winter 2026/2027 (Req 75-81): ahmed.hassan and nour.eldin are drafts to choose groups for,');
  console.log('     mahmoud.tawfik is ready for student review, youssef.nabil is processed (printable, version 1).');
  if (skipped.length > 0) {
    console.log(`Skipped ${skipped.length} step(s) that the data already in this database didn't allow:`);
    for (const line of skipped) console.log(`  - ${line}`);
  }
}

seed()
  .catch((err) => {
    console.error('Seeding failed:', err.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
