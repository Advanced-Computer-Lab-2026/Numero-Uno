const mongoose = require('mongoose');

// Req 89: refunds are credited to the wallet (Req 102) and wallet payments are debited from it (Req 91).
const TRANSACTION_TYPES = Object.freeze({
  REFUND_CREDIT: 'refund_credit',
  PAYMENT_DEBIT: 'payment_debit',
});

// What a transaction is about. The extra-hours request and payment models don't exist yet, so the
// reference is kept as a plain kind + human-readable id rather than an ObjectId ref.
const REFERENCE_KINDS = Object.freeze({
  EXTRA_HOURS_REQUEST: 'extra_hours_request',
  PAYMENT: 'payment',
});

// One movement of money in a student's wallet. `amount` is always positive; `type` says which way it went.
// `balanceAfter` is the wallet balance right after this transaction, so the history can show it per row.
const walletTransactionSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: Object.values(TRANSACTION_TYPES), required: true },
    amount: { type: Number, required: true, min: 0.01 },
    balanceAfter: { type: Number, required: true, min: 0 },
    reference: {
      kind: { type: String, enum: Object.values(REFERENCE_KINDS), required: true },
      id: { type: String, required: true, trim: true, maxlength: 100 },
    },
    description: { type: String, trim: true, maxlength: 300 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

// Every query is "this student's transactions, newest first".
walletTransactionSchema.index({ student: 1, createdAt: -1 });

const WalletTransaction =
  mongoose.models.WalletTransaction || mongoose.model('WalletTransaction', walletTransactionSchema);

module.exports = WalletTransaction;
module.exports.TRANSACTION_TYPES = TRANSACTION_TYPES;
module.exports.REFERENCE_KINDS = REFERENCE_KINDS;
