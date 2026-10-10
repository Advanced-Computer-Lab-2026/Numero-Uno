const express = require('express');
const schedulingPreferenceController = require('../controllers/schedulingPreferenceController');
const { authenticate, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants/roles');

const router = express.Router();

// Req 57: Advising Students submit or update their own scheduling preferences.
router.get('/me', authenticate, authorize(ROLES.ADVISING_STUDENT), schedulingPreferenceController.getMine);
router.put('/me', authenticate, authorize(ROLES.ADVISING_STUDENT), schedulingPreferenceController.saveMine);

// Req 58: Advisors and Coordinators view an advising student's submitted preferences.
router.get(
  '/students/:id',
  authenticate,
  authorize(ROLES.ADVISOR, ROLES.COORDINATOR),
  schedulingPreferenceController.getForStudent,
);

module.exports = router;
