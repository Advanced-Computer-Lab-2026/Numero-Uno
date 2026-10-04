import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import {
  adminUser,
  catalogue,
  dataStructures,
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
const deletedResponse = (course) => jsonResponse({ success: true, data: { course: { id: course.id, code: course.code } } })

// Signs in as an administrator, opens the catalogue (its list is the first mocked response), then the given
// course's details.
async function openDetails(fetchMock, course) {
  seedSession({ user: adminUser })
  render(<App />)
  await userEvent.click(screen.getByRole('button', { name: 'Course catalogue' }))
  await userEvent.click(await inMain().findByRole('button', { name: `View ${course.code} details` }))
  return fetchMock
}

const confirmation = (course) => screen.getByRole('region', { name: `Delete ${course.code} ${course.name}?` })
const startDelete = () => userEvent.click(inMain().getByRole('button', { name: 'Delete course' }))
const confirmDelete = (course) =>
  userEvent.click(within(confirmation(course)).getByRole('button', { name: 'Delete course' }))
const detail = (label) => within(inMain().getByText(label, { selector: 'dt' }).nextElementSibling)

afterEach(() => vi.unstubAllGlobals())

describe('deleting a course (Req 21)', () => {
  it('asks for confirmation first, with focus on the question', async () => {
    const fetchMock = await openDetails(mockFetch(listResponse(catalogue)), maths)

    await startDelete()

    const panel = confirmation(maths)
    expect(panel).toHaveFocus()
    expect(within(panel).getByText("It's removed from the catalogue, and this can't be undone.")).toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: 'Keep course' })).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(1) // nothing deleted yet
  })

  it('Keep course closes the question without deleting and puts focus back on Delete course', async () => {
    const fetchMock = await openDetails(mockFetch(listResponse(catalogue)), maths)
    await startDelete()

    await userEvent.click(screen.getByRole('button', { name: 'Keep course' }))

    expect(screen.queryByRole('region', { name: /^Delete MATH 103/ })).not.toBeInTheDocument()
    expect(inMain().getByRole('button', { name: 'Delete course' })).toHaveFocus()
    expect(screen.getByRole('heading', { name: 'MATH 103 Maths' })).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('deletes after confirming: back to the table without the course, with a focused message', async () => {
    const fetchMock = await openDetails(mockFetch(listResponse(catalogue), deletedResponse(graphics)), graphics)
    await startDelete()

    await confirmDelete(graphics)

    const notice = await inMain().findByText('DMET 502 Computer Graphics was deleted.')
    expect(notice).toHaveFocus()
    expect(inMain().queryByRole('rowheader', { name: 'DMET 502' })).not.toBeInTheDocument()
    expect(inMain().getByText('The catalogue has 5 courses.')).toBeInTheDocument()

    const [url, options] = fetchMock.mock.calls[1]
    expect(url).toMatch(/\/courses\/c5$/)
    expect(options.method).toBe('DELETE')
  })

  it('no longer lists a deleted course under the courses it required', async () => {
    await openDetails(mockFetch(listResponse(catalogue), deletedResponse(graphics)), graphics)
    await startDelete()
    await confirmDelete(graphics)
    await inMain().findByText(/was deleted/)

    await userEvent.click(inMain().getByRole('button', { name: `View ${programming.code} details` }))

    expect(
      detail('Required by')
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['CSEN 301 Data Structures and Algorithms'])
  })

  it('explains why a course other courses require cannot be deleted, and offers no Delete button', async () => {
    await openDetails(mockFetch(listResponse(catalogue)), intro)

    expect(
      inMain().getByText(
        "This course can't be deleted while CSEN 202 and CSEN 301 list it as a prerequisite. Remove it from those courses first.",
      ),
    ).toBeInTheDocument()
    expect(inMain().queryByRole('button', { name: 'Delete course' })).not.toBeInTheDocument()
    expect(inMain().getByRole('button', { name: 'Edit course' })).toBeInTheDocument()
  })

  it('words the explanation for a single dependent', async () => {
    await openDetails(mockFetch(listResponse(catalogue)), dataStructures)

    expect(
      inMain().getByText(
        "This course can't be deleted while DMET 502 lists it as a prerequisite. Remove it from that course first.",
      ),
    ).toBeInTheDocument()
  })

  it('shows the server\'s reason when deleting fails, and keeps the course and the question open', async () => {
    await openDetails(
      mockFetch(
        listResponse(catalogue),
        jsonResponse(
          { success: false, error: 'MATH 103 is a prerequisite of MATH 203. Remove it from that course first.' },
          409,
        ),
      ),
      maths,
    )
    await startDelete()

    await confirmDelete(maths)

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('MATH 103 is a prerequisite of MATH 203.')
    expect(alert).toHaveFocus()
    expect(screen.getByRole('heading', { name: 'MATH 103 Maths' })).toBeInTheDocument()
    expect(within(confirmation(maths)).getByRole('button', { name: 'Delete course' })).toBeEnabled()
  })

  it('does not carry an open question over to another course\'s details', async () => {
    await openDetails(mockFetch(listResponse(catalogue)), graphics)
    await startDelete()

    await userEvent.click(inMain().getByRole('button', { name: 'Back to catalogue' }))
    await userEvent.click(inMain().getByRole('button', { name: `View ${maths.code} details` }))

    expect(screen.queryByRole('region', { name: /^Delete / })).not.toBeInTheDocument()
    expect(inMain().getByRole('button', { name: 'Delete course' })).toBeInTheDocument()
  })

  it('logs out with a notice when the session has expired by the time the delete is sent', async () => {
    await openDetails(
      mockFetch(
        listResponse(catalogue),
        jsonResponse({ success: false, error: 'Your session has expired. Please log in again.' }, 401),
      ),
      maths,
    )
    await startDelete()

    await confirmDelete(maths)

    const notice = await screen.findByText('Your session has expired. Please log in again.')
    expect(notice).toHaveClass('message-warning')
  })
})
