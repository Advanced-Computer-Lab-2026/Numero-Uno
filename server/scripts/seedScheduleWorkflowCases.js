// Evaluation cases for advising schedules and slot-change requests (Req 40-48, 75-82) and a normal-student swap
// (Req 35-37). Run after `npm run seed` and `npm run seed:evaluation`.
// Additive and resumable: every case is built through the application's own services (draft, groups, ready, slot-change
// request, decision, processing, reopening, assignment, swap) and only ever moves forward, so a case used in a live
// demonstration keeps its state when the script runs again.
require('dotenv').config({ quiet: true });
const mongoose = require('mongoose');
const User = require('../models/User');
const Course = require('../models/Course');
const Term = require('../models/AcademicTerm');
const Offering = require('../models/CourseOffering');
const Draft = require('../models/AdvisingDraft');
const SlotChange = require('../models/SlotChangeRequest');
const Template = require('../models/ScheduleTemplate');
const Assignment = require('../models/ScheduleAssignment');
const Swap = require('../models/SwapRequest');
const drafts = require('../services/advisingScheduleDraftService');
const draftCore = require('../services/advisingDraftService');
const workflow = require('../services/advisingScheduleWorkflowService');
const slotChanges = require('../services/slotChangeRequestService');
const schedules = require('../services/scheduleTemplateService');
const swaps = require('../services/swapRequestService');
const { account, pastTerms, history, rebuild } = require('./evaluationAccounts');

// Semester-3 courses tried in this order; a course joins a schedule only if all its group types fit without a clash.
const COURSES = ['ELCT 301', 'PHYSt 301', 'PHYSp 301', 'MATH 301', 'CSEN 301'];
const TYPES = ['lecture', 'tutorial', 'lab'];

// Each case ends in one prepared state. `change` is the group type asked to change first (the other is tried if it has
// no free replacement that fits the student's timetable). The approved case asks for a lab, whose second group has two
// seats, so taking one never uses up the only replacement a pending request needs.
const CASES = [
  { number: 8901, name: 'Yassin Adel', state: 'pending', change: 'tutorial', shows: 'Req 43-48: a pending request to approve or reject live' },
  { number: 8902, name: 'Habiba Samir', state: 'pending', change: 'lab', shows: 'Req 43-48: a second pending request' },
  { number: 8903, name: 'Hamza Wahid', state: 'approved', change: 'lab', shows: 'Req 41, 47: an approved request and its replacement group' },
  { number: 8904, name: 'Rawan Khalil', state: 'rejected', change: 'tutorial', shows: 'Req 41, 48: a rejected request and the reason' },
  { number: 8905, name: 'Jumana Fares', state: 'withdrawn', change: 'lab', shows: 'Req 42: a withdrawn request' },
  { number: 8906, name: 'Adel Saeed', state: 'ready', shows: 'Req 81: a ready schedule to process live' },
  { number: 8907, name: 'Sara Mounir', state: 'processed', shows: 'Req 82: a processed schedule to reopen live (Req 49 print)' },
  { number: 8908, name: 'Kenzy Ayman', state: 'reopened', shows: 'Req 82, 123: processed, then reopened with a reason' },
];
const NEEDS_REQUEST = ['pending', 'approved', 'rejected', 'withdrawn'];

const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const overlap = (a, b) => a.day === b.day && toMin(a.startTime) < toMin(b.endTime) && toMin(b.startTime) < toMin(a.endTime);
const free = (slot) => slot.assignedStudentCount < slot.maxCapacity;

// One group of each type the offering has, the lowest-numbered with a free seat that fits `taken`; null if any type
// can't be placed. Taking group 1 first leaves the later groups free as replacements.
function pickGroups(offering, taken) {
  const picks = [];
  for (const type of TYPES.filter((t) => offering.slots.some((s) => s.type === t))) {
    const slot = offering.slots.filter((s) => s.type === type).sort((a, b) => a.groupNumber - b.groupNumber)
      .find((s) => free(s) && ![...taken, ...picks].some((t) => overlap(t, s)));
    if (!slot) return null;
    picks.push(slot);
  }
  return picks;
}

