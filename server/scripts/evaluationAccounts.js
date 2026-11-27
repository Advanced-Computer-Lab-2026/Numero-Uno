// Shared by the evaluation seed scripts: the prepared student accounts (60-xxxx) and their academic history, built
// the same way every time so reruns are safe and transcripts stay realistic.
const User = require('../models/User');
const Term = require('../models/AcademicTerm');
const Record = require('../models/StudentCourseRecord');
const termService = require('../services/termService');

// Creates the account if it is missing. Repairs an account an earlier version made: only advising students have an
// Advisor, and the account stays at the prepared semester.
async function account(number, name, advisor, role = 'advising_student', semester = 3) {
  const studentId = `60-${number}`;
  let user = await User.findOne({ studentId });
  const email = `${name.toLowerCase().replace(/ /g, '.')}@student.guc.edu.eg`;
  const advising = role === 'advising_student';
  if (!user) user = await User.create({ studentId, fullName: name, email, role,
    password: process.env.SEED_PASSWORD || 'Password123!', ...(advising && { advisor: advisor._id }),
    faculty: 'MET', major: 'CS', gpa: 2.1, academicStanding: 'Good Standing',
    currentSemester: semester, studyGroup: 'G81', enrollmentStatus: 'Enrolled', isActive: true });
  if (user.email !== email || user.role !== role) throw new Error(`Account collision: ${studentId}`);
  const fix = {};
  if (!advising && user.advisor) fix.$unset = { advisor: '' };
  if (user.currentSemester !== semester) fix.$set = { currentSemester: semester };
  if (Object.keys(fix).length) {
    await User.updateOne({ _id: user._id }, fix);
    user = await User.findById(user._id);
  }
  console.log(`${studentId}: ${name} (${email})`);
  return user;
}

// The ten terms before Winter 2026/2027, newest first, with the dates scripts/seedTranscriptHistory.js uses.
const pastTerm = (season, year) => ({ season, academicYear: `${year}/${year + 1}`, ...(season === 'Winter'
  ? { termStart: `${year}-09-20`, teachingStart: `${year}-09-27`, teachingEnd: `${year + 1}-01-10`, termEnd: `${year + 1}-01-31`,
    advisingDeadline: `${year}-09-25T21:59:00.000Z`, swapDeadline: `${year}-10-08T21:59:00.000Z` }
  : { termStart: `${year + 1}-02-10`, teachingStart: `${year + 1}-02-17`, teachingEnd: `${year + 1}-06-05`, termEnd: `${year + 1}-06-20`,
    advisingDeadline: `${year + 1}-02-15T21:59:00.000Z`, swapDeadline: `${year + 1}-02-28T21:59:00.000Z` }) });
const PAST_TERMS = [2025, 2025, 2024, 2024, 2023, 2023, 2022, 2022, 2021, 2021]
  .map((year, i) => pastTerm(i % 2 ? 'Winter' : 'Spring', year));

// The ten earlier terms (created through the term service if missing); `terms[n - 1]` is n terms back.
async function pastTerms(admin) {
  const terms = [];
  for (const input of PAST_TERMS) {
    const key = { season: input.season, academicYear: input.academicYear };
    if (!await Term.exists(key)) {
      try { await termService.createTerm(input, admin); } catch (error) { console.log(`${key.season} ${key.academicYear} not created: ${error.message}`); }
    }
    terms.push(await Term.findOne(key));
  }
  return terms;
}

// A student's earlier-semester courses, each passed in the term they took it, plus `failed` failed in its own semester.
// Courses that need a failed course are left for later. An even semester in Winter is off-cycle, so its earlier
// semesters shift one term back to stay in their seasons; a semester-10 student has also passed the rest of semester
// 10 and `electives` electives. Semesters are read for the student's own major.
const GRADES = ['A', 'B+', 'A-', 'B', 'C+', 'B-'];
function history(student, catalogue, terms, { skip = [], failed = [], electives = 0 } = {}) {
  const semesterOf = (course) => course.majors.find(m => m.major === student.major)?.semester;
  const now = student.currentSemester;
  const last = now >= 10 ? 10 : now - 1;
  const left = new Set([...skip, ...failed].map(c => c.id));
  const blocked = (c) => c.prerequisites.some(p => failed.some(f => f.id === String(p)));
  const core = catalogue.filter(c => c.type !== 'elective' && semesterOf(c) <= last && !left.has(c.id) && !blocked(c));
  const chosen = catalogue.filter(c => c.type === 'elective' && semesterOf(c) <= last)
    .sort((a, b) => a.code.localeCompare(b.code)).slice(0, electives);
  const termOf = (c) => terms[Math.max(1, now - semesterOf(c) + (now % 2 === 0 ? 1 : 0)) - 1];
  return [
    ...[...core, ...chosen].map((c, i) => ({ course: c, term: termOf(c), status: 'completed', grade: GRADES[i % GRADES.length] })),
    ...failed.map(c => ({ course: c, term: termOf(c), status: 'failed', grade: 'F' })),
  ].filter(r => r.term);
}

// Makes the student's records in those earlier terms exactly `wanted`; records of other terms are never touched.
async function rebuild(student, terms, wanted) {
  const key = (course, term, status) => `${course}|${term}|${status}`;
  const want = new Map(wanted.map(w => [key(w.course.id, w.term.id, w.status), w]));
  const existing = await Record.find({ student: student._id, academicTerm: { $in: terms.filter(Boolean).map(t => t._id) } });
  const stale = existing.filter(r => !want.has(key(String(r.course), String(r.academicTerm), r.status)));
  if (stale.length) await Record.deleteMany({ _id: { $in: stale.map(r => r._id) } });
  const kept = new Set(existing.map(r => key(String(r.course), String(r.academicTerm), r.status)));
  const missing = [...want].filter(([k]) => !kept.has(k)).map(([, w]) => ({ student: student._id, course: w.course._id,
    academicTerm: w.term._id, status: w.status, grade: w.grade, examSession: 'regular' }));
  if (missing.length) await Record.insertMany(missing);
}

module.exports = { account, pastTerm, PAST_TERMS, pastTerms, history, rebuild };
