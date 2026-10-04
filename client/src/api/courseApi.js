import { request } from './apiClient'

// Resolves with { courses: [{ id, code, name, creditHours, type, faculty, majors: [{ major, semester }],
// seasons, prerequisites: [{ id, code, name }], createdAt, updatedAt }] }, sorted by code.
export const getCourses = (token) => request('/courses', { token })

// Administrators only (Req 18). Resolves with { course } (the created one).
export const createCourse = (token, course) => request('/courses', { method: 'POST', body: course, token })

// Administrators only (Req 20). `changes` holds just the fields to change; the rest keep their values.
// Resolves with { course } (the whole updated course).
export const updateCourse = (token, id, changes) =>
  request(`/courses/${encodeURIComponent(id)}`, { method: 'PATCH', body: changes, token })

// Administrators only (Req 21). Resolves with { course: { id, code } } (what was deleted). Rejected with a
// 409 while other courses list it as a prerequisite.
export const deleteCourse = (token, id) => request(`/courses/${encodeURIComponent(id)}`, { method: 'DELETE', token })
