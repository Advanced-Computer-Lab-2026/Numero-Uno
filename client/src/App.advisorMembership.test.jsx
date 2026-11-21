import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import App from './App'
import { seedSession } from './test/helpers'

const advisor = { id: 'a1', fullName: 'Dr. Advisor', email: 'advisor@guc.edu.eg', isActive: true, isAdvisorInSystem: false }
const response = (data, status = 200) => ({ ok: status < 400, status, json: async () => status < 400 ? { success: true, data } : { success: false, error: data } })

function mockApi(fail = false) {
  vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
    const path = new URL(url).pathname
    if (path.endsWith('/advisors/lookup')) return response({ advisor })
    if (options.method === 'POST') return fail
      ? response('The notification email could not be sent. Advisor membership was restored. Check email settings and retry.', 503)
      : response({ advisor: { ...advisor, isAdvisorInSystem: true, emailNotification: { mode: 'preview' } } })
    if (options.method === 'DELETE') return response({ advisor: { ...advisor, emailNotification: { mode: 'preview' } } })
    return response({ advisors: [] })
  }))
}

async function openPage(user) {
  seedSession({ user: { id: 'coord', fullName: 'Coordinator', email: 'coordinator@guc.edu.eg', role: 'coordinator' } })
  render(<App />)
  await user.click(screen.getByRole('button', { name: 'Advisor management' }))
  await user.type(screen.getByLabelText('Advisor GUC email'), advisor.email)
  await user.click(screen.getByRole('button', { name: 'Find advisor' }))
  await screen.findByRole('button', { name: 'Add to advising system' })
}

afterEach(() => vi.unstubAllGlobals())

it('identifies development email previews on both addition and removal', async () => {
  const user = userEvent.setup()
  mockApi()
  await openPage(user)
  await user.click(screen.getByRole('button', { name: 'Add to advising system' }))
  expect(await screen.findByText(/was added.*no inbox email was delivered/)).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: /^Remove / }))
  await user.click(screen.getByRole('button', { name: 'Remove advisor' }))
  expect(await screen.findByText(/was removed.*no inbox email was delivered/)).toBeInTheDocument()
})

it('shows the retry explanation when SMTP fails without claiming success', async () => {
  const user = userEvent.setup()
  mockApi(true)
  await openPage(user)
  await user.click(screen.getByRole('button', { name: 'Add to advising system' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Advisor membership was restored.')
  expect(screen.getByRole('button', { name: 'Add to advising system' })).toBeEnabled()
  expect(screen.queryByRole('button', { name: /^Remove / })).not.toBeInTheDocument()
})
