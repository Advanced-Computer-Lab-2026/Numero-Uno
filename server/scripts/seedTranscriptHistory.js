// Req 54-55 demo data: rebuilds every advising student's StudentCourseRecord history so each course sits
// in the academic term the student actually took it, giving the transcript one academic year per year
// attended.
//
//   node scripts/seedTranscriptHistory.js           dry run: prints the plan, writes nothing
//   node scripts/seedTranscriptHistory.js --apply   writes it (existing records are backed up first)
//
// How a course is placed: the student is in `currentSemester` during the current Winter term, so a
// course recommended for semester k (for the student's major) was taken (currentSemester - k) terms ago,
// counting back Spring, Winter, Spring, ... Courses of the current semester are current; later semesters
// stay without a record (remaining). A few failures with first/second-makeup results are added so the
// transcript's makeup columns and failed courses have data.
//
// Teammates' data stays as it is: users, courses and existing terms are only read. Missing past Winter
// and Spring terms are created alongside them. Only StudentCourseRecord documents are replaced.
require('dotenv').config({ quiet: true });
const fs = require('fs');
const os = require('os');
const path = require('path');
const mongoose = require('mongoose');

const User = require('../models/User');
const Course = require('../models/Course');
const AcademicTerm = require('../models/AcademicTerm');
const StudentCourseRecord = require('../models/StudentCourseRecord');
const { ROLES } = require('../constants/roles');

const APPLY = process.argv.includes('--apply');
const PASS_GRADES = ['A', 'B+', 'A-', 'B', 'C+', 'B-'];
const OLD_UNIQUE_INDEX = 'student_1_course_1_academicTerm_1';

// Past-term dates in the same shape the Admin terms page saves (Req 16).
const termDates = (season, startYear) =>
  season === 'Winter'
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
      };

// `termsBack` terms before the current Winter: 1 = Spring of last year, 2 = Winter of last year, ...
function pastTerm(currentStartYear, termsBack) {
  const season = termsBack % 2 === 0 ? 'Winter' : 'Spring';
  const startYear = currentStartYear - Math.ceil(termsBack / 2);
  return { season, academicYear: `${startYear}/${startYear + 1}`, startYear };
}

// The demo outcome for one failed course, cycling through the three makeup stories.
const FAILURE_STORIES = [
  [
    { examSession: 'regular', status: 'failed', grade: 'F' },
    { examSession: 'first-makeup', status: 'completed', grade: 'C+' },
  ],
  [
    { examSession: 'regular', status: 'failed', grade: 'F' },
    { examSession: 'first-makeup', status: 'failed', grade: 'F' },
    { examSession: 'second-makeup', status: 'completed', grade: 'C' },
  ],
  [
    { examSession: 'regular', status: 'failed', grade: 'F' },
    { examSession: 'first-makeup', status: 'failed', grade: 'F' },
    { examSession: 'second-makeup', status: 'failed', grade: 'F' },
  ],
];

