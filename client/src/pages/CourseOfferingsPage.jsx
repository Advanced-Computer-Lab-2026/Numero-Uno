import { useCallback, useEffect, useRef, useState } from 'react'
import { getCourseOfferings, getOfferingInstructors, getCourseOffering, setOfferingPublication } from '../api/courseOfferingApi'
import { getCourses } from '../api/courseApi'
import { getTerms } from '../api/termApi'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import FormField from '../components/ui/FormField'
import Skeleton from '../components/ui/Skeleton'
import SelectField from '../components/ui/SelectField'
import CourseOfferingDetails from '../components/CourseOfferingDetails'
import CourseOfferingForm from '../components/CourseOfferingForm'
import CourseOfferingTable from '../components/CourseOfferingTable'
import OfferingDuplication from '../components/OfferingDuplication'

function CourseOfferingsPage({ user, token, onSessionExpired }) {
  const isAdmin = user.role === 'administrator'
  const [state, setState] = useState({ status: 'loading' })
  const [view, setView] = useState({ name: 'list' })
  const [query, setQuery] = useState('')
  const [termId, setTermId] = useState('')
  const [publication, setPublication] = useState({ busy: false, notice: null })
  const [courses, setCourses] = useState([])
  const [terms, setTerms] = useState([])
  const [instructors, setInstructors] = useState([])
  const [attempt, setAttempt] = useState(0)
  const headingRef = useRef(null)

  const load = useCallback(async () => {
    setState({ status: 'loading' })
    try {
      const [offeringsData, coursesData, termsData] = await Promise.all([getCourseOfferings(token), getCourses(token), getTerms(token)])
      setCourses(coursesData.courses ?? [])
      setTerms(termsData.terms ?? [])
      if (isAdmin) {
        const instructorData = await getOfferingInstructors(token)
        setInstructors(instructorData.instructors ?? [])
      }
      setState({ status: 'loaded', offerings: offeringsData.offerings ?? [] })
    } catch (error) {
      if (error.status === 401) onSessionExpired(error.message)
      else setState({ status: 'error', message: error.message })
    }
  }, [isAdmin, onSessionExpired, token])

  useEffect(() => {
    let active = true
    const run = async () => {
      if (!active) return
      await load()
    }
    run()
    return () => { active = false }
  }, [load, attempt])

  const reload = () => { setAttempt((value) => value + 1) }
  const filtered = state.status === 'loaded' ? state.offerings.filter((item) => {
    if (termId && (item.academicTerm?.id ?? item.academicTerm?._id) !== termId) return false
    const text = `${item.course?.code ?? ''} ${item.course?.name ?? ''} ${item.academicTerm?.label ?? ''}`.toLowerCase()
    return text.includes(query.toLowerCase())
  }) : []

  const openDetails = async (offering) => {
    setView({ name: 'loading-details' })
    try {
      const result = await getCourseOffering(token, offering.id ?? offering._id)
      setView({ name: 'details', offering: result.offering })
    } catch (error) {
      if (error.status === 401) onSessionExpired(error.message)
      else { setState({ status: 'error', message: error.message }); setView({ name: 'list' }) }
    }
  }

  const replaceOffering = (updated) => {
    setState((current) => current.status !== 'loaded' ? current : ({
      ...current,
      offerings: current.offerings.some((item) => (item.id ?? item._id) === (updated.id ?? updated._id))
        ? current.offerings.map((item) => (item.id ?? item._id) === (updated.id ?? updated._id) ? updated : item)
        : [...current.offerings, updated],
    }))
    setView({ name: 'details', offering: updated })
  }
  const publishTerm = async (published) => {
    if (!termId || publication.busy) return
    setPublication({ busy: true, notice: null })
    try {
      const { result } = await setOfferingPublication(token, termId, published)
      const updated = new Map(result.map((item) => [item.id ?? item._id, item]))
      setState((current) => ({ ...current, offerings: current.offerings.map((item) => updated.get(item.id ?? item._id) ?? item) }))
      setPublication({ busy: false, notice: { tone: 'success', message: published ? 'All offerings in the selected term were published.' : 'All offerings in the selected term were unpublished.' } })
    } catch (error) {
      if (error.status === 401) onSessionExpired(error.message)
      setPublication({ busy: false, notice: { tone: 'error', message: error.message } })
    }
  }
  const deleteDone = () => { setView({ name: 'list' }); reload() }

  if (view.name === 'loading-details') return <main className="page page-top"><Card wide><Skeleton /><Skeleton /><Skeleton /></Card></main>
  if (view.name === 'details') return <CourseOfferingDetails token={token} offering={view.offering} isAdmin={isAdmin} onBack={() => setView({ name: 'list' })} onEdit={() => setView({ name: 'edit', offering: view.offering })} onChanged={replaceOffering} onDeleted={deleteDone} onSessionExpired={onSessionExpired} />
  if (view.name === 'duplicate') return <OfferingDuplication token={token} onBack={() => setView({ name: 'list' })} onReview={(id) => { setTermId(id); setView({ name: 'list' }) }} onDuplicated={reload} onSessionExpired={onSessionExpired} />
  if (view.name === 'new' || view.name === 'edit') return <main className="page page-top"><Card wide>
    <Button variant="link" className="back-link" onClick={() => setView({ name: 'list' })}>← Back to course offerings</Button>
    <h1 ref={headingRef}>{view.name === 'new' ? 'New course offering' : 'Edit course offering'}</h1>
    <p className="subtitle">Connect a catalogue course to an academic term, eligible groups and instructors.</p>
    <CourseOfferingForm token={token} courses={courses} terms={terms} instructors={instructors} offering={view.offering} onSaved={replaceOffering} onCancel={() => setView({ name: 'list' })} onSessionExpired={onSessionExpired} />
  </Card></main>

  return <main className="page page-top"><Card wide className="card-catalogue course-offering-card">
    <div className="page-heading"><h1 ref={headingRef} tabIndex={-1}>Course offerings</h1>{isAdmin && <div className="page-actions"><Button variant="secondary" size="sm" onClick={() => setView({ name: 'duplicate' })}>Duplicate offerings</Button><Button size="sm" onClick={() => setView({ name: 'new' })}>New offering</Button></div>}</div>
    <p className="subtitle">Courses offered in each academic term, with their eligible groups, instructors and schedule slots.</p>
    {state.status === 'error' && <><Alert tone="error">{state.message}</Alert><Button variant="secondary" onClick={reload}>Try again</Button></>}
    {state.status === 'loading' && <Skeleton />}
    {state.status === 'loaded' && <>
      {publication.notice && <Alert tone={publication.notice.tone}>{publication.notice.message}</Alert>}
      <div className="catalogue-toolbar">
        <SelectField id="offering-filter-term" label="Academic term" placeholder="All terms" value={termId} onChange={(event) => { setTermId(event.target.value); setPublication({ busy: false, notice: null }) }} disabled={publication.busy} options={terms.map((term) => ({ value: term.id ?? term._id, label: term.label ?? `${term.season} ${term.academicYear}` }))} />
        <Button variant="secondary" disabled={!termId || publication.busy} onClick={() => publishTerm(true)}>Publish term offerings</Button>
        <Button variant="secondary" disabled={!termId || publication.busy} onClick={() => publishTerm(false)}>Unpublish term offerings</Button>
      </div>
      <div className="catalogue-toolbar"><FormField id="offering-search" label="Search offerings" placeholder="Course code, name or term" value={query} onChange={(event) => setQuery(event.target.value)} /><p className="catalogue-count">Showing {filtered.length} of {state.offerings.length} offerings.</p></div>
      {!filtered.length ? <Alert tone="info">No course offerings match your search.</Alert> : <CourseOfferingTable offerings={filtered} onDetails={openDetails} />}
    </>}
  </Card></main>
}

export default CourseOfferingsPage
