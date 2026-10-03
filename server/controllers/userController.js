const profileService = require('../services/profileService');
const { ok } = require('../utils/response');

// Reads only req.user (set by `authenticate` from the verified token). Params, query and body are
// deliberately ignored, so a client can never ask for another user's profile.
async function getMyProfile(req, res) {
  const profile = await profileService.getOwnProfile(req.user);
  return ok(res, { profile });
}

module.exports = { getMyProfile };
