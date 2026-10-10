const mongoose = require('mongoose');

// An Advising Student's wallet (Req 89). One per student, created on first use; a student with no wallet
// document simply has a balance of 0. The balance only ever changes through walletService, which also
// writes the matching WalletTransaction, so the history always explains the balance.
const walletSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    balance: { type: Number, required: true, default: 0, min: 0 },
  },
  { timestamps: true },
);

module.exports = mongoose.models.Wallet || mongoose.model('Wallet', walletSchema);
