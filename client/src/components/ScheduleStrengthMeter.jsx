import { useId, useMemo, useState } from 'react'
import { DAYS } from '../utils/offeringRules'
import { LEVELS, duration, rateSchedule } from '../utils/scheduleStrength'
import './ScheduleStrengthMeter.css'

// Schedule Strength Meter: a password-strength style rating of an advising student's week, shown while the Advisor
// or Coordinator builds it. It follows every change to the draft, explains what is weak and how to improve it, and
// points at the problem on a small week view. Advice only: Mark ready is never blocked by it.

const STATUS_TEXT = { fail: 'Needs attention', warn: 'Worth a look', pass: 'Looks good' }

// Flat colour pairs for the courses on the week view, picked by course code so a course keeps its colour.
const COURSE_TONES = 6
const toneOf = (code) => [...code].reduce((sum, char) => sum + char.charCodeAt(0), 0) % COURSE_TONES

function StatusIcon({ status }) {
  return <span className={`strength-icon strength-icon-${status}`} aria-hidden="true">
    <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      {status === 'pass' && <path d="M3.5 8.5l3 3 6-7" />}
      {status === 'warn' && <><path d="M8 3.5v5.5" /><path d="M8 12.2v.3" /></>}
      {status === 'fail' && <><path d="M4.5 4.5l7 7" /><path d="M11.5 4.5l-7 7" /></>}
    </svg>
  </span>
}

function TrendArrow({ up }) {
  return <svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {up ? <path d="M6 10V2M2.5 5.5L6 2l3.5 3.5" /> : <path d="M6 2v8M2.5 6.5L6 10l3.5-3.5" />}
  </svg>
}

// The four-part bar: each part fills for its own range of the score (Weak 0-39, Fair 40-64, Good 65-84, Strong 85+).
function StrengthBar({ score, level }) {
  return <div className="strength-bar">
    {LEVELS.map((item, index) => {
      const to = LEVELS[index + 1]?.min ?? 101
      const fill = Math.max(0, Math.min(1, (score - item.min) / (to - item.min)))
      return <div key={item.id} className={`strength-bar-part ${item.id === level.id ? 'is-current' : ''}`}>
        <span className="strength-bar-track"><span className="strength-bar-fill" style={{ transform: `scaleX(${fill})` }} /></span>
        <span className="strength-bar-label">{item.label}</span>
      </div>
    })}
  </div>
}

// Monday to Thursday plus Saturday and Sunday, on one shared time scale. The check the user is looking at lights up
// its days, classes and gaps here.
function WeekView({ rating, focus }) {
  const { sessions, days } = rating
  const from = Math.min(8 * 60, Math.floor(Math.min(...sessions.map((s) => s.start)) / 60) * 60)
  const to = Math.max(16 * 60, Math.ceil(Math.max(...sessions.map((s) => s.end)) / 60) * 60)
  const span = to - from
  const at = (minutes) => `${((minutes - from) / span) * 100}%`
  const size = (minutes) => `${(minutes / span) * 100}%`
  const hours = []
  for (let hour = from; hour <= to; hour += 120) hours.push(hour)
  const focusDays = new Set(focus?.days ?? [])
  const focusSessions = new Set(focus?.sessionIds ?? [])
  const focusGaps = focus?.gaps ?? []
  // The highlight takes the colour of the check: red to fix, amber worth a look, green for a good thing (a free day).
  const tone = focus?.good ? 'pass' : focus?.status ?? 'fail'

  return <figure className={`strength-week focus-${tone}`} aria-label="The week at a glance">
    <div className="strength-week-grid">
      <div className="strength-week-axis" aria-hidden="true">
        <span className="strength-week-head" />
        <div className="strength-week-scale">
          {hours.map((hour) => <span key={hour} style={{ top: at(hour) }}>{`${String(hour / 60).padStart(2, '0')}:00`}</span>)}
        </div>
      </div>
      {DAYS.map((day) => {
        const onDay = days[day]
        const lit = focusDays.has(day)
        return <div key={day} className={`strength-week-day ${onDay.length ? '' : 'is-free'} ${lit ? 'is-lit' : ''}`}>
          <span className="strength-week-head"><abbr title={day}>{day.slice(0, 3)}</abbr><small>{onDay.length ? onDay.length : 'Free'}</small></span>
          <div className="strength-week-col">
            {hours.map((hour) => <span key={hour} className="strength-week-line" style={{ top: at(hour) }} aria-hidden="true" />)}
            {!onDay.length && <span className="strength-week-free">Free day</span>}
            {focusGaps.filter((gap) => gap.day === day).map((gap) => <span key={gap.from} className="strength-week-gap" style={{ top: at(gap.start), height: size(gap.minutes) }}>
              <span>{duration(gap.minutes)}</span>
            </span>)}
            {onDay.map((session) => <span
              key={session.id}
              className={`strength-week-class tone-${toneOf(session.code)} ${focusSessions.has(session.id) ? 'is-flagged' : ''}`}
              style={{ top: at(session.start), height: size(session.end - session.start) }}
              title={`${session.label} · group ${session.groupNumber} · ${session.startTime}–${session.endTime}${session.room ? ` · ${session.room}` : ''}`}
            >
              <strong>{session.code}</strong>
              <span>{session.type === 'lecture' ? 'Lec' : session.type === 'tutorial' ? 'Tut' : 'Lab'} {session.groupNumber}</span>
            </span>)}
          </div>
        </div>
      })}
    </div>
    <figcaption className="strength-week-caption">Friday is always off. Point at a check to see it on the week.</figcaption>
  </figure>
}

