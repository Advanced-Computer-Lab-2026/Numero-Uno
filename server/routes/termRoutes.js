const express = require('express');
const termController = require('../controllers/termController');
const { authenticate, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants/roles');

const router = express.Router();

router.use(authenticate);

// Any signed-in user may read terms: their dates and deadlines concern every role.
router.get('/', termController.list);

// Req 16 & 17: only an Administrator creates or updates a term.
router.post('/', authorize(ROLES.ADMINISTRATOR), termController.create);
router.patch('/:id', authorize(ROLES.ADMINISTRATOR), termController.update);

module.exports = router;
