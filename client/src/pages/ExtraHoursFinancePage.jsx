import { useEffect, useState } from 'react'
import { downloadFinanceRecordsCsv, getFinanceRecord, listFinanceRecords, reverseFinanceRecord } from '../api/extraHoursFinanceApi'
import ConfirmAction from '../components/ConfirmAction'
import Alert from '../components/ui/Alert'
import Badge from '../components/ui/Badge'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import FormField from '../components/ui/FormField'
import SelectField from '../components/ui/SelectField'
import './ExtraHoursPage.css'
import { formatDateTime } from '../utils/formatDate'

// Req 98-102 (Coordinator and Administrator): extra-hours financial records.
//   Req 98  the list: student, request, amount, settlement option, reference, date and status
//   Req 99  search by student ID, request ID, transaction reference or deferred-charge reference
//   Req 100 filter by date range, settlement option and status, alone or combined; Clear resets all
//   Req 101 open any listed record; "Back to results" returns to the same search and filters
//   Req 102 refund a paid charge to the wallet, or cancel an unpaid deferred charge, with a reason

const money = (n) => `EGP ${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2 })}`
const day = (value) => (value ? new Date(value).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '—')
const when = (value) => formatDateTime(value)
const STATUS_TONE = { Paid: 'success', Outstanding: 'warning', Refunded: 'neutral', Cancelled: 'neutral' }
const NO_FILTERS = { search: '', settlementOption: '', status: '', from: '', to: '' }
const MAX_SEARCH_LENGTH = 100

