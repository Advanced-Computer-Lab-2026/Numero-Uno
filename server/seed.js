// Seeds test users for local development / evaluation: `npm run seed` (from /server).
//
// Safe to re-run: users are matched by email and updated in place (nothing is deleted),
// so it won't wipe teammates' data if MONGO_URI points at a shared database.
require('dotenv').config({ quiet: true });
const mongoose = require('mongoose');
const User = require('./models/User');
const { ROLES } = require('./constants/roles');

const PASSWORD = process.env.SEED_PASSWORD || 'Password123!';

const advisors = [
  ['Dr. Nadia Farouk', 'nadia.farouk'],
  ['Dr. Karim Mansour', 'karim.mansour'],
  ['Dr. Salma Adel', 'salma.adel'],
  ['Dr. Omar Hegazy', 'omar.hegazy'],
  ['Dr. Heba Samir', 'heba.samir'],
].map(([fullName, handle]) => ({ fullName, email: `${handle}@guc.edu.eg`, role: ROLES.ADVISOR }));

const staff = [
  { fullName: 'Dr. Tarek Zaki', email: 'tarek.zaki@guc.edu.eg', role: ROLES.COORDINATOR },
  { fullName: 'Mona Ibrahim', email: 'mona.ibrahim@guc.edu.eg', role: ROLES.ADMINISTRATOR },
];

const STANDINGS = ['Good Standing', 'Good Standing', 'Good Standing', 'Academic Warning', 'Probation'];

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
  studyGroup: `G${(i % 4) + 1}`,
  enrollmentStatus: 'Enrolled',
  scheduleStatus: 'Not submitted',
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
  const user = (await User.findOne({ email: data.email })) ?? new User();
  user.set({ isActive: true, ...data, password: PASSWORD });
  // Drop any reset code left over from earlier testing (the fields are select:false, so unset explicitly).
  user.set({ resetOtpHash: undefined, resetOtpExpires: undefined, resetOtpAttempts: 0 });
  await user.save();
  return user;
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

  const counts = await User.aggregate([{ $group: { _id: '$role', n: { $sum: 1 } } }]);
  console.log('Seeded users by role:', Object.fromEntries(counts.map((c) => [c._id, c.n])));
  console.log(`All seeded accounts use the password: ${PASSWORD}`);
  console.log('Try: ahmed.hassan@student.guc.edu.eg (advising student), nadia.farouk@guc.edu.eg (advisor),');
  console.log('     tarek.zaki@guc.edu.eg (coordinator), mona.ibrahim@guc.edu.eg (administrator),');
  console.log('     inactive.student@student.guc.edu.eg (should be rejected as inactive).');
  console.log('Password reset: reset.tester@student.guc.edu.eg (the code arrives as an Ethereal preview URL in the server console).');
}

seed()
  .catch((err) => {
    console.error('Seeding failed:', err.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
