const ROLES = Object.freeze({
  NORMAL_STUDENT: 'normal_student',
  ADVISING_STUDENT: 'advising_student',
  ADVISOR: 'advisor',
  COORDINATOR: 'coordinator',
  ADMINISTRATOR: 'administrator',
});

const STUDENT_ROLES = Object.freeze([ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT]);

const isStudentRole = (role) => STUDENT_ROLES.includes(role);

module.exports = { ROLES, STUDENT_ROLES, isStudentRole };