function CheckItem({ check, active, onFocus }) {
  return <li
    className={`strength-check strength-check-${check.status} ${active ? 'is-active' : ''}`}
    tabIndex={0}
    onMouseEnter={onFocus}
    onFocus={onFocus}
  >
    <StatusIcon status={check.status} />
    <div className="strength-check-body">
      <p className="strength-check-title"><span className="visually-hidden">{STATUS_TEXT[check.status]}: </span>{check.title}</p>
      {check.detail && <p className="strength-check-detail">{check.detail}</p>}
      {check.tip && <p className="strength-check-tip"><span>Try</span>{check.tip}</p>}
    </div>
  </li>
}

function CheckGroup({ title, note, checks, showPassed, activeId, onFocus }) {
  const visible = showPassed ? checks : checks.filter((check) => check.status !== 'pass')
  return <div className="strength-group">
    <h4 className="strength-group-title">{title}</h4>
    {note && <p className="strength-group-note">{note}</p>}
    {visible.length > 0
      ? <ul className="strength-checks">{visible.map((check) => <CheckItem key={check.id} check={check} active={check.id === activeId} onFocus={() => onFocus(check.id)} />)}</ul>
      : checks.length > 0 && <p className="strength-group-clear"><StatusIcon status="pass" />All {checks.length} checks pass.</p>}
  </div>
}

