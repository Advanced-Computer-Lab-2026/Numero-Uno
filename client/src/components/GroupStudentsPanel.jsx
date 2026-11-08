import { useEffect, useRef, useState } from 'react'
import { assignScheduleTemplateStudents, getScheduleTemplateStudents } from '../api/scheduleTemplateApi'
import Alert from './ui/Alert'
import Button from './ui/Button'
import Checkbox from './ui/Checkbox'
import Skeleton from './ui/Skeleton'

// Req 30: the active normal students of the template's major and semester, with the group each follows this
// term. The Coordinator ticks students and assigns them here, which also moves them out of any other group.
function GroupStudentsPanel({ token, template, onAssigned, onSessionExpired }) {
  const [state, setState] = useState({ status: 'loading' })
  const [selected, setSelected] = useState(() => new Set())
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState(null)
  const noticeRef = useRef(null)

  useEffect(() => {
    let cancelled = false
    getScheduleTemplateStudents(token, template.id)
      .then(({ students }) => {
        if (!cancelled) setState({ status: 'loaded', students })
      })
      .catch((error) => {
        if (cancelled) return
        if (error.status === 401) onSessionExpired(error.message)
        else setState({ status: 'error', message: error.message })
      })
    return () => {
      cancelled = true
    }
  }, [token, template.id, onSessionExpired])

  useEffect(() => {
    if (notice) noticeRef.current?.focus()
  }, [notice])

  const toggle = (id, checked) =>
    setSelected((current) => {
      const next = new Set(current)
      if (checked) next.add(id)
      else next.delete(id)
      return next
    })

  const assign = async () => {
    setNotice(null)
    setSaving(true)
    try {
      const result = await assignScheduleTemplateStudents(token, template.id, [...selected])
      setState({ status: 'loaded', students: result.students })
      setSelected(new Set())
      const moved = `${result.assigned} student${result.assigned === 1 ? '' : 's'} assigned to group ${template.studyGroup}.`
      setNotice({ tone: 'success', message: result.unchanged ? `${moved} ${result.unchanged} already in it.` : moved })
      onAssigned(result.template)
    } catch (error) {
      if (error.status === 401) onSessionExpired(error.message)
      else setNotice({ tone: 'error', message: error.message })
    } finally {
      setSaving(false)
    }
  }

  if (!template.published) {
    return <Alert tone="info">Publish this template before assigning students to it.</Alert>
  }

  return (
    <>
      {notice && (
        <Alert tone={notice.tone} ref={noticeRef}>
          {notice.message}
        </Alert>
      )}
      {state.status === 'loading' && <Skeleton />}
      {state.status === 'error' && <Alert tone="error">{state.message}</Alert>}
      {state.status === 'loaded' && state.students.length === 0 && (
        <Alert tone="info">
          No active normal students are in {template.major} semester {template.semester}.
        </Alert>
      )}
      {state.status === 'loaded' && state.students.length > 0 && (
        <>
          <ul className="advisor-list group-student-list">
            {state.students.map((student) => {
              const current = student.assignedTemplate
              const here = current?.id === template.id
              return (
                <li key={student.id}>
                  <Checkbox
                    id={`group-student-${student.id}`}
                    label={`${student.fullName} (${student.studentId ?? student.email})`}
                    checked={selected.has(student.id)}
                    onChange={(event) => toggle(student.id, event.target.checked)}
                    disabled={here || saving}
                  />
                  <span>{here ? 'In this group' : current ? `Group ${current.studyGroup}` : 'No group yet'}</span>
                </li>
              )
            })}
          </ul>
          <div className="form-actions">
            <Button onClick={assign} disabled={selected.size === 0} loading={saving} loadingText="Assigning...">
              {selected.size > 0 ? `Assign ${selected.size} to group ${template.studyGroup}` : `Assign to group ${template.studyGroup}`}
            </Button>
          </div>
        </>
      )}
    </>
  )
}

export default GroupStudentsPanel
