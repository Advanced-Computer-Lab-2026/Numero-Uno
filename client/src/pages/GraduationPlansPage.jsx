import { useEffect, useRef, useState } from 'react'
import { getAdvisingStudents } from '../api/advisingStudentApi'
import {
  createGraduationPlan,
  decideGraduationPlan,
  deleteGraduationPlan,
  getGraduationPlan,
  getMyDraftPlans,
  getPlanningOptions,
  submitGraduationPlan,
  updateGraduationPlan,
} from '../api/graduationPlanApi'
import GraduationPlanEditor from '../components/GraduationPlanEditor'
import GraduationPlanView from '../components/GraduationPlanView'
import PlanDecisionForm from '../components/PlanDecisionForm'
import SubmittedPlansList from '../components/SubmittedPlansList'
import Alert from '../components/ui/Alert'
import { assignmentFromPlan } from '../utils/graduationPlanRules'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import SelectField from '../components/ui/SelectField'
import { formatDateTime } from '../utils/formatDate'

const formatTime = (value) => (value ? formatDateTime(value) : '—')

// Req 103 (Advisor): pick one of my assigned advising students and plan their remaining courses over the next
// Winter, Spring and Summer terms. Req 106: plans are saved as private drafts, which may still be unfinished.
// Req 110 (Advisor and Coordinator): submitted plans and their statuses. Req 113: Coordinators decide them.
function GraduationPlansPage({ user, token, onSessionExpired }) {
  const isAdvisor = user.role === 'advisor'
  const [drafts, setDrafts] = useState({ status: 'loading' })
  const [draftsKey, setDraftsKey] = useState(0)
  const [students, setStudents] = useState({ status: 'loading' })
  const [studentId, setStudentId] = useState('')
  const [planning, setPlanning] = useState(null)
  const [plan, setPlan] = useState(null)
  // Req 104: the planning options while the open draft is being edited.
  const [editing, setEditing] = useState(null)
  // Req 105: the inline delete confirmation: null, or { deleting, error }.
  const [removal, setRemoval] = useState(null)
  const [submitting, setSubmitting] = useState(false)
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
    if (!isAdvisor) return undefined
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
  }, [token, user.id, isAdvisor, onSessionExpired])

  useEffect(() => {
    if (!isAdvisor) return undefined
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
  }, [token, draftsKey, isAdvisor, onSessionExpired])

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
    setEditing(null)
    setRemoval(null)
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

  const startEditing = async () => {
    setNotice(null)
    setSave({ saving: false, error: null })
    setEditing({ status: 'loading' })
    try {
      setEditing({ status: 'loaded', options: await getPlanningOptions(token, plan.student.id) })
    } catch (error) {
      fail(error, (message) => setEditing({ status: 'error', message }))
    }
  }

  const update = async (terms) => {
    setSave({ saving: true, error: null })
    try {
      const { plan: updated } = await updateGraduationPlan(token, plan.id, terms)
      setSave({ saving: false, error: null })
      setPlan(updated)
      setEditing(null)
      setNotice({ tone: 'success', message: 'Draft updated.' })
      setDraftsKey((key) => key + 1)
    } catch (error) {
      fail(error, (message) => setSave({ saving: false, error: message }))
    }
  }

  const remove = async () => {
    setRemoval({ deleting: true, error: null })
    try {
      await deleteGraduationPlan(token, plan.id)
      setRemoval(null)
      setPlan(null)
      setNotice({ tone: 'success', message: `The draft for ${plan.student.fullName} was deleted.` })
      setDraftsKey((key) => key + 1)
      headingRef.current?.focus()
    } catch (error) {
      fail(error, (message) => setRemoval({ deleting: false, error: message }))
    }
  }

  const submit = async () => {
    setSubmitting(true)
    setNotice(null)
    try {
      const { plan: submitted } = await submitGraduationPlan(token, plan.id)
      setPlan(submitted)
      setNotice({ tone: 'success', message: "Plan submitted. It is now read-only while it awaits the Coordinator's decision." })
      setDraftsKey((key) => key + 1)
    } catch (error) {
      fail(error, (message) => setNotice({ tone: 'error', message }))
    } finally {
      setSubmitting(false)
    }
  }

  // Req 113. Errors are rethrown for the decision form to show; a 401 still logs out.
  const decide = async (decision, note) => {
    try {
      const { plan: decided } = await decideGraduationPlan(token, plan.id, { decision, note })
      setDraftsKey((key) => key + 1)
      if (decided.status === 'accepted') {
        setPlan(decided)
        setNotice({ tone: 'success', message: `The plan for ${decided.student.fullName} was accepted.` })
      } else {
        // A rejected plan is the Advisor's private draft again, so the Coordinator can no longer open it.
        setPlan(null)
        setNotice({
          tone: 'success',
          message: `The plan for ${decided.student.fullName} was rejected and returned to ${decided.advisor.fullName}.`,
        })
        headingRef.current?.focus()
      }
    } catch (error) {
      if (error.status === 401) onSessionExpired(error.message)
      else throw error
    }
  }

  const isMyDraft = plan?.status === 'draft' && plan.advisor.id === user.id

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
          {isAdvisor
            ? 'Assign every remaining course of an advising student to the next Winter, Spring or Summer term.'
            : 'Graduation plans submitted by Advisors, and their statuses.'}
        </p>
        {notice && <Alert tone={notice.tone}>{notice.message}</Alert>}

        {isAdvisor && (
          <>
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
          </>
        )}

        <SubmittedPlansList
          token={token}
          onSessionExpired={onSessionExpired}
          onOpen={openPlan}
          reloadKey={draftsKey}
          filterable={!isAdvisor}
        />

        {plan && (
          <section aria-label="Graduation plan">
            <h2>Plan for {plan.student.fullName}</h2>
            {editing?.status === 'loaded' ? (
              <GraduationPlanEditor
                key={plan.id}
                options={editing.options}
                initialAssignment={assignmentFromPlan(plan)}
                onSave={update}
                saving={save.saving}
                error={save.error}
                saveLabel="Save changes"
                allowIncomplete
              >
                <Button variant="secondary" onClick={() => setEditing(null)}>
                  Cancel
                </Button>
              </GraduationPlanEditor>
            ) : (
              <>
                <GraduationPlanView plan={plan} />
                {editing?.status === 'loading' && <p>Loading the student's remaining courses...</p>}
                {editing?.status === 'error' && <Alert tone="error">{editing.message}</Alert>}
                {isMyDraft && (
                  <div className="form-actions">
                    <Button
                      onClick={submit}
                      loading={submitting}
                      loadingText="Submitting..."
                      disabled={plan.unassignedCourses.length > 0}
                      aria-describedby={plan.unassignedCourses.length > 0 ? 'submit-hint' : undefined}
                    >
                      Submit plan
                    </Button>
                    <Button variant="secondary" onClick={startEditing}>
                      Edit draft
                    </Button>
                    {!removal && (
                      <Button variant="destructive" onClick={() => setRemoval({ deleting: false, error: null })}>
                        Delete draft
                      </Button>
                    )}
                  </div>
                )}
                {!isAdvisor && plan.status === 'submitted' && <PlanDecisionForm key={plan.id} onDecide={decide} />}
                {isMyDraft && plan.unassignedCourses.length > 0 && (
                  <p className="field-hint" id="submit-hint">
                    Assign every remaining course before submitting.
                  </p>
                )}
                {isMyDraft && removal && (
                  <div className="plan-confirm" role="group" aria-label="Confirm deleting the draft">
                    <p>Delete this draft? This cannot be undone.</p>
                    {removal.error && <Alert tone="error">{removal.error}</Alert>}
                    <div className="form-actions">
                      <Button variant="destructive" onClick={remove} loading={removal.deleting} loadingText="Deleting...">
                        Yes, delete draft
                      </Button>
                      <Button variant="secondary" onClick={() => setRemoval(null)}>
                        Keep draft
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}
          </section>
        )}
      </Card>
    </main>
  )
}

export default GraduationPlansPage
