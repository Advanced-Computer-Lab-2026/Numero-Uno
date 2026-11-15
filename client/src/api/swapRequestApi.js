import { request } from './apiClient'

// Req 35-39: Normal Students' whole-schedule swap requests. The token alone says whose requests these are.
// A group is { id, major, semester, studyGroup }; an offered group adds { totalCreditHours, courses, slots } in the
// shape the weekly schedule uses.

// Req 38. Resolves with { submitted: [{ id, status, term, swapDeadline, currentGroup, desiredGroups, movedTo,
// closedReason, createdAt, completedAt, closedAt }], completed: [{ id, status, term, tookGroup, leftGroup,
// completedAt }] }, both newest first.
export const getMySwapRequests = (token) => request('/swap-requests/mine', { token })

// Req 36. Resolves with { requests: [{ id, term, swapDeadline, currentGroup, desiredGroups, createdAt }] }, oldest
// first. The requesters are never identified.
export const getOpenSwapRequests = (token) => request('/swap-requests/open', { token })

// Req 35. Resolves with { request } (Open).
export const submitSwapRequest = (token, desiredGroupIds) =>
  request('/swap-requests', { method: 'POST', body: { desiredGroupIds }, token })

// Req 37. Resolves with { swap: { term, movedFrom, movedTo, closedOwnRequest } }.
export const completeSwapRequest = (token, id) =>
  request(`/swap-requests/${encodeURIComponent(id)}/complete`, { method: 'POST', token })

// Req 39. Resolves with { request } (Withdrawn).
export const withdrawSwapRequest = (token, id) =>
  request(`/swap-requests/${encodeURIComponent(id)}/withdraw`, { method: 'POST', token })
