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

  req.user = user;
  req.auth = { id: user.id, role: user.role };
  next();
}

// Flexible authorize function that flattens arrays and normalizes strings
const authorize =
  (...allowedRoles) =>
  (req, _res, next) => {
    if (!req.auth || !req.auth.role) {
      throw new AppError(403, 'You do not have permission to do that.');
    }

    // Flatten in case an array like STUDENT_ROLES was passed without spreading
    const flatRoles = allowedRoles.flat();

    // Helper to normalize strings (converts 'Normal_Student', 'normal-student' -> 'normal student')
    const normalize = (str) =>
      String(str || '')
        .toLowerCase()
        .replace(/[_-\s]+/g, ' ')
        .trim();

    const userRoleNormalized = normalize(req.auth.role);
    const allowedNormalized = flatRoles.map(normalize);

    const isAllowed =
      allowedNormalized.includes(userRoleNormalized) ||
      (allowedNormalized.includes('student') && userRoleNormalized.includes('student'));

    if (!isAllowed) {
      throw new AppError(403, 'You do not have permission to do that.');
    }

    next();
  };

module.exports = { authenticate, authorize };
