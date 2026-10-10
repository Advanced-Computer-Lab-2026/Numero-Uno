import { request } from './apiClient'

// Resolves with { profile }: { fullName, email, role } for everyone, plus a `student` block
// ({ studentId, studentType, major, currentSemester, academicStanding, advisor, scheduleStatus })
// for students. The server decides whose profile it is from the token; nothing about the user is sent.
export const getMyProfile = (token) => request('/users/me', { token })

// Req 6-8 (Coordinator, Administrator). Resolves with { students }. `filters` may hold search, role (student
// type), advisor, major, currentSemester, academicStanding, scheduleStatus, blockingStep and isActive; empty
// ones are left out.
export const getStudents = (token, filters = {}) => {
  const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value !== '' && value != null)).toString()
  return request(`/users/students${query ? `?${query}` : ''}`, { token })
}

// Req 9. Resolves with { student }.
export const getStudentDetails = (token, id) => request(`/users/students/${encodeURIComponent(id)}`, { token })

// Req 8. Resolves with { filters: { studentTypes, advisors, majors, academicStandings, scheduleStatuses, blockingSteps } }.
export const getStudentFilters = (token) => request('/users/students/filters', { token })

// Req 10: Administrator-only account access management.
export const getAccountManagementUsers = (token) => request('/users/account-management', { token })

export const setAccountActiveStatus = (token, userId, isActive) =>
  request(`/users/${encodeURIComponent(userId)}/active`, {
    method: 'PATCH',
    token,
    body: { isActive },
  })

// Req 14: Coordinators assign (or replace) the advisor of one advising student.
export const assignAdvisor = (token, studentId, advisorId) =>
  request(`/users/students/${encodeURIComponent(studentId)}/advisor`, {
    method: 'PATCH',
    token,
    body: { advisorId },
  })
