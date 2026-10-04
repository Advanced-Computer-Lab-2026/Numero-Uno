import Button from './ui/Button'
import { formatSeasons, majorLines, requiredBy, typeLabel } from '../utils/courseDisplay'

// A list of courses, each a link-style button that opens that course's details; `empty` when there are none.
function CourseLinks({ courses, onOpenCourse, empty }) {
  if (courses.length === 0) return empty
  return (
    <ul className="plain-list">
      {courses.map((course) => (
        <li key={course.id}>
          <Button variant="link" className="inline-link" onClick={() => onOpenCourse(course.id)}>
            {course.code} {course.name}
          </Button>
        </li>
      ))}
    </ul>
  )
}

// Req 19: everything the catalogue records about one course, plus the courses it requires and the courses
// that require it (both open their own details). `courses` is the whole catalogue.
function CourseDetails({ course, courses, onOpenCourse }) {
  return (
    <dl className="details course-details">
      <dt>Credit hours</dt>
      <dd>{course.creditHours}</dd>
      <dt>Type</dt>
      <dd>{typeLabel(course.type)}</dd>
      <dt>Faculty</dt>
      <dd>{course.faculty}</dd>
      <dt>Majors and recommended semester</dt>
      <dd>
        <ul className="plain-list">
          {majorLines(course.majors).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </dd>
      <dt>Offering seasons</dt>
      <dd>{formatSeasons(course.seasons)}</dd>
      <dt>Prerequisites</dt>
      <dd>
        <CourseLinks courses={course.prerequisites} onOpenCourse={onOpenCourse} empty="None" />
      </dd>
      <dt>Required by</dt>
      <dd>
        <CourseLinks
          courses={requiredBy(course.id, courses)}
          onOpenCourse={onOpenCourse}
          empty="No other course requires it."
        />
      </dd>
    </dl>
  )
}

export default CourseDetails
