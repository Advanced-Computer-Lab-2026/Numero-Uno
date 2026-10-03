const crypto = require('crypto');
const bcrypt = require('bcryptjs');

const OTP_LENGTH = 6;
const OTP_TTL_MINUTES = 10;
// A 6-digit code has only 1,000,000 possibilities, so guesses must be capped per code.
const OTP_MAX_ATTEMPTS = 5;

const BCRYPT_ROUNDS = 10;
const OTP_PATTERN = new RegExp(`^\\d{${OTP_LENGTH}}$`);

// Compared against when there is no real OTP, so "no such code" takes as long as "wrong code".
const DUMMY_HASH = bcrypt.hashSync('000000', BCRYPT_ROUNDS);

// crypto.randomInt is uniformly random (Math.random is predictable and must not be used for this).
const generateOtp = () => String(crypto.randomInt(0, 10 ** OTP_LENGTH)).padStart(OTP_LENGTH, '0');

const hashOtp = (otp) => bcrypt.hash(otp, BCRYPT_ROUNDS);

const isWellFormedOtp = (otp) => typeof otp === 'string' && OTP_PATTERN.test(otp);

// Creates a fresh code. `otp` goes in the email; only `otpHash` and `expiresAt` are stored.
async function issueOtp(now = Date.now()) {
  const otp = generateOtp();
  return {
    otp,
    otpHash: await hashOtp(otp),
    expiresAt: new Date(now + OTP_TTL_MINUTES * 60 * 1000),
  };
}

// Always runs one bcrypt comparison (against a dummy hash if needed) to keep timing uniform.
async function verifyOtp(otp, otpHash) {
  const matches = await bcrypt.compare(isWellFormedOtp(otp) ? otp : '', otpHash || DUMMY_HASH);
  return Boolean(otpHash) && isWellFormedOtp(otp) && matches;
}

const isExpired = (expiresAt, now = Date.now()) => !expiresAt || expiresAt.getTime() <= now;

module.exports = {
  OTP_LENGTH,
  OTP_TTL_MINUTES,
  OTP_MAX_ATTEMPTS,
  generateOtp,
  hashOtp,
  issueOtp,
  verifyOtp,
  isExpired,
};
