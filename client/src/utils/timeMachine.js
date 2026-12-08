// Graduation Time Machine: the prerequisite map and a term-by-term estimate of when a student finishes, before and
// after "what if I fail this course?". Everything here is worked out in the browser from the student's record and
// nothing is ever saved. The estimate follows the same rules as a graduation plan (Req 103): a course goes in a term
// of a season it is offered in, after its prerequisites are passed, and no term goes above the credit-hour limit.

const SEASONS = ['Winter', 'Spring', 'Summer']
// More terms than any student needs; it stops the estimate if the rules can never be met.
const MAX_TERMS = 30

export const termText = (term) => (term ? `${term.season} ${term.academicYear}` : '—')

export function followingTerm({ season, academicYear }) {
  if (season === 'Summer') {
    const start = Number(academicYear.slice(0, 4)) + 1
    return { season: 'Winter', academicYear: `${start}/${start + 1}` }
  }
  return { season: SEASONS[SEASONS.indexOf(season) + 1], academicYear }
}

const PASSED = new Set(['completed', 'exit_exam'])

// Only a course still to be passed can be failed in a scenario.
export const canFail = (course) => !PASSED.has(course.status)

// Passed for planning: already passed, or being taken now and not failed in the scenario.
function passedAtStart(courses, whatIf) {
  return new Set(
    courses
      .filter((course) => PASSED.has(course.status) || (course.status === 'current' && !whatIf.has(course.id)))
      .map((course) => course.id),
  )
}

// Every course that needs one of `ids`, directly or through a chain of prerequisites.
export function dependantsOf(courses, ids) {
  const found = new Set()
  const queue = [...ids]
  while (queue.length) {
    const id = queue.shift()
    for (const course of courses) {
      if (!found.has(course.id) && !ids.has(course.id) && course.prerequisites.includes(id)) {
        found.add(course.id)
        queue.push(course.id)
      }
    }
  }
  return found
}

// The prerequisites of `id`, all the way down.
export function prerequisitesOf(courses, id) {
  const byId = new Map(courses.map((course) => [course.id, course]))
  const found = new Set()
  const queue = [...(byId.get(id)?.prerequisites ?? [])]
  while (queue.length) {
    const next = queue.shift()
    if (found.has(next)) continue
    found.add(next)
    queue.push(...(byId.get(next)?.prerequisites ?? []))
  }
  return found
}

// Where each course stands on the map: completed, current, failed, available (can be taken next term) or locked
// (a prerequisite is still missing). A course being taken now and failed in the scenario shows as failed.
export function mapStatuses(courses, whatIf = new Set()) {
  const cleared = passedAtStart(courses, whatIf)
  return new Map(
    courses.map((course) => {
      if (PASSED.has(course.status)) return [course.id, 'completed']
      if (course.status === 'current') return [course.id, whatIf.has(course.id) ? 'failed' : 'current']
      if (!course.prerequisites.every((id) => cleared.has(id))) return [course.id, 'locked']
      return [course.id, course.status === 'failed' ? 'failed' : 'available']
    }),
  )
}

// How many courses long the longest chain starting at each course is (1 for a course nothing needs).
function chainDepths(courses) {
  const needs = new Map(courses.map((course) => [course.id, []]))
  for (const course of courses) for (const id of course.prerequisites) needs.get(id)?.push(course.id)
  const depth = new Map()
  const visit = (id, seen) => {
    if (depth.has(id)) return depth.get(id)
    if (seen.has(id)) return 1 // a prerequisite cycle in the catalogue; stop rather than loop
    seen.add(id)
    const value = 1 + Math.max(0, ...needs.get(id).map((next) => visit(next, seen)))
    depth.set(id, value)
    return value
  }
  for (const course of courses) visit(course.id, new Set())
  return depth
}

