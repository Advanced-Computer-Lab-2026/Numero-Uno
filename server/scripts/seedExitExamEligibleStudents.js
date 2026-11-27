// Req 108 evaluation data: three more advising students who can get an exit exam, so the request can be shown on
// more than one student. Each is a copy of Salma Wael's (60-8301) academic record from scripts/seedEvaluationReadiness.js:
// semester 10, every course passed except one failed course, no exit-exam request yet, Advisor Dr. Nadia Farouk.
//
// Run:   node scripts/seedExitExamEligibleStudents.js
// Undo:  node scripts/seedExitExamEligibleStudents.js --remove   (also deletes their records and exit-exam requests)
//
// Safe to re-run: a student that already exists is left as it is.
require('dotenv').config({ quiet: true });
const mongoose = require('mongoose');
const User = require('../models/User');
const Record = require('../models/StudentCourseRecord');
const ExitExamRequest = require('../models/ExitExamRequest');
const exits = require('../services/exitExamService');

const TEMPLATE_ID = '60-8301';
const STUDENTS = [
  { studentId: '60-8305', fullName: 'Karim Adel', gpa: 2.3 },
  { studentId: '60-8306', fullName: 'Nourhan Fathy', gpa: 2.6 },
  { studentId: '60-8307', fullName: 'Hazem Lotfy', gpa: 1.9 },
];
const emailOf = (name) => `${name.toLowerCase().replace(/ /g, '.')}@student.guc.edu.eg`;

async function seed() {
  const template = await User.findOne({ studentId: TEMPLATE_ID });
  if (!template) throw new Error(`${TEMPLATE_ID} not found. Run "npm run seed:evaluation" first.`);
  const records = await Record.find({ student: template._id }).lean();

  for (const s of STUDENTS) {
    const email = emailOf(s.fullName);
    let user = await User.findOne({ $or: [{ studentId: s.studentId }, { email }] });
    if (user && (user.studentId !== s.studentId || user.email !== email)) throw new Error(`Account collision: ${s.studentId} / ${email}`);
    if (!user) {
      user = await User.create({
        studentId: s.studentId, fullName: s.fullName, email, role: 'advising_student',
        password: process.env.SEED_PASSWORD || 'Password123!', advisor: template.advisor,
        faculty: template.faculty, major: template.major, gpa: s.gpa, academicStanding: 'Good Standing',
        currentSemester: template.currentSemester, studyGroup: template.studyGroup, enrollmentStatus: 'Enrolled', isActive: true,
      });
      await Record.insertMany(records.map(({ _id, __v, createdAt, updatedAt, ...record }) => ({ ...record, student: user._id })));
    }
    const eligibility = await exits.getEligibility(user._id);
    console.log(`${s.studentId} ${s.fullName} (${email}): ${eligibility.eligible ? `eligible for ${eligibility.course.code}` : eligibility.message}`);
  }
}

async function remove() {
  for (const s of STUDENTS) {
    const user = await User.findOne({ studentId: s.studentId, email: emailOf(s.fullName) });
    if (!user) continue;
    const [records, requests] = await Promise.all([
      Record.deleteMany({ student: user._id }), ExitExamRequest.deleteMany({ student: user._id }),
    ]);
    await User.deleteOne({ _id: user._id });
    console.log(`Removed ${s.studentId} ${s.fullName} (${records.deletedCount} records, ${requests.deletedCount} exit-exam requests).`);
  }
}

mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 15000 })
  .then(() => (process.argv.includes('--remove') ? remove() : seed()))
  .catch((error) => { console.error('Failed:', error.message); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
