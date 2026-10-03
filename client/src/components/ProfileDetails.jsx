import Badge from './ui/Badge'
import { EMPTY_VALUE, standingTone } from '../utils/profileDisplay'
import { roleLabel } from '../utils/roles'

const orDash = (value) => value ?? EMPTY_VALUE

// The fields of a loaded profile: name, email and role for everyone, plus the student block for students.
function ProfileDetails({ profile }) {
  const { student } = profile

  return (
    <dl className="details">
      <dt>Full name</dt>
      <dd>{profile.fullName}</dd>
      <dt>GUC email</dt>
      <dd>{profile.email}</dd>
      <dt>Role</dt>
      <dd>
        <Badge tone="accent">{roleLabel(profile.role)}</Badge>
      </dd>

      {student && (
        <>
          <dt>Student ID</dt>
          <dd>{orDash(student.studentId)}</dd>
          <dt>Student type</dt>
          <dd>{orDash(student.studentType)}</dd>
          <dt>Major</dt>
          <dd>{orDash(student.major)}</dd>
          <dt>Current semester</dt>
          <dd>{orDash(student.currentSemester)}</dd>
          <dt>Academic standing</dt>
          <dd>
            {student.academicStanding ? (
              <Badge tone={standingTone(student.academicStanding)}>{student.academicStanding}</Badge>
            ) : (
              EMPTY_VALUE
            )}
          </dd>
          <dt>Advisor</dt>
          <dd>
            {student.advisor ? (
              <>
                {student.advisor.fullName}
                <span className="details-meta">{student.advisor.email}</span>
              </>
            ) : (
              'Not assigned'
            )}
          </dd>
          <dt>Schedule status</dt>
          <dd>
            {student.scheduleStatus ? <Badge>{student.scheduleStatus}</Badge> : EMPTY_VALUE}
          </dd>
        </>
      )}
    </dl>
  )
}

export default ProfileDetails
