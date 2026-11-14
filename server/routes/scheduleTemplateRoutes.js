const express = require('express');
const controller = require('../controllers/scheduleTemplateController');
const { authenticate, authorize } = require('../middleware/auth');
const { ROLES, STUDENT_ROLES } = require('../constants/roles');

const router = express.Router();

// 1. Static Coordinator Routes
router.get('/', authenticate, authorize(ROLES.COORDINATOR), controller.list);
router.post('/', authenticate, authorize(ROLES.COORDINATOR), controller.create);
// Published offerings are inputs to Coordinator templates, not access to Administrator management.
router.get('/available-offerings', authenticate, authorize(ROLES.COORDINATOR), controller.availableOfferings);

// 2. Student Routes (MUST BE BEFORE /:id)
// Req 31 & 49: a student's own schedule; staff open a student's by id (the controller enforces "own only").
router.get('/weekly', authenticate, authorize(STUDENT_ROLES), controller.getStudentSchedule);
router.get(
  '/weekly/:studentId',
  authenticate,
  authorize(...STUDENT_ROLES, ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR),
  controller.getStudentSchedule,
);
// Req 32 & 33 (Normal and Advising Students) and Req 34 (Normal Students only).
router.get('/registered-courses', authenticate, authorize(STUDENT_ROLES), controller.getRegisteredCourses);
router.get('/eligible-swap-groups', authenticate, authorize(ROLES.NORMAL_STUDENT), controller.getEligibleSwapGroups);

// 3. Dynamic /:id Coordinator Routes (MUST BE AT THE BOTTOM)
router.get('/:id', authenticate, authorize(ROLES.COORDINATOR), controller.get);
router.patch('/:id', authenticate, authorize(ROLES.COORDINATOR), controller.update);
router.post('/:id/publish', authenticate, authorize(ROLES.COORDINATOR), controller.setPublication);
router.get('/:id/students', authenticate, authorize(ROLES.COORDINATOR), controller.listStudents);
router.post('/:id/students', authenticate, authorize(ROLES.COORDINATOR), controller.assignStudents);

module.exports = router;
