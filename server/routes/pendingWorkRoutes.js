const express = require('express');
const pendingWorkController = require('../controllers/pendingWorkController');
const { authenticate, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants/roles');

const router = express.Router();

// Req 122: only the Coordinator sees the pending-work dashboard. It is read-only: every status on it is derived
// from completed actions, so there is nothing here to edit.
router.get('/', authenticate, authorize(ROLES.COORDINATOR), pendingWorkController.getDashboard);

module.exports = router;
