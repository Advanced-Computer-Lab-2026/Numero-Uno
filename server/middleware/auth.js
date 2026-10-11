const User = require('../models/User');
const AppError = require('../utils/AppError');
const { verifyToken } = require('../services/tokenService');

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

  const user = await User.findById(payload.sub);
  if (!user || !user.isActive) {
    throw new AppError(401, 'Your session is no longer valid. Please log in again.');
  }

  // Req 3: a logout bumps the user's tokenVersion, so any token issued before it no longer matches.
  // Strict on purpose: a token without a tokenVersion (issued before this check existed) is rejected too.
  if (payload.tokenVersion !== user.tokenVersion) {
    throw new AppError(401, 'Your session is no longer valid. Please log in again.');
  }

  req.user = user;
  req.auth = { id: user.id, role: user.role };
  next();
}

// authorize function that checks if the user has one of the required roles
const authorize =
  (...allowedRoles) =>
  (req, _res, next) => {
    if (!req.auth || !req.auth.role) {
      throw new AppError(403, 'You do not have permission to do that.');
    }

    // Flatten in case an array like STUDENT_ROLES was passed without spreading
    const flatRoles = allowedRoles.flat();

    const isAllowed = flatRoles.includes(req.auth.role);

    if (!isAllowed) {
      throw new AppError(403, 'You do not have permission to do that.');
    }

    next();
  };

module.exports = { authenticate, authorize };
