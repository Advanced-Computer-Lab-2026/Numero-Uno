// Rules for a catalogue course (Req 18). Mirrored in client/src/utils/courseRules.js so the form can explain
// problems before a request is sent; the server still enforces them.
const MAJORS = Object.freeze(['CS', 'DMET']);
const COURSE_TYPES = Object.freeze(['core', 'elective', 'huma']);

const MIN_SEMESTER = 1;
const MAX_SEMESTER = 10;
const MIN_CREDIT_HOURS = 1;
const MAX_CREDIT_HOURS = 20;
const MAX_NAME_LENGTH = 100;
const MAX_PREREQUISITES = 10;

// Department letters, optional spaces, then the number: "CSEN 102", "csen102", "CHEMp 102", "DMET 1001".
const COURSE_CODE = /^([A-Za-z]{2,5})\s*(\d{3,4})$/;
// The curriculum marks a course's practical or theory part with a lower-case p/t after an upper-case
// department ("CHEMp 102", "PHYSt 301"). That spelling is kept; anything else is upper-cased.
const PART_SUFFIX = /^[A-Z]{3,4}[pt]$/;

// "  csen   102 " -> "CSEN 102". Returns null when the value isn't a course code at all.
function normalizeCourseCode(value) {
  if (typeof value !== 'string') return null;
  const match = COURSE_CODE.exec(value.trim());
  if (!match) return null;
  const [, letters, number] = match;
  return `${PART_SUFFIX.test(letters) ? letters : letters.toUpperCase()} ${number}`;
}

const isWholeNumberBetween = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;

// Whether `fromId` requires `targetId`, directly or through a chain of prerequisites. `links` maps every course
// id to its prerequisite ids. Used to refuse prerequisite loops when updating (Req 20) and importing (Req 128).
function requires(links, fromId, targetId) {
  const seen = new Set();
  const queue = [fromId];
  while (queue.length > 0) {
    const id = queue.shift();
    if (id === targetId) return true;
    if (!seen.has(id)) {
      seen.add(id);
      queue.push(...(links.get(id) ?? []));
    }
  }
  return false;
}

// Server only. Codes are unique however they are capitalised ("CSEN 102" and "csen 102" are one course).
const CODE_COLLATION = Object.freeze({ locale: 'en', strength: 2 });
// For listing: the same, plus numbers compared as numbers, so CSEN 102 comes before CSEN 1001.
const LIST_COLLATION = Object.freeze({ locale: 'en', strength: 2, numericOrdering: true });

module.exports = {
  MAJORS,
  COURSE_TYPES,
  MIN_SEMESTER,
  MAX_SEMESTER,
  MIN_CREDIT_HOURS,
  MAX_CREDIT_HOURS,
  MAX_NAME_LENGTH,
  MAX_PREREQUISITES,
  normalizeCourseCode,
  isWholeNumberBetween,
  requires,
  CODE_COLLATION,
  LIST_COLLATION,
};
