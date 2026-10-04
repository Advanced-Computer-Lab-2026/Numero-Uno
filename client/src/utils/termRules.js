// Mirrors server/utils/termRules.js so problems are explained before a request is sent.
// The server still enforces the rules — this is only for faster feedback.
export const SEASONS = ['Winter', 'Spring', 'Summer']

const ACADEMIC_YEAR = /^(\d{4})\/(\d{4})$/
const DAY_MS = 24 * 60 * 60 * 1000

// "2026/2027": two consecutive years, the way one academic year runs from Winter to Summer.
export function isValidAcademicYear(value) {
  const match = ACADEMIC_YEAR.exec(value)
  return Boolean(match) && Number(match[2]) === Number(match[1]) + 1
}

// A date input's value ("2026-09-20") as midnight UTC, the way the server stores calendar days.
export const dayToDate = (day) => new Date(`${day}T00:00:00.000Z`)

// A datetime-local input's value ("2026-09-25T23:59") is in the user's own time zone; this is that exact
// moment, which is what gets sent to the server (as an ISO string).
export const localDateTimeToDate = (value) => new Date(value)

const pad = (n) => String(n).padStart(2, '0')

// The reverse, for filling in the edit form: a stored deadline (ISO) as a datetime-local value in the
// user's own time zone. Seconds are dropped, as the input has none.
export function isoToLocalDateTime(isoString) {
  const date = new Date(isoString)
  if (Number.isNaN(date.getTime())) return ''
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

// True for a moment that has already passed (used to warn about a deadline set in the past).
export const isPast = (date, now = new Date()) => date.getTime() < now.getTime()

// Every way the (already converted) dates fail to fit together, as [{ field, message }]; empty when they fit.
// A deadline may be any time up to the end of the last teaching day.
export function getDateOrderProblems({ termStart, termEnd, teachingStart, teachingEnd, advisingDeadline, swapDeadline }) {
  const problems = []
  if (termEnd <= termStart) problems.push({ field: 'termEnd', message: 'Term end must be after term start.' })
  if (teachingStart < termStart) {
    problems.push({ field: 'teachingStart', message: 'Teaching start must be on or after term start.' })
  }
  if (teachingEnd > termEnd) problems.push({ field: 'teachingEnd', message: 'Teaching end must be on or before term end.' })
  if (teachingEnd <= teachingStart) {
    problems.push({ field: 'teachingEnd', message: 'Teaching end must be after teaching start.' })
  }
  const afterLastTeachingDay = teachingEnd.getTime() + DAY_MS
  if (advisingDeadline.getTime() >= afterLastTeachingDay) {
    problems.push({ field: 'advisingDeadline', message: 'Advising deadline must be on or before teaching end.' })
  }
  if (swapDeadline.getTime() >= afterLastTeachingDay) {
    problems.push({ field: 'swapDeadline', message: 'Swap deadline must be on or before teaching end.' })
  }
  return problems
}
