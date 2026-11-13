import { useEffect, useState } from 'react'
import { getSubmittedPlans } from '../api/graduationPlanApi'
import { planStatus } from '../utils/graduationPlanDisplay'
import Alert from './ui/Alert'
import Badge from './ui/Badge'
import Button from './ui/Button'

const formatTime = (value) => (value ? new Date(value).toLocaleString() : '—')

// Req 110: submitted graduation plans and their statuses. The server decides which: an Advisor's own, or every
// submitted plan for a Coordinator. Private drafts never appear here.
function SubmittedPlansList({ token, onSessionExpired, onOpen, reloadKey }) {
  const [state, setState] = useState({ status: 'loading' })

  useEffect(() => {
    let cancelled = false
    getSubmittedPlans(token)
      .then(({ plans }) => !cancelled && setState({ status: 'loaded', plans }))
      .catch((error) => {
        if (cancelled) return
        if (error.status === 401) onSessionExpired(error.message)
        else setState({ status: 'error', message: error.message })
      })
    return () => {
      cancelled = true
    }
  }, [token, reloadKey, onSessionExpired])

  return (
    <section aria-labelledby="submitted-heading">
      <h2 id="submitted-heading">Submitted plans</h2>
      {state.status === 'loading' && <p>Loading submitted plans...</p>}
      {state.status === 'error' && <Alert tone="error">{state.message}</Alert>}
      {state.status === 'loaded' && state.plans.length === 0 && (
        <p className="details-meta">There are no submitted plans.</p>
      )}
      {state.status === 'loaded' && state.plans.length > 0 && (
        <div className="account-table-wrap">
          <table className="account-table">
            <thead>
              <tr>
                <th scope="col">Student</th>
                <th scope="col">Advisor</th>
                <th scope="col">Status</th>
                <th scope="col">Submitted</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {state.plans.map((plan) => {
                const status = planStatus(plan.status)
                return (
                  <tr key={plan.id}>
                    <td>
                      {plan.student.fullName} <span className="details-meta">{plan.student.studentId}</span>
                    </td>
                    <td>
                      {plan.advisor.fullName} <span className="details-meta">{plan.advisor.email}</span>
                    </td>
                    <td>
                      <Badge tone={status.tone}>{status.label}</Badge>
                    </td>
                    <td>{formatTime(plan.submittedAt)}</td>
                    <td className="account-table-action">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => onOpen(plan.id)}
                        aria-label={`Open the plan for ${plan.student.fullName}`}
                      >
                        Open
                      </Button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

export default SubmittedPlansList
