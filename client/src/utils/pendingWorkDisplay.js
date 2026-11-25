// Req 122: how the pending-work dashboard groups, filters and colours what the server sends.

export const GROUP_BY = [
  { value: 'studentType', label: 'Student type' },
  { value: 'requestType', label: 'Request type' },
  { value: 'advisor', label: 'Advisor' },
]

export const NO_ADVISOR = 'No Advisor'

// Badge tone for a workflow status: done = success, waiting on someone = warning, failed = error, the rest neutral.
const SUCCESS = ['Processed', 'Schedule assigned', 'Swap completed']
const ERROR = ['Payment failed']
const ACCENT = ['Swap request open', 'Ready for student review']
export function statusTone(status) {
  if (SUCCESS.includes(status)) return 'success'
  if (ERROR.includes(status)) return 'error'
  if (ACCENT.includes(status)) return 'accent'
  if (status === 'Not started' || status === 'No group assigned') return 'neutral'
  return 'warning'
}

// Search: a student ID or part of a name, case-insensitive.
export function matchesSearch(student, text) {
  const needle = text.trim().toLowerCase()
  if (!needle) return true
  return [student.studentId, student.fullName].some((value) => (value ?? '').toLowerCase().includes(needle))
}

// "Waiting on" filter: '' = everyone, 'blocked' = anyone waiting on someone, otherwise one party.
export function matchesWaitingOn(student, waitingOn) {
  if (!waitingOn) return true
  if (waitingOn === 'blocked') return Boolean(student.waitingOn) || student.requests.length > 0
  return student.waitingOn === waitingOn || student.requests.some((r) => r.waitingOn === waitingOn)
}

const byName = (a, b) => a.localeCompare(b)

// Groups of students (by type or Advisor), each { key, label, students }, sorted by label;
// "No Advisor" goes last.
export function groupStudents(students, groupBy) {
  const groups = new Map()
  for (const student of students) {
    const label = groupBy === 'advisor'
      ? (student.advisor ? student.advisor.fullName : NO_ADVISOR)
      : student.studentType
    if (!groups.has(label)) groups.set(label, { key: label, label, students: [] })
    groups.get(label).students.push(student)
  }
  return [...groups.values()].sort((a, b) => {
    if (a.label === NO_ADVISOR) return 1
    if (b.label === NO_ADVISOR) return -1
    return byName(a.label, b.label)
  })
}

// Groups of requests awaiting action by request type, each { key, label, requests: [{ ...request, student }] },
// oldest request first so the longest wait is on top.
export function groupRequests(students) {
  const groups = new Map()
  for (const student of students) {
    for (const item of student.requests) {
      if (!groups.has(item.type)) groups.set(item.type, { key: item.type, label: item.type, requests: [] })
      groups.get(item.type).requests.push({ ...item, student })
    }
  }
  for (const group of groups.values()) {
    group.requests.sort((a, b) => new Date(a.submittedAt ?? 0) - new Date(b.submittedAt ?? 0))
  }
  return [...groups.values()].sort((a, b) => byName(a.label, b.label))
}

export function summarize(students) {
  const requests = students.reduce((sum, s) => sum + s.requests.length, 0)
  const blocked = students.filter((s) => s.waitingOn).length
  const onCoordinator = students.reduce(
    (sum, s) => sum + s.requests.filter((r) => r.waitingOn === 'Coordinator').length,
    0,
  )
  return { students: students.length, blocked, requests, onCoordinator }
}

export const formatDay = (value) =>
  value ? new Date(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—'
