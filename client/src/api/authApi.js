import { request } from './apiClient'

// Resolves with { token, user: { id, fullName, email, role } }.
export const login = (email, password) =>
  request('/auth/login', { method: 'POST', body: { email, password } })

// Invalidates every token the user holds on the server. Resolves with { message }.
export const logout = (token) => request('/auth/logout', { method: 'POST', token })

// Asks for a one-time code to be emailed. Resolves with { message }; the answer is the same
// whether or not the email belongs to an account.
export const requestPasswordReset = (email) =>
  request('/auth/forgot-password', { method: 'POST', body: { email } })

// Resolves with { message }; rejects with an ApiError if the code is wrong/expired or the password is too weak.
export const resetPassword = (email, otp, newPassword) =>
  request('/auth/reset-password', { method: 'POST', body: { email, otp, newPassword } })
