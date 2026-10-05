import { request } from './apiClient'

export const lookupAdvisor = (token, email) =>
  request(`/advisors/lookup?email=${encodeURIComponent(email)}`, { token })

export const getAdvisors = (token) => request('/advisors', { token })

export const addAdvisor = (token, email) => request('/advisors', { method: 'POST', token, body: { email } })

export const removeAdvisor = (token, advisorId) =>
  request(`/advisors/${encodeURIComponent(advisorId)}`, { method: 'DELETE', token })
