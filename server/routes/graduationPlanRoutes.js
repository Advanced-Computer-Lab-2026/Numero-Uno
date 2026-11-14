const express = require('express');
const controller = require('../controllers/graduationPlanController');
const { authenticate, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants/roles');

const router = express.Router();

router.use(authenticate);

// Req 103: Advisors plan for their assigned advising students.
router.get('/planning/:studentId', authorize(ROLES.ADVISOR), controller.planningOptions);
router.post('/', authorize(ROLES.ADVISOR), controller.create);
// Req 106: an Advisor's private drafts.
router.get('/drafts', authorize(ROLES.ADVISOR), controller.listMyDrafts);
// Req 114: an advising student's own plan, once accepted. The student is taken from the token, never the request.
router.get('/mine', authorize(ROLES.ADVISING_STUDENT), controller.getMine);
// Req 110, 111: submitted plans and their statuses (an Advisor's own, or all of them for a Coordinator),
// filtered by status, Advisor and submission date (Req 111) and searched by student ID or Advisor name/email (Req 112).
router.get('/', authorize(ROLES.ADVISOR, ROLES.COORDINATOR), controller.listSubmitted);
router.get('/:id', authorize(ROLES.ADVISOR, ROLES.COORDINATOR), controller.get);
// Req 104: the creating Advisor updates a plan while it is a draft.
router.patch('/:id', authorize(ROLES.ADVISOR), controller.update);
// Req 105: the creating Advisor deletes a plan while it is a draft.
router.delete('/:id', authorize(ROLES.ADVISOR), controller.remove);
// Req 107: the creating Advisor submits a finished draft; it is then read-only.
router.post('/:id/submit', authorize(ROLES.ADVISOR), controller.submit);
// Req 113: a Coordinator accepts or rejects a submitted plan with a response note.
router.post('/:id/decision', authorize(ROLES.COORDINATOR), controller.decide);

module.exports = router;
