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
