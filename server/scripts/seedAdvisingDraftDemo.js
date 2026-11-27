// Idempotent, local demo data for advising schedule drafts and mandatory-course selection (Req 63).
// Run with: npm run seed:advising-draft (from server/).
// This script only upserts records using the reserved demo student, term and course codes below.
require('dotenv').config({ quiet: true });
const mongoose = require('mongoose');
const User = require('../models/User');
const AcademicTerm = require('../models/AcademicTerm');
const Course = require('../models/Course');
const CourseOffering = require('../models/CourseOffering');
const StudentCourseRecord = require('../models/StudentCourseRecord');
const SchedulingPreference = require('../models/SchedulingPreference');
const AdvisingScheduleDraft = require('../models/AdvisingScheduleDraft');
const AdvisingDraft = require('../models/AdvisingDraft');
const { ROLES } = require('../constants/roles');

const DEMO_EMAIL = 'draft.demo@student.guc.edu.eg';
const TERM_KEY = { season: 'Winter', academicYear: '2026/2027' };
const PASSWORD = process.env.SEED_PASSWORD || 'Password123!';

async function upsertCourse(code, data) {
  return Course.findOneAndUpdate({ code }, { $set: { code, faculty: 'MET', ...data } }, { upsert: true, new: true, runValidators: true });
}

