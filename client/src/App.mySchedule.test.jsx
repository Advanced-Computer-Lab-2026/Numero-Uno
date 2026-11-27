import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import MySchedulePage from './pages/MySchedulePage'
import { seedSession, studentUser } from './test/helpers'

const normalStudent = { id: 'n1', fullName: 'Nour Student', email: 'nour@student.guc.edu.eg', role: 'normal_student' }

const response = (data, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => (status < 400 ? { success: true, data } : { success: false, error: data }),
})

const slot = (type, groupNumber, day, startTime, endTime, room) => ({ id: `${type}-${groupNumber}-${day}`, type, groupNumber, day, startTime, endTime, room })
const lecture = slot('lecture', 1, 'Sunday', '08:30', '10:00', 'H13')
const tutorial = slot('tutorial', 1, 'Monday', '10:15', '11:45', 'C7.01')
const mathsLecture = slot('lecture', 1, 'Saturday', '10:15', '11:45', 'H14')

const group = { major: 'CS', semester: 3, studyGroup: 'G1' }
const week = {
  student: { id: 'n1', fullName: 'Nour Student', studentId: '58-9001' },
  status: 'Processed',
  term: 'Winter 2026/2027',
  group,
  canPrint: true,
  schedule: {
    slots: [
      { ...mathsLecture, courseCode: 'MATH 401', courseName: 'Probability and Statistics' },
      { ...lecture, courseCode: 'CSEN 301', courseName: 'Data Structures and Algorithms' },
      { ...tutorial, courseCode: 'CSEN 301', courseName: 'Data Structures and Algorithms' },
    ],
  },
}
const registered = {
  term: 'Winter 2026/2027',
  totalCreditHours: 10,
  courses: [
    { offeringId: 'o1', code: 'CSEN 301', name: 'Data Structures and Algorithms', creditHours: 6, lecture, tutorial, lab: null },
    { offeringId: 'o2', code: 'MATH 401', name: 'Probability and Statistics', creditHours: 4, lecture: mathsLecture, tutorial: null, lab: null },
  ],
}
const swapGroups = [
  {
    id: 'g2',
    term: 'Winter 2026/2027',
    group: { major: 'CS', semester: 3, studyGroup: 'G2' },
    courses: [
      { code: 'CSEN 301', lecture, tutorial: slot('tutorial', 2, 'Monday', '12:00', '13:30', 'C7.02'), lab: null },
      { code: 'MATH 401', lecture: mathsLecture, tutorial: null, lab: null },
    ],
  },
]

