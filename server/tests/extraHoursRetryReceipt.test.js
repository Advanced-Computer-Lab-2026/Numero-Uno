// Req 93 (retry a failed or cancelled gateway payment) and Req 94 (view and download a payment
// receipt or deferred-payment confirmation).
const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');
setTestEnv();
jest.mock('../services/extraHoursGateway', () => ({ create: jest.fn(), retrieve: jest.fn(), expire: jest.fn() }));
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
const createUser = (role, name) => User.create({ fullName: name, role, email: `${name}@${role.includes('student') ? 'student.' : ''}guc.edu.eg`,
  password: 'Correct-Horse-1', academicStanding: 'Good Standing', studentId: role.includes('student') ? `TEST-${name}` : undefined });
async function scene() {
  const student = await createUser('advising_student', 'student');
  const advisor = await createUser('advisor', 'advisor');
  const coordinator = await createUser('coordinator', 'coordinator');
  const row = await ExtraHoursRequest.create({ student: student._id, advisor: advisor._id,
    academicTerm: new mongoose.Types.ObjectId(), allowance: 4, baseHours: 4, graduatingWithinYear: false,
    courses: [{ course: new mongoose.Types.ObjectId(), code: 'CSEN 202', name: 'Programming', hours: 1, repeated: true },
      { course: new mongoose.Types.ObjectId(), code: 'CSEN 301', name: 'Algorithms', hours: 2, repeated: false }],
    history: [{ actor: advisor._id, event: 'Submitted' }] });
  return { student, advisor, coordinator, row };
}
const auth = (user) => ({ Authorization: `Bearer ${signToken(user)}` });
const post = (user, row, action, body = {}) => request(app).post(`${base}/${row.id}/${action}`).set(auth(user)).send(body);
const get = (user, row, suffix) => request(app).get(`${base}/${row.id}/${suffix}`).set(auth(user));
const approve = (s) => post(s.coordinator, s.row, 'decision', { decision: 'Approved', note: 'Eligibility and itemized cost checked.' });
const payNow = (s) => post(s.student, s.row, 'choice', { option: 'Pay Now' });
const providerSession = (s, id, changes = {}) => ({ id, livemode: false, payment_status: 'unpaid', status: 'open',
  amount_total: 260000, currency: 'egp', metadata: { request: s.row.id, student: s.student.id }, payment_intent: null, ...changes });
const stored = (s) => ExtraHoursRequest.findById(s.row.id).select('+gatewaySession +gatewayAttempts');

// Brings the request to a provider-verified Failed or Cancelled gateway outcome (Req 91).
async function failedGateway(s, outcome = 'Failed') {
  await approve(s); await payNow(s);
  gateway.create.mockResolvedValueOnce({ id: 'cs_test_first', url: 'https://checkout.stripe.com/c/pay/first' });
  expect((await post(s.student, s.row, 'checkout')).status).toBe(200);
  gateway.retrieve.mockResolvedValueOnce(providerSession(s, 'cs_test_first', outcome === 'Cancelled' ? { status: 'expired' }
    : { payment_intent: { id: 'pi_declined', status: 'requires_payment_method', last_payment_error: { code: 'card_declined' } } }));
  const res = await post(s.student, s.row, 'confirm-gateway');
  expect(res.body.data.request.settlementStatus).toBe(outcome);
  jest.clearAllMocks();
}

beforeAll(connect);
beforeEach(async () => { await clear(); jest.clearAllMocks(); });
afterAll(async () => { await clear(); await disconnect(); });

