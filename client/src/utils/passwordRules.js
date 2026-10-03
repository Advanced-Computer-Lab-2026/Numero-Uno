// Mirrors server/utils/passwordRules.js so problems are explained before a request is sent.
// The server still enforces the rules — this is only for faster feedback.
const MIN_LENGTH = 8
const MAX_BYTES = 72 // bcrypt ignores everything after 72 bytes

export const PASSWORD_REQUIREMENTS = `At least ${MIN_LENGTH} characters, with at least one letter and one number.`

// Returns a list of plain-language problems; empty means the password is acceptable.
export function getPasswordProblems(password) {
  const problems = []
  if (password.length < MIN_LENGTH) problems.push(`Use at least ${MIN_LENGTH} characters.`)
  if (new TextEncoder().encode(password).length > MAX_BYTES) problems.push('Use a shorter password (72 bytes at most).')
  if (!/[A-Za-z]/.test(password)) problems.push('Include at least one letter.')
  if (!/\d/.test(password)) problems.push('Include at least one number.')
  return problems
}
