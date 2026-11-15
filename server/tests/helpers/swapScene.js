// Test data for whole-schedule swaps (Req 35-39): one term with three CS semester-3 groups that study exactly the
// same courses (G1, G2, G3), one that doesn't (G4), and a group with the same courses in another term (G5).
// Students are assigned the way Req 30 assigns them: an assignment plus a seat in each of the group's slots.
const request = require('supertest');
const app = require('../../app');
const User = require('../../models/User');
const Course = require('../../models/Course');
const AcademicTerm = require('../../models/AcademicTerm');
const CourseOffering = require('../../models/CourseOffering');
const ScheduleTemplate = require('../../models/ScheduleTemplate');
const ScheduleAssignment = require('../../models/ScheduleAssignment');
const { ROLES } = require('../../constants/roles');
const { signToken } = require('../../services/tokenService');
const { slotKeys, addDeltas, applySlotDeltas } = require('../../services/seatService');

const PASSWORD = 'Correct-Horse-1';
const day = (value) => new Date(`${value}T00:00:00.000Z`);

const createTerm = (season, academicYear, [termStart, teachingStart, teachingEnd, termEnd], swapDeadline) =>
  AcademicTerm.create({
    season,
    academicYear,
    termStart: day(termStart),
    teachingStart: day(teachingStart),
    teachingEnd: day(teachingEnd),
    termEnd: day(termEnd),
    advisingDeadline: day(teachingStart),
    swapDeadline: new Date(swapDeadline),
  });

let studentCount = 0;
const createStudent = (overrides = {}) => {
  studentCount += 1;
  return User.create({
    password: PASSWORD,
    fullName: `Student ${studentCount}`,
    email: `swap.student${studentCount}@student.guc.edu.eg`,
    role: ROLES.NORMAL_STUDENT,
    studentId: `58-77${String(studentCount).padStart(2, '0')}`,
    major: 'CS',
    currentSemester: 3,
    ...overrides,
  });
};

// Req 30, done directly: the assignment, the student's study group, and a seat in every slot of the group.
async function assign(student, template) {
  await ScheduleAssignment.create({ student: student._id, academicTerm: template.academicTerm, template: template._id });
  await User.updateOne({ _id: student._id }, { $set: { studyGroup: template.studyGroup, scheduleStatus: 'Schedule Assigned' } });
  await applySlotDeltas(addDeltas(new Map(), { added: slotKeys(template.entries) }));
}

// Calls the API as `user` (or anonymously when null).
const as = (user) => {
  const withAuth = (req) => (user ? req.set('Authorization', `Bearer ${signToken(user)}`) : req);
  return {
    get: (path) => withAuth(request(app).get(path)),
    post: (path, body) => withAuth(request(app).post(path)).send(body ?? {}),
  };
};

// Every slot's assignedStudentCount, as { "offeringId:slotId": count }.
async function seatCounts() {
  const offerings = await CourseOffering.find();
  return Object.fromEntries(
    offerings.flatMap((offering) => offering.slots.map((slot) => [`${offering.id}:${slot.id}`, slot.assignedStudentCount])),
  );
}

async function buildSwapScene() {
  const term = await createTerm('Winter', '2098/2099', ['2098-09-20', '2098-09-27', '2099-01-07', '2099-01-31'], '2098-10-08T21:59:00.000Z');
  const otherTerm = await createTerm('Winter', '2097/2098', ['2097-09-20', '2097-09-27', '2098-01-07', '2098-01-31'], '2097-10-08T21:59:00.000Z');

  const course = (code, name, creditHours) =>
    Course.create({ code, name, creditHours, type: 'core', majors: [{ major: 'CS', semester: 3 }], seasons: ['Winter'] });
  const ds = await course('CSEN 301', 'Data Structures and Algorithms', 6);
  const maths = await course('MATH 401', 'Probability and Statistics', 4);

  const slot = (type, groupNumber, dayName, startTime, endTime, room) => ({
    type, groupNumber, day: dayName, startTime, endTime, room, maxCapacity: 30,
  });
  const offer = (c, t, slots) =>
    CourseOffering.create({ course: c._id, academicTerm: t._id, published: true, eligibleGroups: [{ major: 'CS', semester: 3 }], slots });
  const dsSlots = [
    slot('lecture', 1, 'Sunday', '08:30', '10:00', 'H13'),
    slot('tutorial', 1, 'Monday', '10:15', '11:45', 'C7.01'),
    slot('tutorial', 2, 'Monday', '12:00', '13:30', 'C7.02'),
    slot('tutorial', 3, 'Tuesday', '08:30', '10:00', 'C7.03'),
  ];
  const mathsSlots = [
    slot('lecture', 1, 'Saturday', '10:15', '11:45', 'H14'),
    slot('tutorial', 1, 'Sunday', '12:00', '13:30', 'C6.01'),
    slot('tutorial', 2, 'Wednesday', '12:00', '13:30', 'C6.02'),
  ];
  const dsOffering = await offer(ds, term, dsSlots);
  const mathsOffering = await offer(maths, term, mathsSlots);
  const oldDs = await offer(ds, otherTerm, dsSlots);
  const oldMaths = await offer(maths, otherTerm, mathsSlots);

  // [offering, lecture slot index, tutorial slot index]
  const template = (t, studyGroup, entries, published = true) =>
    ScheduleTemplate.create({
      academicTerm: t._id,
      major: 'CS',
      semester: 3,
      studyGroup,
      published,
      entries: entries.map(([offering, lecture, tutorial]) => ({
        offering: offering._id,
        lectureSlot: offering.slots[lecture]._id,
        tutorialSlot: offering.slots[tutorial]._id,
      })),
    });

  const groups = {
    G1: await template(term, 'G1', [[dsOffering, 0, 1], [mathsOffering, 0, 1]]),
    G2: await template(term, 'G2', [[dsOffering, 0, 2], [mathsOffering, 0, 1]]),
    G3: await template(term, 'G3', [[dsOffering, 0, 3], [mathsOffering, 0, 2]]),
    G4: await template(term, 'G4', [[dsOffering, 0, 2]]), // not the same courses
    G5: await template(otherTerm, 'G5', [[oldDs, 0, 1], [oldMaths, 0, 1]]), // same courses, another term
  };

  return { term, otherTerm, groups, offerings: { ds: dsOffering, maths: mathsOffering } };
}

module.exports = { buildSwapScene, createStudent, assign, as, seatCounts, day };
