import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PolicySandboxPage from './PolicySandboxPage'

const course = (id, semester) => ({
  id, code: `CSEN ${id}`, name: `Course ${id}`, creditHours: 10, type: 'core', semester, seasons: ['Winter', 'Spring'], prerequisites: [],
})

// Now is Winter 2026/2027; courses are placed from Spring on. Four 10-hour courses in the curriculum.
const student = (id, fullName, currentSemester, statuses, extra = {}) => ({
  id, fullName, studentId: `60-${id}`, major: 'CS', currentSemester,
  normalAllowance: 24, onProbation: false, approvedLimit: null, creditLimit: 24, statuses, ...extra,
})
const sandbox = {
  currentTerm: { season: 'Winter', academicYear: '2026/2027' },
  electivesRequired: 0,
  maxCreditHours: 34,
  curricula: { CS: [course('a', 9), course('b', 9), course('c', 9), course('d', 10)] },
  students: [
    // Semester 9 with three courses left: 24 hours fit two by Spring, so late today; +6 makes them on time.
    student('s1', 'Celine Helped', 9, { d: 'completed' }),
    // Semester 8 with four left: two a term on 24 hours, on time today; -6 (18 hours) makes them late.
    student('s2', 'Amal Steady', 8, {}),
    { ...student('s3', 'Dina Unknown', null, {}), major: null, normalAllowance: null, creditLimit: null },
  ],
}

const ok = (data) => ({ ok: true, status: 200, json: async () => ({ success: true, data }) })

function stubApi() {
  const fetchMock = vi.fn(async (url) => {
    if (url.endsWith('/policy-sandbox')) return ok(sandbox)
    return { ok: false, status: 404, json: async () => ({ success: false, error: 'Not found' }) }
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

afterEach(() => {
  vi.unstubAllGlobals()
  window.localStorage.clear()
  window.sessionStorage.clear()
})

const skipTour = () => window.localStorage.setItem('guided-tour:policy-sandbox:c1', 'seen')
const coordinator = { id: 'c1', role: 'coordinator' }
const stat = (label) => screen.getByText(label).closest('.ps-stat')
const group = (name) => screen.getByRole('region', { name: new RegExp(`^${name}`) })

describe('Policy Sandbox page', { timeout: 15000 }, () => {
  it('compares today with a changed allowance and lists who changes group', async () => {
    const fetchMock = stubApi()
    skipTour()
    const user = userEvent.setup()
    render(<PolicySandboxPage user={coordinator} token="t" />)

    const slider = await screen.findByRole('slider', { name: /Change to the credit-hour allowance/ })
    // With no change both sides are equal.
    expect(within(stat('On time today')).getByText('1')).toBeInTheDocument()
    expect(within(stat('On time with the change')).getByText('No difference')).toBeInTheDocument()

    fireEvent.change(slider, { target: { value: '6' } })
    expect(screen.getByText('+6 hours')).toBeInTheDocument()
    expect(within(stat('On time with the change')).getByText('2')).toBeInTheDocument()
    expect(within(stat('On time with the change')).getByText('+1 student')).toBeInTheDocument()
    const up = group('Now on time')
    expect(within(up).getByText('Celine Helped')).toBeInTheDocument()
    expect(within(up).getByText('Spring 2026/2027')).toBeInTheDocument()

    // Lowering: Amal falls behind.
    await user.click(screen.getByRole('button', { name: 'Reset' }))
    for (let step = 0; step < 6; step += 1) await user.click(screen.getByRole('button', { name: 'Lower by 1 hour' }))
    expect(screen.getByText('-6 hours')).toBeInTheDocument()
    expect(within(group('Now late')).getByText('Amal Steady')).toBeInTheDocument()
    expect(within(stat('On time with the change')).getByText('-1 student')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Lower by 1 hour' })).toBeDisabled()

    // Students that cannot be counted are listed apart.
    expect(screen.getByText('1 student cannot be counted')).toBeInTheDocument()
    expect(screen.getByText(/Dina Unknown/)).toBeInTheDocument()
    // Only reads.
    expect(fetchMock.mock.calls.every(([, options = {}]) => !options.method || options.method === 'GET')).toBe(true)
  })

  it('opens a student who changes group in the Time Machine', async () => {
    stubApi()
    skipTour()
    const user = userEvent.setup()
    render(<PolicySandboxPage user={coordinator} token="t" />)

    fireEvent.change(await screen.findByRole('slider'), { target: { value: '6' } })
    await user.click(screen.getByRole('button', { name: 'Open Celine Helped in the Time Machine' }))
    expect(window.location.hash).toBe('#/graduation-time-machine')
    expect(window.sessionStorage.getItem('time-machine:open-student')).toBe('s1')
  })

  it('starts its tour on the first visit', async () => {
    stubApi()
    const user = userEvent.setup()
    render(<PolicySandboxPage user={coordinator} token="t" />)

    expect(await screen.findByRole('dialog', { name: 'Move the rule' })).toBeInTheDocument()
    expect(screen.getByText('Step 1 of 4')).toBeInTheDocument()
    for (const title of ['Today and with the change', 'Who changes group', 'What this leaves out']) {
      await user.click(screen.getByRole('button', { name: 'Next' }))
      expect(await screen.findByRole('dialog', { name: title })).toBeInTheDocument()
    }
  })
})
