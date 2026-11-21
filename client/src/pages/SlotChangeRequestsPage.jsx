import { useCallback, useEffect, useRef, useState } from 'react'
import { getMySlotChangeRequests, withdrawSlotChangeRequest } from '../api/slotChangeRequestApi'
import SlotChangeRequestForm from '../components/SlotChangeRequestForm'
import SlotChangeRequestList from '../components/SlotChangeRequestList'
import SlotChangeRequestsSkeleton from '../components/SlotChangeRequestsSkeleton'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import { requestSubject } from '../utils/slotChangeDisplay'
import { formatDeadline } from '../utils/termDisplay'

const READY = 'Ready for Student Review'

// The refusals that mean things changed under the student (a request answered meanwhile or already withdrawn, the
// deadline passed, the schedule no longer ready, the slot already pending): the page reloads to show how things are
// now, with the reason on top, for a withdrawal and a submission alike.
const STALE = [403, 404, 409]

// Req 40-42 (Advising Students): slot-change requests on the schedule their Advisor prepared, on one page, laid out
// like Swap requests.
//   Request a slot change — the advising deadline and the form (Req 40), or why a request can't be made now
//   Your requests         — every request with its status and response, and Withdraw on Pending ones (Req 41, 42)
// Loading shows a skeleton; a failed load an error with Try again. After an action the page re-fetches in place
// (no skeleton) and shows the outcome in an Alert at the top, which receives focus.
function SlotChangeRequestsPage({ token, onSessionExpired }) {
  const [state, setState] = useState({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [notice, setNotice] = useState(null) // { tone, message } after an action, or null
  // True from the moment an action starts until the page has reloaded after it. Meanwhile every other action waits,
  // as on the Swap requests and Notifications pages, so two requests can't overlap or act on stale data.
  const [busy, setBusy] = useState(false)
  const headingRef = useRef(null)
  const noticeRef = useRef(null)

  const load = useCallback(() => getMySlotChangeRequests(token), [token])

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

  // An action is starting: the last outcome no longer describes the page, so it goes (otherwise a new error would sit
  // under an old success message), and every other action waits.
  const startAction = () => {
    setNotice(null)
    setBusy(true)
  }
  const handleBusyChange = (busyNow) => (busyNow ? startAction() : setBusy(false))

  // Runs one action. A stale refusal reloads the page with the reason on top; any other failure is thrown to the
  // confirmation that started it, which stays open for a retry.
  const runAction = async (action, describeSuccess) => {
    startAction()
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

  const withdraw = (request) =>
    runAction(
      () => withdrawSlotChangeRequest(token, request.id),
      () => `Your request to change your ${requestSubject(request.course, request.componentType)} slot was withdrawn.`,
    )

  // A refused submission that means things changed under the student is handled like a stale Withdraw: reload, with
  // the reason on top. The form shows any other failure itself.
  const handleRefused = (error) => {
    if (!STALE.includes(error.status)) return false
    refresh({ tone: 'error', message: error.message })
    return true
  }

  const handleSubmitted = (request) =>
    refresh({
      tone: 'success',
      message:
        `Your request to change your ${requestSubject(request.course, request.componentType)} slot is pending. ` +
        'Your Advisor or Coordinator will answer it here.',
    })

  const loaded = state.status === 'loaded'
  const schedule = loaded ? state.schedule : null
  const requestable = loaded ? schedule.slots.filter((item) => !item.pendingRequestId) : []
  const pendingSlots = loaded ? schedule.slots.length - requestable.length : 0
  // Past the deadline while still under review: say when it closed, as the swap page does.
  const deadlineClosed = loaded && schedule.status === READY && schedule.advisingDeadlinePassed

  return (
    <main className="page page-top">
      <Card wide className="card-catalogue">
        <h1 ref={headingRef} tabIndex={-1}>
          Slot-change requests
        </h1>
        <p className="subtitle">
          Ask your Advisor or Coordinator to change one lecture, tutorial or lab slot in the schedule prepared for your
          review.
        </p>

        {notice && (
          <Alert tone={notice.tone} ref={noticeRef}>
            {notice.message}
          </Alert>
        )}

        {state.status === 'loading' && <SlotChangeRequestsSkeleton />}
        {state.status === 'error' && (
          <>
            <Alert tone="error">{state.message}</Alert>
            <Button variant="secondary" onClick={retry}>
              Try again
            </Button>
          </>
        )}

        {loaded && (
          <>
            <h2 className="section-heading">Request a slot change</h2>
            {deadlineClosed && (
              <Alert tone="warning">
                The advising deadline for {schedule.term} passed on {formatDeadline(schedule.advisingDeadline)}. Slot
                changes can no longer be requested.
              </Alert>
            )}
            {!schedule.canRequest && !deadlineClosed && <Alert tone="info">{schedule.unavailableReason}</Alert>}
            {schedule.canRequest && (
              // The term-and-deadline block of Scheduling preferences (Req 57), whose margins set it apart from the form.
              <dl className="advising-details">
                <div>
                  <dt>Academic term</dt>
                  <dd>{schedule.term}</dd>
                </div>
                <div>
                  <dt>Advising deadline</dt>
                  <dd>
                    <time dateTime={schedule.advisingDeadline}>{formatDeadline(schedule.advisingDeadline)}</time>
                  </dd>
                </div>
              </dl>
            )}
            {schedule.canRequest && requestable.length === 0 && (
              <Alert tone="info">
                Every slot in your schedule already has a pending request. Withdraw one to ask about that slot again.
              </Alert>
            )}
            {schedule.canRequest && requestable.length > 0 && (
              <SlotChangeRequestForm
                key={state.requests.length} // a fresh, empty form after each new request
                token={token}
                slots={requestable}
                pendingCount={pendingSlots}
                onSubmitted={handleSubmitted}
                onRefused={handleRefused}
                onSessionExpired={onSessionExpired}
                disabled={busy}
                onBusyChange={handleBusyChange}
              />
            )}

            <h2 className="section-heading">Your requests</h2>
            {state.requests.length === 0 ? (
              <Alert tone="info">You haven&apos;t requested a slot change yet.</Alert>
            ) : (
              <SlotChangeRequestList requests={state.requests} onWithdraw={withdraw} disabled={busy} />
            )}
          </>
        )}
      </Card>
    </main>
  )
}

export default SlotChangeRequestsPage
