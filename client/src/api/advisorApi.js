import { request } from './apiClient'

export const lookupAdvisor = (token, email) =>
  request(`/advisors/lookup?email=${encodeURIComponent(email)}`, { token })

export const getAdvisors = (token) => request('/advisors', { token })

export const addAdvisor = (token, email) => request('/advisors', { method: 'POST', token, body: { email } })

export const removeAdvisor = (token, advisorId) =>
  request(`/advisors/${encodeURIComponent(advisorId)}`, { method: 'DELETE', token })

// Advisor Workload Balancer: a preview of an even split (changes nothing), applying the chosen moves, and undoing them.
// A move is { studentId, fromAdvisorId (or null), toAdvisorId }.
export const getBalancePreview = (token) => request('/advisors/balance', { token })

export const applyBalance = (token, moves) => request('/advisors/balance', { method: 'POST', token, body: { moves } })

export const undoBalance = (token, moves) => request('/advisors/balance/undo', { method: 'POST', token, body: { moves } })
