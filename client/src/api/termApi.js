import { request } from './apiClient'

// Resolves with { terms: [{ id, season, academicYear, label, termStart, termEnd, teachingStart, teachingEnd,
// advisingDeadline, swapDeadline, createdAt, updatedAt }] }, newest first. Calendar days are "YYYY-MM-DD";
// the two deadlines are ISO date-times.
export const getTerms = (token) => request('/terms', { token })

// Administrators only (Req 16). Resolves with { term } (the created one).
export const createTerm = (token, term) => request('/terms', { method: 'POST', body: term, token })
