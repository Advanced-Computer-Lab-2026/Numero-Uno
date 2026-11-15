import { useEffect, useId, useRef, useState } from 'react'
import { getDraftCourseSlots } from '../api/advisingScheduleDraftApi'
import Alert from './ui/Alert'
import Button from './ui/Button'

const TYPE_LABELS = { lecture: 'Lecture', tutorial: 'Tutorial', lab: 'Lab' }

const seatsLeft = (slot) => `${slot.remainingCapacity} of ${slot.maxCapacity}`

// What a group's row says about it: chosen, full, clashing with a slot already chosen, or free to choose.
function slotState(slot) {
  if (slot.assigned) return 'Chosen'
  if (slot.full) return 'Full'
  if (slot.clash) return `Clashes with ${slot.clash}`
  return 'Available'
}

// Req 75: one draft course's lecture, tutorial and lab groups, each with its day, time, room and remaining
// seats. Give it a `key` of the course's offering id so it reloads when another course is opened.
function DraftCourseSlots({ token, draftId, offeringId, onClose, onSessionExpired }) {
  const [data, setData] = useState({ phase: 'loading' })
  const titleId = useId()
  const sectionRef = useRef(null)

  useEffect(() => {
    let cancelled = false
    getDraftCourseSlots(token, draftId, offeringId)
      .then((result) => {
        if (!cancelled) setData({ ...result, phase: 'loaded' })
      })
      .catch((error) => {
        if (cancelled) return
        if (error.status === 401) onSessionExpired(error.message)
        else setData({ phase: 'error', message: error.message })
      })
    return () => {
      cancelled = true
    }
  }, [token, draftId, offeringId, onSessionExpired])

  useEffect(() => {
    if (data.phase !== 'loading') sectionRef.current?.focus()
  }, [data.phase])

  return (
    <section className="draft-slots" aria-labelledby={titleId} tabIndex={-1} ref={sectionRef}>
      <div className="page-heading">
        <h3 id={titleId}>{data.phase === 'loaded' ? `Slots for ${data.course.code} ${data.course.name}` : 'Slots'}</h3>
        <Button size="sm" variant="secondary" onClick={onClose}>
          Close
        </Button>
      </div>
      {data.phase === 'loading' && <p>Loading the lecture, tutorial and lab groups…</p>}
      {data.phase === 'error' && <Alert tone="error">{data.message}</Alert>}
      {data.phase === 'loaded' && !data.offering.published && (
        <Alert tone="warning">This offering isn&apos;t published, so its groups can&apos;t be chosen.</Alert>
      )}
      {data.phase === 'loaded' && data.types.length === 0 && <p>This course has no lecture, tutorial or lab groups yet.</p>}
      {data.phase === 'loaded' &&
        data.types.map(({ type, slots }) => (
          <div key={type} className="draft-slot-type">
            <h4>{TYPE_LABELS[type]}</h4>
            <div className="account-table-wrap">
              <table className="account-table">
                <thead>
                  <tr>
                    <th>Group</th>
                    <th>Day</th>
                    <th>Time</th>
                    <th>Room</th>
                    <th>Seats left</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {slots.map((slot) => (
                    <tr key={slot.id} className={slot.assigned ? 'draft-slot-chosen' : undefined}>
                      <th scope="row">
                        {TYPE_LABELS[type]} {slot.groupNumber}
                      </th>
                      <td>{slot.day}</td>
                      <td className="nowrap">
                        {slot.startTime}-{slot.endTime}
                      </td>
                      <td>{slot.room}</td>
                      <td>{seatsLeft(slot)}</td>
                      <td>{slotState(slot)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
    </section>
  )
}

export default DraftCourseSlots
