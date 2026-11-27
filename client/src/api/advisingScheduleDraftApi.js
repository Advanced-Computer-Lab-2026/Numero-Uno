import { request } from './apiClient'

const BASE = '/advising-schedule-drafts'
export const getAdvisingScheduleContext = (token) => request(`${BASE}/context`, { token })
export const createAdvisingScheduleDraft = (token, studentId, academicTermId) =>
  request(BASE, { method: 'POST', token, body: { studentId, academicTermId } })
export const getAdvisingScheduleDraft = (token, id, signal) => request(`${BASE}/${encodeURIComponent(id)}`, { token, signal })
export const getEligibleDraftCourses = (token, id, signal) => request(`${BASE}/${encodeURIComponent(id)}/eligible-courses`, { token, signal })
export const getMandatoryDraftCourses = (token, id, signal) => request(`${BASE}/${encodeURIComponent(id)}/mandatory-courses`, { token, signal })
export const addMandatoryDraftCourse = (token, id, offeringId) =>
  request(`${BASE}/${encodeURIComponent(id)}/mandatory-courses`, { method: 'POST', token, body: { offeringId } })
export const addDraftCourse = (token, id, offeringId) =>
  request(`${BASE}/${encodeURIComponent(id)}/courses`, { method: 'POST', token, body: { offeringId } })
export const removeDraftCourse = (token, id, offeringId) =>
  request(`${BASE}/${encodeURIComponent(id)}/courses/${encodeURIComponent(offeringId)}`, { method: 'DELETE', token })
// Req 60: add the Bachelor Project and select its teaching season.
export const setBachelorProjectSeason = (token, id, season) =>
  request(`${BASE}/${encodeURIComponent(id)}/bachelor-project`, { method: 'PUT', token, body: { season } })

// Req 83+: submit an Advisor's extra-hours request for eligible courses in this schedule.
export const submitDraftExtraHours = (token, id, body) =>
  request(`/advising-drafts/${encodeURIComponent(id)}/extra-hours`, { method: 'POST', token, body })

// Req 82: reopen a processed schedule; the server requires and records the reason.
export const reopenAdvisingSchedule = (token, id, reason) =>
  request(`/advising-drafts/${encodeURIComponent(id)}/reopen`, { method: 'POST', token, body: { reason } })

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

// Req 80: mark a complete, valid schedule ready for the student's review. Resolves with { draft }.
export const markDraftReadyForReview = (token, id) =>
  request(`${BASE}/${encodeURIComponent(id)}/ready`, { method: 'POST', token, body: {} })

// Req 81: process (finalize) a schedule that is ready for review. Resolves with { draft }.
export const processAdvisingSchedule = (token, id) =>
  request(`${BASE}/${encodeURIComponent(id)}/process`, { method: 'POST', token, body: {} })

// Req 80 & 81: send a schedule that is ready for review back to Draft, with a reason. Resolves with { draft }.
export const sendScheduleBackToDraft = (token, id, reason) =>
  request(`${BASE}/${encodeURIComponent(id)}/return-to-draft`, { method: 'POST', token, body: { reason } })
