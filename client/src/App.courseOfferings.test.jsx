import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import App from './App'
import { seedSession } from './test/helpers'
import { validateSlot } from './utils/offeringRules'
import CourseOfferingSlotForm from './components/CourseOfferingSlotForm'

const term = { _id: 't1', id: 't1', label: 'Winter 2026/2027' }
const course = { _id: 'c1', id: 'c1', code: 'CSEN 301', name: 'Data Structures', creditHours: 6 }
const base = () => ({ _id: 'o1', id: 'o1', course, academicTerm: term, instructors: [], eligibleGroups: [{ major: 'CS', semester: 3 }], published: false, slots: [] })
const response = (data, status = 200) => ({ ok: status < 400, status, json: async () => status < 400 ? { success: true, data } : { success: false, error: data } })

function mockApi(initial = [], publicationError) {
  let offerings = initial
  const fetchMock = vi.fn(async (url, options = {}) => {
    const path = new URL(url).pathname.replace(/^\/api/, '')
    const method = options.method ?? 'GET'
    const body = options.body && JSON.parse(options.body)
    if (path === '/terms') return response({ terms: [term] })
    if (path === '/courses') return response({ courses: [course] })
    if (path === '/course-offerings/instructors') return response({ instructors: [] })
    if (path === '/course-offerings' && method === 'GET') return response({ offerings })
    if (path === '/course-offerings' && method === 'POST') {
      offerings = [{ ...base(), eligibleGroups: body.eligibleGroups }]
      return response({ offering: offerings[0] }, 201)
    }
    if (path === '/course-offerings/o1' && method === 'GET') return response({ offering: offerings[0] })
    if (path === '/course-offerings/o1' && method === 'DELETE') { offerings = []; return response({}) }
    if (path === '/course-offerings/o1/slots' && method === 'POST') {
      const slot = { ...body, _id: `s${offerings[0].slots.length + 1}`, assignedStudentCount: 0, remainingCapacity: body.maxCapacity }
      offerings = [{ ...offerings[0], slots: [...offerings[0].slots, slot] }]
      return response({ offering: offerings[0] }, 201)
    }
    if (path === '/course-offerings/publish') {
      if (publicationError) return response(publicationError, 409)
      offerings = offerings.map((offering) => ({ ...offering, published: body.published }))
      return response({ result: offerings })
    }
    throw new Error(`Unexpected ${method} ${path}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

async function openPage(user) {
  seedSession({ user: { id: 'admin', role: 'administrator', fullName: 'Mona Admin', email: 'mona@guc.edu.eg' } })
  render(<App />)
  await user.click(screen.getByRole('button', { name: 'Course offerings' }))
  await screen.findByLabelText('Search offerings')
}

afterEach(() => vi.unstubAllGlobals())

it('clears corrected errors immediately and keeps slot inputs until successful submission', async () => {
  const user = userEvent.setup()
  const saved = vi.fn()
  const fetchMock = mockApi([base()])
  render(<CourseOfferingSlotForm token="test" offering={base()} onChanged={saved} onSessionExpired={vi.fn()} />)
  await user.click(screen.getByRole('button', { name: 'Add slot' }))
  expect(screen.getByText('Room is required.')).toBeInTheDocument()
  expect(screen.getByText('Choose a start time, for example 08:30.')).toBeInTheDocument()
  expect(fetchMock).not.toHaveBeenCalled()
  await user.type(screen.getByLabelText('Room'), 'C7.01')
  expect(screen.queryByText('Room is required.')).not.toBeInTheDocument()
  await user.type(screen.getByLabelText('Start time'), '25:00')
  expect(screen.getByText('Choose a start time, for example 08:30.')).toBeInTheDocument()
  await user.clear(screen.getByLabelText('Start time'))
  await user.type(screen.getByLabelText('Start time'), '08:30')
  expect(screen.queryByText('Choose a start time, for example 08:30.')).not.toBeInTheDocument()
  await user.type(screen.getByLabelText('End time'), '07:30')
  expect(screen.getByText('End time must be after start time.')).toBeInTheDocument()
  await user.clear(screen.getByLabelText('End time'))
  await user.type(screen.getByLabelText('End time'), '10:30')
  expect(screen.queryByText('End time must be after start time.')).not.toBeInTheDocument()
  expect(screen.getByLabelText('Room')).toHaveValue('C7.01')
  expect(screen.getByLabelText('Start time')).toHaveValue('08:30')
  await user.click(screen.getByRole('button', { name: 'Add slot' }))
  expect(saved).toHaveBeenCalledOnce()
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ room: 'C7.01', startTime: '08:30', endTime: '10:30' })
})

it('creates an offering with multiple semesters, adds lecture/tutorial/lab groups and publishes it', async () => {
  const user = userEvent.setup()
  const fetchMock = mockApi()
  await openPage(user)
  await user.click(screen.getByRole('button', { name: 'New offering' }))
  await user.selectOptions(screen.getByLabelText('Course'), 'c1')
  await user.selectOptions(screen.getByLabelText('Academic term'), 't1')
  for (const [index, semester] of ['3', '5'].entries()) {
    await user.click(screen.getByRole('button', { name: 'Add eligible group' }))
    await user.type(screen.getByLabelText(`Semester for eligible group ${index + 1}`), semester)
  }
  await user.click(screen.getByRole('button', { name: 'Create offering' }))
  expect(await screen.findByRole('heading', { name: 'CSEN 301 — Data Structures' })).toBeInTheDocument()
  expect(screen.getByText('CS, semester 3; CS, semester 5')).toBeInTheDocument()

  for (const [index, type] of ['lecture', 'tutorial', 'lab'].entries()) {
    await user.click(screen.getByRole('button', { name: 'Add slot', exact: true }))
    const scope = within(screen.getByRole('heading', { name: 'Add slot' }).parentElement)
    // Restrict to the new form, since existing groups have their own editing controls.
    const form = scope.getByRole('button', { name: 'Add slot', exact: true }).closest('form')
    const fields = within(form)
    await user.selectOptions(fields.getByLabelText('Type'), type)
    await user.selectOptions(fields.getByLabelText('Day'), ['Sunday', 'Monday', 'Tuesday'][index])
    await user.type(fields.getByLabelText('Room'), `R${index + 1}`)
    await user.type(fields.getByLabelText('Start time'), '08:30')
    await user.type(fields.getByLabelText('End time'), '10:00')
    await user.click(fields.getByRole('button', { name: 'Add slot', exact: true }))
    expect(await screen.findByText(`${type} group 1`)).toBeInTheDocument()
  }
  expect(screen.getAllByText('0 assigned · 30 of 30 seats remaining')).toHaveLength(3)
  const ids = [...document.querySelectorAll('[id]')].map((element) => element.id)
  expect(new Set(ids).size).toBe(ids.length)
  await user.click(screen.getByRole('button', { name: 'Publish', exact: true }))
  expect(await screen.findByText('Published')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: /Back to course offerings/ }))
  expect(await screen.findByRole('row', { name: /CSEN 301.*Winter 2026\/2027.*Published/ })).toBeInTheDocument()
  const creation = fetchMock.mock.calls.find(([url, options]) => url.endsWith('/course-offerings') && options.method === 'POST')
  expect(JSON.parse(creation[1].body).eligibleGroups).toEqual([{ major: 'CS', semester: 3 }, { major: 'CS', semester: 5 }])
}, 20000) // a long typed-in flow: it can pass 5 s when the whole suite runs at once

it('publishes and unpublishes all offerings of the chosen term', async () => {
  const user = userEvent.setup()
  const fetchMock = mockApi([base()])
  await openPage(user)
  expect(screen.getByRole('button', { name: 'Publish term offerings' })).toBeDisabled()
  await user.selectOptions(screen.getByLabelText('Academic term'), 't1')
  await user.click(screen.getByRole('button', { name: 'Publish term offerings' }))
  expect(await screen.findByText('All offerings in the selected term were published.')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Unpublish term offerings' }))
  expect(await screen.findByText('All offerings in the selected term were unpublished.')).toBeInTheDocument()
  const calls = fetchMock.mock.calls.filter(([url]) => url.endsWith('/course-offerings/publish'))
  expect(JSON.parse(calls[0][1].body)).toEqual({ academicTerm: 't1', published: true })
  expect(JSON.parse(calls[1][1].body)).toEqual({ academicTerm: 't1', published: false })
})

it('keeps published status when an active schedule blocks unpublishing', async () => {
  const user = userEvent.setup()
  mockApi([{ ...base(), published: true }], 'Cannot unpublish offerings with assigned students.')
  await openPage(user)
  await user.selectOptions(screen.getByLabelText('Academic term'), 't1')
  await user.click(screen.getByRole('button', { name: 'Unpublish term offerings' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Cannot unpublish offerings with assigned students.')
  expect(screen.getByText('Published')).toBeInTheDocument()
})

it('allows parallel tutorial/lab groups in different rooms, but rejects shared rooms and lecture clashes', () => {
  const tutorial = { type: 'tutorial', groupNumber: '1', day: 'Sunday', startTime: '08:30', endTime: '10:00', room: 'R1', maxCapacity: '30' }
  expect(validateSlot({ ...tutorial, type: 'lab', room: 'R2' }, [tutorial])).toEqual({})
  expect(validateSlot({ ...tutorial, room: 'r1' }, [tutorial]).time).toBeTruthy()
  expect(validateSlot({ ...tutorial, room: 'R2', type: 'lecture' }, [tutorial]).time).toBeTruthy()
})

it('asks before deleting an offering and shows the delete button as destructive', async () => {
  const user = userEvent.setup()
  const fetchMock = mockApi([base()])
  await openPage(user)
  await user.click(screen.getByRole('button', { name: 'Details' }))
  const remove = await screen.findByRole('button', { name: 'Delete offering' })
  expect(remove).toHaveClass('button-destructive')

  await user.click(remove)
  const confirm = screen.getByRole('region', { name: 'Delete the CSEN 301 — Data Structures offering?' })
  expect(confirm).toHaveFocus()
  expect(fetchMock.mock.calls.some(([, options]) => options?.method === 'DELETE')).toBe(false)

  await user.click(within(confirm).getByRole('button', { name: 'Cancel' }))
  expect(screen.getByRole('button', { name: 'Delete offering' })).toHaveFocus()

  await user.click(screen.getByRole('button', { name: 'Delete offering' }))
  await user.click(within(screen.getByRole('region', { name: /Delete the CSEN 301/ })).getByRole('button', { name: 'Delete offering' }))
  expect(await screen.findByLabelText('Search offerings')).toBeInTheDocument()
  expect(fetchMock.mock.calls.some(([, options]) => options?.method === 'DELETE')).toBe(true)
})
