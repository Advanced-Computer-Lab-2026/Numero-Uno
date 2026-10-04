import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { advisorUser, seedSession, studentUser } from './test/helpers'
import { formatDay } from './utils/termDisplay'

const adminUser = {
  id: 'u3',
  fullName: 'Mona Admin',
  email: 'mona@guc.edu.eg',
  role: 'administrator',
}

const winter = {
  id: 't1',
  season: 'Winter',
  academicYear: '2026/2027',
  label: 'Winter 2026/2027',
  termStart: '2026-09-20',
  termEnd: '2027-01-31',
  teachingStart: '2026-09-27',
  teachingEnd: '2027-01-14',
  advisingDeadline: '2026-09-25T21:59:00.000Z',
  swapDeadline: '2026-10-08T21:59:00.000Z',
  createdAt: '2026-10-04T10:00:00.000Z',
  updatedAt: '2026-10-04T10:00:00.000Z',
}

const spring = {
  ...winter,
  id: 't2',
  season: 'Spring',
  label: 'Spring 2026/2027',
  termStart: '2027-02-01',
  termEnd: '2027-06-30',
  teachingStart: '2027-02-07',
  teachingEnd: '2027-05-27',
  advisingDeadline: '2027-02-04T21:59:00.000Z',
  swapDeadline: '2027-02-18T21:59:00.000Z',
}

const jsonResponse = (body, status = 200) => ({ ok: status < 400, status, json: async () => body })
const listResponse = (terms) => jsonResponse({ success: true, data: { terms } })
const createdResponse = (term) => jsonResponse({ success: true, data: { term } }, 201)

