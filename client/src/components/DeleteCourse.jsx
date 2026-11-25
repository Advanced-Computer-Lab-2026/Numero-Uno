import { useEffect, useId, useRef, useState } from 'react'
import { deleteCourse } from '../api/courseApi'
import { listInWords } from '../utils/courseDisplay'
import Alert from './ui/Alert'
import Button from './ui/Button'

// Req 21: deleting a course from its details page. Sits in the page's action row and shows one of:
//   - why it can't be deleted, when other courses list it as a prerequisite (`dependents`): no Delete button
//   - a "Delete course" button
//   - after that button, an inline confirmation that receives focus; "Keep course" closes it and puts focus
//     back on the Delete button
// Calls onDeleted(course) once the server has deleted it. A server refusal (the course is offered in a term or
// used in student data, or another admin made it a prerequisite a moment ago) is shown inside the confirmation,
// which stays open.
function DeleteCourse({ course, dependents, token, onDeleted, onSessionExpired }) {
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState(null) // { message } — a fresh object each time, so a repeat refocuses
  const titleId = useId()
  const panelRef = useRef(null)
  const deleteButtonRef = useRef(null)
  const errorRef = useRef(null)
  const refocusDeleteButton = useRef(false)

  useEffect(() => {
    if (confirming) panelRef.current?.focus()
    else if (refocusDeleteButton.current) {
      refocusDeleteButton.current = false
      deleteButtonRef.current?.focus()
    }
  }, [confirming])

  useEffect(() => {
    if (error) errorRef.current?.focus()
  }, [error])

  if (dependents.length > 0) {
    const one = dependents.length === 1
    return (
      <p className="delete-blocked">
        This course can&apos;t be deleted while {listInWords(dependents.map((d) => d.code))} {one ? 'lists' : 'list'} it
        as a prerequisite. Remove it from {one ? 'that course' : 'those courses'} first.
      </p>
    )
  }

  if (!confirming) {
    return (
      <Button variant="destructive" ref={deleteButtonRef} onClick={() => setConfirming(true)}>
        Delete course
      </Button>
    )
  }

  const confirmDelete = async () => {
    setDeleting(true)
    setError(null)
    try {
      await deleteCourse(token, course.id)
      onDeleted(course)
    } catch (err) {
      if (err.status === 401) {
        onSessionExpired(err.message)
        return
      }
      setError({ message: err.message })
      setDeleting(false)
    }
  }

  const keep = () => {
    refocusDeleteButton.current = true
    setError(null)
    setConfirming(false)
  }

  return (
    <section className="confirm-panel" aria-labelledby={titleId} tabIndex={-1} ref={panelRef}>
      <p className="confirm-title" id={titleId}>
        Delete {course.code} {course.name}?
      </p>
      <p>It&apos;s removed from the catalogue, and this can&apos;t be undone.</p>
      {error && (
        <Alert tone="error" ref={errorRef}>
          {error.message}
        </Alert>
      )}
      <div className="form-actions">
        <Button variant="destructive" onClick={confirmDelete} loading={deleting} loadingText="Deleting..." loadingStages>
          Delete course
        </Button>
        <Button variant="secondary" onClick={keep} disabled={deleting}>
          Keep course
        </Button>
      </div>
    </section>
  )
}

export default DeleteCourse
