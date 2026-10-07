import { request } from './apiClient'

export const getCourseOfferings = (token, termId) =>
  request(`/course-offerings${termId ? `?term=${encodeURIComponent(termId)}` : ''}`, { token })

export const getCourseOffering = (token, id) =>
  request(`/course-offerings/${encodeURIComponent(id)}`, { token })

export const getOfferingInstructors = (token) => request('/course-offerings/instructors', { token })

export const createCourseOffering = (token, offering) =>
  request('/course-offerings', { method: 'POST', body: offering, token })

export const updateCourseOffering = (token, id, changes) =>
  request(`/course-offerings/${encodeURIComponent(id)}`, { method: 'PATCH', body: changes, token })

export const deleteCourseOffering = (token, id) =>
  request(`/course-offerings/${encodeURIComponent(id)}`, { method: 'DELETE', token })

export const addOfferingSlot = (token, id, slot) =>
  request(`/course-offerings/${encodeURIComponent(id)}/slots`, { method: 'POST', body: slot, token })

export const updateOfferingSlot = (token, id, slotId, changes) =>
  request(`/course-offerings/${encodeURIComponent(id)}/slots/${encodeURIComponent(slotId)}`, {
    method: 'PATCH',
    body: changes,
    token,
  })

export const deleteOfferingSlot = (token, id, slotId) =>
  request(`/course-offerings/${encodeURIComponent(id)}/slots/${encodeURIComponent(slotId)}`, {
    method: 'DELETE',
    token,
  })

export const setOfferingPublication = (token, academicTerm, published, offering) =>
  request('/course-offerings/publish', {
    method: 'POST',
    body: { academicTerm, published, ...(offering ? { offering } : {}) },
    token,
  })
