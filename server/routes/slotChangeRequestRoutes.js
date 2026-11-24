const express = require('express');
const controller = require('../controllers/slotChangeRequestController');
const { authenticate, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants/roles');

const router = express.Router();

// Req 40-42 are the Advising Student's own requests. Roles are checked per route rather than for the whole router,
// so the Advisor and Coordinator routes (Req 43-48) can be added here with theirs.
const advisingStudent = [authenticate, authorize(ROLES.ADVISING_STUDENT)];
const staff = [authenticate, authorize(ROLES.ADVISOR, ROLES.COORDINATOR)];

router.get('/', ...staff, controller.list); // Req 43-45
router.post('/', ...advisingStudent, controller.submit); // Req 40
router.get('/mine', ...advisingStudent, controller.listMine); // Req 41
router.get('/:id', ...staff, controller.details); // Req 46-47
router.patch('/:id/decision', ...staff, controller.decide); // Req 48
router.post('/:id/withdraw', ...advisingStudent, controller.withdraw); // Req 42

module.exports = router;
