// Req 97-102: extra-hours financial records (student history, staff list/search/filter/details) and
// refunds/cancellations.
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

const auth = (user) => ({ Authorization: `Bearer ${signToken(user)}` });
const get = (user, url) => request(app).get(url).set(auth(user));
const post = (user, url, body = {}) => request(app).post(url).set(auth(user)).send(body);
const records = (user, query = '') => get(user, `/api/extra-hours-finance/records${query}`);
const createUser = (role, name) => User.create({ fullName: name, role, email: `${name}@${role.includes('student') ? 'student.' : ''}guc.edu.eg`,
  password: 'Correct-Horse-1', academicStanding: 'Good Standing', studentId: role.includes('student') ? `58-${name}` : undefined });

let staff;
async function makeStaff() {
  const [advisor, coordinator, admin] = await Promise.all([createUser('advisor', 'advisor'), createUser('coordinator', 'coordinator'), createUser('administrator', 'admin')]);
  staff = { advisor, coordinator, admin };
}
// An approved request for a new student, settled with `method` ('Wallet', 'Gateway' or 'Next Installment').
async function settled(name, method, code = 'CSEN 202') {
  const student = await createUser('advising_student', name);
  const row = await ExtraHoursRequest.create({ student: student._id, advisor: staff.advisor._id, academicTerm: new mongoose.Types.ObjectId(),
    allowance: 4, baseHours: 4, graduatingWithinYear: false,
    courses: [{ course: new mongoose.Types.ObjectId(), code, name: 'Programming', hours: 1, repeated: true }],
    history: [{ actor: staff.advisor._id, event: 'Submitted' }] });
  expect((await post(staff.coordinator, `/api/extra-hours/${row.id}/decision`, { decision: 'Approved', note: 'Checked.' })).status).toBe(200);
  if (method === 'Next Installment') {
    await UniversityInstallment.create({ student: student._id, reference: `INST-${name}`, dueDate: new Date(Date.now() + 30 * 864e5), baseAmount: 10000 });
    expect((await post(student, `/api/extra-hours/${row.id}/choice`, { option: 'Next Installment' })).status).toBe(200);
  } else {
    await post(student, `/api/extra-hours/${row.id}/choice`, { option: 'Pay Now' });
    if (method === 'Wallet') {
      await Wallet.create({ student: student._id, balance: 5000 });
      expect((await post(student, `/api/extra-hours/${row.id}/pay-wallet`)).status).toBe(200);
    } else {
      gateway.create.mockResolvedValueOnce({ id: `cs_test_${name}`, url: 'https://checkout.stripe.com/c/pay/x' });
      await post(student, `/api/extra-hours/${row.id}/checkout`);
      gateway.retrieve.mockResolvedValueOnce({ id: `cs_test_${name}`, livemode: false, payment_status: 'paid', status: 'complete',
        amount_total: 100000, currency: 'egp', metadata: { request: row.id, student: student.id }, payment_intent: `pi_${name}` });
      expect((await post(student, `/api/extra-hours/${row.id}/confirm-gateway`)).status).toBe(200);
    }
  }
  return { student, row, charge: await ExtraHoursCharge.findOne({ request: row._id }) };
}
const reverse = (user, row, reason = 'Course cancelled after review.') => post(user, `/api/extra-hours-finance/${row.id}/reverse`, { reason });

beforeAll(connect);
beforeEach(async () => { await clear(); jest.clearAllMocks(); await makeStaff(); });
afterAll(async () => { await clear(); await disconnect(); });

