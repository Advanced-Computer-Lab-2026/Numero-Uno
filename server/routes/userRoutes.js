// const express = require('express');
// const userController = require('../controllers/userController');
// const { authenticate } = require('../middleware/auth');

// const router = express.Router();

// // "me" is the only profile route: there is intentionally no /:id variant.
// router.get('/me', authenticate, userController.getMyProfile);

// module.exports = router;


const express = require('express');
const userController = require('../controllers/userController');
const { authenticate, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants/roles');

const router = express.Router();

// "me" is the only profile route: there is intentionally no /:id variant.
router.get('/me', authenticate, userController.getMyProfile);

// Req 6: View a list of all GUC students and their current scheduling workflow status
router.get(
  '/students', 
  authenticate, 
  authorize(ROLES.COORDINATOR, ROLES.ADMINISTRATOR), 
  userController.getStudentsDirectory
);

module.exports = router;