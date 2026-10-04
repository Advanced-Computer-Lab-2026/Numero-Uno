const User = require('../models/User');
const { STUDENT_ROLES } = require('../constants/roles');
const AppError = require('../utils/AppError');
const mongoose = require('mongoose');

// The account-management page deliberately gets a small, public-safe projection of every account.
// It needs an id for its action buttons, but never receives passwords, reset codes, or student data.
const toAccountSummary = (user) => ({
  id: user.id,
  fullName: user.fullName,
  email: user.email,
  role: user.role,
  isActive: user.isActive,
});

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

// Req 9: Fetch a single student's complete details by their database ID
async function getStudentById(id) {
  const student = await User.findOne({ _id: id, role: { $in: STUDENT_ROLES } })
    .populate('advisor', 'fullName email');
  return student;
}

// Req 10: An administrator can see each account's current access state before changing it.
async function getAccountManagementUsers() {
  const users = await User.find({})
    .select('fullName email role isActive')
    .sort({ fullName: 1, email: 1 });
  return users.map(toAccountSummary);
}

// Req 10: Deactivation changes access only. The User document—and therefore its academic,
// scheduling and audit-related references—remains in the database.
async function setAccountActiveStatus(id, isActive) {
  if (!mongoose.isObjectIdOrHexString(id)) {
    throw new AppError(400, 'Invalid user id.');
  }
  if (typeof isActive !== 'boolean') {
    throw new AppError(400, 'isActive must be true or false.');
  }

  const user = await User.findById(id);
  if (!user) throw new AppError(404, 'User not found.');

  user.isActive = isActive;
  await user.save();
  return toAccountSummary(user);
}

module.exports = { 
  getAllStudents,
  getStudentById,
  getAccountManagementUsers,
  setAccountActiveStatus,
};