describe('Req 97 the student sees their own payment and deferred-charge history', () => {
  it('lists only the signed-in student\'s records with settlement option and status, newest first', async () => {
    const mine = await settled('alice', 'Wallet', 'CSEN 202');
    await settled('bob', 'Next Installment', 'CSEN 999');
    // A second, later record for alice: a deferral.
    const row2 = await ExtraHoursRequest.create({ student: mine.student._id, advisor: staff.advisor._id, academicTerm: new mongoose.Types.ObjectId(),
      allowance: 4, baseHours: 4, graduatingWithinYear: false, courses: [{ course: new mongoose.Types.ObjectId(), code: 'MATH 101', name: 'Math', hours: 1, repeated: false }],
      history: [{ actor: staff.advisor._id, event: 'Submitted' }] });
    await post(staff.coordinator, `/api/extra-hours/${row2.id}/decision`, { decision: 'Approved', note: 'Checked.' });
    await UniversityInstallment.create({ student: mine.student._id, reference: 'INST-alice', dueDate: new Date(Date.now() + 864e5) });
    await post(mine.student, `/api/extra-hours/${row2.id}/choice`, { option: 'Next Installment' });

    const res = await get(mine.student, '/api/extra-hours/payments/mine');
    expect(res.status).toBe(200);
    expect(res.body.data.records.map((r) => [r.request.courses, r.settlementOption, r.status, r.referenceType])).toEqual([
      ['MATH 101', 'Next Installment', 'Outstanding', 'Deferred-charge reference'],
      ['CSEN 202', 'Pay Now', 'Paid', 'Transaction reference'],
    ]);
    expect(res.body.data.records[0].installment).toMatchObject({ reference: 'INST-alice' });
    expect(JSON.stringify(res.body.data.records)).not.toMatch(/CSEN 999|58-bob/);
    // The same history comes with the student's extra-hours list.
    expect((await get(mine.student, '/api/extra-hours')).body.data.paymentHistory).toHaveLength(2);
  });

  it('shows a refund as the record\'s new status and returns an empty list for a student with no records', async () => {
    const { student, row } = await settled('carol', 'Wallet');
    await reverse(staff.coordinator, row);
    expect((await get(student, '/api/extra-hours/payments/mine')).body.data.records[0]).toMatchObject({ status: 'Refunded', settlementOption: 'Pay Now' });
    const fresh = await createUser('advising_student', 'dave');
    expect((await get(fresh, '/api/extra-hours/payments/mine')).body.data.records).toEqual([]);
  });

  it('is only for Advising Students', async () => {
    for (const user of [staff.advisor, staff.coordinator, staff.admin, await createUser('normal_student', 'normal')]) {
      expect((await get(user, '/api/extra-hours/payments/mine')).status).toBe(403);
    }
    expect((await request(app).get('/api/extra-hours/payments/mine')).status).toBe(401);
  });
});

describe('Req 98 Coordinator / Administrator list of financial records', () => {
  it('shows each record\'s student, request, amount, settlement option, reference, date and status to both roles', async () => {
    const wallet = await settled('alice', 'Wallet');
    const gatewayPaid = await settled('bob', 'Gateway');
    const deferred = await settled('carol', 'Next Installment');
    for (const user of [staff.coordinator, staff.admin]) {
      const res = await records(user);
      expect(res.status).toBe(200);
      expect(res.body.data.total).toBe(3);
      expect(res.body.data.records.map((r) => r.id)).toEqual([deferred.charge.id, gatewayPaid.charge.id, wallet.charge.id]);
      expect(res.body.data.records[0]).toMatchObject({ student: { studentId: '58-carol', fullName: 'carol' }, request: { id: deferred.row.id, courses: 'CSEN 202' },
        amount: 1000, settlementOption: 'Next Installment', referenceType: 'Deferred-charge reference', reference: deferred.charge.reference, status: 'Outstanding',
        installment: { reference: 'INST-carol' } });
      expect(res.body.data.records[1]).toMatchObject({ settlementOption: 'Pay Now', method: 'Gateway', referenceType: 'Transaction reference', reference: 'pi_bob', status: 'Paid' });
      expect(new Date(res.body.data.records[2].date).getTime()).toBe(wallet.charge.createdAt.getTime());
    }
  });

  it('refuses other roles and unauthenticated callers', async () => {
    const { charge } = await settled('alice', 'Wallet');
    for (const user of [staff.advisor, (await User.findOne({ studentId: '58-alice' })), await createUser('normal_student', 'normal')]) {
      expect((await records(user)).status).toBe(403);
      expect((await get(user, `/api/extra-hours-finance/records/${charge.id}`)).status).toBe(403);
    }
    expect((await request(app).get('/api/extra-hours-finance/records')).status).toBe(401);
  });
});

