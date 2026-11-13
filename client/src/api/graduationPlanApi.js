import { request } from './apiClient'

// Req 103: what an Advisor plans with for one assigned advising student. Resolves with
// { student, terms: [{ season, academicYear, label, creditLimit }], remainingCourses, electives, existingPlanId, hasPlan }.
export const getPlanningOptions = (token, studentId) =>
  request(`/graduation-plans/planning/${encodeURIComponent(studentId)}`, { token })

// Req 103: `terms` is [{ season, academicYear, courses: [courseId] }]. Resolves with { plan }.
export const createGraduationPlan = (token, { studentId, terms }) =>
  request('/graduation-plans', { method: 'POST', token, body: { studentId, terms } })

// Req 106: the signed-in Advisor's private drafts. Resolves with { plans }.
export const getMyDraftPlans = (token) => request('/graduation-plans/drafts', { token })

// Req 110: submitted plans and their statuses (an Advisor's own; every one for a Coordinator).
// Resolves with { plans }.
export const getSubmittedPlans = (token) => request('/graduation-plans', { token })

// Resolves with { plan }.
export const getGraduationPlan = (token, id) => request(`/graduation-plans/${encodeURIComponent(id)}`, { token })

// Req 104: replace a draft's placements (same shape as creating). Resolves with { plan }.
export const updateGraduationPlan = (token, id, terms) =>
  request(`/graduation-plans/${encodeURIComponent(id)}`, { method: 'PATCH', token, body: { terms } })

// Req 105: delete a draft. Resolves with { deleted: true }.
export const deleteGraduationPlan = (token, id) =>
  request(`/graduation-plans/${encodeURIComponent(id)}`, { method: 'DELETE', token })

// Req 107: submit a finished draft for the Coordinator's decision. Resolves with { plan }.
export const submitGraduationPlan = (token, id) =>
  request(`/graduation-plans/${encodeURIComponent(id)}/submit`, { method: 'POST', token })
