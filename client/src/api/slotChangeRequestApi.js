import { request } from './apiClient'

// Req 40-42: an Advising Student's own slot-change requests. The token alone says whose requests these are.
// A slot is { id, type, groupNumber, day, startTime, endTime, room }.

// Req 40 & 41. Resolves with:
//   schedule — { term, status, advisingDeadline, advisingDeadlinePassed, canRequest, unavailableReason,
//              slots: [{ course: { id, code, name }, componentType, slot, pendingRequestId }] }; `slots` lists the
//              schedule's assigned slots only while a request can be made (canRequest)
//   requests — [{ id, status, term, course, componentType, currentSlot, note,
//              response: { note, respondedAt, respondedBy: { fullName, role } } | null,
//              replacementSlot (Approved only) | null, createdAt, withdrawnAt }], newest first
export const getMySlotChangeRequests = (token) => request('/slot-change-requests/mine', { token })

// Req 40. Resolves with { request } (Pending).
export const submitSlotChangeRequest = (token, { courseId, componentType, currentSlotId, note }) =>
  request('/slot-change-requests', { method: 'POST', body: { courseId, componentType, currentSlotId, note }, token })

// Req 42. Resolves with { request } (Withdrawn).
export const withdrawSlotChangeRequest = (token, id) =>
  request(`/slot-change-requests/${encodeURIComponent(id)}/withdraw`, { method: 'POST', token })

// Req 43-45 (Advisor & Coordinator): list, search and filter advising-student slot-change requests.
// Optional query keys: search, status, advisor, course, submittedFrom, submittedTo.
// Resolves with { requests, filterOptions: { statuses, advisors, courses } }.
export const listSlotChangeRequests = (token, filters = {}) => {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(filters)) {
    if (typeof value === 'string' && value.trim()) params.set(key, value.trim())
  }
  const query = params.toString()
  return request(`/slot-change-requests${query ? `?${query}` : ''}`, { token })
}

// Req 46 & 47 (Advisor & Coordinator): open one request's details and compare current slot against alternatives.
export const getSlotChangeRequestDetail = (token, id) =>
  request(`/slot-change-requests/${encodeURIComponent(id)}`, { token })

// Req 48 (Advisor & Coordinator): approve (with replacementSlotId) or reject a pending request, with optional note.
export const decideSlotChangeRequest = (token, id, { decision, replacementSlotId, note }) =>
  request(`/slot-change-requests/${encodeURIComponent(id)}/decision`, {
    method: 'PATCH',
    token,
    body: {
      decision,
      ...(replacementSlotId ? { replacementSlotId } : {}),
      ...(note !== undefined ? { note } : {}),
    },
  })