describe('Req 99 & 100 search and filters', () => {
  let a; let b; let c;
  beforeEach(async () => {
    a = await settled('alice', 'Wallet'); b = await settled('bob', 'Gateway'); c = await settled('carol', 'Next Installment');
    // Spread the dates: alice in January, bob in February, carol stays today.
    await ExtraHoursCharge.collection.updateOne({ _id: a.charge._id }, { $set: { createdAt: new Date('2026-01-15T10:00:00Z') } });
    await ExtraHoursCharge.collection.updateOne({ _id: b.charge._id }, { $set: { createdAt: new Date('2026-02-15T10:00:00Z') } });
  });
  const ids = async (query, user = staff.coordinator) => {
    const res = await records(user, query); expect(res.status).toBe(200);
    return res.body.data.records.map((r) => r.student.studentId).sort();
  };

  it.each([
    ['part of a student ID in any case', () => '?search=58-ALI', ['58-alice']],
    ['an exact request ID', () => `?search=${b.row.id}`, ['58-bob']],
    ['a transaction reference', () => '?search=pi_bob', ['58-bob']],
    ['a deferred-charge reference', () => `?search=${c.charge.reference.toLowerCase()}`, ['58-carol']],
    ['text with regex characters, matched literally', () => '?search=.*', []],
    ['text that matches nothing', () => '?search=NOPE-123', []],
  ])('searches by %s', async (_label, query, expected) => {
    expect(await ids(query())).toEqual(expected);
  });

  it.each([
    ['settlement option Pay Now', '?settlementOption=Pay%20Now', ['58-alice', '58-bob']],
    ['settlement option Next Installment', '?settlementOption=Next%20Installment', ['58-carol']],
    ['status Paid', '?status=Paid', ['58-alice', '58-bob']],
    ['a date range', '?from=2026-01-01&to=2026-01-31', ['58-alice']],
    ['a start date only', '?from=2026-02-01', ['58-bob', '58-carol']],
    ['an end date only (whole day included)', '?to=2026-02-15', ['58-alice', '58-bob']],
    ['option, status and date combined', '?settlementOption=Pay%20Now&status=Paid&from=2026-02-01', ['58-bob']],
    ['search and filter combined', '?search=58-&status=Outstanding', ['58-carol']],
    ['empty values, which are ignored', '?search=&status=&settlementOption=&from=&to=', ['58-alice', '58-bob', '58-carol']],
  ])('filters by %s', async (_label, query, expected) => {
    expect(await ids(query)).toEqual(expected);
  });

  it('filters by the new status after a refund', async () => {
    await reverse(staff.admin, a.row);
    expect(await ids('?status=Refunded', staff.admin)).toEqual(['58-alice']);
    expect(await ids('?status=Paid')).toEqual(['58-bob']);
  });

  it.each([
    ['?status=Unknown', /Status must be/], ['?settlementOption=Wallet', /Settlement option/],
    ['?from=not-a-date', /"from" date/], ['?from=2026-03-01&to=2026-02-01', /must not be after/],
    [`?search=${'x'.repeat(101)}`, /100 characters/],
  ])('refuses the invalid query %s', async (query, message) => {
    const res = await records(staff.coordinator, query);
    expect(res.status).toBe(400); expect(res.body.error).toMatch(message);
  });
});

