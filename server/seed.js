// Seeds test users for local development / evaluation: `npm run seed` (from /server).
//
// Safe to re-run: users are matched by email and updated in place (nothing is deleted),
// so it won't wipe teammates' data if MONGO_URI points at a shared database.
require('dotenv').config({ quiet: true });
const mongoose = require('mongoose');
const User = require('./models/User');
const Notification = require('./models/Notification');
const Wallet = require('./models/Wallet');
const WalletTransaction = require('./models/WalletTransaction');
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
  // Team members' own accounts, so everyone can log in as them on a freshly seeded database.
  {
    fullName: 'Mina Bekhit',
    email: 'mina.bekhit@student.guc.edu.eg',
    role: ROLES.NORMAL_STUDENT,
    studentId: '58-2005',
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
    fullName: 'Abdallah Wessameldin',
    email: 'abdallah.wessameldin@student.guc.edu.eg',
    role: ROLES.NORMAL_STUDENT,
    studentId: '58-2006',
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

  const counts = await User.aggregate([{ $group: { _id: '$role', n: { $sum: 1 } } }]);
  console.log('Seeded users by role:', Object.fromEntries(counts.map((c) => [c._id, c.n])));
  console.log('Sample notifications: ahmed.hassan has 5 (3 unread); mariam.khaled has none (empty state).');
  console.log('Sample wallet (Req 89): ahmed.hassan has 4 transactions (balance EGP 2,250); mariam.khaled has none.');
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
