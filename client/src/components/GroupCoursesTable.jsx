import { SLOT_TYPES, slotText } from '../utils/templateRules'

const TYPE_LABELS = { lecture: 'Lecture', tutorial: 'Tutorial', lab: 'Lab' }

// One group's complete schedule, a row per course with its lecture, tutorial and lab: the same table My schedule
// uses for the groups a student could swap into (Req 34), shared by the swap request screens (Req 35-38).
function GroupCoursesTable({ courses }) {
  return (
    <div className="account-table-wrap">
      <table className="course-table">
        <thead>
          <tr>
            <th>Course</th>
            {SLOT_TYPES.map((type) => (
              <th key={type}>{TYPE_LABELS[type]}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {courses.map((course) => (
            <tr key={course.code}>
              <th scope="row" data-label="Course">
                {course.code}
              </th>
              {SLOT_TYPES.map((type) => (
                <td key={type} data-label={TYPE_LABELS[type]}>
                  {course[type] ? slotText(course[type]) : '—'}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default GroupCoursesTable
