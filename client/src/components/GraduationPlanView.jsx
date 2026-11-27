import { planStatus } from '../utils/graduationPlanDisplay'
import { electivesText, limitText } from '../utils/graduationPlanRules'
import Badge from './ui/Badge'
import { formatDateTime } from '../utils/formatDate'

// A graduation plan, read-only: who it is for and by, then each term with its courses and credit hours.
function GraduationPlanView({ plan }) {
  const status = planStatus(plan.status)
  return (
    <div className="plan-view">
      <dl className="plan-facts">
        <div>
          <dt>Student</dt>
          <dd>
            {plan.student.fullName} ({plan.student.studentId ?? '—'})
          </dd>
        </div>
        <div>
          <dt>Advisor</dt>
          <dd>
            {plan.advisor.fullName} · {plan.advisor.email}
          </dd>
        </div>
        <div>
          <dt>Status</dt>
          <dd>
            <Badge tone={status.tone}>{status.label}</Badge>
          </dd>
        </div>
        <div>
          <dt>Total</dt>
          <dd>{plan.totalCreditHours} credit hours</dd>
        </div>
      </dl>

      <div className="plan-terms">
        {plan.terms.map((term) => (
          <section key={term.label} className="plan-term" aria-label={term.label}>
            <h3>{term.label}</h3>
            <p className="details-meta">
              {term.creditHours} / {limitText(term.creditLimit)} credit hours
            </p>
            {term.courses.length === 0 ? (
              <p className="details-meta">No courses in this term.</p>
            ) : (
              <ul>
                {term.courses.map((course) => (
                  <li key={course.id}>
                    <strong>{course.code}</strong> {course.name} <span className="details-meta">{course.creditHours} h</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>

      {plan.reviewHistory?.length > 0 && (
        <section className="plan-reviews" aria-labelledby="reviews-heading">
          <h3 id="reviews-heading">Coordinator responses</h3>
          <ol>
            {[...plan.reviewHistory].reverse().map((review) => (
              <li key={review.decidedAt}>
                <Badge tone={review.decision === 'accepted' ? 'success' : 'error'}>
                  {review.decision === 'accepted' ? 'Accepted' : 'Rejected'}
                </Badge>{' '}
                <span>{review.note}</span>
                <span className="details-meta">
                  {review.decidedBy?.fullName ?? 'Coordinator'} · {formatDateTime(review.decidedAt)}
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}

      {plan.unassignedCourses?.length > 0 && (
        <p className="details-meta">Not yet assigned: {plan.unassignedCourses.map((course) => course.code).join(', ')}.</p>
      )}
      {plan.status === 'draft' && plan.electivesStillNeeded > 0 && <p className="details-meta">{electivesText(plan.electivesStillNeeded)}</p>}
    </div>
  )
}

export default GraduationPlanView
