import { Fragment, useEffect, useRef, useState } from 'react'
import { importCourses } from '../api/courseApi'
import { importBreakdown, plural } from '../utils/courseDisplay'
import Alert from './ui/Alert'
import Button from './ui/Button'

const MAX_FILE_BYTES = 512 * 1024

// A file that imports cleanly as it is, showing every column, a semester per major, and a prerequisite.
const TEMPLATE = [
  'code,name,credit hours,type,major,recommended semester,offering season,prerequisites',
  'CSEN 102,Introduction to Computer Science,6,core,CS;DMET,1,Winter,',
  'CSEN 202,Introduction to Computer Programming,6,core,CS;DMET,2,Spring,CSEN 102',
  'DMET 502,Computer Graphics,6,core,CS;DMET,CS:7;DMET:5,Winter,CSEN 202',
].join('\n')

const COLUMNS = [
  ['code', 'Department letters and a number, e.g. CSEN 102 (or CHEMp 102 for a practical part).'],
  ['name', 'The course name.'],
  ['credit hours', 'A whole number from 1 to 20.'],
  ['type', 'core, elective or huma.'],
  ['major', 'CS, DMET or CS;DMET.'],
  ['recommended semester', 'One number for every major (1), or one per major (CS:7;DMET:5).'],
  ['offering season', 'Winter, Spring and/or Summer, e.g. Winter;Spring.'],
  ['prerequisites', 'Course codes separated by ;, from the catalogue or this file. Leave empty for none.'],
]

