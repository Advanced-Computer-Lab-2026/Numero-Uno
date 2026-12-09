const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv();

const request = require('supertest');
const app = require('../app');
const User = require('../models/User');
const AcademicTerm = require('../models/AcademicTerm');
const AdvisingDraft = require('../models/AdvisingDraft');
const Notification = require('../models/Notification');
const { ROLES } = require('../constants/roles');
const { signToken } = require('../services/tokenService');
const { targetCounts } = require('../services/workloadBalancerService');

const PASSWORD = 'Correct-Horse-1';
let seq = 0;
const createUser = (overrides = {}) => {
  seq += 1;
  return User.create({ fullName: `User ${seq}`, email: `user${seq}@guc.edu.eg`, password: PASSWORD, role: ROLES.ADVISOR, ...overrides });
};
const createStudent = (fullName, advisor) => {
  seq += 1;
  return createUser({
    fullName, email: `student${seq}@student.guc.edu.eg`, role: ROLES.ADVISING_STUDENT, studentId: `64-${1000 + seq}`, major: 'CS',
    currentSemester: 5, ...(advisor && { advisor: advisor._id }),
  });
};
const as = (user) => ({ Authorization: `Bearer ${signToken(user)}` });

// Dr. A has 7 students (one with a draft in progress), Dr. B has 1, Dr. C none, and 2 have no advisor: 10 in all.
// Even is 4, 3, 3; Dr. A keeps the extra one because they already have the most, so 5 students move.
async function makeScene() {
  const coordinator = await createUser({ fullName: 'Coord', role: ROLES.COORDINATOR });
  const a = await createUser({ fullName: 'Dr. A', isAdvisorInSystem: true });
  const b = await createUser({ fullName: 'Dr. B', isAdvisorInSystem: true });
  const c = await createUser({ fullName: 'Dr. C', isAdvisorInSystem: true });
  await createUser({ fullName: 'Dr. Out', isAdvisorInSystem: false });
  const ofA = [];
  for (const name of ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7']) ofA.push(await createStudent(`Student ${name}`, a));
  const ofB = await createStudent('Student B1', b);
  const loose = [await createStudent('Student U1', null), await createStudent('Student U2', null)];
  const term = await AcademicTerm.create({
    season: 'Winter', academicYear: '2025/2026', termStart: '2025-10-01', termEnd: '2025-10-28',
    teachingStart: '2025-10-02', teachingEnd: '2025-10-27',
    advisingDeadline: '2025-10-02T10:00:00.000Z', swapDeadline: '2025-10-03T10:00:00.000Z',
  });
  // Student A1 is in the middle of advising.
  await AdvisingDraft.create({ student: ofA[0]._id, academicTerm: term._id, status: 'Draft' });
  return { coordinator, a, b, c, ofA, ofB, loose };
}

const preview = (user) => request(app).get('/api/advisors/balance').set(as(user));
const apply = (user, moves) => request(app).post('/api/advisors/balance').set(as(user)).send({ moves });
const undo = (user, moves) => request(app).post('/api/advisors/balance/undo').set(as(user)).send({ moves });
const asMove = (move) => ({ studentId: move.student.id, fromAdvisorId: move.from?.id ?? null, toAdvisorId: move.to.id });

beforeAll(connect);
afterEach(clear);
afterAll(disconnect);

describe('targetCounts', () => {
  it('evens counts within one, never below the students who must stay', () => {
    const advisors = (rows) => rows.map(([id, before, staying]) => ({ id, fullName: id, before, staying }));
    const plain = targetCounts(advisors([['a', 7, 0], ['b', 1, 0], ['c', 0, 0]]), 10);
    expect([...plain.values()]).toEqual([4, 3, 3]);
    // Six of A's students must stay: A keeps 6 and the other four are split 2 and 2.
    const held = targetCounts(advisors([['a', 7, 6], ['b', 1, 0], ['c', 0, 0]]), 10);
    expect([...held.values()]).toEqual([6, 2, 2]);
  });
});

describe('Advisor Workload Balancer', () => {
  it('previews an even split, keeps students in the middle of advising, and changes nothing', async () => {
    const { coordinator, a, ofA } = await makeScene();

    const res = await preview(coordinator);

    expect(res.status).toBe(200);
    const { advisors, moves, staying, totalStudents, unassigned } = res.body.data;
    expect([totalStudents, unassigned]).toEqual([10, 2]);
    expect(advisors.map((row) => [row.fullName, row.before, row.after])).toEqual([['Dr. A', 7, 4], ['Dr. B', 1, 3], ['Dr. C', 0, 3]]);
    // The two without an advisor are placed first, then three of Dr. A's.
    expect(moves).toHaveLength(5);
    expect(moves.slice(0, 2).map((move) => [move.student.fullName, move.from])).toEqual([['Student U1', null], ['Student U2', null]]);
    expect(moves.slice(2).every((move) => move.from.fullName === 'Dr. A')).toBe(true);
    expect(moves.some((move) => move.student.id === ofA[0].id)).toBe(false);
    expect(staying).toEqual([{ student: expect.objectContaining({ fullName: 'Student A1' }), advisor: { id: a.id, fullName: 'Dr. A' }, reasons: ['Advising draft in progress'] }]);
    expect(await User.countDocuments({ advisor: a._id })).toBe(7);
  });

  it('applies only the chosen moves through the usual assignment, and skips a student changed since the preview', async () => {
    const { coordinator, a, b, c } = await makeScene();
    const { moves } = (await preview(coordinator)).body.data;
    const fromA = moves.filter((move) => move.from?.id === a.id);
    // Someone moves one of them to Dr. B after the preview.
    await User.updateOne({ _id: fromA[1].student.id }, { advisor: b._id });

    const res = await apply(coordinator, [asMove(moves[0]), asMove(fromA[0]), asMove(fromA[1])]);

    expect(res.status).toBe(200);
    expect(res.body.data.moved.map((item) => item.student.id)).toEqual([moves[0].student.id, fromA[0].student.id]);
    expect(res.body.data.skipped).toEqual([{ student: expect.objectContaining({ id: fromA[1].student.id }), reason: expect.stringMatching(/changed/) }]);
    const movedStudent = await User.findById(fromA[0].student.id);
    expect(String(movedStudent.advisor)).toBe(fromA[0].to.id);
    expect(movedStudent.advisorHistory).toHaveLength(1);
    expect(String(movedStudent.advisorHistory[0].previousAdvisor)).toBe(a.id);
    expect(String(movedStudent.advisorHistory[0].changedBy)).toBe(coordinator.id);
    // Req 119: the receiving Advisor is told.
    expect(await Notification.countDocuments({ recipient: { $in: [b._id, c._id] }, type: 'advisor_assignment' })).toBe(2);
  });

  it('undoes a balance, leaving previously unassigned students with their new advisor', async () => {
    const { coordinator, a } = await makeScene();
    const { moves } = (await preview(coordinator)).body.data;
    const chosen = [moves[0], moves[2]];
    await apply(coordinator, chosen.map(asMove));

    const res = await undo(coordinator, chosen.map(asMove));

    expect(res.status).toBe(200);
    expect(res.body.data.moved.map((item) => item.student.id)).toEqual([moves[2].student.id]);
    expect(String((await User.findById(moves[2].student.id)).advisor)).toBe(a.id);
    expect(res.body.data.skipped).toEqual([{ student: expect.objectContaining({ id: moves[0].student.id }), reason: expect.stringMatching(/no advisor before/) }]);
    expect(String((await User.findById(moves[0].student.id)).advisor)).toBe(moves[0].to.id);
  });

  it('says there is nothing to move when already even, and is for Coordinators only', async () => {
    const coordinator = await createUser({ fullName: 'Coord', role: ROLES.COORDINATOR });
    const a = await createUser({ fullName: 'Dr. A', isAdvisorInSystem: true });
    const b = await createUser({ fullName: 'Dr. B', isAdvisorInSystem: true });
    const student = await createStudent('Student X', a);
    await createStudent('Student Y', b);
    await createStudent('Student Z', b);

    const res = await preview(coordinator);
    expect(res.body.data.moves).toEqual([]);

    expect((await preview(a)).status).toBe(403);
    expect((await preview(student)).status).toBe(403);
    expect((await apply(a, [{ studentId: student.id, fromAdvisorId: a.id, toAdvisorId: b.id }])).status).toBe(403);
    expect((await apply(coordinator, [])).status).toBe(400);
  });
});
