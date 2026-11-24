const router = require('express').Router();
const { authenticate, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants/roles');
const controller = require('../controllers/extraHoursController');
router.use(authenticate, authorize(ROLES.COORDINATOR, ROLES.ADVISOR, ROLES.ADVISING_STUDENT));
router.get('/', controller.list);
router.get('/installments/next', authorize(ROLES.ADVISING_STUDENT), controller.nextInstallment);
// Req 97: the signed-in student's own payment and deferred-charge history.
router.get('/payments/mine', authorize(ROLES.ADVISING_STUDENT), controller.paymentHistory);
router.get('/:id', controller.get);
router.post('/:id/decision', authorize(ROLES.COORDINATOR), controller.decide);
router.post('/:id/withdraw', authorize(ROLES.ADVISOR), controller.withdraw);
router.post('/:id/choice', authorize(ROLES.ADVISING_STUDENT), controller.choose);
router.post('/:id/pay-wallet', authorize(ROLES.ADVISING_STUDENT), controller.payWallet);
router.post('/:id/checkout', authorize(ROLES.ADVISING_STUDENT), controller.checkout);
router.post('/:id/confirm-gateway', authorize(ROLES.ADVISING_STUDENT), controller.confirmGateway);
// Req 93: retry a failed or cancelled gateway payment.
router.post('/:id/retry-gateway', authorize(ROLES.ADVISING_STUDENT), controller.retryGateway);
// Req 94: the owning student's paid receipt or deferred-payment confirmation, as JSON or a PDF download.
router.get('/:id/receipt', authorize(ROLES.ADVISING_STUDENT), controller.receipt);
router.get('/:id/receipt/pdf', authorize(ROLES.ADVISING_STUDENT), controller.receiptPdf);
// Req 120: requesting Advisor or owning Advising Student asks Coordinators to reverse a settled charge.
router.post('/:id/request-reversal', authorize(ROLES.ADVISOR, ROLES.ADVISING_STUDENT), controller.requestReversal);
module.exports = router;
