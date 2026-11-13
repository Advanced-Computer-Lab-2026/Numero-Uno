import { useEffect, useRef, useState } from 'react'
import { getMyGraduationPlan } from '../api/graduationPlanApi'
import GraduationPlanView from '../components/GraduationPlanView'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'

// Req 114: the signed-in advising student's graduation plan. It appears only once the Coordinator has accepted it.
function MyGraduationPlanPage({ token, onSessionExpired }) {
  const [state, setState] = useState({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const headingRef = useRef(null)

  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  useEffect(() => {
    let cancelled = false
    getMyGraduationPlan(token)
      .then(({ plan }) => !cancelled && setState({ status: 'loaded', plan }))
      .catch((error) => {
        if (cancelled) return
        if (error.status === 401) onSessionExpired(error.message)
        else setState({ status: 'error', message: error.message })
      })
    return () => {
      cancelled = true
    }
  }, [token, attempt, onSessionExpired])

  return (
    <main className="page page-top">
      <Card wide className="card-plans">
        <h1 ref={headingRef} tabIndex={-1}>
          My graduation plan
        </h1>
        <p className="subtitle">How your remaining courses are planned over the coming Winter, Spring and Summer terms.</p>

        {state.status === 'loading' && <p>Loading your graduation plan...</p>}
        {state.status === 'loaded' && !state.plan && (
          <Alert tone="info">
            You have no accepted graduation plan yet. It appears here once your Advisor's plan is accepted by the
            Coordinator.
          </Alert>
        )}
        {state.status === 'loaded' && state.plan && <GraduationPlanView plan={state.plan} />}
        {state.status === 'error' && (
          <>
            <Alert tone="error">{state.message}</Alert>
            <Button
              variant="secondary"
              onClick={() => {
                setState({ status: 'loading' })
                setAttempt((n) => n + 1)
              }}
            >
              Try again
            </Button>
          </>
        )}
      </Card>
    </main>
  )
}

export default MyGraduationPlanPage
