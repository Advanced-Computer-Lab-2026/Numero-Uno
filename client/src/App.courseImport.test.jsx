import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { adminUser, catalogue, jsonResponse, listResponse, mockFetch } from './test/courseFixtures'
import { seedSession } from './test/helpers'

const inMain = () => within(screen.getByRole('main'))
const reportResponse = (report) => jsonResponse({ success: true, data: { report } })

const CSV = [
  'code,name,credit hours,type,major,recommended semester,offering season,prerequisites',
  'CSEN 102,Introduction to Computer Science,6,core,CS;DMET,1,Winter,',
  'CSEN 401,Computer Programming Lab,4,core,CS;DMET,4,Spring,CSEN 102',
].join('\n')

const readyReport = {
  imported: false,
  rowCount: 2,
  newCourses: ['CSEN 401'],
  updatedCourses: ['CSEN 102'],
  errors: [],
}

const csvFile = (text = CSV, name = 'courses.csv') => new File([text], name, { type: 'text/csv' })

// Signs in as an administrator, opens the catalogue (its list is the first mocked response) and the import view.
async function openImport(fetchMock) {
  seedSession({ user: adminUser })
  render(<App />)
  await userEvent.click(screen.getByRole('button', { name: 'Course catalogue' }))
  await userEvent.click(await inMain().findByRole('button', { name: 'Import CSV' }))
  return fetchMock
}

