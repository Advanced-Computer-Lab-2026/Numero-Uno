import { useEffect, useRef, useState } from 'react'
import { getCourses } from '../api/courseApi'
import CourseForm from '../components/CourseForm'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import Skeleton from '../components/ui/Skeleton'
import { byCourseCode } from '../utils/courseRules'

const LINE_HEIGHT = 26 // one line of real text (18px x 1.45)

// Req 18 (Administrator): the course catalogue page and its "New course" form. The catalogue is loaded once:
// it supplies the course count here and the prerequisites the form offers. (Req 19 adds the catalogue table
// and course details to this page.)
//   page  -> loading line, then the count (or an info Alert when empty, or an error + Try again)
//   new   -> CourseForm; Cancel comes back without relying on the browser's Back button
// After a course is added the count updates, with a success message that receives focus.
function CoursesPage({ token, onSessionExpired }) {
  const [state, setState] = useState({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [adding, setAdding] = useState(false)
  const [notice, setNotice] = useState(null) // success text after adding a course
  const headingRef = useRef(null)
  const noticeRef = useRef(null)

  // Arriving from the header link, or switching between the page and the form: start at the top of the
  // page, or on the success message right after a course was added.
  useEffect(() => {
    if (!adding && notice) noticeRef.current?.focus()
    else headingRef.current?.focus()
  }, [adding, notice])

  useEffect(() => {
    let cancelled = false
    getCourses(token)
      .then(({ courses }) => {
        if (!cancelled) setState({ status: 'loaded', courses })
      })
      .catch((error) => {
        if (cancelled) return
        if (error.status === 401) onSessionExpired(error.message)
        else setState({ status: 'error', message: error.message })
      })
    return () => {
      cancelled = true
    }
  }, [token, attempt, onSessionExpired])

  const reload = () => {
    headingRef.current?.focus() // the Try again button is about to disappear; keep focus on the page
    setState({ status: 'loading' })
    setAttempt((n) => n + 1)
  }

  const startAdding = () => {
    setNotice(null)
    setAdding(true)
  }

  const handleSaved = (course) => {
    setState((current) => ({ ...current, courses: [...current.courses, course].sort(byCourseCode) }))
    setNotice(`${course.code} ${course.name} was added to the catalogue.`)
    setAdding(false)
  }

  if (adding) {
    return (
      <main className="page page-top">
        <Card wide>
          <h1 ref={headingRef} tabIndex={-1}>
            New course
          </h1>
          <p className="subtitle">Add a course or elective to the catalogue.</p>
          <CourseForm
            token={token}
            courses={state.courses}
            onSaved={handleSaved}
            onCancel={() => setAdding(false)}
            onSessionExpired={onSessionExpired}
          />
        </Card>
      </main>
    )
  }

  const count = state.status === 'loaded' ? state.courses.length : 0

  return (
    <main className="page page-top">
      <Card wide>
        <div className="page-heading">
          <h1 ref={headingRef} tabIndex={-1}>
            Course catalogue
          </h1>
          {/* Offered once the catalogue has loaded: the form needs it to list prerequisites. */}
          {state.status === 'loaded' && (
            <Button size="sm" onClick={startAdding}>
              New course
            </Button>
          )}
        </div>
        <p className="subtitle">Every course and elective the faculty offers.</p>

        {notice && (
          <Alert tone="success" ref={noticeRef}>
            {notice}
          </Alert>
        )}

        {state.status === 'loading' && (
          <div role="status">
            <span className="visually-hidden">Loading the catalogue...</span>
            <Skeleton width="60%" height={LINE_HEIGHT} />
          </div>
        )}
        {state.status === 'loaded' && count === 0 && (
          <Alert tone="info">The catalogue has no courses yet. Use &quot;New course&quot; to add the first one.</Alert>
        )}
        {state.status === 'loaded' && count > 0 && (
          <p className="catalogue-count">
            The catalogue has {count} {count === 1 ? 'course' : 'courses'}.
          </p>
        )}
        {state.status === 'error' && (
          <>
            <Alert tone="error">{state.message}</Alert>
            <Button variant="secondary" onClick={reload}>
              Try again
            </Button>
          </>
        )}
      </Card>
    </main>
  )
}

export default CoursesPage
