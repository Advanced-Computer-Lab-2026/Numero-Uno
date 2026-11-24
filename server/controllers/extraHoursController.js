const service = require('../services/extraHoursService');
const { ok } = require('../utils/response');
exports.nextInstallment = async (req, res) => ok(res, { installment: await require('../services/extraHoursInstallmentService').next(req.user) });
exports.paymentHistory = async (req, res) => ok(res, { records: await require('../services/extraHoursFinanceService').studentHistory(req.user) });
exports.list =async (req, res) => ok(res, await service.list(req.user, req.query));
exports.get = async (req, res) => ok(res, { request: await service.get(req.user, req.params.id) });
exports.decide = async (req, res) => ok(res, { request: await service.decide(req.user, req.params.id, req.body || {}) });
exports.withdraw = async (req, res) => ok(res, { request: await service.withdraw(req.user, req.params.id) });
exports.choose = async (req, res) => ok(res, { request: await service.choose(req.user, req.params.id, req.body?.option) });
exports.payWallet = async (req, res) => ok(res, { request: await service.settle(req.user, req.params.id, 'Wallet') });
exports.checkout = async (req, res) => ok(res, await service.checkout(req.user, req.params.id));
exports.retryGateway = async (req, res) => ok(res, await service.retryGateway(req.user, req.params.id));
exports.receipt = async (req, res) => ok(res, { receipt: await service.receipt(req.user, req.params.id) });
exports.receiptPdf = async (req, res) => {
  const receipt = await service.receipt(req.user, req.params.id);
  const pdf = await require('../services/extraHoursReceiptPdfService').buildReceiptPdf(receipt);
  const prefix = receipt.kind === 'payment_receipt' ? 'payment-receipt' : 'deferred-payment-confirmation';
  const reference = String(receipt.transactionReference ?? receipt.confirmationReference).replace(/[^A-Za-z0-9_-]/g, '');
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${prefix}-${reference}.pdf"` });
  return res.send(pdf);
};
exports.confirmGateway =async (req, res) => ok(res, { request: await service.confirmGateway(req.user, req.params.id) });
// Req 120: requesting Advisor or owning Advising Student asks Coordinators to reverse a settled charge.
exports.requestReversal = async (req, res) => ok(res, { request: await service.requestReversal(req.user, req.params.id, req.body || {}) });
