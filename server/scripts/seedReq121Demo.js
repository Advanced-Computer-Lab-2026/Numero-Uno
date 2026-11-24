// Idempotent demo seed for Requirement 121 (Advising deadline reminders for open assigned schedules).
// Sets up 4 dedicated advising students across two Advisors (Dr. Nadia Farouk & Dr. Karim Mansour) for an
// upcoming academic term whose advising deadline has not passed yet, plus a past-deadline term (ignored):
//   - Req121 Nadia OpenDraft   (61-1211) -> Dr. Nadia Farouk, status: Draft                    (INCLUDED)
//   - Req121 Nadia ReadyReview (61-1212) -> Dr. Nadia Farouk, status: Ready for Student Review (INCLUDED)
//   - Req121 Nadia Processed   (61-1213) -> Dr. Nadia Farouk, status: Processed                (EXCLUDED)
//   - Req121 Karim OpenDraft   (61-1214) -> Dr. Karim Mansour, status: Draft                   (INCLUDED for Karim & Coordinator)
//
// Safe to re-run anytime before a live TA evaluation: only touches the 4 req121.* demo students and clears
// prior deadline_reminder notifications for Nadia, Karim, and Tarek so reminders fire cleanly on click.
require('dotenv').config({ quiet: true });
const mongoose = require('mongoose');
const User = require('../models/User');
const AcademicTerm = require('../models/AcademicTerm');
const AdvisingDraft = require('../models/AdvisingDraft');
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

  // Ensure an upcoming term whose advising deadline is in the future (within 7 days if creating a new one).
  let activeTerm = await AcademicTerm.findOne({ advisingDeadline: { $gt: new Date() } }).sort({ advisingDeadline: 1 });
  if (!activeTerm) {
    const now = new Date();
    const year = now.getUTCFullYear();
    const in5Days = new Date(now.getTime() + 5 * 24 * 60 * 60 * 1000);
    const in10Days = new Date(now.getTime() + 10 * 24 * 60 * 60 * 1000);
    activeTerm = await AcademicTerm.create({
      season: 'Winter',
      academicYear: `${year}/${year + 1}`,
      termStart: new Date(`${year}-09-01T00:00:00.000Z`),
      termEnd: new Date(`${year + 1}-01-31T00:00:00.000Z`),
      teachingStart: new Date(`${year}-09-10T00:00:00.000Z`),
      teachingEnd: new Date(`${year + 1}-01-20T00:00:00.000Z`),
      advisingDeadline: in5Days,
      swapDeadline: in10Days,
    });
  }

  const specs = [
    {
      email: 'req121.nadia.draft@student.guc.edu.eg',
      fullName: 'Req121 Nadia OpenDraft',
      studentId: '61-1211',
      advisor: nadia._id,
      status: 'Draft',
      blockingStep: 'Advisor review',
    },
    {
      email: 'req121.nadia.ready@student.guc.edu.eg',
      fullName: 'Req121 Nadia ReadyReview',
      studentId: '61-1212',
      advisor: nadia._id,
      status: 'Ready for Student Review',
      blockingStep: 'Student review',
    },
    {
      email: 'req121.nadia.processed@student.guc.edu.eg',
      fullName: 'Req121 Nadia Processed',
      studentId: '61-1213',
      advisor: nadia._id,
      status: 'Processed',
      blockingStep: undefined,
    },
    {
      email: 'req121.karim.draft@student.guc.edu.eg',
      fullName: 'Req121 Karim OpenDraft',
      studentId: '61-1214',
      advisor: karim._id,
      status: 'Draft',
      blockingStep: 'Advisor review',
    },
  ];

  const createdStudents = [];
  for (const spec of specs) {
    const user = await upsertUser(
      { email: spec.email },
      {
        fullName: spec.fullName,
        email: spec.email,
        studentId: spec.studentId,
        role: ROLES.ADVISING_STUDENT,
        isActive: true,
        faculty: 'MET',
        major: 'CS',
        currentSemester: 5,
        gpa: 2.2,
        academicStanding: 'Good Standing',
        enrollmentStatus: 'Enrolled',
        advisor: spec.advisor,
        scheduleStatus: spec.status,
        blockingStep: spec.blockingStep,
        advisingReason: 'Study plan change',
      },
    );
    createdStudents.push({ user, spec });
  }

  const demoIds = createdStudents.map(({ user }) => user._id);
  await AdvisingDraft.deleteMany({ student: { $in: demoIds } });

  for (const { user, spec } of createdStudents) {
    await AdvisingDraft.create({
      student: user._id,
      academicTerm: activeTerm._id,
      status: spec.status,
      version: spec.status === 'Processed' ? 1 : 0,
      courses: [],
      history: [{ actor: spec.advisor, event: `Req 121 demo (${spec.status})` }],
    });
  }

  // Clear previous deadline_reminder notifications so the live demo starts cleanly for all Advisors & Coordinators.
  await Notification.deleteMany({ type: 'deadline_reminder' });

  console.log('Seeded Req 121 demo data successfully!');
  console.log('Advisor 1 login:   nadia.farouk@guc.edu.eg / ' + PASSWORD);
  console.log('Advisor 2 login:   karim.mansour@guc.edu.eg / ' + PASSWORD);
  console.log('Coordinator login: tarek.zaki@guc.edu.eg / ' + PASSWORD);
  console.log('Upcoming term:    ', `${activeTerm.season} ${activeTerm.academicYear}`, '(advisingDeadline:', activeTerm.advisingDeadline.toISOString(), ')');
  console.log('Demo students:');
  console.log('  - Req121 Nadia OpenDraft   (61-1211) | Dr. Nadia Farouk  | Draft                    -> INCLUDED');
  console.log('  - Req121 Nadia ReadyReview (61-1212) | Dr. Nadia Farouk  | Ready for Student Review -> INCLUDED');
  console.log('  - Req121 Nadia Processed   (61-1213) | Dr. Nadia Farouk  | Processed                -> EXCLUDED');
  console.log('  - Req121 Karim OpenDraft   (61-1214) | Dr. Karim Mansour | Draft                    -> INCLUDED for Karim & Coordinator');
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error('Failed to seed Req 121 demo data:', err);
  process.exit(1);
});
