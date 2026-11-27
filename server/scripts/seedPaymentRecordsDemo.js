// Evaluation cases for the extra-hours payment requirements (Req 93, 94, 97, 98-102, 127).
// Additive and resumable: it creates clearly named evaluation students and moves each case forward through the
// application's own services (submit, approve, choose, pay, reverse) until it reaches its prepared state. It never
// resets or rewinds a case, so a case used in a live demonstration stays as it is when the script runs again.
require('dotenv').config({ quiet: true });
const mongoose = require('mongoose');
const User = require('../models/User');
const Course = require('../models/Course');
const Term = require('../models/AcademicTerm');
const Offering = require('../models/CourseOffering');
const Record = require('../models/StudentCourseRecord');
const Draft = require('../models/AdvisingDraft');
const Wallet = require('../models/Wallet');
const Ledger = require('../models/WalletTransaction');
const ExtraRequest = require('../models/ExtraHoursRequest');
const { ExtraHoursCharge, UniversityInstallment } = require('../models/ExtraHoursSettlement');
const drafts = require('../services/advisingScheduleDraftService');
const extraDrafts = require('../services/advisingDraftService');
const extras = require('../services/extraHoursService');
const reversals = require('../services/extraHoursReversalService');

// Each case ends in one prepared state:
//   failed / expired   an approved Pay Now request whose card attempt did not go through (retry it live)
//   paid               paid from the wallet: a receipt, and a charge the Coordinator can refund live
//   deferred           added to the next installment: a confirmation, and a charge that can be cancelled live
//   refunded           paid from the wallet, then refunded by the Coordinator
//   charge-cancelled   deferred, then cancelled by the Coordinator
const CASES = [
  { number: 8701, name: 'Youssef Tarek', target: 'failed', shows: 'Req 93: retry a failed card payment' },
  { number: 8702, name: 'Mariam Adel', target: 'expired', shows: 'Req 93: retry an expired (cancelled) card checkout' },
  { number: 8703, name: 'Omar Fathy', target: 'paid', shows: 'Req 94/97: wallet payment receipt (view and PDF) and history' },
  { number: 8704, name: 'Salma Hany', target: 'deferred', shows: 'Req 94/97: deferred-payment confirmation (view and PDF) and history' },
  { number: 8705, name: 'Karim Lotfy', target: 'refunded', shows: 'Req 97-100: a refunded payment in the history and the records' },
  { number: 8706, name: 'Nadine Samir', target: 'paid', shows: 'Req 102: a paid charge to refund live' },
  { number: 8707, name: 'Hossam Wael', target: 'deferred', shows: 'Req 102: an unpaid deferred charge to cancel live' },
  { number: 8708, name: 'Rana Mostafa', target: 'charge-cancelled', shows: 'Req 98-100: a cancelled deferred charge in the records' },
];
const PASSWORD = process.env.SEED_PASSWORD || 'Password123!';
const OPENING_CREDIT = 10000;

async function account(number, name, advisor) {
  const studentId = `60-${number}`;
  const email = `${name.toLowerCase().replace(/ /g, '.')}@student.guc.edu.eg`;
  let user = await User.findOne({ studentId });
  if (!user) {
    if (await User.exists({ email })) throw new Error(`Account collision: ${email} already belongs to another student. Nothing was changed.`);
    user = await User.create({ studentId, fullName: name, email, role: 'advising_student', password: PASSWORD,
      advisor: advisor._id, faculty: 'MET', major: 'CS', gpa: 2.1, academicStanding: 'Good Standing',
      currentSemester: 3, studyGroup: 'G81', enrollmentStatus: 'Enrolled', isActive: true });
  }
  if (user.email !== email || user.role !== 'advising_student') throw new Error(`Account collision: ${studentId}. Nothing was changed.`);
  return user;
}

// The prerequisites of the requested course, as completed in an earlier term, so the request is eligible.
async function passPrerequisites(student, courses, past) {
  const existing = new Set((await Record.find({ student: student._id }).select('course')).map((r) => String(r.course)));
  const missing = courses.filter((c) => !existing.has(c.id));
  if (missing.length) await Record.insertMany(missing.map((course) => ({ student: student._id, course: course._id,
    academicTerm: past._id, status: 'completed', grade: 'B', examSession: 'regular' })));
}

async function openingCredit(student) {
  if (await Wallet.exists({ student: student._id })) return;
  await mongoose.connection.transaction(async (session) => {
    await Wallet.create([{ student: student._id, balance: OPENING_CREDIT }], { session });
    await Ledger.create([{ student: student._id, type: 'refund_credit', amount: OPENING_CREDIT, balanceAfter: OPENING_CREDIT,
      reference: { kind: 'payment', id: 'EVALUATION-OPENING-CREDIT' }, description: 'Evaluation opening credit; sandbox funds.' }], { session });
  });
}

// The two card outcomes the services can only record after a real Stripe attempt. The history says plainly that
// this is a prepared case and nothing was charged. With no checkout stored, a retry opens a fresh sandbox checkout.
async function markCardAttempt(student, request, status) {
  const note = status === 'Failed'
    ? 'Evaluation case: prepared as a failed sandbox card attempt. No checkout was opened and nothing was charged.'
    : 'Evaluation case: prepared as an expired sandbox card checkout. Nothing was charged.';
  await ExtraRequest.updateOne({ _id: request._id, settlementStatus: 'Awaiting Payment', gatewaySession: { $exists: false } }, {
    $set: { settlementStatus: status },
    $push: { history: { actor: student._id, event: status, note, decision: 'Approved', settlementOption: 'Pay Now', settlementStatus: status, at: new Date() } },
  });
}

