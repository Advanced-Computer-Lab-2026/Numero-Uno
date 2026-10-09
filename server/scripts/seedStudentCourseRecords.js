
require('dotenv').config();
const mongoose = require('mongoose');

const User = require('../models/User');
const Course = require('../models/Course');
const AcademicTerm = require('../models/AcademicTerm');
const StudentCourseRecord = require('../models/StudentCourseRecord');
const { ROLES } = require('../constants/roles');

async function seedStudentCourseRecords() {
  const uri =
    process.env.MONGODB_URI ||
    process.env.MONGO_URI ||
    process.env.DATABASE_URL;

  if (!uri) {
    throw new Error(
      'Database URI not found. Check the variable used in server/.env.'
    );
  }

  await mongoose.connect(uri);

  const existing = await StudentCourseRecord.countDocuments();

  if (existing > 0) {
    console.log(
      `Stopped safely: ${existing} academic records already exist.`
    );
    return;
  }

  const [students, courses, terms] = await Promise.all([
    User.find({ role: ROLES.ADVISING_STUDENT }),
    Course.find({}),
    AcademicTerm.find({}),
  ]);

  if (!students.length || !courses.length || !terms.length) {
    throw new Error(
      'Students, courses, or academic terms are missing. No records inserted.'
    );
  }

  const records = [];

  for (const student of students) {
    const eligibleCourses = courses.filter((course) => {
      const majors = (course.majors || []).map((item) =>
        typeof item === 'string' ? item : item.major
      );

      return !student.major || majors.includes(student.major);
    });

    if (!eligibleCourses.length) continue;

    const term =
      terms.find((item) => item.season === 'Winter') || terms[0];

    const sample = eligibleCourses.slice(0, 4);

    sample.forEach((course, index) => {
      records.push({
        student: student._id,
        course: course._id,
        academicTerm: term._id,
        status: index < 3 ? 'completed' : 'current',
        grade: index < 3 ? ['A', 'B+', 'A-'][index] : null,
      });
    });
  }

  if (!records.length) {
    throw new Error('No eligible courses found. No records inserted.');
  }

  await StudentCourseRecord.insertMany(records);

  console.log(`Inserted ${records.length} demo academic records.`);
}

seedStudentCourseRecords()
  .catch((error) => {
    console.error('Seeding failed:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
