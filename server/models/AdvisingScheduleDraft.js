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
    status: { type: String, enum: ['draft'], default: 'draft' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true, optimisticConcurrency: true },
);

advisingScheduleDraftSchema.index({ student: 1, academicTerm: 1 }, { unique: true });

module.exports = mongoose.models.AdvisingScheduleDraft || mongoose.model('AdvisingScheduleDraft', advisingScheduleDraftSchema);