// Answers by URL, so the order of the page's requests doesn't matter.
const stubApi = (routes) => {
  const fetchMock = vi.fn(async (url) => {
    const match = Object.entries(routes).find(([path]) => url.endsWith(path))
    return match ? match[1]() : response('Route not found.', 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const openMySchedule = async (user) => {
  render(<App />)
  await user.click(screen.getByRole('button', { name: 'My schedule' }))
  return screen.findByRole('heading', { name: 'My schedule', level: 1 })
}

it('keeps cached content while revalidating a restored schedule without a known invalidation', async () => {
  let revalidating = false
  let finish
  stubApi({
    '/schedule-templates/weekly': () => revalidating ? new Promise(resolve => { finish = resolve }) : response(week),
    '/schedule-templates/registered-courses': () => response(registered),
    '/schedule-templates/eligible-swap-groups': () => response({ eligibleGroups: [] }),
  })
  const props = { user: normalStudent, token: 'token', onSessionExpired: vi.fn() }
  const { rerender } = render(<MySchedulePage {...props} />)
  await screen.findByText(/Winter 2026\/2027 · CS · Semester 3 · Group G1/)
  rerender(<MySchedulePage {...props} active={false} />)
  revalidating = true
  rerender(<MySchedulePage {...props} active />)
  expect(screen.getByText(/Winter 2026\/2027 · CS · Semester 3 · Group G1/)).toBeInTheDocument()
  await act(async () => finish(response({ ...week, group: { ...group, studyGroup: 'G9' } })))
  expect(await screen.findByText(/Winter 2026\/2027 · CS · Semester 3 · Group G9/)).toBeInTheDocument()
})

it('hides an invalidated cached schedule until the fresh response arrives, without fetching hidden pages', async () => {
  let changed = false
  let finish
  const fetchMock = stubApi({
    '/schedule-templates/weekly': () => changed ? new Promise(resolve => { finish = resolve }) : response(week),
    '/schedule-templates/registered-courses': () => response(registered),
    '/schedule-templates/eligible-swap-groups': () => response({ eligibleGroups: [] }),
  })
  const props = { user: normalStudent, token: 'token', onSessionExpired: vi.fn() }
  const { rerender } = render(<MySchedulePage {...props} />)
  await screen.findByText(/Winter 2026\/2027 · CS · Semester 3 · Group G1/)
  const callsBefore = fetchMock.mock.calls.length
  changed = true
  rerender(<MySchedulePage {...props} active={false} refreshVersion={1} />)
  expect(fetchMock).toHaveBeenCalledTimes(callsBefore)
  rerender(<MySchedulePage {...props} active refreshVersion={1} />)
  expect(screen.queryByText(/Winter 2026\/2027 · CS · Semester 3 · Group G1/)).not.toBeInTheDocument()
  await act(async () => finish(response({ ...week, group: { ...group, studyGroup: 'G9' } })))
  expect(await screen.findByText(/Winter 2026\/2027 · CS · Semester 3 · Group G9/)).toBeInTheDocument()
})

describe('Req 31-34, 49: My schedule', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('shows the week as a calendar with each class at its time, with course, kind and room, and the days off', async () => {
    const user = userEvent.setup()
    stubApi({
      '/schedule-templates/weekly': () => response(week),
      '/schedule-templates/registered-courses': () => response(registered),
      '/schedule-templates/eligible-swap-groups': () => response({ eligibleGroups: swapGroups }),
    })
    seedSession({ user: normalStudent })

    await openMySchedule(user)

    expect(await screen.findByText('Winter 2026/2027 · CS · Semester 3 · Group G1 · Processed')).toBeInTheDocument()
    const day = (name) => within(screen.getByRole('group', { name }))
    const sunday = day('Sunday').getByText('Lecture 1 · H13').closest('li')
    expect(sunday).toHaveTextContent('08:30–10:00CSEN 301 Data Structures and AlgorithmsLecture 1 · H13')
    expect(day('Monday').getByText('Tutorial 1 · C7.01').closest('li')).toHaveTextContent(/^10:15–11:45CSEN 301/)
    expect(day('Thursday').getByText('Day off')).toBeInTheDocument()
    // Placed on the calendar: 08:30 is two rows (of 15 minutes) after 08:00, and a 90-minute class spans six rows.
    expect(sunday.style.gridRow).toBe('3 / 9')
    expect(screen.getByRole('button', { name: 'Print or save as PDF' })).toBeInTheDocument()
  })

  it('lists registered courses with the total, and shows the slots of a selected course', async () => {
    const user = userEvent.setup()
    stubApi({
      '/schedule-templates/weekly': () => response(week),
      '/schedule-templates/registered-courses': () => response(registered),
      '/schedule-templates/eligible-swap-groups': () => response({ eligibleGroups: [] }),
    })
    seedSession({ user: normalStudent })

    await openMySchedule(user)
    expect(await screen.findByText('2 courses, 10 credit hours in total.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'View the slots of CSEN 301' }))

    const details = screen.getByRole('region', { name: 'CSEN 301 Data Structures and Algorithms' })
    expect(details).toHaveFocus()
    expect(within(details).getByText('Lecture 1 · Sun 08:30-10:00 · H13')).toBeInTheDocument()
    expect(within(details).getByText('Tutorial 1 · Mon 10:15-11:45 · C7.01')).toBeInTheDocument()
    expect(within(details).getByText('None')).toBeInTheDocument()

    await user.click(within(details).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('region', { name: /CSEN 301/ })).not.toBeInTheDocument()
  })

  it('shows a normal student the groups they could swap into, each with its schedule', async () => {
    const user = userEvent.setup()
    stubApi({
      '/schedule-templates/weekly': () => response(week),
      '/schedule-templates/registered-courses': () => response(registered),
      '/schedule-templates/eligible-swap-groups': () => response({ eligibleGroups: swapGroups }),
    })
    seedSession({ user: normalStudent })

    await openMySchedule(user)

    const swap = await screen.findByRole('region', { name: 'Group G2' })
    expect(within(swap).getByRole('heading', { name: 'CS · Semester 3 · Group G2' })).toBeInTheDocument()
    expect(within(swap).getByRole('row', { name: /CSEN 301 Lecture 1 · Sun 08:30-10:00 · H13 Tutorial 2 · Mon 12:00-13:30 · C7.02/ })).toBeInTheDocument()
  })

  it("tells a student without a group that they don't have a schedule yet, with nothing to print", async () => {
    const user = userEvent.setup()
    stubApi({
      '/schedule-templates/weekly': () => response({ ...week, status: 'No schedule yet', term: null, group: null, schedule: { slots: [] }, canPrint: false }),
      '/schedule-templates/registered-courses': () => response({ term: null, totalCreditHours: 0, courses: [] }),
      '/schedule-templates/eligible-swap-groups': () => response({ eligibleGroups: [] }),
    })
    seedSession({ user: normalStudent })

    await openMySchedule(user)

    expect(await screen.findByText(/You haven't been assigned to a study group yet/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Print or save as PDF' })).not.toBeInTheDocument()
  })

  it("doesn't ask for swap groups for an advising student", async () => {
    const user = userEvent.setup()
    const fetchMock = stubApi({
      '/schedule-templates/weekly': () => response({ ...week, status: 'No schedule yet', term: null, group: null, schedule: { slots: [] }, canPrint: false }),
      '/schedule-templates/registered-courses': () => response({ term: null, totalCreditHours: 0, courses: [] }),
    })
    seedSession({ user: studentUser })

    await openMySchedule(user)

    expect(await screen.findByText(/once your Advisor marks it ready/)).toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([url]) => url.includes('eligible-swap-groups'))).toBe(false)
  })

  it('shows the error and retries', async () => {
    const user = userEvent.setup()
    let fail = true
    stubApi({
      '/schedule-templates/weekly': () => (fail ? response('Something went wrong on our side. Please try again.', 500) : response(week)),
      '/schedule-templates/registered-courses': () => response(registered),
      '/schedule-templates/eligible-swap-groups': () => response({ eligibleGroups: [] }),
    })
    seedSession({ user: normalStudent })

    await openMySchedule(user)
    expect(await screen.findByText('Something went wrong on our side. Please try again.')).toBeInTheDocument()

    fail = false
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('2 courses, 10 credit hours in total.')).toBeInTheDocument()
  })

  it.each([
    ['an administrator', { id: 'a1', fullName: 'Admin', email: 'admin@guc.edu.eg', role: 'administrator' }],
    ['an advisor', { id: 'v1', fullName: 'Advisor', email: 'adv@guc.edu.eg', role: 'advisor' }],
  ])('gives %s no "My schedule" link', (_name, user) => {
    seedSession({ user })
    render(<App />)
    expect(screen.queryByRole('button', { name: 'My schedule' })).not.toBeInTheDocument()
  })
})