async function run() {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is not set.');
  if (process.env.NODE_ENV === 'production') throw new Error('Refusing to seed demo data in production.');
  await mongoose.connect(process.env.MONGO_URI);

  const coordinator = await User.findOne({ role: ROLES.COORDINATOR, isActive: true }).sort({ createdAt: 1 });
  if (!coordinator) throw new Error('Run npm run seed first; an active Coordinator is required.');

  const student = await User.findOneAndUpdate(
    { email: DEMO_EMAIL },
    { $set: {
      fullName: 'Draft Demo Student', email: DEMO_EMAIL, role: ROLES.ADVISING_STUDENT,
      isActive: true, studentId: '58-9090', major: 'CS', currentSemester: 4,
      gpa: 3.2,
      academicStanding: 'Good Standing', faculty: 'MET', enrollmentStatus: 'Enrolled',
      password: PASSWORD, advisor: coordinator._id, scheduleStatus: 'Not Started', blockingStep: null,
    } },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
  );
  // Ensure the password gets hashed using the User save hook (update queries do not run it).
  student.password = PASSWORD;
  await student.save();

  const termDates = {
    termStart: new Date('2026-10-01T00:00:00.000Z'),
    termEnd: new Date('2027-01-31T00:00:00.000Z'),
    teachingStart: new Date('2026-10-05T00:00:00.000Z'),
    teachingEnd: new Date('2027-01-20T00:00:00.000Z'),
    advisingDeadline: new Date('2027-01-15T23:59:00.000Z'),
    swapDeadline: new Date('2027-01-15T23:59:00.000Z'),
  };
  const term = await AcademicTerm.findOneAndUpdate(
    TERM_KEY,
    { $set: { ...TERM_KEY, ...termDates, createdBy: coordinator._id } },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
  );

  const prerequisite = await upsertCourse('ACL-DEMO 201', {
    name: 'Draft Demo Completed Prerequisite', creditHours: 4, type: 'core',
    majors: [{ major: 'CS', semester: 2 }], seasons: ['Winter'], prerequisites: [],
  });
  const eligible = await upsertCourse('ACL-DEMO 401', {
    name: 'Draft Demo Eligible Course', creditHours: 4, type: 'core',
    majors: [{ major: 'CS', semester: 4 }], seasons: ['Winter'], prerequisites: [prerequisite._id],
  });
  await upsertCourse('ACL-DEMO 501', {
    name: 'Draft Demo Later-Semester Course', creditHours: 4, type: 'core',
    majors: [{ major: 'CS', semester: 5 }], seasons: ['Winter'], prerequisites: [],
  });
  const blockedPrerequisite = await upsertCourse('ACL-DEMO 301', {
    name: 'Draft Demo Uncompleted Prerequisite', creditHours: 4, type: 'core',
    majors: [{ major: 'CS', semester: 3 }], seasons: ['Winter'], prerequisites: [],
  });
  const blocked = await upsertCourse('ACL-DEMO 402', {
    name: 'Draft Demo Prerequisite-Blocked Course', creditHours: 4, type: 'core',
    majors: [{ major: 'CS', semester: 4 }], seasons: ['Winter'], prerequisites: [blockedPrerequisite._id],
  });
  const mandatory = await upsertCourse('ACL-DEMO 303', {
    name: 'Draft Demo Mandatory Retake', creditHours: 4, type: 'core',
    majors: [{ major: 'CS', semester: 3 }], seasons: ['Winter'], prerequisites: [],
  });
  const capacityCourses = await Promise.all([
    ...[403, 404, 405, 406, 407, 408].map((number) => upsertCourse(`ACL-DEMO ${number}`, {
      name: `Draft Demo Credit Limit Course ${number}`, creditHours: 4, type: 'core',
      majors: [{ major: 'CS', semester: 4 }], seasons: ['Winter'], prerequisites: [],
    })),
    upsertCourse('ACL-DEMO 409', {
      name: 'Draft Demo Final Two Credit Hours', creditHours: 2, type: 'core',
      majors: [{ major: 'CS', semester: 4 }], seasons: ['Winter'], prerequisites: [],
    }),
    upsertCourse('ACL-DEMO 410', {
      name: 'Draft Demo Over Limit Course', creditHours: 4, type: 'core',
      majors: [{ major: 'CS', semester: 4 }], seasons: ['Winter'], prerequisites: [],
    }),
  ]);

  const makeSlots = (prefix) => [
    { type: 'lecture', groupNumber: 1, day: 'Saturday', startTime: '08:30', endTime: '10:00', room: `${prefix}-L`, maxCapacity: 40, assignedStudentCount: 0 },
    { type: 'tutorial', groupNumber: 1, day: 'Monday', startTime: '10:15', endTime: '11:45', room: `${prefix}-T`, maxCapacity: 40, assignedStudentCount: 0 },
  ];
  async function upsertOffering(course, prefix, eligibleSemester = 4) {
    return CourseOffering.findOneAndUpdate(
      { course: course._id, academicTerm: term._id },
      { $set: {
        course: course._id, academicTerm: term._id, instructors: [coordinator._id],
        eligibleGroups: [{ major: 'CS', semester: eligibleSemester }], published: true,
        slots: makeSlots(prefix), createdBy: coordinator._id,
      } },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
    );
  }
  await upsertOffering(eligible, 'ACL-DEMO-ELIGIBLE');
  await upsertOffering(blocked, 'ACL-DEMO-BLOCKED');
  // Keep the retake offering in its original semester while the demo student is in semester 4.
  // This reproduces the lower-semester mandatory-retake case that must remain addable.
  await upsertOffering(mandatory, 'ACL-DEMO-MANDATORY', 3);
  for (const course of capacityCourses) await upsertOffering(course, `ACL-DEMO-${course.code.replace('ACL-DEMO ', '')}`);

  await StudentCourseRecord.findOneAndUpdate(
    { student: student._id, course: prerequisite._id, academicTerm: term._id, examSession: 'regular' },
    { $set: { student: student._id, course: prerequisite._id, academicTerm: term._id, examSession: 'regular', status: 'completed', grade: 'B+' } },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
  );
  await StudentCourseRecord.findOneAndUpdate(
    { student: student._id, course: blockedPrerequisite._id, academicTerm: term._id, examSession: 'regular' },
    { $set: { student: student._id, course: blockedPrerequisite._id, academicTerm: term._id, examSession: 'regular', status: 'current', grade: null } },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
  );
  await StudentCourseRecord.findOneAndUpdate(
    { student: student._id, course: mandatory._id, academicTerm: term._id, examSession: 'regular' },
    { $set: { student: student._id, course: mandatory._id, academicTerm: term._id, examSession: 'regular', status: 'failed', grade: 'F' } },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
  );
  await SchedulingPreference.findOneAndUpdate(
    { student: student._id, academicTerm: term._id },
    { $set: {
      items: [
        { type: 'preferred-day', priority: 1, day: 'Monday' },
        { type: 'avoided-time', priority: 2, startTime: '08:00', endTime: '09:30' },
        { type: 'preferred-group', priority: 3, groupNumber: 1 },
      ],
      note: 'Demo preference: keep classes later in the morning when possible.',
    } },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
  );
  // Keep this reserved demo draft empty so Req 63 can be tested from the mandatory-first step.
  await AdvisingScheduleDraft.updateOne(
    { student: student._id, academicTerm: term._id },
    { $set: { entries: [] } },
  );
  await AdvisingDraft.updateOne(
    { student: student._id, academicTerm: term._id },
    {
      $set: { status: 'Draft', courses: [] },
      $unset: { bachelorProject: 1 },
      $push: { history: { actor: coordinator._id, event: 'Demo draft reset', note: 'Reset by the local advising draft demo seed.' } },
    },
  );
  await User.updateOne({ _id: student._id, role: 'advising_student' }, {
    $set: { scheduleStatus: 'Draft', blockingStep: 'Advisor review' },
  });

  console.log('Advising draft demo data is ready.');
  console.log(`Student: ${student.fullName} (${student.email}), password: ${PASSWORD}`);
  console.log(`Term: ${term.season} ${term.academicYear}`);
  console.log('Expected mandatory offering: ACL-DEMO 303 (failed retake). Expected eligible offering: ACL-DEMO 401.');
  console.log('Retake case: Draft Demo Student is in semester 4; ACL-DEMO 303 is offered to semester 3.');
  console.log('Credit-limit sequence: add ACL-DEMO 401 and 403–408 (4 hours each), then ACL-DEMO 409 (2 hours) to reach 34 total with the mandatory course. ACL-DEMO 410 (4 hours) is the over-limit case.');
  console.log('Expected filtered offerings: ACL-DEMO 402 (uncompleted prerequisite), ACL-DEMO 501 (semester 5).');
  console.log('Log in as an Advisor or Coordinator to open Advising schedule draft.');
}

run().catch((error) => {
  console.error('Could not seed advising draft demo data:', error.message);
  process.exitCode = 1;
}).finally(() => mongoose.disconnect());
