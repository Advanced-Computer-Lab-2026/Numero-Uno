const express = require('express');
const controller = require('../controllers/scheduleTemplateController');
const { authenticate, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants/roles');

const router = express.Router();

// Req 28: standard schedule templates are the Coordinator's.
router.use(authenticate, authorize(ROLES.COORDINATOR));

router.get('/', controller.list);
router.post('/', controller.create); // Req 28
router.get('/:id', controller.get);

module.exports = router;
