import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import {
  adminUser,
  catalogue,
  graphics,
  intro,
  jsonResponse,
  listResponse,
  maths,
  mockFetch,
  programming,
} from './test/courseFixtures'
import { seedSession } from './test/helpers'

const inMain = () => within(screen.getByRole('main'))
const updatedResponse = (course) => jsonResponse({ success: true, data: { course } })

// Signs in as an administrator, opens the catalogue (its list is the first mocked response), then the given
// course's details and its edit form.
async function openEditForm(fetchMock, course) {
  seedSession({ user: adminUser })
  render(<App />)
  await userEvent.click(screen.getByRole('button', { name: 'Course catalogue' }))
  await userEvent.click(await inMain().findByRole('button', { name: `View ${course.code} details` }))
  await userEvent.click(inMain().getByRole('button', { name: 'Edit course' }))
  return fetchMock
}

const save = () => userEvent.click(screen.getByRole('button', { name: 'Save changes' }))
const detail = (label) => within(inMain().getByText(label, { selector: 'dt' }).nextElementSibling)
const prerequisiteOptions = () =>
  within(screen.getByRole('group', { name: 'Prerequisites' }))
    .queryAllByRole('checkbox')
    .map((box) => box.labels[0].textContent)

async function replaceText(label, value) {
  const field = screen.getByLabelText(label)
  await userEvent.clear(field)
  if (value) await userEvent.type(field, value)
}

afterEach(() => vi.unstubAllGlobals())