describe('Req 101 record details', () => {
  it('opens a listed record with its request, history and available action', async () => {
    const { row, charge } = await settled('alice', 'Wallet');
    const listed = (await records(staff.admin, '?search=58-alice')).body.data.records[0];
    const res = await get(staff.admin, `/api/extra-hours-finance/records/${listed.id}`);
    expect(res.status).toBe(200);
    expect(res.body.data.record).toMatchObject({ id: charge.id, reference: charge.reference, status: 'Paid', reverseAction: 'refund', reversal: null,
      request: { id: row.id, decision: 'Approved', settlementStatus: 'Paid', courses: [{ code: 'CSEN 202' }] } });
    expect(res.body.data.record.request.history.map((h) => h.event)).toEqual(['Submitted', 'Approved', 'Pay Now confirmed', 'Paid']);
  });

  it('offers cancellation (not refund) for an unpaid deferred charge', async () => {
    const { charge } = await settled('carol', 'Next Installment');
    expect((await get(staff.coordinator, `/api/extra-hours-finance/records/${charge.id}`)).body.data.record).toMatchObject({ reverseAction: 'cancel', reverseBlockedReason: null });
  });

  it('returns 404 for an unknown or malformed record ID', async () => {
    expect((await get(staff.coordinator, `/api/extra-hours-finance/records/${new mongoose.Types.ObjectId()}`)).status).toBe(404);
    expect((await get(staff.coordinator, '/api/extra-hours-finance/records/not-an-id')).status).toBe(404);
  });
});

