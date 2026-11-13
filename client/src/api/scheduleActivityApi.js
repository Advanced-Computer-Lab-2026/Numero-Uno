import { request } from './apiClient'

// Req 123 (Coordinator and Administrator only). An entry is { id, student: { id, studentId, fullName },
// action: 'processed' | 'reopened', scheduleVersion, staff: { fullName, email, role }, reason, createdAt }.
// The history is read-only: the server records entries itself, so there is nothing here to create or edit one.

// Every advising student's entries, newest first. Resolves with { entries, total }.
export const getScheduleActivity = (token) => request('/schedule-activity', { token })

// One advising student's entries, newest first. Resolves with { student, entries, total }.
export const getStudentScheduleActivity = (token, studentId) =>
  request(`/schedule-activity/students/${encodeURIComponent(studentId)}`, { token })
