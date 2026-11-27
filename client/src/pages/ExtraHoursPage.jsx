import { useEffect, useRef, useState } from 'react'
import { listExtraHours, getExtraHoursRequest, extraHoursAction, reverseExtraHours } from '../api/extraHoursApi'
import ConfirmAction from '../components/ConfirmAction'
import ExtraHoursReceipt from '../components/ExtraHoursReceipt'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import FormField from '../components/ui/FormField'
import Badge from '../components/ui/Badge'
import { FilterChoices, FilterPanel, SearchField } from '../components/SearchControls'
import './ExtraHoursPage.css'
import { formatDateTime } from '../utils/formatDate'
import { initials } from '../utils/initials'

const money = (n) => `EGP ${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2 })}`
const date = (value) => formatDateTime(value)
const filterLabels = { studentId: 'Student ID', advisor: 'Advisor', decision: 'Coordinator decision', settlementOption: 'Settlement option', settlementStatus: 'Settlement status' }
const initialFilters = { studentId: '', advisor: '', decision: '', settlementOption: '', settlementStatus: '' }
const statusTone = (status) => ['Approved', 'Paid', 'Deferred to Next Installment'].includes(status) ? 'success'
  : ['Rejected', 'Failed'].includes(status) ? 'error'
    : ['Pending', 'Awaiting Payment Choice', 'Awaiting Payment'].includes(status) ? 'warning' : 'neutral'
