import { Fragment, useState } from 'react'
import { getExtraHoursReceipt, downloadExtraHoursReceiptPdf } from '../api/extraHoursApi'
import Alert from './ui/Alert'
import Badge from './ui/Badge'
import Button from './ui/Button'

// Req 94: the Advising Student's paid receipt or deferred-payment confirmation for one extra-hours
// request, with a PDF download. A deferral has its own title, status and "not a payment receipt"
// notice. It never shows a payment method or transaction reference, so it cannot read as a paid receipt.

const money = (n) => `EGP ${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2 })}`
const day = (value) => (value ? new Date(value).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '—')
const STATUS_TONE = { Paid: 'success', Outstanding: 'warning', Refunded: 'neutral', Cancelled: 'neutral' }
const STATUS_LABEL = { Outstanding: 'Outstanding · not paid' }

function fields(receipt) {
  if (receipt.kind === 'deferred_payment_confirmation') {
    return [
      ['Related installment', receipt.installment?.reference ?? 'Not linked'],
      ['Installment due date', day(receipt.installment?.dueDate)],
      ['Amount due', money(receipt.amountDue)],
      ...(receipt.amountDue !== receipt.deferredAmount ? [['Deferred amount', money(receipt.deferredAmount)]] : []),
      ['Confirmation date', day(receipt.confirmationDate)],
      ['Confirmation reference', receipt.confirmationReference],
      ...(receipt.reversedAt ? [['Cancelled on', day(receipt.reversedAt)]] : []),
    ]
  }
  return [
    ['Payment method', receipt.paymentMethod],
    ['Transaction reference', receipt.transactionReference],
    ['Amount paid', money(receipt.amountPaid)],
    ['Payment date', day(receipt.paidAt)],
    ...(receipt.reversedAt ? [['Refunded on', day(receipt.reversedAt)]] : []),
  ]
}

export default function ExtraHoursReceipt({ token, requestId, deferred, onSessionExpired }) {
  const [receipt, setReceipt] = useState(null)
  const [loading, setLoading] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [error, setError] = useState('')
  const noun = deferred ? 'deferred-payment confirmation' : 'receipt'

  const fail = (err, fallback) => {
    if (err?.status === 401) onSessionExpired?.(err.message)
    else setError(err?.message || fallback)
  }
  const view = async () => {
    setLoading(true); setError('')
    try { setReceipt((await getExtraHoursReceipt(token, requestId)).receipt) }
    catch (err) { fail(err, `Could not load the ${noun}.`) }
    finally { setLoading(false) }
  }
  const download = async () => {
    setDownloading(true); setError('')
    try {
      const blob = await downloadExtraHoursReceiptPdf(token, requestId)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `${deferred ? 'deferred-payment-confirmation' : 'payment-receipt'}-${requestId}.pdf`
      link.click()
      URL.revokeObjectURL(url)
    } catch (err) { fail(err, `Could not download the ${noun}.`) }
    finally { setDownloading(false) }
  }

  return <div className="extra-hours-receipt">
    <div className="extra-hours-actions">
      {!receipt && <Button variant="secondary" loading={loading} loadingText="Loading..." onClick={view}>
        {deferred ? 'View deferred-payment confirmation' : 'View receipt'}</Button>}
      <Button variant="secondary" loading={downloading} loadingText="Preparing PDF..." onClick={download}>
        {deferred ? 'Download confirmation (PDF)' : 'Download receipt (PDF)'}</Button>
    </div>
    {error && <Alert tone="error">{error}</Alert>}
    {receipt && <article className="extra-hours-receipt-document" aria-labelledby="extra-hours-receipt-title">
      <header>
        <h4 id="extra-hours-receipt-title">{receipt.title}</h4>
        <Badge tone={STATUS_TONE[receipt.status]}>{STATUS_LABEL[receipt.status] ?? receipt.status}</Badge>
      </header>
      {receipt.notice && <Alert tone={receipt.kind === 'deferred_payment_confirmation' ? 'warning' : 'info'}>{receipt.notice}</Alert>}
      <dl className="extra-hours-details">
        <dt>Student</dt><dd>{receipt.student.fullName} · {receipt.student.studentId ?? 'No student ID'}</dd>
        <dt>Extra-hours request</dt><dd>{receipt.request}</dd>
        {fields(receipt).map(([label, value]) => <Fragment key={label}><dt>{label}</dt><dd>{value}</dd></Fragment>)}
        <dt>Courses</dt><dd>{receipt.courses.map((c) => `${c.code} — ${c.name} (${c.hours} h)`).join('; ')}</dd>
      </dl>
    </article>}
  </div>
}
