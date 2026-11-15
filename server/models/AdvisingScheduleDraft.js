const mongoose = require('mongoose');

// Req 62, 71, 72 and 74: one editable advising schedule per student and academic term.
// Req 75-78: each course's chosen lecture, tutorial and lab group (a slot of its offering, or null when not
// chosen yet), named like a schedule template's entries. Every chosen slot holds one of its seats.
const entrySchema = new mongoose.Schema(
  {
    offering: { type: mongoose.Schema.Types.ObjectId, ref: 'CourseOffering', required: true },
    mandatory: { type: Boolean, default: false },
    lectureSlot: { type: mongoose.Schema.Types.ObjectId, default: null },
    tutorialSlot: { type: mongoose.Schema.Types.ObjectId, default: null },
    labSlot: { type: mongoose.Schema.Types.ObjectId, default: null },
  },
  { _id: false },
);

const advisingScheduleDraftSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    academicTerm: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', required: true },
    entries: { type: [entrySchema], default: [] },
    // Req 80: draft -> ready_for_review (the student sees it, read-only). Req 81: ready_for_review -> processed.
    status: { type: String, enum: ['draft', 'ready_for_review', 'processed'], default: 'draft' },
    // Req 81 & 123: how many times the schedule has been processed (1 = the first processed version).
    version: { type: Number, default: 0, min: 0 },
    readyAt: { type: Date },
    readyBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    processedAt: { type: Date },
    processedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true, optimisticConcurrency: true },
);

advisingScheduleDraftSchema.index({ student: 1, academicTerm: 1 }, { unique: true });

module.exports = mongoose.models.AdvisingScheduleDraft || mongoose.model('AdvisingScheduleDraft', advisingScheduleDraftSchema);
