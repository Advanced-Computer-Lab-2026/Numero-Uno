const express = require('express');
const advisingStudentController = require('../controllers/advisingStudentController');
const { authenticate, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants/roles');
const AppError = require('../utils/AppError');

const router = express.Router();

// Req 55: an Advising Student may only open their own transcript.
const ownTranscriptOnly = (req, _res, next) => {
  if (req.auth.role === ROLES.ADVISING_STUDENT && req.auth.id !== req.params.id) {
    throw new AppError(403, 'You can only view your own transcript.');
  }
  next();
};

const transcriptViewers = [ROLES.ADVISING_STUDENT, ROLES.ADVISOR, ROLES.COORDINATOR];

router.use(authenticate);

// Req 55: Advisors and Coordinators pick the advising student whose transcript to view.
router.get('/transcript/students', authorize(ROLES.ADVISOR, ROLES.COORDINATOR), advisingStudentController.list);
router.get('/:id/transcript/years', authorize(transcriptViewers), ownTranscriptOnly, advisingStudentController.transcriptYears);
router.get('/:id/transcript', authorize(transcriptViewers), ownTranscriptOnly, advisingStudentController.transcript);
// Req 56: download the displayed transcript as a PDF, under the same access rules.
router.get('/:id/transcript/pdf', authorize(transcriptViewers), ownTranscriptOnly, advisingStudentController.transcriptPdf);

// Req 50-53: Advisors browse, search, filter and open advising students.
router.get('/', authorize(ROLES.ADVISOR), advisingStudentController.list);
router.get('/:id', authorize(ROLES.ADVISOR), advisingStudentController.details);

module.exports = router;
