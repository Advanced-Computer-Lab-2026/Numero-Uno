import { useEffect, useRef } from 'react'
import { plural } from '../utils/offeringDuplication'
import Alert from './ui/Alert'
import Button from './ui/Button'

const listInWords = (items) =>
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`

const courseName = (course) => (course ? `${course.code} — ${course.name}` : 'Unknown course')

// "Room H13 · CSEN 301 and CSEN 701", "Dr. Lina Hassan · CSEN 301 and CSEN 701": what clashes, then where.
const conflictHeading = (conflict) => {
  const codes = listInWords(conflict.offerings.map((offering) => offering.code))
  return conflict.type === 'room' ? `Room ${conflict.room} · ${codes}` : `${conflict.instructor?.fullName ?? 'An instructor'} · ${codes}`
}

function SummaryList({ title, items, render }) {
  if (!items.length) return null
  return (
    <>
      <h2 className="section-heading">
        {title} ({items.length})
      </h2>
      <ul className="duplication-list">
        {items.map((item, index) => {
          const { heading, detail } = render(item)
          return (
            <li key={index}>
              <strong>{heading}</strong>
              <span>{detail}</span>
            </li>
          )
        })}
      </ul>
    </>
  )
}

// Req 24: what a duplication did. How many offerings were copied, which were skipped and why, which copies clash
// with another offering's room or instructor, and which instructors a copy couldn't keep, so the Administrator
// knows what to review before publishing.
function OfferingDuplicationSummary({ duplication, onReview, onAgain }) {
  const { source, target, copied, skipped, conflicts, droppedInstructors = [] } = duplication
  const resultRef = useRef(null)

  // Move focus to the outcome, so it is read out and scrolled into view in place of the form.
  useEffect(() => {
    resultRef.current?.focus()
  }, [])

  const copiedIds = new Set(copied.map((item) => item.id))
  const withConflicts = new Set(
    conflicts.flatMap((conflict) => conflict.offerings.filter((offering) => copiedIds.has(offering.id)).map((offering) => offering.id)),
  ).size
  const one = conflicts.length === 1
  const conflictNote = `${plural(conflicts.length, 'conflict')} ${one ? 'involves' : 'involve'} ${plural(withConflicts, 'copied offering')}. Resolve ${one ? 'it' : 'them'} before publishing.`

  return (
    <>
      {copied.length ? (
        <Alert tone="success" ref={resultRef}>
          Copied {plural(copied.length, 'offering')} from {source.label} into {target.label} as unpublished drafts. Review
          and publish them before scheduling can use them.
        </Alert>
      ) : (
        <Alert tone="info" ref={resultRef}>
          No offerings were copied from {source.label}: every one was skipped.
        </Alert>
      )}
      {withConflicts > 0 && <Alert tone="warning">{conflictNote}</Alert>}

      <SummaryList
        title="Conflicts"
        items={conflicts}
        render={(conflict) => ({ heading: conflictHeading(conflict), detail: conflict.message })}
      />
      <SummaryList
        title="Instructors left off"
        items={droppedInstructors}
        render={(item) => ({ heading: item.offering.code, detail: item.message })}
      />
      <SummaryList
        title="Skipped"
        items={skipped}
        render={(item) => ({ heading: courseName(item.course), detail: item.reason })}
      />
      <SummaryList
        title="Copied"
        items={copied}
        render={(item) => ({ heading: courseName(item.course), detail: `${plural(item.slotCount, 'slot')} · Draft` })}
      />

      <div className="details-actions">
        <Button onClick={() => onReview(target.id)}>View offerings in {target.label}</Button>
        <Button variant="secondary" onClick={onAgain}>
          Duplicate another term
        </Button>
      </div>
    </>
  )
}

export default OfferingDuplicationSummary
