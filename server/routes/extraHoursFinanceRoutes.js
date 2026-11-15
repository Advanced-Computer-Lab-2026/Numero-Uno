const router = require('express').Router();
const { authenticate, authorize } = require('../middleware/auth');
const { ok } = require('../utils/response');
router.use(authenticate, authorize('coordinator', 'administrator'));
router.post('/:id/reverse', async (req, res) => ok(res, await require('../services/extraHoursReversalService').reverse(req.user, req.params.id, req.body)));
module.exports = router;
