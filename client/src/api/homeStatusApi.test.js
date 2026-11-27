import { afterEach, expect, it, vi } from 'vitest'

// test/setup.js replaces this module for the app tests; here the real one runs against a fake fetch.
const { getHomeStatus, getTodaysClasses, getUnreadCount, termMoment } = await vi.importActual('./homeStatusApi')

const reply = (routes) => vi.fn(async (url) => {
  const path = new URL(url).pathname.replace(/^\/api/, '') + new URL(url).search
  const data = routes[path]
  if (data === undefined) return { ok: false, status: 500, json: async () => ({ success: false, error: 'Down' }) }
  return { ok: true, status: 200, json: async () => ({ success: true, data }) }
})

afterEach(() => vi.unstubAllGlobals())

const NOW = new Date('2026-11-26T12:00:00Z')
const inDays = (n) => new Date(NOW.getTime() + n * 86400000).toISOString()
const term = (label, fields) => ({ id: label, label, termStart: '2027-02-01', termEnd: '2027-06-30', advisingDeadline: inDays(400), swapDeadline: inDays(400), ...fields })

it("lists an advising student's installment, deadline and pending slot changes, and not the wallet", async () => {
  const fetch = reply({
    '/terms': { terms: [term('Winter 2026/2027', { advisingDeadline: inDays(5) }), term('Old', { advisingDeadline: inDays(-3) })] },
    '/extra-hours': { requests: [{ settlementStatus: 'Awaiting Payment' }],
      nextInstallment: { reference: 'INST-1', dueDate: inDays(20), totalAmountDue: 5200 } },
    '/slot-change-requests/mine': { requests: [{ status: 'Pending' }, { status: 'Approved' }] },
  })
  vi.stubGlobal('fetch', fetch)
  const home = await getHomeStatus('t', 'advising_student', { now: NOW })
  expect(home.upcoming.map((item) => item.text)).toEqual([
    'Advising deadline for Winter 2026/2027: preferences and slot changes close',
    expect.stringMatching(/^Installment INST-1 due: EGP 5,200\.00$/),
  ])
  expect(home.facts).toEqual([{ page: 'slot-change-requests', label: 'Slot-change requests waiting for your advisor', value: '1' }])
  expect(home).not.toHaveProperty('waiting')
  expect(fetch.mock.calls.map(([url]) => url)).not.toContainEqual(expect.stringContaining('/wallet'))
})

it("counts the coordinator's advising students who have not started", async () => {
  vi.stubGlobal('fetch', reply({
    '/terms': { terms: [] },
    '/pending-work': { term: { label: 'Winter 2026/2027' }, students: [
      { studentType: 'Advising Student', workflowStatus: 'Ready for student review' },
      { studentType: 'Advising Student', workflowStatus: 'Not started' },
      { studentType: 'Normal Student', workflowStatus: 'Not started' },
    ] },
  }))
  const home = await getHomeStatus('t', 'coordinator', { now: NOW })
  expect(home.facts).toEqual([{ page: 'pending-work', label: 'Advising students not started', value: '1', detail: 'Winter 2026/2027' }])
})

it("shows the administrator the next term's offerings, even when there are none yet", async () => {
  vi.stubGlobal('fetch', reply({
    '/terms': { terms: [term('Spring 2027', { id: 'spring', termStart: inDays(10).slice(0, 10) }),
      term('Winter 2026/2027', { termStart: '2026-09-01', termEnd: '2027-01-15' })] },
    '/course-offerings?term=spring': { offerings: [] },
  }))
  const home = await getHomeStatus('t', 'administrator', { now: NOW })
  expect(home.upcoming.map((item) => item.text)).toEqual(['Spring 2027 starts'])
  expect(home.facts).toEqual([
    { page: 'course-offerings', label: 'Published offerings', value: '0', detail: 'Spring 2027' },
    { page: 'course-offerings', label: 'Draft offerings', value: '0', detail: 'Spring 2027' },
  ])
  expect(home.term).toEqual({ label: 'Winter 2026/2027', phase: 'Ends 15 Jan', progress: expect.any(Number) })

  vi.stubGlobal('fetch', reply({ '/terms': { terms: [] } }))
  expect(await getHomeStatus('t', 'administrator', { now: NOW })).toEqual({ upcoming: [], facts: [], term: null })
})

