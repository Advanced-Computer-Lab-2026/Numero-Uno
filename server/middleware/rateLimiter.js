const { rateLimit } = require('express-rate-limit');
const { fail } = require('../utils/response');

const DEFAULT_WINDOW_MS = 15 * 60 * 1000;
const DEFAULT_LIMIT = 5;

// Reusable by any route (Req 3–5 and later): `router.post('/x', createRateLimiter(), handler)`.
// Each call returns its OWN counter, so two routes never share a budget. Counts per client IP, in memory:
// it resets when the server restarts, and behind a reverse proxy you must set `app.set('trust proxy', ...)`
// or every user will appear to share the proxy's IP.
//   createRateLimiter()                          -> 5 requests / 15 minutes
//   createRateLimiter({ limit: 20, windowMs: 60_000 })
//   createRateLimiter({ skipSuccessfulRequests: true }) -> only failed requests (status >= 400) count
function createRateLimiter({
  limit = DEFAULT_LIMIT,
  windowMs = DEFAULT_WINDOW_MS,
  message,
  skipSuccessfulRequests = false,
} = {}) {
  return rateLimit({
    windowMs,
    limit,
    skipSuccessfulRequests,
    standardHeaders: 'draft-7', // RateLimit-* headers, plus Retry-After once blocked
    legacyHeaders: false,
    // Automated tests fire far more requests than a real user would; the limiter's own tests opt back in.
    skip: () => process.env.NODE_ENV === 'test' && !process.env.ENABLE_RATE_LIMIT_IN_TESTS,
    // Same { success, error } envelope as every other endpoint, so the client shows it like any error.
    handler: (req, res) => {
      const minutes = Math.max(1, Math.ceil((req.rateLimit.resetTime.getTime() - Date.now()) / 60000));
      return fail(
        res,
        429,
        message ?? `Too many attempts. Please wait ${minutes} minute${minutes === 1 ? '' : 's'} and try again.`,
      );
    },
  });
}

module.exports = { createRateLimiter, DEFAULT_LIMIT, DEFAULT_WINDOW_MS };
