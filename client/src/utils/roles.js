const ROLE_LABELS = {
  normal_student: 'Normal Student',
  advising_student: 'Advising Student',
  advisor: 'Advisor',
  coordinator: 'Coordinator',
  administrator: 'Administrator',
}

export const roleLabel = (role) => ROLE_LABELS[role] ?? role