describe('Req 102 refund a paid charge or cancel an unpaid deferred charge', () => {
  it('refunds a paid wallet charge exactly once, keeps the record and its history, and revokes the extra hours', async () => {
    const { student, row, charge } = await settled('alice', 'Wallet');
    expect((await Wallet.findOne({ student: student._id })).balance).toBe(4000);
    expect((await reverse(staff.coordinator, row, '  ')).status).toBe(400);
    const replies = await Promise.all([reverse(staff.coordinator, row), reverse(staff.admin, row)]);
    expect(replies.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await reverse(staff.coordinator, row)).status).toBe(409);
    expect((await Wallet.findOne({ student: student._id })).balance).toBe(5000);
    expect(await Ledger.countDocuments({ student: student._id, type: 'refund_credit' })).toBe(1);
    expect((await ExtraHoursEntitlement.findOne({ request: row._id })).active).toBe(false);
    const detail = (await get(staff.coordinator, `/api/extra-hours-finance/records/${charge.id}`)).body.data.record;
    expect(detail).toMatchObject({ status: 'Refunded', reverseAction: null, reversal: { reason: 'Course cancelled after review.',
      walletCredit: { amount: 1000, balanceAfter: 5000 } } });
    expect(['coordinator', 'admin']).toContain(detail.reversal.by.fullName);
    expect(detail.request.history.map((h) => h.event)).toEqual(['Submitted', 'Approved', 'Pay Now confirmed', 'Paid', 'Refunded']);
    expect(await ExtraHoursCharge.countDocuments()).toBe(1);
  });

  it('refunds a gateway payment to the wallet', async () => {
    const { student, row } = await settled('bob', 'Gateway');
    expect((await reverse(staff.admin, row)).status).toBe(200);
    expect((await Wallet.findOne({ student: student._id })).balance).toBe(1000);
    expect((await ExtraHoursCharge.findOne()).status).toBe('Refunded');
  });

  it('cancels an unpaid deferred charge without crediting the wallet and removes it from the installment', async () => {
    const { student, row, charge } = await settled('carol', 'Next Installment');
    expect((await get(student, '/api/extra-hours/installments/next')).body.data.installment.totalAmountDue).toBe(11000);
    expect((await reverse(staff.admin, row)).status).toBe(200);
    expect(await Wallet.countDocuments({ student: student._id })).toBe(0);
    expect(await Ledger.countDocuments()).toBe(0);
    expect((await get(student, '/api/extra-hours/installments/next')).body.data.installment.totalAmountDue).toBe(10000);
    expect((await ExtraHoursEntitlement.findOne({ request: row._id })).active).toBe(false);
    const detail = (await get(staff.admin, `/api/extra-hours-finance/records/${charge.id}`)).body.data.record;
    expect(detail).toMatchObject({ status: 'Cancelled', reversal: { walletCredit: null }, reverseAction: null });
    expect((await reverse(staff.admin, row)).status).toBe(409);
  });

  it('refuses to cancel a deferred charge whose installment is already paid', async () => {
    const { row, charge } = await settled('carol', 'Next Installment');
    await UniversityInstallment.updateOne({ _id: charge.installment }, { paid: true });
    const detail = (await get(staff.coordinator, `/api/extra-hours-finance/records/${charge.id}`)).body.data.record;
    expect(detail).toMatchObject({ reverseAction: null, reverseBlockedReason: expect.stringMatching(/already been paid/) });
    const res = await reverse(staff.coordinator, row);
    expect(res.status).toBe(409); expect(res.body.error).toMatch(/already been paid/);
    expect((await ExtraHoursCharge.findById(charge.id)).status).toBe('Outstanding');
    expect((await ExtraHoursEntitlement.findOne({ request: row._id })).active).toBe(true);
  });

  it('never credits the wallet twice even if a refund credit already exists for the request', async () => {
    const { student, row } = await settled('alice', 'Wallet');
    await Ledger.create({ student: student._id, type: 'refund_credit', amount: 1000, balanceAfter: 5000, reference: { kind: 'extra_hours_request', id: row.id } });
    expect((await reverse(staff.coordinator, row)).status).toBe(409);
    expect((await Wallet.findOne({ student: student._id })).balance).toBe(4000);
    expect((await ExtraHoursCharge.findOne()).status).toBe('Paid');
  });

  it('refuses requests with no settled charge and other roles', async () => {
    const { row } = await settled('alice', 'Wallet');
    const student = await User.findOne({ studentId: '58-alice' });
    for (const user of [staff.advisor, student]) expect((await reverse(user, row)).status).toBe(403);
    const pending = await ExtraHoursRequest.create({ student: student._id, advisor: staff.advisor._id, academicTerm: new mongoose.Types.ObjectId(),
      allowance: 4, baseHours: 4, graduatingWithinYear: false, courses: [{ course: new mongoose.Types.ObjectId(), code: 'X 1', name: 'X', hours: 1, repeated: false }] });
    expect((await reverse(staff.coordinator, pending)).status).toBe(409);
  });
});

