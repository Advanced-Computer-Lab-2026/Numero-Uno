// A small advising scene for the graduation-plan tests (Req 103-114). The courses are offered in the seasons of
// the plan's actual window (nextPlanTerms), so the tests do not depend on today's date.
const mongoose = require('mongoose');
const request = require('supertest');
const app = require('../../app');
const User = require('../../models/User');
const Course = require('../../models/Course');
const StudentCourseRecord = require('../../models/StudentCourseRecord');
const { ROLES } = require('../../constants/roles');
const { signToken } = require('../../services/tokenService');
const { nextPlanTerms } = require('../../utils/graduationPlanRules');

const PASSWORD = 'Correct-Horse-1';

const createUser = (overrides = {}) =>
  User.create({ fullName: 'Test User', email: 'user@guc.edu.eg', password: PASSWORD, role: ROLES.ADVISOR, ...overrides });

const as = (user) => {
  const auth = (req) => req.set('Authorization', `Bearer ${signToken(user)}`);
  return {
    get: (path) => auth(request(app).get(path)),
    post: (path, body) => auth(request(app).post(path)).send(body),
    patch: (path, body) => auth(request(app).patch(path)).send(body),
    delete: (path) => auth(request(app).delete(path)),
  };
};

const course = (code, season, overrides = {}) =>
  Course.create({
    code,
    name: `Course ${code}`,
    creditHours: 6,
    type: 'core',
    majors: [{ major: 'CS', semester: 9 }],
    seasons: [season],
    ...overrides,
  });

async function makeScene() {
  const window = nextPlanTerms();
  const [first, second, third] = window;
  const advisor = await createUser({ fullName: 'Dr. Mona Advisor', email: 'mona@guc.edu.eg', isAdvisorInSystem: true });
  const otherAdvisor = await createUser({ fullName: 'Dr. Karim Other', email: 'karim@guc.edu.eg', isAdvisorInSystem: true });
  const coordinator = await createUser({ fullName: 'Coordinator Cee', email: 'cee@guc.edu.eg', role: ROLES.COORDINATOR });
  const student = await createUser({
    fullName: 'Sara Student',
    email: 'sara@student.guc.edu.eg',
    role: ROLES.ADVISING_STUDENT,
    studentId: '61-1001',
    major: 'CS',
    currentSemester: 9, // a 24-hour standard allowance (Req 59)
    advisor: advisor._id,
  });
  const otherStudent = await createUser({
    fullName: 'Omar Other',
    email: 'omar@student.guc.edu.eg',
    role: ROLES.ADVISING_STUDENT,
    studentId: '61-2002',
    major: 'CS',
    currentSemester: 9,
    advisor: otherAdvisor._id,
  });

  const done = await course('CSEN 101', first.season);
  const a = await course('CSEN 901', first.season);
  const b = await course('CSEN 902', second.season, { prerequisites: [a._id] });
  const c = await course('CSEN 903', third.season);
  const elective = await course('CSEN 951', first.season, { type: 'elective', creditHours: 4 });
  // The curriculum's two electives, already completed, so a plan needs no more (tests remove one to need one).
  const doneElectives = [
    await course('CSEN 941', first.season, { type: 'elective', creditHours: 4 }),
    await course('CSEN 942', first.season, { type: 'elective', creditHours: 4 }),
  ];
  const completed = (finished) =>
    StudentCourseRecord.create({
      student: student._id,
      course: finished._id,
      academicTerm: new mongoose.Types.ObjectId(),
      status: 'completed',
      grade: 'A',
    });
  await completed(done);
  for (const finished of doneElectives) await completed(finished);

  // Every remaining course in a valid term.
  const completeTerms = () => [
    { ...first, courses: [a.id] },
    { ...second, courses: [b.id] },
    { ...third, courses: [c.id] },
  ];
  return {
    window,
    advisor,
    otherAdvisor,
    coordinator,
    student,
    otherStudent,
    courses: { done, a, b, c, elective, doneElectives },
    completeTerms,
  };
}

module.exports = { as, createUser, makeScene };