export default function ExtraHoursFinancePage({ token, onSessionExpired }) {
  const [form, setForm] = useState(NO_FILTERS)
  const [filters, setFilters] = useState(NO_FILTERS)
  const [list, setList] = useState({ status: 'loading' })
  const [listVersion, setListVersion] = useState(0)
  const [listStale, setListStale] = useState(false)
  const [selectedId, setSelectedId] = useState(null)
  const [detail, setDetail] = useState({ status: 'idle' })
  const [detailVersion, setDetailVersion] = useState(0)
  const [reason, setReason] = useState('')
  const [notice, setNotice] = useState('')
  const [exporting, setExporting] = useState(false)
  const [exported, setExported] = useState(null) // { tone, message } for the last export

  const rangeError = form.from && form.to && form.from > form.to ? 'The end date must not be before the start date.' : ''
  useEffect(() => {
    let cancelled = false
    listFinanceRecords(token, filters)
      .then((data) => { if (!cancelled) setList({ status: 'loaded', ...data }) })
      .catch((err) => {
        if (cancelled) return
        if (err.status === 401) onSessionExpired(err.message)
        else setList({ status: 'error', message: err.message })
      })
    return () => { cancelled = true }
  }, [token, filters, listVersion, onSessionExpired])

  useEffect(() => {
    if (!selectedId) return undefined
    let cancelled = false
    getFinanceRecord(token, selectedId)
      .then(({ record }) => { if (!cancelled) setDetail({ status: 'loaded', record }) })
      .catch((err) => {
        if (cancelled) return
        if (err.status === 401) onSessionExpired(err.message)
        else setDetail({ status: 'error', message: err.message })
      })
    return () => { cancelled = true }
  }, [token, selectedId, detailVersion, onSessionExpired])

  const apply = (next) => { setExported(null); setList({ status: 'loading' }); setFilters({ ...next, search: next.search.trim() }) }
  const submit = (event) => { event.preventDefault(); if (!rangeError) apply(form) }
  const clear = () => { setForm(NO_FILTERS); apply(NO_FILTERS) }
  const open = (id) => { setNotice(''); setReason(''); setDetail({ status: 'loading' }); setSelectedId(id) }
  const back = () => {
    setSelectedId(null); setDetail({ status: 'idle' }); setNotice('')
    // After a reversal, reload the same search so the list shows the record's new status.
    if (listStale) { setListStale(false); setList({ status: 'loading' }); setListVersion((n) => n + 1) }
  }
  const filtersActive = Object.values(filters).some(Boolean)

  // Req 127: every record matching the applied search and filters (the list's own query), not only the 200 shown.
  const exportCsv = async () => {
    setExporting(true); setExported(null)
    try {
      const { blob, fileName } = await downloadFinanceRecordsCsv(token, filters)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url; link.download = fileName
      document.body.appendChild(link); link.click(); link.remove()
      URL.revokeObjectURL(url)
      setExported({ tone: 'success', message: `Exported ${list.total} record${list.total === 1 ? '' : 's'} to ${fileName}.` })
    } catch (err) {
      if (err.status === 401) onSessionExpired(err.message)
      else setExported({ tone: 'error', message: err.message })
    } finally { setExporting(false) }
  }

  const reverse = async (record) => {
    await reverseFinanceRecord(token, record.request.id, reason.trim()).catch((err) => {
      if (err.status === 401) onSessionExpired(err.message)
      throw err
    })
    setNotice(record.reverseAction === 'refund'
      ? `${money(record.amount)} was refunded to the student's wallet. The extra hours were revoked and the history was kept.`
      : `The deferred charge of ${money(record.amount)} was cancelled and removed from the installment. No wallet credit was made. The extra hours were revoked and the history was kept.`)
    setReason('')
    setDetail({ status: 'loading' })
    setDetailVersion((n) => n + 1)
    setListStale(true) // reloaded when going back to the results
  }

  return <main className="page page-top extra-hours-page"><Card wide className="extra-hours-card">
    <h1>Extra-hours financial records</h1>
    <p className="subtitle">Payments and deferred charges for approved extra-hours requests.</p>

    {selectedId ? <RecordDetails detail={detail} notice={notice} reason={reason} setReason={setReason}
      onBack={back} onRetry={() => { setDetail({ status: 'loading' }); setDetailVersion((n) => n + 1) }} onReverse={reverse} />
      : <>
      <form className="extra-hours-search" role="search" onSubmit={submit}>
        <div className="extra-hours-filters">
          <FormField id="finance-search" label="Search" type="search" maxLength={MAX_SEARCH_LENGTH} value={form.search}
            hint="Student ID, request ID, transaction reference or deferred-charge reference."
            onChange={(e) => setForm({ ...form, search: e.target.value })} />
          <SelectField id="finance-option" label="Settlement option" placeholder="All" value={form.settlementOption}
            options={['Pay Now', 'Next Installment'].map((v) => ({ value: v, label: v }))}
            onChange={(e) => setForm({ ...form, settlementOption: e.target.value })} />
          <SelectField id="finance-status" label="Status" placeholder="All" value={form.status}
            options={['Paid', 'Outstanding', 'Refunded', 'Cancelled'].map((v) => ({ value: v, label: v }))}
            onChange={(e) => setForm({ ...form, status: e.target.value })} />
          <FormField id="finance-from" label="From date" type="date" value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value })} />
          <FormField id="finance-to" label="To date" type="date" value={form.to} error={rangeError} onChange={(e) => setForm({ ...form, to: e.target.value })} />
        </div>
        <div className="extra-hours-actions">
          <Button type="submit" disabled={Boolean(rangeError)} loading={list.status === 'loading'} loadingText="Searching...">Search and filter</Button>
          <Button variant="secondary" onClick={clear}>Clear filters</Button>
        </div>
      </form>
      {list.status === 'loading' && <p role="status">Loading financial records...</p>}
      {list.status === 'error' && <>
        <Alert tone="error">{list.message}</Alert>
        <Button onClick={() => { setList({ status: 'loading' }); setListVersion((n) => n + 1) }}>Try again</Button>
      </>}
      {list.status === 'loaded' && <>
        <p role="status" className="extra-hours-results">
          {list.records.length} record{list.records.length === 1 ? '' : 's'}{filtersActive ? ` ${list.records.length === 1 ? 'matches' : 'match'} the search and filters` : ''}.
          {list.total > list.records.length && ` Showing the newest ${list.records.length} of ${list.total}; narrow the search to see older records.`}
        </p>
        <div className="extra-hours-actions extra-hours-export">
          <Button variant="secondary" size="sm" onClick={exportCsv} disabled={list.total === 0}
            loading={exporting} loadingText="Exporting...">Export CSV</Button>
          <span className="field-hint">{list.total === 0 ? 'There are no records to export.'
            : `Exports all ${list.total} record${list.total === 1 ? '' : 's'}${filtersActive ? ' matching the search and filters' : ''}. Dates are in UTC.`}</span>
        </div>
        {exported && <Alert tone={exported.tone}>{exported.message}</Alert>}
        {list.records.length ? <div className="account-table-wrap" role="region" aria-label="Extra-hours financial records" tabIndex={0}>
          <table className="account-table extra-hours-table">
            <thead><tr><th>Student</th><th>Request</th><th>Amount</th><th>Settlement option</th><th>Reference</th><th>Date</th><th>Status</th><th>Details</th></tr></thead>
            <tbody>{list.records.map((r) => <tr key={r.id}>
              <td data-label="Student">{r.student.fullName}<span className="details-meta">{r.student.studentId ?? 'No student ID'}</span></td>
              <td data-label="Request">{r.request.courses}<span className="details-meta">{r.request.id}</span></td>
              <td data-label="Amount">{money(r.amount)}</td>
              <td data-label="Settlement option">{r.settlementOption}<span className="details-meta">{r.methodLabel}</span></td>
              <td data-label="Reference">{r.reference}<span className="details-meta">{r.referenceType}</span></td>
              <td data-label="Date">{day(r.date)}</td>
              <td data-label="Status"><Badge tone={STATUS_TONE[r.status]}>{r.status}</Badge></td>
              <td data-label="Details"><Button variant="link" aria-label={`View record ${r.reference}`} onClick={() => open(r.id)}>View record</Button></td>
            </tr>)}</tbody>
          </table>
        </div> : <Alert tone="info">{filtersActive ? 'No financial records match the search and filters. Change or clear them to see more.' : 'No extra-hours payments or deferred charges have been recorded yet.'}</Alert>}
      </>}
    </>}
  </Card></main>
}

