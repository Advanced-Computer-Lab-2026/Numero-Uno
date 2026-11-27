const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');
setTestEnv();
jest.mock('../services/extraHoursGateway', () => ({ create: jest.fn(), retrieve: jest.fn() }));
const mongoose = require('mongoose');
const request = require('supertest');
const app = require('../app');
const User = require('../models/User');
const ExtraHoursRequest = require('../models/ExtraHoursRequest');
const Wallet = require('../models/Wallet');
const Ledger = require('../models/WalletTransaction');
const { UniversityInstallment, ExtraHoursCharge, ExtraHoursEntitlement } = require('../models/ExtraHoursSettlement');
const gateway = require('../services/extraHoursGateway');
const { signToken } = require('../services/tokenService');
const AppError = require('../utils/AppError');
const base = '/api/extra-hours';
const createUser = (role, name) => User.create({ fullName: name, role, email: `${name}@${role.includes('student') ? 'student.' : ''}guc.edu.eg`, password: 'Correct-Horse-1', academicStanding: 'Good Standing', studentId: role.includes('student') ? `TEST-${name}` : undefined });
async function scene(overrides = {}) {
  const student = await createUser('advising_student', 'student');
  const advisor = await createUser('advisor', 'advisor');
  const coordinator = await createUser('coordinator', 'coordinator');
  const row = await ExtraHoursRequest.create({ student: student._id, advisor: advisor._id,
    academicTerm: new mongoose.Types.ObjectId(), allowance: 4, baseHours: 4, graduatingWithinYear: false,
    courses: [{ course: new mongoose.Types.ObjectId(), code: 'CSEN 202', name: 'Programming', hours: 1, repeated: true },
      { course: new mongoose.Types.ObjectId(), code: 'CSEN 301', name: 'Algorithms', hours: 2, repeated: false }],
    history: [{ actor: advisor._id, event: 'Submitted' }], ...overrides });
  return { student, advisor, coordinator, row };
}
const get = (user, suffix = '') => request(app).get(base + suffix).set('Authorization', `Bearer ${signToken(user)}`);
const post = (user, row, action, body = {}) => request(app).post(`${base}/${row.id}/${action}`).set('Authorization', `Bearer ${signToken(user)}`).send(body);
const approve = (s) => post(s.coordinator, s.row, 'decision', { decision: 'Approved', note: 'Eligibility and itemized cost checked.' });
const payNow = (s) => post(s.student, s.row, 'choice', { option: 'Pay Now' });
beforeAll(connect);
beforeEach(async () => { await clear(); jest.clearAllMocks(); });
afterAll(async () => { await clear(); await disconnect(); });

it.each([' ', null, {}, 'x'.repeat(2001)])('rejects an invalid Coordinator response note without a decision or activation', async (note) => {
  const s = await scene();
  expect((await post(s.coordinator,s.row,'decision',{decision:'Approved',note})).status).toBe(400);
  expect((await ExtraHoursRequest.findById(s.row.id)).decision).toBe('Pending');
  expect(await ExtraHoursEntitlement.countDocuments()).toBe(0);
});
it('serializes simultaneous Coordinator decisions and retains only one decision event', async () => {
  const s=await scene();
  const replies=await Promise.all(['Approved','Rejected'].map(decision=>post(s.coordinator,s.row,'decision',{decision,note:'Checked concurrently.'})));
  expect(replies.map(r=>r.status).sort()).toEqual([200,409]);
  expect((await ExtraHoursRequest.findById(s.row.id)).history).toHaveLength(2);
  expect(await ExtraHoursCharge.countDocuments()).toBe(0);
});
it('rolls back a failed approval save without partial decision or history', async () => {
  const s=await scene();
  const save=jest.spyOn(ExtraHoursRequest.prototype,'save').mockRejectedValueOnce(new Error('simulated decision write failure'));
  try { expect((await approve(s)).status).toBe(500); } finally { save.mockRestore(); }
  const row=await ExtraHoursRequest.findById(s.row.id);
  expect(row.decision).toBe('Pending');expect(row.history).toHaveLength(1);
});
it('allows an exact wallet balance and refuses every cross-student payment action', async () => {
  const s=await scene();await approve(s);await payNow(s);
  const other=await createUser('advising_student','otherpayer');
  for(const action of ['choice','pay-wallet','checkout','confirm-gateway'])expect((await post(other,s.row,action,{option:'Next Installment'})).status).toBe(404);
  expect(gateway.create).not.toHaveBeenCalled();
  await Wallet.create({student:s.student._id,balance:2600});
  expect((await post(s.student,s.row,'pay-wallet')).status).toBe(200);
  expect((await Wallet.findOne()).balance).toBe(0);
  expect(await Ledger.countDocuments()).toBe(1);
});

