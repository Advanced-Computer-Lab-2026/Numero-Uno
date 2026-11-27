import Badge from './ui/Badge'
import { exitExamStatus } from '../utils/exitExamStatus'
import { formatDateTime } from '../utils/formatDate'
import './ExitExamRequests.css'

const formatTime = (value) => (value ? formatDateTime(value) : '—')

// One exit-exam request (Req 108 Advisor view, Req 115 student view): the course and its status, one line on when
// and by whom it was requested, then the Advisor's reason and the Coordinator's response. Each fact appears once.
//
//   meaning  optional line saying what the status means for the reader (the student's page)
//   latest   marks the newest of several requests
function ExitExamRequestCard({ request, meaning, latest = false, as: Tag = 'li' }) {
  const status = exitExamStatus(request.status)
  const hours = request.course?.creditHours

  return (
    <Tag
      className={`exit-exam-request is-${request.status}`}
      aria-label={Tag === 'li' ? undefined : `Exit-exam request for ${request.course?.code ?? 'a course'}`}
    >
      <div className="exit-exam-request-top">
        <div className="exit-exam-request-course">
          <strong>
            {request.course?.code ?? '—'}
            {latest && <span className="exit-exam-request-latest">Latest</span>}
          </strong>
          <span>{request.course?.name}</span>
        </div>
        <Badge tone={status.tone}>{status.label}</Badge>
      </div>

      <p className="exit-exam-request-meta">
        {hours != null && `${hours} credit hours · `}
        Requested {formatTime(request.createdAt)} by {request.requestedBy?.fullName ?? '—'}
      </p>

      {meaning && <p className="exit-exam-request-meaning">{meaning}</p>}

      <dl className="exit-exam-request-body">
        <div>
          <dt>Advisor&apos;s reason</dt>
          <dd>{request.reason}</dd>
        </div>
        {/* Req 109: the Coordinator's note; a rejected course must be placed in a valid term. */}
        <div>
          <dt>Coordinator response</dt>
          {request.response ? (
            <dd>
              {request.response.note}
              <span className="exit-exam-request-by">
                {request.response.decidedBy?.fullName ?? '—'} · {formatTime(request.response.decidedAt)}
              </span>
            </dd>
          ) : (
            <dd className="exit-exam-request-waiting">Awaiting the Coordinator&apos;s decision</dd>
          )}
        </div>
      </dl>
    </Tag>
  )
}

export default ExitExamRequestCard
