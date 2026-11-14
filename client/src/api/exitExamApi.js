import { request } from './apiClient'

// Req 108 (Advisor). A request is { id, student: { id, studentId, fullName }, course: { id, code, name, creditHours },
// reason, status: 'pending' | 'approved' | 'rejected', requestedBy: { id, fullName, email }, createdAt, updatedAt }.

// Resolves with { student, eligibility: { eligible, course, failedCourseCount, message }, requests } (newest first).
export const getExitExamRequests = (token, studentId) =>
  request(`/exit-exam-requests/students/${encodeURIComponent(studentId)}`, { token })

// Asks for an exit exam for the student's single remaining failed course. Resolves with { request }.
export const createExitExamRequest = (token, studentId, { courseId, reason }) =>
  request(`/exit-exam-requests/students/${encodeURIComponent(studentId)}`, {
    method: 'POST',
    token,
    body: { courseId, reason },
  })

// Req 109 (Coordinator). A decided request also has response: { note, decidedBy: { id, fullName, email }, decidedAt }.

// Every request, pending first. `status` ('pending' | 'approved' | 'rejected') narrows it. Resolves with { requests }.
export const getAllExitExamRequests = (token, status = '') =>
  request(`/exit-exam-requests${status ? `?${new URLSearchParams({ status })}` : ''}`, { token })

// `decision` is 'approve' or 'reject'; `note` is required. Resolves with { request }.
export const decideExitExamRequest = (token, id, { decision, note }) =>
  request(`/exit-exam-requests/${encodeURIComponent(id)}/decision`, { method: 'PATCH', token, body: { decision, note } })

// Req 115 (Advising Student): the exit-exam requests submitted for the logged-in student, newest first,
// each with its status and the Coordinator's response (null while pending). Resolves with { requests }.
export const getMyExitExamRequests = (token) => request('/exit-exam-requests/mine', { token })
