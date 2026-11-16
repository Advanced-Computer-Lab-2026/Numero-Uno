const mongoose = require('mongoose');
const { SWAP_STATUS, CLOSED_REASON } = require('../utils/swapRules');

const STORED_STATUSES = [SWAP_STATUS.OPEN, SWAP_STATUS.COMPLETED, SWAP_STATUS.WITHDRAWN];

// Req 35-39: a Normal Student's request to trade their whole standard schedule (their study group in one term)
// with another student of the same term and courses. The requester's group and schedule are never copied in:
// `currentTemplate` points at the processed record (Req 30) they were in when they asked, and the request only
// stands while they are still in it.
const swapRequestSchema = new mongoose.Schema(
  {
    requester: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    academicTerm: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', required: true },
    currentTemplate: { type: mongoose.Schema.Types.ObjectId, ref: 'ScheduleTemplate', required: true },
    desiredTemplates: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'ScheduleTemplate' }],
      validate: { validator: (ids) => ids.length > 0, message: 'Choose at least one desired group.' },
    },
    // Expired is never stored: an Open request is Expired while its term's swap deadline has passed, worked out on
    // every read (swapRequestService), so moving the deadline takes effect at once.
    status: { type: String, enum: STORED_STATUSES, default: SWAP_STATUS.OPEN, required: true },

    // Set once the request is Completed (Req 37). `completedBy` is kept for the record but never sent to the
    // requester, just as the requester is never shown to the student completing it (Req 36).
    completedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    completedTemplate: { type: mongoose.Schema.Types.ObjectId, ref: 'ScheduleTemplate', default: null },
    completedAt: { type: Date, default: null },

    // Set once the request is Withdrawn (Req 39).
    closedAt: { type: Date, default: null },
    closedReason: { type: String, enum: [...Object.values(CLOSED_REASON), null], default: null },
  },
  { timestamps: true },
);

// Req 35: "may have only one active swap request". The database backstop allows one Open request per student per
// term, so two submissions sent at the same moment cannot both get in, while an Open request left from an earlier
// term (Expired, since its deadline passed) doesn't block the next term's. The submission itself also refuses
// while any of the student's Open requests is still before its deadline.
swapRequestSchema.index(
  { requester: 1, academicTerm: 1 },
  { unique: true, partialFilterExpression: { status: SWAP_STATUS.OPEN }, name: 'one_open_request_per_student_per_term' },
);
// Req 36: the open requests of a term that list a given group as desired.
swapRequestSchema.index({ academicTerm: 1, status: 1, desiredTemplates: 1 });
// Req 38: a student's own requests, newest first.
swapRequestSchema.index({ requester: 1, createdAt: -1 });

module.exports = mongoose.models.SwapRequest || mongoose.model('SwapRequest', swapRequestSchema);
