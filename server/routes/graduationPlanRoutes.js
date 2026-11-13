const express = require('express');
const controller = require('../controllers/graduationPlanController');
const { authenticate, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants/roles');

const router = express.Router();

router.use(authenticate);

// Req 103: Advisors plan for their assigned advising students.
router.get('/planning/:studentId', authorize(ROLES.ADVISOR), controller.planningOptions);
router.post('/', authorize(ROLES.ADVISOR), controller.create);
router.get('/:id', authorize(ROLES.ADVISOR), controller.get);

module.exports = router;
