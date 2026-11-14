// Req 126: turns the schedule activity entries shown on the page into a CSV file and hands it to the browser.
// The file is built here, from the rows already on screen, so it holds exactly what is displayed.
import { activityAction } from './activityDisplay'
import { roleLabel } from './roles'

const COLUMNS = [
  'Date and time',
  'Student ID',
  'Student name',
  'Action',
  'Schedule version',
  'Staff member',
  'Staff GUC email',
  'Staff role',
  'Reopening reason',
]

const pad = (number) => String(number).padStart(2, '0')

// A day as YYYY-MM-DD in the viewer's own time zone, the same day the page shows.
const localDay = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

// "2026-11-12 17:09": sorts correctly as text and is read as a date by spreadsheet programs.
const localDateTime = (isoString) => {
  const date = new Date(isoString)
  if (Number.isNaN(date.getTime())) return ''
  return `${localDay(date)} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

// One CSV cell (RFC 4180): wrapped in quotes when it holds a comma, a quote or a line break, with quotes doubled.
// A reopening reason is free text typed by a staff member, so a cell that starts like a formula (= + - @)
// gets a leading apostrophe: a spreadsheet then shows it as text instead of running it.
function cell(value) {
  let text = value === null || value === undefined ? '' : String(value)
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

const toRow = (entry) => [
  localDateTime(entry.createdAt),
  entry.student.studentId,
  entry.student.fullName,
  activityAction(entry.action).label,
  entry.scheduleVersion,
  entry.staff.fullName,
  entry.staff.email,
  roleLabel(entry.staff.role),
  entry.reason,
]

// The whole file as text: a header row, then one row per entry in the order given.
export const activityCsv = (entries) =>
  [COLUMNS, ...entries.map(toRow)].map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n'

// "schedule-activity-2026-11-13.csv", or with the student ID in it for one student's history.
export const activityFileName = ({ studentId, date = new Date() } = {}) =>
  ['schedule-activity', studentId ? String(studentId).replace(/[^A-Za-z0-9-]/g, '') : '', localDay(date)]
    .filter(Boolean)
    .join('-') + '.csv'

// Saves `csv` as a file. The byte-order mark makes Excel read the file as UTF-8, so names and dashes survive.
export function downloadCsv(fileName, csv) {
  const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}
