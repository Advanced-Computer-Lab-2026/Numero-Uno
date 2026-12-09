// Schedule Strength Meter: rates how good an advising student's week is, the way a password meter rates a password.
// It only advises. Whether a schedule is *allowed* is still decided by the server's validation issues (Req 79), and
// nothing here blocks marking it ready or processing it.
//
// Everything is worked out from the draft the page already has (each course's chosen lecture, tutorial and lab
// groups) and the student's ranked scheduling preferences (Req 57-58), so the rating follows every change at once.
import { DAYS, isValidTime, toMinutes } from './offeringRules'

// The agreed thresholds (docs/PITCH-FEATURES.md, F2). Change them here and the wording follows.
export const LONG_GAP_MINUTES = 180
export const HEAVY_DAY_CLASSES = 4
export const EARLY_START = '08:30'
export const LATE_FINISH = '17:00'

export const LEVELS = [
  { id: 'weak', label: 'Weak', min: 0 },
  { id: 'fair', label: 'Fair', min: 40 },
  { id: 'good', label: 'Good', min: 65 },
  { id: 'strong', label: 'Strong', min: 85 },
]

const TYPE_LABELS = { lecture: 'Lecture', tutorial: 'Tutorial', lab: 'Lab' }
const SCORE_OF = { pass: 1, warn: 0.5, fail: 0 }
const ORDER_OF = { fail: 0, warn: 1, pass: 2 }

export const levelFor = (score) => [...LEVELS].reverse().find((level) => score >= level.min) ?? LEVELS[0]

const short = (day) => day.slice(0, 3)
const list = (items) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`)
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : word.endsWith('s') ? 'es' : 's'}`

// "4h 30m", "3h", "45m"
export function duration(minutes) {
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (!hours) return `${rest}m`
  return rest ? `${hours}h ${rest}m` : `${hours}h`
}

// Every chosen group of the draft, as { id, code, type, label, groupNumber, day, start, end, startTime, endTime }.
// Groups without a usable day or time (old or partial data) are left out rather than breaking the rating.
export function sessionsOf(entries = []) {
  const sessions = []
  for (const entry of entries) {
    const code = entry.offering?.course?.code ?? 'Course'
    for (const [type, slot] of Object.entries(entry.slots ?? {})) {
      if (!slot || !DAYS.includes(slot.day) || !isValidTime(slot.startTime) || !isValidTime(slot.endTime)) continue
      sessions.push({
        id: `${entry.offering?.id ?? code}-${type}`,
        code,
        type,
        label: `${code} ${TYPE_LABELS[type] ?? type}`,
        groupNumber: slot.groupNumber,
        room: slot.room,
        day: slot.day,
        startTime: slot.startTime,
        endTime: slot.endTime,
        start: toMinutes(slot.startTime),
        end: toMinutes(slot.endTime),
      })
    }
  }
  return sessions.sort((a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day) || a.start - b.start)
}

// The groups a course still needs (it offers that type, none is chosen yet).
export function missingGroups(entries = []) {
  return entries.flatMap((entry) => (entry.offering?.slotTypes ?? [])
    .filter((type) => !entry.slots?.[type])
    .map((type) => `${entry.offering.course.code} ${TYPE_LABELS[type] ?? type}`))
}

// { Saturday: [sessions], ... } for the six teaching days.
export function byDay(sessions) {
  return Object.fromEntries(DAYS.map((day) => [day, sessions.filter((session) => session.day === day)]))
}

// The empty stretches between classes on one day, longest first: [{ day, from, to, minutes, before, after }].
export function gapsOf(days) {
  const gaps = []
  for (const day of DAYS) {
    const sessions = days[day]
    for (let i = 1; i < sessions.length; i += 1) {
      const before = sessions[i - 1]
      const after = sessions[i]
      const minutes = after.start - before.end
      if (minutes > 0) gaps.push({ day, from: before.endTime, to: after.startTime, start: before.end, end: after.start, minutes, before, after })
    }
  }
  return gaps.sort((a, b) => b.minutes - a.minutes)
}

const overlapsRange = (session, from, to) => session.start < toMinutes(to) && toMinutes(from) < session.end

