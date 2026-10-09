import { useEffect, useRef, useState } from 'react'
import {
  getScheduleTemplates,
  setScheduleTemplatePublication,
  getWeeklySchedule,
  getRegisteredCourses,
  getEligibleSwapGroups
} from '../api/scheduleTemplateApi'
import { getTerms } from '../api/termApi'
import GroupStudentsPanel from '../components/GroupStudentsPanel'
import ScheduleTemplateForm from '../components/ScheduleTemplateForm'
import Alert from '../components/ui/Alert'
import Badge from '../components/ui/Badge'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import SelectField from '../components/ui/SelectField'
import Skeleton from '../components/ui/Skeleton'
import { SLOT_TYPES, slotText } from '../utils/templateRules'

const groupName = (template) => `${template.major} · Semester ${template.semester} · Group ${template.studyGroup}`

const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday']

function ScheduleTemplatesPage({ user, token, onSessionExpired }) {
  // 1. Parse the user role properly, handling both user.role and user.roles
  const role = (user?.role || (Array.isArray(user?.roles) ? user.roles[0] : null) || '').toLowerCase()

  const isStudent =
    role === 'normal_student' ||
    role === 'advising_student' ||
    role.includes('student')

  const isCoordinator = role === 'coordinator'
  const isAdvisor = role === 'advisor'
  const isAdmin = role === 'administrator' || role === 'admin'

  // 2. Staff roles that should NOT trigger the error banner
  const isStaff = isCoordinator || isAdvisor || isAdmin

  const [terms, setTerms] = useState({ status: 'loading' })
  const [termId, setTermId] = useState('')
  const [loadedTemplates, setTemplates] = useState({ key: null })
  const [view, setView] = useState({ name: 'list' })
  const [attempt, setAttempt] = useState(0)
  const [notice, setNotice] = useState(null)
  const [publishing, setPublishing] = useState(false)
  const headingRef = useRef(null)

  // Student specific feature states (Req 31-34, 49)
  const [studentSchedule, setStudentSchedule] = useState(null)
  const [registeredCourses, setRegisteredCourses] = useState(null)
  const [eligibleSwapGroups, setEligibleSwapGroups] = useState([])
  const [studentLoading, setStudentLoading] = useState(false)
  const [studentError, setStudentError] = useState(null)

  // Fetch terms ONLY if coordinator
  useEffect(() => {
    if (!isCoordinator) {
      // For non-coordinators, set terms status to 'idle' or 'loaded' empty to prevent hanging
      setTerms({ status: 'idle', list: [] })
      return
    }
    let cancelled = false
    getTerms(token)
      .then(({ terms: list }) => {
        if (cancelled) return
        setTerms({ status: 'loaded', list })
        if (list.length > 0) setTermId((current) => current || list[0].id)
      })
      .catch((error) => {
        console.error('Error fetching terms:', error)
        if (cancelled) return
        if (error.status === 401) onSessionExpired(error.message)
        else setTerms({ status: 'error', message: error.message })
      })
    return () => {
      cancelled = true
    }
  }, [token, onSessionExpired, attempt, isCoordinator])

  // Fetch coordinator templates ONLY if coordinator and term selected
  useEffect(() => {
    if (!isCoordinator) {
      setTemplates({ key: null, status: 'idle' })
      return
    }
    if (!termId) return undefined
    let cancelled = false
    const key = `${termId}:${attempt}`
    getScheduleTemplates(token, termId)
      .then(({ templates: list }) => {
        if (!cancelled) setTemplates({ key, status: 'loaded', list })
      })
      .catch((error) => {
        console.error('Error fetching templates:', error)
        if (cancelled) return
        if (error.status === 401) onSessionExpired(error.message)
        else setTemplates({ key, status: 'error', message: error.message })
      })
    return () => {
      cancelled = true
    }
  }, [token, termId, onSessionExpired, attempt, isCoordinator])

  // Fetch student schedule details ONLY if student
  useEffect(() => {
    if (!isStudent || !token) return

    setStudentLoading(true)
    setStudentError(null)

    Promise.allSettled([
      getWeeklySchedule(token),
      getRegisteredCourses(token),
      getEligibleSwapGroups(token)
    ]).then(([schedRes, coursesRes, swapRes]) => {
      setStudentLoading(false)

      if (schedRes.status === 'fulfilled') {
        setStudentSchedule(schedRes.value)
      } else if (schedRes.reason?.status === 401) {
        onSessionExpired(schedRes.reason.message)
        return
      } else {
        console.error('Schedule fetch error:', schedRes.reason)
        setStudentError(schedRes.reason?.message || 'Failed to fetch schedule')
      }

      if (coursesRes.status === 'fulfilled') {
        setRegisteredCourses(coursesRes.value)
      } else {
        console.error('Courses fetch error:', coursesRes.reason)
      }

      if (swapRes.status === 'fulfilled') {
        setEligibleSwapGroups(swapRes.value?.eligibleGroups || swapRes.value || [])
      } else {
        console.error('Swap groups fetch error:', swapRes.reason)
      }
    })
  }, [isStudent, token, onSessionExpired])

  useEffect(() => {
    headingRef.current?.focus()
  }, [view.name])

  const handlePrint = () => {
    window.print()
  }

  const getScheduleSlots = () => {
    const rawSchedule = studentSchedule?.schedule || studentSchedule
    if (Array.isArray(rawSchedule)) return rawSchedule
    if (rawSchedule?.slots && Array.isArray(rawSchedule.slots)) return rawSchedule.slots
    if (rawSchedule?.entries && Array.isArray(rawSchedule.entries)) return rawSchedule.entries
    return []
  }

  const hasValidRole = isStudent || isStaff
  if (!hasValidRole) {
    return (
      <main className="page page-top">
        <Card wide>
          <Alert tone="error">
            Unable to determine user permissions. Current role: {user?.role ?? 'Unknown'}
          </Alert>
        </Card>
      </main>
    )
  }

  // STUDENT VIEW (Req 31–34, 49)
  if (isStudent) {
    const slotsList = getScheduleSlots()

    return (
      <main className="page page-top">
        <style>{`
          @media print {
            body { background: white !important; color: black !important; }
            .no-print, nav, header, button, .page-actions { display: none !important; }
            .card-catalogue { box-shadow: none !important; border: none !important; padding: 0 !important; }
            .printable-area { width: 100% !important; margin: 0 !important; }
            table { page-break-inside: avoid; }
          }
        `}</style>

        <Card wide className="card-catalogue printable-area">
          <div className="page-heading" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h1 ref={headingRef} tabIndex={-1}>My Schedule</h1>
            {!studentLoading && !studentError && (
              <Button size="sm" variant="secondary" onClick={handlePrint} className="no-print">
                🖨️ Print / Save PDF
              </Button>
            )}
          </div>

          {studentLoading && <Skeleton />}
          {studentError && <Alert tone="error" className="no-print">{studentError}</Alert>}

          {!studentLoading && !studentError && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
              {studentSchedule && (
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginBottom: '0.75rem' }}>
                    <h3 className="section-heading" style={{ margin: 0 }}>
                      Weekly Schedule ({studentSchedule.type || 'Standard'})
                    </h3>
                    <Badge tone="info">Status: {studentSchedule.status || 'Active'}</Badge>
                  </div>

                  {slotsList.length === 0 ? (
                    <Alert tone="info">No slots assigned to display in the weekly schedule calendar.</Alert>
                  ) : (
                    <div className="account-table-wrap" style={{ marginTop: '1rem' }}>
                      <table className="course-table schedule-grid-table">
                        <thead>
                          <tr>
                            <th>Day</th>
                            <th>Course</th>
                            <th>Type</th>
                            <th>Time / Slot</th>
                            <th>Location / Room</th>
                          </tr>
                        </thead>
                        <tbody>
                          {DAYS.map((day) => {
                            const daySlots = slotsList.filter(
                              (s) => (s.day || s.slot?.day || '').toLowerCase() === day.toLowerCase()
                            )

                            if (daySlots.length === 0) {
                              return (
                                <tr key={day} style={{ opacity: 0.6 }}>
                                  <th>{day}</th>
                                  <td colSpan="4" style={{ fontStyle: 'italic' }}>Day Off</td>
                                </tr>
                              )
                            }

                            return daySlots.map((slotItem, idx) => (
                              <tr key={`${day}-${idx}`}>
                                {idx === 0 && (
                                  <th rowSpan={daySlots.length} style={{ verticalAlign: 'top', paddingTop: '0.75rem' }}>
                                    {day}
                                  </th>
                                )}
                                <td>
                                  <strong>{slotItem.courseCode || slotItem.course?.code || '—'}</strong>
                                  {(slotItem.courseName || slotItem.course?.name) && ` — ${slotItem.courseName || slotItem.course?.name}`}
                                </td>
                                <td>
                                  <Badge tone="neutral">
                                    {slotItem.type || slotItem.slotType || 'Slot'}
                                  </Badge>
                                </td>
                                <td>{slotItem.time || slotText(slotItem.slot || slotItem) || '—'}</td>
                                <td>{slotItem.location || slotItem.room || slotItem.hall || '—'}</td>
                              </tr>
                            ))
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {registeredCourses && (
                <div>
                  <h3 className="section-heading">
                    Registered Courses ({registeredCourses.totalCreditHours || 0} Total Credits)
                  </h3>
                  <div className="account-table-wrap" style={{ marginTop: '0.5rem' }}>
                    <table className="course-table">
                      <thead>
                        <tr>
                          <th>Course</th>
                          <th>Credit Hours</th>
                          <th>Assigned Slots (Lec / Tut / Lab)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(registeredCourses.courses || []).length === 0 ? (
                          <tr>
                            <td colSpan="3" style={{ textAlign: 'center', padding: '1rem' }}>
                              No registered courses found.
                            </td>
                          </tr>
                        ) : (
                          (registeredCourses.courses || []).map((c, idx) => (
                            <tr key={c.courseId || idx}>
                              <th>{c.code} — {c.name}</th>
                              <td>{c.creditHours}</td>
                              <td>
                                {c.assignedSlots ? (
                                  <span style={{ fontSize: '0.85rem' }}>
                                    <strong>Lec:</strong> {c.assignedSlots.lecture || '—'} |{' '}
                                    <strong>Tut:</strong> {c.assignedSlots.tutorial || '—'} |{' '}
                                    <strong>Lab:</strong> {c.assignedSlots.lab || '—'}
                                  </span>
                                ) : '—'}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="no-print">
                <h3 className="section-heading">Eligible Destination Swap Groups</h3>
                {eligibleSwapGroups.length === 0 ? (
                  <p className="subtitle">No eligible swap groups available at this time.</p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginTop: '0.5rem' }}>
                    {eligibleSwapGroups.map((g, idx) => (
                      <Card key={g._id || g.id || idx} style={{ padding: '1rem', border: '1px solid var(--border-color, #333)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.5rem' }}>
                          <strong>{g.name || g.groupName || `Group #${g.studyGroup || g.groupNumber || idx + 1}`}</strong>
                          <Badge tone="success">Semester {g.semester || '—'}</Badge>
                        </div>
                        {g.courses && g.courses.length > 0 ? (
                          <table className="course-table" style={{ fontSize: '0.85rem' }}>
                            <thead>
                              <tr>
                                <th>Course Code</th>
                                <th>Lecture</th>
                                <th>Tutorial</th>
                                <th>Lab</th>
                              </tr>
                            </thead>
                            <tbody>
                              {g.courses.map((course, cIdx) => (
                                <tr key={cIdx}>
                                  <th>{course.code || course.name}</th>
                                  <td>{course.lecture || '—'}</td>
                                  <td>{course.tutorial || '—'}</td>
                                  <td>{course.lab || '—'}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        ) : (
                          <p className="subtitle" style={{ fontSize: '0.85rem', margin: 0 }}>
                            Matches registered subjects. Full weekly schedule available upon request.
                          </p>
                        )}
                      </Card>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </Card>
      </main>
    )
  }

  // COORDINATOR VIEW (Req 28-30)
  const templates =
    loadedTemplates.key === `${termId}:${attempt}` ? loadedTemplates : { status: termId ? 'loading' : 'idle' }
  const term = terms.status === 'loaded' ? terms.list.find((entry) => entry.id === termId) : null
  const reload = () => setAttempt((value) => value + 1)
  const showList = (message) => {
    setNotice(message ?? null)
    setView({ name: 'list' })
    reload()
  }
  const showDetails = (template, message) => {
    setNotice(message ?? null)
    setView({ name: 'details', template })
  }

  const togglePublished = async (template) => {
    setNotice(null)
    setPublishing(true)
    try {
      const result = await setScheduleTemplatePublication(token, template.id, !template.published)
      showDetails(result.template, {
        tone: 'success',
        message: result.template.published ? 'Template published. Students can now be assigned to it.' : 'Template unpublished.',
      })
    } catch (error) {
      if (error.status === 401) onSessionExpired(error.message)
      else setNotice({ tone: 'error', message: error.message })
    } finally {
      setPublishing(false)
    }
  }

  const backLink = (
    <Button variant="link" className="back-link" onClick={() => showList()}>
      ← Back to schedule templates
    </Button>
  )
  const noticeAlert = notice && <Alert tone={notice.tone}>{notice.message}</Alert>

  if ((view.name === 'new' || view.name === 'edit') && term) {
    return (
      <main className="page page-top">
        <Card wide>
          {backLink}
          <h1 ref={headingRef} tabIndex={-1}>
            {view.name === 'new' ? 'New schedule template' : 'Edit schedule template'}
          </h1>
          <p className="subtitle">Choose the lecture, tutorial and lab group every student of this study group attends.</p>
          <ScheduleTemplateForm
            token={token}
            term={view.template?.academicTerm ?? term}
            template={view.template}
            onSaved={(saved) =>
              showDetails(saved, { tone: 'success', message: view.name === 'new' ? 'Template created as a draft.' : 'Template saved.' })
            }
            onCancel={() => (view.template ? showDetails(view.template) : showList())}
            onSessionExpired={onSessionExpired}
          />
        </Card>
      </main>
    )
  }

  if (view.name === 'details') {
    const { template } = view
    return (
      <main className="page page-top">
        <Card wide className="card-catalogue">
          {backLink}
          <div className="page-heading">
            <h1 ref={headingRef} tabIndex={-1}>
              {groupName(template)}
            </h1>
            <div className="page-actions">
              <Button size="sm" variant="secondary" onClick={() => setView({ name: 'edit', template })}>
                Edit
              </Button>
              <Button size="sm" variant="secondary" onClick={() => togglePublished(template)} loading={publishing}>
                {template.published ? 'Unpublish' : 'Publish'}
              </Button>
            </div>
          </div>
          <p className="subtitle">
            {template.academicTerm.label} · <Badge tone={template.published ? 'success' : 'neutral'}>{template.published ? 'Published' : 'Draft'}</Badge>{' '}
            · {template.totalCreditHours} credit hours · {template.assignedStudentCount} student
            {template.assignedStudentCount === 1 ? '' : 's'}
          </p>
          {noticeAlert}
          {template.entries.length === 0 ? (
            <Alert tone="info">This template has no courses yet. Edit it to add some.</Alert>
          ) : (
            <div className="account-table-wrap">
              <table className="course-table template-table">
                <thead>
                  <tr>
                    <th>Course</th>
                    <th>Lecture</th>
                    <th>Tutorial</th>
                    <th>Lab</th>
                  </tr>
                </thead>
                <tbody>
                  {template.entries.map((entry, index) => (
                    <tr key={entry.offering ?? index}>
                      <th>{entry.course ? `${entry.course.code} — ${entry.course.name}` : 'Offering removed'}</th>
                      {SLOT_TYPES.map((type) => (
                        <td key={type}>{entry[type] ? slotText(entry[type]) : '—'}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <h2 className="section-heading">Students</h2>
          <GroupStudentsPanel
            key={`${template.id}-${template.published}`}
            token={token}
            template={template}
            onAssigned={(count) =>
              setView((current) => ({
                ...current,
                template: { ...current.template, assignedStudentCount: current.template.assignedStudentCount + count },
              }))
            }
            onSessionExpired={onSessionExpired}
          />
        </Card>
      </main>
    )
  }

  return (
    <main className="page page-top">
      <Card wide className="card-catalogue">
        <div className="page-heading">
          <h1 ref={headingRef} tabIndex={-1}>
            Schedule templates
          </h1>
          {term && (
            <Button size="sm" onClick={() => setView({ name: 'new' })}>
              New template
            </Button>
          )}
        </div>
        <p className="subtitle">
          The standard weekly schedule of each study group of normal students. Publish a template, then assign students
          to its group.
        </p>
        {noticeAlert}
        {terms.status === 'loading' && <Skeleton />}
        {terms.status === 'error' && (
          <>
            <Alert tone="error">{terms.message}</Alert>
            <Button variant="secondary" onClick={reload}>
              Try again
            </Button>
          </>
        )}
        {terms.status === 'loaded' && terms.list.length === 0 && (
          <Alert tone="info">There are no academic terms yet. An Administrator must create one first.</Alert>
        )}
        {terms.status === 'loaded' && terms.list.length > 0 && (
          <div className="catalogue-toolbar">
            <SelectField
              id="template-term"
              label="Academic term"
              value={termId}
              onChange={(event) => setTermId(event.target.value)}
              options={terms.list.map((entry) => ({ value: entry.id, label: entry.label }))}
            />
          </div>
        )}
        {templates.status === 'loading' && <Skeleton />}
        {templates.status === 'error' && <Alert tone="error">{templates.message}</Alert>}
        {templates.status === 'loaded' && templates.list.length === 0 && (
          <Alert tone="info">No schedule templates in {term?.label} yet.</Alert>
        )}
        {templates.status === 'loaded' && templates.list.length > 0 && (
          <div className="account-table-wrap">
            <table className="course-table">
              <thead>
                <tr>
                  <th>Group</th>
                  <th>Courses</th>
                  <th>Credit hours</th>
                  <th>Students</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {templates.list.map((template) => (
                  <tr key={template.id}>
                    <th>{groupName(template)}</th>
                    <td>{template.entries.length}</td>
                    <td>{template.totalCreditHours}</td>
                    <td>{template.assignedStudentCount}</td>
                    <td>
                      <Badge tone={template.published ? 'success' : 'neutral'}>{template.published ? 'Published' : 'Draft'}</Badge>
                    </td>
                    <td className="course-table-actions">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => showDetails(template)}
                        aria-label={`Open ${groupName(template)}`}
                      >
                        Open
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </main>
  )
}

export default ScheduleTemplatesPage
