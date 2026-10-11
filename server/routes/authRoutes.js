const express = require('express');
const authController = require('../controllers/authController');
const { createRateLimiter } = require('../middleware/rateLimiter');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

// Req 1: 10 failed attempts / 15 minutes per IP, against password guessing. Successful logins don't count,
// so switching between accounts (e.g. during a demo) is never blocked.
router.post('/login', createRateLimiter({ limit: 10, skipSuccessfulRequests: true }), authController.login);
// Req 3: invalidates every token the user holds (see tokenVersion), not just the one sent with this request.
router.post('/logout', authenticate, authController.logout);
// Separate limiters, so each endpoint gets its own 5 requests / 15 minutes per IP.
router.post('/forgot-password', createRateLimiter(), authController.forgotPassword);
router.post('/reset-password', createRateLimiter(), authController.resetPassword);

module.exports = router;
