const express = require('express');
const advisorController = require('../controllers/advisorController');
const { authenticate, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants/roles');

const router = express.Router();

router.use(authenticate, authorize(ROLES.COORDINATOR));
router.get('/lookup', advisorController.lookup);
// Advisor Workload Balancer: the preview changes nothing; apply and undo move students one by one (Req 14, 119).
router.get('/balance', advisorController.balancePreview);
router.post('/balance', advisorController.balanceApply);
router.post('/balance/undo', advisorController.balanceUndo);
router.get('/', advisorController.list);
router.post('/', advisorController.add);
router.delete('/:id', advisorController.remove);

module.exports = router;