async function prepare(entry, ctx) {
  const student = await account(entry.number, entry.name, ctx.advisor);
  await passPrerequisites(student, ctx.prerequisites, ctx.past);
  const byWallet = ['paid', 'refunded'].includes(entry.target);
  const deferred = ['deferred', 'charge-cancelled'].includes(entry.target);
  if (byWallet) await openingCredit(student);
  if (deferred) {
    await UniversityInstallment.updateOne({ reference: `EVAL-PAY-${entry.number}` }, { $setOnInsert: {
      student: student._id, reference: `EVAL-PAY-${entry.number}`, dueDate: new Date('2027-01-15T10:00:00Z'), paid: false,
    } }, { upsert: true });
  }

  let request = await ExtraRequest.findOne({ student: student._id, academicTerm: ctx.term._id });
  if (!request) {
    let draft = await Draft.findOne({ student: student._id, academicTerm: ctx.term._id });
    if (!draft) {
      await drafts.createDraft({ studentId: student.id, academicTermId: ctx.term.id }, ctx.advisor);
      draft = await Draft.findOne({ student: student._id, academicTerm: ctx.term._id });
    }
    await extraDrafts.submitExtra(ctx.advisor, draft.id, { courses: [ctx.course.id], requestedHours: ctx.course.creditHours });
    request = await ExtraRequest.findOne({ student: student._id, academicTerm: ctx.term._id });
  }
  const reload = async () => { request = await ExtraRequest.findById(request._id).select('+gatewaySession'); };
  await reload();

  if (request.decision === 'Pending') {
    await extras.decide(ctx.coordinator, request.id, { decision: 'Approved', note: 'Evaluation case: eligibility and itemized cost verified.' });
    await reload();
  }
  if (request.decision === 'Approved' && request.settlementStatus === 'Awaiting Payment Choice') {
    await extras.choose(student, request.id, deferred ? 'Next Installment' : 'Pay Now');
    await reload();
  }
  if (request.settlementStatus === 'Awaiting Payment' && !request.gatewaySession) {
    if (byWallet) await extras.settle(student, request.id, 'Wallet');
    else if (entry.target === 'failed') await markCardAttempt(student, request, 'Failed');
    else if (entry.target === 'expired') await markCardAttempt(student, request, 'Cancelled');
    await reload();
  }
  if (entry.target === 'refunded' && request.settlementStatus === 'Paid') {
    await reversals.reverse(ctx.coordinator, request.id, { reason: 'Evaluation case: refunded to the wallet to show a reversed payment.' });
    await reload();
  }
  if (entry.target === 'charge-cancelled' && request.settlementStatus === 'Deferred to Next Installment') {
    await reversals.reverse(ctx.coordinator, request.id, { reason: 'Evaluation case: deferred charge cancelled to show a reversed deferral.' });
    await reload();
  }

  const charge = await ExtraHoursCharge.findOne({ request: request._id }).select('reference status');
  return { studentId: student.studentId, name: student.fullName, email: student.email,
    settlement: `${request.settlementOption} / ${request.settlementStatus}`,
    charge: charge ? `${charge.status} ${charge.reference}` : 'none', shows: entry.shows };
}

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Evaluation cases cannot be created in production.');
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });
  const advisor = await User.findOne({ email: 'nadia.farouk@guc.edu.eg' });
  const coordinator = await User.findOne({ email: 'tarek.zaki@guc.edu.eg', role: 'coordinator', isActive: true });
  const term = await Term.findOne({ season: 'Winter', academicYear: '2026/2027' });
  const past = await Term.findOne({ season: 'Spring', academicYear: '2025/2026' });
  if (!advisor || !coordinator || !term || !past) throw new Error('Run the core seed first (npm run seed).');
  if (term.advisingDeadline <= new Date()) throw new Error('The Winter 2026/2027 advising deadline has passed, so no draft can take extra hours.');
  const course = await Course.findOne({ code: 'CSEN 301' });
  const offering = course && await Offering.findOne({ course: course._id, academicTerm: term._id, published: true });
  if (!offering) throw new Error('CSEN 301 must be offered and published in Winter 2026/2027 (npm run seed:evaluation prepares it).');
  const prerequisites = await Course.find({ _id: { $in: course.prerequisites } });

  const results = [];
  for (const entry of CASES) {
    try {
      results.push(await prepare(entry, { advisor, coordinator, term, past, course, prerequisites }));
    } catch (error) {
      results.push({ studentId: `60-${entry.number}`, name: entry.name, error: error.message });
    }
  }
  console.table(results);
  console.log(`All accounts use the seed password (SEED_PASSWORD, default ${PASSWORD === 'Password123!' ? 'Password123!' : 'from .env'}).`);
  console.log('Staff: tarek.zaki@guc.edu.eg (Coordinator) and mona.ibrahim@guc.edu.eg (Administrator) see every record.');
  if (!process.env.STRIPE_TEST_SECRET_KEY) {
    console.log('Note: STRIPE_TEST_SECRET_KEY is not set here. The server used for the live Req 93 retry needs it to open a new sandbox checkout.');
  }
  if (results.some((r) => r.error)) process.exitCode = 1;
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; }).finally(() => mongoose.disconnect());
