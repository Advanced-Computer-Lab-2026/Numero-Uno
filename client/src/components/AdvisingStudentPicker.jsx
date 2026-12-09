import { useState } from 'react'
import { getTranscriptStudents } from '../api/advisingStudentApi'
import { initials } from '../utils/initials'
import Alert from './ui/Alert'
import Button from './ui/Button'
import { SearchField } from './SearchControls'

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`

// Advisors and Coordinators pick the advising student first; an Advising Student always sees their own record.
function AdvisingStudentPicker({ token, selectedId, onSelect, onSessionExpired, searchId, openLabel }) {
  const [search, setSearch] = useState('')
  const [result, setResult] = useState(null)
  const [searching, setSearching] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    const query = search.trim()
    setSearching(true)
    setResult(null)
    try {
      const { students = [] } = await getTranscriptStudents(token, query)
      setResult({ query, students })
      if (students.length === 1) onSelect(students[0].id)
    } catch (err) {
      if (err.status === 401) onSessionExpired?.(err.message)
      else setResult({ query, error: err.message })
    } finally {
      setSearching(false)
    }
  }

  return (
    <div className="records-student-lookup">
      <form className="search-toolbar" role="search" onSubmit={submit}>
        <SearchField
          id={searchId}
          label="Search advising students"
          placeholder="Student ID, full name or GUC email"
          hint="Search by student ID (e.g. 58-1001), name or GUC email. A single match opens automatically."
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <Button type="submit" loading={searching} loadingText="Searching…">
          Search
        </Button>
      </form>
      {result?.error && <Alert tone="error">{result.error}</Alert>}
      {result && !result.error && (
        <p className="records-search-status" role="status">
          {result.students.length === 0
            ? `No advising students found${result.query ? ` for “${result.query}”` : ''}.`
            : `${plural(result.students.length, 'student')} found.${result.students.length > 1 ? ' Choose one below.' : ''}`}
        </p>
      )}
      {result?.students?.length > 1 && (
        <ul className="records-search-results" aria-label="Matching advising students">
          {result.students.slice(0, 20).map((item) => (
            <li key={item.id}>
              <Button
                variant="secondary"
                aria-label={`${openLabel} for ${item.fullName} (${item.studentId || 'No student ID'})`}
                aria-pressed={selectedId === item.id}
                onClick={() => onSelect(item.id)}
              >
                <span className="records-result-avatar" aria-hidden="true">
                  {initials(item.fullName)}
                </span>
                <span className="records-result-identity">
                  <strong>{item.fullName}</strong>
                  <span>{[item.studentId, item.email].filter(Boolean).join(' · ')}</span>
                </span>
                <span className="records-result-action">{selectedId === item.id ? 'Selected' : 'Open →'}</span>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export default AdvisingStudentPicker
