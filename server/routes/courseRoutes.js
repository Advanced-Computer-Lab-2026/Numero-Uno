const express = require('express');
const courseController = require('../controllers/courseController');
const { authenticate, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants/roles');

const router = express.Router();

router.use(authenticate);

// Any signed-in user may read the catalogue: advisors, students and offerings all build on it.
router.get('/', courseController.list);

// Req 18, 20, 21 & 128: only an Administrator adds, updates, deletes or imports courses.
router.post('/', authorize(ROLES.ADMINISTRATOR), courseController.create);
router.post('/import', authorize(ROLES.ADMINISTRATOR), courseController.importCsv);
router.patch('/:id', authorize(ROLES.ADMINISTRATOR), courseController.update);
router.delete('/:id', authorize(ROLES.ADMINISTRATOR), courseController.remove);

module.exports = router;