// Places every remaining course term by term from the term after `currentTerm`. A course failed in the scenario
// before it is taken costs one extra attempt: its first try fills its hours that term, then it is taken again.
// Returns { terms, finish, stuck }: `terms` lists each Winter and Spring until the last course (Summer only when
// something is placed in it), `finish` is the term the last course is passed (the current term when nothing
// remains), and `stuck` lists the courses that can never be placed. With `preferredElectives` (a career track), the
// electives come from that set while it still has enough of them, even if that means waiting for one to unlock.
export function estimateGraduation({
  courses,
  whatIf = new Set(),
  creditLimit,
  currentTerm,
  electivesRequired = 0,
  preferredElectives = null,
}) {
  const passed = passedAtStart(courses, whatIf)
  const attemptsLeft = new Map()
  const electives = []
  for (const course of courses) {
    if (passed.has(course.id)) continue
    const extra = whatIf.has(course.id) && course.status !== 'current' ? 1 : 0
    if (course.type === 'elective') electives.push(course)
    else attemptsLeft.set(course.id, 1 + extra)
  }
  let electivesStillNeeded = Math.max(
    0,
    electivesRequired - courses.filter((course) => course.type === 'elective' && passed.has(course.id)).length,
  )

  // When a term is full, courses that start a longer chain go first: delaying them delays everything after them.
  const depth = chainDepths(courses)
  const order = (a, b) =>
    depth.get(b.id) - depth.get(a.id) ||
    (a.semester ?? 99) - (b.semester ?? 99) ||
    a.code.localeCompare(b.code, 'en', { numeric: true })
  const terms = []
  let term = currentTerm
  let finish = attemptsLeft.size === 0 && electivesStillNeeded === 0 ? currentTerm : null

  for (let index = 0; index < MAX_TERMS && (attemptsLeft.size > 0 || electivesStillNeeded > 0); index += 1) {
    term = followingTerm(term)
    const ready = (course) =>
      course.seasons.includes(term.season) && course.prerequisites.every((id) => passed.has(id))

    // Required courses first, then electives while more are needed, each in curriculum order.
    const candidates = courses.filter((course) => attemptsLeft.has(course.id) && ready(course)).sort(order)
    const newElectives = electives
      .filter((course) => !attemptsLeft.has(course.id) && !passed.has(course.id) && ready(course))
      .sort(order)

    const placed = []
    let hours = 0
    const fits = (course) => hours + course.creditHours <= creditLimit || placed.length === 0
    for (const course of candidates) {
      if (!fits(course)) continue
      placed.push(course)
      hours += course.creditHours
    }
    // Preferred electives not yet passed or chosen: while they can still cover what is needed, take no other.
    const preferredLeft = preferredElectives
      ? electives.filter((course) => preferredElectives.has(course.id) && !attemptsLeft.has(course.id) && !passed.has(course.id)).length
      : 0
    let preferredTaken = 0
    newElectives.sort((a, b) => Number(preferredElectives?.has(b.id) ?? 0) - Number(preferredElectives?.has(a.id) ?? 0))
    for (const course of newElectives) {
      if (electivesStillNeeded === 0 || !fits(course)) continue
      const preferred = preferredElectives?.has(course.id)
      if (preferredElectives && !preferred && preferredLeft - preferredTaken >= electivesStillNeeded) continue
      if (preferred) preferredTaken += 1
      const extra = whatIf.has(course.id) ? 1 : 0
      attemptsLeft.set(course.id, 1 + extra)
      electivesStillNeeded -= 1
      placed.push(course)
      hours += course.creditHours
    }

    if (term.season !== 'Summer' || placed.length) {
      terms.push({
        ...term,
        hours,
        courses: placed.map((course) => ({
          id: course.id,
          code: course.code,
          creditHours: course.creditHours,
          failsHere: attemptsLeft.get(course.id) > 1,
        })),
      })
    }
    for (const course of placed) {
      const left = attemptsLeft.get(course.id) - 1
      if (left > 0) attemptsLeft.set(course.id, left)
      else {
        attemptsLeft.delete(course.id)
        passed.add(course.id)
      }
    }
    if (placed.length) finish = { season: term.season, academicYear: term.academicYear }
  }

  const stuck = courses.filter((course) => attemptsLeft.has(course.id)).map((course) => course.code)
  if (electivesStillNeeded > 0) stuck.push(`${electivesStillNeeded} elective${electivesStillNeeded === 1 ? '' : 's'}`)
  // Empty terms after the last placed course (only when the estimate got stuck) say nothing; drop them.
  while (terms.length && terms[terms.length - 1].courses.length === 0) terms.pop()
  return { terms, finish: stuck.length ? null : finish, stuck }
}

// Which estimated term each course is passed in: course id -> index into `terms`.
export function passTermOf(estimate) {
  const result = new Map()
  estimate.terms.forEach((term, index) => {
    for (const course of term.courses) if (!course.failsHere) result.set(course.id, index)
  })
  return result
}

// How many regular (Winter and Spring) terms later `after` finishes than `before`; 0 when the same.
export function termsLater(before, after) {
  if (!before || !after) return null
  const position = ({ season, academicYear }) => Number(academicYear.slice(0, 4)) * 2 + (season === 'Spring' ? 1 : season === 'Summer' ? 1.5 : 0)
  return Math.ceil(position(after) - position(before))
}

// How many courses a map column shows before "Show more". Keeps the map short enough to reach the plan below it.
export const COLUMN_LIMIT = 4

// The courses a folded column shows: the `limit` that matter most, kept in their curriculum order. What matters most:
// a what-if, a course it delays, a failure, a course being taken now; for electives, the ones already taken or picked
// by the estimate; then courses still to take; passed courses last. `picked` holds the course ids the estimate places;
// `highlight` the courses a chosen career track lights up.
export function foldColumn(
  courses,
  { limit = COLUMN_LIMIT, statuses, whatIf = new Set(), affected = new Set(), picked = new Set(), highlight = new Set() },
) {
  if (courses.length <= limit) return { shown: courses, hidden: 0 }
  const rank = (course) => {
    const status = statuses.get(course.id)
    if (whatIf.has(course.id)) return 0
    if (affected.has(course.id) || highlight.has(course.id)) return 1
    if (status === 'failed') return 2
    if (status === 'current') return 3
    if (course.type === 'elective') return status === 'completed' ? 3 : picked.has(course.id) ? 4 : 6
    if (status === 'available') return 4
    if (status === 'locked') return 5
    return 7
  }
  const keep = new Set(
    courses
      .map((course, index) => ({ course, index, rank: rank(course) }))
      .sort((a, b) => a.rank - b.rank || a.index - b.index)
      .slice(0, limit)
      .map(({ course }) => course.id),
  )
  return { shown: courses.filter((course) => keep.has(course.id)), hidden: courses.length - keep.size }
}
