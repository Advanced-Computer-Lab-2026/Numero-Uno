// const User = require('../models/User');
// const { STUDENT_ROLES } = require('../constants/roles');

// async function getAllStudents() {
//   const students = await User.find({ role: { $in: STUDENT_ROLES } })
//     //.select('fullName email studentId role major currentSemester advisor scheduleStatus updatedAt')
//     .select('fullName email studentId role major currentSemester advisor scheduleStatus blockingStep updatedAt')
//     .populate('advisor', 'fullName email');
  
//   return students;
// }

// module.exports = {
//   getAllStudents,
// };

const User = require('../models/User');
const { STUDENT_ROLES } = require('../constants/roles');

async function getAllStudents(searchQuery = '') {
  const filter = { role: { $in: STUDENT_ROLES } };

  // Req 7: Add search conditions across multiple fields
  if (searchQuery) {
    filter.$or = [
      { fullName: { $regex: searchQuery, $options: 'i' } },
      { email: { $regex: searchQuery, $options: 'i' } },
      { studentId: { $regex: searchQuery, $options: 'i' } }
    ];
  }

  const students = await User.find(filter)
    .select('fullName email studentId role major currentSemester advisor scheduleStatus blockingStep updatedAt')
    .populate('advisor', 'fullName email');
  
  return students;
}

module.exports = { getAllStudents };