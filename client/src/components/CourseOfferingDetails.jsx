import { useState } from 'react'
import { deleteCourseOffering, setOfferingPublication } from '../api/courseOfferingApi'
import Alert from './ui/Alert'
import Button from './ui/Button'
import Card from './ui/Card'
import ConfirmAction from './ConfirmAction'
import CourseOfferingSlotForm from './CourseOfferingSlotForm'

const label = (item) => item?.label ?? (item?.code ? `${item.code} — ${item.name}` : '—')

function CourseOfferingDetails({ token, offering, isAdmin, onBack, onEdit, onChanged, onDeleted, onSessionExpired }) {
  const [addingSlot, setAddingSlot] = useState(false)
  const [feedback, setFeedback] = useState(null)
  const [working, setWorking] = useState(false)

  const publish = async () => {
    setWorking(true); setFeedback(null)
    try {
      const result = await setOfferingPublication(token, offering.academicTerm.id ?? offering.academicTerm._id, !offering.published, offering.id ?? offering._id)
      const updated = result.result?.find?.((item) => (item.id ?? item._id) === (offering.id ?? offering._id))
      onChanged(updated ?? { ...offering, published: !offering.published })
    } catch (error) {
      if (error.status === 401) onSessionExpired(error.message); else setFeedback({ tone: 'error', message: error.message })
    } finally { setWorking(false) }
  }

  // Runs from the confirmation panel, which shows any error itself and stays open.
  const remove = async () => {
    setWorking(true); setFeedback(null)
    try { await deleteCourseOffering(token, offering.id ?? offering._id); onDeleted() }
    catch (error) { if (error.status === 401) onSessionExpired(error.message); else throw error }
    finally { setWorking(false) }
  }

  return <main className="page page-top">
    <Card wide className="course-offering-card">
      <Button variant="link" className="back-link" onClick={onBack}>← Back to course offerings</Button>
      <div className="page-heading"><h1>{label(offering.course)}</h1><span className={`offering-status ${offering.published ? 'is-published' : ''}`}>{offering.published ? 'Published' : 'Draft'}</span></div>
      <p className="subtitle">{label(offering.academicTerm)}</p>
      {feedback && <Alert tone={feedback.tone}>{feedback.message}</Alert>}
      <dl className="details">
        <dt>Eligible groups</dt><dd>{(offering.eligibleGroups ?? []).map((group) => `${group.major}, semester ${group.semester}`).join('; ')}</dd>
        <dt>Instructors</dt><dd>{(offering.instructors ?? []).map((person) => person.fullName ?? person.email).join(', ') || 'None assigned'}</dd>
      </dl>

      <h2 className="section-heading">Slots</h2>
      {offering.slots?.length ? <ul className="offering-slot-list">{offering.slots.map((slot) => <li key={slot.id ?? slot._id}>
        <div className="offering-slot-summary"><strong>{slot.type} group {slot.groupNumber}</strong><span>{slot.day}, {slot.startTime}–{slot.endTime} · Room {slot.room}</span><span>{slot.assignedStudentCount} assigned · {slot.maxCapacity - slot.assignedStudentCount} of {slot.maxCapacity} seats remaining</span></div>
        {isAdmin && <CourseOfferingSlotForm token={token} offering={offering} slot={slot} onChanged={onChanged} onSessionExpired={onSessionExpired} />}
      </li>)}</ul> : <Alert tone="info">No slots have been added yet.</Alert>}

      {isAdmin && addingSlot && <div className="offering-add-slot"><h2 className="section-heading">Add slot</h2><CourseOfferingSlotForm token={token} offering={offering} onChanged={(updated) => { onChanged(updated); setAddingSlot(false) }} onSessionExpired={onSessionExpired} /></div>}

      {isAdmin && <div className="details-actions">
        <Button variant="secondary" onClick={onEdit}>Edit offering</Button>
        <Button variant="secondary" onClick={() => setAddingSlot((value) => !value)}>{addingSlot ? 'Cancel slot' : 'Add slot'}</Button>
        <Button variant="secondary" onClick={publish} disabled={working}>{offering.published ? 'Unpublish' : 'Publish'}</Button>
        <ConfirmAction label="Delete offering" variant="destructive" disabled={working}
          title={`Delete the ${label(offering.course)} offering?`} confirmLabel="Delete offering" loadingText="Deleting..." onConfirm={remove}>
          <p>The offering and all its slots are removed from {label(offering.academicTerm)}. This cannot be undone.</p>
        </ConfirmAction>
      </div>}
    </Card>
  </main>
}

export default CourseOfferingDetails