const chooseFile = (file = csvFile()) => userEvent.upload(screen.getByLabelText('CSV file'), file)
const sentBody = (fetchMock, call) => JSON.parse(fetchMock.mock.calls[call][1].body)

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('importing courses from a CSV file (Req 128)', () => {
  it('opens from the catalogue, explaining the file format with an example', async () => {
    await openImport(mockFetch(listResponse(catalogue)))

    expect(screen.getByRole('heading', { name: 'Import courses from a CSV file' })).toHaveFocus()
    const format = screen.getByRole('region', { name: 'File format' })
    expect(within(format).getByText('recommended semester')).toBeInTheDocument()
    expect(within(format).getByText('One number for every major (1), or one per major (CS:7;DMET:5).')).toBeInTheDocument()
    expect(within(format).getByLabelText('Example file')).toHaveTextContent(
      'code,name,credit hours,type,major,recommended semester,offering season,prerequisites',
    )
    expect(screen.queryByRole('button', { name: /^Import \d/ })).not.toBeInTheDocument()
  })

  it('checks a chosen file straight away and says what would be added and updated', async () => {
    const fetchMock = await openImport(mockFetch(listResponse(catalogue), reportResponse(readyReport)))

    await chooseFile()

    const summary = await inMain().findByText('courses.csv is ready to import: 2 courses, 1 new and 1 updated.')
    await waitFor(() => expect(summary).toHaveFocus())
    expect(inMain().getByText('CSEN 401')).toBeInTheDocument()
    expect(inMain().getByText('CSEN 102')).toBeInTheDocument()
    expect(inMain().getByRole('button', { name: 'Import 2 courses' })).toBeInTheDocument()

    const [url, options] = fetchMock.mock.calls[1]
    expect(url).toMatch(/\/courses\/import$/)
    expect(options.method).toBe('POST')
    expect(sentBody(fetchMock, 1)).toEqual({ csv: CSV, dryRun: true })
  })

  it('imports after the check, then reloads the catalogue with a focused message', async () => {
    const fetchMock = await openImport(
      mockFetch(
        listResponse(catalogue),
        reportResponse(readyReport),
        reportResponse({ ...readyReport, imported: true }),
        listResponse(catalogue),
      ),
    )
    await chooseFile()
    await inMain().findByText(/is ready to import/)

    await userEvent.click(inMain().getByRole('button', { name: 'Import 2 courses' }))

    const notice = await inMain().findByText('Imported 2 courses: 1 new and 1 updated.')
    expect(notice).toHaveFocus()
    expect(await inMain().findByRole('table')).toBeInTheDocument()
    expect(sentBody(fetchMock, 2)).toEqual({ csv: CSV, dryRun: false })
    expect(fetchMock.mock.calls[3][0]).toMatch(/\/courses$/) // the catalogue is loaded again
  })

  it('lists every problem by row and offers no import', async () => {
    await openImport(
      mockFetch(
        listResponse(catalogue),
        reportResponse({
          ...readyReport,
          errors: [
            { row: 1, code: null, message: 'Missing column: offering season.' },
            { row: 3, code: 'CSEN 401', message: "Prerequisite CSEN 999 isn't in the catalogue or in this file." },
          ],
        }),
      ),
    )

    await chooseFile()

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(
      'courses.csv has 2 problems. Nothing has been imported. Fix them and choose the file again.',
    )
    await waitFor(() => expect(alert).toHaveFocus())
    const rows = within(inMain().getByRole('table'))
      .getAllByRole('row')
      .slice(1)
      .map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent))
    expect(rows).toEqual([
      ['1', '—', 'Missing column: offering season.'],
      ['3', 'CSEN 401', "Prerequisite CSEN 999 isn't in the catalogue or in this file."],
    ])
    expect(inMain().queryByRole('button', { name: /^Import \d/ })).not.toBeInTheDocument()
    expect(inMain().getByRole('button', { name: 'Choose another file' })).toBeInTheDocument()
  })

  it('shows a problem about the whole file as "File" and words a single problem', async () => {
    await openImport(
      mockFetch(
        listResponse(catalogue),
        reportResponse({ ...readyReport, rowCount: 0, errors: [{ row: null, code: null, message: 'The file is empty.' }] }),
      ),
    )

    await chooseFile(csvFile(' ', 'empty.csv'))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'empty.csv has 1 problem. Nothing has been imported. Fix it and choose the file again.',
    )
    expect(within(inMain().getByRole('table')).getByText('File')).toBeInTheDocument()
  })

  it('refuses a file over 512 KB without sending it', async () => {
    const fetchMock = await openImport(mockFetch(listResponse(catalogue)))

    await chooseFile(csvFile('x'.repeat(600 * 1024), 'huge.csv'))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('huge.csv is 600 KB. Choose a file of at most 512 KB (about 500 courses).')
    await waitFor(() => expect(alert).toHaveFocus())
    expect(fetchMock).toHaveBeenCalledTimes(1) // only the catalogue
  })

  it('shows the problems found at import time if the catalogue changed after the check', async () => {
    await openImport(
      mockFetch(
        listResponse(catalogue),
        reportResponse(readyReport),
        reportResponse({ ...readyReport, errors: [{ row: 2, code: 'CSEN 102', message: 'CSEN 102 is already in row 1.' }] }),
      ),
    )
    await chooseFile()
    await inMain().findByText(/is ready to import/)

    await userEvent.click(inMain().getByRole('button', { name: 'Import 2 courses' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('courses.csv has 1 problem.')
    expect(inMain().getByText('CSEN 102 is already in row 1.')).toBeInTheDocument()
    expect(inMain().queryByText(/^Imported/)).not.toBeInTheDocument()
  })

  it('shows the reason when the import request fails, and lets the admin choose another file', async () => {
    await openImport(
      mockFetch(
        listResponse(catalogue),
        reportResponse(readyReport),
        jsonResponse({ success: false, error: 'The catalogue changed while importing. Check the file again.' }, 409),
      ),
    )
    await chooseFile()
    await inMain().findByText(/is ready to import/)

    await userEvent.click(inMain().getByRole('button', { name: 'Import 2 courses' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('The catalogue changed while importing. Check the file again.')
    await waitFor(() => expect(alert).toHaveFocus())
    expect(inMain().getByRole('button', { name: 'Choose another file' })).toBeInTheDocument()
  })

  it('Choose another file clears the result and puts focus back on the file field', async () => {
    await openImport(mockFetch(listResponse(catalogue), reportResponse(readyReport)))
    await chooseFile()
    await inMain().findByText(/is ready to import/)

    await userEvent.click(inMain().getByRole('button', { name: 'Choose another file' }))

    expect(screen.getByLabelText('CSV file')).toHaveFocus()
    expect(screen.getByLabelText('CSV file').files).toHaveLength(0)
    expect(inMain().queryByText(/is ready to import/)).not.toBeInTheDocument()
    expect(inMain().queryByRole('button', { name: /^Import \d/ })).not.toBeInTheDocument()
  })

  it('offers the example as a downloadable template', async () => {
    await openImport(mockFetch(listResponse(catalogue)))
    const createObjectURL = vi.fn(() => 'blob:template')
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }))
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    await userEvent.click(inMain().getByRole('button', { name: 'Download this example as a template' }))

    expect(click).toHaveBeenCalledTimes(1)
    const link = click.mock.contexts[0]
    expect(link.download).toBe('courses-template.csv')
    const blob = createObjectURL.mock.calls[0][0]
    expect(await blob.text()).toMatch(/^code,name,credit hours,type,major,recommended semester,offering season,prerequisites\n/)
  })

  it('goes back to the catalogue without importing anything', async () => {
    const fetchMock = await openImport(mockFetch(listResponse(catalogue)))

    await userEvent.click(inMain().getAllByRole('button', { name: 'Back to catalogue' })[0])

    expect(screen.getByRole('heading', { name: 'Course catalogue' })).toHaveFocus()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('logs out with a notice when the session has expired by the time the file is checked', async () => {
    await openImport(
      mockFetch(
        listResponse(catalogue),
        jsonResponse({ success: false, error: 'Your session has expired. Please log in again.' }, 401),
      ),
    )

    await chooseFile()

    const notice = await screen.findByText('Your session has expired. Please log in again.')
    expect(notice).toHaveClass('message-warning')
  })
})