function mockFetch(...responses) {
  const fetchMock = vi.fn()
  responses.forEach((r) => fetchMock.mockImplementationOnce(() => r))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const inMain = () => within(screen.getByRole('main'))
const openTerms = () => userEvent.click(screen.getByRole('button', { name: 'Academic terms' }))

// Signs in as an administrator, opens the terms page, waits for the list (`listed` is what the mocked list
// request returns), then opens the New term form.
async function openNewTermForm(fetchMock, listed = []) {
  seedSession({ user: adminUser })
  render(<App />)
  await openTerms()
  if (listed.length === 0) await inMain().findByText(/No academic terms yet/)
  else await inMain().findByRole('heading', { name: listed[0].label })
  await userEvent.click(inMain().getByRole('button', { name: 'New term' }))
  return fetchMock
}

const VALID_DATES = {
  'Term start': '2026-09-20',
  'Term end': '2027-01-31',
  'Teaching start': '2026-09-27',
  'Teaching end': '2027-01-14',
  'Advising deadline': '2026-09-25T23:59',
  'Swap deadline': '2026-10-08T23:59',
}

// jsdom has no date picker, so date fields are set directly; everything else is typed or chosen.
async function fillForm({ season = 'Winter', academicYear = '2026/2027', ...dates } = {}) {
  await userEvent.selectOptions(screen.getByLabelText('Season'), season)
  await userEvent.type(screen.getByLabelText('Academic year'), academicYear)
  Object.entries({ ...VALID_DATES, ...dates }).forEach(([label, value]) => {
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
  })
}

const submit = () => userEvent.click(screen.getByRole('button', { name: 'Create term' }))

afterEach(() => vi.unstubAllGlobals())

describe('academic terms page (Req 16)', () => {
  it.each([
    ['an advisor', advisorUser],
    ['a student', studentUser],
  ])('does not offer the Academic terms link to %s', (_name, user) => {
    seedSession({ user })
    render(<App />)

    expect(screen.queryByRole('button', { name: 'Academic terms' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Notifications' })).toBeInTheDocument()
  })

  it('lists the terms newest first with their dates, using the token', async () => {
    const fetchMock = mockFetch(listResponse([spring, winter]))
    const token = seedSession({ user: adminUser })
    render(<App />)
    await openTerms()

    expect(await inMain().findByRole('heading', { name: 'Spring 2026/2027' })).toBeInTheDocument()
    const headings = inMain().getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    expect(headings).toEqual(['Spring 2026/2027', 'Winter 2026/2027'])
    expect(inMain().getByText(formatDay('2026-09-20'))).toBeInTheDocument()
    expect(inMain().getAllByText('Advising deadline')).toHaveLength(2)

    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toMatch(/\/terms$/)
    expect(options.headers.Authorization).toBe(`Bearer ${token}`)
  })

  it('shows a loading state, then an info message when there are no terms yet', async () => {
    let resolve
    mockFetch(new Promise((r) => (resolve = r)))
    seedSession({ user: adminUser })
    render(<App />)
    await openTerms()

    expect(screen.getByText('Loading academic terms...')).toBeInTheDocument()
    resolve(listResponse([]))
    expect(await inMain().findByText(/No academic terms yet/)).toBeInTheDocument()
    expect(screen.queryByText('Loading academic terms...')).not.toBeInTheDocument()
  })

  it('shows an error with Try again, and recovers on retry', async () => {
    mockFetch(
      jsonResponse({ success: false, error: 'Something went wrong on our side. Please try again.' }, 500),
      listResponse([winter]),
    )
    seedSession({ user: adminUser })
    render(<App />)
    await openTerms()

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong on our side')
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await inMain().findByRole('heading', { name: 'Winter 2026/2027' })).toBeInTheDocument()
  })

  it('creates a term: sends the dates, then shows the term in the list with a focused success message', async () => {
    const fetchMock = await openNewTermForm(mockFetch(listResponse([]), createdResponse(winter)))
    expect(screen.getByRole('heading', { name: 'New academic term' })).toHaveFocus()

    await fillForm()
    await submit()

    const notice = await inMain().findByText('Winter 2026/2027 was created.')
    expect(notice).toHaveFocus()
    expect(inMain().getByRole('heading', { name: 'Winter 2026/2027' })).toBeInTheDocument()
    expect(inMain().queryByText(/No academic terms yet/)).not.toBeInTheDocument()

    const [url, options] = fetchMock.mock.calls[1]
    expect(url).toMatch(/\/terms$/)
    expect(options.method).toBe('POST')
    // Calendar days are sent as typed; deadlines are the exact moment in the admin's own time zone.
    expect(JSON.parse(options.body)).toEqual({
      season: 'Winter',
      academicYear: '2026/2027',
      termStart: '2026-09-20',
      termEnd: '2027-01-31',
      teachingStart: '2026-09-27',
      teachingEnd: '2027-01-14',
      advisingDeadline: new Date('2026-09-25T23:59').toISOString(),
      swapDeadline: new Date('2026-10-08T23:59').toISOString(),
    })
  })

  it('adds the new term in date order among the existing ones', async () => {
    await openNewTermForm(mockFetch(listResponse([winter]), createdResponse(spring)), [winter])

    await fillForm({
      season: 'Spring',
      'Term start': '2027-02-01',
      'Term end': '2027-06-30',
      'Teaching start': '2027-02-07',
      'Teaching end': '2027-05-27',
      'Advising deadline': '2027-02-04T23:59',
      'Swap deadline': '2027-02-18T23:59',
    })
    await submit()

    await inMain().findByText('Spring 2026/2027 was created.')
    const headings = inMain().getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    expect(headings).toEqual(['Spring 2026/2027', 'Winter 2026/2027'])
  })

  it('explains every missing field next to it, focuses the first one, and sends nothing', async () => {
    const fetchMock = await openNewTermForm(mockFetch(listResponse([])))

    await submit()

    expect(screen.getByText('Choose a season.')).toBeInTheDocument()
    expect(screen.getByText('Enter the academic year, e.g. 2026/2027.')).toBeInTheDocument()
    expect(screen.getByText('Enter the term start date.')).toBeInTheDocument()
    expect(screen.getByText('Enter the swap deadline.')).toBeInTheDocument()
    expect(screen.getByLabelText('Season')).toHaveFocus()
    expect(screen.getByLabelText('Term end')).toHaveAttribute('aria-invalid', 'true')
    expect(fetchMock).toHaveBeenCalledTimes(1) // only the list
  })

  it('rejects an academic year that is not two consecutive years', async () => {
    const fetchMock = await openNewTermForm(mockFetch(listResponse([])))

    await fillForm({ academicYear: '2026/2028' })
    await submit()

    expect(screen.getByText('Use two consecutive years, e.g. 2026/2027.')).toBeInTheDocument()
    expect(screen.getByLabelText('Academic year')).toHaveFocus()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['teaching ends after the term', { 'Teaching end': '2027-02-05' }, 'Teaching end', 'Teaching end must be on or before term end.'],
    ['the term ends before it starts', { 'Term end': '2026-09-01' }, 'Term end', 'Term end must be after term start.'],
    [
      'the swap deadline is after teaching ends',
      { 'Swap deadline': '2027-01-20T10:00' },
      'Swap deadline',
      'Swap deadline must be on or before teaching end.',
    ],
  ])('catches it before sending when %s', async (_name, dates, label, message) => {
    const fetchMock = await openNewTermForm(mockFetch(listResponse([])))

    await fillForm(dates)
    await submit()

    expect(screen.getByText(message)).toBeInTheDocument()
    expect(screen.getByLabelText(label)).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByLabelText(label)).toHaveFocus()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('clears a field\'s error as soon as it is edited', async () => {
    await openNewTermForm(mockFetch(listResponse([])))
    await submit()
    expect(screen.getByText('Enter the academic year, e.g. 2026/2027.')).toBeInTheDocument()

    await userEvent.type(screen.getByLabelText('Academic year'), '2')

    expect(screen.queryByText('Enter the academic year, e.g. 2026/2027.')).not.toBeInTheDocument()
    expect(screen.getByText('Choose a season.')).toBeInTheDocument() // other fields keep theirs
  })

  it('shows the server\'s reason (e.g. the term already exists) and keeps what was typed', async () => {
    await openNewTermForm(
      mockFetch(listResponse([]), jsonResponse({ success: false, error: 'Winter 2026/2027 already exists.' }, 409)),
    )

    await fillForm()
    await submit()

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Winter 2026/2027 already exists.')
    expect(alert).toHaveFocus()
    expect(screen.getByRole('heading', { name: 'New academic term' })).toBeInTheDocument()
    expect(screen.getByLabelText('Academic year')).toHaveValue('2026/2027')
    expect(screen.getByRole('button', { name: 'Create term' })).toBeEnabled()
  })

  it('Cancel goes back to the list without creating anything', async () => {
    const fetchMock = await openNewTermForm(mockFetch(listResponse([winter])), [winter])
    await userEvent.type(screen.getByLabelText('Academic year'), '2027/2028')

    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(screen.getByRole('heading', { name: 'Academic terms' })).toHaveFocus()
    expect(inMain().getByRole('heading', { name: 'Winter 2026/2027' })).toBeInTheDocument()
    expect(inMain().queryByText(/was created/)).not.toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('logs out with a notice when the session has expired by the time the form is sent', async () => {
    await openNewTermForm(
      mockFetch(listResponse([]), jsonResponse({ success: false, error: 'Your session has expired. Please log in again.' }, 401)),
    )

    await fillForm()
    await submit()

    const notice = await screen.findByText('Your session has expired. Please log in again.')
    expect(notice).toHaveClass('message-warning')
    expect(screen.getByRole('button', { name: 'Log in' })).toBeInTheDocument()
  })
})