// ---- The student's own preferences (Req 57). They outweigh the general checks, in their ranked order. -------------

const preferenceWeight = (priority) => Math.max(8, 24 - (priority - 1) * 4)

function preferenceCheck(item, sessions, days, firstName) {
  const base = { id: `pref-${item.priority}-${item.type}`, group: 'student', weight: preferenceWeight(item.priority), priority: item.priority }
  const who = firstName || 'The student'

  if (item.type === 'day-off' || item.type === 'avoided-day') {
    const asked = item.type === 'day-off' ? `asked for ${item.day} off` : `would rather avoid ${item.day}`
    const on = days[item.day] ?? []
    if (!on.length) return { ...base, status: 'pass', title: `${item.day} is free`, detail: `${who} ${asked}, and no class is on that day.` }
    return {
      ...base,
      status: 'fail',
      title: `${plural(on.length, 'class')} on ${item.day}`,
      detail: `${who} ${asked}.`,
      tip: `Pick other groups for ${list(on.map((s) => s.label))} to keep ${item.day} free.`,
      days: [item.day],
      sessionIds: on.map((s) => s.id),
    }
  }

  if (item.type === 'preferred-day') {
    const on = days[item.day] ?? []
    return on.length
      ? { ...base, status: 'pass', title: `Classes on ${item.day}`, detail: `${who} prefers coming in on ${item.day}; ${plural(on.length, 'class')} ${on.length === 1 ? 'is' : 'are'} there.` }
      : { ...base, status: 'warn', title: `Nothing on ${item.day}`, detail: `${who} prefers coming in on ${item.day}.`, tip: `Where a course offers a ${item.day} group, choosing it would match this wish.`, days: [item.day] }
  }

  if (item.type === 'avoided-time') {
    const hit = sessions.filter((s) => overlapsRange(s, item.startTime, item.endTime))
    if (!hit.length) return { ...base, status: 'pass', title: `Nothing between ${item.startTime} and ${item.endTime}`, detail: `${who} asked to avoid that time.` }
    return {
      ...base,
      status: 'fail',
      // Partly met: every class moved out of the time counts, so fixing one of three is progress.
      credit: 0.5 * (1 - hit.length / sessions.length),
      title: `${plural(hit.length, 'class')} between ${item.startTime} and ${item.endTime}`,
      detail: `${who} asked to avoid that time.`,
      tip: `Look for other groups of ${list([...new Set(hit.map((s) => s.label))])}.`,
      sessionIds: hit.map((s) => s.id),
    }
  }

  if (item.type === 'preferred-time') {
    if (!sessions.length) return { ...base, status: 'warn', title: `Prefers ${item.startTime}–${item.endTime}`, detail: 'No groups chosen yet.' }
    const from = toMinutes(item.startTime)
    const to = toMinutes(item.endTime)
    const outside = sessions.filter((s) => s.start < from || s.end > to)
    const inside = sessions.length - outside.length
    const status = !outside.length ? 'pass' : inside >= sessions.length / 2 ? 'warn' : 'fail'
    return {
      ...base,
      status,
      title: `${inside} of ${plural(sessions.length, 'class')} within ${item.startTime}–${item.endTime}`,
      detail: `${who} prefers classes in that time range.`,
      ...(outside.length && { tip: `Outside it: ${list(outside.slice(0, 3).map((s) => `${s.label} (${short(s.day)} ${s.startTime})`))}${outside.length > 3 ? ` and ${outside.length - 3} more` : ''}.`, sessionIds: outside.map((s) => s.id) }),
    }
  }

  if (item.type === 'preferred-group') {
    const courses = [...new Set(sessions.map((s) => s.code))]
    if (!courses.length) return { ...base, status: 'warn', title: `Prefers group ${item.groupNumber}`, detail: 'No groups chosen yet.' }
    const inGroup = courses.filter((code) => sessions.some((s) => s.code === code && s.groupNumber === item.groupNumber))
    const status = inGroup.length === courses.length ? 'pass' : inGroup.length ? 'warn' : 'fail'
    return {
      ...base,
      status,
      title: `${inGroup.length} of ${plural(courses.length, 'course')} in group ${item.groupNumber}`,
      detail: `${who} prefers group ${item.groupNumber}.`,
      ...(status !== 'pass' && { tip: `Where group ${item.groupNumber} is offered and has seats, it would match this wish.` }),
    }
  }

  return null
}

