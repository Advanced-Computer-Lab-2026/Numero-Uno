
import { useEffect, useMemo, useState } from 'react'
import {
  getTranscriptStudents,
  getTranscriptAcademicYears,
  getStudentTranscript,
  downloadTranscriptPdf,
} from '../api/advisingStudentApi'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import FormField from '../components/ui/FormField'
import SelectField from '../components/ui/SelectField'
import { initials } from '../utils/initials'
import '../components/AcademicHistory.css'
import './TranscriptPage.css'

const SEASONS = ['Winter', 'Spring', 'Summer']

const EXAM_SESSIONS = [
  { key: 'regular', label: 'Regular' },
  { key: 'first-makeup', label: 'First makeup' },
  { key: 'second-makeup', label: 'Second makeup' },
]

const display = (value) =>
  value === null || value === undefined || value === ''
    ? '—'
    : value

// "B+", "F", "Current" or "Unattended" for one exam session's result.
const formatResult = (result) => {
  if (!result) return '—'
  if (result.grade) return result.grade
  return result.status.charAt(0).toUpperCase() + result.status.slice(1)
}

// The result that counts for a course: its latest exam session with a recorded result.
const finalResult = (results) =>
  [...EXAM_SESSIONS].reverse().map((session) => results?.[session.key]).find(Boolean) ?? null

// Colour of a result badge: passed green, failed red, in progress blue, unattended grey.
const resultTone = (result) => {
  if (!result) return 'none'
  if (result.status === 'failed' || result.grade === 'F') return 'failed'
  if (result.status === 'unattended') return 'unattended'
  if (result.status === 'current') return 'current'
  return 'passed'
}

// A result's badge colour: a letter grade by its letter (A green, B blue, C amber, D orange, F red), otherwise by
// status (current blue, failed red, unattended grey). Shared colours with the academic records page.
const badgeTone = (result) => {
  if (!result) return 'none'
  if (result.grade) {
    const letter = String(result.grade).trim().charAt(0).toUpperCase()
    return { A: 'a', B: 'b', C: 'c', D: 'd', F: 'f' }[letter] ?? 'none'
  }
  return { current: 'b', failed: 'f', unattended: 'none' }[result.status] ?? 'none'
}

function ResultBadge({ result, solid = false }) {
  if (!result) return <span className="tx-dash" aria-label="No result">—</span>
  return (
    <span className={`history-grade grade-${badgeTone(result)}${solid ? ' tx-final' : ' tx-soft'}`}>
      {formatResult(result)}
    </span>
  )
}

const SEASON_ICONS = {
  Winter: <><path d="M12 2v20M2 12h20M5 5l14 14M19 5 5 19" /></>,
  Spring: <><path d="M12 22V12" /><path d="M12 12C12 7 8 4 4 4c0 5 3 8 8 8Z" /><path d="M12 12c0-5 4-8 8-8 0 5-3 8-8 8Z" /></>,
  Summer: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>,
}

const Icon = ({ children, size = 20 }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill="none" stroke="currentColor"
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{children}</svg>
)

const getStudentId = (student) =>
  student?.id ?? student?._id ?? student?.userId ?? ''

