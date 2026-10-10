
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

  return (
    <main className="page page-top transcript-page">
      <Card wide className="card-transcript">
        <h1>Academic transcript</h1>
        <p className="subtitle">
          {isAdvisingStudent
            ? 'Your results for a selected academic year, including makeup results where applicable.'
            : 'Choose an advising student and an academic year to view the results, including makeup results where applicable.'}
        </p>

        {error && <Alert tone="error">{error}</Alert>}

        <div className="form">
          {canSelectStudent && (
            <>
              <form
                className="form"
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
                <div className="form-actions">
                  <Button type="submit" variant="secondary" disabled={studentsLoading}>
                    {studentsLoading ? 'Searching…' : 'Search'}
                  </Button>
                </div>
              </form>

              <SelectField
                id="transcript-student"
                label="Advising student"
                value={selectedStudentId}
                onChange={(event) => handleStudentChange(event.target.value)}
                disabled={studentsLoading}
                options={studentOptions}
                placeholder="Select a student"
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

      {transcriptLoading && (
        <Card wide className="card-transcript">
          <p>Loading transcript…</p>
        </Card>
      )}

      {!transcriptLoading && transcript && (
        <Card wide className="card-transcript">
          <div className="page-heading">
            <h2>Transcript {selectedYear}</h2>
            <Button type="button" variant="secondary" onClick={handleDownload} disabled={downloading}>
              {downloading ? 'Preparing PDF…' : 'Download PDF'}
            </Button>
          </div>
          <p className="subtitle">
            {studentName ?? 'Student'}
            {studentCode ? ` · ${studentCode}` : ''}
          </p>

          {!hasRecords && <p>No course results are available for this academic year.</p>}

          {SEASONS.map((season) => {
            const courses = Object.values(groupedRecords[season] ?? {})
            if (courses.length === 0) return null

            return (
              <section key={season} className="transcript-season" aria-labelledby={`transcript-${season}`}>
                <h3 id={`transcript-${season}`}>{season}</h3>
                <div className="account-table-wrap">
                  <table className="account-table">
                    <thead>
                      <tr>
                        <th>Code</th>
                        <th>Course</th>
                        <th>Credit hours</th>
                        {EXAM_SESSIONS.map((session) => (
                          <th key={session.key}>{session.label}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {courses.map((entry) => (
                        <tr key={entry.course.id}>
                          <td className="transcript-code">{display(entry.course.code)}</td>
                          <td>{display(entry.course.name)}</td>
                          <td>{display(entry.course.creditHours)}</td>
                          {EXAM_SESSIONS.map((session) => (
                            <td key={session.key}>{formatResult(entry.results?.[session.key])}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )
          })}

          <p className="field-hint">A dash means no result is recorded for that exam session.</p>
        </Card>
      )}
    </main>
  )
}

export default TranscriptPage
