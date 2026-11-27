import { useEffect, useRef, useState } from 'react'
import { getCourses } from '../api/courseApi'
import CourseDetails from '../components/CourseDetails'
import CourseForm from '../components/CourseForm'
import CourseImport from '../components/CourseImport'
import CourseTable from '../components/CourseTable'
import DeleteCourse from '../components/DeleteCourse'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import FormField from '../components/ui/FormField'
import Skeleton from '../components/ui/Skeleton'
import { importSummary, requiredBy } from '../utils/courseDisplay'
import { byCourseCode } from '../utils/courseRules'

const LINE_HEIGHT = 26 // one line of real text (18px x 1.45)

const LIST = { name: 'list' }

// The table shows the catalogue a page at a time, so a long catalogue stays short and scannable.
const PAGE_SIZE = 20

const matches = (course, search) =>
  course.code.toLowerCase().includes(search) || course.name.toLowerCase().includes(search)

const filterCourses = (courses, query) => {
  const search = query.trim().toLowerCase()
  return search ? courses.filter((course) => matches(course, search)) : courses
}

// The page (counted from 1) a course is on in `list`, or null when it isn't in it.
const pageOf = (id, list) => {
  const index = list.findIndex((course) => course.id === id)
  return index < 0 ? null : Math.floor(index / PAGE_SIZE) + 1
}

