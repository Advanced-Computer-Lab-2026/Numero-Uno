import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import PendingWorkPage from './PendingWorkPage'
import { getPendingWork } from '../api/pendingWorkApi'

vi.mock('../api/pendingWorkApi', () => ({ getPendingWork: vi.fn() }))

const advisor = { id: 'a1', fullName: 'Dr. Salma', email: 'salma@guc.edu.eg' }
const students = [
  {
    id: 's1', studentId: '61-0001', fullName: 'Nour Normal', studentType: 'Normal Student', advisor: null,
    workflowStatus: 'Swap request open', blockingStep: 'Waiting for another student to complete the swap before the swap deadline.',
    waitingOn: 'Another student', group: 'G2',
    requests: [{ id: 'w1', type: 'Group swap', status: 'Open', waitingOn: 'Another student', submittedAt: '2026-11-01T10:00:00Z', summary: 'Wants to move from group G2.' }],
  },
  {
    id: 's2', studentId: '61-0002', fullName: 'Adam Advising', studentType: 'Advising Student', advisor,
    workflowStatus: 'Extra hours pending approval', blockingStep: 'Approve or reject the extra-hours request.',
    waitingOn: 'Coordinator',
    requests: [{ id: 'e1', type: 'Extra hours', status: 'Pending', waitingOn: 'Coordinator', submittedAt: '2026-11-02T10:00:00Z', summary: '4 extra credit hour(s) (CSEN 501) awaiting the Coordinator\'s decision.' }],
  },
  {
    id: 's3', studentId: '61-0003', fullName: 'Pia Processed', studentType: 'Advising Student', advisor,
    workflowStatus: 'Processed', blockingStep: null, waitingOn: null, requests: [],
  },
]
const data = {
  term: { id: 't1', label: 'Winter 2026/2027' },
  terms: [{ id: 't2', label: 'Spring 2026/2027' }, { id: 't1', label: 'Winter 2026/2027' }],
  generatedAt: '2026-11-22T10:00:00Z',
  students,
}

beforeEach(() => {
  vi.mocked(getPendingWork).mockResolvedValue(data)
})
afterEach(() => {
  vi.mocked(getPendingWork).mockReset()
})

const renderPage = (props = {}) => render(<PendingWorkPage token="t" onSessionExpired={vi.fn()} {...props} />)

it('shows the summary and groups students by type by default', async () => {
  renderPage()
  expect(await screen.findByRole('heading', { name: /Advising Student/ })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: /Normal Student/ })).toBeInTheDocument()
  const summary = screen.getByLabelText('Summary for Winter 2026/2027')
  expect(within(summary).getByText('Requests awaiting action').nextSibling).toHaveTextContent('2')
  expect(within(summary).getByText('Waiting on the Coordinator').nextSibling).toHaveTextContent('1')
  expect(within(summary).getByText('Blocked students').nextSibling).toHaveTextContent('2')
  expect(screen.getByText('Approve or reject the extra-hours request.')).toBeInTheDocument()
  expect(screen.getByText('Nothing blocking')).toBeInTheDocument()
})

it('groups by Advisor, with students without one last', async () => {
  renderPage()
  await screen.findByRole('heading', { name: /Advising Student/ })
  await userEvent.selectOptions(screen.getByLabelText('Group by'), 'advisor')
  const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
  expect(headings[0]).toMatch(/^Dr\. Salma/)
  expect(headings[1]).toMatch(/^No Advisor/)
})

it('groups the requests awaiting action by request type', async () => {
  renderPage()
  await screen.findByRole('heading', { name: /Advising Student/ })
  await userEvent.selectOptions(screen.getByLabelText('Group by'), 'requestType')
  expect(screen.getByRole('heading', { name: /Extra hours/ })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: /Group swap/ })).toBeInTheDocument()
  expect(screen.queryByText('Pia Processed')).not.toBeInTheDocument()
})

it('filters by who it is waiting on and by search', async () => {
  renderPage()
  await screen.findByRole('heading', { name: /Advising Student/ })
  await userEvent.selectOptions(screen.getByLabelText('Waiting on'), 'Coordinator')
  expect(screen.getByText('1 of 3 students match.')).toBeInTheDocument()
  await userEvent.selectOptions(screen.getByLabelText('Waiting on'), '')
  await userEvent.type(screen.getByLabelText('Search'), '61-0003')
  expect(screen.getByText('1 of 3 students match.')).toBeInTheDocument()
  expect(screen.getByText('Pia Processed')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
  expect(screen.getByText('3 students in Winter 2026/2027.')).toBeInTheDocument()
})

it('loads another term when one is chosen', async () => {
  renderPage()
  await screen.findByRole('heading', { name: /Advising Student/ })
  await userEvent.selectOptions(screen.getByLabelText('Academic term'), 't2')
  expect(getPendingWork).toHaveBeenLastCalledWith('t', 't2')
})

it('offers no way to edit a status', async () => {
  renderPage()
  await screen.findByRole('heading', { name: /Advising Student/ })
  const buttons = screen.getAllByRole('button').map((b) => b.textContent)
  expect(buttons).toEqual(['Refresh'])
})

it('shows an error with Try again, and logs out on 401', async () => {
  vi.mocked(getPendingWork).mockRejectedValueOnce(Object.assign(new Error('Server down'), { status: 500 }))
  renderPage()
  expect(await screen.findByText('Server down')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByRole('heading', { name: /Advising Student/ })).toBeInTheDocument()

  const onSessionExpired = vi.fn()
  vi.mocked(getPendingWork).mockRejectedValueOnce(Object.assign(new Error('Session expired'), { status: 401 }))
  renderPage({ onSessionExpired })
  await vi.waitFor(() => expect(onSessionExpired).toHaveBeenCalledWith('Session expired'))
})

it('explains when no term exists', async () => {
  vi.mocked(getPendingWork).mockResolvedValue({ term: null, terms: [], students: [] })
  renderPage()
  expect(await screen.findByText(/No academic term exists yet/)).toBeInTheDocument()
})

it('shows where students stand, who they wait on and the requests by type as ranked bars', async () => {
  renderPage()
  await screen.findByRole('heading', { name: /Advising Student/ })
  expect(screen.getByRole('list', { name: /Processed: 1/ })).toBeInTheDocument()
  expect(screen.getByRole('list', { name: /Coordinator: 1/ })).toBeInTheDocument()
  expect(screen.getByRole('list', { name: 'Extra hours: 1, Group swap: 1' })).toBeInTheDocument()
})

it('shows 3 students of each group first and the rest on "Show more"', async () => {
  const many = Array.from({ length: 13 }, (_, i) => ({
    ...students[2], id: `m${i}`, studentId: `61-1${String(i).padStart(3, '0')}`, fullName: `Student ${i + 1}`,
  }))
  vi.mocked(getPendingWork).mockResolvedValue({ ...data, students: many })
  renderPage()
  const group = await screen.findByRole('region', { name: /Advising Student/ })
  expect(within(group).getAllByRole('row')).toHaveLength(4) // header + 3
  await userEvent.click(within(group).getByRole('button', { name: 'Show more (10 more)' }))
  expect(within(group).getAllByRole('row')).toHaveLength(14)
  await userEvent.click(within(group).getByRole('button', { name: 'Show fewer' }))
  expect(within(group).getAllByRole('row')).toHaveLength(4)
})
