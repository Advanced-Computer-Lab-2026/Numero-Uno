import { request } from './apiClient'

// Resolves with { profile }: { fullName, email, role } for everyone, plus a `student` block
// ({ studentId, studentType, major, currentSemester, academicStanding, advisor, scheduleStatus })
// for students. The server decides whose profile it is from the token; nothing about the user is sent.
export const getMyProfile = (token) => request('/users/me', { token })
