const express = require('express');
const controller = require('../controllers/swapRequestController');
const { authenticate, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants/roles');

const router = express.Router();

// Req 35-39: whole-schedule swaps are for Normal Students only.
router.use(authenticate, authorize(ROLES.NORMAL_STUDENT));

router.post('/', controller.submit); // Req 35
router.get('/open', controller.listCompletable); // Req 36
router.get('/mine', controller.listMine); // Req 38
router.post('/:id/complete', controller.complete); // Req 37
router.post('/:id/withdraw', controller.withdraw); // Req 39

module.exports = router;
