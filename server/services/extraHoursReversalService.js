const mongoose = require('mongoose');
const Request = require('../models/ExtraHoursRequest');
const User = require('../models/User');
const Wallet = require('../models/Wallet');
const Ledger = require('../models/WalletTransaction');
const { ExtraHoursCharge, ExtraHoursEntitlement, UniversityInstallment } = require('../models/ExtraHoursSettlement');
const AppError = require('../utils/AppError');
const { runTransaction } = require('../utils/runTransaction');
async function reverse(user, id, body = {}) {
  if (!['coordinator', 'administrator'].includes(user.role)) throw new AppError(403, 'Only the Coordinator or Administrator may reverse a financial charge.');
  if (!mongoose.isObjectIdOrHexString(id)) throw new AppError(404, 'Request not found.');
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (!reason || reason.length > 2000) throw new AppError(400, 'Provide a cancellation reason of up to 2000 characters.');
  await runTransaction(async (session) => {
    const row = await Request.findById(id).session(session);
    if (!row || row.decision !== 'Approved') throw new AppError(409, 'Only an approved request may use cancellation/refund.');
    await User.updateOne({ _id: row.student }, { $inc: { __v: 1 } }, { session });
    const charge = await ExtraHoursCharge.findOne({ request: id }).session(session);
    if (!charge || !['Paid', 'Outstanding'].includes(charge.status) || !['Paid', 'Deferred to Next Installment'].includes(row.settlementStatus)) throw new AppError(409, 'This request has no eligible unreversed financial charge.');
    // Req 102: only an *unpaid* deferred charge may be cancelled; once its installment is paid it is money received.
    if (charge.status === 'Outstanding' && charge.installment) {
      const installment = await UniversityInstallment.findById(charge.installment).session(session);
      if (installment?.paid) throw new AppError(409, 'The installment carrying this deferred charge has already been paid. It can no longer be cancelled as an unpaid charge.');
    }
    await require('./advisingDraftService').revoke(row, session);
    const refunded = charge.status === 'Paid';
    if (refunded) {
      // A second guard next to the charge status: a refund credit for this request must never exist twice.
      if (await Ledger.exists({ student: row.student, type: 'refund_credit', 'reference.kind': 'extra_hours_request', 'reference.id': row.id }).session(session)) {
        throw new AppError(409, 'This charge has already been refunded to the wallet.');
      }
      const wallet = await Wallet.findOneAndUpdate({ student: row.student }, { $inc: { balance: charge.amount } }, { session, upsert: true, returnDocument: 'after', setDefaultsOnInsert: true });
      await Ledger.create([{ student: row.student, type: 'refund_credit', amount: charge.amount, balanceAfter: wallet.balance,
        reference: { kind: 'extra_hours_request', id: row.id }, description: `Extra-hours refund: ${reason}`.slice(0,300) }], { session });
    }
    charge.status = refunded ? 'Refunded' : 'Cancelled'; charge.reversedAt = new Date(); charge.reversalReason = reason; charge.reversedBy = user._id;
    await charge.save({ session });
    await ExtraHoursEntitlement.updateOne({ request: id }, { $set: { active: false } }, { session });
    row.settlementStatus = charge.status;
    row.history.push({ actor: user._id, event: charge.status, note: reason, decision: row.decision,
      settlementOption: row.settlementOption, settlementStatus: charge.status, at: new Date() });
    await row.save({ session });
  });
  await require('./studentNotificationService').extraHoursReversed(id);
  return { request: id, reversed: true };
}
module.exports = { reverse };
