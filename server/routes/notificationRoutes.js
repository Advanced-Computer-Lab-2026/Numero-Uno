const express = require('express');
const notificationController = require('../controllers/notificationController');
const { authenticate, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants/roles');

const router = express.Router();

// Every notification route needs a logged-in user, and only ever touches that user's own notifications.
router.use(authenticate);

router.get('/', notificationController.list);
router.get('/open-schedules', authorize(ROLES.ADVISOR, ROLES.COORDINATOR), notificationController.openSchedules);
router.post('/deadline-reminders', authorize(ROLES.ADVISOR, ROLES.COORDINATOR), notificationController.sendDeadlineReminders);
router.post('/slot-change', authorize(ROLES.ADVISING_STUDENT), notificationController.recordSlotChange);
router.post(
  '/coordinator-request',
  authorize(ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR, ROLES.ADVISING_STUDENT),
  notificationController.notifyCoordinatorAction,
);
router.patch('/read-all', notificationController.markAllRead);
router.patch('/:id/read', notificationController.markRead);

module.exports = router;
