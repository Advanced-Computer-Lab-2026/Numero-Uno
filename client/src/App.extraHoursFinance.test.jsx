import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import App from './App'
import { seedSession, studentUser, advisorUser } from './test/helpers'

// Req 97-102: extra-hours financial records.
const coordinator = { ...advisorUser, role: 'coordinator' }
const administrator = { ...advisorUser, role: 'administrator' }
const response = (data, status = 200) => ({ ok: status < 400, status, json: async () => status < 400 ? { success: true, data } : { success: false, error: data } })
const paid = { id: 'charge-1', student: { id: 's1', fullName: 'Alice Student', studentId: '58-1001' }, request: { id: 'req-1', courses: 'CSEN 202' },
  amount: 1000, settlementOption: 'Pay Now', method: 'Wallet', methodLabel: 'Wallet', referenceType: 'Transaction reference', reference: 'PAY-111',
  date: '2026-11-01T10:00:00Z', status: 'Paid', reversedAt: null, installment: null }
const deferred = { ...paid, id: 'charge-2', student: { id: 's2', fullName: 'Bob Student', studentId: '58-1002' }, request: { id: 'req-2', courses: 'CSEN 301' },
  amount: 1600, settlementOption: 'Next Installment', method: 'Next Installment', methodLabel: 'Next university installment',
  referenceType: 'Deferred-charge reference', reference: 'DEF-222', status: 'Outstanding', installment: { reference: 'INST-1', dueDate: '2027-01-01', paid: false } }
const page = (records, total = records.length) => response({ records, total, limit: 200 })
const history = [{ event: 'Submitted', at: '2026-10-01T10:00:00Z', actor: { fullName: 'Dr Advisor' } }, { event: 'Paid', at: '2026-11-01T10:00:00Z', note: 'PAY-111' }]
const detailOf = (record, extra = {}) => response({ record: { ...record, request: { id: record.request.id, courses: [{ code: 'CSEN 202', name: 'Programming', hours: 1 }],
  decision: 'Approved', settlementStatus: record.status === 'Paid' ? 'Paid' : 'Deferred to Next Installment', history },
  reversal: null, reverseAction: record.status === 'Paid' ? 'refund' : 'cancel', reverseBlockedReason: null, ...extra } })
const mock = (...responses) => { const f = vi.fn(); responses.forEach((r) => f.mockResolvedValueOnce(r)); vi.stubGlobal('fetch', f); return f }
const query = (f, i) => Object.fromEntries(new URL(f.mock.calls[i][0]).searchParams)
async function openPage(user, ...responses) {
  seedSession({ user }); const f = mock(...responses); render(<App />)
  await userEvent.click(screen.getByRole('button', { name: 'Extra-hours payments' }))
  return f
}
afterEach(() => vi.unstubAllGlobals())

it.each(['advisor', 'advising_student', 'normal_student'])('does not offer the finance page to %s', (role) => {
  seedSession({ user: { ...studentUser, role } }); render(<App />)
  expect(screen.queryByRole('button', { name: 'Extra-hours payments' })).not.toBeInTheDocument()
})

it.each([['Coordinator', coordinator], ['Administrator', administrator]])('Req 98 lists every field of each record for the %s', async (_label, user) => {
  await openPage(user, page([paid, deferred]))
  const table = await screen.findByRole('region', { name: 'Extra-hours financial records' })
  const [, first, second] = within(table).getAllByRole('row')
  for (const text of ['Alice Student', '58-1001', 'req-1', 'EGP 1,000.00', 'Pay Now', 'PAY-111', 'Transaction reference', 'Paid']) expect(first).toHaveTextContent(text)
  for (const text of ['Next Installment', 'DEF-222', 'Deferred-charge reference', 'Outstanding']) expect(second).toHaveTextContent(text)
  expect(screen.getByText('2 records.')).toBeInTheDocument()
})

