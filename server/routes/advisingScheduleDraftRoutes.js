const express = require('express');
const controller = require('../controllers/advisingScheduleDraftController');
const { authenticate, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants/roles');

const router = express.Router();
router.use(authenticate, authorize(ROLES.ADVISOR, ROLES.COORDINATOR));
router.get('/context', controller.context);
router.post('/', controller.create);
router.get('/:id', controller.get);
router.get('/:id/eligible-courses', controller.eligible);
router.post('/:id/courses', controller.add);
router.delete('/:id/courses/:offeringId', controller.remove);
router.patch('/:id/save', controller.save);
module.exports = router;
