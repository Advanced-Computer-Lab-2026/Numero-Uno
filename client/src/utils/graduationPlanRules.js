// Mirror of server/utils/graduationPlanRules.js placement checks (Req 103), so the editor can explain problems as
// the Advisor plans. The server still enforces every rule.

export const termKey = ({ season, academicYear }) => `${season} ${academicYear}`

// A term's credit-hour limit is null when the student's allowance is unknown (no current semester on the profile).
export const isOverLimit = ({ creditHours, creditLimit }) => creditLimit != null && creditHours > creditLimit
export const limitText = (creditLimit) => (creditLimit == null ? '—' : creditLimit)

// Req 107: the curriculum requires two electives; `count` is how many more the plan must choose.
export const electivesText = (count) => `Choose ${count} more elective${count === 1 ? '' : 's'}: the curriculum requires two.`

// `assignment` maps course id -> term key ('' = not placed). Returns the terms with their courses and credit hours,
// the remaining courses still unassigned, how many more electives must be chosen, and a list of problems (seasons,
// prerequisite order, credit limits).
export function evaluatePlan({ terms, remainingCourses, electives, electivesRequired = 0 }, assignment) {
  const courses = [...remainingCourses, ...electives]
  const termIndex = new Map(terms.map((term, index) => [termKey(term), index]))
  const placedIn = new Map(
    courses.filter((course) => termIndex.has(assignment[course.id])).map((c) => [c.id, termIndex.get(assignment[c.id])]),
  )
  const problems = []

  const planned = terms.map((term, index) => {
    const termCourses = courses.filter((course) => placedIn.get(course.id) === index)
    const creditHours = termCourses.reduce((sum, course) => sum + course.creditHours, 0)
    if (term.creditLimit == null && creditHours > 0) {
      problems.push("The student's profile has no current semester, so their credit-hour allowance is unknown.")
    } else if (isOverLimit({ creditHours, creditLimit: term.creditLimit })) {
      problems.push(`${termKey(term)} has ${creditHours} credit hours, above its ${term.creditLimit}-hour limit.`)
    }
    return { ...term, courses: termCourses, creditHours }
  })

  for (const course of courses) {
    const index = placedIn.get(course.id)
    if (index === undefined) continue
    if (!course.seasons.includes(terms[index].season)) {
      problems.push(`${course.code} is not offered in ${terms[index].season}.`)
    }
    for (const prerequisite of course.prerequisites ?? []) {
      // A prerequisite that is not among the open courses has already been completed or is being taken.
      const open = courses.some((c) => c.id === prerequisite.id)
      const before = placedIn.has(prerequisite.id) && placedIn.get(prerequisite.id) < index
      if (open && !before) problems.push(`${course.code} needs ${prerequisite.code} completed or placed in an earlier term.`)
    }
  }

  return {
    terms: planned,
    unassigned: remainingCourses.filter((course) => !placedIn.has(course.id)),
    electivesMissing: Math.max(0, electivesRequired - electives.filter((course) => placedIn.has(course.id)).length),
    problems,
  }
}

// The request body's terms: every planning term with its course ids.
export const toTermsPayload = (planned) =>
  planned.map(({ season, academicYear, courses }) => ({ season, academicYear, courses: courses.map((c) => c.id) }))

// A saved plan's placements as an assignment map.
export const assignmentFromPlan = (plan) =>
  Object.fromEntries(plan.terms.flatMap((term) => term.courses.map((course) => [course.id, termKey(term)])))
