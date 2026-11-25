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

export const formatDateTime = (value) => {
  if (value === null || value === undefined || value === '') return ''
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? '' : DATE_TIME.format(date)
}
