const express = require('express');
const policySandboxController = require('../controllers/policySandboxController');
const { authenticate, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants/roles');

const router = express.Router();

// Policy Sandbox: read-only, for Coordinators only. Nothing here changes a rule or a record.
router.get('/', authenticate, authorize(ROLES.COORDINATOR), policySandboxController.sandbox);

module.exports = router;