// ---- General checks: what makes a week easier to live with. ------------------------------------------------------

function freeDayCheck(days, sessions, hasDayOffWish) {
  const base = { id: 'free-day', group: 'week', weight: hasDayOffWish ? 8 : 20 }
  const free = DAYS.filter((day) => !days[day].length)
  if (free.length) {
    return { ...base, status: 'pass', title: free.length === 1 ? `${free[0]} is free` : `${free.length} free days`, detail: `Besides Friday: ${list(free)}.`, days: free, good: true }
  }
  // The lightest day is the cheapest one to clear.
  const lightest = [...DAYS].sort((a, b) => days[a].length - days[b].length)[0]
  const on = days[lightest]
  return {
    ...base,
    status: 'fail',
    title: 'No free day besides Friday',
    detail: `Classes on all six days (${sessions.length} in total).`,
    tip: `${lightest} has only ${plural(on.length, 'class')} (${list(on.map((s) => s.label))}). Moving ${on.length === 1 ? 'it' : 'them'} would free the whole day.`,
    days: [lightest],
    sessionIds: on.map((s) => s.id),
  }
}

function gapCheck(gaps) {
  const base = { id: 'gaps', group: 'week', weight: 15 }
  const long = gaps.filter((gap) => gap.minutes >= LONG_GAP_MINUTES)
  if (!long.length) {
    const longest = gaps[0]
    return { ...base, status: 'pass', title: 'No long gaps', detail: longest ? `Longest wait: ${duration(longest.minutes)} on ${longest.day}.` : 'No waiting between classes.' }
  }
  const worst = long[0]
  return {
    ...base,
    status: long.length > 1 ? 'fail' : 'warn',
    title: long.length === 1 ? `${duration(worst.minutes)} gap on ${worst.day}` : `${long.length} long gaps`,
    detail: long.map((gap) => `${gap.day} ${gap.from}–${gap.to} (${duration(gap.minutes)})`).join(' · '),
    tip: `On ${worst.day}, an earlier group of ${worst.after.label} or a later one of ${worst.before.label} would close the ${duration(worst.minutes)} wait.`,
    days: [...new Set(long.map((gap) => gap.day))],
    gaps: long,
  }
}

function heavyDayCheck(days) {
  const base = { id: 'heavy', group: 'week', weight: 10 }
  const heavy = DAYS.filter((day) => days[day].length >= HEAVY_DAY_CLASSES)
  if (!heavy.length) return { ...base, status: 'pass', title: 'No overloaded day', detail: `No day has ${HEAVY_DAY_CLASSES} classes or more.` }
  const busiest = [...heavy].sort((a, b) => days[b].length - days[a].length)[0]
  const quietest = [...DAYS].filter((day) => days[day].length).sort((a, b) => days[a].length - days[b].length)[0]
  return {
    ...base,
    status: heavy.length > 1 ? 'fail' : 'warn',
    title: heavy.length === 1 ? `${days[busiest].length} classes on ${busiest}` : `${heavy.length} heavy days`,
    detail: `${list(heavy.map((day) => `${day} (${days[day].length})`))}.`,
    ...(quietest && quietest !== busiest && { tip: `${quietest} is lighter: moving one ${busiest} class there would spread the load.` }),
    days: heavy,
  }
}

function singleClassCheck(days) {
  const base = { id: 'single', group: 'week', weight: 10 }
  const lonely = DAYS.filter((day) => days[day].length === 1)
  if (!lonely.length) return { ...base, status: 'pass', title: 'No trips for a single class', detail: 'Every day on campus has more than one class.' }
  const day = lonely[0]
  const only = days[day][0]
  return {
    ...base,
    status: lonely.length > 1 ? 'fail' : 'warn',
    title: lonely.length === 1 ? `Only one class on ${day}` : `${lonely.length} days with one class`,
    detail: `A trip to campus for ${duration(only.end - only.start)}: ${list(lonely.map((d) => `${short(d)} ${days[d][0].label}`))}.`,
    tip: `Moving ${only.label} to a day the student already comes in would free ${day}.`,
    days: lonely,
    sessionIds: lonely.map((d) => days[d][0].id),
  }
}

