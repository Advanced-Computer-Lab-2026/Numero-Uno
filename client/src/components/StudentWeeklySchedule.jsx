import { useEffect, useState } from 'react'
import { getWeeklySchedule } from '../api/scheduleTemplateApi'
import { WeekTable } from '../pages/MySchedulePage'
import Alert from './ui/Alert'
import Button from './ui/Button'

const groupText = (group) => `${group.major} · Semester ${group.semester} · Group ${group.studyGroup}`

// Req 31: staff (Advisor, Coordinator, read-only Administrator) view a selected student's weekly schedule,
// with the same calendar the student sees, days off included.
function StudentWeeklySchedule({ token, studentId, onSessionExpired }) {
  const [data, setData] = useState({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    getWeeklySchedule(token, studentId)
      .then((week) => {
        if (!cancelled) setData({ status: 'loaded', week })
      })
      .catch((error) => {
        if (cancelled) return
        if (error.status === 401) onSessionExpired(error.message)
        else setData({ status: 'error', message: error.message })
      })
    return () => {
      cancelled = true
    }
  }, [token, studentId, onSessionExpired, attempt])

  const retry = () => {
    setData({ status: 'loading' })
    setAttempt((value) => value + 1)
  }

  return (
    <section aria-label="Weekly schedule">
      <h2 className="section-heading">Weekly schedule</h2>
      {data.status === 'loading' && <p>Loading schedule...</p>}
      {data.status === 'error' && (
        <>
          <Alert tone="error">{data.message}</Alert>
          <Button variant="secondary" onClick={retry}>
            Try again
          </Button>
        </>
      )}
      {data.status === 'loaded' && !data.week.group && !data.week.advising && (
        <Alert tone="info">This student has no schedule yet.</Alert>
      )}
      {data.status === 'loaded' && (data.week.group || data.week.advising) && (
        <>
          <p className="subtitle">
            {data.week.term} · {data.week.group ? groupText(data.week.group) : 'Advising schedule'} · {data.week.status}
          </p>
          <WeekTable slots={data.week.schedule.slots} />
        </>
      )}
    </section>
  )
}

export default StudentWeeklySchedule
