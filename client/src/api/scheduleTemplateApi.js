import { request } from './apiClient'

export const getTemplateOfferings = (token, termId) =>
  request(`/schedule-templates/available-offerings?term=${encodeURIComponent(termId)}`, { token })

// Coordinators only (Req 28-30). A template is { id, academicTerm: { id, label }, major, semester,
// published, entries: [{ offering, course: { id, code, name, creditHours }, lecture, tutorial, lab }],
// totalCreditHours, assignedStudentCount }, where each slot is { id, type, groupNumber, day, startTime, endTime,
// room, maxCapacity, assignedStudentCount, remainingCapacity } or null.

// Resolves with { templates }.
export const getScheduleTemplates = (token, termId) =>
  request(`/schedule-templates${termId ? `?term=${encodeURIComponent(termId)}` : ''}`, { token })

// Req 28. `template` is { academicTerm, major, semester, studyGroup, entries: [{ offering, lecture, tutorial, lab }] }
// with slot ids. Resolves with { template }.
export const createScheduleTemplate = (token, template) =>
  request('/schedule-templates', { method: 'POST', body: template, token })

// Req 29. `changes` holds just the fields to change; `entries` replaces the whole course list.
export const updateScheduleTemplate = (token, id, changes) =>
  request(`/schedule-templates/${encodeURIComponent(id)}`, { method: 'PATCH', body: changes, token })

export const setScheduleTemplatePublication = (token, id, published) =>
  request(`/schedule-templates/${encodeURIComponent(id)}/publish`, { method: 'POST', body: { published }, token })

// Resolves with { students: [{ id, fullName, email, studentId, assignedTemplate: { id, studyGroup } | null }] }
export const getScheduleTemplateStudents = (token, id) =>
  request(`/schedule-templates/${encodeURIComponent(id)}/students`, { token })

// Req 30. Resolves with { assigned, unchanged, students, template } (fresh group details/count).
export const assignScheduleTemplateStudents = (token, id, studentIds) =>
  request(`/schedule-templates/${encodeURIComponent(id)}/students`, { method: 'POST', body: { studentIds }, token })

// Req 31 & 49. View Weekly Schedule
export const getWeeklySchedule = (token, studentId) =>
  request(`/schedule-templates/weekly${studentId ? `/${encodeURIComponent(studentId)}` : ''}`, { token })

// Req 32 & 33. View Registered Courses & Slot Details
export const getRegisteredCourses = (token) =>
  request('/schedule-templates/registered-courses', { token })

// Req 34. View Eligible Swap Groups
export const getEligibleSwapGroups = (token) =>
  request('/schedule-templates/eligible-swap-groups', { token })
