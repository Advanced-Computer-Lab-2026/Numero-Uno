const User = require('../models/User');
const AppError = require('../utils/AppError');
const { verifyToken } = require('../services/tokenService');

// Reusable by every protected route (Req 2–5 and later sprints).
// Requires `Authorization: Bearer <token>`; on success sets:
//   req.user — the full, current user document (loaded from the DB)
//   req.auth — { id, role } shortcut for ownership / role checks
async function authenticate(req, _res, next) {
  const [scheme, token] = (req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) {
    throw new AppError(401, 'You must be logged in to do that.');
  }

  let payload;
  try {
    payload = verifyToken(token);
  } catch {
    throw new AppError(401, 'Your session has expired. Please log in again.');
  }

  // Role and active status come from the DB, never from the token or the client.
  const user = await User.findById(payload.sub);
  if (!user || !user.isActive) {
    throw new AppError(401, 'Your session is no longer valid. Please log in again.');
  }

  req.user = user;
  req.auth = { id: user.id, role: user.role };
  next();
}

// Use after `authenticate`, e.g. router.get('/x', authenticate, authorize(ROLES.ADVISOR), handler)
const authorize =
  (...allowedRoles) =>
  (req, _res, next) => {
    if (!req.auth || !allowedRoles.includes(req.auth.role)) {
      throw new AppError(403, 'You do not have permission to do that.');
    }
    next();
  };

module.exports = { authenticate, authorize };
