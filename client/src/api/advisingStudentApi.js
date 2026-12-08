import { ApiError, request } from './apiClient'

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

// Req 56: downloads the transcript PDF and resolves with it as a Blob. `request` only handles JSON, so this
// fetches directly; error responses still use the API's JSON envelope.
export async function downloadTranscriptPdf(token, studentId, academicYear) {
  const baseUrl = import.meta.env.VITE_API_URL ?? 'http://localhost:5000/api'
  const path = `/advising-students/${encodeURIComponent(studentId)}/transcript/pdf?${new URLSearchParams({ academicYear })}`

  let response
  try {
    response = await fetch(`${baseUrl}${path}`, { headers: { Authorization: `Bearer ${token}` } })
  } catch {
    throw new ApiError('Cannot reach the server. Check your connection and try again.', 0)
  }

  if (!response.ok) {
    const payload = await response.json().catch(() => null)
    throw new ApiError(payload?.error ?? 'Could not download the transcript. Please try again.', response.status)
  }
  return response.blob()
}

// Req 54: resolves with { student } including completedHours and academicHistory.
export const getAcademicHistory = (token, studentId) =>
  request(`/advising-students/${encodeURIComponent(studentId)}/academic-history`, { token })

// Req 61: resolves with { courses }, the failed and unattended mandatory-course candidates.
export const getMandatoryCourses = (token, studentId) =>
  request(`/advising-students/${encodeURIComponent(studentId)}/mandatory-courses`, { token })

// Req 118: sends a probation warning email after two consecutive probation semesters.
export const sendProbationWarning = (token, studentId) =>
  request(`/advising-students/${encodeURIComponent(studentId)}/probation-warning`, {
    method: 'POST',
    token,
  })
// Graduation Time Machine: resolves with { student, currentTerm, creditLimit, creditLimitKnown, electivesRequired,
// courses }, each course with its status ('completed', 'current', 'failed', 'exit_exam' or 'not_taken'),
// recommended semester, seasons and prerequisite ids. Read-only.
export const getTimeMachine = (token, studentId) =>
  request(`/advising-students/${encodeURIComponent(studentId)}/time-machine`, { token })
