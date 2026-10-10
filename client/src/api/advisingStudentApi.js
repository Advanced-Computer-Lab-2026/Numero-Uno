import { request } from './apiClient'

// Req 50-52: every advising student, optionally narrowed by `search` (ID, name or email) and the filters
// advisor, major, advisingReason, scheduleStatus and pendingRequestType. Blank values are left out.
// Resolves with { students, filterOptions }.
export const getAdvisingStudents = (token, filters = {}) => {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(filters)) {
    if (typeof value === 'string' && value.trim()) params.set(key, value.trim())
  }
  const query = params.toString()
  return request(`/advising-students${query ? `?${query}` : ''}`, { token })
}

// Req 53: resolves with { student }.
export const getAdvisingStudent = (token, id) => request(`/advising-students/${encodeURIComponent(id)}`, { token })

// Req 55: advising students an Advisor or Coordinator can pick a transcript for. Resolves with { students }.
export const getTranscriptStudents = (token, search = '') => {
  const query = search.trim() ? `?${new URLSearchParams({ search: search.trim() })}` : ''
  return request(`/advising-students/transcript/students${query}`, { token })
}

// Req 55: resolves with { years }, newest first.
export const getTranscriptAcademicYears = (token, studentId) =>
  request(`/advising-students/${encodeURIComponent(studentId)}/transcript/years`, { token })

// Req 55: resolves with { transcript }.
export const getStudentTranscript = (token, studentId, academicYear) =>
  request(
    `/advising-students/${encodeURIComponent(studentId)}/transcript?${new URLSearchParams({ academicYear })}`,
    { token },
  )
