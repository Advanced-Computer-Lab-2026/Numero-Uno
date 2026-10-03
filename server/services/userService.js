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

// const User = require('../models/User');
// const { STUDENT_ROLES } = require('../constants/roles');

// async function getAllStudents(searchQuery = '') {
//   const filter = { role: { $in: STUDENT_ROLES } };

//   // Req 7: Add search conditions across multiple fields
//   if (searchQuery) {
//     filter.$or = [
//       { fullName: { $regex: searchQuery, $options: 'i' } },
//       { email: { $regex: searchQuery, $options: 'i' } },
//       { studentId: { $regex: searchQuery, $options: 'i' } }
//     ];
//   }

//   const students = await User.find(filter)
//     .select('fullName email studentId role major currentSemester advisor scheduleStatus blockingStep updatedAt')
//     .populate('advisor', 'fullName email');
  
//   return students;
// }

// module.exports = { getAllStudents };


const User = require('../models/User');
const { STUDENT_ROLES } = require('../constants/roles');

async function getAllStudents(searchQuery = '', filters = {}) {
  // Start with the base condition: must be a student
  const query = { role: { $in: STUDENT_ROLES } };

  // Req 7: Search functionality
  if (searchQuery) {
    query.$or = [
      { fullName: { $regex: searchQuery, $options: 'i' } },
      { email: { $regex: searchQuery, $options: 'i' } },
      { studentId: { $regex: searchQuery, $options: 'i' } }
    ];
  }

  // Req 8: Apply exact match filters if they are provided in the URL
  if (filters.role) query.role = filters.role; 
  if (filters.advisor) query.advisor = filters.advisor;
  if (filters.major) query.major = filters.major;
  if (filters.currentSemester) query.currentSemester = Number(filters.currentSemester);
  if (filters.academicStanding) query.academicStanding = filters.academicStanding;
  if (filters.scheduleStatus) query.scheduleStatus = filters.scheduleStatus;
  if (filters.blockingStep) query.blockingStep = filters.blockingStep;
  
  // URL queries come in as strings, so we convert "true"/"false" to a real boolean
  if (filters.isActive !== undefined) query.isActive = filters.isActive === 'true'; 

  // Execute the query, explicitly selecting the filtered fields to return to the client
  const students = await User.find(query)
    .select('fullName email studentId role major currentSemester academicStanding advisor scheduleStatus blockingStep isActive updatedAt')
    .populate('advisor', 'fullName email');
  
  return students;
}

module.exports = { getAllStudents };