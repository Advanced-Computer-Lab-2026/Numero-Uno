import { request } from './apiClient'

// Req 57: resolves with { term, preferences }; preferences is null until the student submits some.
export const getMyPreferences = (token) => request('/scheduling-preferences/me', { token })

// Req 57: `items` in priority order (first = highest) plus an optional note. Resolves like getMyPreferences.
export const saveMyPreferences = (token, { items, note }) =>
  request('/scheduling-preferences/me', { method: 'PUT', token, body: { items, note } })

// Req 58: an advising student's preferences for Advisors and Coordinators; resolves like getMyPreferences.
export const getStudentPreferences = (token, studentId) =>
  request(`/scheduling-preferences/students/${encodeURIComponent(studentId)}`, { token })
