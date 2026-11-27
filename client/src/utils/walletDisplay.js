import { formatDate, formatDateTime, formatTime } from './formatDate'
// How the wallet page (Req 89) words amounts, transaction types and what each transaction relates to.

export const formatMoney = (amount, currency = 'EGP') => {
  const value = Number(amount)
  if (!Number.isFinite(value)) return ''
  return `${currency} ${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

const TRANSACTION_TYPES = {
  refund_credit: { label: 'Refund credit', tone: 'success', sign: '+' },
  payment_debit: { label: 'Payment debit', tone: 'error', sign: '−' },
}

export const transactionType = (type) => TRANSACTION_TYPES[type] ?? { label: type, tone: 'neutral', sign: '' }

const REFERENCE_LABELS = {
  extra_hours_request: 'Extra-hours request',
  payment: 'Payment',
}

export const referenceLabel = (reference) =>
  reference ? `${REFERENCE_LABELS[reference.kind] ?? reference.kind} ${reference.id}` : '—'

export const formatTransactionDate = (isoString) => formatDateTime(isoString)

// The table shows the day and the time on separate lines.
export const formatTransactionDay = (isoString) => formatDate(isoString)

export const formatTransactionTime = (isoString) => formatTime(isoString)
