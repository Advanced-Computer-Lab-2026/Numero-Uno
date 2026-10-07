import { useEffect, useRef, useState } from 'react'
import { getScheduleTemplates, setScheduleTemplatePublication } from '../api/scheduleTemplateApi'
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

// Req 28-30: a Coordinator's standard schedule templates for one academic term, and the students of each group.
// Views: the term's list, a new/edit form, and one template's details with its students.
function ScheduleTemplatesPage({ token, onSessionExpired }) {
  const [terms, setTerms] = useState({ status: 'loading' })
  const [termId, setTermId] = useState('')
  // Tagged with the request it answers, so changing term shows loading without resetting state in the effect.
  const [loadedTemplates, setTemplates] = useState({ key: null })
  const [view, setView] = useState({ name: 'list' })
  const [attempt, setAttempt] = useState(0)
  const [notice, setNotice] = useState(null)
  const [publishing, setPublishing] = useState(false)
  const headingRef = useRef(null)

  useEffect(() => {
    let cancelled = false
    getTerms(token)
      .then(({ terms: list }) => {
        if (cancelled) return
        setTerms({ status: 'loaded', list })
        if (list.length > 0) setTermId((current) => current || list[0].id)
      })
      .catch((error) => {
        if (cancelled) return
        if (error.status === 401) onSessionExpired(error.message)
        else setTerms({ status: 'error', message: error.message })
      })
    return () => {
      cancelled = true
    }
  }, [token, onSessionExpired, attempt])

  useEffect(() => {
    if (!termId) return undefined
    let cancelled = false
    const key = `${termId}:${attempt}`
    getScheduleTemplates(token, termId)
      .then(({ templates: list }) => {
        if (!cancelled) setTemplates({ key, status: 'loaded', list })
      })
      .catch((error) => {
        if (cancelled) return
        if (error.status === 401) onSessionExpired(error.message)
        else setTemplates({ key, status: 'error', message: error.message })
      })
    return () => {
      cancelled = true
    }
  }, [token, termId, onSessionExpired, attempt])

  useEffect(() => {
    headingRef.current?.focus()
  }, [view.name])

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
