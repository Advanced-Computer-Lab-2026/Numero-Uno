import { useEffect, useId, useRef, useState } from 'react'
import { chooseDraftCourseSlot, getDraftCourseSlots, removeDraftCourseSlot } from '../api/advisingScheduleDraftApi'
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

// Req 75-78: one draft course's lecture, tutorial and lab groups, each with its day, time, room and remaining
// seats; while the schedule is a draft, a free group can be chosen or replace the chosen one, and the chosen one
// can be removed. The server checks clashes and seats again, so a refusal (someone took the last seat meanwhile)
// is shown here as it comes.
// Give it a `key` of the course's offering id so it reloads when another course is opened.
function DraftCourseSlots({ token, draftId, offeringId, editable, onChanged, onClose, onSessionExpired }) {
  const [data, setData] = useState({ phase: 'loading' })
  const [reload, setReload] = useState(0)
  const [busySlot, setBusySlot] = useState(null)
  // { tone, message } after choosing or removing a group, or null.
  const [notice, setNotice] = useState(null)
  const titleId = useId()
  const sectionRef = useRef(null)
  const noticeRef = useRef(null)

  useEffect(() => {
    let cancelled = false
    getDraftCourseSlots(token, draftId, offeringId)
      .then((result) => {
        if (cancelled) return
        setData({ ...result, phase: 'loaded' })
        setBusySlot(null) // a choice's buttons stay busy until the groups show its result
      })
      .catch((error) => {
        if (cancelled) return
        setBusySlot(null)
        if (error.status === 401) onSessionExpired(error.message)
        else setData({ phase: 'error', message: error.message })
      })
    return () => {
      cancelled = true
    }
  }, [token, draftId, offeringId, onSessionExpired, reload])

  useEffect(() => {
    if (data.phase !== 'loading') sectionRef.current?.focus()
  }, [data.phase])

  useEffect(() => {
    if (notice) noticeRef.current?.focus()
  }, [notice])

  // Chooses `slot` for its type, or with `remove`, removes it (it is the chosen one).
  const change = async (type, slot, { remove = false } = {}) => {
    setBusySlot(slot.id)
    setNotice(null)
    try {
      const { draft } = remove
        ? await removeDraftCourseSlot(token, draftId, offeringId, type)
        : await chooseDraftCourseSlot(token, draftId, offeringId, type, slot.id)
      onChanged(draft)
      setNotice({ tone: 'success', message: `${data.course.code} ${type} group ${slot.groupNumber} ${remove ? 'removed' : 'chosen'}.` })
    } catch (error) {
      if (error.status === 401) {
        onSessionExpired(error.message)
        return
      }
      setNotice({ tone: 'error', message: error.message })
    }
    // Reload the groups either way: their seats may have changed, by this choice or someone else's.
    setReload((value) => value + 1)
  }

  const canChoose = (slot) => editable && data.offering.published && !slot.assigned && !slot.full && !slot.clash

  return (
    <section className="draft-slots" aria-labelledby={titleId} tabIndex={-1} ref={sectionRef}>
      <div className="page-heading">
        <h3 id={titleId}>{data.phase === 'loaded' ? `Slots for ${data.course.code} ${data.course.name}` : 'Slots'}</h3>
        <Button size="sm" variant="secondary" onClick={onClose}>
          Close
        </Button>
      </div>
      {notice && (
        <Alert tone={notice.tone} ref={noticeRef}>
          {notice.message}
        </Alert>
      )}
      {data.phase === 'loading' && <p>Loading the lecture, tutorial and lab groups…</p>}
      {data.phase === 'error' && <Alert tone="error">{data.message}</Alert>}
      {data.phase === 'loaded' && !data.offering.published && (
        <Alert tone="warning">This offering isn&apos;t published, so its groups can&apos;t be chosen.</Alert>
      )}
      {data.phase === 'loaded' && !editable && (
        <p className="field-hint">This schedule is no longer a draft, so its groups can&apos;t be changed here.</p>
      )}
      {data.phase === 'loaded' && data.types.length === 0 && (
        <p>
          This course has no lecture, tutorial or lab groups yet. An Administrator needs to add them to its offering in
          Course offerings.
        </p>
      )}
      {data.phase === 'loaded' &&
        data.types.map(({ type, assignedSlotId, slots }) => (
          <div key={type} className="draft-slot-type">
            <h4>{TYPE_LABELS[type]}</h4>
            <div className="account-table-wrap">
              <table className="account-table stack-on-mobile">
                <thead>
                  <tr>
                    <th>Group</th>
                    <th>Day</th>
                    <th>Time</th>
                    <th>Room</th>
                    <th className="nowrap">Seats left</th>
                    <th>Status</th>
                    <th>
                      <span className="visually-hidden">Action</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {slots.map((slot) => {
                    const name = `${TYPE_LABELS[type]} ${slot.groupNumber}`
                    return (
                      <tr key={slot.id} className={slot.assigned ? 'draft-slot-chosen' : undefined}>
                        <th scope="row" className="nowrap">{name}</th>
                        <td data-label="Day">{slot.day}</td>
                        <td data-label="Time" className="nowrap">
                          {slot.startTime}-{slot.endTime}
                        </td>
                        <td data-label="Room">{slot.room}</td>
                        <td data-label="Seats left" className="nowrap">{seatsLeft(slot)}</td>
                        <td data-label="Status">{slotState(slot)}</td>
                        <td className="account-table-action">
                          {/* Secondary on purpose: the page's one primary action is marking the schedule ready. */}
                          {canChoose(slot) && (
                            <Button
                              size="sm"
                              variant="secondary"
                              loading={busySlot === slot.id}
                              disabled={busySlot !== null}
                              onClick={() => change(type, slot)}
                              aria-label={`${assignedSlotId ? 'Change to' : 'Choose'} ${name}`}
                            >
                              {assignedSlotId ? 'Change to this' : 'Choose'}
                            </Button>
                          )}
                          {editable && slot.assigned && (
                            <Button
                              size="sm"
                              variant="secondary"
                              loading={busySlot === slot.id}
                              disabled={busySlot !== null}
                              onClick={() => change(type, slot, { remove: true })}
                              aria-label={`Remove ${name}`}
                            >
                              Remove
                            </Button>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ))}
    </section>
  )
}

export default DraftCourseSlots