function RecordDetails({ detail, notice, reason, setReason, onBack, onRetry, onReverse }) {
  const r = detail.record
  return <>
    <Button variant="link" data-back-label="Extra-hours payments" data-current-label="Payment details" onClick={onBack}>Back to results</Button>
    {notice && <Alert tone="success">{notice}</Alert>}
    {detail.status === 'loading' && <p role="status">Loading the financial record...</p>}
    {detail.status === 'error' && <><Alert tone="error">{detail.message}</Alert><Button onClick={onRetry}>Try again</Button></>}
    {detail.status === 'loaded' && <>
      <h2>{r.referenceType}: {r.reference}</h2>
      <dl className="extra-hours-details">
        <dt>Student</dt><dd>{r.student.fullName} · {r.student.studentId ?? 'No student ID'}</dd>
        <dt>Request</dt><dd>{r.request?.id}</dd>
        <dt>Courses</dt><dd>{r.request?.courses.map((c) => `${c.code} — ${c.name} (${c.hours} h)`).join('; ')}</dd>
        <dt>Amount</dt><dd>{money(r.amount)}</dd>
        <dt>Settlement option</dt><dd>{r.settlementOption} · {r.methodLabel}</dd>
        <dt>{r.settlementOption === 'Next Installment' ? 'Deferral date' : 'Payment date'}</dt><dd>{day(r.date)}</dd>
        {r.installment && <><dt>Installment</dt><dd>{r.installment.reference} · due {day(r.installment.dueDate)}{r.installment.paid ? ' · paid' : ''}</dd></>}
        <dt>Status</dt><dd><Badge tone={STATUS_TONE[r.status]}>{r.status}</Badge></dd>
        <dt>Request settlement status</dt><dd>{r.request?.settlementStatus}</dd>
      </dl>
      {r.reversal && <section aria-label="Reversal record">
        <h3>{r.status === 'Refunded' ? 'Refund record' : 'Cancellation record'}</h3>
        <dl className="extra-hours-details">
          <dt>Date</dt><dd>{when(r.reversal.reversedAt)}</dd>
          <dt>Reason</dt><dd>{r.reversal.reason}</dd>
          <dt>By</dt><dd>{r.reversal.by?.fullName ?? '—'}</dd>
          <dt>Wallet credit</dt><dd>{r.reversal.walletCredit ? `${money(r.reversal.walletCredit.amount)} (balance after: ${money(r.reversal.walletCredit.balanceAfter)})` : 'None'}</dd>
        </dl>
      </section>}
      {r.reverseAction ? <section aria-label={r.reverseAction === 'refund' ? 'Refund paid charge' : 'Cancel deferred charge'}>
        <h3>{r.reverseAction === 'refund' ? 'Refund paid charge' : 'Cancel deferred charge'}</h3>
        <p>{r.reverseAction === 'refund'
          ? `The paid ${money(r.amount)} is credited to the student's wallet.`
          : `The unpaid ${money(r.amount)} is removed from the next installment. The student's wallet is not credited.`}
          {' '}The approved extra hours and their schedule additions are revoked. The request and its history are kept.</p>
        <FormField id="finance-reverse-reason" label="Reason" maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)}
          hint="Required. Kept in the request history." />
        <ConfirmAction variant="destructive" disabled={!reason.trim()}
          label={r.reverseAction === 'refund' ? 'Refund to wallet' : 'Cancel deferred charge'}
          title={r.reverseAction === 'refund' ? `Refund ${money(r.amount)} to ${r.student.fullName}'s wallet?` : `Cancel the deferred charge of ${money(r.amount)}?`}
          confirmLabel={r.reverseAction === 'refund' ? 'Confirm refund' : 'Confirm cancellation'} loadingText="Saving..."
          onConfirm={() => onReverse(r)}>
          <p>This cannot be undone.</p>
        </ConfirmAction>
      </section> : r.reverseBlockedReason && !r.reversal && <Alert tone="info">{r.reverseBlockedReason}</Alert>}
      <h3>Request history</h3>
      {r.request?.history.length ? <ol>{r.request.history.map((h, i) => <li key={`${h.at}-${i}`}>
        {when(h.at)} · {h.event}{h.actor && ` · ${h.actor.fullName}`}{h.note && ` · ${h.note}`}
      </li>)}</ol> : <p>No history recorded.</p>}
    </>}
  </>
}
