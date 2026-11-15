import { request } from './apiClient'

const BASE = '/advising-schedule-drafts'
export const getAdvisingScheduleContext = (token) => request(`${BASE}/context`, { token })
export const createAdvisingScheduleDraft = (token, studentId, academicTermId) =>
  request(BASE, { method: 'POST', token, body: { studentId, academicTermId } })
export const getAdvisingScheduleDraft = (token, id) => request(`${BASE}/${encodeURIComponent(id)}`, { token })
export const getEligibleDraftCourses = (token, id) => request(`${BASE}/${encodeURIComponent(id)}/eligible-courses`, { token })
export const addDraftCourse = (token, id, offeringId) =>
  request(`${BASE}/${encodeURIComponent(id)}/courses`, { method: 'POST', token, body: { offeringId } })
export const removeDraftCourse = (token, id, offeringId) =>
  request(`${BASE}/${encodeURIComponent(id)}/courses/${encodeURIComponent(offeringId)}`, { method: 'DELETE', token })
export const saveAdvisingScheduleDraft = (token, id) =>
  request(`${BASE}/${encodeURIComponent(id)}/save`, { method: 'PATCH', token, body: {} })

// Req 75: a draft course's lecture, tutorial and lab groups with remaining seats.
export const getDraftCourseSlots = (token, id, offeringId) =>
  request(`${BASE}/${encodeURIComponent(id)}/courses/${encodeURIComponent(offeringId)}/slots`, { token })

// Req 76 & 77: choose or change a draft course's lecture, tutorial or lab group. Resolves with { draft }.
export const chooseDraftCourseSlot = (token, id, offeringId, type, slotId) =>
  request(`${BASE}/${encodeURIComponent(id)}/courses/${encodeURIComponent(offeringId)}/slots/${encodeURIComponent(type)}`, { method: 'PUT', token, body: { slotId } })

// Req 78: remove a draft course's chosen lecture, tutorial or lab group. Resolves with { draft }.
export const removeDraftCourseSlot = (token, id, offeringId, type) =>
  request(`${BASE}/${encodeURIComponent(id)}/courses/${encodeURIComponent(offeringId)}/slots/${encodeURIComponent(type)}`, { method: 'DELETE', token })
