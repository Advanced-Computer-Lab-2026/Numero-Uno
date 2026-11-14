// Mirror of server/utils/graduationPlanRules.js placement checks (Req 103), so the editor can explain problems as
// the Advisor plans. The server still enforces every rule.

export const termKey = ({ season, academicYear }) => `${season} ${academicYear}`

// `assignment` maps course id -> term key ('' = not placed). Returns the terms with their courses and credit hours,
// the remaining courses still unassigned, and a list of problems (seasons, prerequisite order, credit limits).
export function evaluatePlan({ terms, remainingCourses, electives }, assignment) {
  const courses = [...remainingCourses, ...electives]
  const termIndex = new Map(terms.map((term, index) => [termKey(term), index]))
  const placedIn = new Map(
    courses.filter((course) => termIndex.has(assignment[course.id])).map((c) => [c.id, termIndex.get(assignment[c.id])]),
  )
  const problems = []

  const planned = terms.map((term, index) => {
    const termCourses = courses.filter((course) => placedIn.get(course.id) === index)
    const creditHours = termCourses.reduce((sum, course) => sum + course.creditHours, 0)
    if (creditHours > term.creditLimit) {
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
    problems,
  }
}

// The request body's terms: every planning term with its course ids.
export const toTermsPayload = (planned) =>
  planned.map(({ season, academicYear, courses }) => ({ season, academicYear, courses: courses.map((c) => c.id) }))

// A saved plan's placements as an assignment map.
export const assignmentFromPlan = (plan) =>
  Object.fromEntries(plan.terms.flatMap((term) => term.courses.map((course) => [course.id, termKey(term)])))
