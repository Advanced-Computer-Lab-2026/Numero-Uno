import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import AdvisingStudentSearch from './AdvisingStudentSearch'

afterEach(() => vi.unstubAllGlobals())

it('searches while typing after two characters and allows selecting a result', async () => {
  const student = { id: 's1', fullName: 'Mazen Adel', studentId: '58-1001', email: 'mazen.adel@student.guc.edu.eg' }
  const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ success: true, data: { students: [student] } }) }))
  vi.stubGlobal('fetch', fetchMock)
  const onSelect = vi.fn()
  render(<AdvisingStudentSearch token="token" onSelect={onSelect} onSessionExpired={vi.fn()} />)
  const user = userEvent.setup()
  await user.type(screen.getByRole('searchbox'), 'M')
  expect(fetchMock).not.toHaveBeenCalled()
  await user.type(screen.getByRole('searchbox'), 'azen')
  await user.click(await screen.findByRole('button', { name: 'Select Mazen Adel (58-1001)' }))
  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(fetchMock.mock.calls[0][0]).toContain('search=Mazen')
  expect(onSelect).toHaveBeenLastCalledWith(student)
})

it('an explicit search cancels the pending automatic search', async () => {
  const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ success: true, data: { students: [] } }) }))
  vi.stubGlobal('fetch', fetchMock)
  render(<AdvisingStudentSearch token="token" onSelect={vi.fn()} onSessionExpired={vi.fn()} />)
  const user = userEvent.setup()
  await user.type(screen.getByRole('searchbox'), 'zz')
  await user.click(screen.getByRole('button', { name: 'Search' }))
  await screen.findByText('No active advising students match your search.')
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
})
