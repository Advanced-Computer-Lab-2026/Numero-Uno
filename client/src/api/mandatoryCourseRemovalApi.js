import { request } from './apiClient'

const BASE = '/mandatory-course-removal-requests'
export const createMandatoryCourseRemovalRequest = (token, body) => request(BASE, { method: 'POST', token, body })
export const getMandatoryCourseRemovalRequests = (token, filters = {}) => {
  const params = new URLSearchParams()
  Object.entries(filters).forEach(([key, value]) => { if (value) params.set(key, value) })
  return request(`${BASE}?${params}`, { token })
}
export const getMandatoryCourseRemovalFilterOptions = (token) => request(`${BASE}/filter-options`, { token })
export const getMandatoryCourseRemovalRequest = (token, id) => request(`${BASE}/${encodeURIComponent(id)}`, { token })
export const decideMandatoryCourseRemovalRequest = (token, id, decision, note) =>
  request(`${BASE}/${encodeURIComponent(id)}/decision`, { method: 'PATCH', token, body: { decision, note } })
