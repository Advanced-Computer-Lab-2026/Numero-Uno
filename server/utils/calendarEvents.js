// Req 116: turns a processed weekly schedule into recurring calendar events. Kept free of I/O so the rules
// (first occurrence, recurrence end, time zone, event text) can be tested on their own.

// Every class time is a wall-clock time at the university, so events carry this zone rather than a UTC offset
// (which would be wrong across a daylight-saving change).
const UNIVERSITY_TIMEZONE = 'Africa/Cairo';

// offeringRules.DAYS -> JavaScript getUTCDay() and the RRULE BYDAY code.
const WEEKDAYS = Object.freeze({
  Sunday: { index: 0, code: 'SU' },
  Monday: { index: 1, code: 'MO' },
  Tuesday: { index: 2, code: 'TU' },
  Wednesday: { index: 3, code: 'WE' },
  Thursday: { index: 4, code: 'TH' },
  Saturday: { index: 6, code: 'SA' },
});

const TYPE_LABELS = Object.freeze({ lecture: 'Lecture', tutorial: 'Tutorial', lab: 'Lab' });
const DAY_MS = 24 * 60 * 60 * 1000;

const isoDay = (date) => date.toISOString().slice(0, 10);

// The first calendar day on or after `start` (midnight UTC) that falls on `day`.
function firstOccurrence(start, day) {
  const offset = (WEEKDAYS[day].index - start.getUTCDay() + 7) % 7;
  return new Date(start.getTime() + offset * DAY_MS);
}

// One weekly event per lecture, tutorial and lab, from the first matching day of the teaching period until its
// last teaching day. `courses` are [{ code, name, instructors: [name], lecture|tutorial|lab: { day, startTime,
// endTime, room, groupNumber } }]; `teachingStart`/`teachingEnd` are calendar days stored at midnight UTC.
function buildScheduleEvents({ courses, teachingStart, teachingEnd }, timeZone = UNIVERSITY_TIMEZONE) {
  // UNTIL must be in UTC when the start carries a zone; the end of the last teaching day in UTC is after that
  // day's last class in Cairo and before the next day's first one.
  const until = `${isoDay(teachingEnd).replace(/-/g, '')}T235959Z`;
  const events = [];
  for (const course of courses) {
    for (const type of Object.keys(TYPE_LABELS)) {
      const slot = course[type];
      if (!slot || !WEEKDAYS[slot.day]) continue;
      const day = firstOccurrence(teachingStart, slot.day);
      if (day > teachingEnd) continue;
      const instructors = (course.instructors ?? []).filter(Boolean);
      events.push({
        summary: `${course.code} ${course.name} (${TYPE_LABELS[type]})`,
        location: slot.room,
        description: [
          `${course.code} ${course.name}`,
          `${TYPE_LABELS[type]}${slot.groupNumber ? ` group ${slot.groupNumber}` : ''}`,
          `Room: ${slot.room}`,
          ...(instructors.length > 0 ? [`Instructor: ${instructors.join(', ')}`] : []),
        ].join('\n'),
        start: { dateTime: `${isoDay(day)}T${slot.startTime}:00`, timeZone },
        end: { dateTime: `${isoDay(day)}T${slot.endTime}:00`, timeZone },
        recurrence: [`RRULE:FREQ=WEEKLY;BYDAY=${WEEKDAYS[slot.day].code};UNTIL=${until}`],
      });
    }
  }
  return events;
}

module.exports = { UNIVERSITY_TIMEZONE, buildScheduleEvents, firstOccurrence };
