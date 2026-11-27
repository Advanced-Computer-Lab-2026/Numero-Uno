import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import MandatoryCourseRemovalRequestsPage from './pages/MandatoryCourseRemovalRequestsPage'
import { getMandatoryCourseRemovalFilterOptions, getMandatoryCourseRemovalRequests } from './api/mandatoryCourseRemovalApi'

vi.mock('./api/mandatoryCourseRemovalApi', () => ({
  getMandatoryCourseRemovalFilterOptions: vi.fn(), getMandatoryCourseRemovalRequests: vi.fn(),
  getMandatoryCourseRemovalRequest: vi.fn(), decideMandatoryCourseRemovalRequest: vi.fn(),
}))
afterEach(() => vi.resetAllMocks())

it('loads prerequisite removal requests and applies the user search after the initial fetch', async () => {
  getMandatoryCourseRemovalFilterOptions.mockResolvedValue({ advisors: [], statuses: ['pending'] })
  getMandatoryCourseRemovalRequests.mockResolvedValue({ requests: [] })
  render(<MandatoryCourseRemovalRequestsPage token="test" onSessionExpired={vi.fn()} />)
  await screen.findByText('0 requests')
  expect(screen.getByRole('button', { name: 'Apply filters' })).toBeEnabled()
  await userEvent.type(screen.getByLabelText('Search requests'), '58-1001')
  await userEvent.click(screen.getByRole('button', { name: 'Apply filters' }))
  await waitFor(() => expect(getMandatoryCourseRemovalRequests).toHaveBeenLastCalledWith('test', expect.objectContaining({ search: '58-1001' })))
})

it('reports an expired session from the initial request load', async () => {
  getMandatoryCourseRemovalFilterOptions.mockResolvedValue({ advisors: [], statuses: [] })
  getMandatoryCourseRemovalRequests.mockRejectedValue({ status: 401, message: 'Session expired.' })
  const expired = vi.fn()
  render(<MandatoryCourseRemovalRequestsPage token="expired" onSessionExpired={expired} />)
  await waitFor(() => expect(expired).toHaveBeenCalledWith('Session expired.'))
})
