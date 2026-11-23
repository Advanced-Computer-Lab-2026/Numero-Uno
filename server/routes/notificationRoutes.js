const express = require('express');
const notificationController = require('../controllers/notificationController');
const { authenticate, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants/roles');

const router = express.Router();

// Every notification route needs a logged-in user, and list/read routes only ever touch that user's own notifications.
router.use(authenticate);

router.get('/', notificationController.list);
// Req 121: open assigned schedules and advising-deadline reminders for Advisors and Coordinators.
router.get('/open-schedules', authorize(ROLES.ADVISOR, ROLES.COORDINATOR), notificationController.openSchedules);
router.post('/deadline-reminders', authorize(ROLES.ADVISOR, ROLES.COORDINATOR), notificationController.sendDeadlineReminders);
router.patch('/read-all', notificationController.markAllRead);
router.patch('/:id/read', notificationController.markRead);

module.exports = router;
