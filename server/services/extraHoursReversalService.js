const mongoose = require('mongoose');
const Request = require('../models/ExtraHoursRequest');
const User = require('../models/User');
const Wallet = require('../models/Wallet');
const Ledger = require('../models/WalletTransaction');
const { ExtraHoursCharge, ExtraHoursEntitlement } = require('../models/ExtraHoursSettlement');
const AppError = require('../utils/AppError');
async function reverse(user, id, body = {}) {
  if (!['coordinator', 'administrator'].includes(user.role)) throw new AppError(403, 'Only the Coordinator or Administrator may reverse a financial charge.');
  if (!mongoose.isObjectIdOrHexString(id)) throw new AppError(404, 'Request not found.');
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (!reason || reason.length > 2000) throw new AppError(400, 'Provide a cancellation reason of up to 2000 characters.');
  const row = await Request.findById(id);
  if (!row || row.decision !== 'Approved') throw new AppError(409, 'Only an approved request may use cancellation/refund.');
  await User.updateOne({ _id: row.student }, { $inc: { __v: 1 } });
  const charge = await ExtraHoursCharge.findOne({ request: id });
  if (!charge || !['Paid', 'Outstanding'].includes(charge.status) || !['Paid', 'Deferred to Next Installment'].includes(row.settlementStatus)) throw new AppError(409, 'This request has no eligible unreversed financial charge.');
  await require('./advisingDraftService').revoke(row);
  const refunded = charge.status === 'Paid';
  if (refunded) {
    const wallet = await Wallet.findOneAndUpdate({ student: row.student }, { $inc: { balance: charge.amount } }, { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true });
    await Ledger.create({ student: row.student, type: 'refund_credit', amount: charge.amount, balanceAfter: wallet.balance,
      reference: { kind: 'extra_hours_request', id: row.id }, description: `Extra-hours refund: ${reason}`.slice(0,300) });
  }
  charge.status = refunded ? 'Refunded' : 'Cancelled'; charge.reversedAt = new Date(); charge.reversalReason = reason;
  await charge.save();
  await ExtraHoursEntitlement.updateOne({ request: id }, { $set: { active: false } });
  row.settlementStatus = charge.status;
  row.history.push({ actor: user._id, event: charge.status, note: reason, decision: row.decision,
    settlementOption: row.settlementOption, settlementStatus: charge.status, at: new Date() });
  await row.save();
  // Req 120: notify Coordinators of financial-reversal activity when initiated by another stakeholder.
  if (user.role !== 'coordinator') {
    const row = await Request.findById(id).select('student');
    if (row?.student) {
      await require('./notificationService').notifyCoordinatorsRequestAction({
        category: 'financial_reversal',
        actor: user,
        student: row.student,
        summary: reason,
      }).catch(() => null);
    }
  }
  return { request: id, reversed: true };
}
module.exports = { reverse };
