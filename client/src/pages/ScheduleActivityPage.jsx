import { useEffect, useRef } from 'react'
import ScheduleActivityHistory from '../components/ScheduleActivityHistory'
import Card from '../components/ui/Card'

// Req 123-126: the global history page, with its search, filters and export. A Coordinator or an Administrator sees every advising student's
// schedule processing and reopening actions here; one student's history is on that student's details
// (Students page).
function ScheduleActivityPage({ token, onSessionExpired }) {
  const headingRef = useRef(null)

  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  return (
    <main className="page page-top">
      <Card wide className="card-activity">
        <h1 ref={headingRef} tabIndex={-1}>
          Schedule activity
        </h1>
        <p className="subtitle">
          Every time an advising schedule is processed or reopened, the system records it here. Entries cannot be
          added, edited or deleted.
        </p>
        <ScheduleActivityHistory token={token} filterable onSessionExpired={onSessionExpired} />
      </Card>
    </main>
  )
}

export default ScheduleActivityPage