const formatSize = (bytes) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`)

// Offers the template as a download, built in the browser.
function downloadTemplate() {
  const url = URL.createObjectURL(new Blob([TEMPLATE], { type: 'text/csv' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'courses-template.csv'
  document.body.append(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

// Req 128: import courses from a CSV file. Choosing a file checks it straight away (nothing is written yet):
//   problems -> a focused summary and a Row / Course / Problem table; nothing can be imported until the file is fixed
//   no problems -> what would be added and updated, and an Import button (the server checks everything again)
// Calls onImported(report) after a successful import; onBack() returns to the catalogue.
function CourseImport({ token, onImported, onBack, onSessionExpired }) {
  // idle | checking | checked (with report) | importing | failed (with message)
  const [state, setState] = useState({ status: 'idle' })
  const fileInputRef = useRef(null)
  const resultRef = useRef(null)

  // A finished check (or a failure): move focus to its summary so keyboard and screen-reader users hear it.
  // One tick later, because when the file dialog closes the browser puts focus back on the file field, and that
  // can happen after the change event; moving focus at once could be undone.
  useEffect(() => {
    if (state.status !== 'checked' && state.status !== 'failed') return undefined
    const timer = setTimeout(() => resultRef.current?.focus(), 0)
    return () => clearTimeout(timer)
  }, [state.status, state.report, state.message])

  const fail = (error, fileName) => {
    if (error.status === 401) onSessionExpired(error.message)
    else setState({ status: 'failed', fileName, message: error.message })
  }

  const handleFile = async (event) => {
    const file = event.target.files?.[0]
    if (!file) return
    if (file.size > MAX_FILE_BYTES) {
      setState({
        status: 'failed',
        fileName: file.name,
        message: `${file.name} is ${formatSize(file.size)}. Choose a file of at most 512 KB (about 500 courses).`,
      })
      return
    }
    setState({ status: 'checking', fileName: file.name })
    try {
      const csv = await file.text()
      const { report } = await importCourses(token, csv, { dryRun: true })
      setState({ status: 'checked', fileName: file.name, csv, report })
    } catch (error) {
      fail(error, file.name)
    }
  }

  const handleImport = async () => {
    const { fileName, csv } = state
    setState((current) => ({ ...current, status: 'importing' }))
    try {
      const { report } = await importCourses(token, csv, { dryRun: false })
      if (report.imported) onImported(report)
      else setState({ status: 'checked', fileName, csv, report }) // the catalogue changed since the check
    } catch (error) {
      fail(error, fileName)
    }
  }

  const chooseAnother = () => {
    if (fileInputRef.current) fileInputRef.current.value = ''
    setState({ status: 'idle' })
    fileInputRef.current?.focus()
  }

  const { report } = state
  const busy = state.status === 'checking' || state.status === 'importing'
  const hasReport = state.status === 'checked' || state.status === 'importing'
  const problems = hasReport ? report.errors : []

  return (
    <div className="course-import">
      <p>
        Upload a CSV file with one course per row. Codes that are new are added; codes already in the catalogue are
        updated. If any row has a problem, nothing is imported until the file is fixed.
      </p>

      <section className="import-format" aria-labelledby="import-format-title">
        <h2 id="import-format-title">File format</h2>
        <p>The first row names the columns, in any order:</p>
        <dl className="details">
          {COLUMNS.map(([column, help]) => (
            <Fragment key={column}>
              <dt>
                <code>{column}</code>
              </dt>
              <dd>{help}</dd>
            </Fragment>
          ))}
        </dl>
        <pre className="import-example" aria-label="Example file">
          {TEMPLATE}
        </pre>
        <Button variant="link" className="inline-link" onClick={downloadTemplate}>
          Download this example as a template
        </Button>
      </section>

      <div className="field">
        <label htmlFor="import-file">CSV file</label>
        <input
          id="import-file"
          ref={fileInputRef}
          type="file"
          accept=".csv,text/csv"
          onChange={handleFile}
          disabled={busy}
          aria-describedby="import-file-hint"
        />
        <p className="field-hint" id="import-file-hint">
          At most 500 courses (512 KB). The file is checked as soon as you choose it; nothing is imported yet.
        </p>
      </div>

      <div className="import-result">
        {state.status === 'checking' && (
          <p role="status">
            Checking {state.fileName}...
          </p>
        )}

        {state.status === 'failed' && (
          <Alert tone="error" ref={resultRef}>
            {state.message}
          </Alert>
        )}

        {hasReport && problems.length > 0 && (
          <>
            <Alert tone="error" ref={resultRef}>
              {state.fileName} has {plural(problems.length, 'problem')}. Nothing has been imported. Fix{' '}
              {problems.length === 1 ? 'it' : 'them'} and choose the file again.
            </Alert>
            <table className="course-table import-errors">
              <caption className="visually-hidden">Problems in {state.fileName}</caption>
              <thead>
                <tr>
                  <th scope="col">Row</th>
                  <th scope="col">Course</th>
                  <th scope="col">Problem</th>
                </tr>
              </thead>
              <tbody>
                {problems.map((problem, i) => (
                  <tr key={`${problem.row}-${i}`}>
                    <td data-label="Row">{problem.row ?? 'File'}</td>
                    <td data-label="Course">{problem.code ?? '—'}</td>
                    <td data-label="Problem">{problem.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}

        {hasReport && problems.length === 0 && (
          <>
            <Alert tone="success" ref={resultRef}>
              {state.fileName} is ready to import: {plural(report.rowCount, 'course')}, {importBreakdown(report)}.
            </Alert>
            <dl className="details import-summary">
              {report.newCourses.length > 0 && (
                <>
                  <dt>New</dt>
                  <dd>{report.newCourses.join(', ')}</dd>
                </>
              )}
              {report.updatedCourses.length > 0 && (
                <>
                  <dt>Updated</dt>
                  <dd>{report.updatedCourses.join(', ')}</dd>
                </>
              )}
            </dl>
          </>
        )}
      </div>

      <div className="form-actions">
        {hasReport && problems.length === 0 && (
          <Button onClick={handleImport} loading={state.status === 'importing'} loadingText="Importing..." loadingStages>
            Import {plural(report.rowCount, 'course')}
          </Button>
        )}
        {(hasReport || state.status === 'failed') && (
          <Button variant="secondary" onClick={chooseAnother} disabled={busy}>
            Choose another file
          </Button>
        )}
        <Button variant="secondary" onClick={onBack} disabled={state.status === 'importing'}>
          Back to catalogue
        </Button>
      </div>
    </div>
  )
}

export default CourseImport