async function main() {
  const uri = process.env.MONGODB_URI || process.env.MONGO_URI || process.env.DATABASE_URL;
  if (!uri) throw new Error('Database URI not found in server/.env');
  await mongoose.connect(uri);

  const currentTerm = await AcademicTerm.findOne({ season: 'Winter' }).sort({ academicYear: -1 });
  if (!currentTerm) throw new Error('No Winter term exists to act as the current term. Nothing changed.');
  const currentStartYear = Number(currentTerm.academicYear.slice(0, 4));

  const [students, courses] = await Promise.all([
    User.find({ role: ROLES.ADVISING_STUDENT, currentSemester: { $gte: 1 }, major: { $exists: true } }).sort({
      fullName: 1,
    }),
    Course.find().sort({ code: 1 }),
  ]);

  // Plan: { termKey -> term info } and the records referencing those keys.
  const neededTerms = new Map();
  const planned = [];
  const summary = [];

  students.forEach((student, studentIndex) => {
    const semesterOf = (course) => course.majors.find((entry) => entry.major === student.major)?.semester;
    const own = courses.filter((course) => semesterOf(course));
    const counts = { completed: 0, current: 0, failed: 0, unattended: 0, makeups: 0 };

    // The first course of the most recent past semester gets a failure story; the second course two
    // semesters back is unattended for every third student.
    const lastPast = own.filter((course) => semesterOf(course) === student.currentSemester - 1);
    const twoBack = own.filter((course) => semesterOf(course) === student.currentSemester - 2);
    const failedCourse = lastPast[0];
    const unattendedCourse = studentIndex % 3 === 2 ? twoBack[1] : null;

    own.forEach((course, courseIndex) => {
      const semester = semesterOf(course);
      const termsBack = student.currentSemester - semester;
      if (termsBack < 0) return; // a later semester: remaining, no record

      let termKey = 'current';
      if (termsBack > 0) {
        const term = pastTerm(currentStartYear, termsBack);
        termKey = `${term.academicYear} ${term.season}`;
        neededTerms.set(termKey, term);
      }

      const base = { student: student._id, course: course._id, termKey };
      let results;
      if (termsBack === 0) results = [{ examSession: 'regular', status: 'current', grade: null }];
      else if (course === failedCourse) results = FAILURE_STORIES[studentIndex % FAILURE_STORIES.length];
      else if (course === unattendedCourse) results = [{ examSession: 'regular', status: 'unattended', grade: null }];
      else results = [{ examSession: 'regular', status: 'completed', grade: PASS_GRADES[courseIndex % PASS_GRADES.length] }];

      results.forEach((result) => planned.push({ ...base, ...result }));
      const final = results[results.length - 1].status;
      counts[final] += 1;
      counts.makeups += results.length - 1;
    });

    summary.push({ student: student.fullName, major: student.major, semester: student.currentSemester, ...counts });
  });

  // Which of the needed past terms already exist.
  const existingTerms = await AcademicTerm.find({
    $or: [...neededTerms.values()].map(({ season, academicYear }) => ({ season, academicYear })),
  });
  const termIds = new Map([['current', currentTerm._id]]);
  for (const term of existingTerms) termIds.set(`${term.academicYear} ${term.season}`, term._id);
  const toCreate = [...neededTerms.entries()].filter(([key]) => !termIds.has(key));

  console.log(`Current term: ${currentTerm.season} ${currentTerm.academicYear} (kept as is)`);
  console.log(`Past terms to create: ${toCreate.map(([key]) => key).join(', ') || 'none'}`);
  console.table(summary);
  const existingCount = await StudentCourseRecord.countDocuments();
  console.log(`Records: ${existingCount} existing will be replaced by ${planned.length} planned.`);

  if (!APPLY) {
    console.log('\nDry run only. Re-run with --apply to write these changes.');
    return;
  }

  // Back up what is being replaced.
  const backupFile = path.join(os.tmpdir(), `studentCourseRecords-backup-${Date.now()}.json`);
  fs.writeFileSync(backupFile, JSON.stringify(await StudentCourseRecord.find().lean(), null, 2));
  console.log(`Backed up ${existingCount} records to ${backupFile}`);

  for (const [key, term] of toCreate) {
    const created = await AcademicTerm.create({
      season: term.season,
      academicYear: term.academicYear,
      ...termDates(term.season, term.startYear),
    });
    termIds.set(key, created._id);
  }
  console.log(`Created ${toCreate.length} past terms.`);

  // The unique key now includes examSession, so a makeup can sit next to its regular result.
  const indexNames = (await StudentCourseRecord.collection.indexes()).map((index) => index.name);
  if (indexNames.includes(OLD_UNIQUE_INDEX)) {
    await StudentCourseRecord.collection.dropIndex(OLD_UNIQUE_INDEX);
    console.log(`Dropped outdated index ${OLD_UNIQUE_INDEX}.`);
  }
  await StudentCourseRecord.createIndexes();

  await StudentCourseRecord.deleteMany({});
  await StudentCourseRecord.insertMany(
    planned.map(({ termKey, ...record }) => ({ ...record, academicTerm: termIds.get(termKey) })),
  );
  console.log(`Inserted ${planned.length} records. Users, courses and existing terms were not modified.`);
}

main()
  .catch((error) => {
    console.error('Transcript history seeding failed:', error.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