function TranscriptPage({ user, token, onSessionExpired }) {
  const role = user?.role
  const isAdvisingStudent = role === 'advising_student'
  const canSelectStudent = ['advisor', 'coordinator'].includes(role)

  const ownStudentId = getStudentId(user)

  const [students, setStudents] = useState([])
  const [studentSearch, setStudentSearch] = useState('')
  const [selectedStudentId, setSelectedStudentId] = useState(
    isAdvisingStudent ? ownStudentId : '',
  )

  const [years, setYears] = useState([])
  const [selectedYear, setSelectedYear] = useState('')
  const [transcript, setTranscript] = useState(null)

  const [studentsLoading, setStudentsLoading] = useState(false)
  const [yearsLoading, setYearsLoading] = useState(false)
  const [transcriptLoading, setTranscriptLoading] = useState(false)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [downloading, setDownloading] = useState(false)

  const selectedStudent = useMemo(
    () => students.find((student) => getStudentId(student) === selectedStudentId),
    [students, selectedStudentId],
  )

  // Advisors and Coordinators can search for an advising student.
  useEffect(() => {
    if (!canSelectStudent) return

    let cancelled = false

    async function loadStudents() {
      setStudentsLoading(true)
      setError('')

      try {
        const response = await getTranscriptStudents(token, studentSearch)
        if (cancelled) return

        setStudents(response.students ?? [])
      } catch (err) {
        if (cancelled) return

        if (err?.status === 401) {
          onSessionExpired?.('Your session has expired. Please log in again.')
          return
        }

        setError(err.message || 'Could not load advising students.')
      } finally {
        if (!cancelled) setStudentsLoading(false)
      }
    }

    loadStudents()

    return () => {
      cancelled = true
    }
  }, [token, canSelectStudent, studentSearch, reloadKey, onSessionExpired])

  // Load the academic years attended by the selected student.
  useEffect(() => {
    if (!selectedStudentId) return

    let cancelled = false

    async function loadYears() {
      setYearsLoading(true)
      setError('')

      try {
        const response = await getTranscriptAcademicYears(
          token,
          selectedStudentId,
        )

        if (cancelled) return

        const availableYears = response.years ?? []
        setYears(availableYears)

        if (availableYears.length > 0) {
          setSelectedYear(String(availableYears[0]))
        }
      } catch (err) {
        if (cancelled) return

        if (err?.status === 401) {
          onSessionExpired?.('Your session has expired. Please log in again.')
          return
        }

        setError(err.message || 'Could not load academic years.')
      } finally {
        if (!cancelled) setYearsLoading(false)
      }
    }

    loadYears()

    return () => {
      cancelled = true
    }
  }, [token, selectedStudentId, onSessionExpired])

  // Load the transcript for the selected academic year.
  useEffect(() => {
    if (!selectedStudentId || !selectedYear) return

    let cancelled = false

    async function loadTranscript() {
      setTranscriptLoading(true)
      setError('')

      try {
        const response = await getStudentTranscript(
          token,
          selectedStudentId,
          selectedYear,
        )

        if (!cancelled) setTranscript(response.transcript)
      } catch (err) {
        if (cancelled) return

        if (err?.status === 401) {
          onSessionExpired?.('Your session has expired. Please log in again.')
          return
        }

        setError(err.message || 'Could not load the transcript.')
      } finally {
        if (!cancelled) setTranscriptLoading(false)
      }
    }

    loadTranscript()

    return () => {
      cancelled = true
    }
  }, [token, selectedStudentId, selectedYear, onSessionExpired])

  // Picking another student or year clears what was shown; the effects above then load the new data.
  const handleStudentChange = (studentId) => {
    setSelectedStudentId(studentId)
    setYears([])
    setSelectedYear('')
    setTranscript(null)
  }

  const handleYearChange = (year) => {
    setSelectedYear(year)
    setTranscript(null)
  }

  // Req 56: save the displayed transcript as a PDF.
  const handleDownload = async () => {
    setDownloading(true)
    setError('')
    try {
      const blob = await downloadTranscriptPdf(token, selectedStudentId, selectedYear)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `transcript-${transcript?.student?.studentId ?? selectedStudentId}-${selectedYear.replace('/', '-')}.pdf`
      link.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      if (err?.status === 401) {
        onSessionExpired?.('Your session has expired. Please log in again.')
        return
      }
      setError(err.message || 'Could not download the transcript.')
    } finally {
      setDownloading(false)
    }
  }

  const groupedRecords = transcript?.groupedRecords ?? {}

  const hasRecords = SEASONS.some(
    (season) => Object.keys(groupedRecords[season] ?? {}).length > 0,
  )

  const studentOptions = students.map((student) => ({
    value: getStudentId(student),
    label: `${student.fullName ?? 'Unnamed student'}${student.studentId ? ` (${student.studentId})` : ''}`,
  }))

  const yearPlaceholder = yearsLoading
    ? 'Loading academic years…'
    : years.length === 0
      ? 'No academic years available'
      : 'Select an academic year'

  const studentName = transcript?.student?.fullName ?? selectedStudent?.fullName ?? user?.fullName
  const studentCode = transcript?.student?.studentId ?? selectedStudent?.studentId

  // The year at a glance: how many courses, their credit hours, and how many ended passed or need a retake.
  const allCourses = SEASONS.flatMap((season) => Object.values(groupedRecords[season] ?? {}))
  const summary = allCourses.reduce(
    (totals, entry) => {
      const tone = resultTone(finalResult(entry.results))
      totals.courses += 1
      totals.creditHours += Number(entry.course.creditHours) || 0
      if (tone === 'passed') totals.passed += 1
      if (tone === 'failed' || tone === 'unattended') totals.retake += 1
      if (tone === 'current') totals.current += 1
      return totals
    },
    { courses: 0, creditHours: 0, passed: 0, retake: 0, current: 0 },
  )
  const studentMajor = transcript?.student?.major

  return (
    <main className="page page-top transcript-page">
      <Card wide className="card-transcript transcript-controls">
        <div className="transcript-controls-head">
          <div>
            <h1>Academic transcript</h1>
            <p className="subtitle">
              {isAdvisingStudent
                ? 'Your results for a selected academic year, including makeup results where applicable.'
                : 'Choose an advising student and an academic year to view the results, including makeup results where applicable.'}
            </p>
          </div>
        </div>

        {error && <Alert tone="error">{error}</Alert>}

        <div className={`transcript-filters${canSelectStudent ? '' : ' transcript-filters-single'}`}>
          {canSelectStudent && (
            <>
              <form
                className="transcript-search"
                role="search"
                onSubmit={(event) => {
                  event.preventDefault()
                  setReloadKey((value) => value + 1)
                }}
              >
                <FormField
                  id="transcript-student-search"
                  label="Search advising students"
                  type="search"
                  hint="Student ID (e.g. 64-12345), full name or GUC email."
                  value={studentSearch}
                  onChange={(event) => setStudentSearch(event.target.value)}
                />
                <Button type="submit" variant="secondary" disabled={studentsLoading}>
                  {studentsLoading ? 'Searching…' : 'Search'}
                </Button>
              </form>

              <SelectField
                id="transcript-student"
                label="Advising student"
                value={selectedStudentId}
                onChange={(event) => handleStudentChange(event.target.value)}
                disabled={studentsLoading}
                options={studentOptions}
                placeholder={studentOptions.length === 0 && !studentsLoading ? 'No matching students' : 'Select a student'}
              />
            </>
          )}

          <SelectField
            id="transcript-year"
            label="Academic year"
            value={selectedYear}
            onChange={(event) => handleYearChange(event.target.value)}
            disabled={!selectedStudentId || yearsLoading || years.length === 0}
            options={years.map((year) => ({ value: String(year), label: year }))}
            placeholder={yearPlaceholder}
          />
        </div>
      </Card>

      {canSelectStudent && !selectedStudentId && !error && (
        <Card wide className="card-transcript transcript-empty-state">
          <h2>No student selected</h2>
          <p>Search by student ID, name or GUC email, then pick the student and an academic year to see their transcript.</p>
        </Card>
      )}

      {transcriptLoading && (
        <Card wide className="card-transcript tx-loading" aria-busy="true">
          <span className="visually-hidden">Loading transcript…</span>
          <div className="tx-skel tx-skel-banner" />
          <div className="tx-skel-row">
            <div className="tx-skel tx-skel-tile" /><div className="tx-skel tx-skel-tile" />
            <div className="tx-skel tx-skel-tile" /><div className="tx-skel tx-skel-tile" />
          </div>
          <div className="tx-skel tx-skel-table" />
        </Card>
      )}

      {!transcriptLoading && transcript && (
        <Card wide className="card-transcript transcript-document">
          <header className="tx-banner">
            <div className="tx-banner-text">
              <p className="tx-kicker">German University in Cairo · Academic transcript</p>
              <h2>Academic year {selectedYear}</h2>
              <p className="tx-banner-sub">Results for every exam session, including makeups.</p>
            </div>
            <div className="tx-banner-actions no-print">
              <button type="button" className="tx-btn tx-btn-ghost" onClick={() => window.print()}>
                <Icon size={16}><path d="M6 9V2h12v7" /><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /><path d="M6 14h12v8H6z" /></Icon>
                Print
              </button>
              <button type="button" className="tx-btn tx-btn-solid" onClick={handleDownload} disabled={downloading}>
                <Icon size={16}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="M7 10l5 5 5-5" /><path d="M12 15V3" /></Icon>
                {downloading ? 'Preparing PDF…' : 'Download PDF'}
              </button>
            </div>
          </header>

          <div className="tx-body">
            <div className="records-profile">
              <span className="records-avatar" aria-hidden="true">{initials(studentName ?? 'Student')}</span>
              <div className="records-profile-text">
                <h3 className="tx-student-name">{studentName ?? 'Student'}</h3>
                <p>{[studentCode, studentMajor && `${studentMajor} major`].filter(Boolean).join(' · ')}</p>
              </div>
            </div>

            <dl className="records-facts tx-facts">
              <div><dt>Student ID</dt><dd>{studentCode ?? '—'}</dd></div>
              <div><dt>Major</dt><dd>{studentMajor ?? '—'}</dd></div>
              <div><dt>Academic year</dt><dd>{selectedYear}</dd></div>
              <div><dt>Terms recorded</dt><dd>{SEASONS.filter((season) => Object.keys(groupedRecords[season] ?? {}).length > 0).join(', ') || '—'}</dd></div>
            </dl>

            {hasRecords && (
              <dl className="history-summary tx-summary">
                <div className="history-stat history-stat-hero">
                  <dt>
                    <span className="history-stat-icon"><Icon><path d="M22 10 12 5 2 10l10 5 10-5Z" /><path d="M6 12v5c3 2 9 2 12 0v-5" /></Icon></span>
                    Credit hours this year
                  </dt>
                  <dd>
                    <span className="history-stat-value">{summary.creditHours}</span>
                    <span className="history-stat-unit">across {summary.courses} course{summary.courses === 1 ? '' : 's'}</span>
                  </dd>
                  <dd className="history-progress">
                    <span className="history-progress-label">Pass rate <strong>{Math.round((summary.passed / summary.courses) * 100)}%</strong></span>
                    <span className="history-progress-track" role="progressbar" aria-label="Pass rate"
                      aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((summary.passed / summary.courses) * 100)}>
                      <span className="history-progress-fill" style={{ width: `${Math.round((summary.passed / summary.courses) * 100)}%` }} />
                    </span>
                  </dd>
                </div>
                <div className="history-stat tone-completed">
                  <dt><span className="history-stat-icon"><Icon><path d="M20 6 9 17l-5-5" /></Icon></span>Passed</dt>
                  <dd><span className="history-stat-value">{summary.passed}</span><span className="history-stat-unit">Final result passed</span></dd>
                </div>
                <div className={`history-stat ${summary.retake > 0 ? 'tone-failed' : 'tone-clear'}`}>
                  <dt><span className="history-stat-icon"><Icon><circle cx="12" cy="12" r="9" /><path d="M15 9l-6 6M9 9l6 6" /></Icon></span>Failed or unattended</dt>
                  <dd><span className="history-stat-value">{summary.retake}</span><span className="history-stat-unit">{summary.retake > 0 ? 'Must be retaken' : 'Nothing to retake'}</span></dd>
                </div>
                <div className="history-stat tone-current">
                  <dt><span className="history-stat-icon"><Icon><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></Icon></span>In progress</dt>
                  <dd><span className="history-stat-value">{summary.current}</span><span className="history-stat-unit">No final result yet</span></dd>
                </div>
              </dl>
            )}

            {!hasRecords && (
              <div className="history-empty tx-none">No course results are available for this academic year.</div>
            )}

            {SEASONS.map((season) => {
              const courses = Object.values(groupedRecords[season] ?? {})
              if (courses.length === 0) return null
              const seasonHours = courses.reduce((total, entry) => total + (Number(entry.course.creditHours) || 0), 0)

              return (
                <section key={season} className={`history-group transcript-season tone-${season.toLowerCase()}`}
                  aria-labelledby={`transcript-${season}`}>
                  <div className="history-group-head">
                    <span className="history-group-icon"><Icon size={16}>{SEASON_ICONS[season]}</Icon></span>
                    <h3 id={`transcript-${season}`}>
                      {season} {selectedYear}
                    </h3>
                    <span className="history-count">{courses.length} course{courses.length === 1 ? '' : 's'}</span>
                    <span className="tx-season-hours">{seasonHours} credit hours</span>
                  </div>
                  <div className="history-table-card">
                    <div className="account-table-wrap">
                      <table className="account-table history-table transcript-table">
                        <thead>
                          <tr>
                            <th scope="col">Code</th>
                            <th scope="col">Course</th>
                            <th scope="col" className="num">Credit hours</th>
                            {EXAM_SESSIONS.map((session) => (
                              <th scope="col" key={session.key} className="num">{session.label}</th>
                            ))}
                            <th scope="col" className="num">Final</th>
                          </tr>
                        </thead>
                        <tbody>
                          {courses.map((entry) => (
                            <tr key={entry.course.id}>
                              <td className="nowrap history-code">{display(entry.course.code)}</td>
                              <td className="history-name">{display(entry.course.name)}</td>
                              <td className="num"><span className="history-hours">{display(entry.course.creditHours)}</span></td>
                              {EXAM_SESSIONS.map((session) => (
                                <td key={session.key} className="num"><ResultBadge result={entry.results?.[session.key]} /></td>
                              ))}
                              <td className="num"><ResultBadge result={finalResult(entry.results)} solid /></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </section>
              )
            })}
          </div>
        </Card>
      )}
    </main>
  )
}

export default TranscriptPage
