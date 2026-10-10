const Wallet = require('../models/Wallet');
const WalletTransaction = require('../models/WalletTransaction');
const AppError = require('../utils/AppError');

const { TRANSACTION_TYPES } = WalletTransaction;

// Newest N only, like notifications: the history must never grow unbounded in one response.
const LIST_LIMIT = 100;

// Wallet amounts are Egyptian pounds with at most two decimals.
const CURRENCY = 'EGP';
const round2 = (value) => Math.round(value * 100) / 100;

// How many times a balance update is retried when another update to the same wallet got there first.
const MAX_UPDATE_ATTEMPTS = 5;

// The shape sent to the client. `student` is left out: it is always the caller.
const toDto = (t) => ({
  id: t.id,
  type: t.type,
  amount: t.amount,
  balanceAfter: t.balanceAfter,
  reference: { kind: t.reference.kind, id: t.reference.id },
  description: t.description ?? '',
  createdAt: t.createdAt,
});

// Req 89: the caller's own balance and history. As in notificationService, the student is always the
// authenticated user (from the verified token), never an id taken from the request.
async function getOwnWallet(user) {
  const [wallet, transactions] = await Promise.all([
    Wallet.findOne({ student: user._id }),
    WalletTransaction.find({ student: user._id }).sort({ createdAt: -1, _id: -1 }).limit(LIST_LIMIT),
  ]);
  return {
    balance: wallet ? wallet.balance : 0,
    currency: CURRENCY,
    transactions: transactions.map(toDto),
  };
}

const validAmount = (amount) => {
  const rounded = round2(Number(amount));
  if (!Number.isFinite(rounded) || rounded <= 0) throw new AppError(400, 'Amount must be a positive number.');
  return rounded;
};

// Changes the balance by `delta` and records the transaction. The balance is computed here (to keep it
// exact to two decimals) and written only if nobody changed it in between; otherwise it re-reads and retries.
// A debit that would take the balance below zero is refused (Req 91: wallet payment needs enough balance).
async function applyTransaction(studentId, type, amount, { reference, description }) {
  const value = validAmount(amount);
  const delta = type === TRANSACTION_TYPES.PAYMENT_DEBIT ? -value : value;

  for (let attempt = 0; attempt < MAX_UPDATE_ATTEMPTS; attempt += 1) {
    const wallet = await Wallet.findOneAndUpdate(
      { student: studentId },
      { $setOnInsert: { balance: 0 } },
      { upsert: true, returnDocument: 'after' },
    );
    const balanceAfter = round2(wallet.balance + delta);
    if (balanceAfter < 0) throw new AppError(400, 'Insufficient wallet balance.');

    const updated = await Wallet.updateOne(
      { _id: wallet._id, balance: wallet.balance },
      { balance: balanceAfter },
    );
    if (updated.modifiedCount === 1) {
      return WalletTransaction.create({ student: studentId, type, amount: value, balanceAfter, reference, description });
    }
  }
  throw new AppError(409, 'The wallet is busy. Please try again.');
}

// Entry points for later requirements: Req 102 credits refunds, Req 91 pays from the wallet.
// Not called by anything in Req 89 itself; they keep "how the balance changes" in one place.
const creditRefund = (studentId, amount, details) =>
  applyTransaction(studentId, TRANSACTION_TYPES.REFUND_CREDIT, amount, details);

const debitPayment = (studentId, amount, details) =>
  applyTransaction(studentId, TRANSACTION_TYPES.PAYMENT_DEBIT, amount, details);

module.exports = { getOwnWallet, creditRefund, debitPayment, CURRENCY };