it('Req 99 & 100 sends search and combined filters, explains no matches, and clears them', async () => {
  const f = await openPage(coordinator, page([paid, deferred]), page([]), page([paid, deferred]))
  await screen.findByRole('region', { name: 'Extra-hours financial records' })
  await userEvent.type(screen.getByLabelText('Search'), '  DEF-222  ')
  await userEvent.selectOptions(screen.getByLabelText('Settlement option'), 'Next Installment')
  await userEvent.selectOptions(screen.getByLabelText('Status'), 'Outstanding')
  await userEvent.type(screen.getByLabelText('From date'), '2026-11-01')
  await userEvent.type(screen.getByLabelText('To date'), '2026-11-30')
  await userEvent.click(screen.getByRole('button', { name: 'Search and filter' }))
  expect(await screen.findByText(/No financial records match the search and filters/)).toBeInTheDocument()
  const sent = query(f, 1)
  expect(sent).toMatchObject({ search: 'DEF-222', settlementOption: 'Next Installment', status: 'Outstanding' })
  expect(new Date(sent.from).getTime()).toBe(new Date('2026-11-01T00:00:00').getTime())
  expect(new Date(sent.to).getTime()).toBe(new Date('2026-11-30T23:59:59.999').getTime())
  await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
  expect(await screen.findByText('2 records.')).toBeInTheDocument()
  expect(query(f, 2)).toEqual({})
  expect(screen.getByLabelText('Search')).toHaveValue('')
})

it('Req 100 refuses an end date before the start date without searching', async () => {
  const f = await openPage(coordinator, page([paid]))
  await screen.findByText('1 record.')
  await userEvent.type(screen.getByLabelText('From date'), '2026-11-10')
  await userEvent.type(screen.getByLabelText('To date'), '2026-11-01')
  expect(screen.getByText('The end date must not be before the start date.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Search and filter' })).toBeDisabled()
  expect(f).toHaveBeenCalledTimes(1)
})

