import { request } from './apiClient'

// Req 50-52: every advising student, optionally narrowed by `search` (ID, name or email) and the filters
// advisor, major, advisingReason, scheduleStatus and pendingRequestType. Blank values are left out.
// Resolves with { students, filterOptions }.
export const getAdvisingStudents = (token, filters = {}) => {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(filters)) {
    if (typeof value === 'string' && value.trim()) params.set(key, value.trim())
  }
  const query = params.toString()
  return request(`/advising-students${query ? `?${query}` : ''}`, { token })
}

// Req 53: resolves with { student }.
export const getAdvisingStudent = (token, id) => request(`/advising-students/${encodeURIComponent(id)}`, { token })
