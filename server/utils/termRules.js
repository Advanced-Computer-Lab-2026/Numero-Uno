// Rules for an academic term (Req 16). Mirrored in client/src/utils/termRules.js so the form can explain
// problems before a request is sent; the server still enforces them.
//
// The four term/teaching dates are calendar days ("2026-09-20"), stored at midnight UTC so they never
// shift by a day between time zones. The two deadlines are exact moments (an ISO date-time), because an
// action is blocked the moment its deadline passes.
const SEASONS = Object.freeze(['Winter', 'Spring', 'Summer']);

const DAY_FIELDS = Object.freeze({
  termStart: 'Term start',
  termEnd: 'Term end',
  teachingStart: 'Teaching start',
  teachingEnd: 'Teaching end',
});

const DEADLINE_FIELDS = Object.freeze({
  advisingDeadline: 'Advising deadline',
  swapDeadline: 'Swap deadline',
});

const ACADEMIC_YEAR = /^(\d{4})\/(\d{4})$/;
const CALENDAR_DAY = /^\d{4}-\d{2}-\d{2}$/;
// Must carry its zone (Z or +02:00), so the server never has to guess which time zone it was meant in.
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

const DAY_MS = 24 * 60 * 60 * 1000;

// "2026/2027": two consecutive years, the way one academic year runs from Winter to Summer.
function isValidAcademicYear(value) {
  const match = ACADEMIC_YEAR.exec(value);
  return Boolean(match) && Number(match[2]) === Number(match[1]) + 1;
}

// "2026-09-20" -> Date at midnight UTC, or null if it isn't a real day. JS quietly rolls 2026-02-30 over
// to 2 March, so the result is compared back against the input.
function parseCalendarDay(value) {
  if (typeof value !== 'string' || !CALENDAR_DAY.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value) ? date : null;
}

// "2026-10-10T20:59:00.000Z" -> Date, or null. The day part gets the same roll-over check.
function parseDateTime(value) {
  if (typeof value !== 'string' || !DATE_TIME.test(value) || !parseCalendarDay(value.slice(0, 10))) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

// Every way the (already parsed) dates fail to fit together, as [{ field, message }]; empty when they fit.
// A deadline may be any time up to the end of the last teaching day.
function getDateOrderProblems({ termStart, termEnd, teachingStart, teachingEnd, advisingDeadline, swapDeadline }) {
  const problems = [];
  if (termEnd <= termStart) problems.push({ field: 'termEnd', message: 'Term end must be after term start.' });
  if (teachingStart < termStart) {
    problems.push({ field: 'teachingStart', message: 'Teaching start must be on or after term start.' });
  }
  if (teachingEnd > termEnd) problems.push({ field: 'teachingEnd', message: 'Teaching end must be on or before term end.' });
  if (teachingEnd <= teachingStart) {
    problems.push({ field: 'teachingEnd', message: 'Teaching end must be after teaching start.' });
  }
  const afterLastTeachingDay = teachingEnd.getTime() + DAY_MS;
  if (advisingDeadline.getTime() >= afterLastTeachingDay) {
    problems.push({ field: 'advisingDeadline', message: 'Advising deadline must be on or before teaching end.' });
  }
  if (swapDeadline.getTime() >= afterLastTeachingDay) {
    problems.push({ field: 'swapDeadline', message: 'Swap deadline must be on or before teaching end.' });
  }
  return problems;
}

// "Winter 2026/2027"
const termLabel = ({ season, academicYear }) => `${season} ${academicYear}`;

module.exports = {
  SEASONS,
  DAY_FIELDS,
  DEADLINE_FIELDS,
  isValidAcademicYear,
  parseCalendarDay,
  parseDateTime,
  getDateOrderProblems,
  termLabel,
};
