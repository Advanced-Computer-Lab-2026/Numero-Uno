const express = require('express');
const scheduleActivityController = require('../controllers/scheduleActivityController');
const { authenticate, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants/roles');

const router = express.Router();

// Req 123: only a Coordinator or an Administrator may view the schedule activity history. There are
// deliberately no POST, PATCH or DELETE routes: the system records entries, nobody edits them.
router.use(authenticate, authorize(ROLES.COORDINATOR, ROLES.ADMINISTRATOR));

router.get('/', scheduleActivityController.listAll);
router.get('/students/:studentId', scheduleActivityController.listForStudent);

module.exports = router;
