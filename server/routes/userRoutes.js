const express = require('express');
const userController = require('../controllers/userController');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

// "me" is the only profile route: there is intentionally no /:id variant.
router.get('/me', authenticate, userController.getMyProfile);

module.exports = router;
