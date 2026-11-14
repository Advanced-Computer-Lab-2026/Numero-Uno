const mongoose = require('mongoose');
const { MAJORS, MIN_SEMESTER, MAX_SEMESTER } = require('../utils/courseRules');
const { MAX_STUDY_GROUP_LENGTH } = require('../utils/templateRules');

// One course of the template: a published offering and the lecture, tutorial and lab group the study group
// attends. A slot is left empty only when the offering has no slot of that type. Slots are the _ids of
// subdocuments of the offering, so they are checked by scheduleTemplateService rather than by `ref`.
const entrySchema = new mongoose.Schema(
  {
    offering: { type: mongoose.Schema.Types.ObjectId, ref: 'CourseOffering', required: true },
    lectureSlot: { type: mongoose.Schema.Types.ObjectId, default: null },
    tutorialSlot: { type: mongoose.Schema.Types.ObjectId, default: null },
    labSlot: { type: mongoose.Schema.Types.ObjectId, default: null },
  },
  { _id: false },
);

// The standard weekly schedule of one study group of normal students (Req 28), e.g. CS semester 3 group G2 in
// Winter 2026/2027. Students are assigned to it once it is published (Req 30); see ScheduleAssignment.
const scheduleTemplateSchema = new mongoose.Schema(
  {
    academicTerm: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', required: true },
    major: { type: String, enum: MAJORS, required: true },
    semester: {
      type: Number,
      required: true,
      min: MIN_SEMESTER,
      max: MAX_SEMESTER,
      validate: { validator: Number.isInteger, message: 'Semester must be a whole number.' },
    },
    studyGroup: { type: String, required: true, trim: true, maxlength: MAX_STUDY_GROUP_LENGTH }, // normalized, e.g. "G2"
    entries: { type: [entrySchema], default: [] },
    // Only published templates can have students assigned (Req 30).
    published: { type: Boolean, default: false },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, optimisticConcurrency: true },
);

// One template per study group per term.
scheduleTemplateSchema.index({ academicTerm: 1, major: 1, semester: 1, studyGroup: 1 }, { unique: true });

module.exports = mongoose.models.ScheduleTemplate || mongoose.model('ScheduleTemplate', scheduleTemplateSchema);
