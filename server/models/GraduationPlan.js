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
  },
  { timestamps: true },
);

module.exports = mongoose.models.GraduationPlan || mongoose.model('GraduationPlan', graduationPlanSchema);
