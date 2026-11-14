const mongoose = require('mongoose');
const { SEASONS } = require('../utils/termRules');
const { PLAN_STATUSES } = require('../utils/graduationPlanRules');

// One of the next Winter, Spring and Summer terms, and the courses the plan places in it.
const planTermSchema = new mongoose.Schema(
  {
    season: { type: String, enum: SEASONS, required: true },
    academicYear: { type: String, required: true, trim: true },
    courses: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Course' }],
  },
  { _id: false },
);

// Req 113: one Coordinator decision on a submitted plan. Kept for every decision, so the reason for a rejection
// stays with the plan after the Advisor corrects and resubmits it.
const reviewSchema = new mongoose.Schema(
  {
    decision: { type: String, enum: ['accepted', 'rejected'], required: true },
    note: { type: String, required: true, trim: true, maxlength: 1000 },
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    decidedAt: { type: Date, required: true },
  },
  { _id: false },
);

// An Advisor's plan for how an advising student completes their remaining courses within the next year
// (Req 103). It starts as the creating Advisor's private draft.
const graduationPlanSchema = new mongoose.Schema(
  {
    // One plan per student: a rejected plan returns to its Advisor as a draft rather than being replaced.
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    status: { type: String, enum: Object.values(PLAN_STATUSES), default: PLAN_STATUSES.DRAFT, index: true },
    terms: { type: [planTermSchema], default: [] },
    // Req 107: when the Advisor submitted the finished plan for the Coordinator's decision.
    submittedAt: { type: Date, default: null },
    reviewHistory: { type: [reviewSchema], default: [] },
  },
  { timestamps: true },
);

module.exports = mongoose.models.GraduationPlan || mongoose.model('GraduationPlan', graduationPlanSchema);
