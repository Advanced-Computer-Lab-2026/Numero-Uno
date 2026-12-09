// Advisor Workload Balancer (docs/PITCH-FEATURES.md, F6): a Coordinator previews a split that evens out how many
// advising students each active advisor has, then confirms the moves they keep, and can undo them. Every move goes
// through the existing assignment action, so advisor history (Req 14) and the Advisor's notification (Req 119) work
// as for a single reassignment. Students in the middle of advising stay with their advisor.
const mongoose = require('mongoose');
const User = require('../models/User');
const AdvisingDraft = require('../models/AdvisingDraft');
const SlotChangeRequest = require('../models/SlotChangeRequest');
const SwapRequest = require('../models/SwapRequest');
const MandatoryCourseRemovalRequest = require('../models/MandatoryCourseRemovalRequest');
const ExtraHoursRequest = require('../models/ExtraHoursRequest');
const ExitExamRequest = require('../models/ExitExamRequest');
const GraduationPlan = require('../models/GraduationPlan');
const AppError = require('../utils/AppError');
const { ROLES } = require('../constants/roles');
const { assignAdvisorToStudent } = require('./advisorService');

const MAX_MOVES = 1000;
// A document, an ObjectId, a plain { id } row or a string, as a string id.
const idOf = (value) => {
  if (value == null) return null;
  if (value._id) return String(value._id);
  if (typeof value === 'object' && typeof value.id === 'string') return value.id;
  return String(value);
};
const byName = (a, b) => a.fullName.localeCompare(b.fullName, 'en') || idOf(a).localeCompare(idOf(b));

// Why each student must stay with their advisor: work their advisor has in hand. Keyed by student id.
async function reasonsToStay(studentIds) {
  const filter = (field = 'student') => ({ [field]: { $in: studentIds } });
  const checks = [
    ['Advising draft in progress', AdvisingDraft.distinct('student', { ...filter(), status: { $in: ['Draft', 'Ready for Student Review'] } })],
    ['Pending slot-change request', SlotChangeRequest.distinct('student', { ...filter(), status: 'Pending' })],
    ['Open swap request', SwapRequest.distinct('requester', { ...filter('requester'), status: 'Open' })],
    ['Pending mandatory-course removal', MandatoryCourseRemovalRequest.distinct('student', { ...filter(), status: 'pending' })],
    ['Pending extra-hours request', ExtraHoursRequest.distinct('student', { ...filter(), decision: 'Pending' })],
    ['Pending exit-exam request', ExitExamRequest.distinct('student', { ...filter(), status: 'pending' })],
    ['Graduation plan awaiting a decision', GraduationPlan.distinct('student', { ...filter(), status: 'submitted' })],
  ];
  const results = await Promise.all(checks.map(([, query]) => query));
  const reasons = new Map();
  checks.forEach(([reason], index) => {
    for (const id of results[index]) {
      const key = idOf(id);
      if (!reasons.has(key)) reasons.set(key, []);
      reasons.get(key).push(reason);
    }
  });
  return reasons;
}

// The target count for each advisor: as even as possible, never fewer than the students who must stay with them.
// The highest level L with sum(max(staying, L)) <= total is filled first; the few students left over go one each to
// advisors at L, those who already have the most first, so fewer students move.
function targetCounts(advisors, total) {
  const fill = (level) => advisors.reduce((sum, advisor) => sum + Math.max(advisor.staying, level), 0);
  let level = 0;
  while (fill(level + 1) <= total) level += 1;
  const targets = new Map(advisors.map((advisor) => [advisor.id, Math.max(advisor.staying, level)]));
  let left = total - fill(level);
  const atLevel = advisors
    .filter((advisor) => advisor.staying <= level)
    .sort((a, b) => b.before - a.before || byName(a, b));
  for (const advisor of atLevel) {
    if (left === 0) break;
    targets.set(advisor.id, level + 1);
    left -= 1;
  }
  return targets;
}

const personDto = (person) => (person ? { id: idOf(person), fullName: person.fullName } : null);
const studentDto = (student) => ({ id: idOf(student), fullName: student.fullName, studentId: student.studentId ?? null });

