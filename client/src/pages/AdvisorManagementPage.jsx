import { useEffect, useRef, useState } from 'react'
import { addAdvisor, getAdvisors, lookupAdvisor, removeAdvisor } from '../api/advisorApi'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import ConfirmAction from '../components/ConfirmAction'

const membershipNotice = (advisor, action) => advisor.emailNotification?.mode === 'preview'
  ? `${advisor.fullName} was ${action} the advising system. An email preview was created; no inbox email was delivered. Open the preview link in the server terminal.`
  : `${advisor.fullName} was ${action} the advising system and notified by email.`

function AdvisorManagementPage({ token, onSessionExpired }) {
  const [state, setState] = useState({ status: 'loading' })
  const [email, setEmail] = useState('')
  const [candidate, setCandidate] = useState(null)
  const [actionId, setActionId] = useState(null)
  const [notice, setNotice] = useState(null)
  const headingRef = useRef(null)
  const noticeRef = useRef(null)

  const handleError = (error, onError) => {
    if (error.status === 401) onSessionExpired(error.message)
    else onError(error.message)
  }

  const load = () => {
    setState({ status: 'loading' })
    getAdvisors(token)
      .then(({ advisors }) => setState({ status: 'loaded', advisors }))
      .catch((error) => handleError(error, (message) => setState({ status: 'error', message })))
  }

  useEffect(() => {
    let cancelled = false
    getAdvisors(token)
      .then(({ advisors }) => {
        if (!cancelled) setState({ status: 'loaded', advisors })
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

  const find = async (event) => {
    event.preventDefault()
    setNotice(null)
    setCandidate(null)
    setActionId('lookup')
    try {
      const { advisor } = await lookupAdvisor(token, email)
      setCandidate(advisor)
    } catch (error) {
      handleError(error, (message) => setNotice({ error: message }))
    } finally {
      setActionId(null)
    }
  }

  const add = async () => {
    setNotice(null)
    setActionId(candidate.id)
    try {
      const { advisor } = await addAdvisor(token, candidate.email)
      setState((current) => ({ status: 'loaded', advisors: [...current.advisors, advisor].sort((a, b) => a.fullName.localeCompare(b.fullName)) }))
      setCandidate(advisor)
      setNotice(membershipNotice(advisor, 'added to'))
    } catch (error) {
      handleError(error, (message) => setNotice({ error: message }))
    } finally {
      setActionId(null)
    }
  }

  // Runs from the confirmation panel: errors are thrown so the panel shows them and stays open.
  const remove = async (advisor) => {
    setNotice(null)
    setActionId(advisor.id)
    try {
      const result = await removeAdvisor(token, advisor.id)
      setState((current) => ({ status: 'loaded', advisors: current.advisors.filter((item) => item.id !== advisor.id) }))
      if (candidate?.id === advisor.id) setCandidate({ ...advisor, isAdvisorInSystem: false })
      setNotice(membershipNotice(result.advisor, 'removed from'))
    } catch (error) {
      if (error.status === 401) onSessionExpired(error.message)
      else throw error
    } finally {
      setActionId(null)
    }
  }

  return (
    <main className="page page-top">
      <Card wide>
        <h1 ref={headingRef} tabIndex={-1}>Advisor management</h1>
        <p className="subtitle">Look up an advisor by GUC email, then manage their advising-system membership.</p>
        {notice && <Alert tone={typeof notice === 'string' ? 'success' : 'error'} ref={noticeRef}>{typeof notice === 'string' ? notice : notice.error}</Alert>}
        <form className="form advisor-lookup-form" onSubmit={find}>
          <div className="field">
            <label htmlFor="advisor-email">Advisor GUC email</label>
            <input id="advisor-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@guc.edu.eg" required />
          </div>
          <Button type="submit" loading={actionId === 'lookup'} loadingText="Looking up...">Find advisor</Button>
        </form>
        {candidate && (
          <section className="advisor-candidate" aria-label="Advisor lookup result">
            <h2>{candidate.fullName}</h2><p>{candidate.email}</p>
            {!candidate.isActive && <Alert tone="warning">This account is inactive and cannot be added.</Alert>}
            {candidate.isAdvisorInSystem ? <Alert tone="info">This advisor is already in the advising system.</Alert> : <Button disabled={!candidate.isActive} loading={actionId === candidate.id} loadingText="Adding..." onClick={add}>Add to advising system</Button>}
          </section>
        )}
        <h2 className="section-heading">Advisors in the advising system</h2>
        {state.status === 'loading' && <p>Loading advisors...</p>}
        {state.status === 'error' && <><Alert tone="error">{state.message}</Alert><Button onClick={load}>Try again</Button></>}
        {state.status === 'loaded' && state.advisors.length === 0 && <Alert tone="info">No advisors have been added yet.</Alert>}
        {state.status === 'loaded' && state.advisors.length > 0 && <ul className="advisor-list">{state.advisors.map((advisor) => (
          <li key={advisor.id}><div><strong>{advisor.fullName}</strong><span>{advisor.email}</span></div>
            <ConfirmAction label="Remove" ariaLabel={`Remove ${advisor.fullName}`} variant="destructive" disabled={actionId !== null}
              title={`Remove ${advisor.fullName} from the advising system?`} confirmLabel="Remove advisor" loadingText="Removing..."
              onConfirm={() => remove(advisor)}>
              <p>They lose access to advising pages and are notified by email. You can add them again later.</p>
            </ConfirmAction></li>
        ))}</ul>}
      </Card>
    </main>
  )
}

export default AdvisorManagementPage
