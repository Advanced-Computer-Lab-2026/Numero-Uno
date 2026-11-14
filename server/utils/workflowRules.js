const { ROLES } = require('../constants/roles');

// Req 6 distinguishes a normal student's workflow state from their schedule's Processed state.
// Keep existing assignments readable without rewriting historic records.
function studentWorkflowStatus(student) {
  return student.role === ROLES.NORMAL_STUDENT && student.scheduleStatus === 'Processed'
    ? 'Schedule Assigned'
    : (student.scheduleStatus ?? null);
}

module.exports = { studentWorkflowStatus };
