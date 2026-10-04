import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import {
  adminUser,
  catalogue,
  dataStructures,
  graphics,
  listResponse,
  maths,
  mockFetch,
  programming,
} from './test/courseFixtures'
import { seedSession } from './test/helpers'

const inMain = () => within(screen.getByRole('main'))

// Signs in as an administrator and opens the catalogue, answering its list request with `courses`.
async function openCatalogue(courses = catalogue) {
  const fetchMock = mockFetch(listResponse(courses))
  seedSession({ user: adminUser })
  render(<App />)
  await userEvent.click(screen.getByRole('button', { name: 'Course catalogue' }))
  return fetchMock
}

const tableRows = () => within(inMain().getByRole('table')).getAllByRole('row').slice(1) // skip the header row
const rowCodes = () => tableRows().map((row) => within(row).getByRole('rowheader').textContent)
const rowFor = (code) => within(inMain().getByRole('rowheader', { name: code }).closest('tr'))
const search = () => screen.getByLabelText('Search the catalogue')

// The value next to a label in the course details list.
const detail = (label) => within(inMain().getByText(label, { selector: 'dt' }).nextElementSibling)

afterEach(() => vi.unstubAllGlobals())

describe('course catalogue table (Req 19)', () => {
  it('lists every course by code with its details in columns', async () => {
    await openCatalogue()

    expect(await inMain().findByRole('table')).toBeInTheDocument()
    expect(rowCodes()).toEqual(['CSEN 102', 'CSEN 202', 'CSEN 301', 'CSEN 911', 'DMET 502', 'MATH 103'])
    expect(inMain().getByText('The catalogue has 6 courses.')).toBeInTheDocument()

    const headers = inMain()
      .getAllByRole('columnheader')
      .map((h) => h.textContent)
    expect(headers).toEqual(['Code', 'Name', 'Credit hours', 'Type', 'Majors and semester', 'Seasons', 'Actions'])

    const row = rowFor('DMET 502')
    expect(row.getByText('Computer Graphics')).toBeInTheDocument()
    expect(row.getByText('6')).toBeInTheDocument()
    expect(row.getByText('Core')).toBeInTheDocument()
    expect(row.getByText('CS: semester 7')).toBeInTheDocument()
    expect(row.getByText('DMET: semester 5')).toBeInTheDocument()
    expect(row.getByText('Winter')).toBeInTheDocument()
    expect(row.getByRole('button', { name: 'View DMET 502 details' })).toBeInTheDocument()

    const electiveRow = rowFor('CSEN 911')
    expect(electiveRow.getByText('Elective')).toBeInTheDocument()
    expect(electiveRow.getByText('Winter, Spring')).toBeInTheDocument()
  })

  it('narrows the table by code or name as you type, and says when nothing matches', async () => {
    await openCatalogue()
    await inMain().findByRole('table')

    await userEvent.type(search(), 'csen 2')
    expect(rowCodes()).toEqual(['CSEN 202'])
    expect(inMain().getByText('Showing 1 of 6 courses.')).toBeInTheDocument()

    await userEvent.clear(search())
    await userEvent.type(search(), 'GRAPHICS')
    expect(rowCodes()).toEqual(['DMET 502'])

    await userEvent.clear(search())
    await userEvent.type(search(), 'introduction')
    expect(rowCodes()).toEqual(['CSEN 102', 'CSEN 202'])

    await userEvent.clear(search())
    await userEvent.type(search(), 'zzz')
    expect(inMain().getByText('No courses match "zzz".')).toBeInTheDocument()
    expect(inMain().queryByRole('table')).not.toBeInTheDocument()
    expect(inMain().getByText('Showing 0 of 6 courses.')).toBeInTheDocument()

    await userEvent.clear(search())
    expect(rowCodes()).toHaveLength(6)
    expect(inMain().getByText('The catalogue has 6 courses.')).toBeInTheDocument()
  })

  it('shows no table and no search box when the catalogue is empty', async () => {
    await openCatalogue([])

    expect(await inMain().findByText(/The catalogue has no courses yet/)).toBeInTheDocument()
    expect(inMain().queryByRole('table')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Search the catalogue')).not.toBeInTheDocument()
  })
})

describe('course details (Req 19)', () => {
  it('shows every field, the prerequisites and the courses that require it', async () => {
    await openCatalogue()
    await userEvent.click(await inMain().findByRole('button', { name: 'View CSEN 202 details' }))

    expect(screen.getByRole('heading', { name: 'CSEN 202 Introduction to Computer Programming' })).toHaveFocus()
    expect(detail('Credit hours').getByText('6')).toBeInTheDocument()
    expect(detail('Type').getByText('Core')).toBeInTheDocument()
    expect(detail('Faculty').getByText('MET')).toBeInTheDocument()
    expect(detail('Majors and recommended semester').getByText('CS: semester 2')).toBeInTheDocument()
    expect(detail('Majors and recommended semester').getByText('DMET: semester 2')).toBeInTheDocument()
    expect(detail('Offering seasons').getByText('Spring')).toBeInTheDocument()
    expect(
      detail('Prerequisites').getByRole('button', { name: 'CSEN 102 Introduction to Computer Science' }),
    ).toBeInTheDocument()
    expect(
      detail('Required by')
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['CSEN 301 Data Structures and Algorithms', 'DMET 502 Computer Graphics'])
  })

  it('keeps each major\'s own semester (DMET 502: CS 7, DMET 5)', async () => {
    await openCatalogue()
    await userEvent.click(await inMain().findByRole('button', { name: 'View DMET 502 details' }))

    const majors = detail('Majors and recommended semester')
    expect(majors.getByText('CS: semester 7')).toBeInTheDocument()
    expect(majors.getByText('DMET: semester 5')).toBeInTheDocument()
    expect(detail('Required by').getByText('No other course requires it.')).toBeInTheDocument()
  })

  it('opens a prerequisite\'s or a dependent\'s details from the details page', async () => {
    await openCatalogue()
    await userEvent.click(await inMain().findByRole('button', { name: 'View CSEN 301 details' }))

    await userEvent.click(inMain().getByRole('button', { name: 'CSEN 202 Introduction to Computer Programming' }))
    expect(screen.getByRole('heading', { name: 'CSEN 202 Introduction to Computer Programming' })).toHaveFocus()

    await userEvent.click(inMain().getByRole('button', { name: 'DMET 502 Computer Graphics' }))
    expect(screen.getByRole('heading', { name: 'DMET 502 Computer Graphics' })).toHaveFocus()
  })

  it('says "None" for a course without prerequisites and when no course requires it', async () => {
    await openCatalogue()
    await userEvent.click(await inMain().findByRole('button', { name: `View ${maths.code} details` }))

    expect(detail('Prerequisites').getByText('None')).toBeInTheDocument()
    expect(detail('Required by').getByText('No other course requires it.')).toBeInTheDocument()
  })

  it('goes back to the table, keeping the search and putting focus on the course\'s Details button', async () => {
    const fetchMock = await openCatalogue()
    await inMain().findByRole('table')
    await userEvent.type(search(), 'csen')
    await userEvent.click(inMain().getByRole('button', { name: `View ${dataStructures.code} details` }))

    await userEvent.click(inMain().getByRole('button', { name: 'Back to catalogue' }))

    expect(inMain().getByRole('button', { name: 'View CSEN 301 details' })).toHaveFocus()
    expect(search()).toHaveValue('csen')
    expect(rowCodes()).toEqual(['CSEN 102', 'CSEN 202', 'CSEN 301', 'CSEN 911'])
    expect(fetchMock).toHaveBeenCalledTimes(1) // browsing details needs no extra requests
  })

  it('goes back to the table from a course reached through another course\'s details', async () => {
    await openCatalogue()
    await userEvent.click(await inMain().findByRole('button', { name: `View ${programming.code} details` }))
    await userEvent.click(inMain().getByRole('button', { name: `${graphics.code} ${graphics.name}` }))

    await userEvent.click(inMain().getByRole('button', { name: 'Back to catalogue' }))

    expect(inMain().getByRole('button', { name: 'View DMET 502 details' })).toHaveFocus()
  })
})
