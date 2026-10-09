const express = require('express');
const advisingStudentController = require('../controllers/advisingStudentController');
const { authenticate, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants/roles');

const router = express.Router();

// Req 50-53: Advisors browse, search, filter and open advising students.
router.use(authenticate, authorize(ROLES.ADVISOR));
router.get('/', advisingStudentController.list);
router.get('/:id', advisingStudentController.details);

module.exports = router;
