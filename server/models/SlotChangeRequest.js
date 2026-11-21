const mongoose = require('mongoose');
const { SLOT_TYPES } = require('../utils/offeringRules');
const { SLOT_CHANGE_STATUS, MAX_NOTE_LENGTH } = require('../utils/slotChangeRules');

// A lecture, tutorial or lab group as it was when the request was made (or approved), so the request still says
// "from lecture group 2, Sunday 08:30-10:00" after the schedule or the offering changes. `slotId` is the slot
// subdocument of the course's offering.
const slotSnapshotSchema = new mongoose.Schema(
  {
    slotId: { type: mongoose.Schema.Types.ObjectId, required: true },
    groupNumber: { type: Number, required: true },
    day: { type: String, required: true },
    startTime: { type: String, required: true },
    endTime: { type: String, required: true },
    room: { type: String, required: true },
  },
  { _id: false },
);

// Req 40-42: an Advising Student's request to change one assigned lecture, tutorial or lab slot of their completed
// schedule (an AdvisingDraft that is Ready for Student Review). The student only says which slot and, optionally,
// what they would prefer; the Advisor or Coordinator chooses the replacement (Req 48). The schedule itself never
// changes here.
const slotChangeRequestSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    draft: { type: mongoose.Schema.Types.ObjectId, ref: 'AdvisingDraft', required: true },
    academicTerm: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', required: true },
    course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
    offering: { type: mongoose.Schema.Types.ObjectId, ref: 'CourseOffering', required: true },
    componentType: { type: String, enum: SLOT_TYPES, required: true },
    currentSlot: { type: slotSnapshotSchema, required: true },
    note: { type: String, trim: true, maxlength: MAX_NOTE_LENGTH, default: null },
    status: {
      type: String,
      enum: Object.values(SLOT_CHANGE_STATUS),
      default: SLOT_CHANGE_STATUS.PENDING,
      required: true,
    },

    // Set by the Advisor or Coordinator who answers it (Req 48): the exact replacement slot when Approved, and an
    // optional response note either way.
    replacementSlot: { type: slotSnapshotSchema, default: null },
    responseNote: { type: String, trim: true, default: null },
    respondedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    respondedAt: { type: Date, default: null },

    // Set once the student withdraws it (Req 42).
    withdrawnAt: { type: Date, default: null },
  },
  { timestamps: true },
);

// At most one Pending request per slot of a schedule: two submissions for the same slot sent at the same moment
// can't both get in. Once it is answered or withdrawn, the same slot may be asked about again.
slotChangeRequestSchema.index(
  { draft: 1, offering: 1, componentType: 1 },
  { unique: true, partialFilterExpression: { status: SLOT_CHANGE_STATUS.PENDING }, name: 'one_pending_request_per_slot' },
);
// Req 41: a student's own requests, newest first.
slotChangeRequestSchema.index({ student: 1, createdAt: -1 });
// Req 81: whether a schedule still has a Pending request.
slotChangeRequestSchema.index({ draft: 1, status: 1 });

module.exports = mongoose.models.SlotChangeRequest || mongoose.model('SlotChangeRequest', slotChangeRequestSchema);
