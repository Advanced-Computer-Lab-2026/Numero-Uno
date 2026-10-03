// Mirrors server/utils/emailRules.js so mistakes are caught before a request is sent.
// The server still validates everything — this is only for faster feedback.
const STUDENT_EMAIL = /^[^\s@]+@student\.guc\.edu\.eg$/
const STAFF_EMAIL = /^[^\s@]+@guc\.edu\.eg$/

export const normalizeEmail = (email) => email.trim().toLowerCase()

export const isGucEmail = (email) => STUDENT_EMAIL.test(email) || STAFF_EMAIL.test(email)
