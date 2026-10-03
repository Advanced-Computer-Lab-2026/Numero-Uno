import { request } from './apiClient'

// Resolves with { token, user: { id, fullName, email, role } }.
export const login = (email, password) =>
  request('/auth/login', { method: 'POST', body: { email, password } })
