const AppError = require('./AppError');

// Req 59: on the GUC scale a GPA of 3.70 or above is probation, as is a recorded probation standing.
const onProbation = (student) => student.gpa >= 3.7 || /probation/i.test(student.academicStanding || '');

function standardAllowance(student) {
  const semester = student.currentSemester;
  if (!Number.isInteger(semester) || semester < 3) {
    throw new AppError(409, 'An advising credit-hour allowance requires semester 3 or later.');
  }

  const normal = semester <= 4 ? 34 : semester <= 6 ? 30 : semester === 7 ? 28 : 24;
  return onProbation(student) ? Math.ceil(normal * 0.75) : normal;
}

module.exports = { standardAllowance, onProbation };
