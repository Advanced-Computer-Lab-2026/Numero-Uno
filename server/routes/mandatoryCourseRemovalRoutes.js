const router = require('express').Router();
const { authenticate, authorize } = require('../middleware/auth');
const controller = require('../controllers/mandatoryCourseRemovalController');
router.use(authenticate, authorize('coordinator'));
router.get('/', controller.list);
router.get('/filter-options', controller.options);
router.get('/:id', controller.details);
router.patch('/:id/decision', controller.decide);
module.exports = router;
