import { useEffect, useRef, useState } from 'react'
import { getAdvisors } from '../api/advisorApi'
import { assignAdvisor, getStudents } from '../api/userApi'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import SelectField from '../components/ui/SelectField'
import WorkloadBalancer from '../components/WorkloadBalancer'

function AdvisorAssignmentsPage({ token, onSessionExpired }) {
  const [state, setState] = useState({ status: 'loading' })
  const [studentId, setStudentId] = useState('')
  const [advisorId, setAdvisorId] = useState('')
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState(null)
  const headingRef = useRef(null)
  const noticeRef = useRef(null)

  const load = () => {
    setState({ status: 'loading' })
    Promise.all([getStudents(token, { role: 'advising_student' }), getAdvisors(token)])
      .then(([{ students }, { advisors }]) => setState({ status: 'loaded', students: students.filter((student) => student.role === 'advising_student'), advisors }))
      .catch((error) => {
        if (error.status === 401) onSessionExpired(error.message)
        else setState({ status: 'error', message: error.message })
      })
  }

  useEffect(() => {
    let cancelled = false
    Promise.all([getStudents(token, { role: 'advising_student' }), getAdvisors(token)])
      .then(([{ students }, { advisors }]) => {
        if (!cancelled) setState({ status: 'loaded', students: students.filter((student) => student.role === 'advising_student'), advisors })
      })
      .catch((error) => {
        if (cancelled) return
        if (error.status === 401) onSessionExpired(error.message)
        else setState({ status: 'error', message: error.message })
      })
    return () => { cancelled = true }
  }, [token, onSessionExpired])

  useEffect(() => {
    if (notice) noticeRef.current?.focus()
    else headingRef.current?.focus()
  }, [notice])

  const save = async (event) => {
    event.preventDefault()
    setNotice(null)
    setSaving(true)
    try {
      const { student } = await assignAdvisor(token, studentId, advisorId)
      setState((current) => ({ ...current, students: current.students.map((entry) => (entry.id === student.id ? { ...entry, advisor: student.advisor } : entry)) }))
      setNotice(`${student.fullName} is now assigned to ${student.advisor.fullName}.`)
    } catch (error) {
      if (error.status === 401) onSessionExpired(error.message)
      else setNotice({ error: error.message })
    } finally {
      setSaving(false)
    }
  }

  const studentOptions = state.status === 'loaded' ? state.students.map((student) => ({ value: student.id, label: `${student.fullName} (${student.studentId ?? student.email})` })) : []
  const advisorOptions = state.status === 'loaded' ? state.advisors.map((advisor) => ({ value: advisor.id, label: `${advisor.fullName} (${advisor.email})` })) : []

  return <main className="page page-top stacked-page">
    {/* Pitch feature: Advisor Workload Balancer. Moves refresh the single-assignment form's students below. */}
    <WorkloadBalancer token={token} onSessionExpired={onSessionExpired} onChanged={load} />
    <Card wide>
    <h1 ref={headingRef} tabIndex={-1}>Advisor assignments</h1>
    {notice && <Alert tone={typeof notice === 'string' ? 'success' : 'error'} ref={noticeRef}>{typeof notice === 'string' ? notice : notice.error}</Alert>}
    {state.status === 'loading' && <p>Loading advising students and advisors...</p>}
    {state.status === 'error' && <><Alert tone="error">{state.message}</Alert><Button onClick={load}>Try again</Button></>}
    {state.status === 'loaded' && <form className="form" onSubmit={save}>
      <SelectField id="advising-student" label="Advising student" value={studentId} onChange={(event) => setStudentId(event.target.value)} options={studentOptions} placeholder="Choose a student" required />
      <SelectField id="assigned-advisor" label="Advisor" value={advisorId} onChange={(event) => setAdvisorId(event.target.value)} options={advisorOptions} placeholder="Choose an advisor" required />
      {state.advisors.length === 0 && <Alert tone="warning">Add an active advisor to the advising system before making assignments.</Alert>}
      <Button type="submit" disabled={state.students.length === 0 || state.advisors.length === 0} loading={saving} loadingText="Saving assignment...">Save assignment</Button>
    </form>}
  </Card></main>
}

export default AdvisorAssignmentsPage
