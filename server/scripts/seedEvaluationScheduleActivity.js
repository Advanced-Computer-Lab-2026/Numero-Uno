// Evaluation data for Abdallah's requirements (Sprint 2 evaluation prep, 27 Nov 2026):
//   Req 123-126  schedule activity history with enough students, staff, actions and dates to search, filter and export
//   Req 109      a second pending exit-exam request, so both Approve and Reject can be shown live
//
// Run:     node scripts/seedEvaluationScheduleActivity.js
// Undo:    node scripts/seedEvaluationScheduleActivity.js --remove
//
// Safe to re-run: every entry has a fixed date, and an entry that already exists is skipped.
//
// The history is kept consistent with the schedules that exist today:
// - Most entries are for the two earlier advising windows (Winter 2025/2026 in September 2025 and Spring 2025/2026 in
//   February 2026). Those schedules are over, so the entries cannot contradict anyone's current schedule.
// - Entries in the current window (November 2026) are only for students whose schedule is a Draft right now, and each
//   of them ends in a reopening, which is exactly how a processed schedule becomes a Draft again. Their schedule's
//   version and history are updated to match, like the real processing (Req 81) and reopening (Req 82) code does.
// Entries go through the same record helper the real code calls, then get their real date.
require('dotenv').config({ quiet: true });
const mongoose = require('mongoose');

const User = require('../models/User');
const Draft = require('../models/AdvisingDraft');
const ScheduleActivity = require('../models/ScheduleActivity');
const ExitExamRequest = require('../models/ExitExamRequest');
const activity = require('../services/scheduleActivityService');
const exits = require('../services/exitExamService');

const { PROCESSED: P, REOPENED: R } = ScheduleActivity.ACTIVITY_ACTIONS;

const STAFF = {
  N: 'nadia.farouk@guc.edu.eg',
  K: 'karim.mansour@guc.edu.eg',
  S: 'salma.adel@guc.edu.eg',
  O: 'omar.hegazy@guc.edu.eg',
  H: 'heba.samir@guc.edu.eg',
  M: 'meriam.khalifa@guc.edu.eg',
  T: 'tarek.zaki@guc.edu.eg', // Coordinator
};

// [student ID, action, schedule version, staff, date (Cairo time), reopening reason]
const PAST = [
  // Winter 2025/2026 advising window (deadline 25 Sep 2025)
  ['58-1003', P, 1, 'S', '2025-09-14T10:20'],
  ['58-1004', P, 1, 'O', '2025-09-14T12:05'],
  ['58-1005', P, 1, 'H', '2025-09-15T09:40'],
  ['58-1007', P, 1, 'K', '2025-09-15T13:15'],
  ['58-1008', P, 1, 'S', '2025-09-16T11:00'],
  ['58-1009', P, 1, 'O', '2025-09-16T14:30'],
  ['58-1010', P, 1, 'H', '2025-09-17T10:10'],
  ['58-1002', P, 1, 'H', '2025-09-17T12:45'],
  ['60-8201', P, 1, 'N', '2025-09-18T09:30'],
  ['60-8202', P, 1, 'N', '2025-09-18T11:50'],
  ['60-8203', P, 1, 'N', '2025-09-19T10:00'],
  ['60-8301', P, 1, 'N', '2025-09-19T13:20'],
  ['60-8302', P, 1, 'M', '2025-09-20T10:35'],
  ['58-1005', R, 1, 'T', '2025-09-20T15:10', 'The student passed the makeup exam, so the retake is no longer needed.'],
  ['58-1005', P, 2, 'H', '2025-09-21T10:25'],
  ['58-1008', R, 1, 'S', '2025-09-21T12:40', 'The tutorial group clashed with a mandatory retake lab.'],
  ['58-1008', P, 2, 'S', '2025-09-22T09:55'],
  ['60-8203', R, 1, 'T', '2025-09-22T14:00', 'Approved extra credit hours were added after the schedule was processed.'],
  ['60-8203', P, 2, 'N', '2025-09-23T11:15'],

  // Spring 2025/2026 advising window (deadline 15 Feb 2026)
  ['58-1003', P, 1, 'S', '2026-02-04T10:05'],
  ['58-1004', P, 1, 'O', '2026-02-04T12:30'],
  ['58-1005', P, 1, 'H', '2026-02-05T09:45'],
  ['58-1006', P, 1, 'N', '2026-02-05T13:10'],
  ['58-1007', P, 1, 'K', '2026-02-06T10:40'],
  ['58-1009', P, 1, 'O', '2026-02-06T14:20'],
  ['58-1010', P, 1, 'H', '2026-02-07T11:05'],
  ['60-8101', P, 1, 'N', '2026-02-07T12:50'],
  ['60-8302', P, 1, 'N', '2026-02-08T09:35'],
  ['60-8303', P, 1, 'N', '2026-02-08T11:25'],
  ['60-8304', P, 1, 'N', '2026-02-09T10:15'],
  ['60-8401', P, 1, 'N', '2026-02-09T13:40'],
  ['60-8402', P, 1, 'N', '2026-02-10T10:00'],
  ['58-1007', R, 1, 'T', '2026-02-10T14:45', 'The student changed track, so the electives must be chosen again.'],
  ['58-1007', P, 2, 'K', '2026-02-11T10:30'],
  ['60-8401', R, 1, 'N', '2026-02-11T12:15', 'The exams office corrected a failed course result.'],
  ['60-8401', P, 2, 'N', '2026-02-12T09:50'],
  ['58-1009', R, 1, 'T', '2026-02-12T13:30', 'The student submitted a medical excuse for a failed course.'],
  ['58-1007', R, 2, 'K', '2026-02-12T15:05', 'The department reduced the section capacity.'],
  ['58-1009', P, 2, 'O', '2026-02-13T10:20'],
  ['58-1007', P, 3, 'K', '2026-02-13T12:00'],
  ['58-1006', R, 1, 'N', '2026-02-13T14:10', 'The lecture group was cancelled after the schedule was processed.'],
  ['58-1006', P, 2, 'N', '2026-02-14T11:30'],
];

