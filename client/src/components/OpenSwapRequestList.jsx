import { formatSwapTime, groupNames, groupText } from '../utils/swapDisplay'
import ConfirmAction from './ConfirmAction'
import GroupCoursesTable from './GroupCoursesTable'

// Req 36 & 37: open requests that ask for the student's group. Each shows the requester's group, its complete
// schedule and the groups it asks for, never who made it, and a confirmed "Swap into group ..." action.
//   myGroup      — the student's current group, to say where the other student goes
//   onComplete(request) — runs the swap (see ConfirmAction for how its outcome is shown)
//   disabled     — another action on the page is running
function OpenSwapRequestList({ requests, myGroup, onComplete, disabled }) {
  return requests.map((request) => {
    const target = request.currentGroup.studyGroup
    return (
      <section key={request.id} className="schedule-swap-group swap-item" aria-label={`Request from group ${target}`}>
        <h3>{groupText(request.currentGroup)}</h3>
        <dl className="details">
          <dt>Wants</dt>
          <dd>{groupNames(request.desiredGroups)}</dd>
          <dt>Posted</dt>
          <dd>
            <time dateTime={request.createdAt}>{formatSwapTime(request.createdAt)}</time>
          </dd>
        </dl>
        <GroupCoursesTable courses={request.currentGroup.courses} />
        <div className="swap-actions">
          <ConfirmAction
            label={`Swap into group ${target}`}
            title={`Swap your schedule for group ${target}'s?`}
            confirmLabel={`Swap into group ${target}`}
            loadingText="Swapping..."
            disabled={disabled}
            onConfirm={() => onComplete(request)}
          >
            <p>
              You move to group {target} and take the schedule above. The other student moves to your group,{' '}
              {myGroup.studyGroup}. Your courses stay the same. This can&apos;t be undone.
            </p>
          </ConfirmAction>
        </div>
      </section>
    )
  })
}

export default OpenSwapRequestList