// Req 18–21 & 128 (Administrator): the course catalogue. The catalogue is loaded once and drives every view:
//   list     -> loading line, then the count, a search box and the table (or an info Alert when empty, or an
//               error + Try again)
//   new      -> CourseForm (Req 18)
//   import   -> CourseImport (Req 128); a successful import reloads the catalogue
//   details  -> CourseDetails for one course (Req 19); its prerequisites and dependents open their own details.
//               Edit course and DeleteCourse (Req 21) sit below; deleting returns to the list
//   edit     -> CourseForm filled in with the course (Req 20); saving or Cancel returns to its details
// Every view has an in-app way back, so nothing relies on the browser's Back button. Coming back from a
// course's details puts focus on that row's Details button; after a change, a success message gets it.
function CoursesPage({ token, onSessionExpired }) {
  const [state, setState] = useState({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [view, setView] = useState(LIST) // LIST, { name: 'new' }, or { name: 'details' | 'edit', id }
  const [query, setQuery] = useState('') // kept while visiting details, so the filtered list is still there
  const [page, setPage] = useState(1) // the catalogue page shown, kept while visiting details too
  const [notice, setNotice] = useState(null) // success text after a change
  const headingRef = useRef(null)
  const noticeRef = useRef(null)
  const countRef = useRef(null)
  const pageChanged = useRef(false) // set by the Previous/Next buttons, so focus moves to the new page's count
  const detailsButtons = useRef(new Map())
  const returnToId = useRef(null) // the course whose Details button gets focus back on the list

  // A new view: start on the success message if there is one, else (back on the list) on the row just left,
  // else at the view's heading. Navigating clears the message, so it only shows right after a change.
  useEffect(() => {
    const backToRow = view.name === 'list' && returnToId.current && detailsButtons.current.get(returnToId.current)
    returnToId.current = null
    if (notice) noticeRef.current?.focus()
    else if (backToRow) backToRow.focus()
    else headingRef.current?.focus()
  }, [view, notice])

  // After Previous or Next, the button pressed may be disabled or gone, so focus goes to the "Showing …" line,
  // which also brings the top of the new page into view.
  useEffect(() => {
    if (!pageChanged.current) return
    pageChanged.current = false
    countRef.current?.focus()
  }, [page])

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

  const registerButton = (id, element) => {
    if (element) detailsButtons.current.set(id, element)
    else detailsButtons.current.delete(id)
  }

  const show = (next) => {
    setNotice(null)
    setView(next)
  }

  const openDetails = (id) => show({ name: 'details', id })

  // Back on the list, the page with the course just left, so focus can return to its row.
  const backToList = (fromId) => {
    returnToId.current = fromId ?? null
    const onPage = fromId && pageOf(fromId, filterCourses(courses, query))
    if (onPage) setPage(onPage)
    show(LIST)
  }

  const goToPage = (next) => {
    pageChanged.current = true
    setPage(next)
  }

  const handleAdded = (course) => {
    const updated = [...courses, course].sort(byCourseCode)
    setState((current) => ({ ...current, courses: updated }))
    setPage(pageOf(course.id, filterCourses(updated, query)) ?? 1) // show the page the new course is on
    setNotice(`${course.code} ${course.name} was added to the catalogue.`)
    setView(LIST)
  }

  // Req 20: the saved course replaces its old version; courses that list it as a prerequisite show its new
  // code and name (the server links them by id, so nothing else changes).
  const handleUpdated = (saved) => {
    const asPrerequisite = { id: saved.id, code: saved.code, name: saved.name }
    setState((current) => ({
      ...current,
      courses: current.courses
        .map((course) =>
          course.id === saved.id
            ? saved
            : {
                ...course,
                prerequisites: course.prerequisites
                  .map((p) => (p.id === saved.id ? asPrerequisite : p))
                  .sort(byCourseCode),
              },
        )
        .sort(byCourseCode),
    }))
    setNotice(`${saved.code} ${saved.name} was updated.`)
    setView({ name: 'details', id: saved.id })
  }

  // Req 21: only a course nothing requires can be deleted, so no other course needs updating here.
  const handleDeleted = (deleted) => {
    setState((current) => ({ ...current, courses: current.courses.filter((course) => course.id !== deleted.id) }))
    setNotice(`${deleted.code} ${deleted.name} was deleted.`)
    setView(LIST)
  }

  // Req 128: an import can touch many courses, so the catalogue is simply loaded again.
  const handleImported = (report) => {
    setNotice(importSummary(report))
    setView(LIST)
    setState({ status: 'loading' })
    setAttempt((n) => n + 1)
  }

  const courses = state.status === 'loaded' ? state.courses : []

  if (view.name === 'import') {
    return (
      <main className="page page-top">
        <Card wide>
          <Button variant="link" className="back-link" onClick={() => backToList()}>
            <span aria-hidden="true">← </span>Back to catalogue
          </Button>
          <h1 ref={headingRef} tabIndex={-1}>
            Import courses from a CSV file
          </h1>
          <CourseImport
            token={token}
            onImported={handleImported}
            onBack={() => backToList()}
            onSessionExpired={onSessionExpired}
          />
        </Card>
      </main>
    )
  }

  if (view.name === 'new') {
    return (
      <main className="page page-top">
        <Card wide>
          <h1 ref={headingRef} tabIndex={-1}>
            New course
          </h1>
          <CourseForm
            token={token}
            courses={courses}
            onSaved={handleAdded}
            onCancel={() => backToList()}
            onSessionExpired={onSessionExpired}
          />
        </Card>
      </main>
    )
  }

  const selected = view.id ? courses.find((course) => course.id === view.id) : null

  if (view.name === 'edit' && selected) {
    return (
      <main className="page page-top">
        <Card wide>
          <h1 ref={headingRef} tabIndex={-1}>
            Edit course
          </h1>
          <p className="subtitle">{selected.code} {selected.name}</p>
          <CourseForm
            token={token}
            course={selected}
            courses={courses}
            onSaved={handleUpdated}
            onCancel={() => openDetails(selected.id)}
            onSessionExpired={onSessionExpired}
          />
        </Card>
      </main>
    )
  }

  if (view.name === 'details' && selected) {
    return (
      <main className="page page-top">
        <Card wide>
          <Button variant="link" className="back-link" onClick={() => backToList(selected.id)}>
            <span aria-hidden="true">← </span>Back to catalogue
          </Button>
          <h1 ref={headingRef} tabIndex={-1}>
            {selected.code} {selected.name}
          </h1>
          {notice && (
            <Alert tone="success" ref={noticeRef}>
              {notice}
            </Alert>
          )}
          <CourseDetails course={selected} courses={courses} onOpenCourse={openDetails} />
          <div className="details-actions">
            <Button variant="secondary" onClick={() => show({ name: 'edit', id: selected.id })}>
              Edit course
            </Button>
            {/* Keyed by course, so an open confirmation never carries over to another course's details. */}
            <DeleteCourse
              key={selected.id}
              course={selected}
              dependents={requiredBy(selected.id, courses)}
              token={token}
              onDeleted={handleDeleted}
              onSessionExpired={onSessionExpired}
            />
          </div>
        </Card>
      </main>
    )
  }

  const search = query.trim().toLowerCase()
  const visible = filterCourses(courses, query)
  const count = courses.length
  const plural = (n) => `${n} ${n === 1 ? 'course' : 'courses'}`
  const pages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE))
  const current = Math.min(page, pages) // a deletion or a narrower search can leave fewer pages
  const first = (current - 1) * PAGE_SIZE
  const shown = visible.slice(first, first + PAGE_SIZE)
  const range = `${first + 1}–${first + shown.length}`
  let countText = search ? `Showing ${visible.length} of ${plural(count)}.` : `The catalogue has ${plural(count)}.`
  if (pages > 1) {
    countText = search
      ? `Showing ${range} of ${visible.length} matching courses (the catalogue has ${plural(count)}).`
      : `Showing ${range} of ${plural(count)}.`
  }

  return (
    <main className="page page-top">
      <Card wide className="card-catalogue">
        <div className="page-heading">
          <h1 ref={headingRef} tabIndex={-1}>
            Course catalogue
          </h1>
          {/* Offered once the catalogue has loaded: the form needs it to list prerequisites. */}
          {state.status === 'loaded' && (
            <div className="page-actions">
              <Button variant="secondary" size="sm" onClick={() => show({ name: 'import' })}>
                Import CSV
              </Button>
              <Button size="sm" onClick={() => show({ name: 'new' })}>
                New course
              </Button>
            </div>
          )}
        </div>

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
          <Alert tone="info">
            The catalogue has no courses yet. Use &quot;New course&quot; to add one, or &quot;Import CSV&quot; to add
            many at once.
          </Alert>
        )}
        {state.status === 'loaded' && count > 0 && (
          <>
            <div className="catalogue-toolbar">
              <FormField
                id="catalogue-search"
                label="Search the catalogue"
                type="search"
                placeholder="Code or name, e.g. CSEN 202"
                autoComplete="off"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value)
                  setPage(1)
                }}
              />
              <p className="catalogue-count" aria-live="polite" tabIndex={-1} ref={countRef}>
                {countText}
              </p>
            </div>
            {visible.length === 0 ? (
              <Alert tone="info">No courses match &quot;{query.trim()}&quot;.</Alert>
            ) : (
              <CourseTable courses={shown} onView={openDetails} registerButton={registerButton} />
            )}
            {pages > 1 && (
              <nav className="catalogue-pager" aria-label="Catalogue pages">
                <Button variant="secondary" size="sm" disabled={current === 1} onClick={() => goToPage(current - 1)}>
                  Previous
                </Button>
                <span>
                  Page {current} of {pages}
                </span>
                <Button variant="secondary" size="sm" disabled={current === pages} onClick={() => goToPage(current + 1)}>
                  Next
                </Button>
              </nav>
            )}
          </>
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
