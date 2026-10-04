import Button from './ui/Button'
import { formatSeasons, majorLines, typeLabel } from '../utils/courseDisplay'

// Req 19: the catalogue as a table, one course per row, each with a Details button.
//   registerButton — ref callback (id, element), so the page can put focus back on a row's Details button
//                    when the user comes back from that course's details.
// On narrow screens each row becomes a stacked, labelled card (see .course-table in App.css).
function CourseTable({ courses, onView, registerButton }) {
  return (
    <table className="course-table">
      <caption className="visually-hidden">Courses in the catalogue</caption>
      <thead>
        <tr>
          <th scope="col">Code</th>
          <th scope="col">Name</th>
          <th scope="col">Credit hours</th>
          <th scope="col">Type</th>
          <th scope="col">Majors and semester</th>
          <th scope="col">Seasons</th>
          <th scope="col">
            <span className="visually-hidden">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {courses.map((course) => (
          <tr key={course.id}>
            <th scope="row" data-label="Code">
              {course.code}
            </th>
            <td data-label="Name">{course.name}</td>
            <td data-label="Credit hours">{course.creditHours}</td>
            <td data-label="Type">{typeLabel(course.type)}</td>
            <td data-label="Majors and semester">
              <ul className="plain-list">
                {majorLines(course.majors).map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </td>
            <td data-label="Seasons">{formatSeasons(course.seasons)}</td>
            <td className="course-table-actions">
              <Button
                variant="secondary"
                size="sm"
                ref={(element) => registerButton(course.id, element)}
                onClick={() => onView(course.id)}
                aria-label={`View ${course.code} details`}
              >
                Details
              </Button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export default CourseTable
