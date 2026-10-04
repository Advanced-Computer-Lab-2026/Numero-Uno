import { COURSE_TYPE_OPTIONS } from './courseRules'

// How the course catalogue pages word a course's fields.

export const typeLabel = (type) => COURSE_TYPE_OPTIONS.find((option) => option.value === type)?.label ?? type

// One line per major: "CS: semester 7".
export const majorLines = (majors) => majors.map(({ major, semester }) => `${major}: semester ${semester}`)

export const formatSeasons = (seasons) => seasons.join(', ')

// "CSEN 202", "CSEN 202 and CSEN 301", "CSEN 202, CSEN 301 and DMET 502"
export const listInWords = (items) =>
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`

// The courses that list `courseId` as a prerequisite, in catalogue order.
export const requiredBy = (courseId, courses) =>
  courses.filter((course) => course.prerequisites.some((prerequisite) => prerequisite.id === courseId))
