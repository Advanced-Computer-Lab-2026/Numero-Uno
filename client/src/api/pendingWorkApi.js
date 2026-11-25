import { request } from './apiClient'

// Req 122 (Coordinator only). Resolves with { term, terms, generatedAt, students }:
//   term     { id, label, advisingDeadline, swapDeadline } — the term shown (null when no term exists)
//   terms    [{ id, label }] — every term, newest first, for the term picker
//   students [{ id, studentId, fullName, email, major, semester, studentType: 'Normal Student' | 'Advising Student',
//              advisor: { id, fullName, email } | null, workflowStatus, blockingStep, waitingOn,
//              requests: [{ id, type, status, waitingOn, submittedAt, summary }] , ... }]
// The dashboard is read-only: every status is worked out by the server from completed actions.
export const getPendingWork = (token, termId) =>
  request(`/pending-work${termId ? `?term=${encodeURIComponent(termId)}` : ''}`, { token })
