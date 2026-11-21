const express = require('express');
const controller = require('../controllers/offeringDuplicationController');
const { authenticate, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants/roles');

const router = express.Router();

router.use(authenticate);

// Req 24: only an Administrator duplicates a term's course offerings.
router.post('/', authorize(ROLES.ADMINISTRATOR), controller.duplicate);

module.exports = router;
