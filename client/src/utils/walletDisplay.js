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

export const formatTransactionDate = (isoString) => {
  const date = new Date(isoString)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

// The table shows the day and the time on separate lines.
export const formatTransactionDay = (isoString) => {
  const date = new Date(isoString)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(undefined, { dateStyle: 'medium' })
}

export const formatTransactionTime = (isoString) => {
  const date = new Date(isoString)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleTimeString(undefined, { timeStyle: 'short' })
}