// The preview: each advisor's count before and after, every proposed move, and who stays and why. Changes nothing.
async function previewBalance() {
  const [advisorDocs, students] = await Promise.all([
    User.find({ role: ROLES.ADVISOR, isAdvisorInSystem: true, isActive: true }).select('fullName email'),
    User.find({ role: ROLES.ADVISING_STUDENT }).select('fullName studentId advisor'),
  ]);
  if (!advisorDocs.length) throw new AppError(409, 'There are no active advisors in the advising system to balance between.');

  const activeIds = new Set(advisorDocs.map((advisor) => advisor.id));
  const reasons = await reasonsToStay(students.map((student) => student._id));
  const caseload = new Map(advisorDocs.map((advisor) => [advisor.id, { staying: [], movable: [] }]));
  // Students with no advisor, or one who is no longer active in the system, must be placed.
  const toPlace = [];
  for (const student of students) {
    const load = caseload.get(idOf(student.advisor));
    if (!load) toPlace.push(student);
    else if (reasons.has(student.id)) load.staying.push(student);
    else load.movable.push(student);
  }

  const advisors = advisorDocs
    .map((advisor) => {
      const load = caseload.get(advisor.id);
      return { id: advisor.id, fullName: advisor.fullName, email: advisor.email, before: load.staying.length + load.movable.length, staying: load.staying.length };
    })
    .sort(byName);
  const targets = targetCounts(advisors, students.length);

  // Students leaving: those to place first, then from the busiest advisors, by name.
  const pool = toPlace.sort(byName).map((student) => ({ student, from: student.advisor }));
  for (const advisor of [...advisors].sort((a, b) => b.before - targets.get(b.id) - (a.before - targets.get(a.id)) || byName(a, b))) {
    const surplus = advisor.before - targets.get(advisor.id);
    if (surplus <= 0) continue;
    const doc = advisorDocs.find((item) => item.id === advisor.id);
    caseload.get(advisor.id).movable.sort(byName).slice(0, surplus).forEach((student) => pool.push({ student, from: doc }));
  }
  // Each goes to the advisor still furthest below their target.
  const room = new Map(advisors.map((advisor) => [advisor.id, Math.max(0, targets.get(advisor.id) - advisor.before)]));
  const fromIds = new Set(students.filter((student) => !activeIds.has(idOf(student.advisor))).map((student) => idOf(student.advisor)));
  const formerAdvisors = fromIds.size
    ? new Map((await User.find({ _id: { $in: [...fromIds].filter(Boolean) } }).select('fullName')).map((user) => [user.id, user]))
    : new Map();
  const moves = [];
  for (const { student, from } of pool) {
    const to = [...advisors].sort((a, b) => room.get(b.id) - room.get(a.id) || byName(a, b))[0];
    if (!to || room.get(to.id) === 0) break;
    room.set(to.id, room.get(to.id) - 1);
    const fromPerson = from && activeIds.has(idOf(from)) ? from : formerAdvisors.get(idOf(from)) ?? null;
    moves.push({ student: studentDto(student), from: personDto(fromPerson), to: personDto(to) });
  }

  const staying = [];
  for (const advisor of advisors) {
    for (const student of caseload.get(advisor.id).staying.sort(byName)) {
      staying.push({ student: studentDto(student), advisor: personDto(advisor), reasons: reasons.get(student.id) });
    }
  }
  return {
    totalStudents: students.length,
    unassigned: toPlace.length,
    advisors: advisors.map(({ id, fullName, email, before, staying: stay }) => ({
      id, fullName, email, before, staying: stay, after: targets.get(id),
    })),
    moves,
    staying,
  };
}

// Applies moves one by one through the assignment action. A student whose advisor is no longer `fromAdvisorId`, who
// is now in the middle of advising, or whose new advisor cannot take students, is skipped and reported.
async function applyMoves(moves, coordinator) {
  if (!Array.isArray(moves) || moves.length === 0) throw new AppError(400, 'Choose at least one move.');
  if (moves.length > MAX_MOVES) throw new AppError(400, `At most ${MAX_MOVES} moves at a time.`);
  const valid = (id) => typeof id === 'string' && mongoose.isObjectIdOrHexString(id);
  for (const move of moves) {
    if (!valid(move?.studentId) || !valid(move?.toAdvisorId) || !(move.fromAdvisorId === null || valid(move.fromAdvisorId))) {
      throw new AppError(400, 'Each move needs a student, the advisor it is moving from (or null) and the advisor it goes to.');
    }
  }

  const ids = moves.map((move) => move.studentId);
  const [students, reasons] = await Promise.all([
    User.find({ _id: { $in: ids }, role: ROLES.ADVISING_STUDENT }).select('fullName studentId'),
    reasonsToStay(ids),
  ]);
  const byId = new Map(students.map((student) => [student.id, student]));
  const moved = [];
  const skipped = [];
  for (const move of moves) {
    const student = byId.get(move.studentId);
    if (!student) {
      skipped.push({ student: { id: move.studentId, fullName: 'Unknown student', studentId: null }, reason: 'Advising student not found.' });
      continue;
    }
    if (reasons.has(student.id)) {
      skipped.push({ student: studentDto(student), reason: `Now in the middle of advising: ${reasons.get(student.id).join(', ').toLowerCase()}.` });
      continue;
    }
    try {
      const result = await assignAdvisorToStudent(move.studentId, move.toAdvisorId, coordinator, { expectedAdvisorId: move.fromAdvisorId });
      moved.push({ student: studentDto(student), fromAdvisorId: move.fromAdvisorId, to: { id: result.advisor.id, fullName: result.advisor.fullName } });
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      skipped.push({ student: studentDto(student), reason: error.message });
    }
  }
  return { moved, skipped };
}

// Undo: each moved student goes back to the advisor they had, if they are still with the advisor the balance gave
// them. Students who had no advisor before keep their new one: the balancer never leaves a student unassigned.
async function undoMoves(moves, coordinator) {
  if (!Array.isArray(moves) || moves.length === 0) throw new AppError(400, 'There is nothing to undo.');
  const keep = moves.filter((move) => move?.fromAdvisorId == null);
  const back = moves
    .filter((move) => move?.fromAdvisorId != null)
    .map((move) => ({ studentId: move.studentId, fromAdvisorId: move.toAdvisorId, toAdvisorId: move.fromAdvisorId }));
  const result = back.length ? await applyMoves(back, coordinator) : { moved: [], skipped: [] };
  const kept = keep.length
    ? await User.find({ _id: { $in: keep.map((move) => move.studentId).filter((id) => mongoose.isObjectIdOrHexString(id)) } }).select('fullName studentId')
    : [];
  return {
    moved: result.moved,
    skipped: [
      ...result.skipped,
      ...kept.map((student) => ({ student: studentDto(student), reason: 'Had no advisor before the balance, so keeps the new one.' })),
    ],
  };
}

module.exports = { previewBalance, applyMoves, undoMoves, targetCounts };