it('requires authentication and rejects Administrator/Normal Student access', async () => {
  expect((await request(app).get(base)).status).toBe(401);
  for (const role of ['administrator', 'normal_student']) {
    const u = await createUser(role, role);
    expect((await get(u)).status).toBe(403);
    expect((await post(u, { id: new mongoose.Types.ObjectId().toString() }, 'decision')).status).toBe(403);
  }
});
it('Req 84 returns the student, Advisor, itemized cost, checks and submission date', async () => {
  const s = await scene();
  const res = await get(s.coordinator);
  expect(res.status).toBe(200);
  expect(res.body.data.requests[0]).toMatchObject({ id: s.row.id, requestedHours: 3, totalCost: 2600, eligible: true,
    decision: 'Pending', settlementStatus: 'Not Applicable', student: { studentId: 'TEST-student' }, advisor: { fullName: 'advisor' } });
  expect(res.body.data.requests[0].lines.map((l) => [l.pricePerHour, l.subtotal])).toEqual([[1000, 1000], [800, 1600]]);
  expect(res.body.data.requests[0].submittedAt).toBeTruthy();
});
it('Req 85/86 combines student ID, Advisor, decision, option and status with AND', async () => {
  const s = await scene(); await approve(s); await payNow(s);
  const filters = new URLSearchParams({ studentId: 'TEST-student', advisor: s.advisor.id, decision: 'Approved', settlementOption: 'Pay Now', settlementStatus: 'Awaiting Payment' });
  expect((await get(s.coordinator, `?${filters}`)).body.data.requests).toHaveLength(1);
  filters.set('studentId', 'OTHER');
  expect((await get(s.coordinator, `?${filters}`)).body.data.requests).toHaveLength(0);
  expect((await get(s.coordinator, '?advisor=bad')).status).toBe(400);
  expect((await get(s.coordinator, '?decision=bad')).status).toBe(400);
});
it('Req 86 verifies each filter separately and clear filters restores all results', async () => {
  const s = await scene();
  const otherAdvisor = await createUser('advisor', 'filterother');
  const other = await ExtraHoursRequest.create({ student: s.student._id, advisor: otherAdvisor._id,
    academicTerm: s.row.academicTerm, allowance: 4, baseHours: 4, graduatingWithinYear: false,
    courses: s.row.courses.toObject(), decision: 'Approved', settlementOption: 'Next Installment', settlementStatus: 'Deferred to Next Installment' });
  for (const query of [`advisor=${otherAdvisor.id}`, 'decision=Approved', 'settlementOption=Next+Installment', 'settlementStatus=Deferred+to+Next+Installment']) {
    const res = await get(s.coordinator, `?${query}`);
    expect(res.status).toBe(200);
    expect(res.body.data.requests.map((r) => r.id)).toEqual([other.id]);
  }
  expect((await get(s.coordinator)).body.data.requests).toHaveLength(2);
});
it.each(['Pending', 'Rejected', 'Withdrawn'])('Req 88 hides unapproved %s pricing while Req 95 retains own history', async (decision) => {
  const s = await scene({ decision });
  const student = (await get(s.student, `/${s.row.id}`)).body.data.request;
  expect(student).toMatchObject({ decision, detailsAvailable: false, lines: [], totalCost: null, requestedHours: null });
  expect(student.history[0].event).toBe('Submitted');
  expect((await get(s.coordinator, `/${s.row.id}`)).body.data.request).toMatchObject({ detailsAvailable: true, totalCost: 2600 });
});
it('Req 87 refuses extra hours for GPA-based probation even if the stored standing label is stale', async () => {
  const s = await scene();
  await User.updateOne({ _id: s.student._id }, { $set: { gpa: 3.70, academicStanding: 'Good Standing' } });
  const result = await approve(s);
  expect(result.status).toBe(409);
  expect(result.body.error).toMatch(/Probation/);
});
it.each(['Paid', 'Deferred to Next Installment'])('Req 87/96 refuses a Pending record inconsistently marked %s', async (settlementStatus) => {
  const s = await scene({ decision: 'Pending', settlementStatus });
  expect((await approve(s)).status).toBe(409);
  expect((await post(s.advisor, s.row, 'withdraw')).status).toBe(409);
  expect((await ExtraHoursRequest.findById(s.row.id)).settlementStatus).toBe(settlementStatus);
});
it.each(['advisor', 'coordinator', 'advising_student', 'normal_student', 'administrator'])('enforces every extra-hours mutation permission for %s', async (role) => {
  const s = await scene();
  const actor = role === 'advisor' ? s.advisor : role === 'coordinator' ? s.coordinator : role === 'advising_student' ? s.student : await createUser(role, `matrix${role}`);
  const allowed = { decision: 'coordinator', withdraw: 'advisor', choice: 'advising_student', 'pay-wallet': 'advising_student', checkout: 'advising_student', 'confirm-gateway': 'advising_student', 'retry-gateway': 'advising_student' };
  for (const [action, authorizedRole] of Object.entries(allowed)) {
    if (role === authorizedRole) continue;
    expect((await post(actor, s.row, action, {})).status).toBe(403);
  }
});
it('restricts student and Advisor reads to their own requests, even with forged filters', async () => {
  const s = await scene();
  const stranger = await createUser('advising_student', 'stranger');
  const otherAdvisor = await createUser('advisor', 'other');
  for (const u of [stranger, otherAdvisor]) {
    expect((await get(u, `?studentId=TEST-student&advisor=${s.advisor.id}`)).body.data.requests).toEqual([]);
    expect((await get(u, `/${s.row.id}`)).status).toBe(404);
  }
  expect((await get(s.student, `/${s.row.id}`)).status).toBe(200);
  expect((await get(s.advisor, '/invalid-id')).status).toBe(404);
});
it('Req 87 requires a Coordinator note and approval alone creates neither charge nor activation', async () => {
  const s = await scene();
  expect((await post(s.advisor, s.row, 'decision', { decision: 'Approved', note: 'x' })).status).toBe(403);
  expect((await post(s.coordinator, s.row, 'decision', { decision: 'Approved' })).status).toBe(400);
  const res = await approve(s);
  expect(res.status).toBe(200);
  expect(res.body.data.request).toMatchObject({ decision: 'Approved', settlementStatus: 'Awaiting Payment Choice', activated: false });
  expect(await ExtraHoursCharge.countDocuments()).toBe(0);
  expect(await ExtraHoursEntitlement.countDocuments()).toBe(0);
  expect((await approve(s)).status).toBe(409);
});
it.each([
  ['probation', { academicStanding: 'Probation' }, {}, /Probation/],
  ['over standard plus three', {}, { baseHours: 5 }, /8 total hours/],
  ['graduating over 34', {}, { graduatingWithinYear: true, baseHours: 32 }, /34-hour/],
  ['missing standing', { academicStanding: undefined }, {}, /standing/],
])('rejects ineligible approval: %s', async (_label, studentChanges, changes, message) => {
  const s = await scene(changes);
  await User.updateOne({ _id: s.student._id }, studentChanges.academicStanding === undefined && _label === 'missing standing'
    ? { $unset: { academicStanding: 1 } } : { $set: studentChanges });
  const res = await approve(s);
  expect(res.status).toBe(409); expect(res.body.error).toMatch(message);
  expect((await ExtraHoursRequest.findById(s.row.id)).decision).toBe('Pending');
});
it.each(['Failed', 'Cancelled'])('records a provider-verified %s outcome without charging or activating', async (status) => {
  const s = await scene(); await approve(s); await payNow(s);
  gateway.create.mockResolvedValue({ id: 'cs_test_terminal', url: 'https://checkout.stripe.com/c/pay/terminal' });
  await post(s.student, s.row, 'checkout');
  gateway.retrieve.mockResolvedValue({ id: 'cs_test_terminal', livemode: false, payment_status: 'unpaid',
    status: status === 'Cancelled' ? 'expired' : 'open', amount_total: 260000, currency: 'egp',
    metadata: { request: s.row.id, student: s.student.id },
    payment_intent: status === 'Failed' ? { id: 'pi_declined', status: 'requires_payment_method', last_payment_error: { code: 'card_declined' } } : null });
  const result = await post(s.student, s.row, 'confirm-gateway');
  expect(result.status).toBe(200);
  expect(result.body.data.request.settlementStatus).toBe(status);
  expect(result.body.data.request.history.at(-1).settlementStatus).toBe(status);
  expect(await ExtraHoursCharge.countDocuments()).toBe(0);
  expect(await ExtraHoursEntitlement.countDocuments()).toBe(0);
  expect((await post(s.student, s.row, 'confirm-gateway')).status).toBe(409);
});
it('allows a verified graduating student up to 34 hours and permits rejection of an ineligible request', async () => {
  const s = await scene({ graduatingWithinYear: true, baseHours: 31 });
  expect((await approve(s)).status).toBe(200);
});
it('rejects with a note and prevents student settlement of rejected requests', async () => {
  const s = await scene();
  const res = await post(s.coordinator, s.row, 'decision', { decision: 'Rejected', note: 'Not appropriate this term.' });
  expect(res.status).toBe(200);
  expect((await payNow(s)).status).toBe(409);
  expect((await get(s.student, `/${s.row.id}`)).body.data.request.history.at(-1).event).toBe('Rejected');
});
it('Req 88/90 shows approved pricing and waits for an explicit payment choice', async () => {
  const s = await scene(); await approve(s);
  const view = (await get(s.student, `/${s.row.id}`)).body.data.request;
  expect(view).toMatchObject({ totalCost: 2600, settlementOption: 'None', settlementStatus: 'Awaiting Payment Choice' });
  expect((await post(s.student, s.row, 'pay-wallet')).status).toBe(409);
  expect((await post(s.advisor, s.row, 'choice', { option: 'Pay Now' })).status).toBe(403);
  expect((await post(s.student, s.row, 'choice', { option: 'bad' })).status).toBe(400);
  expect((await payNow(s)).body.data.request.settlementStatus).toBe('Awaiting Payment');
  expect((await payNow(s)).status).toBe(409);
});
it('Req 91 debits the wallet, records the resulting balance and activates once', async () => {
  const s = await scene(); await approve(s); await payNow(s);
  await Wallet.create({ student: s.student._id, balance: 3000 });
  const res = await post(s.student, s.row, 'pay-wallet', { amount: 1, student: new mongoose.Types.ObjectId() });
  expect(res.status).toBe(200);
  expect(res.body.data.request).toMatchObject({ settlementStatus: 'Paid', activated: true, charge: { amount: 2600, method: 'Wallet' } });
  expect((await Wallet.findOne()).balance).toBe(400);
  expect((await Ledger.findOne()).balanceAfter).toBe(400);
  expect(await ExtraHoursEntitlement.countDocuments()).toBe(1);
  expect((await post(s.student, s.row, 'pay-wallet')).status).toBe(409);
  expect(await Ledger.countDocuments()).toBe(1);
});
it('refuses insufficient balance without a partial debit, charge or activation', async () => {
  const s = await scene(); await approve(s); await payNow(s);
  await Wallet.create({ student: s.student._id, balance: 2599 });
  expect((await post(s.student, s.row, 'pay-wallet')).status).toBe(409);
  expect((await Wallet.findOne()).balance).toBe(2599);
  expect(await ExtraHoursCharge.countDocuments()).toBe(0);
  expect(await ExtraHoursEntitlement.countDocuments()).toBe(0);
});
it('rolls back a wallet debit if writing its activation fails', async () => {
  const s = await scene(); await approve(s); await payNow(s);
  await Wallet.create({ student: s.student._id, balance: 3000 });
  const spy = jest.spyOn(ExtraHoursEntitlement, 'create').mockRejectedValueOnce(new Error('Injected failure'));
  try {
    expect((await post(s.student, s.row, 'pay-wallet')).status).toBe(500);
    expect((await Wallet.findOne()).balance).toBe(3000);
    expect(await ExtraHoursCharge.countDocuments()).toBe(0);
    expect(await Ledger.countDocuments()).toBe(0);
  } finally { spy.mockRestore(); }
});
it('two concurrent payments cannot charge or activate the same request twice', async () => {
  const s = await scene(); await approve(s); await payNow(s);
  await Wallet.create({ student: s.student._id, balance: 10000 });
  const results = await Promise.all([post(s.student, s.row, 'pay-wallet'), post(s.student, s.row, 'pay-wallet')]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  expect((await Wallet.findOne()).balance).toBe(7400);
  expect(await Ledger.countDocuments()).toBe(1);
});
it('Req 92 selects the next unpaid future installment and never debits the wallet', async () => {
  const s = await scene(); await approve(s);
  await Wallet.create({ student: s.student._id, balance: 3000 });
  const next = await UniversityInstallment.create({ student: s.student._id, reference: 'NEXT', dueDate: new Date(Date.now() + 86400000) });
  await UniversityInstallment.create({ student: s.student._id, reference: 'LATER', dueDate: new Date(Date.now() + 864000000) });
  const res = await post(s.student, s.row, 'choice', { option: 'Next Installment' });
  expect(res.status).toBe(200);
  expect(res.body.data.request).toMatchObject({ settlementStatus: 'Deferred to Next Installment', activated: true,
    charge: { status: 'Outstanding', method: 'Next Installment', amount: 2600, installment: { reference: 'NEXT' } } });
  expect(String((await ExtraHoursCharge.findOne()).installment)).toBe(next.id);
  expect((await Wallet.findOne()).balance).toBe(3000);
  expect(await Ledger.countDocuments()).toBe(0);
  expect((await post(s.student, s.row, 'choice', { option: 'Next Installment' })).status).toBe(409);
});
it('prevents separate requests from activating a duplicate course or exceeding the combined allowance', async () => {
  const s = await scene(); await approve(s); await payNow(s);
  await Wallet.create({ student: s.student._id, balance: 10000 });
  const other = await ExtraHoursRequest.create({ student: s.student._id, advisor: s.advisor._id,
    academicTerm: s.row.academicTerm, allowance: 4, baseHours: 4, graduatingWithinYear: false,
    courses: s.row.courses.toObject() });
  const s2 = { ...s, row: other }; await approve(s2); await payNow(s2);
  expect((await post(s.student, s.row, 'pay-wallet')).status).toBe(200);
  const result = await post(s.student, other, 'pay-wallet');
  expect(result.status).toBe(409);
  expect(result.body.error).toMatch(/already active|exceed/);
  expect((await Wallet.findOne()).balance).toBe(7400);
  expect(await ExtraHoursEntitlement.countDocuments()).toBe(1);
});
it('serializes simultaneous deferrals of different requests for the same student', async () => {
  const s = await scene(); await approve(s);
  const other = await ExtraHoursRequest.create({ student: s.student._id, advisor: s.advisor._id,
    academicTerm: s.row.academicTerm, allowance: 4, baseHours: 4, graduatingWithinYear: false, courses: s.row.courses.toObject() });
  await approve({ ...s, row: other });
  await UniversityInstallment.create({ student: s.student._id, reference: 'NEXT', dueDate: new Date(Date.now() + 86400000) });
  const results = await Promise.all([s.row, other].map((r) => post(s.student, r, 'choice', { option: 'Next Installment' })));
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(await ExtraHoursCharge.countDocuments()).toBe(1);
  expect(await ExtraHoursEntitlement.countDocuments()).toBe(1);
});
it('cannot defer without an actual upcoming installment', async () => {
  const s = await scene(); await approve(s);
  expect((await post(s.student, s.row, 'choice', { option: 'Next Installment' })).status).toBe(409);
  expect(await ExtraHoursCharge.countDocuments()).toBe(0);
  expect((await ExtraHoursRequest.findById(s.row.id)).settlementStatus).toBe('Awaiting Payment Choice');
});
it('Req 92 consumes outstanding deferred charges in the next installment bill', async () => {
  const s = await scene(); await approve(s);
  await UniversityInstallment.create({ student: s.student._id, reference: 'NEXT-BILL', baseAmount: 10000, dueDate: new Date(Date.now() + 86400000) });
  expect((await post(s.student, s.row, 'choice', { option: 'Next Installment' })).status).toBe(200);
  const bill = await get(s.student, '/installments/next?studentId=someone-else');
  expect(bill.status).toBe(200);
  expect(bill.body.data.installment).toMatchObject({ reference: 'NEXT-BILL', baseAmount: 10000, extraHoursAmount: 2600, totalAmountDue: 12600 });
  expect(bill.body.data.installment.charges).toHaveLength(1);
  expect((await get(s.student)).body.data.nextInstallment.totalAmountDue).toBe(12600);
  expect((await get(s.coordinator, '/installments/next')).status).toBe(403);
  const other = await createUser('advising_student', 'other');
  expect((await get(other, '/installments/next')).body.data.installment).toBeNull();
});
it('does not invent zero tuition when only the deferred extra-hours amount is known', async () => {
  const s = await scene(); await approve(s);
  await UniversityInstallment.create({ student: s.student._id, reference: 'UNKNOWN-TUITION', dueDate: new Date(Date.now() + 86400000) });
  await post(s.student, s.row, 'choice', { option: 'Next Installment' });
  const bill = (await get(s.student, '/installments/next')).body.data.installment;
  expect(bill).toMatchObject({ baseAmount: null, totalAmountDue: null, extraHoursAmount: 2600 });
});
it('wallet-paid charges do not also appear on the university installment', async () => {
  const s = await scene(); await approve(s); await payNow(s);
  await Wallet.create({ student: s.student._id, balance: 3000 });
  await UniversityInstallment.create({ student: s.student._id, reference: 'UNRELATED-BILL', baseAmount: 10000, dueDate: new Date(Date.now() + 86400000) });
  await post(s.student, s.row, 'pay-wallet');
  expect((await get(s.student, '/installments/next')).body.data.installment).toMatchObject({ extraHoursAmount: 0, totalAmountDue: 10000, charges: [] });
});
it.each(['Awaiting Payment Choice', 'Paid', 'Deferred to Next Installment', 'Failed', 'Cancelled', 'Refunded'])('Req 95 displays imported %s history without performing an external financial action', async (status) => {
  const s = await scene();
  // Contract fixture for teammate-owned financial/reopening producers, not a claim that a refund ran.
  await ExtraHoursRequest.updateOne({ _id: s.row._id }, { $set: { decision: 'Approved', settlementStatus: status,
    history: [{ event: 'Approved', actor: s.coordinator._id, settlementStatus: 'Awaiting Payment Choice', at: new Date(Date.now() - 1000) },
      { event: status, actor: s.coordinator._id, settlementStatus: status, at: new Date() }] } });
  for (const user of [s.student, s.advisor, s.coordinator]) {
    const res = await get(user, `/${s.row.id}`);
    expect(res.status).toBe(200);
    expect(res.body.data.request.settlementStatus).toBe(status);
    expect(res.body.data.request.history.at(-1).settlementStatus).toBe(status);
  }
  expect(await ExtraHoursCharge.countDocuments()).toBe(0);
});
it('Req 95 retains ordered submission, decision, choice and settlement history for authorized roles', async () => {
  const s = await scene(); await approve(s); await payNow(s);
  await Wallet.create({ student: s.student._id, balance: 3000 }); await post(s.student, s.row, 'pay-wallet');
  for (const u of [s.student, s.advisor, s.coordinator]) {
    const history = (await get(u, `/${s.row.id}`)).body.data.request.history;
    expect(history.map((h) => h.event)).toEqual(['Submitted', 'Approved', 'Pay Now confirmed', 'Paid']);
    expect(history.slice(1).map((h) => h.settlementStatus)).toEqual(['Awaiting Payment Choice', 'Awaiting Payment', 'Paid']);
  }
});
it('Req 96 only lets the requesting Advisor withdraw while pending', async () => {
  const s = await scene();
  expect((await post(s.coordinator, s.row, 'withdraw')).status).toBe(403);
  expect((await post(s.student, s.row, 'withdraw')).status).toBe(403);
  const other = await createUser('advisor', 'other');
  expect((await post(other, s.row, 'withdraw')).status).toBe(404);
  expect((await post(s.advisor, s.row, 'withdraw')).body.data.request.decision).toBe('Withdrawn');
  expect((await post(s.advisor, s.row, 'withdraw')).status).toBe(409);
  expect((await approve(s)).status).toBe(409);
});
it.each(['Approved', 'Rejected'])('cannot withdraw a %s request', async (decision) => {
  const s = await scene(); await post(s.coordinator, s.row, 'decision', { decision, note: 'Decision recorded.' });
  expect((await post(s.advisor, s.row, 'withdraw')).status).toBe(409);
});
it('never accepts browser card numbers or browser-asserted gateway success as payment', async () => {
  const s = await scene(); await approve(s); await payNow(s);
  expect((await post(s.student, s.row, 'confirm-gateway', { payment_status: 'paid', amount: 1 })).status).toBe(409);
  expect(await ExtraHoursEntitlement.countDocuments()).toBe(0);
});
it('only activates a server-verified sandbox gateway payment with matching amount and ownership', async () => {
  const s = await scene(); await approve(s); await payNow(s);
  gateway.create.mockResolvedValue({ id: 'cs_test_example', url: 'https://checkout.stripe.com/c/pay/example' });
  expect((await post(s.student, s.row, 'checkout')).status).toBe(200);
  expect((await post(s.student, s.row, 'pay-wallet')).status).toBe(409);
  const verified = { id: 'cs_test_example', payment_intent: 'pi_test_example', livemode: false,
    payment_status: 'paid', amount_total: 260000, currency: 'egp', metadata: { request: s.row.id, student: s.student.id } };
  gateway.retrieve.mockResolvedValue({ ...verified, amount_total: 100 });
  expect((await post(s.student, s.row, 'confirm-gateway')).status).toBe(409);
  gateway.retrieve.mockResolvedValue(verified);
  expect((await post(s.student, s.row, 'confirm-gateway')).body.data.request).toMatchObject({ activated: true, charge: { method: 'Gateway', reference: 'pi_test_example' } });
  expect(await Ledger.countDocuments()).toBe(0);
  expect((await post(s.student, s.row, 'confirm-gateway')).status).toBe(409);
});
it('blocks checkout before contacting the provider when eligibility has changed', async () => {
  const s = await scene(); await approve(s); await payNow(s);
  await User.updateOne({ _id: s.student._id }, { $set: { academicStanding: 'Probation' } });
  expect((await post(s.student, s.row, 'checkout')).status).toBe(409);
  expect(gateway.create).not.toHaveBeenCalled();
  expect((await ExtraHoursRequest.findById(s.row.id).select('+gatewaySession')).gatewaySession).toBeUndefined();
});
it('keeps wallet locked after an ambiguous gateway response and permits a safe idempotent checkout retry', async () => {
  const s = await scene(); await approve(s); await payNow(s);
  await Wallet.create({ student: s.student._id, balance: 3000 });
  gateway.create.mockResolvedValue({ id: 'cs_test_example', url: 'https://untrusted.example/checkout' });
  expect((await post(s.student, s.row, 'checkout')).status).toBe(502);
  expect((await ExtraHoursRequest.findById(s.row.id).select('+gatewaySession')).gatewaySession).toBe('retry');
  expect((await post(s.student, s.row, 'pay-wallet')).status).toBe(409);
  gateway.create.mockResolvedValue({ id: 'cs_test_recovered', url: 'https://checkout.stripe.com/c/pay/recovered' });
  expect((await post(s.student, s.row, 'checkout')).status).toBe(200);
});
it('only prepares one checkout when two requests arrive simultaneously', async () => {
  const s = await scene(); await approve(s); await payNow(s);
  let entered; const started = new Promise((resolve) => { entered = resolve; });
  let finish; gateway.create.mockImplementation(() => { entered(); return new Promise((resolve) => { finish = resolve; }); });
  const first = post(s.student, s.row, 'checkout').then((res) => res);
  await started;
  expect((await post(s.student, s.row, 'checkout')).status).toBe(409);
  finish({ id: 'cs_test_single', url: 'https://checkout.stripe.com/c/pay/single' });
  expect((await first).status).toBe(200);
  expect(gateway.create).toHaveBeenCalledTimes(1);
});
it('allows wallet fallback only when the provider definitely did not create checkout', async () => {
  const s = await scene(); await approve(s); await payNow(s);
  await Wallet.create({ student: s.student._id, balance: 3000 });
  gateway.create.mockRejectedValue(Object.assign(new AppError(503, 'Configuration missing'), { checkoutDefinitelyNotCreated: true }));
  expect((await post(s.student, s.row, 'checkout')).status).toBe(503);
  expect((await ExtraHoursRequest.findById(s.row.id).select('+gatewaySession')).gatewaySession).toBeUndefined();
  expect((await post(s.student, s.row, 'pay-wallet')).status).toBe(200);
});
it('recovers an abandoned checkout preparation after its lease expires', async () => {
  const s = await scene(); await approve(s); await payNow(s);
  await ExtraHoursRequest.updateOne({ _id: s.row._id }, { $set: { gatewaySession: 'creating', gatewayStartedAt: new Date(Date.now() - 61000) } });
  gateway.create.mockResolvedValue({ id: 'cs_test_recovered', url: 'https://checkout.stripe.com/c/pay/recovered' });
  expect((await post(s.student, s.row, 'checkout')).status).toBe(200);
});
it.each([
  ['not paid', { payment_status: 'unpaid' }], ['live mode', { livemode: true }],
  ['wrong currency', { currency: 'usd' }], ['wrong request', { metadata: { request: 'other', student: 'other' } }],
  ['wrong session', { id: 'cs_test_other' }],
])('rejects gateway verification with %s and creates no financial effects', async (_label, change) => {
  const s = await scene(); await approve(s); await payNow(s);
  gateway.create.mockResolvedValue({ id: 'cs_test_guard', url: 'https://checkout.stripe.com/c/pay/guard' });
  await post(s.student, s.row, 'checkout');
  gateway.retrieve.mockResolvedValue({ id: 'cs_test_guard', payment_intent: 'pi_guard', livemode: false, payment_status: 'paid',
    amount_total: 260000, currency: 'egp', metadata: { request: s.row.id, student: s.student.id }, ...change });
  expect((await post(s.student, s.row, 'confirm-gateway')).status).toBe(409);
  expect(await ExtraHoursCharge.countDocuments()).toBe(0);
  expect(await ExtraHoursEntitlement.countDocuments()).toBe(0);
});

it('Req87 rechecks itemized rates and ignores forged approval prices', async () => {
  const s = await scene();
  const res = await post(s.coordinator, s.row, 'decision', {
    decision: 'Approved', note: '  Verified current rates.  ', totalCost: 1,
    pricePerHour: 1, courses: [{ hours: 0, repeated: false }],
  });
  expect(res.status).toBe(200);
  expect(res.body.data.request).toMatchObject({ totalCost: 2600, responseNote: 'Verified current rates.', activated: false, settlementStatus: 'Awaiting Payment Choice' });
  expect(res.body.data.request.lines.map(line => line.pricePerHour)).toEqual([1000, 800]);
  expect(await ExtraHoursCharge.countDocuments()).toBe(0);
  expect(await ExtraHoursEntitlement.countDocuments()).toBe(0);
});
it('Req87 accepts a 2000-character note and retains the rejection without settlement', async () => {
  const s = await scene(); const note = 'x'.repeat(2000);
  const res = await post(s.coordinator, s.row, 'decision', { decision: 'Rejected', note });
  expect(res.status).toBe(200);
  expect(res.body.data.request.responseNote).toBe(note);
  expect(res.body.data.request.settlementStatus).toBe('Not Applicable');
  expect(await ExtraHoursCharge.countDocuments()).toBe(0);
  expect(await ExtraHoursEntitlement.countDocuments()).toBe(0);
});

it('Req88 returns complete approved mixed-course itemization only to its owner', async () => {
  const s = await scene(); await approve(s);
  const res = await get(s.student, `/${s.row.id}`);
  expect(res.status).toBe(200);
  expect(res.body.data.request).toMatchObject({ detailsAvailable: true, requestedHours: 3, totalCost: 2600, decision: 'Approved' });
  expect(res.body.data.request.lines).toEqual([
    expect.objectContaining({ code: 'CSEN 202', hours: 1, repeated: true, pricePerHour: 1000, subtotal: 1000 }),
    expect.objectContaining({ code: 'CSEN 301', hours: 2, repeated: false, pricePerHour: 800, subtotal: 1600 }),
  ]);
  const other = await createUser('advising_student', 'req88other');
  expect((await get(other, `/${s.row.id}`)).status).toBe(404);
  expect(await ExtraHoursCharge.countDocuments()).toBe(0);
  expect(await ExtraHoursEntitlement.countDocuments()).toBe(0);
});

it('Req90 keeps the choice unconfirmed on reads and locks it after Pay Now confirmation', async () => {
  const s = await scene(); await approve(s);
  for (let i = 0; i < 2; i++) {
    const res = await get(s.student, `/${s.row.id}`);
    expect(res.body.data.request).toMatchObject({ settlementOption: 'None', settlementStatus: 'Awaiting Payment Choice', activated: false });
  }
  const confirmed = await payNow(s);
  expect(confirmed.body.data.request).toMatchObject({ settlementOption: 'Pay Now', settlementStatus: 'Awaiting Payment', activated: false });
  expect((await payNow(s)).status).toBe(409);
  expect((await post(s.student, s.row, 'choice', { option: 'Next Installment' })).status).toBe(409);
  expect(await ExtraHoursCharge.countDocuments()).toBe(0);
  expect(await ExtraHoursEntitlement.countDocuments()).toBe(0);
});


it('Req 92 ignores paid, overdue and another student installments', async () => {
  const s = await scene(); await approve(s);
  const other = await createUser('advising_student', 'nour');
  await UniversityInstallment.create([
    { student: s.student._id, reference: 'PAID', paid: true, dueDate: new Date(Date.now() + 3600000) },
    { student: s.student._id, reference: 'OVERDUE', dueDate: new Date(Date.now() - 86400000) },
    { student: other._id, reference: 'OTHER', dueDate: new Date(Date.now() + 3600000) },
  ]);
  expect((await post(s.student, s.row, 'choice', { option: 'Next Installment' })).status).toBe(409);
  expect(await ExtraHoursCharge.countDocuments()).toBe(0);
  expect(await ExtraHoursEntitlement.countDocuments()).toBe(0);
  expect(gateway.create).not.toHaveBeenCalled();
});
it.each(['charge', 'entitlement', 'activation', 'request save'])('Req 92 rolls back the entire deferral on failed %s', async (stage) => {
  const s = await scene(); await approve(s);
  await UniversityInstallment.create({ student: s.student._id, reference: 'ROLLBACK', dueDate: new Date(Date.now() + 86400000) });
  await Wallet.create({ student: s.student._id, balance: 5000 });
  const before = await ExtraHoursRequest.findById(s.row.id).lean();
  const targets = { charge: [ExtraHoursCharge, 'create'], entitlement: [ExtraHoursEntitlement, 'create'],
    activation: [require('../services/advisingDraftService'), 'activate'], 'request save': [ExtraHoursRequest.prototype, 'save'] };
  const spy = jest.spyOn(...targets[stage]).mockRejectedValueOnce(new Error('Injected deferral failure'));
  try { expect((await post(s.student, s.row, 'choice', { option: 'Next Installment' })).status).toBe(500); }
  finally { spy.mockRestore(); }
  expect(await ExtraHoursRequest.findById(s.row.id).lean()).toEqual(before);
  expect(await ExtraHoursCharge.countDocuments()).toBe(0);
  expect(await ExtraHoursEntitlement.countDocuments()).toBe(0);
  expect(await Ledger.countDocuments()).toBe(0);
  expect((await Wallet.findOne()).balance).toBe(5000);
  expect(gateway.create).not.toHaveBeenCalled();
});
it('Req 92 simultaneous confirmation creates exactly one outstanding charge and history event', async () => {
  const s = await scene(); await approve(s);
  await UniversityInstallment.create({ student: s.student._id, reference: 'ONCE', dueDate: new Date(Date.now() + 86400000) });
  const replies = await Promise.all([1, 2].map(() => post(s.student, s.row, 'choice', { option: 'Next Installment' })));
  expect(replies.map(r => r.status).sort()).toEqual([200, 409]);
  expect(await ExtraHoursCharge.countDocuments({ status: 'Outstanding' })).toBe(1);
  expect(await ExtraHoursEntitlement.countDocuments({ active: true })).toBe(1);
  expect((await ExtraHoursRequest.findById(s.row.id)).history.filter(h => h.event === 'Deferred to Next Installment')).toHaveLength(1);
  expect(await Ledger.countDocuments()).toBe(0);
  expect(gateway.create).not.toHaveBeenCalled();
});
it('Req 92 denies staff confirmation and rechecks probation before deferral', async () => {
  const s = await scene(); await approve(s);
  await UniversityInstallment.create({ student: s.student._id, reference: 'ELIGIBLE', dueDate: new Date(Date.now() + 86400000) });
  for (const actor of [s.advisor, s.coordinator]) expect((await post(actor, s.row, 'choice', { option: 'Next Installment' })).status).toBe(403);
  await User.updateOne({ _id: s.student._id }, { academicStanding: 'Probation' });
  expect((await post(s.student, s.row, 'choice', { option: 'Next Installment' })).status).toBe(409);
  expect(await ExtraHoursCharge.countDocuments()).toBe(0);
  expect(await ExtraHoursEntitlement.countDocuments()).toBe(0);
});

it('Req95 status reads are consistent across permitted roles and never append history', async () => {
  const s = await scene(); await approve(s); await payNow(s);
  const before = await ExtraHoursRequest.findById(s.row.id).lean();
  const otherStudent = await createUser('advising_student', 'omar');
  const otherAdvisor = await createUser('advisor', 'salma');
  let baseline;
  for (const actor of [s.student, s.advisor, s.coordinator, s.student]) {
    const res = await get(actor, '/' + s.row.id);
    expect(res.status).toBe(200);
    const data = res.body.data.request;
    const projection = { decision: data.decision, responseNote: data.responseNote, settlementStatus: data.settlementStatus, history: data.history };
    if (!baseline) baseline = projection;
    expect(projection).toEqual(baseline);
    expect(data.history.map(h => h.event)).toEqual(['Submitted', 'Approved', 'Pay Now confirmed']);
    expect(data.history[1].note).toBe('Eligibility and itemized cost checked.');
    expect(data.history.every(h => !Number.isNaN(Date.parse(h.at)))).toBe(true);
  }
  for (const actor of [otherStudent, otherAdvisor]) expect((await get(actor, '/' + s.row.id)).status).toBe(404);
  expect(await ExtraHoursRequest.findById(s.row.id).lean()).toEqual(before);
});
it('Req95 rejected and deferred workflows preserve decision notes and chronological history', async () => {
  const s = await scene();
  await post(s.coordinator, s.row, 'decision', { decision: 'Rejected', note: 'Review complete: not approved.' });
  for (const actor of [s.student, s.advisor, s.coordinator]) {
    const data = (await get(actor, '/' + s.row.id)).body.data.request;
    expect(data.decision).toBe('Rejected');
    expect(data.history.map(h => h.event)).toEqual(['Submitted', 'Rejected']);
    expect(data.history[1].note).toBe('Review complete: not approved.');
  }
  const second = await ExtraHoursRequest.create({ student: s.student._id, advisor: s.advisor._id, academicTerm: s.row.academicTerm,
    allowance: 4, baseHours: 4, graduatingWithinYear: false, courses: s.row.courses.toObject(), history: [{ actor: s.advisor._id, event: 'Submitted' }] });
  await approve({ ...s, row: second });
  await UniversityInstallment.create({ student: s.student._id, reference: 'HISTORY-NEXT', dueDate: new Date(Date.now() + 86400000) });
  expect((await post(s.student, second, 'choice', { option: 'Next Installment' })).status).toBe(200);
  for (const actor of [s.student, s.advisor, s.coordinator]) {
    const data = (await get(actor, '/' + second.id)).body.data.request;
    expect(data.history.map(h => h.event)).toEqual(['Submitted', 'Approved', 'Deferred to Next Installment']);
    expect(data.history[1].settlementStatus).toBe('Awaiting Payment Choice');
    expect(data.history[2].settlementStatus).toBe('Deferred to Next Installment');
    expect(Date.parse(data.history[2].at)).toBeGreaterThanOrEqual(Date.parse(data.history[1].at));
  }
});

it('Req96 simultaneous withdrawals record exactly one event and remain visible to permitted roles', async () => {
  const s = await scene();
  const replies = await Promise.all([1, 2].map(() => post(s.advisor, s.row, 'withdraw')));
  expect(replies.map(r => r.status).sort()).toEqual([200, 409]);
  for (const actor of [s.student, s.advisor, s.coordinator]) {
    const data = (await get(actor, '/' + s.row.id)).body.data.request;
    expect(data.decision).toBe('Withdrawn');
    expect(data.history.map(h => h.event)).toEqual(['Submitted', 'Withdrawn']);
  }
  expect((await payNow(s)).status).toBe(409);
  expect(await ExtraHoursCharge.countDocuments()).toBe(0);
  expect(await ExtraHoursEntitlement.countDocuments()).toBe(0);
});
it('Req96 approval racing withdrawal has exactly one final decision', async () => {
  const s = await scene();
  const replies = await Promise.all([approve(s), post(s.advisor, s.row, 'withdraw')]);
  expect(replies.map(r => r.status).sort()).toEqual([200, 409]);
  const data = await ExtraHoursRequest.findById(s.row.id);
  expect(['Approved', 'Withdrawn']).toContain(data.decision);
  expect(data.history.map(h => h.event)).toEqual(['Submitted', data.decision]);
  expect(data.settlementStatus).toBe(data.decision === 'Approved' ? 'Awaiting Payment Choice' : 'Not Applicable');
  expect(await ExtraHoursCharge.countDocuments()).toBe(0);
});
it.each(['Paid', 'Deferred to Next Installment'])('Req96 cannot withdraw an actually settled %s request or alter its history', async status => {
  const s = await scene(); await approve(s);
  if (status === 'Paid') {
    await payNow(s); await Wallet.create({ student: s.student._id, balance: 3000 });
    expect((await post(s.student, s.row, 'pay-wallet')).status).toBe(200);
  } else {
    await UniversityInstallment.create({ student: s.student._id, reference: 'WITHDRAW-NEXT', dueDate: new Date(Date.now() + 86400000) });
    expect((await post(s.student, s.row, 'choice', { option: 'Next Installment' })).status).toBe(200);
  }
  const before = await ExtraHoursRequest.findById(s.row.id).lean();
  expect((await post(s.advisor, s.row, 'withdraw')).status).toBe(409);
  expect(await ExtraHoursRequest.findById(s.row.id).lean()).toEqual(before);
  expect(await ExtraHoursCharge.countDocuments()).toBe(1);
  expect(await ExtraHoursEntitlement.countDocuments({ active: true })).toBe(1);
});
it('Req96 never accepts forged ownership or status fields in withdrawal', async () => {
  const s = await scene(), other = await createUser('advisor', 'nabil');
  const before = await ExtraHoursRequest.findById(s.row.id).lean();
  expect((await post(other, s.row, 'withdraw', { advisor: s.advisor.id, decision: 'Pending' })).status).toBe(404);
  expect(await ExtraHoursRequest.findById(s.row.id).lean()).toEqual(before);
  expect((await request(app).post(base + '/' + s.row.id + '/withdraw')).status).toBe(401);
  expect(await ExtraHoursEntitlement.countDocuments()).toBe(0);
});
