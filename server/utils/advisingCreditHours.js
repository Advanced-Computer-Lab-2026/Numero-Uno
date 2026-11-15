const AppError = require('./AppError');

function standardAllowance(student) {
  const semester = student.currentSemester;
  if (!Number.isInteger(semester) || semester < 3) {
    throw new AppError(409, 'An advising credit-hour allowance requires semester 3 or later.');
  }

  const normal = semester <= 4 ? 34 : semester <= 6 ? 30 : semester === 7 ? 28 : 24;
  return student.gpa >= 3.7 || /probation/i.test(student.academicStanding || '')
    ? Math.ceil(normal * 0.75)
    : normal;
}

module.exports = { standardAllowance };