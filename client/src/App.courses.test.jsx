import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { advisorUser, seedSession, studentUser } from './test/helpers'

const adminUser = {
  id: 'u3',
  fullName: 'Mona Admin',
  email: 'mona@guc.edu.eg',
  role: 'administrator',
}

const course = (overrides) => ({
  faculty: 'MET',
  type: 'core',
  seasons: ['Winter'],
  prerequisites: [],
  createdAt: '2026-10-04T10:00:00.000Z',
  updatedAt: '2026-10-04T10:00:00.000Z',
  ...overrides,
})

const intro = course({
  id: 'c1',
  code: 'CSEN 102',
  name: 'Introduction to Computer Science',
  creditHours: 6,
  majors: [
    { major: 'CS', semester: 1 },
    { major: 'DMET', semester: 1 },
  ],
})

const programming = course({
  id: 'c2',
  code: 'CSEN 202',
  name: 'Introduction to Computer Programming',
  creditHours: 6,
  majors: [
    { major: 'CS', semester: 2 },
    { major: 'DMET', semester: 2 },
  ],
  seasons: ['Spring'],
  prerequisites: [{ id: 'c1', code: 'CSEN 102', name: 'Introduction to Computer Science' }],
})

const maths = course({
  id: 'c3',
  code: 'MATH 103',
  name: 'Maths',
  creditHours: 8,
  majors: [
    { major: 'CS', semester: 1 },
    { major: 'DMET', semester: 1 },
  ],
})

const graphics = course({
  id: 'c4',
  code: 'DMET 502',
  name: 'Computer Graphics',
  creditHours: 6,
  majors: [
    { major: 'CS', semester: 7 },
    { major: 'DMET', semester: 5 },
  ],
  prerequisites: [{ id: 'c2', code: 'CSEN 202', name: 'Introduction to Computer Programming' }],
})

const jsonResponse = (body, status = 200) => ({ ok: status < 400, status, json: async () => body })
const listResponse = (courses) => jsonResponse({ success: true, data: { courses } })
const createdResponse = (created) => jsonResponse({ success: true, data: { course: created } }, 201)

