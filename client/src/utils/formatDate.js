// One readable date-and-time format for the whole app: "17 Nov 2026, 12:26" (no seconds, short month, 24-hour), so
// timestamps fit on one line in tables instead of wrapping as "11/17/2026, 12:26:05 PM".
const DATE_TIME = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

const toDate = (value) => {
  if (value === null || value === undefined || value === '') return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

export const formatDateTime = (value) => {
  const date = toDate(value)
  return date ? DATE_TIME.format(date) : ''
}

// The same style without the time ("17 Nov 2026"), and the time alone ("12:26"). Every page uses these three, so
// dates read the same on every computer instead of following each browser's language settings. A calendar day
// stored as midnight UTC passes { timeZone: 'UTC' } so it is the same day in every time zone.
const DATE_PARTS = { day: 'numeric', month: 'short', year: 'numeric' }
const DATE_ONLY = new Intl.DateTimeFormat('en-GB', DATE_PARTS)
const TIME_ONLY = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false })

export const formatDate = (value, { timeZone } = {}) => {
  const date = toDate(value)
  if (!date) return ''
  return timeZone ? new Intl.DateTimeFormat('en-GB', { ...DATE_PARTS, timeZone }).format(date) : DATE_ONLY.format(date)
}

export const formatTime = (value) => {
  const date = toDate(value)
  return date ? TIME_ONLY.format(date) : ''
}
