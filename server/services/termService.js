const AcademicTerm = require('../models/AcademicTerm');
const AppError = require('../utils/AppError');
const {
  SEASONS,
  DAY_FIELDS,
  DEADLINE_FIELDS,
  isValidAcademicYear,
  parseCalendarDay,
  parseDateTime,
  getDateOrderProblems,
  termLabel,
} = require('../utils/termRules');

const toDay = (date) => date.toISOString().slice(0, 10);

// "20 Sep 2026", for messages. Spelled out by hand because the locale formatter's wording differs between
// ICU versions ("Sep" / "Sept"). Calendar days are stored at midnight UTC, so they are read back in UTC.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const formatDay = (date) => `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;

// The shape sent to the client. Calendar days go out as "YYYY-MM-DD" (no time zone to get wrong), deadlines
// as full ISO date-times. `createdBy` stays on the server.
const toDto = (term) => ({
  id: term.id,
  season: term.season,
  academicYear: term.academicYear,
  label: termLabel(term),
  termStart: toDay(term.termStart),
  termEnd: toDay(term.termEnd),
  teachingStart: toDay(term.teachingStart),
  teachingEnd: toDay(term.teachingEnd),
  advisingDeadline: term.advisingDeadline.toISOString(),
  swapDeadline: term.swapDeadline.toISOString(),
  createdAt: term.createdAt,
  updatedAt: term.updatedAt,
});

const isBlank = (value) => value === undefined || value === null || value === '';

// Reads only the known fields of a request body and checks them; anything else (createdBy, _id, ...) is
// ignored. Throws a 400 naming the first problem. Req 17 (update a term) should reuse this so both apply
// the same rules.
function parseTermInput(body) {
  const input = body && typeof body === 'object' && !Array.isArray(body) ? body : {};

  const season = typeof input.season === 'string' ? input.season.trim() : '';
  if (!season) throw new AppError(400, 'Season is required.');
  if (!SEASONS.includes(season)) throw new AppError(400, 'Season must be Winter, Spring or Summer.');

  const academicYear = typeof input.academicYear === 'string' ? input.academicYear.trim() : '';
  if (!academicYear) throw new AppError(400, 'Academic year is required.');
  if (!isValidAcademicYear(academicYear)) {
    throw new AppError(400, 'Academic year must be two consecutive years, like 2026/2027.');
  }

  const dates = {};
  for (const [field, label] of Object.entries(DAY_FIELDS)) {
    if (isBlank(input[field])) throw new AppError(400, `${label} is required.`);
    dates[field] = parseCalendarDay(input[field]);
    if (!dates[field]) throw new AppError(400, `${label} must be a valid date (YYYY-MM-DD).`);
  }
  for (const [field, label] of Object.entries(DEADLINE_FIELDS)) {
    if (isBlank(input[field])) throw new AppError(400, `${label} is required.`);
    dates[field] = parseDateTime(input[field]);
    if (!dates[field]) throw new AppError(400, `${label} must be a valid date and time.`);
  }

  const [problem] = getDateOrderProblems(dates);
  if (problem) throw new AppError(400, problem.message);

  return { season, academicYear, ...dates };
}

// Two terms overlap when each one starts on or before the day the other ends.
const findOverlappingTerm = ({ termStart, termEnd }) =>
  AcademicTerm.findOne({ termStart: { $lte: termEnd }, termEnd: { $gte: termStart } });

// Req 16: an Administrator creates a term. `admin` is the authenticated user (req.user), recorded as the creator.
async function createTerm(body, admin) {
  const data = parseTermInput(body);
  const alreadyExists = `${termLabel(data)} already exists.`;

  if (await AcademicTerm.exists({ academicYear: data.academicYear, season: data.season })) {
    throw new AppError(409, alreadyExists);
  }
  const overlapping = await findOverlappingTerm(data);
  if (overlapping) {
    throw new AppError(
      409,
      `These dates overlap ${termLabel(overlapping)} (${formatDay(overlapping.termStart)} to ${formatDay(overlapping.termEnd)}).`,
    );
  }

  try {
    return toDto(await AcademicTerm.create({ ...data, createdBy: admin._id }));
  } catch (err) {
    // Two requests for the same term at the same moment: the unique index stops the second one.
    if (err.code === 11000) throw new AppError(409, alreadyExists);
    throw err;
  }
}

// Newest term first.
async function listTerms() {
  const terms = await AcademicTerm.find().sort({ termStart: -1 });
  return terms.map(toDto);
}

const DEADLINES = Object.freeze({
  advising: { field: 'advisingDeadline', name: 'advising deadline' },
  swap: { field: 'swapDeadline', name: 'schedule swap deadline' },
});

// Req 16: "Affected actions are blocked after their applicable deadline." Later requirements call
// assertBeforeDeadline(term, kind) before acting, so every deadline is enforced the same way:
//   'advising' — advising-season actions, e.g. slot-change requests (Req 40) and preferences (Req 57)
//   'swap'     — normal students' whole-schedule swaps (Req 35, 37)
// `term` may be an AcademicTerm document or a DTO from this service; `now` is only passed by tests.
function isDeadlinePassed(term, kind, now = new Date()) {
  const deadline = DEADLINES[kind];
  if (!deadline) throw new Error(`Unknown deadline kind: ${kind}`);
  return now > new Date(term[deadline.field]);
}

function assertBeforeDeadline(term, kind, now = new Date()) {
  if (isDeadlinePassed(term, kind, now)) {
    throw new AppError(403, `The ${DEADLINES[kind].name} for ${termLabel(term)} has passed.`);
  }
}

module.exports = { parseTermInput, createTerm, listTerms, isDeadlinePassed, assertBeforeDeadline };
