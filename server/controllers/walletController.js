const walletService = require('../services/walletService');
const { ok } = require('../utils/response');

// Like the notification controller, this uses only req.user (from the verified token).
// No student id is ever read from the query, body or headers.

async function getMine(req, res) {
  return ok(res, await walletService.getOwnWallet(req.user));
}

module.exports = { getMine };
