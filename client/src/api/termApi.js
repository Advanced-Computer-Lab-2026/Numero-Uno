import { request } from './apiClient'

// Resolves with { terms: [{ id, season, academicYear, label, termStart, termEnd, teachingStart, teachingEnd,
// advisingDeadline, swapDeadline, createdAt, updatedAt }] }, newest first. Calendar days are "YYYY-MM-DD";
// the two deadlines are ISO date-times.
export const getTerms = (token) => request('/terms', { token })

// Administrators only (Req 16). Resolves with { term } (the created one).
export const createTerm = (token, term) => request('/terms', { method: 'POST', body: term, token })

// Administrators only (Req 17). `changes` holds just the fields to change; the rest keep their values.
// Resolves with { term } (the whole updated term).
export const updateTerm = (token, id, changes) =>
  request(`/terms/${encodeURIComponent(id)}`, { method: 'PATCH', body: changes, token })
