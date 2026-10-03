// const profileService = require('../services/profileService');
// const { ok } = require('../utils/response');

// // Reads only req.user (set by `authenticate` from the verified token). Params, query and body are
// // deliberately ignored, so a client can never ask for another user's profile.
// async function getMyProfile(req, res) {
//   const profile = await profileService.getOwnProfile(req.user);
//   return ok(res, { profile });
// }

// module.exports = { getMyProfile };



const profileService = require('../services/profileService');
const userService = require('../services/userService');
const { ok } = require('../utils/response');

// Reads only req.user (set by `authenticate` from the verified token). Params, query and body are
// deliberately ignored, so a client can never ask for another user's profile.
async function getMyProfile(req, res) {
  const profile = await profileService.getOwnProfile(req.user);
  return ok(res, { profile });
}

// Req 6: Get directory of all GUC students
async function getStudentsDirectory(req, res, next) {
  try {
    const students = await userService.getAllStudents();
    return ok(res, { students });
  } catch (error) {
    next(error);
  }
}

module.exports = { 
  getMyProfile, 
  getStudentsDirectory 
};