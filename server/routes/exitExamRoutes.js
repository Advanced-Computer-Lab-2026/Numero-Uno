const express = require('express');
const exitExamController = require('../controllers/exitExamController');
const { authenticate, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants/roles');

const router = express.Router();

router.use(authenticate);

// Req 109: a Coordinator sees every exit-exam request and approves or rejects a pending one with a response note.
router.get('/', authorize(ROLES.COORDINATOR), exitExamController.listAll);
router.patch('/:id/decision', authorize(ROLES.COORDINATOR), exitExamController.decide);

// Req 115: an Advising Student sees the status and Coordinator response of requests submitted for them.
router.get('/mine', authorize(ROLES.ADVISING_STUDENT), exitExamController.listMine);

// Req 108: an Advisor sees an advising student's exit-exam requests and asks for a new one.
// Any Advisor may, like opening the student's details (Req 53).
router.get('/students/:studentId', authorize(ROLES.ADVISOR), exitExamController.listForStudent);
router.post('/students/:studentId', authorize(ROLES.ADVISOR), exitExamController.create);

module.exports = router;
