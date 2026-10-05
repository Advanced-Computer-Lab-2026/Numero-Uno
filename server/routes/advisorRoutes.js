const express = require('express');
const advisorController = require('../controllers/advisorController');
const { authenticate, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants/roles');

const router = express.Router();

router.use(authenticate, authorize(ROLES.COORDINATOR));
router.get('/lookup', advisorController.lookup);
router.get('/', advisorController.list);
router.post('/', advisorController.add);
router.delete('/:id', advisorController.remove);

module.exports = router;
