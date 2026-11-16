const mongoose = require('mongoose');
const crypto = require('crypto');
const Request = require('../models/ExtraHoursRequest');
const User = require('../models/User');
const Wallet = require('../models/Wallet');
const WalletTransaction = require('../models/WalletTransaction');
const { UniversityInstallment, ExtraHoursCharge, ExtraHoursEntitlement } = require('../models/ExtraHoursSettlement');
const AppError = require('../utils/AppError');
const { ROLES } = require('../constants/roles');
const gateway = require('./extraHoursGateway');
const installmentService = require('./extraHoursInstallmentService');

const studentQueue = new Map();
async function runStudentSequential(studentId, work) {
  const key = String(studentId);
  const previous = studentQueue.get(key) ?? Promise.resolve();
  const current = previous.catch(() => {}).then(work);
  studentQueue.set(key, current);
  try {
    return await current;
  } finally {
    if (studentQueue.get(key) === current) studentQueue.delete(key);
  }
}

const event = (user, name, note = '', state = {}) => ({ actor: user._id, event: name, note, at: new Date(),
  decision: state.decision, settlementOption: state.settlementOption, settlementStatus: state.settlementStatus });
function eligibility(request, student, active = []) {
  const lines = request.courses.map((c) => ({ course: String(c.course), code: c.code, name: c.name,
    hours: c.hours, repeated: c.repeated, pricePerHour: c.repeated ? 1000 : 800,
    subtotal: c.hours * (c.repeated ? 1000 : 800) }));
  const hours = lines.reduce((sum, c) => sum + c.hours, 0);
  const totalHours = request.baseHours + hours + active.reduce((sum, item) => sum + item.hours, 0);
  const maximum = Math.min(34, request.allowance + (request.graduatingWithinYear ? 34 : 3));
  const issues = [];
  if (!student || student.role !== ROLES.ADVISING_STUDENT || !student.isActive) issues.push('Student must be an active advising student.');
  if (!student?.academicStanding) issues.push('Academic standing is missing.');
  if (/probation/i.test(student?.academicStanding || '') || (Number.isFinite(student?.gpa) && student.gpa >= 3.70)) issues.push('Probation students cannot receive extra hours.');
  if (!lines.length || lines.some((c) => !Number.isInteger(c.hours) || c.hours < 1)
    || new Set(lines.map((c) => c.course)).size !== lines.length) issues.push('Requested courses must be distinct with valid credit hours.');
  if (!Number.isInteger(request.allowance) || !Number.isInteger(request.baseHours)) issues.push('Verified credit-hour allowance is missing.');
  if (active.some((item) => item.courses.some((id) => lines.some((line) => line.course === String(id))))) issues.push('A requested course is already active through another extra-hours request.');
  if (totalHours > maximum) issues.push(`The requested ${totalHours} total hours exceed the ${maximum}-hour limit.`);
  return { eligible: issues.length === 0, issues, requestedHours: hours, totalHours, allowance: request.allowance,
    maximumHours: maximum, graduatingWithinYear: request.graduatingWithinYear, lines,
    totalCost: lines.reduce((sum, c) => sum + c.subtotal, 0) };
}
function scope(user) {
  if (user.role === ROLES.COORDINATOR) return {};
  if (user.role === ROLES.ADVISOR) return { advisor: user._id };
  if (user.role === ROLES.ADVISING_STUDENT) return { student: user._id };
  throw new AppError(403, 'You do not have permission to view extra-hours requests.');
}
const person = (u) => u && ({ id: String(u._id), fullName: u.fullName, email: u.email, studentId: u.studentId });
async function dto(row) {
  const [student, advisor, charge, activation, active] = await Promise.all([
    User.findById(row.student).select('fullName email studentId role isActive academicStanding gpa'),
    User.findById(row.advisor).select('fullName email'),
    ExtraHoursCharge.findOne({ request: row._id }).populate('installment'),
    ExtraHoursEntitlement.findOne({ request: row._id, active: true }),
    ExtraHoursEntitlement.find({ student: row.student, academicTerm: row.academicTerm, active: true, request: { $ne: row._id } }),
  ]);
  return { id: row.id, student: person(student), advisor: person(advisor), academicTerm: String(row.academicTerm),
    ...await require('./advisingDraftService').requestEligibility(row, student, active), decision: row.decision, responseNote: row.responseNote,
    settlementOption: row.settlementOption, settlementStatus: row.settlementStatus,
    submittedAt: row.createdAt, history: row.history, activated: !!activation, gatewayStarted: !!row.gatewaySession,
    charge: charge && { amount: charge.amount, method: charge.method, status: charge.status,
      reference: charge.reference, confirmedAt: charge.createdAt,
      reversedAt: charge.reversedAt, reversalReason: charge.reversalReason,
      installment: charge.installment && await installmentService.describe(charge.installment, row.student) } };
}
async function view(user, row) {
  const result = await dto(row);
  const detailsAvailable = user.role !== ROLES.ADVISING_STUDENT || row.decision === 'Approved';
  if (detailsAvailable) return { ...result, detailsAvailable: true };
  // Req95 still permits the student's own status/history; Req88's course/pricing view starts at approval.
  return { id: result.id, student: result.student, advisor: result.advisor, academicTerm: result.academicTerm,
    decision: result.decision, responseNote: result.responseNote, settlementOption: result.settlementOption,
    settlementStatus: result.settlementStatus, submittedAt: result.submittedAt, history: result.history,
    detailsAvailable: false, lines: [], requestedHours: null, totalCost: null };
}
async function list(user, query = {}) {
  const filter = scope(user);
  if (user.role === ROLES.COORDINATOR) {
    if (query.studentId) {
      const students = await User.find({ studentId: String(query.studentId).trim() }).select('_id');
      filter.student = { $in: students.map((s) => s._id) };
    }
    for (const [key, values] of Object.entries({ decision: ['Pending', 'Approved', 'Rejected', 'Withdrawn'],
      settlementOption: ['None', 'Pay Now', 'Next Installment'],
      settlementStatus: ['Not Applicable', 'Awaiting Payment Choice', 'Awaiting Payment', 'Paid', 'Deferred to Next Installment', 'Failed', 'Cancelled', 'Refunded'] })) {
      if (query[key]) { if (!values.includes(query[key])) throw new AppError(400, `Invalid ${key}.`); filter[key] = query[key]; }
    }
    if (query.advisor) {
      if (!mongoose.isObjectIdOrHexString(query.advisor)) throw new AppError(400, 'Invalid Advisor.');
      filter.advisor = query.advisor;
    }
  }
  const rows = await Request.find(filter).select('+gatewaySession').sort({ createdAt: -1, _id: -1 });
  const advisors = user.role === ROLES.COORDINATOR
    ? await User.find({ role: ROLES.ADVISOR }).select('fullName email').sort({ fullName: 1 }) : [];
  return { requests: await Promise.all(rows.map((row) => view(user, row))), advisors: advisors.map(person),
    ...(user.role === ROLES.ADVISING_STUDENT && { nextInstallment: await installmentService.next(user) }) };
}
async function get(user, id) {
  if (!mongoose.isObjectIdOrHexString(id)) throw new AppError(404, 'Request not found.');
  const row = await Request.findOne({ _id: id, ...scope(user) }).select('+gatewaySession');
  if (!row) throw new AppError(404, 'Request not found.');
  return view(user, row);
}
async function decide(user, id, body) {
  if (user.role !== ROLES.COORDINATOR) throw new AppError(403, 'Only Coordinators may decide requests.');
  const note = typeof body.note === 'string' ? body.note.trim() : '';
  if (!['Approved', 'Rejected'].includes(body.decision) || !note || note.length > 2000) throw new AppError(400, 'Choose approve or reject and provide a response note (up to 2000 characters).');
  const existing = await get(user, id);
  await runStudentSequential(existing.student?.id ?? id, async () => {
    const row = await Request.findOne({ _id: id, decision: 'Pending', settlementOption: 'None', settlementStatus: 'Not Applicable' });
    if (!row) throw new AppError(409, 'Only a pending request may be decided. Reload the request.');
    await User.updateOne({ _id: row.student }, { $inc: { __v: 1 } });
    if (body.decision === 'Approved') {
      const student = await User.findById(row.student);
      const active = await ExtraHoursEntitlement.find({ student: row.student, academicTerm: row.academicTerm, active: true });
      const check = await require('./advisingDraftService').requestEligibility(row, student, active);
      if (!check.eligible) throw new AppError(409, check.issues.join(' '));
    }
    row.decision = body.decision; row.responseNote = note; row.decidedBy = user._id;
    row.settlementStatus = body.decision === 'Approved' ? 'Awaiting Payment Choice' : 'Not Applicable';
    row.history.push(event(user, body.decision, note, row));
    await row.save();
  });
  return get(user, id);
}
async function withdraw(user, id) {
  if (user.role !== ROLES.ADVISOR) throw new AppError(403, 'Only the requesting Advisor may withdraw a request.');
  await get(user, id);
  const row = await Request.findOneAndUpdate({ _id: id, advisor: user._id, decision: 'Pending', settlementOption: 'None', settlementStatus: 'Not Applicable' }, {
    $set: { decision: 'Withdrawn' }, $push: { history: event(user, 'Withdrawn', '', { decision: 'Withdrawn', settlementOption: 'None', settlementStatus: 'Not Applicable' }) },
  }, { returnDocument: 'after' });
  if (!row) throw new AppError(409, 'Only a pending request can be withdrawn. Approved requests use cancellation or refund.');
  return dto(row);
}
async function choose(user, id, option) {
  if (user.role !== ROLES.ADVISING_STUDENT) throw new AppError(403, 'Only the student may choose settlement.');
  await get(user, id);
  if (option === 'Next Installment') return settle(user, id, 'Next Installment');
  if (option !== 'Pay Now') throw new AppError(400, 'Choose Pay Now or Next Installment.');
  const row = await Request.findOneAndUpdate({ _id: id, student: user._id, decision: 'Approved', settlementStatus: 'Awaiting Payment Choice' }, {
    $set: { settlementOption: option, settlementStatus: 'Awaiting Payment' },
    $push: { history: event(user, 'Pay Now confirmed', '', { decision: 'Approved', settlementOption: option, settlementStatus: 'Awaiting Payment' }) },
  }, { returnDocument: 'after' });
  if (!row) throw new AppError(409, 'A settlement option has already been confirmed.');
  return dto(row);
}
async function settle(user, id, method, verifiedGateway) {
  if (user.role !== ROLES.ADVISING_STUDENT) throw new AppError(403, 'Only the student may settle a request.');
  await get(user, id);
  await runStudentSequential(user._id, async () => {
    await User.updateOne({ _id: user._id }, { $inc: { __v: 1 } });
    const expected = method === 'Next Installment' ? 'Awaiting Payment Choice' : 'Awaiting Payment';
    const row = await Request.findOne({ _id: id, student: user._id, decision: 'Approved', settlementStatus: expected }).select('+gatewaySession');
    if (!row) throw new AppError(409, 'This request is not awaiting this settlement. Reload the request.');
    const active = await ExtraHoursEntitlement.find({ student: user._id, academicTerm: row.academicTerm, active: true });
    const check = await require('./advisingDraftService').requestEligibility(row, await User.findById(user._id), active);
    if (!check.eligible) throw new AppError(409, check.issues.join(' '));
    const amount = check.totalCost;
    const gatewayReference = typeof verifiedGateway?.payment_intent === 'string' ? verifiedGateway.payment_intent : verifiedGateway?.payment_intent?.id;
    const reference = method === 'Gateway' ? gatewayReference : `${method === 'Wallet' ? 'PAY' : 'DEF'}-${crypto.randomUUID()}`;
    let installment;
    if (method === 'Wallet') {
      if (row.gatewaySession) throw new AppError(409, 'A gateway checkout has already started. Complete it before using another method.');
    } else if (method === 'Next Installment') {
      installment = await UniversityInstallment.findOne({ student: user._id, paid: false, dueDate: { $gte: new Date() } })
        .sort({ dueDate: 1, _id: 1 });
      if (!installment) throw new AppError(409, 'No upcoming university installment is available. Contact the university before confirming.');
    } else if (method === 'Gateway') {
      const stored = await Request.findById(id).select('+gatewaySession');
      if (!verifiedGateway || stored.gatewaySession !== verifiedGateway.id || verifiedGateway.payment_status !== 'paid'
        || verifiedGateway.livemode !== false || verifiedGateway.amount_total !== amount * 100
        || verifiedGateway.currency !== 'egp' || verifiedGateway.metadata?.request !== id
        || verifiedGateway.metadata?.student !== String(user._id) || !reference) {
        throw new AppError(409, 'The gateway has not verified this payment.');
      }
    } else throw new AppError(400, 'Unsupported payment method.');

    let walletDebited = false;
    let createdLedger = null;
    let createdCharge = null;
    let createdEntitlement = null;
    try {
      if (method === 'Wallet') {
        const wallet = await Wallet.findOneAndUpdate(
          { student: user._id, balance: { $gte: amount } },
          { $inc: { balance: -amount } },
          { returnDocument: 'after' },
        );
        if (!wallet) throw new AppError(409, 'Insufficient wallet balance. Split payments are not supported.');
        walletDebited = true;
        createdLedger = await WalletTransaction.create({
          student: user._id,
          type: 'payment_debit',
          amount,
          balanceAfter: wallet.balance,
          reference: { kind: 'payment', id: reference },
          description: `Extra-hours request ${id}`,
        });
      }
      createdCharge = await ExtraHoursCharge.create({
        request: row._id,
        student: user._id,
        amount,
        method,
        status: method !== 'Next Installment' ? 'Paid' : 'Outstanding',
        reference,
        installment: installment?._id,
      });
      createdEntitlement = await ExtraHoursEntitlement.create({
        request: row._id,
        student: user._id,
        academicTerm: row.academicTerm,
        hours: check.requestedHours,
        courses: row.courses.map((c) => c.course),
      });
      await require('./advisingDraftService').activate(row);
      row.settlementOption = method !== 'Next Installment' ? 'Pay Now' : 'Next Installment';
      row.settlementStatus = method !== 'Next Installment' ? 'Paid' : 'Deferred to Next Installment';
      row.history.push(event(user, row.settlementStatus, reference, row));
      await row.save();
    } catch (error) {
      if (createdEntitlement?._id) await ExtraHoursEntitlement.deleteOne({ _id: createdEntitlement._id }).catch(() => {});
      if (createdCharge?._id) await ExtraHoursCharge.deleteOne({ _id: createdCharge._id }).catch(() => {});
      if (createdLedger?._id) await WalletTransaction.deleteOne({ _id: createdLedger._id }).catch(() => {});
      if (walletDebited) await Wallet.updateOne({ student: user._id }, { $inc: { balance: amount } }).catch(() => {});
      throw error;
    }
  });
  return get(user, id);
}
async function checkout(user, id) {
  if (user.role !== ROLES.ADVISING_STUDENT) throw new AppError(403, 'Only the student may pay.');
  const request = await get(user, id);
  if (request.settlementStatus !== 'Awaiting Payment') throw new AppError(409, 'Confirm Pay Now before opening the gateway.');
  if (!request.eligible) throw new AppError(409, request.issues.join(' '));
  // Claim the method before making an external call so a concurrent wallet debit cannot also pay.
  const claim = await Request.updateOne({ _id: id, settlementStatus: 'Awaiting Payment',
    $or: [{ gatewaySession: { $exists: false } }, { gatewaySession: 'retry' },
      { gatewaySession: 'creating', gatewayStartedAt: { $lt: new Date(Date.now() - 60000) } }] },
    { $set: { gatewaySession: 'creating', gatewayStartedAt: new Date() } });
  const existing = await Request.findById(id).select('+gatewaySession');
  if (!claim.modifiedCount) {
    if (!existing.gatewaySession?.startsWith('cs_test_')) throw new AppError(409, 'A checkout is already being prepared. Wait for it to finish, then reload.');
    const prior = await gateway.retrieve(existing.gatewaySession);
    if (prior.payment_status === 'paid') throw new AppError(409, 'The gateway payment is complete. Click Check gateway payment to verify it.');
    if (prior.status === 'expired') throw new AppError(409, 'This checkout has expired. No new checkout was created.');
    if (!prior.url || new URL(prior.url).origin !== 'https://checkout.stripe.com') throw new AppError(502, 'Invalid sandbox checkout response.');
    return { url: prior.url };
  }
  let session;
  try {
    session = await gateway.create(request);
    if (!session.id?.startsWith('cs_test_') || !session.url || new URL(session.url).origin !== 'https://checkout.stripe.com') {
      throw new AppError(502, 'Invalid sandbox checkout response.');
    }
  }
  catch (error) {
    await Request.updateOne({ _id: id, gatewaySession: 'creating' }, error.checkoutDefinitelyNotCreated
      ? { $unset: { gatewaySession: 1 } } : { $set: { gatewaySession: 'retry' } });
    throw error;
  }
  const saved = await Request.updateOne({ _id: id, settlementStatus: 'Awaiting Payment' }, { $set: { gatewaySession: session.id } });
  if (!saved.matchedCount) throw new AppError(409, 'The request changed. Reload it before paying.');
  return { url: session.url };
}
async function confirmGateway(user, id) {
  if (user.role !== ROLES.ADVISING_STUDENT) throw new AppError(403, 'Only the student may verify payment.');
  const request = await get(user, id);
  const row = await Request.findById(id).select('+gatewaySession');
  if (!row.gatewaySession) throw new AppError(409, 'Open the sandbox gateway first.');
  const verified = await gateway.retrieve(row.gatewaySession);
  if (verified.id !== row.gatewaySession || verified.livemode !== false || verified.currency !== 'egp'
    || verified.amount_total !== request.totalCost * 100 || verified.metadata?.request !== id
    || verified.metadata?.student !== String(user._id)) throw new AppError(409, 'The gateway has not verified this payment.');
  let terminalStatus;
  if (verified.payment_status !== 'paid' && verified.status === 'expired') terminalStatus = 'Cancelled';
  if (verified.payment_status !== 'paid' && verified.payment_intent?.status === 'requires_payment_method'
    && verified.payment_intent?.last_payment_error) terminalStatus = 'Failed';
  if (terminalStatus) {
    const updated = await Request.findOneAndUpdate({ _id: id, student: user._id, decision: 'Approved',
      settlementStatus: 'Awaiting Payment', gatewaySession: verified.id }, {
      $set: { settlementStatus: terminalStatus },
      $push: { history: event(user, terminalStatus, terminalStatus === 'Cancelled' ? 'Stripe checkout expired without payment.' : 'Stripe reported an unsuccessful payment.',
        { decision: 'Approved', settlementOption: 'Pay Now', settlementStatus: terminalStatus }) },
    }, { returnDocument: 'after' });
    if (!updated) throw new AppError(409, 'This gateway outcome has already been handled. Reload the request.');
    return dto(updated);
  }
  return settle(user, id, 'Gateway', verified);
}
module.exports = { list, get, decide, withdraw, choose, settle, eligibility, checkout, confirmGateway };
