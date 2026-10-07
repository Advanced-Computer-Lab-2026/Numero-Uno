const express = require('express');
const controller = require('../controllers/scheduleTemplateController');
const { authenticate, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants/roles');

const router = express.Router();

// Req 28-30: standard schedule templates and group assignments are the Coordinator's.
router.use(authenticate, authorize(ROLES.COORDINATOR));

router.get('/', controller.list);
router.post('/', controller.create); // Req 28
router.get('/:id', controller.get);
router.patch('/:id', controller.update); // Req 29
router.post('/:id/publish', controller.setPublication);
router.get('/:id/students', controller.listStudents);
router.post('/:id/students', controller.assignStudents); // Req 30

module.exports = router;
