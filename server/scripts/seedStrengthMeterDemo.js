// Demo cases for the Schedule Strength Meter (docs/PITCH-FEATURES.md, F2): four CS semester-3 advising students,
// each with a Winter 2026/2027 draft built through the application's own services to show one kind of week.
// Run after `npm run seed` and `npm run seed:evaluation`.
//
//   npm run seed:strength            add the cases (a case that already exists is left exactly as it is)
//   npm run seed:strength -- --reset put every case back to its starting week (undoes changes made while testing)
//   npm run seed:strength -- --remove take the cases away again (their seats are given back)
//
// Groups are chosen through the same service as "Choose slots", so seats are counted and clashes refused.
require('dotenv').config({ quiet: true });
const mongoose = require('mongoose');
const User = require('../models/User');
const Course = require('../models/Course');
const Term = require('../models/AcademicTerm');
const Offering = require('../models/CourseOffering');
const Draft = require('../models/AdvisingDraft');
const Preference = require('../models/SchedulingPreference');
const Record = require('../models/StudentCourseRecord');
const drafts = require('../services/advisingScheduleDraftService');
const workflow = require('../services/advisingScheduleWorkflowService');
const { account, pastTerms, history, rebuild } = require('./evaluationAccounts');

// Each course: its code and the group number wanted for each type.
const CASES = [
  {
    number: 9101,
    name: 'Yousra Kamal',
    shows: 'Weak week + "Thursday off" wish: Apply the suggestions one by one and watch it climb',
    preferences: [{ type: 'day-off', day: 'Thursday' }],
    courses: [
      { code: 'ELCT 301', groups: { lecture: 1, tutorial: 2, lab: 1 } },
      { code: 'CSEN 301', groups: { lecture: 81 } },
      { code: 'MATH 301', groups: { lecture: 1 } },
    ],
  },
  {
    number: 9102,
    name: 'Nadine Wagdy',
    shows: 'Classes on all six days: one Apply gives her a free day',
    preferences: [],
    courses: [
      { code: 'MATH 301', groups: { lecture: 1 } },
      { code: 'PHYSp 301', groups: { lecture: 1, lab: 2 } },
      { code: 'PHYSt 301', groups: { lecture: 1, tutorial: 1 } },
      { code: 'CSEN 301', groups: { lecture: 83 } },
      { code: 'DE 303', groups: { lecture: 1 } },
    ],
  },
  {
    number: 9103,
    name: 'Mariam Fouad',
    shows: 'Wishes first: no classes before 10:00, avoid Wednesday; a full group is never suggested',
    preferences: [{ type: 'avoided-time', startTime: '08:00', endTime: '10:00' }, { type: 'avoided-day', day: 'Wednesday' }],
    courses: [
      { code: 'ELCT 301', groups: { lecture: 1, tutorial: 2, lab: 1 } },
      { code: 'CSEN 301', groups: { lecture: 83 } },
      { code: 'MATH 301', groups: { lecture: 1 } },
    ],
  },
  {
    number: 9104,
    name: 'Hesham Raouf',
    shows: 'A balanced week whose wishes are met: nothing better to suggest',
    preferences: [{ type: 'day-off', day: 'Saturday' }, { type: 'day-off', day: 'Sunday' }],
    courses: [
      { code: 'ELCT 301', groups: { lecture: 1, tutorial: 1, lab: 1 } },
      { code: 'CSEN 301', groups: { lecture: 83 } },
      { code: 'PHYSt 301', groups: { lecture: 1, tutorial: 1 } },
    ],
  },
];

const offeringOf = async (code, term) => {
  const course = await Course.findOne({ code });
  if (!course) throw new Error(`${code} is not in the catalogue`);
  const offering = await Offering.findOne({ course: course._id, academicTerm: term._id, published: true });
  if (!offering) throw new Error(`${code} has no published Winter 2026/2027 offering`);
  return offering;
};

// Gives every chosen group's seat back, removes the courses, then the draft itself.
async function clearDraft(draft, advisor) {
  for (const entry of draft.courses) {
    const offering = await Offering.findById(entry.offering);
    for (const slotId of entry.slots) {
      const slot = offering?.slots.id(slotId);
      if (slot) await workflow.removeCourseSlot(draft.id, offering.id, slot.type);
    }
    if (offering) await drafts.removeNonMandatoryCourse(draft.id, offering.id, advisor).catch(() => {});
  }
  await Draft.deleteOne({ _id: draft._id });
}

