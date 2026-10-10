const express = require('express');
const userController = require('../controllers/userController');
const { authenticate, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants/roles');

const router = express.Router();

// "me" is the only profile route: there is intentionally no /:id variant.
router.get('/me', authenticate, userController.getMyProfile);

// Req 10: only an Administrator may inspect or change account access.
router.get(
  '/account-management',
  authenticate,
  authorize(ROLES.ADMINISTRATOR),
  userController.getAccountManagementUsers,
);
router.patch(
  '/:id/active',
  authenticate,
  authorize(ROLES.ADMINISTRATOR),
  userController.updateAccountStatus,
);

// Req 6, 7 & 8: View a list of all GUC students (with search and filters)
router.get(
  '/students', 
  authenticate, 
  authorize(ROLES.COORDINATOR, ROLES.ADMINISTRATOR), 
  userController.getStudentsDirectory
);

// Req 8: values for the filter dropdowns (before '/students/:id', so "filters" is never read as an id)
router.get(
  '/students/filters',
  authenticate,
  authorize(ROLES.COORDINATOR, ROLES.ADMINISTRATOR),
  userController.getStudentFilters
);

// Req 9: View single student details
router.get(
  '/students/:id', 
  authenticate, 
  authorize(ROLES.COORDINATOR, ROLES.ADMINISTRATOR), 
  userController.getStudentDetails
);

// Req 14: a Coordinator assigns or reassigns an advisor for an advising student.
router.patch(
  '/students/:id/advisor',
  authenticate,
  authorize(ROLES.COORDINATOR),
  require('../controllers/advisorController').assign,
);

module.exports = router;