// Current window: students whose schedule is a Draft today. `from` is the schedule version before this script,
// `to` the version after it (the last processed version, which the final reopening returned to Draft).
const CURRENT = [
  { studentId: '58-1001', from: 0, to: 2, entries: [
    [P, 1, 'N', '2026-11-01T10:30'],
    [R, 1, 'T', '2026-11-04T12:15', 'The student failed a prerequisite after the schedule was processed.'],
    [P, 2, 'N', '2026-11-07T11:05'],
    [R, 2, 'N', '2026-11-20T11:40', 'The student passed the makeup exam, so the retake can be removed.'],
  ] },
  { studentId: '58-1003', from: 0, to: 1, entries: [
    [P, 1, 'S', '2026-11-05T09:55'],
    [R, 1, 'S', '2026-11-18T10:25', 'The student asked to drop an elective that clashes with a retake lab.'],
  ] },
  { studentId: '58-1004', from: 0, to: 2, entries: [
    [P, 1, 'T', '2026-11-11T13:40'],
    [R, 1, 'O', '2026-11-16T12:10', 'A prerequisite grade was updated after the schedule was processed.'],
    [P, 2, 'O', '2026-11-19T10:45'],
    [R, 2, 'T', '2026-11-24T13:20', 'The lab capacity changed, so the student needs a new lab group.'],
  ] },
  { studentId: '58-1010', from: 0, to: 2, entries: [
    [P, 1, 'H', '2026-11-06T09:50'],
    [R, 1, 'H', '2026-11-10T12:30', 'The student was approved for an extra elective.'],
    [P, 2, 'H', '2026-11-17T11:15'],
    [R, 2, 'T', '2026-11-25T10:05', 'The student is now on probation, so the credit load must be reduced.'],
  ] },
  { studentId: '58-1099', from: 0, to: 1, entries: [
    [P, 1, 'S', '2026-11-13T11:35'],
    [R, 1, 'T', '2026-11-21T14:50', 'The exit-exam decision changes the remaining failed course.'],
  ] },
];

// Req 109: Youssef Magdy's earlier request was rejected; his Advisor asks again, so two requests are pending.
const SECOND_EXIT_EXAM = {
  studentId: '60-8304',
  reason: 'Re-submitted: CSEN 1001 is still the only remaining failed course and it is not offered again before graduation.',
};

const cairo = (local) => new Date(`${local}:00+02:00`);