describe('Req 93 retry a failed or cancelled gateway payment', () => {
  it('closes a failed open checkout, keeps the attempt for audit and opens a new checkout with a new idempotency key', async () => {
    const s = await scene(); await failedGateway(s, 'Failed');
    gateway.retrieve.mockResolvedValueOnce(providerSession(s, 'cs_test_first'));
    gateway.expire.mockResolvedValueOnce(providerSession(s, 'cs_test_first', { status: 'expired' }));
    gateway.create.mockResolvedValueOnce({ id: 'cs_test_second', url: 'https://checkout.stripe.com/c/pay/second' });
    const res = await post(s.student, s.row, 'retry-gateway');
    expect(res.status).toBe(200);
    expect(res.body.data.url).toBe('https://checkout.stripe.com/c/pay/second');
    expect(res.body.data.request).toMatchObject({ settlementStatus: 'Awaiting Payment', settlementOption: 'Pay Now', gatewayStarted: true });
    expect(gateway.expire).toHaveBeenCalledWith('cs_test_first');
    expect(gateway.create).toHaveBeenCalledTimes(1);
    expect(gateway.create.mock.calls[0][1]).toBe(1);
    const row = await stored(s);
    expect(row.gatewaySession).toBe('cs_test_second');
    expect(row.gatewayAttempts).toEqual([expect.objectContaining({ session: 'cs_test_first', outcome: 'Failed' })]);
    // The earlier Failed event stays in the history, followed by the retry.
    expect(row.history.map((h) => h.event).slice(-2)).toEqual(['Failed', 'Gateway payment retry']);
    expect(row.history.at(-1).settlementStatus).toBe('Awaiting Payment');
    expect(await ExtraHoursCharge.countDocuments()).toBe(0);
    expect(await ExtraHoursEntitlement.countDocuments()).toBe(0);
  });

  it('retries a cancelled (expired) checkout without calling expire, and the retried payment settles exactly once', async () => {
    const s = await scene(); await failedGateway(s, 'Cancelled');
    gateway.retrieve.mockResolvedValueOnce(providerSession(s, 'cs_test_first', { status: 'expired' }));
    gateway.create.mockResolvedValueOnce({ id: 'cs_test_second', url: 'https://checkout.stripe.com/c/pay/second' });
    expect((await post(s.student, s.row, 'retry-gateway')).status).toBe(200);
    expect(gateway.expire).not.toHaveBeenCalled();
    gateway.retrieve.mockResolvedValue(providerSession(s, 'cs_test_second', { status: 'complete', payment_status: 'paid', payment_intent: 'pi_retry_paid' }));
    const paid = await post(s.student, s.row, 'confirm-gateway');
    expect(paid.body.data.request).toMatchObject({ settlementStatus: 'Paid', activated: true, charge: { method: 'Gateway', reference: 'pi_retry_paid' } });
    expect(await ExtraHoursCharge.countDocuments()).toBe(1);
    expect(await Ledger.countDocuments()).toBe(0);
    expect((await post(s.student, s.row, 'retry-gateway')).status).toBe(409);
  });

  it('records the earlier payment instead of charging again when the provider reports the old checkout as paid', async () => {
    const s = await scene(); await failedGateway(s, 'Failed');
    const paid = providerSession(s, 'cs_test_first', { status: 'complete', payment_status: 'paid', payment_intent: 'pi_late_success' });
    gateway.retrieve.mockResolvedValue(paid);
    const res = await post(s.student, s.row, 'retry-gateway');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ recovered: true, url: null, request: { settlementStatus: 'Paid', charge: { reference: 'pi_late_success' } } });
    expect(gateway.create).not.toHaveBeenCalled();
    expect(gateway.expire).not.toHaveBeenCalled();
    expect(await ExtraHoursCharge.countDocuments()).toBe(1);
  });

  it('re-reads the old checkout when closing it fails and recovers a payment that completed meanwhile', async () => {
    const s = await scene(); await failedGateway(s, 'Failed');
    gateway.retrieve.mockResolvedValueOnce(providerSession(s, 'cs_test_first'))
      .mockResolvedValue(providerSession(s, 'cs_test_first', { status: 'complete', payment_status: 'paid', payment_intent: 'pi_raced' }));
    gateway.expire.mockRejectedValueOnce(new AppError(502, 'The sandbox gateway could not complete this operation.'));
    const res = await post(s.student, s.row, 'retry-gateway');
    expect(res.body.data.request).toMatchObject({ settlementStatus: 'Paid', charge: { reference: 'pi_raced' } });
    expect(gateway.create).not.toHaveBeenCalled();
  });

  it('refuses to open a new checkout while the old one could not be closed', async () => {
    const s = await scene(); await failedGateway(s, 'Failed');
    gateway.retrieve.mockResolvedValue(providerSession(s, 'cs_test_first'));
    gateway.expire.mockRejectedValueOnce(new AppError(502, 'The sandbox gateway could not be reached.'));
    const res = await post(s.student, s.row, 'retry-gateway');
    expect(res.status).toBe(502);
    expect(gateway.create).not.toHaveBeenCalled();
    const row = await stored(s);
    expect(row.settlementStatus).toBe('Failed');
    expect(row.gatewaySession).toBe('cs_test_first');
    expect(row.gatewayAttempts ?? []).toHaveLength(0);
  });

  it('keeps the request Awaiting Payment and reports the problem when the new checkout cannot be created', async () => {
    const s = await scene(); await failedGateway(s, 'Cancelled');
    gateway.retrieve.mockResolvedValueOnce(providerSession(s, 'cs_test_first', { status: 'expired' }));
    gateway.create.mockRejectedValueOnce(Object.assign(new AppError(503, 'The sandbox payment gateway is not configured.'), { checkoutDefinitelyNotCreated: true }));
    const res = await post(s.student, s.row, 'retry-gateway');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ url: null, checkoutError: 'The sandbox payment gateway is not configured.',
      request: { settlementStatus: 'Awaiting Payment', gatewayStarted: false } });
    // With no checkout open, the wallet can still settle the request once.
    await Wallet.create({ student: s.student._id, balance: 2600 });
    expect((await post(s.student, s.row, 'pay-wallet')).status).toBe(200);
    expect(await ExtraHoursCharge.countDocuments()).toBe(1);
  });

  it('lets only one of two simultaneous retries through', async () => {
    const s = await scene(); await failedGateway(s, 'Cancelled');
    gateway.retrieve.mockResolvedValue(providerSession(s, 'cs_test_first', { status: 'expired' }));
    gateway.create.mockResolvedValue({ id: 'cs_test_second', url: 'https://checkout.stripe.com/c/pay/second' });
    const replies = await Promise.all([post(s.student, s.row, 'retry-gateway'), post(s.student, s.row, 'retry-gateway')]);
    expect(replies.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(gateway.create).toHaveBeenCalledTimes(1);
    expect((await stored(s)).gatewayAttempts).toHaveLength(1);
  });

  it.each([
    ['awaiting a payment choice', async () => {}, 409],
    ['already awaiting payment', async (s) => payNow(s), 409],
    ['paid from the wallet', async (s) => { await payNow(s); await Wallet.create({ student: s.student._id, balance: 2600 }); await post(s.student, s.row, 'pay-wallet'); }, 409],
    ['deferred and then cancelled by the Coordinator', async (s) => {
      await UniversityInstallment.create({ student: s.student._id, reference: 'NEXT-1', dueDate: new Date(Date.now() + 864e5) });
      await post(s.student, s.row, 'choice', { option: 'Next Installment' });
      await ExtraHoursCharge.updateOne({}, { status: 'Cancelled' });
      await ExtraHoursRequest.updateOne({ _id: s.row._id }, { settlementStatus: 'Cancelled' });
    }, 409],
  ])('refuses a retry when the request is %s', async (_label, setup, status) => {
    const s = await scene(); await approve(s); await setup(s);
    const before = await stored(s);
    expect((await post(s.student, s.row, 'retry-gateway')).status).toBe(status);
    expect(gateway.create).not.toHaveBeenCalled();
    expect((await stored(s)).settlementStatus).toBe(before.settlementStatus);
  });

  it('denies other students, other roles and unauthenticated callers before any provider call', async () => {
    const s = await scene(); await failedGateway(s, 'Failed');
    const other = await createUser('advising_student', 'otherpayer');
    expect((await post(other, s.row, 'retry-gateway')).status).toBe(404);
    for (const actor of [s.advisor, s.coordinator, await createUser('administrator', 'admin'), await createUser('normal_student', 'normal')]) {
      expect((await post(actor, s.row, 'retry-gateway')).status).toBe(403);
    }
    expect((await request(app).post(`${base}/${s.row.id}/retry-gateway`)).status).toBe(401);
    expect(gateway.retrieve).not.toHaveBeenCalled();
    expect((await stored(s)).settlementStatus).toBe('Failed');
  });
});

