import { formatDeadline } from '../utils/termDisplay'
import { formatSwapTime, groupNames, groupText, swapStatusTone } from '../utils/swapDisplay'
import ConfirmAction from './ConfirmAction'
import Badge from './ui/Badge'

// Req 38 & 39: the student's open swap request, with what it offers and asks for, and Withdraw.
// onWithdraw() runs the request (see ConfirmAction for how its outcome is shown); `disabled` while another action
// on the page runs.
function OwnSwapRequest({ request, onWithdraw, disabled }) {
  const wanted = groupNames(request.desiredGroups)
  return (
    <section className="schedule-swap-group" aria-label="Your open swap request">
      <dl className="details">
        <dt>Status</dt>
        <dd>
          <Badge tone={swapStatusTone(request.status)}>{request.status}</Badge>
        </dd>
        <dt>Your group</dt>
        <dd>{groupText(request.currentGroup)}</dd>
        <dt>Groups you want</dt>
        <dd>{wanted}</dd>
        <dt>Submitted</dt>
        <dd>
          <time dateTime={request.createdAt}>{formatSwapTime(request.createdAt)}</time>
        </dd>
        {request.swapDeadline && (
          <>
            <dt>Swap deadline</dt>
            <dd>
              <time dateTime={request.swapDeadline}>{formatDeadline(request.swapDeadline)}</time>
            </dd>
          </>
        )}
      </dl>
      <div className="swap-actions">
        <ConfirmAction
          label="Withdraw request"
          title="Withdraw your swap request?"
          confirmLabel="Withdraw request"
          loadingText="Withdrawing..."
          variant="destructive"
          disabled={disabled}
          onConfirm={onWithdraw}
        >
          <p>
            Students in group {wanted} will no longer see it. You can submit a new request before the swap deadline.
          </p>
        </ConfirmAction>
      </div>
    </section>
  )
}

export default OwnSwapRequest
