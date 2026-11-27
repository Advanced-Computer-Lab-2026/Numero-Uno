import { request } from './apiClient'
import { formatMoney } from '../utils/walletDisplay'

// Live figures for Home and the top bar's bell. They live in one module so the test setup can replace it:
// most tests feed the app a fixed sequence of fake responses, and these extra requests would use them up.

// Resolves with how many of the signed-in user's notifications are unread.
export const getUnreadCount = async (token) => (await request('/notifications', { token })).unreadCount ?? 0

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`

// The teaching week (Friday is off), in order, and JavaScript's day numbers (0 = Sunday) as names.
const WEEK = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday']
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

// A student's classes for today from their weekly schedule. Resolves with { hasSchedule: false } before the
// schedule is published, otherwise { hasSchedule: true, today: [slots in time order], next: { day, slot } | null }
// where `next` is the first class on a later day of the week (shown when today has none).
export async function getTodaysClasses(token, now = new Date()) {
  const week = await request('/schedule-templates/weekly', { token })
  const slots = week.schedule?.slots ?? []
  if (!week.term || slots.length === 0) return { hasSchedule: false }
  const byTime = (a, b) => a.startTime.localeCompare(b.startTime)
  const todayName = DAY_NAMES[now.getDay()]
  const today = slots.filter((slot) => slot.day === todayName).sort(byTime)
  const start = todayName === 'Friday' ? 0 : WEEK.indexOf(todayName) + 1
  const laterDays = [...WEEK.slice(start), ...WEEK.slice(0, start)]
  const nextDay = laterDays.find((day) => day !== todayName && slots.some((slot) => slot.day === day))
  const next = nextDay ? { day: nextDay, slot: slots.filter((slot) => slot.day === nextDay).sort(byTime)[0] } : null
  return { hasSchedule: true, term: week.term, today, next }
}

// How far ahead "Coming up" looks.
const HORIZON_DAYS = 60
const DAY_MS = 24 * 60 * 60 * 1000

// Each term's date of one kind (advising deadline, swap deadline, start) that is still ahead and within the horizon.
function termDates(terms, field, now) {
  const until = now.getTime() + HORIZON_DAYS * DAY_MS
  return terms
    .map((term) => ({ term, at: new Date(term[field]) }))
    .filter(({ at }) => !Number.isNaN(at.getTime()) && at.getTime() >= now.getTime() && at.getTime() <= until)
}

// The term running today, if any.
const runningTerm = (terms, now) =>
  terms.find((term) => new Date(term.termStart) <= now && now <= new Date(`${String(term.termEnd).slice(0, 10)}T23:59:59.999Z`))

// The next term to start after today, if any.
const nextTerm = (terms, now) =>
  [...terms].filter((term) => new Date(term.termStart) > now).sort((a, b) => new Date(a.termStart) - new Date(b.termStart))[0]

// A calendar day sent as "YYYY-MM-DD" (or a full date-time), as midnight UTC of that day.
const calendarDay = (value) => new Date(`${String(value).slice(0, 10)}T00:00:00Z`)
const shortDay = (value) => calendarDay(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

// Where the academic calendar is today, for the banner at the top of Home: the running term with its teaching week
// and how far through the term we are (0 to 1), or the next term and how soon it starts. null when there is neither.
export function termMoment(terms, now = new Date()) {
  const running = runningTerm(terms, now)
  if (running) {
    const start = calendarDay(running.termStart).getTime()
    const end = calendarDay(running.termEnd).getTime() + DAY_MS
    const progress = Math.min(1, Math.max(0, (now.getTime() - start) / (end - start)))
    const teachingStart = running.teachingStart ? calendarDay(running.teachingStart).getTime() : null
    const teachingEnd = running.teachingEnd ? calendarDay(running.teachingEnd).getTime() + DAY_MS : null
    let phase = `Ends ${shortDay(running.termEnd)}`
    if (teachingStart !== null && now.getTime() < teachingStart) {
      phase = `Teaching starts in ${plural(Math.ceil((teachingStart - now.getTime()) / DAY_MS), 'day', 'days')}`
    } else if (teachingStart !== null && teachingEnd !== null && now.getTime() < teachingEnd) {
      const week = Math.floor((now.getTime() - teachingStart) / (7 * DAY_MS)) + 1
      const weeks = Math.ceil((teachingEnd - teachingStart) / (7 * DAY_MS))
      phase = `Teaching week ${week} of ${weeks}`
    } else if (teachingEnd !== null) {
      phase = `Teaching has ended · term ends ${shortDay(running.termEnd)}`
    }
    return { label: running.label, phase, progress }
  }
  const next = nextTerm(terms, now)
  if (!next) return null
  const days = Math.max(1, Math.ceil((calendarDay(next.termStart).getTime() - now.getTime()) / DAY_MS))
  return { label: next.label, phase: `Starts in ${plural(days, 'day', 'days')}`, progress: null }
}

// What Home shows besides today's classes, for this user. Resolves with
//   upcoming: [{ page, text, at }]        dated things ahead (deadlines, installments, term starts), soonest first
//   facts:    [{ page, label, value, detail? }]  a few figures worth knowing, shown as stat tiles: a short value
//                                            (a number or a term), what it counts, and optional context
//   term:     termMoment(...) or null      the running or next term, for the banner
// Every source is independent: one that fails is left out, and its page still shows the error when opened.
export async function getHomeStatus(token, role, { userId = null, now = new Date() } = {}) {
  const upcoming = []
  const facts = []
  const get = (path) => request(path, { token })
  const tasks = []
  const terms = get('/terms').then(({ terms: list }) => list ?? [])
  let term = null
  tasks.push(terms.then((list) => { term = termMoment(list, now) }))

  if (role === 'advising_student') {
    tasks.push(get('/extra-hours').then(({ nextInstallment }) => {
      if (nextInstallment?.dueDate && nextInstallment.totalAmountDue !== null && nextInstallment.totalAmountDue !== undefined) {
        upcoming.push({ page: 'extra-hours', at: new Date(nextInstallment.dueDate),
          text: `Installment ${nextInstallment.reference} due: ${formatMoney(nextInstallment.totalAmountDue)}` })
      }
    }))
    tasks.push(get('/slot-change-requests/mine').then(({ requests = [] }) => {
      const pending = requests.filter((r) => r.status === 'Pending').length
      if (pending) facts.push({ page: 'slot-change-requests', label: 'Slot-change requests waiting for your advisor', value: String(pending) })
    }))
    tasks.push(terms.then((list) => termDates(list, 'advisingDeadline', now).forEach(({ term, at }) => upcoming.push({
      page: 'scheduling-preferences', at, text: `Advising deadline for ${term.label}: preferences and slot changes close` }))))
  }

  if (role === 'normal_student') {
    tasks.push(get('/swap-requests/mine').then(({ submitted = [] }) => {
      const open = submitted.filter((r) => r.status === 'Open').length
      if (open) facts.push({ page: 'swap-requests', label: 'Your swap request', value: 'Open', detail: 'Waiting for another student' })
    }))
    tasks.push(terms.then((list) => termDates(list, 'swapDeadline', now).forEach(({ term, at }) => upcoming.push({
      page: 'swap-requests', at, text: `Swap deadline for ${term.label}` }))))
  }

  if (role === 'advisor') {
    tasks.push(get('/extra-hours').then(({ requests = [] }) => {
      const pending = requests.filter((r) => r.decision === 'Pending').length
      if (pending) facts.push({ page: 'extra-hours', label: 'Extra-hours requests with the coordinator', value: String(pending) })
    }))
    if (userId) {
      tasks.push(get(`/advising-students?advisor=${encodeURIComponent(userId)}`).then(({ students = [] }) => {
        facts.push({ page: 'advising-students', label: 'Your advising students', value: String(students.length) })
      }))
    }
    tasks.push(terms.then((list) => termDates(list, 'advisingDeadline', now).forEach(({ term, at }) => upcoming.push({
      page: 'advising-schedule-draft', at, text: `Advising deadline for ${term.label}: schedules must be ready` }))))
  }

  if (role === 'coordinator') {
    tasks.push(get('/pending-work').then(({ term, students = [] }) => {
      const notStarted = students.filter((s) => s.studentType === 'Advising Student' && s.workflowStatus === 'Not started').length
      if (term) facts.push({ page: 'pending-work', label: 'Advising students not started', value: String(notStarted), detail: term.label })
    }))
    tasks.push(terms.then((list) => termDates(list, 'advisingDeadline', now).forEach(({ term, at }) => upcoming.push({
      page: 'pending-work', at, text: `Advising deadline for ${term.label}` }))))
  }

  if (role === 'administrator') {
    tasks.push(terms.then(async (list) => {
      const next = nextTerm(list, now)
      if (!next) return
      termDates([next], 'termStart', now).forEach(({ term, at }) => upcoming.push({ page: 'terms', at, text: `${term.label} starts` }))
      const { offerings = [] } = await get(`/course-offerings?term=${encodeURIComponent(next.id)}`)
      const published = offerings.filter((o) => o.published).length
      facts.push({ page: 'course-offerings', label: 'Published offerings', value: String(published), detail: next.label })
      facts.push({ page: 'course-offerings', label: 'Draft offerings', value: String(offerings.length - published), detail: next.label })
    }))
  }

  await Promise.allSettled(tasks)
  upcoming.sort((a, b) => a.at - b.at)
  return { upcoming, facts, term }
}
