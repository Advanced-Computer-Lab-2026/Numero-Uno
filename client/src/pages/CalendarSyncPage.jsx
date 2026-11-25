import { useEffect, useRef, useState } from 'react'
import { disconnectCalendar, getCalendarStatus, startGoogleConnection, syncCalendar } from '../api/calendarApi'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import { formatDateTime } from '../utils/formatDate'

const formatTime = (value) => (value ? formatDateTime(value) : 'Never')

// Only ever leave the app for Google's own sign-in page over HTTPS, whatever the response contains.
function googleSignInUrl(value) {
  let url
  try {
    url = new URL(value)
  } catch {
    url = null
  }
  if (!url || url.protocol !== 'https:' || url.hostname !== 'accounts.google.com') {
    throw new Error('Could not start Google sign-in. Please try again.')
  }
  return url.toString()
}

// What Google's redirect back to the app (?calendar=connected|failed) means, shown once.
const RETURN_NOTICES = {
  connected: { tone: 'success', message: 'Google Calendar connected. Synchronize to add your schedule.' },
  failed: { tone: 'error', message: 'Google Calendar was not connected. Please try again.' },
}

// Req 116: connect Google Calendar through Google's own sign-in (OAuth; this site never sees the password) and copy
// the processed weekly schedule into it as recurring events for the teaching period.
// `returnStatus` is the outcome Google's redirect brought back, if this page was opened by it.
function CalendarSyncPage({ token, onSessionExpired, returnStatus, navigate = (url) => window.location.assign(url) }) {
  const [state, setState] = useState({ status: 'loading' })
  const [busy, setBusy] = useState(null)
  const [notice, setNotice] = useState(RETURN_NOTICES[returnStatus] ?? null)
  const headingRef = useRef(null)

  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  useEffect(() => {
    let cancelled = false
    getCalendarStatus(token)
      .then((status) => !cancelled && setState({ status: 'loaded', ...status }))
      .catch((error) => {
        if (cancelled) return
        if (error.status === 401) onSessionExpired(error.message)
        else setState({ status: 'error', message: error.message })
      })
    return () => {
      cancelled = true
    }
  }, [token, onSessionExpired])

  const run = async (action, work) => {
    setBusy(action)
    setNotice(null)
    try {
      await work()
    } catch (error) {
      if (error.status === 401) onSessionExpired(error.message)
      else setNotice({ tone: 'error', message: error.message })
    } finally {
      setBusy(null)
    }
  }

  const connect = () =>
    run('connect', async () => {
      const { authUrl } = await startGoogleConnection(token)
      navigate(googleSignInUrl(authUrl))
    })

  const sync = () =>
    run('sync', async () => {
      const { eventCount, lastSyncedAt } = await syncCalendar(token)
      setState((current) => ({ ...current, eventCount, lastSyncedAt }))
      setNotice({
        tone: 'success',
        message: `Your schedule is in Google Calendar: ${eventCount} weekly event${eventCount === 1 ? '' : 's'}.`,
      })
    })

  const disconnect = () =>
    run('disconnect', async () => {
      await disconnectCalendar(token)
      setState((current) => ({ ...current, connected: false, eventCount: 0, lastSyncedAt: null }))
      setNotice({ tone: 'success', message: 'Google Calendar disconnected. Events already added stay in your calendar.' })
    })

  return (
    <main className="page page-top">
      <Card wide className="card-wallet">
        <h1 ref={headingRef} tabIndex={-1}>
          Calendar sync
        </h1>
        <p className="subtitle">
          Add your processed weekly schedule to Google Calendar. You sign in on Google's own page; this site never asks
          for your Google password.
        </p>

        {notice && <Alert tone={notice.tone}>{notice.message}</Alert>}
        {state.status === 'loading' && <p>Loading your calendar connection...</p>}
        {state.status === 'error' && <Alert tone="error">{state.message}</Alert>}

        {state.status === 'loaded' && !state.configured && (
          <Alert tone="info">Calendar sync is not available yet. Please ask the system administrator.</Alert>
        )}

        {state.status === 'loaded' && state.configured && !state.connected && (
          <div className="form-actions">
            <Button onClick={connect} loading={busy === 'connect'} loadingText="Opening Google...">
              Connect Google Calendar
            </Button>
          </div>
        )}

        {state.status === 'loaded' && state.configured && state.connected && (
          <>
            <dl className="plan-facts">
              <div>
                <dt>Provider</dt>
                <dd>Google Calendar</dd>
              </div>
              <div>
                <dt>Last synchronized</dt>
                <dd>{formatTime(state.lastSyncedAt)}</dd>
              </div>
              <div>
                <dt>Events</dt>
                <dd>{state.eventCount}</dd>
              </div>
            </dl>
            <p className="details-meta">
              Each lecture, tutorial and lab repeats weekly for the teaching period, in Cairo time. Synchronizing again
              replaces the events added last time.
            </p>
            <div className="form-actions">
              <Button onClick={sync} loading={busy === 'sync'} loadingText="Synchronizing..." disabled={Boolean(busy)}>
                Synchronize schedule
              </Button>
              <Button
                variant="secondary"
                onClick={disconnect}
                loading={busy === 'disconnect'}
                loadingText="Disconnecting..."
                disabled={Boolean(busy)}
              >
                Disconnect
              </Button>
            </div>
          </>
        )}
      </Card>
    </main>
  )
}

export default CalendarSyncPage
