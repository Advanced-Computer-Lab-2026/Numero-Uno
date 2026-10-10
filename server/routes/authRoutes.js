const express = require('express');
const authController = require('../controllers/authController');
const { createRateLimiter } = require('../middleware/rateLimiter');

const router = express.Router();

// Req 1: 10 failed attempts / 15 minutes per IP, against password guessing. Successful logins don't count,
// so switching between accounts (e.g. during a demo) is never blocked.
router.post('/login', createRateLimiter({ limit: 10, skipSuccessfulRequests: true }), authController.login);
// Separate limiters, so each endpoint gets its own 5 requests / 15 minutes per IP.
router.post('/forgot-password', createRateLimiter(), authController.forgotPassword);
router.post('/reset-password', createRateLimiter(), authController.resetPassword);

module.exports = router;
