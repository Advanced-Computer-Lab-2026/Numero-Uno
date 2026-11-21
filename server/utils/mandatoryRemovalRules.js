// Req 64: the grounds on which an Advisor may ask for a mandatory course to be removed.
//
// Req 64 depends on Req 60 (Bachelor Project): both count a student's failed courses from the same "latest attempt"
// of each course (see advisingStudentOverviewService.latestAttempt), so a course a student has since passed or is
// retaking never counts as failed in either place.
const { latestAttempt } = require('../services/advisingStudentOverviewService');

const GROUNDS = Object.freeze({
  FIRST_MAKEUP: 'first_makeup',
  SECOND_MAKEUP: 'second_makeup',
  DEFERRAL_HOURS: 'deferral_hours',
  DEFERRAL_PAIRS: 'deferral_pairs',
});

const GROUND_LABELS = Object.freeze({
  [GROUNDS.FIRST_MAKEUP]: 'Marked mandatory although the student is entitled to a first makeup',
  [GROUNDS.SECOND_MAKEUP]: 'Marked mandatory although the student is entitled to a second makeup',
  [GROUNDS.DEFERRAL_HOURS]: 'Deferral: the student completed more than 157 credit hours',
  [GROUNDS.DEFERRAL_PAIRS]: 'Deferral: the student would take a restricted CS/Math/Physics pair in the same term',
});

// A student who completed MORE than this many credit hours may have a mandatory course deferred.
const DEFERRAL_HOURS_THRESHOLD = 157;
// A second makeup exists only for a student with this many failed courses (one or two).
const SECOND_MAKEUP_MAX_FAILED = 2;

// Pairs of CS, Math or Physics course codes that must not be taken in the same term, e.g.
//   [['CSEN 301', 'MATH 301'], ['PHYS 201', 'CSEN 202']]
// The requirement text does not list the pairs, so this ships empty: fill it in with the faculty's list and the
// "restricted pair" ground starts working. While it is empty that ground is never offered.
// Set RESTRICTED_PAIRS in the environment as JSON, e.g. [["CSEN 301","MATH 301"],["PHYS 201","CSEN 202"]].
function loadRestrictedPairs() {
  if (!process.env.RESTRICTED_PAIRS) return [];
  try {
    const parsed = JSON.parse(process.env.RESTRICTED_PAIRS);
    return Array.isArray(parsed) ? parsed.filter((pair) => Array.isArray(pair) && pair.length === 2) : [];
  } catch {
    return [];
  }
}
const RESTRICTED_PAIRS = loadRestrictedPairs();

const norm = (code) => String(code || '').replace(/\s+/g, '').toUpperCase();
const key = (value) => String(value?._id ?? value);

// Everything is derived from the student's course records (each with its course and academicTerm populated).
function evaluateGrounds({ courseId, records, candidateCodes = [], restrictedPairs = RESTRICTED_PAIRS }) {
  const byCourse = new Map();
  for (const record of records) {
    if (!record.course) continue;
    const id = key(record.course);
    if (!byCourse.has(id)) byCourse.set(id, []);
    byCourse.get(id).push(record);
  }

  const latestOfCourse = latestAttempt(byCourse.get(String(courseId)) ?? []);
  const failedCount = [...byCourse.values()].filter((list) => latestAttempt(list)?.status === 'failed').length;
  const completedHours = [...byCourse.values()]
    .filter((list) => list.some((record) => record.status === 'completed'))
    .reduce((sum, list) => sum + (list[0].course.creditHours || 0), 0);
  const code = norm(byCourse.get(String(courseId))?.[0]?.course?.code);

  const applicable = [];
  const rejected = [];
  const accept = (ground, detail) => applicable.push({ ground, detail });
  const reject = (ground, reason) => rejected.push({ ground, reason });

  // Students always receive a first makeup: a failed regular-session result has not had one yet.
  if (latestOfCourse?.status === 'failed' && (latestOfCourse.examSession || 'regular') === 'regular') {
    accept(GROUNDS.FIRST_MAKEUP, 'The latest result is a failed regular exam and no makeup has been taken.');
  } else {
    reject(GROUNDS.FIRST_MAKEUP, 'The student has already used the first makeup, or the course was not failed in the regular session.');
  }

  // A second makeup exists only for a student with one or two failed courses.
  if (latestOfCourse?.status === 'failed' && latestOfCourse.examSession === 'first-makeup') {
    if (failedCount >= 1 && failedCount <= SECOND_MAKEUP_MAX_FAILED) {
      accept(GROUNDS.SECOND_MAKEUP, `The first makeup was failed and the student has ${failedCount} failed course(s).`);
    } else {
      reject(GROUNDS.SECOND_MAKEUP, `A second makeup needs one or two failed courses; the student has ${failedCount}.`);
    }
  } else {
    reject(GROUNDS.SECOND_MAKEUP, 'The latest result is not a failed first makeup.');
  }

  if (completedHours > DEFERRAL_HOURS_THRESHOLD) {
    accept(GROUNDS.DEFERRAL_HOURS, `The student completed ${completedHours} credit hours.`);
  } else {
    reject(GROUNDS.DEFERRAL_HOURS, `The student completed ${completedHours} credit hours; more than ${DEFERRAL_HOURS_THRESHOLD} are required.`);
  }

  const others = new Set(candidateCodes.map(norm));
  const pair = restrictedPairs.find(([a, b]) => (norm(a) === code && others.has(norm(b))) || (norm(b) === code && others.has(norm(a))));
  if (pair) {
    accept(GROUNDS.DEFERRAL_PAIRS, `${pair[0]} and ${pair[1]} are a restricted pair and are both mandatory.`);
  } else {
    reject(GROUNDS.DEFERRAL_PAIRS, 'The course is not in a restricted pair with another mandatory course.');
  }

  return { applicable, rejected, completedHours, failedCount };
}

module.exports = { GROUNDS, GROUND_LABELS, DEFERRAL_HOURS_THRESHOLD, SECOND_MAKEUP_MAX_FAILED, RESTRICTED_PAIRS, evaluateGrounds };
