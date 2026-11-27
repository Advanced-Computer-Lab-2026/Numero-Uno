// Rules for an Advisor's graduation plan (Req 103-114). Mirrored in client/src/utils/graduationPlanRules.js so the
// editor can explain problems before a request is sent; the server still enforces them.
const { SEASONS } = require('./termRules');
const { standardAllowance, onProbation } = require('./advisingCreditHours');

const PLAN_STATUSES = Object.freeze({ DRAFT: 'draft', SUBMITTED: 'submitted', ACCEPTED: 'accepted' });

// The MET and DMET curricula each require two electives (Elective I and Elective II) to graduate.
const ELECTIVES_REQUIRED = 2;

// No term may ever carry more than 34 credit hours (Req 59, 83).
const MAX_CREDIT_HOURS = 34;

// Req 103: the credit-hour limit of each plan term is the student's standard allowance (Req 59: 34 hours for
// semesters 3-4, 30 for 5-6, 28 for 7, 24 from 8, and 25% less, rounded up, on probation), the same for every
// term, or their separately approved limit (User.approvedCreditHourLimit) instead. An approved limit never goes
// above 34, and a student on probation cannot receive an increase above the standard allowance. Null when
// neither is known (no current semester of 3 or later and no approved limit).
function creditLimitFor(student) {
  let standard = null;
  try {
    standard = standardAllowance(student);
  } catch {
    // No current semester on the profile yet: there is no standard allowance to apply.
  }
  const approved = student.approvedCreditHourLimit;
  if (approved == null) return standard;
  const capped = Math.min(approved, MAX_CREDIT_HOURS);
  return standard !== null && onProbation(student) ? Math.min(capped, standard) : capped;
}

// The student fields creditLimitFor reads.
const CREDIT_LIMIT_FIELDS = 'currentSemester gpa academicStanding approvedCreditHourLimit';

// The term running on a given day: Winter is September to January, Spring February to June and Summer July
// and August, all of the academic year that starts in September.
function currentTerm(now = new Date()) {
  const month = now.getUTCMonth() + 1;
  const year = now.getUTCFullYear();
  if (month >= 9) return { season: 'Winter', academicYear: `${year}/${year + 1}` };
  if (month === 1) return { season: 'Winter', academicYear: `${year - 1}/${year}` };
  return { season: month <= 6 ? 'Spring' : 'Summer', academicYear: `${year - 1}/${year}` };
}

function followingTerm({ season, academicYear }) {
  if (season === 'Summer') {
    const start = Number(academicYear.slice(0, 4)) + 1;
    return { season: 'Winter', academicYear: `${start}/${start + 1}` };
  }
  return { season: SEASONS[SEASONS.indexOf(season) + 1], academicYear };
}

// The next Winter, Spring and Summer terms after the running one, in order: the year in which the plan must
// complete the student's remaining graduation requirements.
function nextPlanTerms(now = new Date()) {
  const terms = [];
  let term = currentTerm(now);
  for (let i = 0; i < SEASONS.length; i += 1) {
    term = followingTerm(term);
    terms.push(term);
  }
  return terms;
}

const termKey = ({ season, academicYear }) => `${season} ${academicYear}`;

module.exports = {
  PLAN_STATUSES,
  ELECTIVES_REQUIRED,
  MAX_CREDIT_HOURS,
  CREDIT_LIMIT_FIELDS,
  currentTerm,
  nextPlanTerms,
  termKey,
  creditLimitFor,
};
