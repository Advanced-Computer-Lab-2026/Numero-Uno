import { useId } from 'react'
import './WeekCalendar.css'

// Req 31 & 49: the week as a calendar. Days are columns (Saturday to Thursday; Friday is off), time runs down the
// page, and each class is a block placed at its real start time and as tall as it lasts, coloured by its kind.
// A day without classes says so. For screen readers each day is a labelled group listing its classes in order;
// on a phone the columns stack into the same day-by-day list.

const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday']
const TYPE_LABELS = { lecture: 'Lecture', tutorial: 'Tutorial', lab: 'Lab' }
// Each kind of class borrows a section colour, the same as on Home's timeline.
const TYPE_SECTIONS = { lecture: 'schedule', tutorial: 'advising', lab: 'academics' }
const STEP = 15 // minutes per calendar row

const minutes = (time) => {
  const [hours, mins] = String(time).split(':').map(Number)
  return hours * 60 + mins
}
const clock = (total) => `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`

// The hours shown: at least 08:00 to 16:00, widened to whole hours around the earliest and latest class.
function hourRange(slots) {
  const starts = slots.map((slot) => minutes(slot.startTime))
  const ends = slots.map((slot) => minutes(slot.endTime))
  const first = Math.min(8 * 60, ...starts.map((m) => Math.floor(m / 60) * 60))
  const last = Math.max(16 * 60, ...ends.map((m) => Math.ceil(m / 60) * 60))
  return { first, last }
}

// Classes that overlap on one day sit side by side: each gets a lane, and the day is split into that many lanes.
function withLanes(daySlots) {
  const laneEnds = []
  const placed = [...daySlots]
    .sort((a, b) => minutes(a.startTime) - minutes(b.startTime))
    .map((slot) => {
      let lane = laneEnds.findIndex((end) => end <= minutes(slot.startTime))
      if (lane === -1) lane = laneEnds.length
      laneEnds[lane] = minutes(slot.endTime)
      return { slot, lane }
    })
  return { placed, lanes: Math.max(1, laneEnds.length) }
}

function WeekCalendar({ slots }) {
  const id = useId()
  const { first, last } = hourRange(slots)
  const rows = (last - first) / STEP
  const hours = Array.from({ length: (last - first) / 60 }, (_, i) => first + i * 60)
  const row = (time) => Math.round((minutes(time) - first) / STEP) + 1

  return (
    <div className="week-calendar" style={{ '--calendar-rows': rows }}>
      <div className="week-calendar-times" aria-hidden="true">
        <span className="week-calendar-head" />
        <div className="week-calendar-body">
          {hours.map((hour) => (
            <span key={hour} className="week-calendar-hour" style={{ gridRow: `${(hour - first) / STEP + 1} / span ${60 / STEP}` }}>
              {clock(hour)}
            </span>
          ))}
        </div>
      </div>
      {DAYS.map((day) => {
        const daySlots = slots.filter((slot) => slot.day === day)
        const { placed, lanes } = withLanes(daySlots)
        const headingId = `${id}-${day}`
        return (
          <div key={day} className={`week-calendar-day${daySlots.length ? '' : ' is-off'}`} role="group" aria-labelledby={headingId}>
            <h3 id={headingId} className="week-calendar-head">{day}</h3>
            {daySlots.length === 0 ? (
              <p className="week-calendar-body week-calendar-off">Day off</p>
            ) : (
              <ol className="week-calendar-body" style={{ '--calendar-lanes': lanes }}>
                {placed.map(({ slot, lane }) => (
                  <li
                    key={`${slot.courseCode}-${slot.type}-${slot.startTime}`}
                    className={`week-calendar-slot is-${slot.type}`}
                    data-section={TYPE_SECTIONS[slot.type] ?? 'schedule'}
                    style={{ gridRow: `${row(slot.startTime)} / ${row(slot.endTime)}`, '--calendar-lane': lane }}
                    title={`${slot.courseCode} ${slot.courseName}, ${TYPE_LABELS[slot.type] ?? slot.type} ${slot.groupNumber}, ${slot.room}`}
                  >
                    <span className="week-calendar-time">{slot.startTime}–{slot.endTime}</span>
                    <strong className="week-calendar-course">{slot.courseCode} {slot.courseName}</strong>
                    <span className="week-calendar-meta">{TYPE_LABELS[slot.type] ?? slot.type} {slot.groupNumber} · {slot.room}</span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        )
      })}
    </div>
  )
}

export default WeekCalendar
