const express = require('express');
const controller = require('../controllers/calendarController');
const { authenticate, authorize } = require('../middleware/auth');
const { STUDENT_ROLES } = require('../constants/roles');

const router = express.Router();

// Req 116: Google's OAuth redirect. It carries no Authorization header; the signed `state` names the student.
router.get('/google/callback', controller.callback);

// Req 116: Normal and Advising Students connect a calendar and synchronize their processed schedule.
router.use(authenticate, authorize(STUDENT_ROLES));
router.get('/', controller.status);
router.post('/google/connect', controller.connect);
router.post('/sync', controller.sync);
router.delete('/', controller.disconnect);

module.exports = router;
