const express = require('express');
const controller = require('../controllers/advisingScheduleDraftController');
const workflow = require('../controllers/advisingScheduleWorkflowController');
const { authenticate, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants/roles');

const router = express.Router();
router.use(authenticate, authorize(ROLES.ADVISOR, ROLES.COORDINATOR));
router.get('/context', controller.context);
router.post('/', controller.create);
router.get('/:id', controller.get);
router.get('/:id/eligible-courses', controller.eligible);
// Req 63: select required retake courses before other eligible courses.
router.get('/:id/mandatory-courses', controller.mandatory);
router.post('/:id/mandatory-courses', controller.addMandatory);
router.post('/:id/courses', controller.add);
router.delete('/:id/courses/:offeringId', controller.remove);
router.patch('/:id/save', controller.save);
// Req 60: add the eligible student's Bachelor Project and choose Winter or Spring.
router.put('/:id/bachelor-project', controller.setBachelorProject);
// Req 75: a course's lecture, tutorial and lab groups with remaining seats.
router.get('/:id/courses/:offeringId/slots', workflow.courseSlots);
// Req 76 & 77: choose or change a course's lecture, tutorial or lab group ({ slotId }).
router.put('/:id/courses/:offeringId/slots/:type', workflow.setSlot);
// Req 78: remove a course's chosen group.
router.delete('/:id/courses/:offeringId/slots/:type', workflow.removeSlot);
// Req 80: mark a complete, valid schedule ready for the student's review.
router.post('/:id/ready', workflow.markReady);
// Req 81: process (finalize) a schedule that is ready for review.
router.post('/:id/process', workflow.processSchedule);
// Req 80 & 81: send a schedule that is ready for review back to Draft, with a reason ({ reason }).
router.post('/:id/return-to-draft', workflow.returnToDraft);
module.exports = router;
