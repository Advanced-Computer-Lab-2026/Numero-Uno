import { request } from './apiClient'

// Resolves with { courses: [{ id, code, name, creditHours, type, faculty, majors: [{ major, semester }],
// seasons, prerequisites: [{ id, code, name }], createdAt, updatedAt }] }, sorted by code.
export const getCourses = (token) => request('/courses', { token })

// Administrators only (Req 18). Resolves with { course } (the created one).
export const createCourse = (token, course) => request('/courses', { method: 'POST', body: course, token })
