const User = require('../models/User');
const { STUDENT_ROLES } = require('../constants/roles');

async function getAllStudents() {
  const students = await User.find({ role: { $in: STUDENT_ROLES } })
    //.select('fullName email studentId role major currentSemester advisor scheduleStatus updatedAt')
    .select('fullName email studentId role major currentSemester advisor scheduleStatus blockingStep updatedAt')
    .populate('advisor', 'fullName email');
  
  return students;
}

module.exports = {
  getAllStudents,
};