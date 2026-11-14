const mongoose = require('mongoose');

// Req 108: an Advisor asks for an exit exam; Req 109: a Coordinator approves or rejects it.
const EXIT_EXAM_STATUSES = Object.freeze({
  PENDING: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
});

// A pending or approved request still stands for its course; only a rejection frees the course for a new one.
const OPEN_STATUSES = Object.freeze([EXIT_EXAM_STATUSES.PENDING, EXIT_EXAM_STATUSES.APPROVED]);

const REASON_MAX_LENGTH = 1000;
const NOTE_MAX_LENGTH = 1000;

// One exit-exam request for an advising student's single remaining failed course (Req 108).
const exitExamRequestSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
    course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true, immutable: true },
    // Why the course cannot be placed in the next Winter, Spring or Summer term.
    reason: { type: String, required: true, trim: true, maxlength: REASON_MAX_LENGTH, immutable: true },
    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
    status: {
      type: String,
      enum: Object.values(EXIT_EXAM_STATUSES),
      default: EXIT_EXAM_STATUSES.PENDING,
      required: true,
    },
    // Req 109: the Coordinator's decision. Empty while the request is pending.
    response: {
      note: { type: String, trim: true, maxlength: NOTE_MAX_LENGTH },
      decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      decidedAt: { type: Date },
    },
    // True while the request is pending or approved. Kept as its own field so the database itself can refuse
    // a second open request for the same student and course (see the index below).
    open: { type: Boolean, default: true, required: true },
  },
  { timestamps: true },
);

exitExamRequestSchema.pre('validate', function syncOpen() {
  this.open = OPEN_STATUSES.includes(this.status);
});

exitExamRequestSchema.index(
  { student: 1, course: 1 },
  { unique: true, partialFilterExpression: { open: true }, name: 'one_open_request_per_course' },
);
exitExamRequestSchema.index({ student: 1, createdAt: -1 });
// Req 109: the Coordinator's list, usually narrowed to one status, newest first.
exitExamRequestSchema.index({ status: 1, createdAt: -1 });

const ExitExamRequest = mongoose.models.ExitExamRequest || mongoose.model('ExitExamRequest', exitExamRequestSchema);

module.exports = ExitExamRequest;
module.exports.EXIT_EXAM_STATUSES = EXIT_EXAM_STATUSES;
module.exports.OPEN_STATUSES = OPEN_STATUSES;
module.exports.REASON_MAX_LENGTH = REASON_MAX_LENGTH;
module.exports.NOTE_MAX_LENGTH = NOTE_MAX_LENGTH;