function mockFetch(...responses) {
  const fetchMock = vi.fn()
  responses.forEach((r) => fetchMock.mockImplementationOnce(() => r))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const inMain = () => within(screen.getByRole('main'))
const openCatalogue = () => userEvent.click(screen.getByRole('button', { name: 'Course catalogue' }))

// Signs in as an administrator, opens the catalogue (its list answered by the first mocked response), waits for
// it, then opens the New course form.
async function openNewCourseForm(fetchMock) {
  seedSession({ user: adminUser })
  render(<App />)
  await openCatalogue()
  await userEvent.click(await inMain().findByRole('button', { name: 'New course' }))
  return fetchMock
}

// Types or picks every field; majors map a major to its recommended semester.
async function fillForm({
  code = 'CSEN 301',
  name = 'Data Structures and Algorithms',
  creditHours = '6',
  type = 'core',
  majors = { CS: '3', DMET: '3' },
  seasons = ['Winter'],
} = {}) {
  if (code) await userEvent.type(screen.getByLabelText('Course code'), code)
  if (name) await userEvent.type(screen.getByLabelText('Course name'), name)
  if (creditHours) await userEvent.type(screen.getByLabelText('Credit hours'), creditHours)
  if (type) await userEvent.selectOptions(screen.getByLabelText('Course type'), type)
  for (const [major, semester] of Object.entries(majors)) {
    await userEvent.click(screen.getByLabelText(major))
    if (semester) await userEvent.type(screen.getByLabelText(`Recommended semester for ${major}`), semester)
  }
  for (const season of seasons) await userEvent.click(screen.getByLabelText(season))
}

const submit = () => userEvent.click(screen.getByRole('button', { name: 'Add course' }))

afterEach(() => vi.unstubAllGlobals())

describe('course catalogue page (Req 18)', () => {
  it.each([
    ['an advisor', advisorUser],
    ['a student', studentUser],
  ])('does not offer the Course catalogue link to %s', (_name, user) => {
    seedSession({ user })
    render(<App />)

    expect(screen.queryByRole('button', { name: 'Course catalogue' })).not.toBeInTheDocument()
  })

  it('shows how many courses the catalogue has, using the token', async () => {
    const fetchMock = mockFetch(listResponse([intro, programming, maths]))
    const token = seedSession({ user: adminUser })
    render(<App />)
    await openCatalogue()

    expect(await inMain().findByText('The catalogue has 3 courses.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Course catalogue' })).toHaveFocus()

    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toMatch(/\/courses$/)
    expect(options.headers.Authorization).toBe(`Bearer ${token}`)
  })

  it('shows a loading state, then says when the catalogue is empty', async () => {
    let resolve
    mockFetch(new Promise((r) => (resolve = r)))
    seedSession({ user: adminUser })
    render(<App />)
    await openCatalogue()

    expect(screen.getByText('Loading the catalogue...')).toBeInTheDocument()
    expect(inMain().queryByRole('button', { name: 'New course' })).not.toBeInTheDocument()
    resolve(listResponse([]))
    expect(await inMain().findByText(/The catalogue has no courses yet/)).toBeInTheDocument()
  })

  it('shows an error with Try again, and recovers on retry', async () => {
    mockFetch(
      jsonResponse({ success: false, error: 'Something went wrong on our side. Please try again.' }, 500),
      listResponse([intro]),
    )
    seedSession({ user: adminUser })
    render(<App />)
    await openCatalogue()

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong on our side')
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await inMain().findByText('The catalogue has 1 course.')).toBeInTheDocument()
  })

  it('adds a course: sends the normalized details, then shows a focused success message and the new count', async () => {
    const fetchMock = await openNewCourseForm(mockFetch(listResponse([intro, programming]), createdResponse(graphics)))
    expect(screen.getByRole('heading', { name: 'New course' })).toHaveFocus()

    await fillForm({ code: 'dmet502', name: 'Computer Graphics', majors: { DMET: '5', CS: '7' } })
    await userEvent.click(screen.getByLabelText('CSEN 202 — Introduction to Computer Programming'))
    await submit()

    const notice = await inMain().findByText('DMET 502 Computer Graphics was added to the catalogue.')
    expect(notice).toHaveFocus()
    expect(inMain().getByText('The catalogue has 3 courses.')).toBeInTheDocument()

    const [url, options] = fetchMock.mock.calls[1]
    expect(url).toMatch(/\/courses$/)
    expect(options.method).toBe('POST')
    expect(JSON.parse(options.body)).toEqual({
      code: 'DMET 502',
      name: 'Computer Graphics',
      creditHours: 6,
      type: 'core',
      majors: [
        { major: 'CS', semester: 7 },
        { major: 'DMET', semester: 5 },
      ],
      seasons: ['Winter'],
      prerequisites: ['c2'],
    })
  })

  it('sends every chosen season in order, and no prerequisites when none are picked', async () => {
    const fetchMock = await openNewCourseForm(
      mockFetch(
        listResponse([intro]),
        createdResponse(
          course({
            id: 'c9',
            code: 'CSEN 911',
            name: 'Elective I',
            creditHours: 6,
            type: 'elective',
            majors: [{ major: 'CS', semester: 9 }],
            seasons: ['Winter', 'Spring'],
          }),
        ),
      ),
    )

    await fillForm({ code: 'CSEN 911', name: 'Elective I', type: 'elective', majors: { CS: '9' }, seasons: ['Spring', 'Winter'] })
    await submit()

    await inMain().findByText(/was added to the catalogue/)
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toMatchObject({
      type: 'elective',
      majors: [{ major: 'CS', semester: 9 }],
      seasons: ['Winter', 'Spring'],
      prerequisites: [],
    })
  })

  it('keeps a major\'s semester field disabled until the major is ticked', async () => {
    await openNewCourseForm(mockFetch(listResponse([intro])))

    expect(screen.getByLabelText('Recommended semester for DMET')).toBeDisabled()
    await userEvent.click(screen.getByLabelText('DMET'))
    expect(screen.getByLabelText('Recommended semester for DMET')).toBeEnabled()
  })

  it('narrows the prerequisite list by code or name and says what is selected', async () => {
    const fetchMock = await openNewCourseForm(mockFetch(listResponse([intro, programming, maths])))
    const search = screen.getByLabelText('Search courses')

    expect(screen.getByText('None selected.')).toBeInTheDocument()
    await userEvent.type(search, 'program')
    expect(screen.getByLabelText('CSEN 202 — Introduction to Computer Programming')).toBeInTheDocument()
    expect(screen.queryByLabelText('MATH 103 — Maths')).not.toBeInTheDocument()

    await userEvent.click(screen.getByLabelText('CSEN 202 — Introduction to Computer Programming'))
    expect(screen.getByText('Selected: CSEN 202')).toBeInTheDocument()

    await userEvent.clear(search)
    await userEvent.type(search, 'math 1{Enter}') // Enter in the search box must not submit the form
    expect(screen.getByLabelText('MATH 103 — Maths')).toBeInTheDocument()
    expect(screen.queryByText('Enter the course code, e.g. CSEN 102.')).not.toBeInTheDocument()

    await userEvent.clear(search)
    await userEvent.type(search, 'zzz')
    expect(screen.getByText('No courses match "zzz".')).toBeInTheDocument()
    expect(screen.getByText('Selected: CSEN 202')).toBeInTheDocument() // filtering keeps the selection
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('says there is nothing to pick when the catalogue is empty', async () => {
    await openNewCourseForm(mockFetch(listResponse([])))

    expect(screen.getByText('The catalogue has no courses yet, so there is nothing to pick.')).toBeInTheDocument()
  })

  it('explains every missing field next to it, focuses the first one, and sends nothing', async () => {
    const fetchMock = await openNewCourseForm(mockFetch(listResponse([intro])))

    await submit()

    expect(screen.getByText('Enter the course code, e.g. CSEN 102.')).toBeInTheDocument()
    expect(screen.getByText('Enter the course name.')).toBeInTheDocument()
    expect(screen.getByText('Enter the credit hours.')).toBeInTheDocument()
    expect(screen.getByText('Choose a course type.')).toBeInTheDocument()
    expect(screen.getByText('Choose at least one major.')).toBeInTheDocument()
    expect(screen.getByText('Choose at least one offering season.')).toBeInTheDocument()
    expect(screen.getByLabelText('Course code')).toHaveFocus()
    expect(screen.getByRole('group', { name: 'Offering seasons' })).toHaveAccessibleDescription(
      /Choose at least one offering season\./,
    )
    expect(fetchMock).toHaveBeenCalledTimes(1) // only the list
  })

  it('asks for the semester of a ticked major and focuses it', async () => {
    const fetchMock = await openNewCourseForm(mockFetch(listResponse([intro])))

    await fillForm({ majors: { CS: '' } })
    await submit()

    expect(screen.getByText('Enter the recommended semester.')).toBeInTheDocument()
    expect(screen.getByLabelText('Recommended semester for CS')).toHaveFocus()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['an invalid code', { code: 'CS-102' }, 'Course code', 'Use the department letters and number, e.g. CSEN 102.'],
    ['too many credit hours', { creditHours: '25' }, 'Credit hours', 'Use a whole number from 1 to 20.'],
    ['a semester above 10', { majors: { DMET: '12' } }, 'Recommended semester for DMET', 'Use a semester from 1 to 10.'],
  ])('catches %s before sending', async (_name, overrides, label, message) => {
    const fetchMock = await openNewCourseForm(mockFetch(listResponse([intro])))

    await fillForm(overrides)
    await submit()

    expect(screen.getByText(message)).toBeInTheDocument()
    expect(screen.getByLabelText(label)).toHaveFocus()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('shows the server\'s reason (e.g. the code already exists) and keeps what was typed', async () => {
    await openNewCourseForm(
      mockFetch(listResponse([intro]), jsonResponse({ success: false, error: 'CSEN 102 already exists.' }, 409)),
    )

    await fillForm({ code: 'csen 102', name: 'Intro again' })
    await submit()

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('CSEN 102 already exists.')
    expect(alert).toHaveFocus()
    expect(screen.getByLabelText('Course code')).toHaveValue('csen 102')
    expect(screen.getByLabelText('CS')).toBeChecked()
    expect(screen.getByRole('button', { name: 'Add course' })).toBeEnabled()
  })

  it('Cancel goes back to the catalogue without adding anything', async () => {
    const fetchMock = await openNewCourseForm(mockFetch(listResponse([intro])))
    await userEvent.type(screen.getByLabelText('Course code'), 'CSEN 999')

    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(screen.getByRole('heading', { name: 'Course catalogue' })).toHaveFocus()
    expect(inMain().getByText('The catalogue has 1 course.')).toBeInTheDocument()
    expect(inMain().queryByText(/was added/)).not.toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('logs out with a notice when the session has expired by the time the form is sent', async () => {
    await openNewCourseForm(
      mockFetch(
        listResponse([intro]),
        jsonResponse({ success: false, error: 'Your session has expired. Please log in again.' }, 401),
      ),
    )

    await fillForm()
    await submit()

    const notice = await screen.findByText('Your session has expired. Please log in again.')
    expect(notice).toHaveClass('message-warning')
  })
})
