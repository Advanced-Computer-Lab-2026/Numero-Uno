import { useEffect, useRef, useState } from 'react'
import { getAdvisingStudents } from '../api/advisingStudentApi'
import { createGraduationPlan, getGraduationPlan, getPlanningOptions } from '../api/graduationPlanApi'
import GraduationPlanEditor from '../components/GraduationPlanEditor'
import GraduationPlanView from '../components/GraduationPlanView'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import SelectField from '../components/ui/SelectField'

// Req 103 (Advisor): pick one of my assigned advising students and plan their remaining courses over the next
// Winter, Spring and Summer terms.
function GraduationPlansPage({ user, token, onSessionExpired }) {
  const [students, setStudents] = useState({ status: 'loading' })
  const [studentId, setStudentId] = useState('')
  const [planning, setPlanning] = useState(null)
  const [plan, setPlan] = useState(null)
  const [save, setSave] = useState({ saving: false, error: null })
  const [notice, setNotice] = useState(null)
  const headingRef = useRef(null)

  const fail = (error, setter) => {
    if (error.status === 401) onSessionExpired(error.message)
    else setter(error.message)
  }

  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  useEffect(() => {
    let cancelled = false
    getAdvisingStudents(token, { advisor: user.id })
      .then(({ students: list }) => !cancelled && setStudents({ status: 'loaded', list }))
      .catch((error) => {
        if (cancelled) return
        if (error.status === 401) onSessionExpired(error.message)
        else setStudents({ status: 'error', message: error.message })
      })
    return () => {
      cancelled = true
    }
  }, [token, user.id, onSessionExpired])

  const chooseStudent = async (event) => {
    const id = event.target.value
    setStudentId(id)
    setPlan(null)
    setNotice(null)
    setSave({ saving: false, error: null })
    if (!id) return setPlanning(null)
    setPlanning({ status: 'loading' })
    try {
      setPlanning({ status: 'loaded', options: await getPlanningOptions(token, id) })
    } catch (error) {
      fail(error, (message) => setPlanning({ status: 'error', message }))
    }
  }

  const openPlan = async (id) => {
    try {
      setPlan((await getGraduationPlan(token, id)).plan)
    } catch (error) {
      fail(error, (message) => setNotice({ tone: 'error', message }))
    }
  }

  const create = async (terms) => {
    setSave({ saving: true, error: null })
    try {
      const { plan: created } = await createGraduationPlan(token, { studentId, terms })
      setSave({ saving: false, error: null })
      setPlan(created)
      setPlanning(null)
      setNotice({ tone: 'success', message: 'Graduation plan saved as a draft.' })
    } catch (error) {
      fail(error, (message) => setSave({ saving: false, error: message }))
    }
  }

  const studentOptions =
    students.status === 'loaded'
      ? students.list.map((s) => ({ value: s.id, label: `${s.fullName} (${s.studentId ?? '—'})` }))
      : []
  const options = planning?.status === 'loaded' ? planning.options : null

  return (
    <main className="page page-top">
      <Card wide className="card-plans">
        <h1 ref={headingRef} tabIndex={-1}>
          Graduation plans
        </h1>
        <p className="subtitle">
          Assign every remaining course of an advising student to the next Winter, Spring or Summer term.
        </p>

        {students.status === 'loading' && <p>Loading your advising students...</p>}
        {students.status === 'error' && <Alert tone="error">{students.message}</Alert>}
        {students.status === 'loaded' && students.list.length === 0 && (
          <Alert tone="info">You have no assigned advising students.</Alert>
        )}
        {students.status === 'loaded' && students.list.length > 0 && (
          <SelectField
            id="plan-student"
            label="Advising student"
            value={studentId}
            onChange={chooseStudent}
            options={studentOptions}
            placeholder="Choose a student"
          />
        )}

        {notice && <Alert tone={notice.tone}>{notice.message}</Alert>}
        {planning?.status === 'loading' && <p>Loading the student's remaining courses...</p>}
        {planning?.status === 'error' && <Alert tone="error">{planning.message}</Alert>}

        {options && options.hasPlan && (
          <Alert tone="info">
            {options.student.fullName} already has a graduation plan.{' '}
            {options.existingPlanId && (
              <Button variant="link" onClick={() => openPlan(options.existingPlanId)}>
                Open it
              </Button>
            )}
          </Alert>
        )}
        {options && !options.hasPlan && !plan && (
          <GraduationPlanEditor
            key={studentId}
            options={options}
            onSave={create}
            saving={save.saving}
            error={save.error}
            saveLabel="Create plan"
          />
        )}

        {plan && (
          <section aria-label="Graduation plan">
            <h2>Plan for {plan.student.fullName}</h2>
            <GraduationPlanView plan={plan} />
          </section>
        )}
      </Card>
    </main>
  )
}

export default GraduationPlansPage