async function load() {
  const studentIds = [...new Set([...PAST.map((e) => e[0]), ...CURRENT.map((c) => c.studentId), SECOND_EXIT_EXAM.studentId])];
  const students = new Map((await User.find({ studentId: { $in: studentIds } })).map((u) => [u.studentId, u]));
  // Some staff emails are stored with capitals (e.g. Meriam.khalifa@...), so match them case-insensitively.
  const staff = new Map((await User.find({ role: { $in: ['advisor', 'coordinator'] } }).select('email'))
    .map((u) => [u.email.toLowerCase(), u]));
  const missing = [
    ...studentIds.filter((id) => !students.has(id)),
    ...Object.values(STAFF).filter((email) => !staff.has(email.toLowerCase())),
  ];
  if (missing.length) throw new Error(`Accounts not found: ${missing.join(', ')}`);
  return { student: (id) => students.get(id), staffOf: (key) => staff.get(STAFF[key].toLowerCase()) };
}

function allEntries() {
  return [
    ...PAST.map(([studentId, action, version, staff, at, reason]) => ({ studentId, action, version, staff, at: cairo(at), reason })),
    ...CURRENT.flatMap((c) => c.entries.map(([action, version, staff, at, reason]) =>
      ({ studentId: c.studentId, action, version, staff, at: cairo(at), reason }))),
  ];
}

async function seed() {
  const { student, staffOf } = await load();

  let added = 0;
  for (const e of allEntries()) {
    const key = { studentId: e.studentId, action: e.action, scheduleVersion: e.version, createdAt: e.at };
    if (await ScheduleActivity.exists(key)) continue;
    const entry = await activity.record({
      student: student(e.studentId), action: e.action, scheduleVersion: e.version, staff: staffOf(e.staff), reason: e.reason,
    });
    await ScheduleActivity.collection.updateOne({ _id: entry._id }, { $set: { createdAt: e.at } });
    added += 1;
  }
  console.log(`Schedule activity: added ${added} entries (${await ScheduleActivity.countDocuments()} in total).`);

  // Keep each current schedule's version and history in line with its new activity.
  for (const c of CURRENT) {
    const draft = await Draft.findOne({ student: student(c.studentId)._id }).sort({ createdAt: -1 });
    if (!draft || draft.status !== 'Draft') {
      console.log(`${c.studentId}: schedule is ${draft ? draft.status : 'missing'}, left unchanged.`);
      continue;
    }
    if ((draft.version ?? 0) >= c.to) continue;
    const events = c.entries.map(([action, , staff, at, reason]) => ({
      actor: staffOf(staff)._id, event: action === P ? 'Processed' : 'Reopened', at: cairo(at), ...(reason && { note: reason }),
    }));
    await Draft.collection.updateOne({ _id: draft._id }, { $set: { version: c.to }, $push: { history: { $each: events } } });
    console.log(`${c.studentId}: schedule version ${draft.version ?? 0} -> ${c.to}.`);
  }

  // Second pending exit-exam request (only if the student can still have one).
  const youssef = student(SECOND_EXIT_EXAM.studentId);
  const eligibility = await exits.getEligibility(youssef.id);
  if (eligibility.eligible) {
    const advisor = await User.findById(youssef.advisor);
    await exits.createRequest(youssef.id, { courseId: eligibility.course.id, reason: SECOND_EXIT_EXAM.reason }, advisor);
    console.log(`Exit exam: pending request added for ${youssef.studentId} ${youssef.fullName} (${eligibility.course.code}).`);
  } else {
    console.log(`Exit exam: ${youssef.studentId} not added (${eligibility.message})`);
  }
  console.log('Exit-exam requests by status:', JSON.stringify(await ExitExamRequest.aggregate([
    { $group: { _id: '$status', count: { $sum: 1 } } }, { $sort: { _id: 1 } }])));
}

async function remove() {
  const { student } = await load();
  let removed = 0;
  for (const e of allEntries()) {
    const result = await ScheduleActivity.deleteOne({ studentId: e.studentId, action: e.action, scheduleVersion: e.version, createdAt: e.at });
    removed += result.deletedCount;
  }
  console.log(`Schedule activity: removed ${removed} entries.`);
  for (const c of CURRENT) {
    const at = c.entries.map(([, , , when]) => cairo(when));
    await Draft.collection.updateMany({ student: student(c.studentId)._id, version: c.to },
      { $set: { version: c.from }, $pull: { history: { at: { $in: at } } } });
  }
  const youssef = student(SECOND_EXIT_EXAM.studentId);
  const pending = await ExitExamRequest.deleteMany({ student: youssef._id, status: 'pending', reason: SECOND_EXIT_EXAM.reason });
  console.log(`Exit exam: removed ${pending.deletedCount} request(s).`);
}

mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 15000 })
  .then(() => (process.argv.includes('--remove') ? remove() : seed()))
  .catch((error) => { console.error('Failed:', error.message); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
