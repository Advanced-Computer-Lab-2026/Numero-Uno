// Demo cases for the Policy Sandbox (docs/PITCH-FEATURES.md, F5): four CS semester-9 advising students who are close
// to graduating. Each takes their semester-9 courses now (Winter 2026/2027) and must pass everything left in Spring
// 2026/2027, their 10th semester, to be on time. What is left is a little more than their limit allows, so raising
// the allowance in the Sandbox moves them into "on time" at a different step each.
// Run after `npm run seed` and `npm run seed:evaluation`.
//
//   npm run seed:sandbox            add the cases (or put them back to their starting record)
//   npm run seed:sandbox -- --remove take the cases away again
require('dotenv').config({ quiet: true });
const mongoose = require('mongoose');
const User = require('../models/User');
const Course = require('../models/Course');
const Term = require('../models/AcademicTerm');
const Record = require('../models/StudentCourseRecord');
const { account, pastTerms, history, rebuild } = require('./evaluationAccounts');

// `skip`: earlier courses still to take. `electivesDone`: electives already passed or being taken now. `notNow`:
// semester-9 courses not being taken this term (they move to Spring). Spring 2026/2027 then has to carry semester 10
// (18 hours) plus all of these.
const CASES = [
  {
    number: 9201,
    name: 'Karim Elbanna',
    shows: 'Needs 26 hours in Spring on a 24-hour limit: on time from +2',
    skip: ['DMET 201'],
    electivesDone: [{ code: 'MATH 402', status: 'completed' }],
    notNow: [],
  },
  {
    number: 9202,
    name: 'Salma Adel',
    shows: 'Needs 28 hours in Spring (the 2-hour MATH 402 counts as an elective): on time from +4',
    skip: ['DMET 201'],
    electivesDone: [],
    notNow: [],
  },
  {
    number: 9203,
    name: 'Omnia Hassan',
    shows: 'On probation (18 hours, 25% less): needs 22, on time from +5 because the cut still applies',
    skip: [],
    electivesDone: [{ code: 'MATH 402', status: 'completed' }],
    notNow: [],
    probation: true,
  },
  {
    number: 9204,
    name: 'Youssef Tawfik',
    shows: 'Needs 34 hours in Spring: still late even at +6, so the Sandbox does not overpromise',
    skip: ['DMET 201'],
    electivesDone: [],
    notNow: ['MATH 801'],
  },
];

const byCode = (catalogue, code) => {
  const course = catalogue.find((item) => item.code === code);
  if (!course) throw new Error(`${code} is not in the CS curriculum`);
  return course;
};

async function prepare(entry, ctx) {
  const student = await account(entry.number, entry.name, ctx.advisor, 'advising_student', 9);
  // Standing decides the probation cut (Req 59); the account helper starts every student in good standing.
  await User.updateOne(
    { _id: student._id },
    { $set: { academicStanding: entry.probation ? 'Probation' : 'Good Standing', gpa: entry.probation ? 3.8 : 2.1 } },
  );
  const { catalogue } = ctx;
  const semesterOf = (course) => course.majors.find((m) => m.major === 'CS')?.semester;

  // Passed: every core course up to semester 8 except `skip`, plus the electives passed.
  const skip = entry.skip.map((code) => byCode(catalogue, code));
  const passed = history(student, catalogue, ctx.terms, { skip });
  const passedElectives = entry.electivesDone.filter((item) => item.status === 'completed')
    .map((item) => ({ course: byCode(catalogue, item.code), term: ctx.terms[1], status: 'completed', grade: 'B' }));
  await rebuild(student, ctx.terms, [...passed, ...passedElectives]);

  // Being taken now: the semester-9 core courses (less `notNow`) and the electives in progress.
  const now = [
    ...catalogue.filter((c) => c.type !== 'elective' && semesterOf(c) === 9 && !entry.notNow.includes(c.code)),
    ...entry.electivesDone.filter((item) => item.status === 'current').map((item) => byCode(catalogue, item.code)),
  ];
  await Record.deleteMany({ student: student._id, academicTerm: ctx.term._id });
  await Record.insertMany(now.map((course) => ({
    student: student._id, course: course._id, academicTerm: ctx.term._id, status: 'current', examSession: 'regular',
  })));
  return { studentId: student.studentId, name: student.fullName, shows: entry.shows };
}

async function remove(entry) {
  const student = await User.findOne({ studentId: `60-${entry.number}` });
  if (!student) return { studentId: `60-${entry.number}`, name: entry.name, shows: 'not there' };
  await Record.deleteMany({ student: student._id });
  await User.deleteOne({ _id: student._id });
  return { studentId: student.studentId, name: entry.name, shows: 'removed' };
}

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Demo cases cannot be created in production.');
  const removing = process.argv.includes('--remove');
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 20000 });
  const advisor = await User.findOne({ email: 'nadia.farouk@guc.edu.eg' });
  const admin = await User.findOne({ role: 'administrator', isActive: true });
  const term = await Term.findOne({ season: 'Winter', academicYear: '2026/2027' });
  if (!advisor || !admin || !term) throw new Error('Run the core seed first (npm run seed, then npm run seed:evaluation).');
  const ctx = { advisor, term, terms: removing ? [] : await pastTerms(admin), catalogue: await Course.find({ 'majors.major': 'CS' }) };

  const results = [];
  for (const entry of CASES) {
    try {
      results.push(removing ? await remove(entry) : await prepare(entry, ctx));
    } catch (error) {
      results.push({ studentId: `60-${entry.number}`, name: entry.name, error: error.message });
    }
  }
  console.table(results);
  if (!removing) console.log('Sign in as the Coordinator tarek.zaki@guc.edu.eg, open Policy Sandbox and raise the allowance step by step.');
  if (results.some((r) => r.error)) process.exitCode = 1;
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; }).finally(() => mongoose.disconnect());