describe('editing a course (Req 20)', () => {
  it('opens the edit form filled in with the course\'s current values', async () => {
    await openEditForm(mockFetch(listResponse(catalogue)), graphics)

    expect(screen.getByRole('heading', { name: 'Edit course' })).toHaveFocus()
    expect(screen.getByText('DMET 502 Computer Graphics', { selector: '.subtitle' })).toBeInTheDocument()
    expect(screen.getByLabelText('Course code')).toHaveValue('DMET 502')
    expect(screen.getByLabelText('Course name')).toHaveValue('Computer Graphics')
    expect(screen.getByLabelText('Credit hours')).toHaveValue(6)
    expect(screen.getByLabelText('Course type')).toHaveValue('core')
    expect(screen.getByLabelText('CS')).toBeChecked()
    expect(screen.getByLabelText('Recommended semester for CS')).toHaveValue(7)
    expect(screen.getByLabelText('DMET')).toBeChecked()
    expect(screen.getByLabelText('Recommended semester for DMET')).toHaveValue(5)
    expect(screen.getByLabelText('Winter')).toBeChecked()
    expect(screen.getByLabelText('Spring')).not.toBeChecked()
    expect(screen.getByText('Selected: CSEN 202, CSEN 301')).toBeInTheDocument()
    expect(screen.getByLabelText('CSEN 202 — Introduction to Computer Programming')).toBeChecked()
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeInTheDocument()
  })

  it('sends only the changed field, then shows the updated details with a focused success message', async () => {
    const fetchMock = await openEditForm(
      mockFetch(listResponse(catalogue), updatedResponse({ ...programming, creditHours: 4 })),
      programming,
    )

    await replaceText('Credit hours', '4')
    await save()

    const notice = await inMain().findByText('CSEN 202 Introduction to Computer Programming was updated.')
    expect(notice).toHaveFocus()
    expect(screen.getByRole('heading', { name: 'CSEN 202 Introduction to Computer Programming' })).toBeInTheDocument()
    expect(detail('Credit hours').getByText('4')).toBeInTheDocument()

    const [url, options] = fetchMock.mock.calls[1]
    expect(url).toMatch(/\/courses\/c2$/)
    expect(options.method).toBe('PATCH')
    expect(JSON.parse(options.body)).toEqual({ creditHours: 4 })
  })

  it('shows a changed code in the table and in the prerequisites of the courses that require it', async () => {
    const renamed = { ...intro, code: 'CSEN 103' }
    const fetchMock = await openEditForm(mockFetch(listResponse(catalogue), updatedResponse(renamed)), intro)

    await replaceText('Course code', 'csen 103')
    await save()

    await inMain().findByText('CSEN 103 Introduction to Computer Science was updated.')
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ code: 'CSEN 103' })

    // A course that requires it now lists the new code.
    await userEvent.click(inMain().getByRole('button', { name: 'CSEN 301 Data Structures and Algorithms' }))
    expect(
      detail('Prerequisites').getByRole('button', { name: 'CSEN 103 Introduction to Computer Science' }),
    ).toBeInTheDocument()

    await userEvent.click(inMain().getByRole('button', { name: 'Back to catalogue' }))
    const codes = within(inMain().getByRole('table'))
      .getAllByRole('rowheader')
      .map((cell) => cell.textContent)
    expect(codes).toEqual(['CSEN 103', 'CSEN 202', 'CSEN 301', 'CSEN 911', 'DMET 502', 'MATH 103'])
  })

  it('sends nothing and says so when nothing has changed', async () => {
    const fetchMock = await openEditForm(mockFetch(listResponse(catalogue)), graphics)

    await save()

    expect(screen.getByText("You haven't changed anything yet.")).toHaveFocus()
    expect(fetchMock).toHaveBeenCalledTimes(1) // only the list
  })

  it('treats a prerequisite unticked and ticked again as no change', async () => {
    const fetchMock = await openEditForm(mockFetch(listResponse(catalogue)), graphics)
    const box = screen.getByLabelText('CSEN 202 — Introduction to Computer Programming')

    await userEvent.click(box)
    await userEvent.click(box)
    await save()

    expect(screen.getByText("You haven't changed anything yet.")).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('sends the whole new list when prerequisites change, including an empty one', async () => {
    const fetchMock = await openEditForm(
      mockFetch(listResponse(catalogue), updatedResponse({ ...programming, prerequisites: [] })),
      programming,
    )

    await userEvent.click(screen.getByLabelText('CSEN 102 — Introduction to Computer Science'))
    await save()

    await inMain().findByText(/was updated/)
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ prerequisites: [] })
    expect(detail('Prerequisites').getByText('None')).toBeInTheDocument()
  })

  it('does not offer the course itself or any course that already requires it as a prerequisite', async () => {
    await openEditForm(mockFetch(listResponse(catalogue)), intro)

    // CSEN 202 and CSEN 301 require CSEN 102 directly, DMET 502 through them.
    expect(prerequisiteOptions()).toEqual(['CSEN 911 — Advanced Topics in AI', 'MATH 103 — Maths'])
    expect(
      screen.getByText("Courses that already require CSEN 102 aren't listed: picking one would make a loop."),
    ).toBeInTheDocument()
  })

  it('offers every other course, with no loop note, when nothing requires the course', async () => {
    await openEditForm(mockFetch(listResponse(catalogue)), maths)

    expect(prerequisiteOptions()).toHaveLength(catalogue.length - 1)
    expect(prerequisiteOptions()).not.toContain('MATH 103 — Maths')
    expect(screen.queryByText(/aren't listed/)).not.toBeInTheDocument()
  })

  it('still checks the fields before sending', async () => {
    const fetchMock = await openEditForm(mockFetch(listResponse(catalogue)), programming)

    await replaceText('Course name', '')
    await userEvent.click(screen.getByLabelText('CS'))
    await userEvent.click(screen.getByLabelText('DMET'))
    await save()

    expect(screen.getByText('Enter the course name.')).toBeInTheDocument()
    expect(screen.getByText('Choose at least one major.')).toBeInTheDocument()
    expect(screen.getByLabelText('Course name')).toHaveFocus()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('shows the server\'s reason (e.g. the code is taken) and keeps the edits', async () => {
    await openEditForm(
      mockFetch(listResponse(catalogue), jsonResponse({ success: false, error: 'MATH 103 already exists.' }, 409)),
      programming,
    )

    await replaceText('Course code', 'math 103')
    await save()

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('MATH 103 already exists.')
    expect(alert).toHaveFocus()
    expect(screen.getByRole('heading', { name: 'Edit course' })).toBeInTheDocument()
    expect(screen.getByLabelText('Course code')).toHaveValue('math 103')
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled()
  })

  it('Cancel goes back to the course\'s details without saving', async () => {
    const fetchMock = await openEditForm(mockFetch(listResponse(catalogue)), programming)
    await replaceText('Credit hours', '9')

    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(screen.getByRole('heading', { name: 'CSEN 202 Introduction to Computer Programming' })).toHaveFocus()
    expect(detail('Credit hours').getByText('6')).toBeInTheDocument()
    expect(inMain().queryByText(/was updated/)).not.toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('logs out with a notice when the session has expired by the time the changes are sent', async () => {
    await openEditForm(
      mockFetch(
        listResponse(catalogue),
        jsonResponse({ success: false, error: 'Your session has expired. Please log in again.' }, 401),
      ),
      programming,
    )

    await replaceText('Credit hours', '4')
    await save()

    const notice = await screen.findByText('Your session has expired. Please log in again.')
    expect(notice).toHaveClass('message-warning')
  })
})
