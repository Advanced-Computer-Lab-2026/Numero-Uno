import Badge from './ui/Badge'
import { formatDateTime } from '../utils/formatDate'
import './AdvisingStudentSummary.css'

const show = (value) => (value === null || value === undefined || value === '' ? '—' : value)
const formatTime = (value) => (value ? formatDateTime(value) : '—')

const standingTone = (standing = '') => {
  const value = String(standing).toLowerCase()
  if (value.includes('probation') || value.includes('warning')) return 'warning'
  if (value.includes('dismiss')) return 'error'
  return value ? 'success' : 'neutral'
}

// The facts about an advising student at the top of the Advising students popup (Req 50-53 details, Req 59
// allowance, Req 64 bachelor project, Req 118 probation). Only the layout lives here; the values come unchanged
// from the server. Short numbers get the stat strip; sentences get room as normal text.
function AdvisingStudentSummary({ student }) {
  const allowance = student.creditHourAllowance
  const hasAllowance = allowance?.hours != null
  const bachelor = student.bachelorProjectEligibility

  const probationEmail = student.probationWarningSentAt
    ? `Sent on ${formatTime(student.probationWarningSentAt)}`
    : student.probationWarningEligible
      ? 'Eligible (not sent yet)'
      : 'Not applicable'

  return (
    <div className="student-summary">
      <dl className="student-stats">
        <div className="student-stat">
          <dt>GPA</dt>
          <dd className="student-stat-value">{show(student.gpa)}</dd>
          <dd className="student-stat-note">
            <Badge tone={standingTone(student.academicStanding)}>{show(student.academicStanding)}</Badge>
          </dd>
        </div>
        <div className="student-stat">
          <dt>Credit-hour allowance</dt>
          <dd className="student-stat-value">{hasAllowance ? `${allowance.hours} hours` : 'Not available'}</dd>
          {hasAllowance && (
            <dd className="student-stat-note">
              {allowance.probation ? '25% probation reduction' : 'Standard allowance'}
            </dd>
          )}
        </div>
        <div className="student-stat">
          <dt>Probation semesters</dt>
          <dd className="student-stat-value">{student.consecutiveProbationSemesters ?? 0}</dd>
          <dd className="student-stat-note">In a row</dd>
        </div>
      </dl>

      <div className="student-summary-panels">
        <section className="student-summary-panel" aria-label="Advising">
          <h3>Advising</h3>
          <dl>
            {[
              ['Advisor', student.advisor?.fullName ?? 'Unassigned'],
              ['Advising reason', student.advisingReason],
              ['Workflow status', student.scheduleStatus],
              ['Blocking step', student.blockingStep],
              ['Pending request', student.pendingRequestType],
            ].map(([label, value]) => (
              <div key={label} className="student-summary-row">
                <dt>{label}</dt>
                <dd>{show(value)}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="student-summary-panel" aria-label="Eligibility">
          <h3>Eligibility</h3>
          <dl>
            <div className="student-summary-row">
              <dt>Probation warning email</dt>
              <dd>{probationEmail}</dd>
            </div>
            <div className={`student-summary-block ${bachelor?.eligible ? 'is-yes' : 'is-no'}`}>
              <dt>Bachelor project</dt>
              <dd>{bachelor ? `${bachelor.status} — ${bachelor.reason}` : 'Not available'}</dd>
            </div>
          </dl>
        </section>
      </div>

      <p className="student-summary-updated">Last updated {formatTime(student.updatedAt)}</p>
    </div>
  )
}

export default AdvisingStudentSummary