function hoursCheck(days) {
  const base = { id: 'hours', group: 'week', weight: 10 }
  const early = DAYS.filter((day) => days[day].length && days[day][0].start <= toMinutes(EARLY_START))
  const late = DAYS.filter((day) => days[day].length && Math.max(...days[day].map((s) => s.end)) > toMinutes(LATE_FINISH))
  const count = early.length + late.length
  const detail = [
    early.length && `${EARLY_START} starts: ${list(early.map(short))}`,
    late.length && `Finishes after ${LATE_FINISH}: ${list(late.map(short))}`,
  ].filter(Boolean).join(' · ')
  if (count <= 1) return { ...base, status: 'pass', title: 'Reasonable start and finish times', detail: detail || `No ${EARLY_START} starts or late finishes.` }
  return {
    ...base,
    status: count >= 4 ? 'fail' : 'warn',
    title: [early.length && plural(early.length, 'early start'), late.length && `${late.length} late ${late.length === 1 ? 'finish' : 'finishes'}`].filter(Boolean).join(', '),
    detail,
    tip: 'Later lecture groups, where they have seats, make the mornings lighter.',
    days: [...new Set([...early, ...late])],
  }
}

function unusedHoursCheck(creditHours) {
  if (!creditHours || creditHours.allowed == null || !Number.isFinite(creditHours.remaining)) return null
  const base = { id: 'hours-left', group: 'week', weight: 5 }
  if (creditHours.remaining <= 0) return { ...base, status: 'pass', title: 'Allowed hours used', detail: `${creditHours.selected} of ${creditHours.allowed} hours selected.` }
  return {
    ...base,
    status: 'warn',
    title: `${plural(creditHours.remaining, 'allowed hour')} unused`,
    detail: `${creditHours.selected} of ${creditHours.allowed} hours selected.`,
    tip: 'If it suits the student, an eligible course below could use them.',
  }
}

// ---- The rating -----------------------------------------------------------------------------------------------------

// The whole rating for one draft. `score` is null while no group is chosen yet: an empty week isn't "strong".
export function rateSchedule({ entries = [], preferences = null, creditHours = null, studentName = '' } = {}) {
  const sessions = sessionsOf(entries)
  const days = byDay(sessions)
  const gaps = gapsOf(days)
  const missing = missingGroups(entries)
  const firstName = String(studentName).trim().split(/\s+/)[0] || ''

  if (!sessions.length) {
    return { score: null, level: null, sessions, days, gaps, missing, checks: [], counts: { pass: 0, warn: 0, fail: 0 } }
  }

  const items = [...(preferences?.items ?? [])].sort((a, b) => a.priority - b.priority)
  const student = items.map((item) => preferenceCheck(item, sessions, days, firstName)).filter(Boolean)
  const hasDayOffWish = items.some((item) => item.type === 'day-off')
  const week = [
    freeDayCheck(days, sessions, hasDayOffWish),
    gapCheck(gaps),
    heavyDayCheck(days),
    singleClassCheck(days),
    hoursCheck(days),
    unusedHoursCheck(creditHours),
  ].filter(Boolean)

  const checks = [...student, ...week]
  const total = checks.reduce((sum, check) => sum + check.weight, 0)
  const earned = checks.reduce((sum, check) => sum + check.weight * (check.credit ?? SCORE_OF[check.status]), 0)
  const score = Math.round((earned / total) * 100)
  const sortChecks = (group) => group.sort((a, b) => ORDER_OF[a.status] - ORDER_OF[b.status] || (a.priority ?? 0) - (b.priority ?? 0) || b.weight - a.weight)
  const counts = { pass: 0, warn: 0, fail: 0 }
  checks.forEach((check) => { counts[check.status] += 1 })

  return {
    score,
    level: levelFor(score),
    sessions,
    days,
    gaps,
    missing,
    checks: [...sortChecks(student), ...sortChecks(week)],
    counts,
  }
}