it('leaves out a source that fails and keeps the rest', async () => {
  vi.stubGlobal('fetch', reply({ '/swap-requests/mine': { submitted: [{ status: 'Open' }] } }))
  const home = await getHomeStatus('t', 'normal_student', { now: NOW })
  expect(home).toEqual({
    upcoming: [], term: null,
    facts: [{ page: 'swap-requests', label: 'Your swap request', value: 'Open', detail: 'Waiting for another student' }],
  })
})

it('places today in the term: its teaching week, before teaching, after it, or the next term', () => {
  const winter = term('Winter 2026/2027', { termStart: '2026-10-01', termEnd: '2027-01-31', teachingStart: '2026-10-05', teachingEnd: '2027-01-17' })
  const during = termMoment([winter], NOW)
  expect(during).toMatchObject({ label: 'Winter 2026/2027', phase: 'Teaching week 8 of 15' })
  expect(during.progress).toBeGreaterThan(0.4)
  expect(during.progress).toBeLessThan(0.5)
  expect(termMoment([winter], new Date('2026-10-02T12:00:00Z')).phase).toBe('Teaching starts in 3 days')
  expect(termMoment([winter], new Date('2027-01-20T12:00:00Z')).phase).toBe('Teaching has ended · term ends 31 Jan')
  expect(termMoment([term('Spring 2027', { termStart: '2026-12-06' })], NOW)).toEqual({ label: 'Spring 2027', phase: 'Starts in 10 days', progress: null })
  expect(termMoment([], NOW)).toBeNull()
})

const weekly = (slots, term = 'Winter 2026') => reply({ '/schedule-templates/weekly': { term, schedule: { slots } } })
const slot = (day, startTime, courseCode) => ({ day, startTime, endTime: '23:59', courseCode })

it("lists today's classes in time order", async () => {
  vi.stubGlobal('fetch', weekly([slot('Sunday', '11:45', 'B'), slot('Monday', '08:30', 'C'), slot('Sunday', '08:30', 'A')]))
  const sunday = new Date(2026, 10, 22)
  const result = await getTodaysClasses('t', sunday)
  expect(result.today.map((s) => s.courseCode)).toEqual(['A', 'B'])
  expect(result.next).toEqual({ day: 'Monday', slot: expect.objectContaining({ courseCode: 'C' }) })
})

it('finds the next class later in the week, wrapping past Thursday and from Friday', async () => {
  vi.stubGlobal('fetch', weekly([slot('Sunday', '10:00', 'S'), slot('Saturday', '12:00', 'SAT2'), slot('Saturday', '09:00', 'SAT1')]))
  const wednesday = new Date(2026, 10, 25)
  expect((await getTodaysClasses('t', wednesday)).next).toEqual({ day: 'Saturday', slot: expect.objectContaining({ courseCode: 'SAT1' }) })
  const friday = new Date(2026, 10, 27)
  const fromFriday = await getTodaysClasses('t', friday)
  expect(fromFriday.today).toEqual([])
  expect(fromFriday.next.day).toBe('Saturday')
})

it('says when there is no published schedule', async () => {
  vi.stubGlobal('fetch', weekly([], null))
  expect(await getTodaysClasses('t')).toEqual({ hasSchedule: false })
})

it('reads the unread count', async () => {
  vi.stubGlobal('fetch', reply({ '/notifications': { notifications: [], unreadCount: 4 } }))
  expect(await getUnreadCount('t')).toBe(4)
})
