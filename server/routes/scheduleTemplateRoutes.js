const express = require('express');
const controller = require('../controllers/scheduleTemplateController');
const { authenticate, authorize } = require('../middleware/auth');
const { ROLES, STUDENT_ROLES } = require('../constants/roles');

const router = express.Router();

// 1. Static Coordinator Routes
router.get('/', authenticate, authorize(ROLES.COORDINATOR), controller.list);
router.post('/', authenticate, authorize(ROLES.COORDINATOR), controller.create);

// 2. Student Routes (MUST BE BEFORE /:id)
router.get('/weekly', authenticate, controller.getStudentSchedule);
router.get('/weekly/:studentId', authenticate, controller.getStudentSchedule);
router.get('/registered-courses', authenticate, controller.getRegisteredCourses);
router.get('/eligible-swap-groups', authenticate, controller.getEligibleSwapGroups);

// 3. Dynamic /:id Coordinator Routes (MUST BE AT THE BOTTOM)
router.get('/:id', authenticate, authorize(ROLES.COORDINATOR), controller.get);
router.patch('/:id', authenticate, authorize(ROLES.COORDINATOR), controller.update);
router.post('/:id/publish', authenticate, authorize(ROLES.COORDINATOR), controller.setPublication);
router.get('/:id/students', authenticate, authorize(ROLES.COORDINATOR), controller.listStudents);
router.post('/:id/students', authenticate, authorize(ROLES.COORDINATOR), controller.assignStudents);

module.exports = router;
