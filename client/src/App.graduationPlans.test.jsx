import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { advisorUser, seedSession, studentUser } from './test/helpers'

const coordinatorUser = { id: 'u3', fullName: 'Cora Coordinator', email: 'cora@guc.edu.eg', role: 'coordinator' }

// Every term carries the same limit: here a separately approved 12-hour limit (Req 59, 103).
const terms = [
  { season: 'Spring', academicYear: '2026/2027', label: 'Spring 2026/2027', creditLimit: 12 },
  { season: 'Summer', academicYear: '2026/2027', label: 'Summer 2026/2027', creditLimit: 12 },
  { season: 'Winter', academicYear: '2027/2028', label: 'Winter 2027/2028', creditLimit: 12 },
]
const csen901 = { id: 'c1', code: 'CSEN 901', name: 'Compilers', creditHours: 6, type: 'core', seasons: ['Spring'], prerequisites: [] }
const csen902 = {
  id: 'c2',
  code: 'CSEN 902',
  name: 'Distributed Systems',
  creditHours: 8,
  type: 'core',
  seasons: ['Summer', 'Winter'],
  prerequisites: [{ id: 'c1', code: 'CSEN 901' }],
}
const elective = { id: 'c3', code: 'CSEN 951', name: 'Machine Learning', creditHours: 4, type: 'elective', seasons: ['Spring'], prerequisites: [] }

const student = { id: 's1', fullName: 'Mariam Mine', studentId: '61-1001', email: 'mariam@student.guc.edu.eg', major: 'CS' }
const options = {
  student,
  terms,
  remainingCourses: [csen901, csen902],
  electives: [elective],
  electivesRequired: 0,
  existingPlanId: null,
  hasPlan: false,
}

const savedPlan = {
  id: 'p1',
  status: 'draft',
  student,
  advisor: { id: advisorUser.id, fullName: advisorUser.fullName, email: advisorUser.email },
  terms: [
    { ...terms[0], creditHours: 6, courses: [csen901] },
    { ...terms[1], creditHours: 0, courses: [] },
    { ...terms[2], creditHours: 8, courses: [csen902] },
  ],
  totalCreditHours: 14,
  unassignedCourses: [],
  electivesStillNeeded: 0,
}

const ok = (data, status = 200) => ({ ok: status < 400, status, json: async () => ({ success: true, data }) })
const failure = (error, status) => ({ ok: false, status, json: async () => ({ success: false, error }) })

