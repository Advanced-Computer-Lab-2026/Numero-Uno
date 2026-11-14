const { UniversityInstallment, ExtraHoursCharge } = require('../models/ExtraHoursSettlement');
const AppError = require('../utils/AppError');
const { ROLES } = require('../constants/roles');

// The installment bill consumes outstanding deferred charges; paid wallet/gateway charges and
// reversed charges never contribute. Unknown tuition is not silently displayed as zero.
async function describe(installment, studentId) {
  if (!installment || String(installment.student) !== String(studentId)) return null;
  const charges = await ExtraHoursCharge.find({ student: studentId, installment: installment._id,
    method: 'Next Installment', status: 'Outstanding' }).sort({ createdAt: 1, _id: 1 });
  const extraHoursAmount = charges.reduce((sum, charge) => sum + charge.amount, 0);
  const baseAmount = installment.baseAmount ?? null;
  return { id: installment.id, reference: installment.reference, dueDate: installment.dueDate,
    baseAmount, extraHoursAmount, totalAmountDue: baseAmount === null ? null : baseAmount + extraHoursAmount,
    charges: charges.map((charge) => ({ request: String(charge.request), reference: charge.reference,
      amount: charge.amount, status: charge.status, confirmedAt: charge.createdAt })) };
}
async function next(user) {
  if (user.role !== ROLES.ADVISING_STUDENT) throw new AppError(403, 'Only advising students may view their installment here.');
  const installment = await UniversityInstallment.findOne({ student: user._id, paid: false, dueDate: { $gte: new Date() } })
    .sort({ dueDate: 1, _id: 1 });
  return describe(installment, user._id);
}
module.exports = { describe, next };