describe('Req 127 export the filtered financial records as CSV', () => {
  const { parseCsv } = require('../utils/csv');
  const { EXPORT_HEADER } = require('../services/extraHoursFinanceService');
  const exportCsv = (user, query = '') => get(user, `/api/extra-hours-finance/records/export${query}`);
  const rowsOf = (res) => parseCsv(res.text).map((r) => r.cells);
  let a; let b; let c;
  beforeEach(async () => {
    a = await settled('alice', 'Wallet'); b = await settled('bob', 'Gateway'); c = await settled('carol', 'Next Installment');
    await ExtraHoursCharge.collection.updateOne({ _id: a.charge._id }, { $set: { createdAt: new Date('2026-01-15T10:05:00Z') } });
    await ExtraHoursCharge.collection.updateOne({ _id: b.charge._id }, { $set: { createdAt: new Date('2026-02-15T10:00:00Z') } });
  });

  it('exports every record with the list columns, in the list order, for both roles', async () => {
    for (const user of [staff.coordinator, staff.admin]) {
      const res = await exportCsv(user);
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/^text\/csv/);
      expect(res.headers['content-disposition']).toMatch(/^attachment; filename="extra-hours-financial-records-\d{4}-\d{2}-\d{2}\.csv"$/);
      expect(res.headers['x-record-count']).toBe('3');
      expect(res.text.startsWith('﻿')).toBe(true);
      const [header, ...rows] = rowsOf(res);
      expect(header).toEqual(EXPORT_HEADER);
      // Same order as the list: newest first.
      const listed = (await records(user)).body.data.records.map((r) => r.reference);
      expect(rows.map((r) => r[8])).toEqual(listed);
      expect(rows[2]).toEqual(['58-alice', 'alice', a.row.id, 'CSEN 202', '1000.00', 'Pay Now', 'Wallet', 'Transaction reference',
        a.charge.reference, '2026-01-15 10:05', 'Paid', '', '']);
      expect(rows[0]).toEqual(expect.arrayContaining(['58-carol', 'Next Installment', 'Deferred-charge reference', c.charge.reference, 'Outstanding', 'INST-carol']));
      expect(rows[1]).toEqual(expect.arrayContaining(['58-bob', 'Third-party payment gateway (sandbox)', 'pi_bob']));
    }
  });

  it.each([
    ['a search', '?search=pi_bob', ['58-bob']],
    ['a deferred-charge reference search', () => `?search=${c.charge.reference}`, ['58-carol']],
    ['search plus settlement option, status and dates', '?search=58-&settlementOption=Pay%20Now&status=Paid&from=2026-01-01&to=2026-01-31', ['58-alice']],
    ['a date range only', '?from=2026-02-01&to=2026-02-28', ['58-bob']],
  ])('exports exactly what the list shows for %s', async (_label, q, expected) => {
    const query = typeof q === 'function' ? q() : q;
    const exported = rowsOf(await exportCsv(staff.coordinator, query)).slice(1).map((r) => r[0]);
    const listed = (await records(staff.coordinator, query)).body.data.records.map((r) => r.student.studentId);
    expect(exported).toEqual(listed);
    expect(exported).toEqual(expected);
  });

  it('exports all matches, beyond the 200 records the list shows', async () => {
    const extra = Array.from({ length: 205 }, (_, i) => ({ request: new mongoose.Types.ObjectId(), student: a.student._id, amount: 800,
      method: 'Wallet', status: 'Paid', reference: `PAY-BULK-${i}` }));
    await ExtraHoursCharge.insertMany(extra);
    const listed = (await records(staff.coordinator, '?search=PAY-BULK')).body.data;
    expect(listed.records).toHaveLength(200); expect(listed.total).toBe(205);
    const res = await exportCsv(staff.coordinator, '?search=PAY-BULK');
    expect(res.headers['x-record-count']).toBe('205');
    expect(rowsOf(res)).toHaveLength(206);
  });

  it('returns only the header for no matches', async () => {
    const res = await exportCsv(staff.admin, '?search=NOTHING-MATCHES');
    expect(res.status).toBe(200);
    expect(res.headers['x-record-count']).toBe('0');
    expect(rowsOf(res)).toEqual([EXPORT_HEADER]);
  });

  it('neutralises formula-like values and quotes commas', async () => {
    await User.updateOne({ _id: a.student._id }, { fullName: '=HYPERLINK("http://evil","x"), Jr' });
    const res = await exportCsv(staff.coordinator, '?search=58-alice');
    expect(res.text).toContain('"\'=HYPERLINK(""http://evil"",""x""), Jr"');
    expect(rowsOf(res)[1][1]).toBe('\'=HYPERLINK("http://evil","x"), Jr');
  });

  it('uses the same validation as the list and the same role checks', async () => {
    const bad = await exportCsv(staff.coordinator, '?status=Unknown');
    expect(bad.status).toBe(400); expect(bad.body.error).toMatch(/Status must be/);
    for (const user of [staff.advisor, a.student, await createUser('normal_student', 'normal')]) {
      expect((await exportCsv(user)).status).toBe(403);
    }
    expect((await request(app).get('/api/extra-hours-finance/records/export')).status).toBe(401);
  });
});