async function build(entry, student, ctx) {
  await drafts.createDraft({ studentId: student.id, academicTermId: ctx.term.id }, ctx.advisor);
  const draft = await Draft.findOne({ student: student._id, academicTerm: ctx.term._id });
  for (const { code, groups } of entry.courses) {
    const offering = await offeringOf(code, ctx.term);
    await drafts.addNonMandatoryCourse(draft.id, offering.id, ctx.advisor);
    for (const [type, number] of Object.entries(groups)) {
      const slot = offering.slots.find((s) => s.type === type && s.groupNumber === number);
      if (!slot) throw new Error(`${code} has no ${type} group ${number}`);
      await workflow.setCourseSlot(draft.id, offering.id, type, slot.id);
    }
  }
  return Draft.findById(draft._id);
}

async function prepare(entry, ctx, mode) {
  const student = await account(entry.number, entry.name, ctx.advisor, 'advising_student', 3);
  let draft = await Draft.findOne({ student: student._id, academicTerm: ctx.term._id });
  if (draft && mode === 'reset') {
    await clearDraft(draft, ctx.advisor);
    draft = null;
  }
  await rebuild(student, ctx.terms, history(student, ctx.catalogue, ctx.terms));
  // Preferences belong to the Winter 2026/2027 draft; they are written for that term directly.
  if (entry.preferences.length) {
    await Preference.findOneAndUpdate(
      { student: student._id, academicTerm: ctx.term._id },
      { $set: { items: entry.preferences.map((item, index) => ({ ...item, priority: index + 1 })), note: 'Demo case for the Schedule Strength Meter.' } },
      { upsert: true, runValidators: true },
    );
  } else {
    await Preference.deleteOne({ student: student._id, academicTerm: ctx.term._id });
  }
  if (!draft) draft = await build(entry, student, ctx);
  return { studentId: student.studentId, name: student.fullName, schedule: `${draft.status}, ${draft.courses.length} courses`, shows: entry.shows };
}

async function remove(entry, ctx) {
  const student = await User.findOne({ studentId: `60-${entry.number}` });
  if (!student) return { studentId: `60-${entry.number}`, name: entry.name, schedule: 'not there' };
  const draft = await Draft.findOne({ student: student._id, academicTerm: ctx.term._id });
  if (draft) await clearDraft(draft, ctx.advisor);
  await Promise.all([
    Draft.deleteMany({ student: student._id }),
    Preference.deleteMany({ student: student._id }),
    Record.deleteMany({ student: student._id }),
  ]);
  await User.deleteOne({ _id: student._id });
  return { studentId: student.studentId, name: entry.name, schedule: 'removed' };
}

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Demo cases cannot be created in production.');
  const mode = process.argv.includes('--remove') ? 'remove' : process.argv.includes('--reset') ? 'reset' : 'add';
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 15000 });
  const advisor = await User.findOne({ email: 'nadia.farouk@guc.edu.eg' });
  const admin = await User.findOne({ role: 'administrator', isActive: true });
  const term = await Term.findOne({ season: 'Winter', academicYear: '2026/2027' });
  if (!advisor || !admin || !term) throw new Error('Run the core seed first (npm run seed, then npm run seed:evaluation).');
  if (mode !== 'remove' && term.advisingDeadline <= new Date()) throw new Error('The Winter 2026/2027 advising deadline has passed, so drafts can no longer change.');
  const ctx = { advisor, term, terms: await pastTerms(admin), catalogue: await Course.find({ 'majors.major': 'CS' }) };

  const results = [];
  for (const entry of CASES) {
    try {
      results.push(mode === 'remove' ? await remove(entry, ctx) : await prepare(entry, ctx, mode));
    } catch (error) {
      results.push({ studentId: `60-${entry.number}`, name: entry.name, error: error.message });
    }
  }
  console.table(results);
  if (mode !== 'remove') console.log('Sign in as the Advisor nadia.farouk@guc.edu.eg, open Advising schedules, search a student ID above and choose Winter 2026/2027.');
  if (results.some((r) => r.error)) process.exitCode = 1;
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; }).finally(() => mongoose.disconnect());
