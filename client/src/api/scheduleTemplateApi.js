import { request } from './apiClient'

// Coordinators only (Req 28). A template is { id, academicTerm: { id, label }, major, semester, studyGroup,
// published, entries: [{ offering, course: { id, code, name, creditHours }, lecture, tutorial, lab }],
// totalCreditHours }, where each slot is { id, type, groupNumber, day, startTime, endTime,
// room, maxCapacity, assignedStudentCount, remainingCapacity } or null.

// Resolves with { templates }.
export const getScheduleTemplates = (token, termId) =>
  request(`/schedule-templates${termId ? `?term=${encodeURIComponent(termId)}` : ''}`, { token })

// Req 28. `template` is { academicTerm, major, semester, studyGroup, entries: [{ offering, lecture, tutorial, lab }] }
// with slot ids. Resolves with { template }.
export const createScheduleTemplate = (token, template) =>
  request('/schedule-templates', { method: 'POST', body: template, token })

