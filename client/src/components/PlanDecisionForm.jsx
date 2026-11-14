import { useState } from 'react'
import Alert from './ui/Alert'
import Button from './ui/Button'

const MAX_NOTE_LENGTH = 1000

// Req 113: a Coordinator accepts or rejects a submitted graduation plan with a response note for the Advisor.
// onDecide(decision, note) resolves when the decision is saved, or rejects with an error to show.
function PlanDecisionForm({ onDecide }) {
  const [note, setNote] = useState('')
  const [state, setState] = useState({ deciding: null, error: null })

  const decide = async (decision) => {
    if (!note.trim()) {
      setState({ deciding: null, error: 'Write a response note for the Advisor.' })
      return
    }
    setState({ deciding: decision, error: null })
    try {
      await onDecide(decision, note.trim())
    } catch (error) {
      setState({ deciding: null, error: error.message })
    }
  }

  return (
    <div className="plan-confirm" role="group" aria-labelledby="decision-heading">
      <h3 id="decision-heading">Decision</h3>
      <p className="details-meta">
        Accepting confirms the student can complete their remaining graduation requirements within one year. Rejecting
        returns the plan to its Advisor as a draft to correct and resubmit.
      </p>
      <div className="field">
        <label htmlFor="decision-note">Response note</label>
        <textarea
          id="decision-note"
          className="input"
          rows={3}
          maxLength={MAX_NOTE_LENGTH}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </div>
      {state.error && <Alert tone="error">{state.error}</Alert>}
      <div className="form-actions">
        <Button
          onClick={() => decide('accept')}
          loading={state.deciding === 'accept'}
          loadingText="Accepting..."
          disabled={Boolean(state.deciding)}
        >
          Accept plan
        </Button>
        <Button
          variant="destructive"
          onClick={() => decide('reject')}
          loading={state.deciding === 'reject'}
          loadingText="Rejecting..."
          disabled={Boolean(state.deciding)}
        >
          Reject plan
        </Button>
      </div>
    </div>
  )
}

export default PlanDecisionForm