const termOffering = async (code, term) => {
  const course = await Course.findOne({ code });
  return course && Offering.findOne({ course: course._id, academicTerm: term._id, published: true });
};

// A new draft with every semester-3 course that fits, each with one group of every type.
async function buildSchedule(student, advisor, term) {
  await drafts.createDraft({ studentId: student.id, academicTermId: term.id }, advisor);
  const draft = await Draft.findOne({ student: student._id, academicTerm: term._id });
  const taken = [];
  for (const code of COURSES) {
    const offering = await termOffering(code, term); // read fresh: earlier students took seats
    const picks = offering && pickGroups(offering, taken);
    if (!picks) continue;
    try {
      await drafts.addNonMandatoryCourse(draft.id, offering.id, advisor);
    } catch {
      continue; // not eligible for this student
    }
    for (const slot of picks) await workflow.setCourseSlot(draft.id, offering.id, slot.type, slot.id);
    taken.push(...picks);
  }
  return Draft.findById(draft._id);
}

// A group of the schedule that can be swapped for another free group of the same type without a clash, preferring
// `type`: { offering, course, current, replacement }.
async function changeable(draft, type) {
  const loaded = [];
  for (const entry of draft.courses) loaded.push({ entry, offering: await Offering.findById(entry.offering) });
  const chosen = loaded.flatMap(({ entry, offering }) => entry.slots.map((id) => offering.slots.id(id)).filter(Boolean));
  for (const wanted of [type, ...TYPES.filter((t) => t !== type)]) {
    for (const { entry, offering } of loaded) {
      const current = entry.slots.map((id) => offering.slots.id(id)).find((s) => s?.type === wanted);
      if (!current) continue;
      const others = chosen.filter((s) => s.id !== current.id);
      const replacement = offering.slots.find((s) => s.type === wanted && s.id !== current.id && free(s) && !others.some((o) => overlap(o, s)));
      if (replacement) return { offering, course: entry.course, current, replacement };
    }
  }
  return null;
}

async function prepare(entry, ctx) {
  const student = await account(entry.number, entry.name, ctx.advisor, 'advising_student', 3);
  await rebuild(student, ctx.terms, history(student, ctx.catalogue, ctx.terms));
  let draft = await Draft.findOne({ student: student._id, academicTerm: ctx.term._id });
  if (!draft) draft = await buildSchedule(student, ctx.advisor, ctx.term);
  // Only a schedule that was never reopened or sent back: a later demonstration step is never undone on a rerun.
  const movedBack = draft.history.some((h) => ['Reopened', 'Returned to draft'].includes(h.event));
  if (draft.status === 'Draft' && draft.courses.length > 0 && !movedBack) {
    await workflow.markReady(draft.id, ctx.advisor);
    draft = await Draft.findById(draft._id);
  }

  if (NEEDS_REQUEST.includes(entry.state) && draft.status === 'Ready for Student Review' && !await SlotChange.exists({ draft: draft._id })) {
    const target = await changeable(draft, entry.change);
    if (!target) throw new Error('no group in this schedule has a free replacement that fits');
    await slotChanges.submitRequest(student, { courseId: String(target.course), componentType: target.current.type,
      currentSlotId: target.current.id, note: 'Evaluation case: please move me to another group if one is free.' });
    const request = await SlotChange.findOne({ draft: draft._id, status: 'Pending' });
    if (entry.state === 'approved') {
      await slotChanges.decideRequest(ctx.advisor, request.id, { decision: 'approve', replacementSlotId: target.replacement.id,
        note: 'Evaluation case: approved; the replacement group has a free seat and fits your timetable.' });
    } else if (entry.state === 'rejected') {
      await slotChanges.decideRequest(ctx.advisor, request.id, { decision: 'reject', note: 'Evaluation case: your current group is the best fit for your timetable.' });
    } else if (entry.state === 'withdrawn') {
      await slotChanges.withdrawRequest(student, request.id);
    }
  }
  draft = await Draft.findById(draft._id);
  if (['processed', 'reopened'].includes(entry.state) && draft.status === 'Ready for Student Review') {
    await workflow.processSchedule(draft.id, ctx.advisor);
    draft = await Draft.findById(draft._id);
  }
  if (entry.state === 'reopened' && draft.status === 'Processed' && !draft.history.some((h) => h.event === 'Reopened')) {
    await draftCore.mutate(ctx.advisor, draft.id, 'reopen', { reason: 'Evaluation case: a late exam result changed the student\'s courses.' });
    draft = await Draft.findById(draft._id);
  }

  const request = await SlotChange.findOne({ draft: draft._id }).sort({ createdAt: -1 });
  return { studentId: student.studentId, name: student.fullName, schedule: `${draft.status} (${draft.courses.length} courses)`,
    request: request ? `${request.status} ${request.componentType}` : '-', shows: entry.shows };
}

