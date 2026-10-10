const profileService = require('../services/profileService');
const userService = require('../services/userService');
const { ok } = require('../utils/response');

// Reads only req.user (set by `authenticate` from the verified token). Params, query and body are
// deliberately ignored, so a client can never ask for another user's profile.
async function getMyProfile(req, res) {
  const profile = await profileService.getOwnProfile(req.user);
  return ok(res, { profile });
}

// Req 6, 7 & 8: Get directory of all GUC students with search and filter functionality
async function getStudentsDirectory(req, res, next) {
  try {
    const searchQuery = req.query.search; 
    
    // Extract all allowed filters from the URL
    const filters = {
      role: req.query.role,
      advisor: req.query.advisor,
      major: req.query.major,
      currentSemester: req.query.currentSemester,
      academicStanding: req.query.academicStanding,
      scheduleStatus: req.query.scheduleStatus,
      blockingStep: req.query.blockingStep,
      isActive: req.query.isActive
    };

    const students = await userService.getAllStudents(searchQuery, filters);
    return ok(res, { students });
  } catch (error) {
    next(error);
  }
}

// Req 9: Handle the request to get a single student's details (404 when there is no such student)
async function getStudentDetails(req, res, next) {
  try {
    const student = await userService.getStudentById(req.params.id);
    return ok(res, { student });
  } catch (error) {
    next(error);
  }
}

// Req 8: the values for the directory's filter dropdowns
async function getStudentFilters(_req, res, next) {
  try {
    return ok(res, { filters: await userService.getDirectoryFilters() });
  } catch (error) {
    next(error);
  }
}

// Req 10: the account list is intentionally administrator-only at the route level.
async function getAccountManagementUsers(_req, res, next) {
  try {
    const users = await userService.getAccountManagementUsers();
    return ok(res, { users });
  } catch (error) {
    next(error);
  }
}

async function updateAccountStatus(req, res, next) {
  try {
    const user = await userService.setAccountActiveStatus(req.params.id, req.body?.isActive, req.user);
    return ok(res, { user });
  } catch (error) {
    next(error);
  }
}

module.exports = { 
  getMyProfile, 
  getStudentsDirectory,
  getStudentDetails,
  getStudentFilters,
  getAccountManagementUsers,
  updateAccountStatus,
};
