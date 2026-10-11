const bcrypt = require('bcryptjs');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const { normalizeEmail, isGucEmail, emailMatchesRole } = require('../utils/emailRules');
const { signToken } = require('./tokenService');

const INVALID_CREDENTIALS = 'Incorrect email or password.';

// Compared against when the email is unknown, so "no such user" takes as long as "wrong password".
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

const toPublicUser = (user) => ({
  id: user.id,
  fullName: user.fullName,
  email: user.email,
  role: user.role,
});

async function login({ email, password }) {
  if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
    throw new AppError(400, 'Please enter both your GUC email and your password.');
  }

  const normalizedEmail = normalizeEmail(email);
  if (!isGucEmail(normalizedEmail)) {
    throw new AppError(
      400,
      'Please use your GUC email (name@guc.edu.eg, or name@student.guc.edu.eg for students).',
    );
  }

  const user = await User.findOne({ email: normalizedEmail }).select('+password');
  const passwordMatches = await bcrypt.compare(password, user ? user.password : DUMMY_HASH);

  // Same message for "unknown email" and "wrong password" so accounts can't be enumerated.
  if (!user || !passwordMatches) throw new AppError(401, INVALID_CREDENTIALS);

  // Checked only after the password is right, so account status isn't revealed to strangers.
  if (!user.isActive) {
    throw new AppError(403, 'This account is inactive. Please contact the administrator.');
  }

  // Guards against bad data: e.g. a student-domain email stored on an advisor account.
  if (!emailMatchesRole(user.email, user.role)) {
    throw new AppError(
      403,
      'This email domain is not allowed for your account role. Please contact the administrator.',
    );
  }

  return { token: signToken(user), user: toPublicUser(user) };
}

// Req 3: one atomic $inc, so two simultaneous logouts can't lose an increment. Every token issued before
// this point (this device and any other) stops working on its next request.
async function logout(userId) {
  await User.updateOne({ _id: userId }, { $inc: { tokenVersion: 1 } });
  return { message: 'You have been logged out.' };
}

module.exports = { login, logout, toPublicUser };
