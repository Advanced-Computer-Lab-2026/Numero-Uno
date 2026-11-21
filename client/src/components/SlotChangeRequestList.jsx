import { roleLabel } from '../utils/roles'
import { formatRequestTime, requestHeading, requestSubject, slotChangeStatusTone, slotText } from '../utils/slotChangeDisplay'
import ConfirmAction from './ConfirmAction'
import Badge from './ui/Badge'

// An empty value, as Swap history and My profile show one.
const EMPTY = '—'

// Req 41 & 42: every slot-change request the student made, newest first as the server sends them. Each shows its
// academic term (so requests from different terms can be told apart), the slot it is about (as it was when asked),
// the student's note, its status and, once the Advisor or Coordinator has
// answered, who answered, when and their note, and for an Approved request the new slot. Only a Pending request has
// Withdraw, confirmed first.
//   onWithdraw(request) — runs the withdrawal (see ConfirmAction for how its outcome is shown)
//   disabled            — another action on the page is running
function SlotChangeRequestList({ requests, onWithdraw, disabled }) {
  return requests.map((request) => {
    const subject = requestSubject(request.course, request.componentType)
    const { response } = request
    return (
      <section key={request.id} className="schedule-swap-group swap-item" aria-label={`${subject} request, ${request.status}`}>
        <h3>{requestHeading(request)}</h3>
        <dl className="details">
          <dt>Status</dt>
          <dd>
            <Badge tone={slotChangeStatusTone(request.status)}>{request.status}</Badge>
          </dd>
          <dt>Academic term</dt>
          <dd>{request.term ?? EMPTY}</dd>
          <dt>{request.replacementSlot ? 'Previous slot' : 'Slot'}</dt>
          <dd>{request.currentSlot ? slotText(request.currentSlot) : EMPTY}</dd>
          {request.replacementSlot && (
            <>
              <dt>New slot</dt>
              <dd>{slotText(request.replacementSlot)}</dd>
            </>
          )}
          <dt>Your note</dt>
          <dd>{request.note ?? EMPTY}</dd>
          <dt>Submitted</dt>
          <dd>
            <time dateTime={request.createdAt}>{formatRequestTime(request.createdAt)}</time>
          </dd>
          {response && (
            <>
              <dt>Answered by</dt>
              <dd>
                {response.respondedBy
                  ? `${response.respondedBy.fullName} (${roleLabel(response.respondedBy.role)})`
                  : 'Your Advisor or Coordinator'}
                {' · '}
                <time dateTime={response.respondedAt}>{formatRequestTime(response.respondedAt)}</time>
              </dd>
              <dt>Response</dt>
              <dd>{response.note ?? EMPTY}</dd>
            </>
          )}
          {!response && request.status === 'Pending' && (
            <>
              <dt>Response</dt>
              <dd>Waiting for your Advisor or Coordinator</dd>
            </>
          )}
          {request.withdrawnAt && (
            <>
              <dt>Withdrawn</dt>
              <dd>
                <time dateTime={request.withdrawnAt}>{formatRequestTime(request.withdrawnAt)}</time>
              </dd>
            </>
          )}
        </dl>
        {request.status === 'Pending' && (
          <div className="swap-actions">
            <ConfirmAction
              label="Withdraw request"
              ariaLabel={`Withdraw request: ${subject}`}
              title={`Withdraw your request to change your ${subject} slot?`}
              confirmLabel="Withdraw request"
              loadingText="Withdrawing..."
              variant="destructive"
              disabled={disabled}
              onConfirm={() => onWithdraw(request)}
            >
              <p>
                Your Advisor or Coordinator will no longer act on it, and your schedule stays as it is. You can ask about
                this slot again while your schedule is ready for review, before the advising deadline.
              </p>
            </ConfirmAction>
          </div>
        )}
      </section>
    )
  })
}

export default SlotChangeRequestList
