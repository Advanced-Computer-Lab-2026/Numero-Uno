// Test data for trying exit-exam requests (Req 108, 109, 115) in the app: one advising student with exactly one
// remaining failed course. None of the seeded advising students qualifies (they have 0 or 2 such courses).
//
//   node scripts/seedExitExamStudent.js           adds the student (safe to re-run: does nothing if it exists)
//   node scripts/seedExitExamStudent.js --remove  deletes the student, its course records and its exit-exam requests
//
// Remove it before the evaluation seed data is prepared.
require('dotenv').config();
const mongoose = require('mongoose');

const User = require('../models/User');
const Course = require('../models/Course');
const AcademicTerm = require('../models/AcademicTerm');
const StudentCourseRecord = require('../models/StudentCourseRecord');
const ExitExamRequest = require('../models/ExitExamRequest');
const { ROLES } = require('../constants/roles');

const PASSWORD = process.env.SEED_PASSWORD || 'Password123!';
const STUDENT = {
  fullName: 'Exit Exam Test',
  email: 'exit.exam.test@student.guc.edu.eg',
  role: ROLES.ADVISING_STUDENT,
  studentId: '58-1099',
  gpa: 2.1,
  faculty: 'MET',
  major: 'CS',
  currentSemester: 8,
  academicStanding: 'Good Standing',
  studyGroup: 'G1',
  enrollmentStatus: 'Enrolled',
  scheduleStatus: 'Not Started',
  advisingReason: 'Failed course',
};
const ADVISOR_EMAIL = 'salma.adel@guc.edu.eg';

async function add() {
  if (await User.exists({ email: STUDENT.email })) {
    console.log('The exit-exam test student already exists. Nothing changed.');
    return;
  }

  const advisor = await User.findOne({ email: ADVISOR_EMAIL, role: ROLES.ADVISOR });
  if (!advisor) throw new Error(`Run "npm run seed" first. Advisor not found: ${ADVISOR_EMAIL}`);

  const course = await Course.findOne({ 'majors.major': 'CS' }).sort({ 'majors.semester': -1, code: 1 });
  const term = await AcademicTerm.findOne({ termEnd: { $lt: new Date() } }).sort({ termStart: -1 });
  if (!course || !term) throw new Error('Need at least one CS course and one finished academic term in the database.');

  const student = await User.create({ ...STUDENT, password: PASSWORD, advisor: advisor._id });
  await StudentCourseRecord.create([
    { student: student._id, course: course._id, academicTerm: term._id, examSession: 'regular', status: 'failed', grade: 'F' },
    { student: student._id, course: course._id, academicTerm: term._id, examSession: 'first-makeup', status: 'failed', grade: 'F' },
  ]);

  console.log(
    `Added ${STUDENT.fullName} (${STUDENT.studentId}), advisor ${advisor.fullName}, ` +
      `failed ${course.code} in ${term.season} ${term.academicYear}.`,
  );
}

async function remove() {
  const student = await User.findOne({ email: STUDENT.email });
  if (!student) {
    console.log('The exit-exam test student does not exist. Nothing changed.');
    return;
  }
  const [records, requests] = await Promise.all([
    StudentCourseRecord.deleteMany({ student: student._id }),
    ExitExamRequest.deleteMany({ student: student._id }),
  ]);
  await User.deleteOne({ _id: student._id });
  console.log(
    `Removed ${STUDENT.fullName}, ${records.deletedCount} course record(s) and ${requests.deletedCount} exit-exam request(s).`,
  );
}

async function main() {
  const uri = process.env.MONGODB_URI || process.env.MONGO_URI || process.env.DATABASE_URL;
  if (!uri) throw new Error('Database URI not found. Check the variable used in server/.env.');
  await mongoose.connect(uri);
  await (process.argv.includes('--remove') ? remove() : add());
}

main()
  .catch((error) => {
    console.error('Failed:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
