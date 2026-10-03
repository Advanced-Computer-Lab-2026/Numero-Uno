// Requirements for a NEW password (set during password reset). Mirrored in client/src/utils/passwordRules.js
// so the form can explain problems before a request is sent; the server still enforces them.
const MIN_LENGTH = 8;
const MAX_BYTES = 72; // bcrypt ignores everything after 72 bytes, so longer passwords would be silently truncated

const PASSWORD_REQUIREMENTS = `At least ${MIN_LENGTH} characters, with at least one letter and one number.`;

// Returns a list of plain-language problems; empty means the password is acceptable.
function getPasswordProblems(password) {
  const problems = [];
  if (password.length < MIN_LENGTH) problems.push(`Use at least ${MIN_LENGTH} characters.`);
  if (Buffer.byteLength(password) > MAX_BYTES) problems.push('Use a shorter password (72 bytes at most).');
  if (!/[A-Za-z]/.test(password)) problems.push('Include at least one letter.');
  if (!/\d/.test(password)) problems.push('Include at least one number.');
  return problems;
}

module.exports = { PASSWORD_REQUIREMENTS, getPasswordProblems };
