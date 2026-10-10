const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv(); // must run before the app/services read process.env

const request = require('supertest');
const app = require('../app');
const User = require('../models/User');
const Wallet = require('../models/Wallet');
const WalletTransaction = require('../models/WalletTransaction');
const walletService = require('../services/walletService');
const { ROLES } = require('../constants/roles');
const { signToken } = require('../services/tokenService');

const { TRANSACTION_TYPES, REFERENCE_KINDS } = WalletTransaction;

const createStudent = (overrides = {}) =>
  User.create({
    fullName: 'Test Student',
    email: 'stu1@student.guc.edu.eg',
    password: 'Correct-Horse-1',
    role: ROLES.ADVISING_STUDENT,
    studentId: '58-1001',
    major: 'CS',
    currentSemester: 5,
    ...overrides,
  });

const createOtherStudent = (overrides = {}) =>
  createStudent({ fullName: 'Other Student', email: 'other@student.guc.edu.eg', studentId: '58-2002', ...overrides });

const staff = (role, email) =>
  createStudent({
    fullName: 'Staff Member',
    email,
    role,
    studentId: undefined,
    major: undefined,
    currentSemester: undefined,
  });

const refund = (id) => ({ reference: { kind: REFERENCE_KINDS.EXTRA_HOURS_REQUEST, id }, description: 'Refund' });
const payment = (id) => ({ reference: { kind: REFERENCE_KINDS.PAYMENT, id }, description: 'Payment' });

const getWallet = (token, path = '/api/wallet') => {
  const req = request(app).get(path);
  return token ? req.set('Authorization', `Bearer ${token}`) : req;
};

beforeAll(connect);
beforeEach(clear);
afterAll(async () => {
  await clear();
  await disconnect();
});

describe('GET /api/wallet', () => {
  it('returns a zero balance and an empty history for a student with no wallet yet', async () => {
    const me = await createStudent();

    const res = await getWallet(signToken(me));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: { balance: 0, currency: 'EGP', transactions: [] } });
  });

  it('returns the balance and the history newest first, each with amount, date, reference and resulting balance', async () => {
    const me = await createStudent();
    await walletService.creditRefund(me._id, 1500, refund('EHR-1001'));
    await walletService.debitPayment(me._id, 600, payment('PAY-2001'));
    await walletService.creditRefund(me._id, 250.5, refund('EHR-1002'));

    const res = await getWallet(signToken(me));

    expect(res.status).toBe(200);
    expect(res.body.data.balance).toBe(1150.5);
    const rows = res.body.data.transactions;
    expect(rows.map((t) => [t.type, t.amount, t.balanceAfter, t.reference.id])).toEqual([
      [TRANSACTION_TYPES.REFUND_CREDIT, 250.5, 1150.5, 'EHR-1002'],
      [TRANSACTION_TYPES.PAYMENT_DEBIT, 600, 900, 'PAY-2001'],
      [TRANSACTION_TYPES.REFUND_CREDIT, 1500, 1500, 'EHR-1001'],
    ]);
    rows.forEach((t) => {
      expect(Object.keys(t).sort()).toEqual(['amount', 'balanceAfter', 'createdAt', 'description', 'id', 'reference', 'type']);
      expect(Number.isNaN(Date.parse(t.createdAt))).toBe(false);
    });
    expect(rows[1].reference).toEqual({ kind: REFERENCE_KINDS.PAYMENT, id: 'PAY-2001' });
    expect(JSON.stringify(res.body)).not.toContain('student');
  });

  it('only ever shows the caller\'s own wallet, ignoring ids in the query, body or headers', async () => {
    const me = await createStudent();
    const other = await createOtherStudent();
    await walletService.creditRefund(me._id, 100, refund('EHR-MINE'));
    await walletService.creditRefund(other._id, 999, refund('EHR-SECRET'));

    const res = await getWallet(signToken(me), `/api/wallet?studentId=${other.id}&student=${other.id}`)
      .send({ student: other.id })
      .set('X-User-Id', other.id);

    expect(res.status).toBe(200);
    expect(res.body.data.balance).toBe(100);
    expect(res.body.data.transactions).toHaveLength(1);
    expect(JSON.stringify(res.body)).not.toContain('SECRET');
  });

  it.each([
    [ROLES.NORMAL_STUDENT, 'normal@student.guc.edu.eg'],
    [ROLES.ADVISOR, 'advisor@guc.edu.eg'],
    [ROLES.COORDINATOR, 'coord@guc.edu.eg'],
    [ROLES.ADMINISTRATOR, 'admin@guc.edu.eg'],
  ])('returns 403 for a %s', async (role, email) => {
    const user =
      role === ROLES.NORMAL_STUDENT ? await createStudent({ role, email, studentId: '58-3003' }) : await staff(role, email);

    const res = await getWallet(signToken(user));

    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
    expect(res.body.data).toBeUndefined();
  });

  it('returns 401 without a token, with a garbage token, and for a deactivated account', async () => {
    const me = await createStudent();
    const token = signToken(me);

    expect((await getWallet()).status).toBe(401);
    expect((await getWallet('not.a.jwt')).status).toBe(401);

    await User.updateOne({ _id: me._id }, { isActive: false });
    const res = await getWallet(token);
    expect(res.status).toBe(401);
    expect(res.body.data).toBeUndefined();
  });
});

describe('walletService credit and debit', () => {
  it('keeps the balance exact to two decimals', async () => {
    const me = await createStudent();
    await walletService.creditRefund(me._id, 0.1, refund('A'));
    const t = await walletService.creditRefund(me._id, 0.2, refund('B'));

    expect(t.balanceAfter).toBe(0.3);
    expect((await Wallet.findOne({ student: me._id })).balance).toBe(0.3);
  });

  it('refuses a debit larger than the balance and records nothing', async () => {
    const me = await createStudent();
    await walletService.creditRefund(me._id, 100, refund('A'));

    await expect(walletService.debitPayment(me._id, 100.01, payment('P'))).rejects.toThrow(/insufficient/i);

    expect((await Wallet.findOne({ student: me._id })).balance).toBe(100);
    expect(await WalletTransaction.countDocuments({ student: me._id })).toBe(1);
  });

  it('allows a debit of exactly the balance', async () => {
    const me = await createStudent();
    await walletService.creditRefund(me._id, 100, refund('A'));

    const t = await walletService.debitPayment(me._id, 100, payment('P'));

    expect(t.balanceAfter).toBe(0);
  });

  it.each([0, -5, 'abc', NaN])('rejects the amount %p', async (amount) => {
    const me = await createStudent();

    await expect(walletService.creditRefund(me._id, amount, refund('A'))).rejects.toThrow(/positive/i);
    expect(await WalletTransaction.countDocuments()).toBe(0);
  });

  it('does not lose money when credits run concurrently', async () => {
    const me = await createStudent();

    await Promise.all([1, 2, 3, 4].map((n) => walletService.creditRefund(me._id, 10, refund(`R${n}`))));

    expect((await Wallet.findOne({ student: me._id })).balance).toBe(40);
    const balances = (await WalletTransaction.find({ student: me._id })).map((t) => t.balanceAfter).sort((a, b) => a - b);
    expect(balances).toEqual([10, 20, 30, 40]);
  });
});
