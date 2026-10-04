// Mirrors server/utils/courseRules.js so problems are explained before a request is sent.
// The server still enforces the rules — this is only for faster feedback.
export const MAJORS = ['CS', 'DMET']

export const COURSE_TYPE_OPTIONS = [
  { value: 'core', label: 'Core' },
  { value: 'elective', label: 'Elective' },
  { value: 'huma', label: 'Humanities' },
]

export const MIN_SEMESTER = 1
export const MAX_SEMESTER = 10
export const MIN_CREDIT_HOURS = 1
export const MAX_CREDIT_HOURS = 20
export const MAX_NAME_LENGTH = 100

// Department letters, optional spaces, then the number: "CSEN 102", "csen102", "CHEMp 102", "DMET 1001".
const COURSE_CODE = /^([A-Za-z]{2,5})\s*(\d{3,4})$/
// A practical/theory part keeps its lower-case p/t ("CHEMp 102", "PHYSt 301"); anything else is upper-cased.
const PART_SUFFIX = /^[A-Z]{3,4}[pt]$/

// "  csen   102 " -> "CSEN 102". Returns null when the value isn't a course code at all.
export function normalizeCourseCode(value) {
  const match = COURSE_CODE.exec(String(value).trim())
  if (!match) return null
  const [, letters, number] = match
  return `${PART_SUFFIX.test(letters) ? letters : letters.toUpperCase()} ${number}`
}

export const isWholeNumberBetween = (value, min, max) => Number.isInteger(value) && value >= min && value <= max

// The ids of every course that requires `courseId`, directly or through a chain of prerequisites. Picking
// any of them as one of its prerequisites would make a loop, which the server rejects (Req 20).
export function coursesRequiring(courseId, courses) {
  const found = new Set()
  const queue = [courseId]
  while (queue.length > 0) {
    const id = queue.shift()
    courses.forEach((course) => {
      if (!found.has(course.id) && course.prerequisites.some((p) => p.id === id)) {
        found.add(course.id)
        queue.push(course.id)
      }
    })
  }
  return [...found]
}

// Catalogue order: by code, numbers compared as numbers (CSEN 102 before CSEN 1001), case ignored.
export const byCourseCode = (a, b) => a.code.localeCompare(b.code, 'en', { numeric: true, sensitivity: 'base' })