it('Req 101 opens a record from the filtered results and returns to the same results', async () => {
  const f = await openPage(administrator, page([paid, deferred]), page([deferred]), detailOf(deferred))
  await screen.findByText('2 records.')
  await userEvent.selectOptions(screen.getByLabelText('Status'), 'Outstanding')
  await userEvent.click(screen.getByRole('button', { name: 'Search and filter' }))
  await userEvent.click(await screen.findByRole('button', { name: 'View record DEF-222' }))
  expect(await screen.findByRole('heading', { name: 'Deferred-charge reference: DEF-222' })).toBeInTheDocument()
  expect(f.mock.calls[2][0]).toMatch(/\/extra-hours-finance\/records\/charge-2$/)
  expect(screen.getByText(/INST-1 · due/)).toBeInTheDocument()
  expect(screen.getByText(/Submitted · Dr Advisor/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Back to results' }))
  // Same results and filters, without another request.
  expect(screen.getByText('1 record matches the search and filters.')).toBeInTheDocument()
  expect(screen.getByLabelText('Status')).toHaveValue('Outstanding')
  expect(f).toHaveBeenCalledTimes(3)
})

it('Req 102 refunds a paid charge after a reason and confirmation, then shows the kept refund record', async () => {
  const refunded = { ...paid, status: 'Refunded', reversedAt: '2026-11-21T10:00:00Z' }
  const f = await openPage(coordinator, page([paid]), detailOf(paid), response({ request: 'req-1', reversed: true }),
    detailOf(refunded, { reverseAction: null, reverseBlockedReason: 'This charge was already refunded.',
      reversal: { reversedAt: '2026-11-21T10:00:00Z', reason: 'Course cancelled.', by: { fullName: 'Adam Advisor' }, walletCredit: { amount: 1000, balanceAfter: 1000 } } }),
    page([refunded]))
  await userEvent.click(await screen.findByRole('button', { name: 'View record PAY-111' }))
  const section = await screen.findByRole('region', { name: 'Refund paid charge' })
  expect(section).toHaveTextContent("credited to the student's wallet")
  expect(within(section).getByRole('button', { name: 'Refund to wallet' })).toBeDisabled()
  await userEvent.type(within(section).getByLabelText('Reason'), 'Course cancelled.')
  await userEvent.click(within(section).getByRole('button', { name: 'Refund to wallet' }))
  await userEvent.click(screen.getByRole('button', { name: 'Confirm refund' }))
  expect(await screen.findByText(/EGP 1,000.00 was refunded to the student's wallet/)).toBeInTheDocument()
  expect(f.mock.calls[2][0]).toMatch(/\/extra-hours-finance\/req-1\/reverse$/)
  expect(JSON.parse(f.mock.calls[2][1].body)).toEqual({ reason: 'Course cancelled.' })
  const record = await screen.findByRole('region', { name: 'Reversal record' })
  expect(record).toHaveTextContent('Course cancelled.')
  expect(record).toHaveTextContent('EGP 1,000.00 (balance after: EGP 1,000.00)')
  expect(screen.queryByRole('button', { name: 'Refund to wallet' })).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Back to results' }))
  const table = await screen.findByRole('region', { name: 'Extra-hours financial records' })
  expect(within(table).getByText('Refunded')).toBeInTheDocument()
  expect(f).toHaveBeenCalledTimes(5)
})

it('Req 102 cancels an unpaid deferred charge and says no wallet credit is made', async () => {
  await openPage(administrator, page([deferred]), detailOf(deferred), response({ request: 'req-2', reversed: true }),
    detailOf({ ...deferred, status: 'Cancelled' }, { reverseAction: null, reversal: { reversedAt: '2026-11-21T10:00:00Z', reason: 'Withdrawn.', by: null, walletCredit: null } }))
  await userEvent.click(await screen.findByRole('button', { name: 'View record DEF-222' }))
  const section = await screen.findByRole('region', { name: 'Cancel deferred charge' })
  expect(section).toHaveTextContent("The student's wallet is not credited.")
  await userEvent.type(within(section).getByLabelText('Reason'), 'Withdrawn.')
  await userEvent.click(within(section).getByRole('button', { name: 'Cancel deferred charge' }))
  await userEvent.click(screen.getByRole('button', { name: 'Confirm cancellation' }))
  expect(await screen.findByText(/No wallet credit was made/)).toBeInTheDocument()
  expect(await screen.findByRole('region', { name: 'Reversal record' })).toHaveTextContent('None')
})

it('Req 102 shows the server refusal inside the confirmation and why a record cannot be reversed', async () => {
  await openPage(coordinator, page([paid, deferred]), detailOf(paid), response('This request has no eligible unreversed financial charge.', 409))
  await userEvent.click(await screen.findByRole('button', { name: 'View record PAY-111' }))
  await userEvent.type(await screen.findByLabelText('Reason'), 'Again.')
  await userEvent.click(screen.getByRole('button', { name: 'Refund to wallet' }))
  await userEvent.click(screen.getByRole('button', { name: 'Confirm refund' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('This request has no eligible unreversed financial charge.')
})

it('Req 102 explains a blocked reversal instead of offering it', async () => {
  await openPage(coordinator, page([deferred]), detailOf(deferred, { reverseAction: null,
    reverseBlockedReason: 'The installment carrying this charge has already been paid, so it is no longer an unpaid deferred charge.' }))
  await userEvent.click(await screen.findByRole('button', { name: 'View record DEF-222' }))
  expect(await screen.findByText(/already been paid/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Cancel deferred charge' })).not.toBeInTheDocument()
})

it('shows a load error with a retry', async () => {
  await openPage(coordinator, response('Search temporarily unavailable.', 503), page([paid]))
  expect(await screen.findByRole('alert')).toHaveTextContent('Search temporarily unavailable.')
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByText('1 record.')).toBeInTheDocument()
})

it('Req 97 shows the student their own payment and deferred-charge history with option and status', async () => {
  seedSession({ user: studentUser })
  mock(response({ requests: [], advisors: [], paymentHistory: [
    { ...deferred, student: undefined },
    { ...paid, student: undefined, status: 'Refunded', reversedAt: '2026-11-20T10:00:00Z' },
  ] }))
  render(<App />)
  await userEvent.click(screen.getByRole('button', { name: 'Extra-hours requests' }))
  const section = await screen.findByRole('region', { name: 'My payment and deferred-charge history' })
  const [, first, second] = within(section).getAllByRole('row')
  for (const text of ['CSEN 301', 'EGP 1,600.00', 'Next Installment', 'INST-1', 'DEF-222', 'Outstanding']) expect(first).toHaveTextContent(text)
  for (const text of ['CSEN 202', 'Pay Now', 'PAY-111', 'Transaction reference', 'Refunded']) expect(second).toHaveTextContent(text)
})

it('Req 97 tells a student with no records that the history is empty', async () => {
  seedSession({ user: studentUser })
  mock(response({ requests: [], advisors: [], paymentHistory: [] }))
  render(<App />)
  await userEvent.click(screen.getByRole('button', { name: 'Extra-hours requests' }))
  expect(await screen.findByText('You have no extra-hours payments or deferred charges yet.')).toBeInTheDocument()
})

// Req 127: export the filtered records.
const csvResponse = (fileName = 'extra-hours-financial-records-2026-11-21.csv') => ({ ok: true, status: 200,
  headers: { get: (name) => (name === 'Content-Disposition' ? `attachment; filename="${fileName}"` : null) },
  blob: async () => new Blob(['﻿Student ID\r\n'], { type: 'text/csv' }) })
function captureDownload() {
  URL.createObjectURL = vi.fn(() => 'blob:csv'); URL.revokeObjectURL = vi.fn()
  return vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
}

it('Req 127 exports all records when no filters are active', async () => {
  const f = await openPage(coordinator, page([paid, deferred], 250), csvResponse())
  await screen.findByRole('region', { name: 'Extra-hours financial records' })
  expect(screen.getByText('Exports all 250 records. Dates are in UTC.')).toBeInTheDocument()
  const click = captureDownload()
  await userEvent.click(screen.getByRole('button', { name: 'Export CSV' }))
  expect(await screen.findByText('Exported 250 records to extra-hours-financial-records-2026-11-21.csv.')).toHaveClass('message-success')
  expect(f.mock.calls[1][0]).toMatch(/\/extra-hours-finance\/records\/export$/)
  expect(f.mock.calls[1][1].headers.Authorization).toMatch(/^Bearer /)
  expect(click.mock.instances[0].download).toBe('extra-hours-financial-records-2026-11-21.csv')
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:csv')
  click.mockRestore()
})

it('Req 127 exports with the applied search and filters, not unsubmitted edits', async () => {
  const f = await openPage(administrator, page([paid, deferred]), page([deferred]), csvResponse())
  await screen.findByText('2 records.')
  await userEvent.type(screen.getByLabelText('Search'), 'DEF-222')
  await userEvent.selectOptions(screen.getByLabelText('Status'), 'Outstanding')
  await userEvent.type(screen.getByLabelText('From date'), '2026-11-01')
  await userEvent.click(screen.getByRole('button', { name: 'Search and filter' }))
  await screen.findByText('1 record matches the search and filters.')
  expect(screen.getByText('Exports all 1 record matching the search and filters. Dates are in UTC.')).toBeInTheDocument()
  // A change that was not applied yet must not leak into the export.
  await userEvent.selectOptions(screen.getByLabelText('Settlement option'), 'Pay Now')
  const click = captureDownload()
  await userEvent.click(screen.getByRole('button', { name: 'Export CSV' }))
  await screen.findByText(/Exported 1 record to/)
  const sent = query(f, 2)
  expect(f.mock.calls[2][0]).toMatch(/\/records\/export\?/)
  expect(sent).toMatchObject({ search: 'DEF-222', status: 'Outstanding' })
  expect(sent).not.toHaveProperty('settlementOption')
  expect(new Date(sent.from).getTime()).toBe(new Date('2026-11-01T00:00:00').getTime())
  click.mockRestore()
})

it('Req 127 disables export when nothing matches', async () => {
  const f = await openPage(coordinator, page([]))
  await screen.findByText('0 records.')
  expect(screen.getByRole('button', { name: 'Export CSV' })).toBeDisabled()
  expect(screen.getByText('There are no records to export.')).toBeInTheDocument()
  expect(f).toHaveBeenCalledTimes(1)
})

it('Req 127 shows a server error from the export and keeps the list', async () => {
  await openPage(coordinator, page([paid]), response('Only the Coordinator or Administrator may view extra-hours financial records.', 403))
  await screen.findByText('1 record.')
  await userEvent.click(screen.getByRole('button', { name: 'Export CSV' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Only the Coordinator or Administrator')
  expect(screen.getByRole('region', { name: 'Extra-hours financial records' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Export CSV' })).toBeEnabled()
})

it('Req 127 shows the export as in progress and blocks a second click', async () => {
  let finish
  seedSession({ user: coordinator })
  const f = vi.fn().mockResolvedValueOnce(page([paid])).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
  vi.stubGlobal('fetch', f)
  render(<App />)
  await userEvent.click(screen.getByRole('button', { name: 'Extra-hours payments' }))
  await screen.findByText('1 record.')
  const click = captureDownload()
  await userEvent.click(screen.getByRole('button', { name: 'Export CSV' }))
  expect(screen.getByRole('button', { name: 'Exporting...' })).toBeDisabled()
  finish(csvResponse())
  expect(await screen.findByText(/Exported 1 record to/)).toBeInTheDocument()
  expect(f).toHaveBeenCalledTimes(2)
  click.mockRestore()
})
