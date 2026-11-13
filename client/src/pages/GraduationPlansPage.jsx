import { useEffect, useRef, useState } from 'react'
import { getAdvisingStudents } from '../api/advisingStudentApi'
import { createGraduationPlan, getGraduationPlan, getMyDraftPlans, getPlanningOptions } from '../api/graduationPlanApi'
import GraduationPlanEditor from '../components/GraduationPlanEditor'
import GraduationPlanView from '../components/GraduationPlanView'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import SelectField from '../components/ui/SelectField'

const formatTime = (value) => (value ? new Date(value).toLocaleString() : '—')

// Req 103 (Advisor): pick one of my assigned advising students and plan their remaining courses over the next
// Winter, Spring and Summer terms. Req 106: plans are saved as private drafts, which may still be unfinished.
function GraduationPlansPage({ user, token, onSessionExpired }) {
  const [drafts, setDrafts] = useState({ status: 'loading' })
  const [draftsKey, setDraftsKey] = useState(0)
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

  useEffect(() => {
    let cancelled = false
    getMyDraftPlans(token)
      .then(({ plans }) => !cancelled && setDrafts({ status: 'loaded', plans }))
      .catch((error) => {
        if (cancelled) return
        if (error.status === 401) onSessionExpired(error.message)
        else setDrafts({ status: 'error', message: error.message })
      })
    return () => {
      cancelled = true
    }
  }, [token, draftsKey, onSessionExpired])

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
    setNotice(null)
    setStudentId('')
    setPlanning(null)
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
      setNotice({ tone: 'success', message: 'Graduation plan saved as a private draft.' })
      setDraftsKey((key) => key + 1)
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

        <section aria-labelledby="drafts-heading">
          <h2 id="drafts-heading">My drafts</h2>
          <p className="details-meta">Drafts are private: only you can see them until you submit them.</p>
          {drafts.status === 'loading' && <p>Loading your drafts...</p>}
          {drafts.status === 'error' && <Alert tone="error">{drafts.message}</Alert>}
          {drafts.status === 'loaded' && drafts.plans.length === 0 && <p className="details-meta">You have no drafts.</p>}
          {drafts.status === 'loaded' && drafts.plans.length > 0 && (
            <div className="account-table-wrap">
              <table className="account-table">
                <thead>
                  <tr>
                    <th scope="col">Student</th>
                    <th scope="col">Credit hours</th>
                    <th scope="col">Last updated</th>
                    <th scope="col">
                      <span className="visually-hidden">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {drafts.plans.map((draft) => (
                    <tr key={draft.id}>
                      <td>
                        {draft.student.fullName} <span className="details-meta">{draft.student.studentId}</span>
                      </td>
                      <td>{draft.totalCreditHours}</td>
                      <td>{formatTime(draft.updatedAt)}</td>
                      <td className="account-table-action">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => openPlan(draft.id)}
                          aria-label={`Open the draft for ${draft.student.fullName}`}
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
        </section>

        <h2>New plan</h2>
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
            saveLabel="Save draft"
            allowIncomplete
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
