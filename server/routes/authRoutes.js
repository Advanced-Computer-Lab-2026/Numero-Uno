const express = require('express');
const authController = require('../controllers/authController');
const { createRateLimiter } = require('../middleware/rateLimiter');

const router = express.Router();

router.post('/login', authController.login);
// Separate limiters, so each endpoint gets its own 5 requests / 15 minutes per IP.
router.post('/forgot-password', createRateLimiter(), authController.forgotPassword);
router.post('/reset-password', createRateLimiter(), authController.resetPassword);

module.exports = router;
