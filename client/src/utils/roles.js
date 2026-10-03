const ROLE_LABELS = {
  normal_student: 'Normal Student',
  advising_student: 'Advising Student',
  advisor: 'Advisor',
  coordinator: 'Coordinator',
  administrator: 'Administrator',
}

export const roleLabel = (role) => ROLE_LABELS[role] ?? role

const STUDENT_ROLES = ['normal_student', 'advising_student']

export const isStudentRole = (role) => STUDENT_ROLES.includes(role)
