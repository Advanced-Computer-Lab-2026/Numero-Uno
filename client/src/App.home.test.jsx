import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import App from './App'
import { getHomeStatus, getTodaysClasses, getUnreadCount } from './api/homeStatusApi'
import { seedSession, studentUser } from './test/helpers'

// The first screen after login: the role explained, "Needs your attention" with live figures, the "Start here"
// cards in the menu's sections, and the bell's unread count. test/setup.js replaces homeStatusApi; these tests
// give it answers.

const coordinator = { id: 'c1', fullName: 'Cara Coordinator', email: 'cara@guc.edu.eg', role: 'coordinator' }
const administrator = { id: 'a1', fullName: 'Mona Admin', email: 'mona@guc.edu.eg', role: 'administrator' }

const shortcuts = () => within(screen.getByRole('region', { name: 'Start here' }))
const attention = () => within(screen.getByRole('region', { name: 'Needs your attention' }))
const never = () => new Promise(() => {})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.mocked(getHomeStatus).mockImplementation(never)
  vi.mocked(getUnreadCount).mockImplementation(never)
  vi.mocked(getTodaysClasses).mockImplementation(never)
  vi.mocked(getTodaysClasses).mockClear()
})

it("explains the role and offers that role's most-used pages in the menu's sections", () => {
  seedSession({ user: coordinator })
  render(<App />)

  expect(screen.getByText(/You review advisors' schedules and decide on the students' requests/)).toBeInTheDocument()
  const sections = shortcuts().getAllByRole('group')
  expect(sections.map((section) => [
    section.querySelector('.home-group-label').textContent,
    [...section.querySelectorAll('.home-shortcut-title')].map((title) => title.textContent),
  ])).toEqual([
    ['Schedule', ['Advising schedule draft', 'Extra hours & reopening']],
    ['Academics', ['Graduation plans', 'Academic records']],
    ['Advising', ['Pending work', 'Mandatory-course removals']],
    ['Extra hours & payments', ['Extra-hours requests', 'Extra-hours payments']],
  ])
  expect(shortcuts().getByRole('button', { name: /Extra-hours payments.*refund or cancel/ })).toBeInTheDocument()
  expect(attention().getByRole('status')).toHaveTextContent('Checking for anything waiting for you')
})

it('only offers pages the role can open', () => {
  seedSession({ user: studentUser }) // an advising student
  render(<App />)
  expect(shortcuts().getByRole('button', { name: /^My wallet/ })).toBeInTheDocument()
  expect(shortcuts().queryByRole('button', { name: /Account management|Extra-hours payments/ })).not.toBeInTheDocument()
})

it('lists what is waiting, shows live figures on the cards and the unread count on the bell', async () => {
  vi.mocked(getUnreadCount).mockResolvedValue(3)
  vi.mocked(getHomeStatus).mockResolvedValue({
    wallet: { text: 'EGP 1,200.00 balance' },
    'extra-hours': { text: '1 approved request to pay', needsAction: true },
  })
  seedSession({ user: studentUser })
  render(<App />)

  expect(await attention().findByRole('button', { name: /3 unread notifications/ })).toBeInTheDocument()
  expect(attention().getByRole('button', { name: /1 approved request to pay.*Extra-hours requests/ })).toBeInTheDocument()
  expect(shortcuts().getByRole('button', { name: /^My wallet.*EGP 1,200\.00 balance/ })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Notifications, 3 unread' })).toHaveTextContent('3')
  expect(vi.mocked(getHomeStatus)).toHaveBeenCalledWith(expect.any(String), 'advising_student')
})

it('says so when nothing is waiting', async () => {
  vi.mocked(getUnreadCount).mockResolvedValue(0)
  vi.mocked(getHomeStatus).mockResolvedValue({ 'extra-hours': { text: 'No requests waiting' } })
  seedSession({ user: coordinator })
  render(<App />)

  expect(await attention().findByText("You're all caught up. Nothing is waiting for you.")).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Notifications' })).toBeInTheDocument()
})

it("shows a student today's classes, or when the next one is", async () => {
  vi.mocked(getTodaysClasses).mockResolvedValue({ hasSchedule: true, term: 'Winter 2026', next: null, today: [
    { day: 'Sunday', startTime: '08:30', endTime: '10:00', courseCode: 'CSEN 401', courseName: 'Computer Programming Lab', type: 'lecture', groupNumber: 1, room: 'H12' },
  ] })
  seedSession({ user: studentUser })
  const { unmount } = render(<App />)
  const todayPanel = within(screen.getByRole('region', { name: "Today's classes" }))
  expect(await todayPanel.findByText('08:30–10:00')).toBeInTheDocument()
  expect(todayPanel.getByText('Lecture 1 · H12')).toBeInTheDocument()
  unmount()

  vi.mocked(getTodaysClasses).mockResolvedValue({ hasSchedule: true, today: [],
    next: { day: 'Monday', slot: { courseCode: 'CSEN 403', startTime: '10:00' } } })
  render(<App />)
  await waitFor(() => expect(screen.getByRole('region', { name: "Today's classes" }))
    .toHaveTextContent(/No classes today\. Next: CSEN 403 on Monday at 10:00\./))
})

it("doesn't show today's classes to staff", () => {
  seedSession({ user: coordinator })
  render(<App />)
  expect(screen.queryByRole('region', { name: "Today's classes" })).not.toBeInTheDocument()
  expect(vi.mocked(getTodaysClasses)).not.toHaveBeenCalled()
})

it('opens the page when a card or a waiting item is chosen', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({
    ok: true, status: 200, json: async () => ({ success: true, data: { requests: [], advisors: [] } }),
  })))
  vi.mocked(getHomeStatus).mockResolvedValue({ 'extra-hours': { text: '2 requests waiting for your decision', needsAction: true } })
  seedSession({ user: coordinator })
  render(<App />)

  await userEvent.click(await attention().findByRole('button', { name: /2 requests waiting/ }))
  expect(await screen.findByRole('heading', { name: 'Extra-hours requests', level: 1 })).toBeInTheDocument()
  expect(window.location.hash).toBe('#/extra-hours')
  expect(screen.queryByRole('region', { name: 'Start here' })).not.toBeInTheDocument()
})

it('groups the sidebar links into labelled sections and leaves out empty ones', () => {
  seedSession({ user: studentUser })
  const { unmount } = render(<App />)
  const nav = within(screen.getByRole('navigation', { name: 'Main' }))
  const payments = within(nav.getByRole('group', { name: 'Extra hours & payments' }))
  expect(payments.getByRole('button', { name: 'My wallet' })).toBeInTheDocument()
  expect(payments.getByRole('button', { name: 'Extra-hours requests' })).toBeInTheDocument()
  expect(within(nav.getByRole('group', { name: 'Schedule' })).getByRole('button', { name: 'My schedule' })).toBeInTheDocument()
  expect(nav.queryByRole('group', { name: 'Administration' })).not.toBeInTheDocument()

  unmount()
  seedSession({ user: administrator })
  render(<App />)
  const adminNav = within(screen.getByRole('navigation', { name: 'Main' }))
  expect(adminNav.queryByRole('group', { name: 'Academics' })).not.toBeInTheDocument()
  expect(within(adminNav.getByRole('group', { name: 'Administration' })).getByRole('button', { name: 'Account management' })).toBeInTheDocument()
})
