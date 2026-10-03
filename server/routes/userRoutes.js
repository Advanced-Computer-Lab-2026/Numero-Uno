const express = require('express');
const userController = require('../controllers/userController');
const { authenticate, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants/roles');

const router = express.Router();

// "me" is the only profile route: there is intentionally no /:id variant.
router.get('/me', authenticate, userController.getMyProfile);

// Req 6, 7 & 8: View a list of all GUC students (with search and filters)
router.get(
  '/students', 
  authenticate, 
  authorize(ROLES.COORDINATOR, ROLES.ADMINISTRATOR), 
  userController.getStudentsDirectory
);

// Req 9: View single student details
router.get(
  '/students/:id', 
  authenticate, 
  authorize(ROLES.COORDINATOR, ROLES.ADMINISTRATOR), 
  userController.getStudentDetails
);

module.exports = router;