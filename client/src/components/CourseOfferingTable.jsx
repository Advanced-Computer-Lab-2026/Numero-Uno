import Button from './ui/Button'

const nameOf = (value) => value?.code ? `${value.code} — ${value.name}` : value?.label ?? '—'

function CourseOfferingTable({ offerings, onDetails }) {
  return <div className="account-table-wrap">
    <table className="course-offering-table">
      <thead><tr><th>Course</th><th>Term</th><th>Eligible groups</th><th>Slots</th><th>Status</th><th /></tr></thead>
      <tbody>
        {offerings.map((offering) => <tr key={offering.id ?? offering._id}>
          <th data-label="Course">{nameOf(offering.course)}</th>
          <td data-label="Term">{nameOf(offering.academicTerm)}</td>
          <td data-label="Eligible groups">{(offering.eligibleGroups ?? []).map((group) => `${group.major} ${group.semester}`).join(', ')}</td>
          <td data-label="Slots">{offering.slots?.length ?? 0}</td>
          <td data-label="Status"><span className={`offering-status ${offering.published ? 'is-published' : ''}`}>{offering.published ? 'Published' : 'Draft'}</span></td>
          <td className="course-table-actions"><Button variant="secondary" size="sm" onClick={() => onDetails(offering)}>Details</Button></td>
        </tr>)}
      </tbody>
    </table>
  </div>
}

export default CourseOfferingTable