// Routes each request by method and path to a response (or a function of the parsed body).
function mockApi(routes) {
  const fetchMock = vi.fn(async (url, init = {}) => {
    const path = new URL(url).pathname.replace(/^\/api/, '')
    const key = `${init.method ?? 'GET'} ${path}`
    const handler = routes[key]
    if (!handler) throw new Error(`Unexpected request: ${key}`)
    return typeof handler === 'function' ? handler(init.body ? JSON.parse(init.body) : undefined) : handler
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const studentsRoute = {
  'GET /advising-students': ok({ students: [student], filterOptions: {} }),
  'GET /graduation-plans/drafts': ok({ plans: [] }),
  'GET /graduation-plans': ok({ plans: [] }),
}
const inMain = () => within(screen.getByRole('main'))
const openPage = () => userEvent.click(screen.getByRole('button', { name: 'Graduation plans' }))

afterEach(() => vi.unstubAllGlobals())

describe('graduation plans (Req 103)', () => {
  it('is linked only for Advisors and Coordinators', () => {
    seedSession({ user: studentUser })
    const { unmount } = render(<App />)
    expect(screen.queryByRole('button', { name: 'Graduation plans' })).not.toBeInTheDocument()
    unmount()
    seedSession({ user: coordinatorUser })
    render(<App />)
    expect(screen.getByRole('button', { name: 'Graduation plans' })).toBeInTheDocument()
  })

  it("lists only the Advisor's assigned students and explains placement problems before saving", async () => {
    const fetchMock = mockApi({ ...studentsRoute, 'GET /graduation-plans/planning/s1': ok(options) })
    seedSession({ user: advisorUser })
    render(<App />)
    await openPage()

    await userEvent.selectOptions(await inMain().findByLabelText('Advising student'), 's1')
    expect(fetchMock.mock.calls.some(([url]) => url.includes(`/advising-students?advisor=${advisorUser.id}`))).toBe(true)

    // Req 106: an unfinished plan may be saved as a draft.
    const save = await inMain().findByRole('button', { name: 'Save draft' })
    expect(save).toBeEnabled()
    expect(inMain().getByText(/Not yet assigned: CSEN 901, CSEN 902\./)).toBeInTheDocument()

    await userEvent.selectOptions(inMain().getByLabelText('Term for CSEN 902'), 'Summer 2026/2027')
    expect(save).toBeDisabled()
    expect(inMain().getByText('CSEN 902 needs CSEN 901 completed or placed in an earlier term.')).toBeInTheDocument()

    await userEvent.selectOptions(inMain().getByLabelText('Term for CSEN 951'), 'Summer 2026/2027')
    expect(inMain().getByText('CSEN 951 is not offered in Summer.')).toBeInTheDocument()
    // 8 + 4 = 12 hours is exactly the limit, so it is allowed.
    expect(inMain().queryByText(/above its 12-hour limit/)).not.toBeInTheDocument()
    await userEvent.selectOptions(inMain().getByLabelText('Term for CSEN 901'), 'Summer 2026/2027')
    expect(inMain().getByText('Summer 2026/2027 has 18 credit hours, above its 12-hour limit.')).toBeInTheDocument()
  })

  it('creates the plan with every remaining course placed and shows it', async () => {
    let sent
    mockApi({
      ...studentsRoute,
      'GET /graduation-plans/planning/s1': ok(options),
      'POST /graduation-plans': (body) => {
        sent = body
        return ok({ plan: savedPlan }, 201)
      },
    })
    seedSession({ user: advisorUser })
    render(<App />)
    await openPage()
    await userEvent.selectOptions(await inMain().findByLabelText('Advising student'), 's1')

    await userEvent.selectOptions(await inMain().findByLabelText('Term for CSEN 901'), 'Spring 2026/2027')
    await userEvent.selectOptions(inMain().getByLabelText('Term for CSEN 902'), 'Winter 2027/2028')
    expect(inMain().getByText('6 / 12 credit hours', { selector: 'span' })).toBeInTheDocument()
    await userEvent.click(inMain().getByRole('button', { name: 'Save draft' }))

    expect(sent).toEqual({
      studentId: 's1',
      terms: [
        { season: 'Spring', academicYear: '2026/2027', courses: ['c1'] },
        { season: 'Summer', academicYear: '2026/2027', courses: [] },
        { season: 'Winter', academicYear: '2027/2028', courses: ['c2'] },
      ],
    })
    expect(await inMain().findByText('Graduation plan saved as a private draft.')).toBeInTheDocument()
    const winter = inMain().getByRole('region', { name: 'Winter 2027/2028' })
    expect(within(winter).getByText('CSEN 902')).toBeInTheDocument()
  })

  it("shows the server's reason when saving fails", async () => {
    mockApi({
      ...studentsRoute,
      'GET /graduation-plans/planning/s1': ok({ ...options, remainingCourses: [csen901], electives: [] }),
      'POST /graduation-plans': failure('This student already has a graduation plan.', 409),
    })
    seedSession({ user: advisorUser })
    render(<App />)
    await openPage()
    await userEvent.selectOptions(await inMain().findByLabelText('Advising student'), 's1')
    await userEvent.selectOptions(await inMain().findByLabelText('Term for CSEN 901'), 'Spring 2026/2027')
    await userEvent.click(inMain().getByRole('button', { name: 'Save draft' }))
    expect(await inMain().findByText('This student already has a graduation plan.')).toBeInTheDocument()
  })

  it('lists my private drafts and opens one (Req 106)', async () => {
    mockApi({
      ...studentsRoute,
      'GET /graduation-plans/drafts': ok({
        plans: [{ id: 'p1', status: 'draft', student, advisor: savedPlan.advisor, totalCreditHours: 14, updatedAt: '2026-11-01T10:00:00Z' }],
      }),
      'GET /graduation-plans/p1': ok({ plan: { ...savedPlan, unassignedCourses: [csen902] } }),
    })
    seedSession({ user: advisorUser })
    render(<App />)
    await openPage()

    expect(await inMain().findByText(/only you can see them/)).toBeInTheDocument()
    await userEvent.click(await inMain().findByRole('button', { name: 'Open the draft for Mariam Mine' }))
    expect(await inMain().findByRole('heading', { name: 'Plan for Mariam Mine' })).toBeInTheDocument()
    expect(inMain().getByText('Not yet assigned: CSEN 902.')).toBeInTheDocument()
  })

  it('edits my draft and saves the changes (Req 104)', async () => {
    let sent
    mockApi({
      ...studentsRoute,
      'GET /graduation-plans/drafts': ok({
        plans: [{ id: 'p1', status: 'draft', student, advisor: savedPlan.advisor, totalCreditHours: 14, updatedAt: '2026-11-01T10:00:00Z' }],
      }),
      'GET /graduation-plans/p1': ok({ plan: savedPlan }),
      'GET /graduation-plans/planning/s1': ok({ ...options, hasPlan: true, existingPlanId: 'p1' }),
      'PATCH /graduation-plans/p1': (body) => {
        sent = body
        return ok({ plan: { ...savedPlan, terms: [savedPlan.terms[0], { ...savedPlan.terms[1], courses: [csen902], creditHours: 8 }, { ...savedPlan.terms[2], courses: [], creditHours: 0 }] } })
      },
    })
    seedSession({ user: advisorUser })
    render(<App />)
    await openPage()
    await userEvent.click(await inMain().findByRole('button', { name: 'Open the draft for Mariam Mine' }))
    await userEvent.click(await inMain().findByRole('button', { name: 'Edit draft' }))

    const select = await inMain().findByLabelText('Term for CSEN 902')
    expect(select).toHaveValue('Winter 2027/2028')
    await userEvent.selectOptions(select, 'Summer 2026/2027')
    await userEvent.click(inMain().getByRole('button', { name: 'Save changes' }))

    expect(sent.terms[1]).toEqual({ season: 'Summer', academicYear: '2026/2027', courses: ['c2'] })
    expect(await inMain().findByText('Draft updated.')).toBeInTheDocument()
    expect(within(inMain().getByRole('region', { name: 'Summer 2026/2027' })).getByText('CSEN 902')).toBeInTheDocument()
  })

  it('offers no edit for a plan that is no longer a draft (Req 104)', async () => {
    mockApi({
      ...studentsRoute,
      'GET /graduation-plans/drafts': ok({
        plans: [{ id: 'p1', status: 'draft', student, advisor: savedPlan.advisor, totalCreditHours: 14, updatedAt: '2026-11-01T10:00:00Z' }],
      }),
      'GET /graduation-plans/p1': ok({ plan: { ...savedPlan, status: 'submitted' } }),
    })
    seedSession({ user: advisorUser })
    render(<App />)
    await openPage()
    await userEvent.click(await inMain().findByRole('button', { name: 'Open the draft for Mariam Mine' }))
    expect(await inMain().findByText('Submitted')).toBeInTheDocument()
    expect(inMain().queryByRole('button', { name: 'Edit draft' })).not.toBeInTheDocument()
  })

  it('deletes my draft after confirming (Req 105)', async () => {
    let deleted = false
    let draftList = [{ id: 'p1', status: 'draft', student, advisor: savedPlan.advisor, totalCreditHours: 14, updatedAt: '2026-11-01T10:00:00Z' }]
    mockApi({
      ...studentsRoute,
      'GET /graduation-plans/drafts': () => ok({ plans: draftList }),
      'GET /graduation-plans/p1': ok({ plan: savedPlan }),
      'DELETE /graduation-plans/p1': () => {
        deleted = true
        draftList = []
        return ok({ deleted: true })
      },
    })
    seedSession({ user: advisorUser })
    render(<App />)
    await openPage()
    await userEvent.click(await inMain().findByRole('button', { name: 'Open the draft for Mariam Mine' }))

    await userEvent.click(await inMain().findByRole('button', { name: 'Delete draft' }))
    await userEvent.click(inMain().getByRole('button', { name: 'Keep draft' }))
    expect(deleted).toBe(false)

    await userEvent.click(inMain().getByRole('button', { name: 'Delete draft' }))
    await userEvent.click(inMain().getByRole('button', { name: 'Yes, delete draft' }))
    expect(await inMain().findByText('The draft for Mariam Mine was deleted.')).toBeInTheDocument()
    expect(deleted).toBe(true)
    expect(await inMain().findByText('You have no drafts.')).toBeInTheDocument()
    expect(inMain().queryByRole('heading', { name: 'Plan for Mariam Mine' })).not.toBeInTheDocument()
  })

  it('submits a complete draft, after which it is read-only (Req 107)', async () => {
    let draftList = [{ id: 'p1', status: 'draft', student, advisor: savedPlan.advisor, totalCreditHours: 14, updatedAt: '2026-11-01T10:00:00Z' }]
    mockApi({
      ...studentsRoute,
      'GET /graduation-plans/drafts': () => ok({ plans: draftList }),
      'GET /graduation-plans/p1': ok({ plan: savedPlan }),
      'POST /graduation-plans/p1/submit': () => {
        draftList = []
        return ok({ plan: { ...savedPlan, status: 'submitted', submittedAt: '2026-11-02T10:00:00Z' } })
      },
    })
    seedSession({ user: advisorUser })
    render(<App />)
    await openPage()
    await userEvent.click(await inMain().findByRole('button', { name: 'Open the draft for Mariam Mine' }))
    await userEvent.click(await inMain().findByRole('button', { name: 'Submit plan' }))

    expect(await inMain().findByText(/Plan submitted\. It is now read-only/)).toBeInTheDocument()
    expect(inMain().getByText('Submitted')).toBeInTheDocument()
    expect(inMain().queryByRole('button', { name: 'Edit draft' })).not.toBeInTheDocument()
    expect(inMain().queryByRole('button', { name: 'Delete draft' })).not.toBeInTheDocument()
    expect(await inMain().findByText('You have no drafts.')).toBeInTheDocument()
  })

  it('cannot submit while a remaining course is unassigned (Req 107)', async () => {
    mockApi({
      ...studentsRoute,
      'GET /graduation-plans/drafts': ok({
        plans: [{ id: 'p1', status: 'draft', student, advisor: savedPlan.advisor, totalCreditHours: 6, updatedAt: '2026-11-01T10:00:00Z' }],
      }),
      'GET /graduation-plans/p1': ok({ plan: { ...savedPlan, unassignedCourses: [csen902] } }),
    })
    seedSession({ user: advisorUser })
    render(<App />)
    await openPage()
    await userEvent.click(await inMain().findByRole('button', { name: 'Open the draft for Mariam Mine' }))
    expect(await inMain().findByRole('button', { name: 'Submit plan' })).toBeDisabled()
    expect(inMain().getByText('Assign every remaining course and choose the required electives before submitting.')).toBeInTheDocument()
  })

  it('cannot submit until the plan has the two required electives (Req 107)', async () => {
    mockApi({
      ...studentsRoute,
      'GET /graduation-plans/drafts': ok({
        plans: [{ id: 'p1', status: 'draft', student, advisor: savedPlan.advisor, totalCreditHours: 14, updatedAt: '2026-11-01T10:00:00Z' }],
      }),
      'GET /graduation-plans/p1': ok({ plan: { ...savedPlan, electivesStillNeeded: 1 } }),
    })
    seedSession({ user: advisorUser })
    render(<App />)
    await openPage()
    await userEvent.click(await inMain().findByRole('button', { name: 'Open the draft for Mariam Mine' }))
    expect(await inMain().findByRole('button', { name: 'Submit plan' })).toBeDisabled()
    expect(inMain().getByText('Choose 1 more elective: the curriculum requires two.')).toBeInTheDocument()
  })

  it('asks for the required electives while planning, and still saves a draft without them', async () => {
    mockApi({ ...studentsRoute, 'GET /graduation-plans/planning/s1': ok({ ...options, electivesRequired: 1 }) })
    seedSession({ user: advisorUser })
    render(<App />)
    await openPage()
    await userEvent.selectOptions(await inMain().findByLabelText('Advising student'), 's1')

    expect(await inMain().findByText('Electives (choose 1)')).toBeInTheDocument()
    expect(inMain().getByText('Choose 1 more elective: the curriculum requires two.')).toBeInTheDocument()
    expect(inMain().getByRole('button', { name: 'Save draft' })).toBeEnabled()
    await userEvent.selectOptions(inMain().getByLabelText('Term for CSEN 951'), 'Spring 2026/2027')
    expect(inMain().queryByText(/more elective/)).not.toBeInTheDocument()
  })

  it("shows no limit and refuses placements while the student's allowance is unknown", async () => {
    const unknown = terms.map((term) => ({ ...term, creditLimit: null }))
    mockApi({ ...studentsRoute, 'GET /graduation-plans/planning/s1': ok({ ...options, terms: unknown }) })
    seedSession({ user: advisorUser })
    render(<App />)
    await openPage()
    await userEvent.selectOptions(await inMain().findByLabelText('Advising student'), 's1')

    expect((await inMain().findAllByText('0 / — credit hours', { selector: 'span' })).length).toBe(3)
    await userEvent.selectOptions(inMain().getByLabelText('Term for CSEN 901'), 'Spring 2026/2027')
    expect(inMain().getByText(/credit-hour allowance is unknown/)).toBeInTheDocument()
    expect(inMain().queryByText('Over limit')).not.toBeInTheDocument()
    expect(inMain().getByRole('button', { name: 'Save draft' })).toBeDisabled()
  })

  it('shows a Coordinator the submitted plans and their statuses, without drafts or planning (Req 110)', async () => {
    const fetchMock = mockApi({
      'GET /graduation-plans': ok({
        plans: [
          { ...savedPlan, status: 'submitted', submittedAt: '2026-11-02T10:00:00Z' },
          { ...savedPlan, id: 'p2', status: 'accepted', student: { ...student, id: 's2', fullName: 'Omar Other' }, submittedAt: '2026-10-02T10:00:00Z' },
        ],
      }),
      'GET /graduation-plans/p1': ok({ plan: { ...savedPlan, status: 'submitted' } }),
    })
    seedSession({ user: coordinatorUser })
    render(<App />)
    await openPage()

    const rows = (await inMain().findAllByRole('row')).slice(1)
    expect(rows).toHaveLength(2)
    expect(within(rows[0]).getByText('Submitted', { selector: '.badge' })).toBeInTheDocument()
    expect(within(rows[0]).getByText('Adam Advisor')).toBeInTheDocument()
    expect(within(rows[1]).getByText('Accepted')).toBeInTheDocument()
    expect(inMain().queryByRole('heading', { name: 'My drafts' })).not.toBeInTheDocument()
    expect(inMain().queryByLabelText('Advising student')).not.toBeInTheDocument()

    await userEvent.click(inMain().getByRole('button', { name: 'Open the plan for Mariam Mine' }))
    expect(await inMain().findByRole('heading', { name: 'Plan for Mariam Mine' })).toBeInTheDocument()
    expect(inMain().queryByRole('button', { name: 'Edit draft' })).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.map(([url]) => new URL(url).pathname)).not.toContain('/api/graduation-plans/drafts')
  })

  it('shows an Advisor the plans they submitted (Req 110)', async () => {
    mockApi({
      ...studentsRoute,
      'GET /graduation-plans': ok({ plans: [{ ...savedPlan, status: 'submitted', submittedAt: '2026-11-02T10:00:00Z' }] }),
    })
    seedSession({ user: advisorUser })
    render(<App />)
    await openPage()
    const submitted = within(await inMain().findByRole('region', { name: 'Submitted plans' }))
    expect(await submitted.findByText('Submitted', { selector: '.badge' })).toBeInTheDocument()
    expect(submitted.getByText('Mariam Mine')).toBeInTheDocument()
  })

  it('lets a Coordinator filter submitted plans by status, Advisor and submission date (Req 111)', async () => {
    const queries = []
    const filterOptions = { statuses: ['submitted', 'accepted'], advisors: [{ id: 'a1', fullName: 'Adam Advisor', email: 'adam@guc.edu.eg' }] }
    const fetchMock = vi.fn(async (url) => {
      const parsed = new URL(url)
      queries.push(parsed.search)
      const accepted = parsed.searchParams.get('status') === 'accepted'
      return ok({ plans: accepted ? [] : [{ ...savedPlan, status: 'submitted', submittedAt: '2026-11-02T10:00:00Z' }], filterOptions })
    })
    vi.stubGlobal('fetch', fetchMock)
    seedSession({ user: coordinatorUser })
    render(<App />)
    await openPage()

    expect(await inMain().findByText('Mariam Mine')).toBeInTheDocument()
    await userEvent.selectOptions(inMain().getByLabelText('Status'), 'accepted')
    expect(await inMain().findByText('No submitted plans match this search and filters.')).toBeInTheDocument()

    await userEvent.selectOptions(inMain().getByLabelText('Advisor'), 'a1')
    await userEvent.type(inMain().getByLabelText('Submitted from'), '2026-11-01')
    await userEvent.type(inMain().getByLabelText('Submitted to'), '2026-11-30')
    const last = new URLSearchParams(queries.at(-1))
    expect(Object.fromEntries(last)).toEqual({
      status: 'accepted',
      advisor: 'a1',
      submittedFrom: '2026-11-01',
      submittedTo: '2026-11-30',
    })

    await userEvent.click(inMain().getByRole('button', { name: 'Clear search and filters' }))
    expect(await inMain().findByText('Mariam Mine')).toBeInTheDocument()
    expect(queries.at(-1)).toBe('')
  })

  it('shows no filters to an Advisor (Req 111)', async () => {
    mockApi(studentsRoute)
    seedSession({ user: advisorUser })
    render(<App />)
    await openPage()
    expect(await inMain().findByText('There are no submitted plans.')).toBeInTheDocument()
    expect(inMain().queryByLabelText('Submitted from')).not.toBeInTheDocument()
  })

  it("lets a Coordinator search submitted plans by student ID or Advisor's name or email (Req 112)", async () => {
    const queries = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        const parsed = new URL(url)
        queries.push(Object.fromEntries(parsed.searchParams))
        const plans = parsed.searchParams.get('search') === 'nobody' ? [] : [{ ...savedPlan, status: 'submitted' }]
        return ok({ plans, filterOptions: { statuses: ['submitted', 'accepted'], advisors: [] } })
      }),
    )
    seedSession({ user: coordinatorUser })
    render(<App />)
    await openPage()
    expect(await inMain().findByText('Mariam Mine')).toBeInTheDocument()

    await userEvent.type(inMain().getByRole('searchbox', { name: 'Search' }), 'adam@guc')
    expect(queries).toHaveLength(1)
    await userEvent.click(inMain().getByRole('button', { name: 'Search' }))
    expect(await inMain().findByText('Mariam Mine')).toBeInTheDocument()
    expect(queries.at(-1)).toEqual({ search: 'adam@guc' })

    await userEvent.clear(inMain().getByRole('searchbox', { name: 'Search' }))
    await userEvent.type(inMain().getByRole('searchbox', { name: 'Search' }), 'nobody{Enter}')
    expect(await inMain().findByText('No submitted plans match this search and filters.')).toBeInTheDocument()

    await userEvent.click(inMain().getByRole('button', { name: 'Clear search and filters' }))
    expect(await inMain().findByText('Mariam Mine')).toBeInTheDocument()
    expect(inMain().getByRole('searchbox', { name: 'Search' })).toHaveValue('')
  })

  describe('Coordinator decisions (Req 113)', () => {
    const submitted = { ...savedPlan, status: 'submitted', submittedAt: '2026-11-02T10:00:00Z', reviewHistory: [] }
    const openSubmitted = async (routes) => {
      let listed = [submitted]
      let sent
      mockApi({
        'GET /graduation-plans': () => ok({ plans: listed, filterOptions: { statuses: [], advisors: [] } }),
        'GET /graduation-plans/p1': ok({ plan: submitted }),
        'POST /graduation-plans/p1/decision': (body) => {
          sent = body
          listed = body.decision === 'accept' ? [{ ...submitted, status: 'accepted' }] : []
          return routes(body)
        },
      })
      seedSession({ user: coordinatorUser })
      render(<App />)
      await openPage()
      await userEvent.click(await inMain().findByRole('button', { name: 'Open the plan for Mariam Mine' }))
      return () => sent
    }

    it('requires a response note', async () => {
      const sent = await openSubmitted(() => ok({ plan: submitted }))
      await userEvent.click(await inMain().findByRole('button', { name: 'Accept plan' }))
      expect(inMain().getByText('Write a response note for the Advisor.')).toBeInTheDocument()
      expect(sent()).toBeUndefined()
    })

    it('accepts a plan with a note and shows the response', async () => {
      const review = { decision: 'accepted', note: 'Feasible.', decidedBy: { fullName: 'Cora Coordinator' }, decidedAt: '2026-11-03T10:00:00Z' }
      const sent = await openSubmitted(() => ok({ plan: { ...submitted, status: 'accepted', reviewHistory: [review] } }))
      await userEvent.type(await inMain().findByLabelText('Response note'), 'Feasible.')
      await userEvent.click(inMain().getByRole('button', { name: 'Accept plan' }))

      expect(await inMain().findByText('The plan for Mariam Mine was accepted.')).toBeInTheDocument()
      expect(sent()).toEqual({ decision: 'accept', note: 'Feasible.' })
      const responses = within(inMain().getByRole('region', { name: 'Coordinator responses' }))
      expect(responses.getByText('Feasible.')).toBeInTheDocument()
      expect(inMain().queryByRole('button', { name: 'Accept plan' })).not.toBeInTheDocument()
    })

    it('rejects a plan, which returns it to the Advisor and closes it', async () => {
      await openSubmitted(() => ok({ plan: { ...submitted, status: 'draft', submittedAt: null } }))
      await userEvent.type(await inMain().findByLabelText('Response note'), 'Too heavy in Summer.')
      await userEvent.click(inMain().getByRole('button', { name: 'Reject plan' }))

      expect(await inMain().findByText('The plan for Mariam Mine was rejected and returned to Adam Advisor.')).toBeInTheDocument()
      expect(inMain().queryByRole('heading', { name: 'Plan for Mariam Mine' })).not.toBeInTheDocument()
      expect(await inMain().findByText('There are no submitted plans.')).toBeInTheDocument()
    })

    it("shows the server's reason when the decision fails", async () => {
      await openSubmitted(() => failure('This plan has already been decided.', 409))
      await userEvent.type(await inMain().findByLabelText('Response note'), 'Yes.')
      await userEvent.click(inMain().getByRole('button', { name: 'Accept plan' }))
      expect(await inMain().findByText('This plan has already been decided.')).toBeInTheDocument()
    })
  })

  it('shows the Advisor why their plan was rejected (Req 113)', async () => {
    const review = { decision: 'rejected', note: 'Too heavy in Summer.', decidedBy: { fullName: 'Cora Coordinator' }, decidedAt: '2026-11-03T10:00:00Z' }
    mockApi({
      ...studentsRoute,
      'GET /graduation-plans/drafts': ok({
        plans: [{ id: 'p1', status: 'draft', student, advisor: savedPlan.advisor, totalCreditHours: 14, updatedAt: '2026-11-03T10:00:00Z' }],
      }),
      'GET /graduation-plans/p1': ok({ plan: { ...savedPlan, reviewHistory: [review] } }),
    })
    seedSession({ user: advisorUser })
    render(<App />)
    await openPage()
    await userEvent.click(await inMain().findByRole('button', { name: 'Open the draft for Mariam Mine' }))
    const responses = within(await inMain().findByRole('region', { name: 'Coordinator responses' }))
    expect(responses.getByText('Rejected')).toBeInTheDocument()
    expect(responses.getByText('Too heavy in Summer.')).toBeInTheDocument()
    expect(inMain().queryByRole('button', { name: 'Accept plan' })).not.toBeInTheDocument()
  })
})