function ScheduleStrengthMeter({ draft, preferences }) {
  const headingId = useId()
  const rating = useMemo(() => rateSchedule({
    entries: draft.entries,
    preferences,
    creditHours: draft.creditHours,
    studentName: draft.student?.fullName,
  }), [draft.entries, draft.creditHours, draft.student?.fullName, preferences])

  const [showPassed, setShowPassed] = useState(false)
  const [hovered, setHovered] = useState(null)

  // How much the last change moved the score. Worked out while rendering (not in an effect) so the change chip
  // appears with the new score; `stamp` restarts its fade each time.
  const [trend, setTrend] = useState({ draftId: draft.id, score: rating.score, delta: 0, stamp: 0 })
  if (trend.draftId !== draft.id || trend.score !== rating.score) {
    const sameDraft = trend.draftId === draft.id && trend.score !== null && rating.score !== null
    setTrend({ draftId: draft.id, score: rating.score, delta: sameDraft ? rating.score - trend.score : 0, stamp: trend.stamp + 1 })
  }

  const firstName = draft.student?.fullName?.split(' ')[0] ?? 'the student'
  const studentChecks = rating.checks.filter((check) => check.group === 'student')
  const weekChecks = rating.checks.filter((check) => check.group === 'week')
  const issue = rating.checks.find((check) => check.status !== 'pass')
  const focus = rating.checks.find((check) => check.id === hovered) ?? issue ?? null
  const passed = rating.counts.pass

  const header = <div className="strength-head">
    <div>
      <h3 id={headingId} className="strength-title">Schedule strength</h3>
      <p className="strength-subtitle">How good this week is for {firstName}. Updates with every change, and never blocks marking it ready.</p>
    </div>
    {rating.score !== null && <div className="strength-score">
      {trend.delta !== 0 && <span key={trend.stamp} className={`strength-delta ${trend.delta > 0 ? 'is-up' : 'is-down'}`}>
        <TrendArrow up={trend.delta > 0} />{trend.delta > 0 ? '+' : '−'}{Math.abs(trend.delta)}
      </span>}
      <span className="strength-level">{rating.level.label}</span>
      <span key={rating.score} className="strength-number"><strong>{rating.score}</strong><small>/100</small></span>
    </div>}
  </div>

  // Read out after each change, e.g. "Schedule strength: Good, 78 out of 100, up 12."
  const announcement = rating.score === null ? '' : `Schedule strength: ${rating.level.label}, ${rating.score} out of 100${trend.delta ? `, ${trend.delta > 0 ? 'up' : 'down'} ${Math.abs(trend.delta)}` : ''}.`

  if (rating.score === null) {
    return <section className="strength strength-empty" aria-labelledby={headingId}>
      {header}
      <div className="strength-empty-body">
        <div className="strength-empty-bar" aria-hidden="true">{LEVELS.map((level) => <span key={level.id} />)}</div>
        <p><strong>No rating yet.</strong> {rating.missing.length
          ? `Choose lecture, tutorial and lab groups (${rating.missing.length} still to choose) and the week is rated as you go.`
          : 'Add a course and choose its groups, and the week is rated as you go.'}</p>
      </div>
    </section>
  }

  return <section className="strength" data-level={rating.level.id} aria-labelledby={headingId}>
    {header}
    <div role="meter" aria-label="Schedule strength" aria-valuemin={0} aria-valuemax={100} aria-valuenow={rating.score} aria-valuetext={`${rating.level.label}, ${rating.score} out of 100`}>
      <StrengthBar score={rating.score} level={rating.level} />
    </div>
    <p className="visually-hidden" aria-live="polite">{announcement}</p>

    <div className="strength-summary">
      {rating.counts.fail > 0 && <span className="strength-chip strength-chip-fail"><StatusIcon status="fail" />{rating.counts.fail} to fix</span>}
      {rating.counts.warn > 0 && <span className="strength-chip strength-chip-warn"><StatusIcon status="warn" />{rating.counts.warn} worth a look</span>}
      <span className="strength-chip strength-chip-pass"><StatusIcon status="pass" />{passed} passed</span>
      {rating.missing.length > 0 && <span className="strength-chip strength-chip-muted">Rating so far: {rating.missing.length} {rating.missing.length === 1 ? 'group' : 'groups'} still to choose</span>}
    </div>

    <div className="strength-body">
      <WeekView rating={rating} focus={focus} />
      <div className="strength-list" onMouseLeave={() => setHovered(null)}>
        <CheckGroup
          title={`${firstName}'s preferences`}
          note={studentChecks.length ? 'Ranked by the student. These count the most.' : 'No preferences submitted, so only the general checks apply.'}
          checks={studentChecks}
          showPassed={showPassed}
          activeId={focus?.id}
          onFocus={setHovered}
        />
        <CheckGroup title="A healthy week" checks={weekChecks} showPassed={showPassed} activeId={focus?.id} onFocus={setHovered} />
        {passed > 0 && <button type="button" className="strength-toggle" aria-expanded={showPassed} onClick={() => setShowPassed((value) => !value)}>
          {showPassed ? 'Hide passed checks' : `Show ${passed} passed ${passed === 1 ? 'check' : 'checks'}`}
        </button>}
      </div>
    </div>
  </section>
}

export default ScheduleStrengthMeter