// Two normal students in matching groups: Moaz asks to move to Lojain's group, so Lojain can complete it (Req 36-37).
async function prepareSwap(ctx) {
  const [from, to] = await Promise.all(['G81', 'G82'].map((studyGroup) =>
    Template.findOne({ academicTerm: ctx.term._id, major: 'CS', semester: 3, studyGroup, published: true })));
  if (!from || !to) throw new Error('the CS semester-3 groups G81 and G82 are missing (run npm run seed:evaluation first)');
  const moaz = await account(8951, 'Moaz Tarek', ctx.advisor, 'normal_student', 3);
  const lojain = await account(8952, 'Lojain Fathi', ctx.advisor, 'normal_student', 3);
  for (const [student, template] of [[moaz, from], [lojain, to]]) {
    if (!await Assignment.exists({ student: student._id, academicTerm: ctx.term._id })) {
      await schedules.assignStudents(template.id, [student.id], ctx.coordinator);
    }
  }
  if (!await Swap.exists({ requester: moaz._id, academicTerm: ctx.term._id })) {
    await swaps.submitRequest(await User.findById(moaz._id), { desiredGroupIds: [to.id] });
  }
  const completable = await swaps.listCompletableRequests(await User.findById(lojain._id));
  return { studentId: `${moaz.studentId} → ${lojain.studentId}`, name: 'Moaz Tarek → Lojain Fathi',
    schedule: 'G81 → G82', request: `${completable.length} swap(s) Lojain can complete`, shows: 'Req 36-37: complete an open swap live' };
}

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Evaluation cases cannot be created in production.');
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });
  const advisor = await User.findOne({ email: 'nadia.farouk@guc.edu.eg' });
  const coordinator = await User.findOne({ email: 'tarek.zaki@guc.edu.eg', role: 'coordinator', isActive: true });
  const admin = await User.findOne({ role: 'administrator', isActive: true });
  const term = await Term.findOne({ season: 'Winter', academicYear: '2026/2027' });
  if (!advisor || !coordinator || !admin || !term) throw new Error('Run the core seed first (npm run seed).');
  if (term.advisingDeadline <= new Date()) throw new Error('The Winter 2026/2027 advising deadline has passed, so schedules and requests can no longer change.');
  const ctx = { advisor, coordinator, term, terms: await pastTerms(admin), catalogue: await Course.find({ 'majors.major': 'CS' }) };

  const results = [];
  for (const entry of CASES) {
    try {
      results.push(await prepare(entry, ctx));
    } catch (error) {
      results.push({ studentId: `60-${entry.number}`, name: entry.name, error: error.message });
    }
  }
  try {
    results.push(await prepareSwap(ctx));
  } catch (error) {
    results.push({ studentId: '60-8951/8952', name: 'swap pair', error: error.message });
  }
  console.table(results);
  console.log('Students sign in with their lower-case dotted names (e.g. yassin.adel@student.guc.edu.eg) and the seed password.');
  console.log('Advisor: nadia.farouk@guc.edu.eg; Coordinator: tarek.zaki@guc.edu.eg.');
  if (results.some((r) => r.error)) process.exitCode = 1;
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; }).finally(() => mongoose.disconnect());
