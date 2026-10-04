import { request } from './apiClient'

// Resolves with { profile }: { fullName, email, role } for everyone, plus a `student` block
// ({ studentId, studentType, major, currentSemester, academicStanding, advisor, scheduleStatus })
// for students. The server decides whose profile it is from the token; nothing about the user is sent.
export const getMyProfile = (token) => request('/users/me', { token })

// Req 10: Administrator-only account access management.
export const getAccountManagementUsers = (token) => request('/users/account-management', { token })

export const setAccountActiveStatus = (token, userId, isActive) =>
  request(`/users/${encodeURIComponent(userId)}/active`, {
    method: 'PATCH',
    token,
    body: { isActive },
  })
