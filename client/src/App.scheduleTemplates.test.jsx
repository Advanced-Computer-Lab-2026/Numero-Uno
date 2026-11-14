import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { seedSession } from './test/helpers'

const coordinator = { id: 'c1', fullName: 'Cara Coordinator', email: 'cara@guc.edu.eg', role: 'coordinator' }

const response = (data, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => (status < 400 ? { success: true, data } : { success: false, error: data }),
})

const term = { id: 't1', label: 'Winter 2026/2027' }

const slot = (id, type, groupNumber, day, startTime, endTime, extra = {}) => ({
  _id: id,
  type,
  groupNumber,
  day,
  startTime,
  endTime,
  room: `R${groupNumber}`,
  maxCapacity: 30,
  assignedStudentCount: 0,
  ...extra,
})

// As the course-offering API sends them: raw documents with _id and a populated course.
const offerings = [
  {
    _id: 'o1',
    published: true,
    eligibleGroups: [{ major: 'CS', semester: 4 }],
    course: { _id: 'k1', code: 'CSEN 401', name: 'Computer Programming Lab', creditHours: 4 },
    slots: [
      slot('o1-l1', 'lecture', 1, 'Saturday', '08:30', '10:00'),
      slot('o1-t1', 'tutorial', 1, 'Sunday', '08:30', '10:00', { assignedStudentCount: 28 }),
    ],
  },
  {
    _id: 'o2',
    published: true,
    eligibleGroups: [{ major: 'CS', semester: 4 }],
    course: { _id: 'k2', code: 'CSEN 402', name: 'Computer Organization', creditHours: 4 },
    slots: [slot('o2-l1', 'lecture', 1, 'Saturday', '09:00', '10:30')],
  },
  {
    _id: 'o3',
    published: true,
    eligibleGroups: [{ major: 'DMET', semester: 4 }],
    course: { _id: 'k3', code: 'DMET 401', name: 'Media Lab', creditHours: 4 },
    slots: [slot('o3-l1', 'lecture', 1, 'Monday', '08:30', '10:00')],
  },
]

const template = (overrides = {}) => ({
  id: 'tp1',
  academicTerm: term,
  major: 'CS',
  semester: 4,
  studyGroup: 'G1',
  published: false,
  entries: [
    {
      offering: 'o1',
      course: { id: 'k1', code: 'CSEN 401', name: 'Computer Programming Lab', creditHours: 4 },
      lecture: { id: 'o1-l1', ...offerings[0].slots[0] },
      tutorial: { id: 'o1-t1', ...offerings[0].slots[1] },
      lab: null,
    },
  ],
  totalCreditHours: 4,
  assignedStudentCount: 0,
  ...overrides,
})

