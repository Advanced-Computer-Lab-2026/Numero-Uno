// Policy Sandbox: try a different credit-hour limit on every advising student and count who graduates on time,
// today and with the change. It runs the Time Machine estimate for each student; nothing is saved and no rule changes.
import { estimateGraduation, followingTerm, termsLater } from './timeMachine'

// The most a term may ever carry (Req 59, 83), and how far the Coordinator may move the allowance.
export const MAX_CREDIT_HOURS = 34
export const CHANGE_RANGE = 6
// A student is on time when they finish by the end of their 10th semester.
export const ON_TIME_SEMESTER = 10

// Req 103's limit with the standard allowance moved by `change` hours, applied the way the server applies it
// (graduationPlanRules.creditLimitFor): never above 34, 25% less (rounded up) on probation, and a separately
// approved limit kept, though a student on probation still gets no more than the allowance. With no change this is
// the student's real limit. Null when it cannot be worked out.
export function limitWith(student, change = 0) {
  const { normalAllowance, onProbation, approvedLimit } = student
  const moved = normalAllowance == null ? null : Math.min(normalAllowance + change, MAX_CREDIT_HOURS)
  const standard = moved == null ? null : onProbation ? Math.ceil(moved * 0.75) : moved
  if (approvedLimit == null) return standard
  const capped = Math.min(approvedLimit, MAX_CREDIT_HOURS)
  return standard !== null && onProbation ? Math.min(capped, standard) : capped
}

// The regular term (Winter or Spring) `count` regular terms after `term`; Summer is skipped.
export function regularTermsAfter(term, count) {
  let result = term
  for (let step = 0; step < count; step += 1) {
    result = followingTerm(result)
    if (result.season === 'Summer') result = followingTerm(result)
  }
  return result
}

// The last term a student can finish in and still be on time: their 10th semester.
export const onTimeBy = (currentSemester, currentTerm) =>
  regularTermsAfter(currentTerm, Math.max(0, ON_TIME_SEMESTER - currentSemester))

// Why a student cannot be counted, or null when they can.
export function notCountedReason(student, curricula) {
  if (!student.major || !curricula[student.major]?.length) return 'No major on the profile'
  if (!Number.isInteger(student.currentSemester)) return 'No current semester on the profile'
  if (limitWith(student) === null) return 'No credit-hour limit before semester 3'
  return null
}

// The student's courses with their statuses, ready for the Time Machine estimate.
export const coursesOf = (student, curricula) =>
  curricula[student.major].map((course) => ({ ...course, status: student.statuses[course.id] ?? 'not_taken' }))

// When one student finishes under a limit, and whether that is on time.
export function outcome({ courses, creditLimit, currentTerm, electivesRequired, deadline }) {
  const { finish } = estimateGraduation({ courses, creditLimit, currentTerm, electivesRequired })
  const late = finish ? termsLater(deadline, finish) : null
  return { finish, onTime: late !== null && late <= 0 }
}

// Splits the students into those counted and those that cannot be, with each counted student's outcome today.
export function prepare(data) {
  const { students, curricula, currentTerm, electivesRequired } = data
  const counted = []
  const notCounted = []
  for (const student of students) {
    const reason = notCountedReason(student, curricula)
    if (reason) {
      notCounted.push({ student, reason })
      continue
    }
    const courses = coursesOf(student, curricula)
    const deadline = onTimeBy(student.currentSemester, currentTerm)
    const limit = limitWith(student)
    counted.push({
      student,
      courses,
      deadline,
      limit,
      today: outcome({ courses, creditLimit: limit, currentTerm, electivesRequired, deadline }),
    })
  }
  return { counted, notCounted }
}

// Every counted student with the change applied, and the totals today and with it. Students whose limit does not
// move keep today's outcome.
export function applyChange(prepared, data, change) {
  const { currentTerm, electivesRequired } = data
  const rows = prepared.counted.map((entry) => {
    const newLimit = limitWith(entry.student, change)
    const changed = newLimit === entry.limit
      ? entry.today
      : outcome({ courses: entry.courses, creditLimit: newLimit, currentTerm, electivesRequired, deadline: entry.deadline })
    return { ...entry, newLimit, changed }
  })
  return {
    rows,
    onTimeToday: rows.filter((row) => row.today.onTime).length,
    onTimeChanged: rows.filter((row) => row.changed.onTime).length,
    becomeOnTime: rows.filter((row) => !row.today.onTime && row.changed.onTime),
    becomeLate: rows.filter((row) => row.today.onTime && !row.changed.onTime),
    unchangedLimit: rows.filter((row) => row.newLimit === row.limit).length,
  }
}
