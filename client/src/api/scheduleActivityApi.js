import { request } from './apiClient'

// Req 123 (Coordinator and Administrator only). An entry is { id, student: { id, studentId, fullName },
// action: 'processed' | 'reopened', scheduleVersion, staff: { fullName, email, role }, reason, createdAt }.
// The history is read-only: the server records entries itself, so there is nothing here to create or edit one.

// Req 124 & 125: `filters` is { action, from, to, search }, each optional. `search` is text to look for in the
// student ID and the staff member's name and GUC email. `from` and `to` are days as a date input gives
// them (YYYY-MM-DD) and mean whole days in the viewer's own time zone, so they are sent as the exact
// moments that day starts and ends here. Empty values are left out.
const startOfDay = (day) => new Date(`${day}T00:00:00`)
const endOfDay = (day) => new Date(`${day}T23:59:59.999`)

function filterQuery({ action, from, to, search } = {}) {
  const params = new URLSearchParams()
  if (action) params.set('action', action)
  if (from) params.set('from', startOfDay(from).toISOString())
  if (to) params.set('to', endOfDay(to).toISOString())
  if (search) params.set('search', search)
  const query = params.toString()
  return query ? `?${query}` : ''
}

// Every advising student's entries, newest first. Resolves with { entries, total }.
export const getScheduleActivity = (token, filters) => request(`/schedule-activity${filterQuery(filters)}`, { token })

// One advising student's entries, newest first. Resolves with { student, entries, total }.
export const getStudentScheduleActivity = (token, studentId, filters) =>
  request(`/schedule-activity/students/${encodeURIComponent(studentId)}${filterQuery(filters)}`, { token })