// Answers each request by method and path; `routes` overrides or adds to the defaults.
function mockApi(routes = {}) {
  const table = {
    'GET /terms': () => response({ terms: [term] }),
    'GET /schedule-templates': () => response({ templates: [] }),
    'GET /schedule-templates/available-offerings': () => response({ offerings }),
    ...routes,
  }
  const fetchMock = vi.fn(async (url, options = {}) => {
    const path = new URL(url).pathname.replace(/^\/api/, '')
    const key = `${options.method ?? 'GET'} ${path}`
    const handler = table[key]
    if (!handler) throw new Error(`Unexpected request: ${key}`)
    return handler(options.body ? JSON.parse(options.body) : undefined)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const callsTo = (fetchMock, method, pathPart) =>
  fetchMock.mock.calls.filter(([url, options = {}]) => (options.method ?? 'GET') === method && url.includes(pathPart))

async function openPage(user) {
  seedSession({ user: coordinator })
  render(<App />)
  await user.click(screen.getByRole('button', { name: 'Schedule templates' }))
  return screen.findByRole('heading', { name: 'Schedule templates' })
}

describe('Req 28-30 schedule templates', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('lists the templates of the selected term', async () => {
    const user = userEvent.setup()
    mockApi({ 'GET /schedule-templates': () => response({ templates: [template({ published: true, assignedStudentCount: 12 })] }) })

    await openPage(user)

    const row = await screen.findByRole('row', { name: /CS · Semester 4 · Group G1.*Published/ })
    expect(within(row).getByText('12')).toBeInTheDocument()
  })

  it('creates a template from the offerings open to the chosen group', async () => {
    const user = userEvent.setup()
    const fetchMock = mockApi({ 'POST /schedule-templates': () => response({ template: template() }, 201) })
    await openPage(user)

    await user.click(await screen.findByRole('button', { name: 'New template' }))
    await user.selectOptions(screen.getByLabelText('Semester'), '4')
    await user.type(screen.getByLabelText('Study group'), ' g1 ')

    // Only CS semester 4 offerings are offered.
    await user.click(await screen.findByLabelText(/CSEN 401/))
    expect(screen.queryByLabelText(/DMET 401/)).not.toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('CSEN 401 lecture group'), 'o1-l1')
    await user.selectOptions(screen.getByLabelText('CSEN 401 tutorial group'), 'o1-t1')
    expect(screen.getByRole('option', { name: /Tutorial 1 · Sun 08:30-10:00 · R1 \(2 seats left\)/ })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Create template' }))

    expect(await screen.findByText('Template created as a draft.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'CS · Semester 4 · Group G1' })).toBeInTheDocument()
    expect(JSON.parse(callsTo(fetchMock, 'POST', '/schedule-templates')[0][1].body)).toEqual({
      academicTerm: 't1',
      major: 'CS',
      semester: 4,
      studyGroup: 'G1',
      entries: [{ offering: 'o1', lecture: 'o1-l1', tutorial: 'o1-t1', lab: null }],
    })
  })

  it('explains missing groups and clashes before sending anything', async () => {
    const user = userEvent.setup()
    const fetchMock = mockApi()
    await openPage(user)

    await user.click(await screen.findByRole('button', { name: 'New template' }))
    await user.selectOptions(screen.getByLabelText('Semester'), '4')
    await user.type(screen.getByLabelText('Study group'), 'G1')
    await user.click(await screen.findByLabelText(/CSEN 401/))
    await user.click(screen.getByRole('button', { name: 'Create template' }))
    expect(screen.getAllByText('Choose a lecture group.')).toHaveLength(1)

    await user.selectOptions(screen.getByLabelText('CSEN 401 lecture group'), 'o1-l1')
    await user.selectOptions(screen.getByLabelText('CSEN 401 tutorial group'), 'o1-t1')
    await user.click(screen.getByLabelText(/CSEN 402/))
    await user.selectOptions(screen.getByLabelText('CSEN 402 lecture group'), 'o2-l1')
    await user.click(screen.getByRole('button', { name: 'Create template' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/CSEN 401 Lecture 1 .* clashes with CSEN 402 Lecture 1/)
    expect(callsTo(fetchMock, 'POST', '/schedule-templates')).toHaveLength(0)
  })

  it('publishes a template and assigns students to its group', async () => {
    const user = userEvent.setup()
    const students = [
      { id: 's1', fullName: 'Rana Wael', studentId: '58-2001', assignedTemplate: null },
      { id: 's2', fullName: 'Omar Hany', studentId: '58-2002', assignedTemplate: { id: 'tp2', studyGroup: 'G2' } },
    ]
    const fetchMock = mockApi({
      'GET /schedule-templates': () => response({ templates: [template()] }),
      'POST /schedule-templates/tp1/publish': () => response({ template: template({ published: true }) }),
      'GET /schedule-templates/tp1/students': () => response({ students }),
      'POST /schedule-templates/tp1/students': () =>
        response({
          assigned: 2,
          unchanged: 0,
          template: template({ published: true, assignedStudentCount: 2 }),
          students: students.map((s) => ({ ...s, assignedTemplate: { id: 'tp1', studyGroup: 'G1' } })),
        }),
    })
    await openPage(user)

    await user.click(await screen.findByRole('button', { name: 'Open CS · Semester 4 · Group G1' }))
    expect(screen.getByText('Publish this template before assigning students to it.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Publish' }))
    expect(await screen.findByText(/Template published/)).toBeInTheDocument()

    expect(await screen.findByText('Group G2')).toBeInTheDocument()
    await user.click(screen.getByLabelText('Rana Wael (58-2001)'))
    await user.click(screen.getByLabelText('Omar Hany (58-2002)'))
    await user.click(screen.getByRole('button', { name: 'Assign 2 to group G1' }))

    expect(await screen.findByText('2 students assigned to group G1.')).toBeInTheDocument()
    expect(screen.getAllByText('In this group')).toHaveLength(2)
    expect(screen.getByText(/2 students$/)).toBeInTheDocument()
    expect(JSON.parse(callsTo(fetchMock, 'POST', '/tp1/students')[0][1].body)).toEqual({ studentIds: ['s1', 's2'] })
  })

  it('shows the server explanation when assigning fails', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /schedule-templates': () => response({ templates: [template({ published: true })] }),
      'GET /schedule-templates/tp1/students': () =>
        response({ students: [{ id: 's1', fullName: 'Rana Wael', studentId: '58-2001', assignedTemplate: null }] }),
      'POST /schedule-templates/tp1/students': () =>
        response('CSEN 401 tutorial group 1 has 2 seats left, but 3 are needed.', 409),
    })
    await openPage(user)

    await user.click(await screen.findByRole('button', { name: 'Open CS · Semester 4 · Group G1' }))
    await user.click(await screen.findByLabelText('Rana Wael (58-2001)'))
    await user.click(screen.getByRole('button', { name: 'Assign 1 to group G1' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('has 2 seats left, but 3 are needed')
  })

  it.each(['administrator', 'advisor', 'normal_student', 'advising_student'])('hides Coordinator actions from %s', (role) => {
    seedSession({ user: { ...coordinator, role } })
    mockApi()
    render(<App />)
    expect(screen.queryByRole('button', { name: 'Schedule templates' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Advisor management' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Advisor assignments' })).not.toBeInTheDocument()
  })

  it.each(['coordinator', 'advisor', 'normal_student', 'advising_student'])('hides Administrator management from %s', (role) => {
    seedSession({ user: { ...coordinator, role } })
    mockApi()
    render(<App />)
    for (const name of ['Course offerings', 'Course catalogue', 'Academic terms', 'Account management']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument()
    }
  })

  it('cannot save while offerings load or after loading fails', async () => {
    const user = userEvent.setup()
    let finish
    const fetchMock = mockApi({
      'GET /schedule-templates': () => response({ templates: [template()] }),
      'GET /schedule-templates/available-offerings': () => new Promise((resolve) => { finish = resolve }),
    })
    await openPage(user)
    await user.click(await screen.findByRole('button', { name: 'Open CS · Semester 4 · Group G1' }))
    await user.click(screen.getByRole('button', { name: 'Edit', exact: true }))
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled()
    finish(response('Offerings could not be loaded.', 503))
    expect(await screen.findByText('Offerings could not be loaded.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled()
    expect(callsTo(fetchMock, 'PATCH', '/schedule-templates')).toHaveLength(0)
  })

  it('edits existing slots without dropping other courses', async () => {
    const user = userEvent.setup()
    const fetchMock = mockApi({
      'GET /schedule-templates': () => response({ templates: [template()] }),
      'PATCH /schedule-templates/tp1': () => response({ template: template({ studyGroup: 'G3' }) }),
    })
    await openPage(user)
    await user.click(await screen.findByRole('button', { name: 'Open CS · Semester 4 · Group G1' }))
    await user.click(screen.getByRole('button', { name: 'Edit', exact: true }))
    expect(await screen.findByLabelText('CSEN 401 tutorial group')).toHaveValue('o1-t1')
    await user.clear(screen.getByLabelText('Study group'))
    await user.type(screen.getByLabelText('Study group'), 'G3')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Template saved.')).toBeInTheDocument()
    expect(JSON.parse(callsTo(fetchMock, 'PATCH', '/schedule-templates')[0][1].body)).toMatchObject({
      studyGroup: 'G3', entries: [{ offering: 'o1', lecture: 'o1-l1', tutorial: 'o1-t1', lab: null }],
    })
  })

  it('requires explicit removal of a course that became unavailable', async () => {
    const user = userEvent.setup()
    const fetchMock = mockApi({
      'GET /schedule-templates': () => response({ templates: [template()] }),
      'GET /schedule-templates/available-offerings': () => response({ offerings: [] }),
      'PATCH /schedule-templates/tp1': () => response({ template: template({ entries: [] }) }),
    })
    await openPage(user)
    await user.click(await screen.findByRole('button', { name: 'Open CS · Semester 4 · Group G1' }))
    await user.click(screen.getByRole('button', { name: 'Edit', exact: true }))
    await screen.findByRole('button', { name: 'Remove unavailable courses' })
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText(/Remove them explicitly before saving/)).toBeInTheDocument()
    expect(callsTo(fetchMock, 'PATCH', '/schedule-templates')).toHaveLength(0)
    await user.click(screen.getByRole('button', { name: 'Remove unavailable courses' }))
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Template saved.')).toBeInTheDocument()
  })
})
