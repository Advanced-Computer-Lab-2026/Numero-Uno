const express = require('express');

const courseofferingController = require('../controllers/courseofferingController');

const { authenticate, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants/roles');

const router = express.Router();

router.use(authenticate);

router.post(
  '/',
  authorize(ROLES.ADMINISTRATOR),
  courseofferingController.createCourseOffering
);

module.exports = router;