describe('Req 93 additional retry boundaries', () => {
  it('keeps wallet locked after an ambiguous new-checkout timeout and never retries the old session', async () => {
    const s = await scene(); await failedGateway(s, 'Cancelled');
    gateway.retrieve.mockResolvedValueOnce(providerSession(s, 'cs_test_first', { status: 'expired' }));
    gateway.create.mockRejectedValueOnce(new AppError(502, 'Provider timed out.'));
    const res = await post(s.student, s.row, 'retry-gateway');
    expect(res.status).toBe(200);
    expect(res.body.data.checkoutError).toBe('Provider timed out.');
    expect((await stored(s)).gatewaySession).toBe('creating');
    await Wallet.create({ student: s.student._id, balance: 3000 });
    expect((await post(s.student, s.row, 'pay-wallet')).status).toBe(409);
    expect((await Wallet.findOne()).balance).toBe(3000);
    expect(await ExtraHoursCharge.countDocuments()).toBe(0);
    expect(await ExtraHoursEntitlement.countDocuments()).toBe(0);
    expect((await post(s.student, s.row, 'retry-gateway')).status).toBe(409);
    expect(gateway.create).toHaveBeenCalledTimes(1);
  });
  it('does not change the failed request when reading the old provider session fails', async () => {
    const s = await scene(); await failedGateway(s);
    const before = (await stored(s)).toObject();
    gateway.retrieve.mockRejectedValueOnce(new AppError(502, 'Provider unavailable.'));
    expect((await post(s.student, s.row, 'retry-gateway')).status).toBe(502);
    expect((await stored(s)).toObject()).toEqual(before);
    expect(gateway.create).not.toHaveBeenCalled();
    expect(gateway.expire).not.toHaveBeenCalled();
  });
  it('uses increasing attempt numbers across successive provider-confirmed cancellations', async () => {
    const s = await scene(); await failedGateway(s, 'Cancelled');
    gateway.retrieve.mockResolvedValueOnce(providerSession(s, 'cs_test_first', { status: 'expired' }));
    gateway.create.mockResolvedValueOnce({ id: 'cs_test_second', url: 'https://checkout.stripe.com/c/pay/second' });
    expect((await post(s.student, s.row, 'retry-gateway')).status).toBe(200);
    gateway.retrieve.mockResolvedValueOnce(providerSession(s, 'cs_test_second', { status: 'expired' }));
    expect((await post(s.student, s.row, 'confirm-gateway')).status).toBe(200);
    gateway.retrieve.mockResolvedValueOnce(providerSession(s, 'cs_test_second', { status: 'expired' }));
    gateway.create.mockResolvedValueOnce({ id: 'cs_test_third', url: 'https://checkout.stripe.com/c/pay/third' });
    expect((await post(s.student, s.row, 'retry-gateway')).status).toBe(200);
    expect(gateway.create.mock.calls.map(c => c[1])).toEqual([1, 2]);
    expect((await stored(s)).gatewayAttempts.map(a => a.session)).toEqual(['cs_test_first', 'cs_test_second']);
    expect(await ExtraHoursCharge.countDocuments()).toBe(0);
    expect(await ExtraHoursEntitlement.countDocuments()).toBe(0);
  });
});

