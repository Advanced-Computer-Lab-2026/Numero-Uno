
// Req 64: the grounds on which an Advisor may ask for a mandatory course to be removed.
//
// Req 64 depends on Req 60 (Bachelor Project): both count a student's failed courses from
// the same latest attempt of each course.

const { latestAttempt } = require('../services/advisingStudentOverviewService');

const GROUNDS = Object.freeze({
  FIRST_MAKEUP: 'first_makeup',
  SECOND_MAKEUP: 'second_makeup',
  DEFERRAL_HOURS: 'deferral_hours',
  DEFERRAL_PAIRS: 'deferral_pairs',
});

const GROUND_LABELS = Object.freeze({
  [GROUNDS.FIRST_MAKEUP]:
    'Marked mandatory although the student is entitled to a first makeup',
  [GROUNDS.SECOND_MAKEUP]:
    'Marked mandatory although the student is entitled to a second makeup',
  [GROUNDS.DEFERRAL_HOURS]:
    'Deferral: the student completed more than 157 credit hours',
  [GROUNDS.DEFERRAL_PAIRS]:
    'Deferral: the student would take a restricted CS/Math/Physics pair in the same term',
});

const DEFERRAL_HOURS_THRESHOLD = 157;
const SECOND_MAKEUP_MAX_FAILED = 2;

// Everything is derived from the student's course records.
function evaluateGrounds({
  courseId,
  records,
  candidateCodes = [],
  restrictedPairs = [],
}) {
  const byCourse = new Map();

  for (const record of records) {
    if (!record.course) continue;

    const id = String(record.course._id ?? record.course.id ?? record.course);

    if (!byCourse.has(id)) {
      byCourse.set(id, []);
    }

    byCourse.get(id).push(record);
  }

  const selectedCourseId = String(courseId);
  const latestOfCourse = latestAttempt(
    byCourse.get(selectedCourseId) ?? []
  );

  const failedCount = [...byCourse.values()].filter(
    (list) => latestAttempt(list)?.status === 'failed'
  ).length;

  const completedHours = [...byCourse.values()]
    .filter((list) =>
      list.some((record) => record.status === 'completed')
    )
    .reduce(
      (sum, list) =>
        sum + (Number(list[0].course?.creditHours) || 0),
      0
    );

  const applicable = [];
  const rejected = [];

  const accept = (ground, detail) =>
    applicable.push({ ground, detail });

  const reject = (ground, reason) =>
    rejected.push({ ground, reason });

  // First makeup: failed regular-session result.
  if (
    latestOfCourse?.status === 'failed' &&
    (latestOfCourse.examSession || 'regular') === 'regular'
  ) {
    accept(
      GROUNDS.FIRST_MAKEUP,
      'The latest result is a failed regular exam and no makeup has been taken.'
    );
  } else {
    reject(
      GROUNDS.FIRST_MAKEUP,
      'The student has already used the first makeup, or the course was not failed in the regular session.'
    );
  }

  // Second makeup: failed first makeup and one or two failed courses.
  if (
    latestOfCourse?.status === 'failed' &&
    latestOfCourse.examSession === 'first-makeup'
  ) {
    if (
      failedCount >= 1 &&
      failedCount <= SECOND_MAKEUP_MAX_FAILED
    ) {
      accept(
        GROUNDS.SECOND_MAKEUP,
        `The first makeup was failed and the student has ${failedCount} failed course(s).`
      );
    } else {
      reject(
        GROUNDS.SECOND_MAKEUP,
        `A second makeup needs one or two failed courses; the student has ${failedCount}.`
      );
    }
  } else {
    reject(
      GROUNDS.SECOND_MAKEUP,
      'The latest result is not a failed first makeup.'
    );
  }

  // Deferral based on completed credit hours.
  if (completedHours > DEFERRAL_HOURS_THRESHOLD) {
    accept(
      GROUNDS.DEFERRAL_HOURS,
      `The student completed ${completedHours} credit hours.`
    );
  } else {
    reject(
      GROUNDS.DEFERRAL_HOURS,
      `The student completed ${completedHours} credit hours; more than ${DEFERRAL_HOURS_THRESHOLD} are required.`
    );
  }

  // Restricted CS/Math/Physics pairs:
  // No official restricted-pair list was provided.
  // The Advisor identifies the second mandatory course.
  // The Coordinator manually reviews the request.
  accept(
    GROUNDS.DEFERRAL_PAIRS,
    'The Advisor identified another mandatory course for manual Coordinator review.'
  );

  return {
    applicable,
    rejected,
    completedHours,
    failedCount,
  };
}

module.exports = {
  GROUNDS,
  GROUND_LABELS,
  DEFERRAL_HOURS_THRESHOLD,
  SECOND_MAKEUP_MAX_FAILED,
  evaluateGrounds,
};
