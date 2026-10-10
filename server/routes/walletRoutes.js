const express = require('express');
const walletController = require('../controllers/walletController');
const { authenticate, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants/roles');

const router = express.Router();

// Req 89: an Advising Student views their own wallet balance and transaction history.
router.use(authenticate, authorize(ROLES.ADVISING_STUDENT));
router.get('/', walletController.getMine);

module.exports = router;
