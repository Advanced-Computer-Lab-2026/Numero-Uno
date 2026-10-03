const User = require('../models/User');
const AppError = require('../utils/AppError');
const { normalizeEmail, isGucEmail } = require('../utils/emailRules');
const { PASSWORD_REQUIREMENTS, getPasswordProblems } = require('../utils/passwordRules');
const otpService = require('./otpService');
const mailService = require('./mailService');

// Same text whether or not the account exists, so this endpoint can't be used to find valid emails.
const REQUEST_ACCEPTED_MESSAGE =
  'If that email belongs to an active account, we have sent a 6-digit code to it.';

// One message for every way a code can be bad (unknown email, wrong, expired, used, too many tries),
// so it reveals nothing about the account.
const INVALID_OTP_MESSAGE = 'That code is invalid or has expired. Request a new code and try again.';

const NO_OTP_FIELDS = { resetOtpHash: 1, resetOtpExpires: 1, resetOtpAttempts: 1 };
const WITH_OTP_FIELDS = '+resetOtpHash +resetOtpExpires +resetOtpAttempts';

// Only the email *format* is checked here (like login); that says nothing about which accounts exist.
function parseEmail(email) {
  if (typeof email !== 'string' || !email.trim()) {
    throw new AppError(400, 'Please enter your GUC email.');
  }
  const normalizedEmail = normalizeEmail(email);
  if (!isGucEmail(normalizedEmail)) {
    throw new AppError(
      400,
      'Please use your GUC email (name@guc.edu.eg, or name@student.guc.edu.eg for students).',
    );
  }
  return normalizedEmail;
}

const clearOtp = (userId) => User.updateOne({ _id: userId }, { $unset: NO_OTP_FIELDS });

async function requestReset({ email }) {
  const normalizedEmail = parseEmail(email);

  const user = await User.findOne({ email: normalizedEmail, isActive: true });
  if (!user) {
    // Do the same expensive work as the real path so response time doesn't reveal the email is unknown.
    await otpService.issueOtp();
    return { message: REQUEST_ACCEPTED_MESSAGE };
  }

  // Overwriting the stored hash is what invalidates any earlier, still-unused code.
  const { otp, otpHash, expiresAt } = await otpService.issueOtp();
  await User.updateOne(
    { _id: user._id },
    { $set: { resetOtpHash: otpHash, resetOtpExpires: expiresAt, resetOtpAttempts: 0 } },
  );

  // Not awaited: SMTP is slow, and waiting would make "account exists" visibly slower than "it doesn't".
  mailService
    .sendPasswordResetOtp({
      to: user.email,
      fullName: user.fullName,
      otp,
      expiresInMinutes: otpService.OTP_TTL_MINUTES,
    })
    .catch((err) => console.error(`[mail] Could not send the reset code to ${user.email}:`, err.message));

  return { message: REQUEST_ACCEPTED_MESSAGE };
}

async function resetPassword({ email, otp, newPassword }) {
  if (typeof email !== 'string' || typeof otp !== 'string' || typeof newPassword !== 'string') {
    throw new AppError(400, 'Please enter your GUC email, the 6-digit code and a new password.');
  }
  const normalizedEmail = parseEmail(email);

  // Checked before the code is touched, so a weak password doesn't use up the user's code or attempts.
  if (getPasswordProblems(newPassword).length > 0) {
    throw new AppError(400, `Your new password is too weak. ${PASSWORD_REQUIREMENTS}`);
  }

  // Counts this guess *before* checking it, in one atomic step. At most OTP_MAX_ATTEMPTS guesses are
  // ever checked per code, even if many requests arrive at the same moment.
  const user = await User.findOneAndUpdate(
    {
      email: normalizedEmail,
      isActive: true,
      resetOtpHash: { $ne: null },
      resetOtpAttempts: { $lt: otpService.OTP_MAX_ATTEMPTS },
    },
    { $inc: { resetOtpAttempts: 1 } },
    { returnDocument: 'after' },
  ).select(WITH_OTP_FIELDS);

  const matches = await otpService.verifyOtp(otp, user?.resetOtpHash); // runs even if user is null
  if (!user) throw new AppError(400, INVALID_OTP_MESSAGE);

  if (otpService.isExpired(user.resetOtpExpires)) {
    await clearOtp(user._id);
    throw new AppError(400, INVALID_OTP_MESSAGE);
  }

  if (!matches) {
    if (user.resetOtpAttempts >= otpService.OTP_MAX_ATTEMPTS) await clearOtp(user._id);
    throw new AppError(400, INVALID_OTP_MESSAGE);
  }

  // Single-use: whoever removes the hash first wins, so a replayed or concurrent request with the
  // same code finds nothing to remove and is rejected.
  const claimed = await User.updateOne(
    { _id: user._id, resetOtpHash: user.resetOtpHash },
    { $unset: NO_OTP_FIELDS },
  );
  if (claimed.modifiedCount !== 1) throw new AppError(400, INVALID_OTP_MESSAGE);

  user.password = newPassword; // the model's pre-save hook hashes it
  await user.save();

  return { message: 'Your password has been reset. You can now log in with your new password.' };
}

module.exports = { requestReset, resetPassword, REQUEST_ACCEPTED_MESSAGE, INVALID_OTP_MESSAGE };
