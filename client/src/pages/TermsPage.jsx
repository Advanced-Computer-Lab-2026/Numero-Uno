import { useEffect, useRef, useState } from 'react'
import { getTerms } from '../api/termApi'
import TermForm from '../components/TermForm'
import TermList from '../components/TermList'
import TermsSkeleton from '../components/TermsSkeleton'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'

const byNewestFirst = (a, b) => b.termStart.localeCompare(a.termStart) // "YYYY-MM-DD" sorts as text

// Req 16 & 17 (Administrator): the academic terms, with the forms that create and edit them.
//   list         -> loading skeleton, then the terms (or an info Alert when there are none, or an error + Try again)
//   new / edit   -> TermForm; Cancel comes back to the list without relying on the browser's Back button
// After a term is saved the list shows it straight away, with a success message that receives focus.
function TermsPage({ token, onSessionExpired }) {
  const [state, setState] = useState({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [form, setForm] = useState(null) // null = the list, 'new', or the term being edited
  const [notice, setNotice] = useState(null) // success text after saving a term
  const headingRef = useRef(null)
  const noticeRef = useRef(null)

  // Arriving from the header link, or switching between the list and a form: start at the top of the
  // page, or on the success message right after a term was saved.
  useEffect(() => {
    if (!form && notice) noticeRef.current?.focus()
    else headingRef.current?.focus()
  }, [form, notice])

  useEffect(() => {
    let cancelled = false
    getTerms(token)
      .then(({ terms }) => {
        if (!cancelled) setState({ status: 'loaded', terms })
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

  const openForm = (next) => {
    setNotice(null)
    setForm(next)
  }

  const handleSaved = (saved) => {
    const isNew = form === 'new'
    if (state.status === 'loaded') {
      // An edited term replaces its old version; its dates may have moved it, so the list is re-sorted.
      setState((current) => ({
        ...current,
        terms: [...current.terms.filter((t) => t.id !== saved.id), saved].sort(byNewestFirst),
      }))
    } else {
      reload() // the list never loaded, so fetch it again (it now includes the change)
    }
    setNotice(`${saved.label} was ${isNew ? 'created' : 'updated'}.`)
    setForm(null)
  }

  if (form) {
    const isNew = form === 'new'
    return (
      <main className="page page-top">
        <Card wide>
          <h1 ref={headingRef} tabIndex={-1}>
            {isNew ? 'New academic term' : 'Edit academic term'}
          </h1>
          <p className="subtitle">
            {isNew
              ? "Set the term's dates and its advising and swap deadlines."
              : `Change ${form.label}'s dates and deadlines.`}
          </p>
          <TermForm
            token={token}
            term={isNew ? undefined : form}
            onSaved={handleSaved}
            onCancel={() => setForm(null)}
            onSessionExpired={onSessionExpired}
          />
        </Card>
      </main>
    )
  }

  return (
    <main className="page page-top">
      <Card wide>
        <div className="page-heading">
          <h1 ref={headingRef} tabIndex={-1}>
            Academic terms
          </h1>
          <Button size="sm" onClick={() => openForm('new')}>
            New term
          </Button>
        </div>
        <p className="subtitle">Each term&apos;s dates and the deadlines that close advising and schedule swaps.</p>

        {notice && (
          <Alert tone="success" ref={noticeRef}>
            {notice}
          </Alert>
        )}

        {state.status === 'loading' && <TermsSkeleton />}
        {state.status === 'loaded' && state.terms.length === 0 && (
          <Alert tone="info">No academic terms yet. Use &quot;New term&quot; to create the first one.</Alert>
        )}
        {state.status === 'loaded' && state.terms.length > 0 && <TermList terms={state.terms} onEdit={openForm} />}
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

export default TermsPage
