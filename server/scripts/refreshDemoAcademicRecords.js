
require('dotenv').config();
const mongoose = require('mongoose');

const User = require('../models/User');
const Course = require('../models/Course');
const AcademicTerm = require('../models/AcademicTerm');
const StudentCourseRecord = require('../models/StudentCourseRecord');
const { ROLES } = require('../constants/roles');

const DEMO_SCENARIOS = [
  { completed: 8, current: 4, failed: 0 },  // Early progress
  { completed: 12, current: 3, failed: 0 }, // Normal progress
  { completed: 10, current: 3, failed: 2 }, // Failed courses
  { completed: 7, current: 2, failed: 1 },  // Some setbacks
  { completed: 20, current: 4, failed: 0 }, // Strong progress
  { completed: 15, current: 3, failed: 1 }, // Mixed progress
  { completed: 18, current: 2, failed: 2 }, // Retakes needed
  { completed: 25, current: 3, failed: 0 }, // Near graduation
  { completed: 35, current: 2, failed: 0 }, // Five courses left
  { completed: 40, current: 2, failed: 0 }, // Final-stage student
];

async function main() {
  const uri =
    process.env.MONGODB_URI ||
    process.env.MONGO_URI ||
    process.env.DATABASE_URL;

  if (!uri) throw new Error('Database URI not found in server/.env');

  await mongoose.connect(uri);

  const students = await User.find({
    role: ROLES.ADVISING_STUDENT,
  }).sort({ fullName: 1 });

  const courses = await Course.find({}).sort({ code: 1 });
  const terms = await AcademicTerm.find({}).sort({ academicYear: 1 });

  if (students.length < 10 || !courses.length || !terms.length) {
    throw new Error(
      `Need at least 10 advising students, courses and terms. Found ${students.length} students.`
    );
  }

  // Use the existing 10 advising students; do not create or modify users.
  const demoStudents = students.slice(0, 10);
  const term = terms.find((t) => t.season === 'Winter') || terms[0];

  const records = [];

  for (let i = 0; i < demoStudents.length; i++) {
    const student = demoStudents[i];
    const scenario = DEMO_SCENARIOS[i];

    const eligibleCourses = courses.filter((course) => {
      const majors = (course.majors || []).map((item) =>
        typeof item === 'string' ? item : item.major
      );
      return !student.major || majors.includes(student.major);
    });

    if (eligibleCourses.length < 2) continue;

    // Last scenario: exactly five catalog courses have no record.
    const remaining = i === 8 ? 5 : Math.max(
      0,
      eligibleCourses.length -
        scenario.completed -
        scenario.current -
        scenario.failed
    );

    const recordCount = Math.min(
      eligibleCourses.length - remaining,
      scenario.completed + scenario.current + scenario.failed
    );

    for (let j = 0; j < recordCount; j++) {
      let status = 'completed';
      let grade = ['A', 'B+', 'B', 'A-', 'C+'][j % 5];

      if (j >= scenario.completed) {
        if (j < scenario.completed + scenario.current) {
          status = 'current';
          grade = null;
        } else {
          status = 'failed';
          grade = 'F';
        }
      }

      records.push({
        student: student._id,
        course: eligibleCourses[j]._id,
        academicTerm: term._id,
        status,
        grade,
      });
    }
  }

  // Safety: never overwrite records if the collection has changed unexpectedly.
  const count = await StudentCourseRecord.countDocuments();
  if (count !== 40) {
    throw new Error(
      `Stopped safely: expected 40 existing demo records, found ${count}. No records changed.`
    );
  }

  await StudentCourseRecord.deleteMany({});
  await StudentCourseRecord.insertMany(records);

  console.log(`Inserted ${records.length} demo records.`);
  console.log('Existing users, courses and terms were not modified.');
}

main()
  .catch((error) => {
    console.error('Demo seeding failed:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
