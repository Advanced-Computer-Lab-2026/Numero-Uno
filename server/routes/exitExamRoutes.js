const express = require('express');
const exitExamController = require('../controllers/exitExamController');
const { authenticate, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants/roles');

const router = express.Router();

router.use(authenticate);

// Req 108: an Advisor sees an advising student's exit-exam requests and asks for a new one.
// Any Advisor may, like opening the student's details (Req 53).
router.get('/students/:studentId', authorize(ROLES.ADVISOR), exitExamController.listForStudent);
router.post('/students/:studentId', authorize(ROLES.ADVISOR), exitExamController.create);

module.exports = router;
