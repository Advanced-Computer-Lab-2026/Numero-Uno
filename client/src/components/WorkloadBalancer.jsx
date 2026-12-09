import { useEffect, useMemo, useState } from 'react'
import { applyBalance, getBalancePreview, undoBalance } from '../api/advisorApi'
import Alert from './ui/Alert'
import Button from './ui/Button'
import Card from './ui/Card'
import './WorkloadBalancer.css'

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`
const asMove = (move) => ({ studentId: move.student.id, fromAdvisorId: move.from?.id ?? null, toAdvisorId: move.to.id })

// Each advisor's count after the ticked moves.
function countsAfter(advisors, moves, ticked) {
  const counts = new Map(advisors.map((advisor) => [advisor.id, advisor.before]))
  for (const move of moves) {
    if (!ticked.has(move.student.id)) continue
    if (move.from && counts.has(move.from.id)) counts.set(move.from.id, counts.get(move.from.id) - 1)
    counts.set(move.to.id, counts.get(move.to.id) + 1)
  }
  return counts
}

// One bar per advisor: today's count, and in the preview the count after the ticked moves, with the fair share marked.
function WorkloadChart({ advisors, after, fairShare }) {
  const max = Math.max(1, ...advisors.map((advisor) => Math.max(advisor.before, after?.get(advisor.id) ?? 0)))
  const percent = (value) => `${(value / max) * 100}%`
  return (
    <ul className="wb-chart" aria-label="Advising students per advisor">
      {advisors.map((advisor) => {
        const next = after?.get(advisor.id)
        return (
          <li key={advisor.id}>
            <span className="wb-name">{advisor.fullName}</span>
            <span className="wb-track" aria-hidden="true">
              <span className="wb-bar is-before" style={{ width: percent(advisor.before) }} />
              {after && <span className="wb-bar is-after" style={{ width: percent(next) }} />}
              <span className="wb-fair" style={{ left: percent(fairShare) }} />
            </span>
            <span className="wb-count">
              {after && next !== advisor.before ? (
                <>
                  {advisor.before} → <strong>{next}</strong>
                </>
              ) : (
                <strong>{advisor.before}</strong>
              )}
              {advisor.staying > 0 && <small> ({advisor.staying} staying)</small>}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

// Advisor Workload Balancer: shows each active advisor's number of advising students, proposes the fewest moves that
// even them out, and applies only the moves the Coordinator keeps. Students in the middle of advising stay put.
function WorkloadBalancer({ token, onSessionExpired, onChanged }) {
  const [state, setState] = useState({ status: 'loading' })
  const [mode, setMode] = useState('summary')
  const [ticked, setTicked] = useState(new Set())
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    getBalancePreview(token)
      .then((data) => !cancelled && setState({ status: 'loaded', data }))
      .catch((error) => {
        if (cancelled) return
        if (error.status === 401) onSessionExpired?.(error.message)
        else setState({ status: 'error', message: error.message })
      })
    return () => {
      cancelled = true
    }
  }, [token, onSessionExpired, reloadKey])

  const data = state.status === 'loaded' ? state.data : null
  const after = useMemo(() => (data && mode === 'preview' ? countsAfter(data.advisors, data.moves, ticked) : null), [data, mode, ticked])

  const fail = (error) => {
    if (error.status === 401) onSessionExpired?.(error.message)
    else setResult({ error: error.message })
  }
  const refresh = () => {
    setState({ status: 'loading' })
    setReloadKey((key) => key + 1)
    onChanged?.()
  }
  const startPreview = () => {
    setResult(null)
    setTicked(new Set(data.moves.map((move) => move.student.id)))
    setMode('preview')
  }
  const toggle = (id) =>
    setTicked((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const confirm = async () => {
    setBusy(true)
    try {
      const chosen = data.moves.filter((move) => ticked.has(move.student.id)).map(asMove)
      const outcome = await applyBalance(token, chosen)
      // Undo needs where each moved student came from; the server reports who actually moved.
      const movedIds = new Set(outcome.moved.map((item) => item.student.id))
      setResult({ kind: 'applied', ...outcome, undo: chosen.filter((move) => movedIds.has(move.studentId)) })
      setMode('summary')
      refresh()
    } catch (error) {
      fail(error)
    } finally {
      setBusy(false)
    }
  }
  const undo = async () => {
    setBusy(true)
    try {
      const outcome = await undoBalance(token, result.undo)
      setResult({ kind: 'undone', ...outcome })
      refresh()
    } catch (error) {
      fail(error)
    } finally {
      setBusy(false)
    }
  }

  const advisorCount = data?.advisors.length ?? 0
  const fairShare = advisorCount ? data.totalStudents / advisorCount : 0
  const tickedCount = ticked.size
  // Advisors left above the fair share only because their students in the middle of advising stay with them.
  const held = data ? data.advisors.filter((advisor) => advisor.after > Math.ceil(fairShare) && advisor.after === advisor.staying) : []

  return (
    <Card wide className="wb-card">
      <div className="wb-head">
        <div>
          <h2>Balance workload</h2>
          <p className="wb-note">
            How many advising students each active advisor has. Balancing proposes the fewest moves that even them out;
            nothing changes until you confirm.
          </p>
        </div>
        {data && mode === 'summary' && (
          <Button onClick={startPreview} disabled={data.moves.length === 0}>
            Balance
          </Button>
        )}
      </div>

      {result?.error && <Alert tone="error">{result.error}</Alert>}
      {result && !result.error && (
        <div className={`wb-result${result.skipped.length ? ' is-warning' : ''}`} role="status">
          <p>
            {result.kind === 'applied'
              ? `Moved ${plural(result.moved.length, 'student')}. Each receiving advisor was notified.`
              : `Moved ${plural(result.moved.length, 'student')} back to their previous advisor.`}
            {result.skipped.length > 0 && ` ${plural(result.skipped.length, 'student')} skipped:`}
          </p>
          {result.skipped.length > 0 && (
            <ul className="wb-skipped">
              {result.skipped.map(({ student, reason }) => (
                <li key={student.id}>
                  <strong>{student.fullName}</strong>: {reason}
                </li>
              ))}
            </ul>
          )}
          {result.kind === 'applied' && result.undo.length > 0 && (
            <Button variant="secondary" size="sm" onClick={undo} loading={busy} loadingText="Undoing…">
              Undo this balance
            </Button>
          )}
        </div>
      )}

      {state.status === 'loading' && <p role="status" className="wb-note">Counting each advisor’s students…</p>}
      {state.status === 'error' && <Alert tone="error">{state.message}</Alert>}

      {data && (
        <>
          <WorkloadChart advisors={data.advisors} after={after} fairShare={fairShare} />
          <p className="wb-note">
            {plural(data.totalStudents, 'advising student')} across {plural(advisorCount, 'advisor')}: a fair share is{' '}
            {Math.floor(fairShare)}
            {fairShare % 1 ? ` or ${Math.ceil(fairShare)}` : ''} each (the line on each bar).
            {data.unassigned > 0 && ` ${plural(data.unassigned, 'student')} ${data.unassigned === 1 ? 'has' : 'have'} no active advisor and will be placed first.`}
          </p>
          {held.length > 0 && (
            <p className="wb-note">
              {held.map((advisor) => advisor.fullName).join(', ')} {held.length === 1 ? 'stays' : 'stay'} above the fair share:{' '}
              {held.length === 1 ? 'their' : 'these'} students in the middle of advising are not moved.
            </p>
          )}
          {mode === 'summary' && data.moves.length === 0 && (
            <p className="wb-even" role="status">
              {data.staying.length > 0 ? 'Nothing can move: the counts are as even as they can be while students in the middle of advising stay.' : 'Already even: there is nothing to move.'}
            </p>
          )}

          {mode === 'preview' && (
            <section className="wb-preview" aria-labelledby="wb-moves-title">
              <div className="wb-preview-head">
                <h3 id="wb-moves-title">
                  Proposed moves <small>{tickedCount} of {data.moves.length} chosen</small>
                </h3>
                <div className="wb-select">
                  <Button variant="secondary" size="sm" onClick={() => setTicked(new Set(data.moves.map((move) => move.student.id)))} disabled={tickedCount === data.moves.length}>
                    Choose all
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => setTicked(new Set())} disabled={tickedCount === 0}>
                    Choose none
                  </Button>
                </div>
              </div>
              <ul className="wb-moves">
                {data.moves.map((move) => (
                  <li key={move.student.id} className={ticked.has(move.student.id) ? '' : 'is-off'}>
                    <label>
                      <input type="checkbox" checked={ticked.has(move.student.id)} onChange={() => toggle(move.student.id)} />
                      <span className="wb-student">
                        <strong>{move.student.fullName}</strong>
                        {move.student.studentId && <small>{move.student.studentId}</small>}
                      </span>
                      <span className="wb-route">
                        {move.from ? move.from.fullName : <em>No advisor</em>} → <strong>{move.to.fullName}</strong>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>

              {data.staying.length > 0 && (
                <details className="wb-staying">
                  <summary>{plural(data.staying.length, 'student')} stay with their advisor: they are in the middle of advising</summary>
                  <ul>
                    {data.staying.map(({ student, advisor, reasons }) => (
                      <li key={student.id}>
                        <strong>{student.fullName}</strong> ({advisor.fullName}): {reasons.join(', ')}
                      </li>
                    ))}
                  </ul>
                </details>
              )}

              <div className="wb-actions">
                <Button onClick={confirm} disabled={tickedCount === 0} loading={busy} loadingText="Moving students…">
                  {tickedCount === 0 ? 'Choose a move to confirm' : `Confirm ${plural(tickedCount, 'move')}`}
                </Button>
                <Button variant="secondary" onClick={() => setMode('summary')} disabled={busy}>
                  Cancel
                </Button>
              </div>
            </section>
          )}
        </>
      )}
    </Card>
  )
}

export default WorkloadBalancer