describe('Req 94 payment receipts and deferred-payment confirmations', () => {
  it('returns a paid wallet receipt with payment method and transaction reference', async () => {
    const s = await scene(); await approve(s); await payNow(s);
    await Wallet.create({ student: s.student._id, balance: 3000 });
    await post(s.student, s.row, 'pay-wallet');
    const charge = await ExtraHoursCharge.findOne();
    const res = await get(s.student, s.row, 'receipt');
    expect(res.status).toBe(200);
    expect(res.body.data.receipt).toMatchObject({ kind: 'payment_receipt', title: 'Payment receipt', status: 'Paid',
      paymentMethod: 'Wallet', transactionReference: charge.reference, amountPaid: 2600, currency: 'EGP',
      student: { studentId: 'TEST-student' }, requestedHours: 3 });
    expect(res.body.data.receipt.courses).toHaveLength(2);
    expect(res.body.data.receipt).not.toHaveProperty('amountDue');
  });

  it('returns a gateway receipt with the provider transaction reference', async () => {
    const s = await scene(); await approve(s); await payNow(s);
    gateway.create.mockResolvedValue({ id: 'cs_test_paid', url: 'https://checkout.stripe.com/c/pay/paid' });
    await post(s.student, s.row, 'checkout');
    gateway.retrieve.mockResolvedValue(providerSession(s, 'cs_test_paid', { status: 'complete', payment_status: 'paid', payment_intent: 'pi_receipt' }));
    await post(s.student, s.row, 'confirm-gateway');
    const { receipt } = (await get(s.student, s.row, 'receipt')).body.data;
    expect(receipt).toMatchObject({ kind: 'payment_receipt', paymentMethod: 'Third-party payment gateway (sandbox)', transactionReference: 'pi_receipt' });
  });

  it('returns a deferred-payment confirmation with installment, amount due and date, never labelled as paid', async () => {
    const s = await scene(); await approve(s);
    await UniversityInstallment.create({ student: s.student._id, reference: 'NEXT-2027-1', dueDate: new Date(Date.now() + 30 * 864e5) });
    await post(s.student, s.row, 'choice', { option: 'Next Installment' });
    const { receipt } = (await get(s.student, s.row, 'receipt')).body.data;
    expect(receipt).toMatchObject({ kind: 'deferred_payment_confirmation', title: 'Deferred-payment confirmation', status: 'Outstanding',
      amountDue: 2600, deferredAmount: 2600, installment: { reference: 'NEXT-2027-1' } });
    expect(receipt.confirmationDate).toBeTruthy();
    expect(receipt.notice).toMatch(/not a payment receipt/i);
    expect(receipt).not.toHaveProperty('paymentMethod');
    expect(receipt).not.toHaveProperty('transactionReference');
    expect(JSON.stringify(receipt)).not.toMatch(/"Paid"|paid receipt/);
  });

  it('marks a refunded payment and a cancelled deferral on their documents', async () => {
    const s = await scene(); await approve(s); await payNow(s);
    await Wallet.create({ student: s.student._id, balance: 2600 });
    await post(s.student, s.row, 'pay-wallet');
    await ExtraHoursCharge.updateOne({}, { status: 'Refunded', reversedAt: new Date() });
    expect((await get(s.student, s.row, 'receipt')).body.data.receipt).toMatchObject({ kind: 'payment_receipt', status: 'Refunded', notice: expect.stringMatching(/refunded/) });
    await ExtraHoursCharge.updateOne({}, { method: 'Next Installment', status: 'Cancelled' });
    expect((await get(s.student, s.row, 'receipt')).body.data.receipt).toMatchObject({ kind: 'deferred_payment_confirmation', status: 'Cancelled', amountDue: 0 });
  });

  it('downloads the receipt and the confirmation as PDF attachments', async () => {
    const s = await scene(); await approve(s);
    await UniversityInstallment.create({ student: s.student._id, reference: 'NEXT-PDF', dueDate: new Date(Date.now() + 864e5) });
    await post(s.student, s.row, 'choice', { option: 'Next Installment' });
    const res = await get(s.student, s.row, 'receipt/pdf').buffer(true).parse((r, cb) => {
      const chunks = []; r.on('data', (c) => chunks.push(c)); r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="deferred-payment-confirmation-DEF-[A-Za-z0-9-]+\.pdf"$/);
    expect(res.body.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('refuses a receipt before the request is paid or deferred, including after a failed gateway payment', async () => {
    const s = await scene();
    expect((await get(s.student, s.row, 'receipt')).status).toBe(409);
    await failedGateway(s, 'Failed');
    expect((await get(s.student, s.row, 'receipt')).status).toBe(409);
    expect((await get(s.student, s.row, 'receipt/pdf')).status).toBe(409);
  });

  it('lets only the owning Advising Student view or download the document', async () => {
    const s = await scene(); await approve(s); await payNow(s);
    await Wallet.create({ student: s.student._id, balance: 2600 });
    await post(s.student, s.row, 'pay-wallet');
    const other = await createUser('advising_student', 'stranger');
    for (const suffix of ['receipt', 'receipt/pdf']) {
      expect((await get(other, s.row, suffix)).status).toBe(404);
      for (const actor of [s.advisor, s.coordinator, await createUser('administrator', `admin${suffix.length}`)]) {
        expect((await get(actor, s.row, suffix)).status).toBe(403);
      }
      expect((await request(app).get(`${base}/${s.row.id}/${suffix}`)).status).toBe(401);
    }
    expect((await request(app).get(`${base}/not-an-id/receipt`).set(auth(s.student))).status).toBe(404);
  });
});
