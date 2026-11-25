import { useEffect, useState } from 'react'
import { getSubmittedPlans } from '../api/graduationPlanApi'
import { planStatus } from '../utils/graduationPlanDisplay'
import Alert from './ui/Alert'
import Badge from './ui/Badge'
import Button from './ui/Button'
import FormField from './ui/FormField'
import SelectField from './ui/SelectField'
import { formatDateTime } from '../utils/formatDate'

const EMPTY_FILTERS = { search: '', status: '', advisor: '', submittedFrom: '', submittedTo: '' }

const formatTime = (value) => (value ? formatDateTime(value) : '—')

// Req 110: submitted graduation plans and their statuses. The server decides which: an Advisor's own, or every
// submitted plan for a Coordinator. Private drafts never appear here.
// Req 111, 112: a Coordinator (`filterable`) narrows them by status, Advisor and submission date, and searches by
// student ID or Advisor name or GUC email.
function SubmittedPlansList({ token, onSessionExpired, onOpen, reloadKey, filterable = false }) {
  const [state, setState] = useState({ status: 'loading' })
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  // What is typed in the search box; it is only sent when the search is submitted.
  const [searchText, setSearchText] = useState('')
  const [options, setOptions] = useState({ statuses: [], advisors: [] })

  useEffect(() => {
    let cancelled = false
    getSubmittedPlans(token, filters)
      .then(({ plans, filterOptions }) => {
        if (cancelled) return
        if (filterOptions) setOptions(filterOptions)
        setState({ status: 'loaded', plans })
      })
      .catch((error) => {
        if (cancelled) return
        if (error.status === 401) onSessionExpired(error.message)
        else setState({ status: 'error', message: error.message })
      })
    return () => {
      cancelled = true
    }
  }, [token, reloadKey, filters, onSessionExpired])

  const setFilter = (name) => (event) => {
    setState({ status: 'loading' })
    setFilters((current) => ({ ...current, [name]: event.target.value }))
  }
  const submitSearch = (event) => {
    event.preventDefault()
    setState({ status: 'loading' })
    setFilters((current) => ({ ...current, search: searchText }))
  }
  const filtersActive = Object.values(filters).some(Boolean)

  return (
    <section aria-labelledby="submitted-heading">
      <h2 id="submitted-heading">Submitted plans</h2>
      {filterable && (
        <form className="form" role="search" onSubmit={submitSearch}>
          <FormField
            id="plan-search"
            label="Search"
            type="search"
            hint="Student ID (e.g. 61-1001), or the Advisor's name or GUC email."
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
          />
          <Button type="submit" variant="secondary">
            Search
          </Button>
        </form>
      )}
      {filterable && (
        <div className="advising-filters plan-filters">
          <SelectField
            id="plan-filter-status"
            label="Status"
            value={filters.status}
            onChange={setFilter('status')}
            options={options.statuses.map((value) => ({ value, label: planStatus(value).label }))}
            placeholder="All statuses"
          />
          <SelectField
            id="plan-filter-advisor"
            label="Advisor"
            value={filters.advisor}
            onChange={setFilter('advisor')}
            options={options.advisors.map((advisor) => ({ value: advisor.id, label: advisor.fullName }))}
            placeholder="All advisors"
          />
          <FormField
            id="plan-filter-from"
            label="Submitted from"
            type="date"
            value={filters.submittedFrom}
            onChange={setFilter('submittedFrom')}
          />
          <FormField
            id="plan-filter-to"
            label="Submitted to"
            type="date"
            value={filters.submittedTo}
            onChange={setFilter('submittedTo')}
          />
        </div>
      )}
      {filtersActive && (
        <Button
          variant="link"
          onClick={() => {
            setState({ status: 'loading' })
            setSearchText('')
            setFilters(EMPTY_FILTERS)
          }}
        >
          Clear search and filters
        </Button>
      )}
      {state.status === 'loading' && <p>Loading submitted plans...</p>}
      {state.status === 'error' && <Alert tone="error">{state.message}</Alert>}
      {state.status === 'loaded' && state.plans.length === 0 && (
        <p className="details-meta">{filtersActive ? 'No submitted plans match this search and filters.' : 'There are no submitted plans.'}</p>
      )}
      {state.status === 'loaded' && state.plans.length > 0 && (
        <div className="account-table-wrap">
          <table className="account-table">
            <thead>
              <tr>
                <th scope="col">Student</th>
                <th scope="col">Advisor</th>
                <th scope="col">Status</th>
                <th scope="col">Submitted</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {state.plans.map((plan) => {
                const status = planStatus(plan.status)
                return (
                  <tr key={plan.id}>
                    <td>
                      {plan.student.fullName} <span className="details-meta">{plan.student.studentId}</span>
                    </td>
                    <td>
                      {plan.advisor.fullName} <span className="details-meta">{plan.advisor.email}</span>
                    </td>
                    <td>
                      <Badge tone={status.tone}>{status.label}</Badge>
                    </td>
                    <td>{formatTime(plan.submittedAt)}</td>
                    <td className="account-table-action">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => onOpen(plan.id)}
                        aria-label={`Open the plan for ${plan.student.fullName}`}
                      >
                        Open
                      </Button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

export default SubmittedPlansList
