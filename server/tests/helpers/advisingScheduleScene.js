// A small advising scene for the schedule slot, review and processing tests (Req 75-81): a Coordinator, an
// Advisor, an Administrator, an advising student, one term, two published offerings and the student's advising
// schedule (AdvisingDraft) with both courses and no groups chosen yet.
const request = require('supertest');
const app = require('../../app');
const User = require('../../models/User');
const Course = require('../../models/Course');
const AcademicTerm = require('../../models/AcademicTerm');
const CourseOffering = require('../../models/CourseOffering');
const AdvisingDraft = require('../../models/AdvisingDraft');
const { ROLES } = require('../../constants/roles');
const { signToken } = require('../../services/tokenService');

const PASSWORD = 'Correct-Horse-1';

const as = (user) => {
  const auth = (req) => (user ? req.set('Authorization', `Bearer ${signToken(user)}`) : req);
  return {
    get: (path) => auth(request(app).get(path)),
    post: (path, body) => auth(request(app).post(path)).send(body),
    put: (path, body) => auth(request(app).put(path)).send(body),
    delete: (path) => auth(request(app).delete(path)),
  };
};

const slot = (type, groupNumber, day, startTime, endTime, overrides = {}) => ({
  type,
  groupNumber,
  day,
  startTime,
  endTime,
  room: `${type.charAt(0).toUpperCase()}${groupNumber}`,
  maxCapacity: 30,
  ...overrides,
});

// CSEN 401 has lectures and tutorials, CSEN 403 has a lecture and a lab. Its lecture group 1 is at the same time
// as CSEN 401's lecture group 1 and tutorial group 2, so choosing one makes the others clash.
async function makeScene() {
  const [coordinator, advisor, admin, student] = await Promise.all([
    User.create({ fullName: 'Tarek Zaki', email: 'coordinator@guc.edu.eg', password: PASSWORD, role: ROLES.COORDINATOR }),
    User.create({ fullName: 'Nadia Farouk', email: 'advisor@guc.edu.eg', password: PASSWORD, role: ROLES.ADVISOR, isAdvisorInSystem: true }),
    User.create({ fullName: 'Mona Ibrahim', email: 'admin@guc.edu.eg', password: PASSWORD, role: ROLES.ADMINISTRATOR }),
    User.create({
      fullName: 'Ahmed Hassan',
      email: 'ahmed@student.guc.edu.eg',
      password: PASSWORD,
      role: ROLES.ADVISING_STUDENT,
      studentId: '58-1001',
      major: 'CS',
      currentSemester: 4,
      gpa: 2.1,
      scheduleStatus: 'Draft',
    }),
  ]);
  const term = await AcademicTerm.create({
    season: 'Winter',
    academicYear: '2026/2027',
    termStart: '2026-10-01',
    termEnd: '2027-01-31',
    teachingStart: '2026-10-05',
    teachingEnd: '2027-01-20',
    advisingDeadline: '2027-01-15T23:59:00Z',
    swapDeadline: '2027-01-15T23:59:00Z',
  });
  const [csen401, csen403] = await Promise.all([
    Course.create({ code: 'CSEN 401', name: 'Computer Programming Lab', creditHours: 4, type: 'core', majors: [{ major: 'CS', semester: 4 }], seasons: ['Winter'] }),
    Course.create({ code: 'CSEN 403', name: 'Concepts of Programming Languages', creditHours: 4, type: 'core', majors: [{ major: 'CS', semester: 4 }], seasons: ['Winter'] }),
  ]);
  const offering = (course, slots) =>
    CourseOffering.create({ course: course._id, academicTerm: term._id, eligibleGroups: [{ major: 'CS', semester: 4 }], published: true, slots });
  const [programming, languages] = await Promise.all([
    offering(csen401, [
      slot('lecture', 1, 'Saturday', '08:30', '10:00'),
      slot('lecture', 2, 'Sunday', '08:30', '10:00', { maxCapacity: 1, assignedStudentCount: 1 }),
      slot('tutorial', 1, 'Monday', '10:15', '11:45', { maxCapacity: 25 }),
      slot('tutorial', 2, 'Saturday', '08:30', '10:00', { maxCapacity: 25 }),
    ]),
    offering(csen403, [
      slot('lecture', 1, 'Saturday', '08:30', '10:00', { room: 'H13' }),
      slot('lab', 1, 'Tuesday', '12:00', '13:30', { maxCapacity: 20 }),
    ]),
  ]);
  const draft = await AdvisingDraft.create({
    student: student._id,
    academicTerm: term._id,
    courses: [
      { course: csen401._id, offering: programming._id },
      { course: csen403._id, offering: languages._id },
    ],
    history: [{ actor: coordinator._id, event: 'Draft created' }],
  });
  const slotOf = (offeringDoc, type, groupNumber) =>
    offeringDoc.slots.find((item) => item.type === type && item.groupNumber === groupNumber);

  return { coordinator, advisor, admin, student, term, csen401, csen403, programming, languages, draft, slotOf };
}

// A slot's current seat count, read from the database.
async function seatsTaken(offeringId, slotId) {
  const offeringDoc = await CourseOffering.findById(offeringId);
  return offeringDoc.slots.id(slotId).assignedStudentCount;
}

module.exports = { as, makeScene, seatsTaken };
