import { request } from './apiClient'

// Administrators only (Req 24). `choice` is { sourceAcademicYear, sourceSeason, targetTerm }. Resolves with
// { duplication: { source, target, copied: [{ id, course, slotCount }], skipped: [{ course, reason }],
// conflicts: [{ type: 'room' | 'instructor', room?, instructor?, offerings: [{ id, code }], message }],
// droppedInstructors: [{ offering: { id, code }, instructor: { id, fullName }, message }] } }.
export const duplicateOfferings = (token, choice) =>
  request('/offering-duplications', { method: 'POST', body: choice, token })
