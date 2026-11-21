import { useEffect, useMemo, useState } from 'react'
import { getCourseOfferings } from '../api/courseOfferingApi'
import { getTerms } from '../api/termApi'
import { countByTerm, idOf } from '../utils/offeringDuplication'
import Alert from './ui/Alert'
import Button from './ui/Button'
import Card from './ui/Card'
import Skeleton from './ui/Skeleton'
import OfferingDuplicationForm from './OfferingDuplicationForm'
import OfferingDuplicationSummary from './OfferingDuplicationSummary'
import './OfferingDuplication.css'

// Req 24: the "Duplicate offerings" screen of the course offerings page. It loads the terms and how many offerings
// each one has, shows the form, then the summary of what was copied.
//   onBack        — back to the offerings list
//   onReview(id)  — to the offerings list, filtered to that term
//   onDuplicated  — something was written, so the list behind this screen is out of date
function OfferingDuplication({ token, onBack, onReview, onDuplicated, onSessionExpired }) {
  const [state, setState] = useState({ status: 'loading' })
  const [duplication, setDuplication] = useState(null)
  const [attempt, setAttempt] = useState(0)
  // True while the copy request is in flight: leaving then would still copy, but lose the summary.
  const [busy, setBusy] = useState(false)

  // `attempt` changes to load again (Try again, Duplicate another term). A response that arrives after the screen
  // has closed or reloaded is ignored.
  useEffect(() => {
    let active = true
    Promise.all([getTerms(token), getCourseOfferings(token)])
      .then(([termsData, offeringsData]) => {
        if (active) setState({ status: 'loaded', terms: termsData.terms ?? [], offerings: offeringsData.offerings ?? [] })
      })
      .catch((error) => {
        if (!active) return
        if (error.status === 401) onSessionExpired(error.message)
        else setState({ status: 'error', message: error.message })
      })
    return () => {
      active = false
    }
  }, [attempt, onSessionExpired, token])

  const counts = useMemo(() => countByTerm(state.offerings ?? []), [state.offerings])
  // At least one of the listed terms has offerings (an offering of a term that no longer exists doesn't count).
  const hasSource = state.status === 'loaded' && state.terms.some((term) => counts.get(idOf(term)) > 0)

  const reload = () => {
    setState({ status: 'loading' })
    setAttempt((value) => value + 1)
  }
  const finished = (result) => {
    setBusy(false)
    setDuplication(result)
    if (result.copied.length) onDuplicated()
  }
  const again = () => {
    setDuplication(null)
    reload()
  }

  return (
    <main className="page page-top">
      <Card wide>
        <Button variant="link" className="back-link" onClick={onBack} disabled={busy}>
          ← Back to course offerings
        </Button>
        <h1>Duplicate course offerings</h1>
        <p className="subtitle">Copy a previous term's offerings into another term as unpublished drafts.</p>

        {duplication ? (
          <OfferingDuplicationSummary duplication={duplication} onReview={onReview} onAgain={again} />
        ) : (
          <>
            {state.status === 'loading' && <Skeleton />}
            {state.status === 'error' && (
              <>
                <Alert tone="error">{state.message}</Alert>
                <Button variant="secondary" onClick={reload}>
                  Try again
                </Button>
              </>
            )}
            {state.status === 'loaded' && state.terms.length < 2 && (
              <Alert tone="info">You need at least two academic terms to duplicate offerings. Create the target term first.</Alert>
            )}
            {state.status === 'loaded' && state.terms.length >= 2 && !hasSource && (
              <Alert tone="info">No academic term has course offerings to copy yet.</Alert>
            )}
            {hasSource && state.terms.length >= 2 && (
              <OfferingDuplicationForm
                token={token}
                terms={state.terms}
                counts={counts}
                onDuplicated={finished}
                onBusyChange={setBusy}
                onCancel={onBack}
                onSessionExpired={onSessionExpired}
              />
            )}
          </>
        )}
      </Card>
    </main>
  )
}

export default OfferingDuplication