export default function ExtraHoursPage({ user, token, onSessionExpired, active = true }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [filters, setFilters] = useState(initialFilters)
  const [query, setQuery] = useState(initialFilters)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [selected, setSelected] = useState(null)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [noticeTone, setNoticeTone] = useState('success')
  const [actionBusy, setBusy] = useState(false)
  const [validated, setValidated] = useState(false)
  const [refreshFailed, setRefreshFailed] = useState(false)
  const [version, setVersion] = useState(0)
  const [checkoutUrl, setCheckoutUrl] = useState('')
  const coordinator = user.role === 'coordinator'
  const selectedId = useRef(null)
  const [wasActive, setWasActive] = useState(active)
  // Selection changes alone do not reload the list or discard typed notes and filters.
  useEffect(() => { selectedId.current = selected?.id ?? null }, [selected?.id])
  // Reset freshness on a visibility transition before any stale financial control can be committed.
  // Keep the request selection, filters and typed note; only the server data needs revalidation.
  if (wasActive !== active) {
    setWasActive(active)
    setValidated(false)
    if (active) {
      setLoading(true); setRefreshFailed(false); setError(''); setNotice(''); setCheckoutUrl('')
    }
  }
  const busy = actionBusy || loading || !validated
  useEffect(() => {
    if (!active) return undefined
    let cancelled = false
    const controller = new AbortController()
    const requestId = selectedId.current
    const load = async () => {
      try {
        const result = await listExtraHours(token, query, controller.signal)
        if (cancelled) return
        // A decision may remove the open request from the current filters. Keep its detail view
        // open and obtain that request independently rather than retaining the old snapshot.
        let fresh = requestId ? result.requests.find(row => row.id === requestId) : null
        if (requestId && !fresh) fresh = (await getExtraHoursRequest(token, requestId, controller.signal)).request
        if (cancelled) return
        setData(result)
        setSelected(current => current?.id === requestId ? fresh : current)
        setLoading(false); setValidated(true); setRefreshFailed(false)
      } catch (err) {
        if (cancelled) return
        setLoading(false); setValidated(false); setRefreshFailed(true)
        if ([403, 404].includes(err.status) && requestId) {
          setSelected(current => current?.id === requestId ? null : current)
        }
        if (err.status === 401) onSessionExpired(err.message)
        else setError(err.message)
      }
    }
    load()
    return () => { cancelled = true; controller.abort() }
  }, [token, query, version, onSessionExpired, active])
  // `confirmed` actions run from a ConfirmAction panel: their errors are thrown so the panel shows them and stays open.
  const act = async (action, body, message, { confirmed = false } = {}) => {
    const requestId = selected.id
    setBusy(true); setError(''); setNotice('')
    try {
      const result = action === 'reverse' ? await reverseExtraHours(token, requestId, body) : await extraHoursAction(token, requestId, action, body)
      if (selectedId.current !== requestId) { setVersion(n => n + 1); return }
      if (result.request) { setSelected(result.request); setLoading(true); setVersion((n) => n + 1) }
      else if (result.url) setSelected((current) => ({ ...current, gatewayStarted: true }))
      setCheckoutUrl(result.url || '')
      if (action === 'retry-gateway') {
        // Req 93: the old checkout may have been paid after all, or the new one may not have opened.
        setNotice(result.recovered ? 'Your earlier gateway payment went through. It has been recorded and the approved hours are active.'
          : result.checkoutError ? `The previous attempt was closed, but a new checkout could not be opened: ${result.checkoutError}` : message)
        setNoticeTone(result.checkoutError ? 'warning' : 'success')
        return
      }
      setNotice(action === 'confirm-gateway' && result.request?.settlementStatus !== 'Paid'
        ? `Gateway payment ${result.request?.settlementStatus?.toLowerCase()}. No charge or hours were activated.` : message)
      setNoticeTone(action === 'confirm-gateway' && result.request?.settlementStatus !== 'Paid' ? 'warning' : 'success')
    } catch (err) {
      if (err.status === 401) onSessionExpired(err.message)
      else if (selectedId.current !== requestId) return
      else if (confirmed) throw err
      else setError(err.message)
    } finally { setBusy(false) }
  }
  const open = (row) => { setSelected(row); setNote(''); setError(''); setNotice(''); setCheckoutUrl('') }
  const search = (next) => {
    setError(''); setLoading(true)
    setQuery({ ...next, studentId: next.studentId.trim() })
  }
  return <main className="page page-top extra-hours-page"><Card wide className="extra-hours-card">
    <h1>Extra-hours requests</h1>
    {error && <Alert tone="error"><strong>{refreshFailed ? 'Couldn’t refresh requests' : selected ? 'Action could not be completed' : 'Couldn’t load requests'}</strong><span className="request-error-message">{error}</span>{refreshFailed && selected && <span>Displayed information may be out of date. Refresh before taking another action.</span>}</Alert>}
    {notice && <Alert tone={noticeTone}>{notice}</Alert>}
    {loading && !selected && <p role="status">Loading extra-hours requests...</p>}
    {loading && selected && <p role="status">Updating request details...</p>}
    {error && (!selected || refreshFailed) && <Button onClick={() => { setError(''); setLoading(true); setVersion((n) => n + 1) }}>Try again</Button>}
    {selected ? <>
      <Button variant="link" data-back-label="Extra-hours requests" data-current-label="Request details" onClick={() => { setSelected(null); setError(''); setNotice('') }}>Back to requests</Button>
      <h2>Extra-hours request · submitted {date(selected.submittedAt)}</h2>
      <dl className="extra-hours-details request-detail-grid">
        <div className="request-detail-field"><dt>Student</dt><dd>{selected.student?.fullName} · {selected.student?.studentId || 'No student ID'}</dd></div>
        <div className="request-detail-field"><dt>Requesting Advisor</dt><dd>{selected.advisor?.fullName}</dd></div>
        <div className="request-detail-field"><dt>Submitted</dt><dd>{date(selected.submittedAt)}</dd></div>
        <div className="request-detail-field"><dt>Request purpose</dt><dd>{selected.purpose === 'bachelor_project' ? 'Bachelor Project accompanying courses' : 'General extra hours'}</dd></div>
        <div className="request-detail-field"><dt>Coordinator decision</dt><dd><Badge tone={statusTone(selected.decision)}>{selected.decision}</Badge></dd></div>
        <div className="request-detail-field"><dt>Response note</dt><dd>{selected.responseNote || '—'}</dd></div>
        <div className="request-detail-field"><dt>Settlement option</dt><dd>{selected.settlementOption}</dd></div>
        <div className="request-detail-field"><dt>Settlement status</dt><dd><Badge tone={statusTone(selected.settlementStatus)}>{selected.settlementStatus}</Badge></dd></div>
        {selected.detailsAvailable !== false && <>
        <div className="request-detail-field"><dt>Requested hours</dt><dd>{selected.requestedHours}</dd></div>
        <div className="request-detail-field"><dt>Standard allowance</dt><dd>{selected.allowance}</dd></div>
        <div className="request-detail-field"><dt>Projected total after settlement</dt><dd>{selected.totalHours} of {selected.maximumHours} maximum</dd></div>
        <div className="request-detail-field"><dt>Graduating within one year</dt><dd>{selected.graduatingWithinYear ? 'Yes' : 'No'}</dd></div>
        <div className="request-detail-field"><dt>Eligibility checks</dt><dd>{selected.eligible ? 'Eligible' : selected.issues.join(' ')}</dd></div>
        </>}
      </dl>
      {selected.detailsAvailable === false && <Alert tone="info">Course and pricing details are available after Coordinator approval. You can view the request status and history below.</Alert>}
      {selected.detailsAvailable !== false && <>
      <div className="account-table-wrap"><table className="account-table"><thead><tr>
        <th>Course</th><th>Type</th><th>Credit hours</th><th>Price per hour</th><th>Subtotal</th>
      </tr></thead><tbody>{selected.lines.map((line) => <tr key={line.course}>
        <td>{line.code} — {line.name}</td><td>{line.repeated ? 'Repeated course' : 'New course'}</td>
        <td>{line.hours}</td><td>{money(line.pricePerHour)}</td><td>{money(line.subtotal)}</td>
      </tr>)}</tbody></table></div>
      <div className="request-cost-total"><span>Total cost</span><strong>{money(selected.totalCost)}</strong></div>
      </>}
      {coordinator && selected.decision === 'Pending' && <form className="extra-hours-decision" onSubmit={(e) => e.preventDefault()}>
        <div className="field">
        <label htmlFor="extra-hours-note">Response note</label>
        <textarea className="input" id="extra-hours-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} rows={3} />
        </div>
        <div className="extra-hours-actions">
        <Button disabled={busy || !note.trim() || !selected.eligible}
          onClick={() => act('decision', { decision: 'Approved', note }, 'Request approved. Awaiting the student’s payment choice.')}>Approve request</Button>
        <Button variant="secondary" disabled={busy || !note.trim()}
          onClick={() => act('decision', { decision: 'Rejected', note }, 'Request rejected.')}>Reject request</Button>
        </div>
      </form>}
      {user.role === 'advisor' && selected.decision === 'Pending' && <Button disabled={busy}
        onClick={() => act('withdraw', {}, 'Request withdrawn before Coordinator approval.')}>Withdraw request</Button>}
      {coordinator && ['Paid', 'Deferred to Next Installment'].includes(selected.settlementStatus) && <section>
        <h3>Cancel settled extra courses</h3>
        <p>The schedule must be a draft. Reopen a processed schedule first. Paid charges are refunded to the wallet; deferred charges are removed from the installment.</p>
        <FormField id="extra-reversal-reason" label="Cancellation reason" value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />
        <ConfirmAction label="Cancel and reverse charge" variant="destructive" disabled={busy || !note.trim()}
          title={`Cancel these extra courses and reverse the ${money(selected.charge?.amount ?? selected.totalCost)} charge?`}
          confirmLabel="Confirm cancellation and reversal" loadingText="Reversing..."
          onConfirm={() => act('reverse', { reason: note }, 'Charge reversed and extra courses removed. History has been retained.', { confirmed: true })}>
          <p>{selected.settlementStatus === 'Paid' ? 'The amount is refunded to the student’s wallet.' : 'The deferred charge is removed from the installment.'} The extra hours and their courses are removed from the draft schedule. This cannot be undone.</p>
        </ConfirmAction>
      </section>}
      {['advisor', 'advising_student'].includes(user.role) && ['Paid', 'Deferred to Next Installment'].includes(selected.settlementStatus) && <section aria-label="Request financial reversal">
        <h3>Request financial reversal</h3>
        <p>Ask the Coordinator to refund this paid charge or cancel this deferred charge.</p>
        <FormField id="extra-reversal-request-reason" label="Reversal request reason" value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />
        <Button variant="secondary" disabled={busy || !note.trim()}
          onClick={() => act('request-reversal', { reason: note }, 'Financial reversal request sent to Coordinators.')}>Request financial reversal</Button>
      </section>}
      {user.role === 'advising_student' && selected.settlementStatus === 'Awaiting Payment Choice' && <section>
        <h3>Choose how to settle this request</h3>
        <Button disabled={busy} onClick={() => act('choice', { option: 'Pay Now' }, 'Pay Now confirmed. Choose a payment method.')}>Confirm Pay Now</Button>
        <p>Confirming the next installment adds the full amount as an outstanding charge and activates the approved hours.</p>
        <ConfirmAction label="Confirm next installment" disabled={busy}
          title={`Add ${money(selected.totalCost)} to your next installment?`}
          confirmLabel="Add to next installment" loadingText="Adding..."
          onConfirm={() => act('choice', { option: 'Next Installment' }, 'Added to the next installment. Approved hours are active.', { confirmed: true })}>
          <p>The amount becomes an outstanding charge on your next university installment and the approved hours become active now.</p>
        </ConfirmAction>
      </section>}
      {user.role === 'advising_student' && selected.settlementStatus === 'Awaiting Payment' && <section>
        <h3>Pay approved amount</h3>
        {!selected.gatewayStarted && <ConfirmAction label={`Pay ${money(selected.totalCost)} from wallet`} disabled={busy}
          title={`Pay ${money(selected.totalCost)} from your wallet?`}
          confirmLabel={`Pay ${money(selected.totalCost)}`} loadingText="Paying..."
          onConfirm={() => act('pay-wallet', {}, 'Wallet payment successful. Approved hours are active.', { confirmed: true })}>
          <p>The amount is deducted from your wallet balance now and the approved hours become active.</p>
        </ConfirmAction>}
        <Button disabled={busy} variant="secondary" onClick={() => act('checkout', {}, 'Card checkout is ready. Open it to enter your card details.')}>Pay by card</Button>
        {checkoutUrl && <p><a className="button" href={checkoutUrl} target="_blank" rel="noreferrer">Open secure card checkout</a></p>}
        <p className="field-hint">Card details are entered on Stripe’s sandbox checkout, not in this app. This platform does not collect or store your card number or CVC.</p>
        <Button disabled={busy} variant="secondary" onClick={() => act('confirm-gateway', {}, 'Gateway payment verified. Approved hours are active.')}>Check gateway payment</Button>
      </section>}
      {user.role === 'advising_student' && ['Failed', 'Cancelled'].includes(selected.settlementStatus)
        && selected.settlementOption === 'Pay Now' && !selected.charge && <section aria-label="Retry gateway payment">
        <h3>Retry gateway payment</h3>
        <p>Your last gateway payment was {selected.settlementStatus.toLowerCase()}. Nothing was charged and no hours were activated.
          Retrying closes the previous checkout and opens a new one for {money(selected.totalCost)}.</p>
        <Button disabled={busy} onClick={() => act('retry-gateway', {}, 'A new card checkout is ready. Open it to enter your card details.')}>Retry gateway payment</Button>
      </section>}
      {selected.charge && <section><h3>{({ Outstanding: 'Deferred-payment confirmation', Refunded: 'Refund confirmation', Cancelled: 'Deferred-charge cancellation' })[selected.charge.status] || 'Payment confirmation'}</h3>
        <p>{selected.charge.method} · {money(selected.charge.amount)} · {selected.charge.reference}</p>
        <p>Charge status: {selected.charge.status}</p>
        {selected.charge.installment && <p>{selected.charge.status === 'Cancelled' ? 'Cancelled charge for' : 'Outstanding charge for'} installment {selected.charge.installment.reference}, due {date(selected.charge.installment.dueDate)}. This is not a paid receipt.</p>}
        {selected.charge.installment?.extraHoursAmount !== undefined && <p>Outstanding extra-hours charges on this installment: {money(selected.charge.installment.extraHoursAmount)}</p>}
        <p>Confirmed: {date(selected.charge.confirmedAt)}</p>
        {selected.charge.reversedAt && <p>Reversed: {date(selected.charge.reversedAt)} · {selected.charge.reversalReason}</p>}
        {user.role === 'advising_student' && <ExtraHoursReceipt key={`${selected.id}-${selected.charge.reference}-${selected.charge.status}`}
          token={token} requestId={selected.id} deferred={selected.charge.method === 'Next Installment'} onSessionExpired={onSessionExpired} />}
      </section>}
      <h3>Status and decision history</h3>
      {selected.history.length ? <ol className="extra-hours-history">{selected.history.map((item, i) => <li key={`${item.at}-${i}`}>
        <time dateTime={item.at}>{date(item.at)}</time>{item.event}{item.settlementStatus && item.settlementStatus !== 'Not Applicable' && item.settlementStatus !== item.event && ` · ${item.settlementStatus}`}{item.note && ` · ${item.note}`}
      </li>)}</ol> : <p>No decision has been recorded yet.</p>}
    </> : <>
      {user.role === 'advising_student' && data?.nextInstallment && <section aria-label="Next university installment">
        <h2>Next university installment</h2>
        <p>{data.nextInstallment.reference} · Due {date(data.nextInstallment.dueDate)}</p>
        <dl className="extra-hours-details">
          <dt>Base university fees</dt><dd>{data.nextInstallment.baseAmount == null ? 'Not provided by the university yet' : money(data.nextInstallment.baseAmount)}</dd>
          <dt>Outstanding extra-hours charges</dt><dd>{money(data.nextInstallment.extraHoursAmount)}</dd>
          <dt>Total amount due</dt><dd>{data.nextInstallment.totalAmountDue == null ? 'Available when base university fees are provided' : money(data.nextInstallment.totalAmountDue)}</dd>
        </dl>
        {data.nextInstallment.charges.length > 0 && <ul>{data.nextInstallment.charges.map((charge) => <li key={charge.reference}>
          {charge.reference} · {money(charge.amount)} · {charge.status}
        </li>)}</ul>}
      </section>}
      {user.role === 'advising_student' && data?.paymentHistory && <section aria-label="My payment and deferred-charge history">
        <h2>My payment and deferred-charge history</h2>
        {data.paymentHistory.length ? <div className="account-table-wrap"><table className="account-table extra-hours-table">
          <thead><tr><th>Date</th><th>Request</th><th>Amount</th><th>Settlement option</th><th>Reference</th><th>Status</th></tr></thead>
          <tbody>{data.paymentHistory.map((r) => <tr key={r.id}>
            <td data-label="Date">{date(r.date)}</td>
            <td data-label="Request">{r.request.courses || r.request.id}</td>
            <td data-label="Amount">{money(r.amount)}</td>
            <td data-label="Settlement option">{r.settlementOption}<span className="details-meta">{r.methodLabel}{r.installment ? ` · ${r.installment.reference}` : ''}</span></td>
            <td data-label="Reference">{r.reference}<span className="details-meta">{r.referenceType}</span></td>
            <td data-label="Status">{r.status}{r.reversedAt ? ` · ${date(r.reversedAt)}` : ''}</td>
          </tr>)}</tbody></table></div>
          : <p>You have no extra-hours payments or deferred charges yet.</p>}
      </section>}
      {coordinator && <form className="search-toolbar extra-hours-search extra-hours-toolbar" onSubmit={(e) => { e.preventDefault(); search(filters) }}>
        <SearchField id="extra-student-id" label="Student ID" placeholder="Search by student ID, e.g. 58-1003" hint="Enter the full student ID, then search." value={filters.studentId} onChange={(e) => setFilters({ ...filters, studentId: e.target.value })} />
        <Button type="submit" loading={loading} loadingText="Searching...">Search</Button>
        <Button variant="secondary" onClick={() => setFiltersOpen(true)}>More filters{[query.advisor, query.settlementOption, query.settlementStatus].filter(Boolean).length ? ` (${[query.advisor, query.settlementOption, query.settlementStatus].filter(Boolean).length})` : ''}</Button>
        {Object.values(query).some(Boolean) && <Button variant="link" onClick={() => { setFilters(initialFilters); search(initialFilters) }}>Clear filters</Button>}
        <FilterChoices label="Coordinator decision" value={filters.decision}
          options={['Pending', 'Approved', 'Rejected', 'Withdrawn'].map(value => [value, value])}
          onChange={value => setFilters({ ...filters, decision: value })} />
      </form>}
      {coordinator && filtersOpen && <FilterPanel title="Filter extra-hours requests"
        onClose={() => { setFilters((f) => ({ ...f, advisor: query.advisor, settlementOption: query.settlementOption, settlementStatus: query.settlementStatus })); setFiltersOpen(false) }}
        onClear={() => { setFilters(initialFilters); search(initialFilters) }}
        onApply={() => { search(filters); setFiltersOpen(false) }}>
        {[
          ['advisor', 'Requesting Advisor', (data?.advisors || []).map((a) => [a.id, a.fullName])],
          ['settlementOption', 'Settlement option', ['None', 'Pay Now', 'Next Installment'].map((v) => [v, v])],
          ['settlementStatus', 'Settlement status', ['Not Applicable', 'Awaiting Payment Choice', 'Awaiting Payment', 'Paid', 'Deferred to Next Installment', 'Failed', 'Cancelled', 'Refunded'].map((v) => [v, v])],
        ].map(([key, label, options]) => <FilterChoices key={key} label={label}
          value={filters[key]} options={options}
          onChange={(value) => setFilters({ ...filters, [key]: value })} />)}
      </FilterPanel>}
      {coordinator && Object.values(query).some(Boolean) && <div className="active-filter-chips" aria-label="Applied filters">
        {Object.entries(query).filter(([, value]) => value).map(([key, value]) => <button type="button" key={key}
          aria-label={`Remove ${filterLabels[key]} filter`}
          onClick={() => { const next = { ...query, [key]: '' }; setFilters(next); search(next) }}>
          {key === 'advisor' ? data?.advisors?.find((advisor) => advisor.id === value)?.fullName || 'Advisor' : value}<span aria-hidden="true">×</span>
        </button>)}
      </div>}
      {data && !loading && !error && <p role="status" className="extra-hours-results"><span className="request-result-count">{data.requests.length}</span> request{data.requests.length === 1 ? '' : 's'}{query.studentId ? ` for student ID ${query.studentId}` : ''}.</p>}
      {data && !loading && !error && (data.requests.length ? <div className="account-table-wrap request-list-wrap" role="region" aria-label="Extra-hours request results" tabIndex={0}><table className="account-table extra-hours-table request-list-table">
        <thead><tr><th>Student</th><th>Requesting Advisor</th><th>Hours</th><th>Total</th><th>Decision</th><th>Settlement</th><th>Submitted</th><th>Details</th></tr></thead>
        <tbody>{data.requests.map((row) => <tr key={row.id}>
          <td data-label="Student"><div className="request-student"><span className="request-student-avatar" aria-hidden="true">{initials(row.student?.fullName)}</span><span><strong>{row.student?.fullName}</strong><span className="details-meta">{row.student?.studentId}</span></span></div></td><td data-label="Requesting Advisor">{row.advisor?.fullName}</td>
          <td data-label="Hours">{row.requestedHours ?? '—'}</td><td data-label="Total">{typeof row.totalCost === 'number' ? money(row.totalCost) : '—'}</td><td data-label="Decision"><Badge tone={statusTone(row.decision)}>{row.decision}</Badge></td>
          <td data-label="Settlement"><div className="request-settlement"><span className="request-settlement-option">{row.settlementOption}</span><Badge tone={statusTone(row.settlementStatus)}>{row.settlementStatus}</Badge></div></td><td data-label="Submitted"><time dateTime={row.submittedAt}>{date(row.submittedAt)}</time></td>
          <td data-label="Details"><Button variant="secondary" size="sm" className="request-view-button" aria-label={`View request ${row.id}`} onClick={() => open(row)}>View request <span aria-hidden="true">→</span></Button></td>
        </tr>)}</tbody></table></div> : <p>No extra-hours requests match.</p>)}
    </>}
  </Card></main>
}
