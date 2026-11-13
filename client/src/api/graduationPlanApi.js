import { request } from './apiClient'

// Req 103: what an Advisor plans with for one assigned advising student. Resolves with
// { student, terms: [{ season, academicYear, label, creditLimit }], remainingCourses, electives, existingPlanId, hasPlan }.
export const getPlanningOptions = (token, studentId) =>
  request(`/graduation-plans/planning/${encodeURIComponent(studentId)}`, { token })

// Req 103: `terms` is [{ season, academicYear, courses: [courseId] }]. Resolves with { plan }.
export const createGraduationPlan = (token, { studentId, terms }) =>
  request('/graduation-plans', { method: 'POST', token, body: { studentId, terms } })

// Resolves with { plan }.
export const getGraduationPlan = (token, id) => request(`/graduation-plans/${encodeURIComponent(id)}`, { token })
