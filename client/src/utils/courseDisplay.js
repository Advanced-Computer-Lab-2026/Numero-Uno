import { COURSE_TYPE_OPTIONS } from './courseRules'

// How the course catalogue pages word a course's fields.

export const typeLabel = (type) => COURSE_TYPE_OPTIONS.find((option) => option.value === type)?.label ?? type

// One line per major: "CS: semester 7".
export const majorLines = (majors) => majors.map(({ major, semester }) => `${major}: semester ${semester}`)

export const formatSeasons = (seasons) => seasons.join(', ')

// The courses that list `courseId` as a prerequisite, in catalogue order.
export const requiredBy = (courseId, courses) =>
  courses.filter((course) => course.prerequisites.some((prerequisite) => prerequisite.id === courseId))
