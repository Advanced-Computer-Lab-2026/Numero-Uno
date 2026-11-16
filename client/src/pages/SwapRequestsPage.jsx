import { useCallback, useEffect, useRef, useState } from 'react'
import { getEligibleSwapGroups, getWeeklySchedule } from '../api/scheduleTemplateApi'
import {
  completeSwapRequest,
  getMySwapRequests,
  getOpenSwapRequests,
  withdrawSwapRequest,
} from '../api/swapRequestApi'
import OpenSwapRequestList from '../components/OpenSwapRequestList'
import OwnSwapRequest from '../components/OwnSwapRequest'
import SwapHistory from '../components/SwapHistory'
import SwapRequestForm from '../components/SwapRequestForm'
import SwapRequestsSkeleton from '../components/SwapRequestsSkeleton'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import { groupNames } from '../utils/swapDisplay'
import { formatDeadline } from '../utils/termDisplay'

// The refusals that mean the request changed under the student (completed or withdrawn by someone else, past the
// deadline, no longer eligible): the page reloads to show how things are now, with the reason on top.
const STALE = [403, 404, 409]

// Req 35-39 (Normal Students): whole-schedule swaps, on one page.
//   Your swap request     — the open one with Withdraw (Req 38, 39), or the form to submit one (Req 35)
//   Requests you can take — open requests asking for the student's group, each with "Swap into group" (Req 36, 37)
//   History               — every request submitted, and those taken (Req 38)
// Loading shows a skeleton; a failed load an error with Try again. After an action the page re-fetches in place
// (no skeleton) and shows the outcome in an Alert at the top, which receives focus.
function SwapRequestsPage({ token, onSessionExpired }) {
  const [state, setState] = useState({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [notice, setNotice] = useState(null) // { tone, message } after an action, or null
  // True from the moment an action (submit, withdraw, swap) starts until the page has reloaded after it. Meanwhile
  // every other action waits, as on the Notifications page, so two requests can't overlap or act on stale data.
  const [busy, setBusy] = useState(false)
  const headingRef = useRef(null)
  const noticeRef = useRef(null)

  const load = useCallback(
    () =>
      Promise.all([
        getWeeklySchedule(token),
        getEligibleSwapGroups(token),
        getMySwapRequests(token),
        getOpenSwapRequests(token),
      ]).then(([week, { eligibleGroups }, mine, { requests }]) => ({ week, groups: eligibleGroups, mine, open: requests })),
    [token],
  )

  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  useEffect(() => {
    if (notice) noticeRef.current?.focus()
  }, [notice])

  useEffect(() => {
    let cancelled = false
    load()
      .then((data) => {
        if (!cancelled) setState({ status: 'loaded', ...data })
      })
      .catch((error) => {
        if (cancelled) return
        if (error.status === 401) onSessionExpired(error.message)
        else setState({ status: 'error', message: error.message })
      })
    return () => {
      cancelled = true
    }
  }, [load, attempt, onSessionExpired])

  const retry = () => {
    headingRef.current?.focus() // the Try again button is about to disappear; keep focus on the page
    setNotice(null)
    setState({ status: 'loading' })
    setAttempt((n) => n + 1)
  }

  // Re-fetch after an action, keeping the current content on screen, then show the outcome and free the page.
  const refresh = async (outcome) => {
    try {
      setState({ status: 'loaded', ...(await load()) })
    } catch (error) {
      setBusy(false)
      if (error.status === 401) {
        onSessionExpired(error.message)
        return
      }
      setState({ status: 'error', message: error.message })
    }
    setBusy(false)
    setNotice({ ...outcome }) // a fresh object, so the same message twice still refocuses
  }

  // Runs one action. A stale refusal reloads the page with the reason on top; any other failure is thrown to the
  // confirmation that started it, which stays open for a retry.
  const runAction = async (action, describeSuccess) => {
    setBusy(true)
    let result
    try {
      result = await action()
    } catch (error) {
      if (error.status === 401) {
        setBusy(false)
        return onSessionExpired(error.message)
      }
      if (STALE.includes(error.status)) return refresh({ tone: 'error', message: error.message })
      setBusy(false)
      throw error
    }
    return refresh({ tone: 'success', message: describeSuccess(result) })
  }

  const handleSubmitted = (request) =>
    refresh({
      tone: 'success',
      message: `Your swap request is open. Students in group ${groupNames(request.desiredGroups)} can now take it.`,
    })

  const withdraw = (request) =>
    runAction(() => withdrawSwapRequest(token, request.id), () => 'Your swap request was withdrawn.')

  const complete = (request) =>
    runAction(
      () => completeSwapRequest(token, request.id),
      ({ swap }) =>
        `Swap completed. You are now in group ${swap.movedTo.studyGroup}, and your weekly schedule has changed.` +
        (swap.closedOwnRequest ? ' Your own open request was closed, since you left the group it offered.' : ''),
    )

  const loaded = state.status === 'loaded'
  const ownOpen = loaded ? state.mine.submitted.find((request) => request.status === 'Open') : null
  const hasHistory = loaded && (state.mine.submitted.length > 0 || state.mine.completed.length > 0)
  // The term of the student's schedule with its swap deadline (Req 16), shown before they act.
  const currentTerm = loaded ? state.mine.currentTerm : null
  const deadlinePassed = Boolean(currentTerm?.swapDeadlinePassed)

  return (
    <main className="page page-top">
      <Card wide className="card-catalogue">
        <h1 ref={headingRef} tabIndex={-1}>
          Swap requests
        </h1>
        <p className="subtitle">
          Trade your whole schedule with a student in another group of the same term who studies exactly your courses.
        </p>

        {notice && (
          <Alert tone={notice.tone} ref={noticeRef}>
            {notice.message}
          </Alert>
        )}

        {state.status === 'loading' && <SwapRequestsSkeleton />}
        {state.status === 'error' && (
          <>
            <Alert tone="error">{state.message}</Alert>
            <Button variant="secondary" onClick={retry}>
              Try again
            </Button>
          </>
        )}

        {loaded && !state.week.term && (
          <Alert tone="info">
            You haven&apos;t been assigned to a study group yet. You can swap once the Coordinator assigns you.
          </Alert>
        )}

        {loaded && state.week.term && (
          <>
            <h2 className="section-heading">Your swap request</h2>
            {deadlinePassed && (
              <Alert tone="warning">
                The swap deadline for {currentTerm.label} passed on {formatDeadline(currentTerm.swapDeadline)}. Swap
                requests can no longer be submitted, taken or withdrawn.
              </Alert>
            )}
            {currentTerm && !deadlinePassed && (
              <dl className="details">
                <dt>Swap deadline</dt>
                <dd>
                  <time dateTime={currentTerm.swapDeadline}>{formatDeadline(currentTerm.swapDeadline)}</time>
                </dd>
              </dl>
            )}
            {ownOpen && <OwnSwapRequest request={ownOpen} onWithdraw={() => withdraw(ownOpen)} disabled={busy} />}
            {!ownOpen && !deadlinePassed && state.groups.length === 0 && (
              <Alert tone="info">No other group in {state.week.term} has exactly your courses, so there is no group to swap into.</Alert>
            )}
            {!ownOpen && !deadlinePassed && state.groups.length > 0 && (
              <SwapRequestForm
                key={state.mine.submitted.length} // a fresh, empty form after each new or closed request
                token={token}
                week={state.week}
                groups={state.groups}
                onSubmitted={handleSubmitted}
                onSessionExpired={onSessionExpired}
                disabled={busy}
                onBusyChange={setBusy}
              />
            )}

            <h2 className="section-heading">Requests you can take</h2>
            {state.open.length === 0 ? (
              <Alert tone="info">No open request asks for your group, {state.week.group.studyGroup}, right now.</Alert>
            ) : (
              <OpenSwapRequestList requests={state.open} myGroup={state.week.group} onComplete={complete} disabled={busy} />
            )}

            <h2 className="section-heading">History</h2>
            {hasHistory ? (
              <SwapHistory submitted={state.mine.submitted} completed={state.mine.completed} />
            ) : (
              <Alert tone="info">You haven&apos;t submitted or taken a swap request yet.</Alert>
            )}
          </>
        )}
      </Card>
    </main>
  )
}

export default SwapRequestsPage
