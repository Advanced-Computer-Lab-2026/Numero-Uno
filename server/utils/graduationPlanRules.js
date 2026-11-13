// Rules for an Advisor's graduation plan (Req 103-114). Mirrored in client/src/utils/graduationPlanRules.js so the
// editor can explain problems before a request is sent; the server still enforces them.
const { SEASONS } = require('./termRules');

const PLAN_STATUSES = Object.freeze({ DRAFT: 'draft', SUBMITTED: 'submitted', ACCEPTED: 'accepted' });

// The standard credit-hour limit of one term. The MET curriculum's heaviest semester carries 36 hours, and a
// Summer term is a short term. A student's separately approved limit (User.approvedCreditHourLimit) replaces
// the standard one for every term.
const STANDARD_CREDIT_LIMITS = Object.freeze({ Winter: 36, Spring: 36, Summer: 12 });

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

const creditLimitFor = (season, approvedLimit) => approvedLimit ?? STANDARD_CREDIT_LIMITS[season];

module.exports = { PLAN_STATUSES, STANDARD_CREDIT_LIMITS, currentTerm, nextPlanTerms, termKey, creditLimitFor };
