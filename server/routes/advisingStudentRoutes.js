const express = require('express');
const advisingStudentController = require('../controllers/advisingStudentController');
const { authenticate, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants/roles');
const AppError = require('../utils/AppError');

const router = express.Router();

// Req 54-56: an Advising Student may only open their own academic records.
const ownRecordsOnly = (req, _res, next) => {
  if (req.auth.role === ROLES.ADVISING_STUDENT && req.auth.id !== req.params.id) {
    throw new AppError(403, 'You can only view your own academic records.');
  }
  next();
};

const recordViewers = [ROLES.ADVISING_STUDENT, ROLES.ADVISOR, ROLES.COORDINATOR];
const staff = [ROLES.ADVISOR, ROLES.COORDINATOR];
const overviewViewers = [ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR];

router.use(authenticate);

// Req 54, 55, 61: Advisors and Coordinators pick the advising student whose records to view.
router.get('/transcript/students', authorize(staff), advisingStudentController.list);
router.get('/:id/transcript/years', authorize(recordViewers), ownRecordsOnly, advisingStudentController.transcriptYears);
router.get('/:id/transcript', authorize(recordViewers), ownRecordsOnly, advisingStudentController.transcript);
// Req 56: download the displayed transcript as a PDF, under the same access rules.
router.get('/:id/transcript/pdf', authorize(recordViewers), ownRecordsOnly, advisingStudentController.transcriptPdf);
// Req 54: a student's academic history for Advising Students (own only), Advisors and Coordinators.
router.get('/:id/academic-history', authorize(recordViewers), ownRecordsOnly, advisingStudentController.details);
// Graduation Time Machine: read-only what-if data, under the same rules as academic records.
router.get('/:id/time-machine', authorize(recordViewers), ownRecordsOnly, advisingStudentController.timeMachine);
// Req 61: failed and unattended courses as mandatory-course candidates.
router.get('/:id/mandatory-courses', authorize(staff), advisingStudentController.mandatoryCourses);
// Req 118: send a probation warning email after two consecutive probation semesters.
router.post('/:id/probation-warning', authorize(staff), advisingStudentController.sendProbationWarning);

// Req 50-53: Advisors browse, search, filter and open advising students.
router.get('/', authorize(ROLES.ADVISOR), advisingStudentController.list);
// Req59 separately permits Coordinator/Administrator overview access; it does not
// grant Req50-52's Advisor directory/search/filter capability.
router.get('/:id', authorize(overviewViewers), advisingStudentController.details);

module.exports = router;
