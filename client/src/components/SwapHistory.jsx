import { formatSwapTime, groupNames, swapOutcome, swapStatusTone } from '../utils/swapDisplay'
import Badge from './ui/Badge'

// Req 38: every swap request the student submitted, with its groups, status and outcome, and the requests of other
// students they took. Newest first, as the server sends them.
function SwapHistory({ submitted, completed }) {
  return (
    <>
      {submitted.length > 0 && (
        <section className="schedule-swap-group" aria-labelledby="swap-history-submitted">
          <h3 id="swap-history-submitted">Requests you submitted</h3>
          <div className="account-table-wrap">
            <table className="course-table">
              <thead>
                <tr>
                  <th>Submitted</th>
                  <th>Your group</th>
                  <th>Groups wanted</th>
                  <th>Status</th>
                  <th>Outcome</th>
                </tr>
              </thead>
              <tbody>
                {submitted.map((request) => (
                  <tr key={request.id}>
                    <td data-label="Submitted">
                      <time dateTime={request.createdAt}>{formatSwapTime(request.createdAt)}</time>
                    </td>
                    <td data-label="Your group">{request.currentGroup?.studyGroup ?? '—'}</td>
                    <td data-label="Groups wanted">{groupNames(request.desiredGroups)}</td>
                    <td data-label="Status">
                      <Badge tone={swapStatusTone(request.status)}>{request.status}</Badge>
                    </td>
                    <td data-label="Outcome">{swapOutcome(request)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {completed.length > 0 && (
        <section className="schedule-swap-group" aria-labelledby="swap-history-completed">
          <h3 id="swap-history-completed">Requests you took</h3>
          <div className="account-table-wrap">
            <table className="course-table">
              <thead>
                <tr>
                  <th>Swapped</th>
                  <th>From group</th>
                  <th>Into group</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {completed.map((request) => (
                  <tr key={request.id}>
                    <td data-label="Swapped">
                      <time dateTime={request.completedAt}>{formatSwapTime(request.completedAt)}</time>
                    </td>
                    <td data-label="From group">{request.leftGroup?.studyGroup ?? '—'}</td>
                    <td data-label="Into group">{request.tookGroup?.studyGroup ?? '—'}</td>
                    <td data-label="Status">
                      <Badge tone={swapStatusTone(request.status)}>{request.status}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  )
}

export default SwapHistory
