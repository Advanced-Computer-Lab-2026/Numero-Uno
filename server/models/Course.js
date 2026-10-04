const mongoose = require('mongoose');
const { SEASONS } = require('../utils/termRules');
const {
  MAJORS,
  COURSE_TYPES,
  MIN_SEMESTER,
  MAX_SEMESTER,
  MIN_CREDIT_HOURS,
  MAX_CREDIT_HOURS,
  MAX_NAME_LENGTH,
  CODE_COLLATION,
} = require('../utils/courseRules');

// Which major studies the course, and in which semester it is recommended for that major. A course can have
// a different semester per major: DMET 502 is semester 5 for DMET but semester 7 for CS.
const majorSchema = new mongoose.Schema(
  {
    major: { type: String, enum: MAJORS, required: true },
    semester: {
      type: Number,
      required: true,
      min: MIN_SEMESTER,
      max: MAX_SEMESTER,
      validate: { validator: Number.isInteger, message: 'Recommended semester must be a whole number.' },
    },
  },
  { _id: false },
);

// One course in the catalogue (Req 18). Electives live here too (type 'elective'). Offerings (Req 22) refer
// to a course and define its lecture, tutorial and lab groups for a term, so those are not stored here.
const courseSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, trim: true }, // normalized, e.g. "CSEN 102" (see courseRules)
    name: { type: String, required: true, trim: true, maxlength: MAX_NAME_LENGTH },
    creditHours: {
      type: Number,
      required: true,
      min: MIN_CREDIT_HOURS,
      max: MAX_CREDIT_HOURS,
      validate: { validator: Number.isInteger, message: 'Credit hours must be a whole number.' },
    },
    type: { type: String, enum: COURSE_TYPES, required: true },
    faculty: { type: String, trim: true, default: 'MET' }, // the system only covers MET (CS and DMET)
    majors: {
      type: [majorSchema],
      validate: [
        { validator: (majors) => majors.length > 0, message: 'A course needs at least one major.' },
        {
          validator: (majors) => new Set(majors.map((m) => m.major)).size === majors.length,
          message: 'Each major can appear only once.',
        },
      ],
    },
    seasons: {
      type: [{ type: String, enum: SEASONS }],
      validate: { validator: (seasons) => seasons.length > 0, message: 'A course needs at least one offering season.' },
    },
    // Other courses, not codes, so changing a course's code (Req 20) cannot break the link.
    prerequisites: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Course' }],
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

courseSchema.index({ code: 1 }, { unique: true, collation: CODE_COLLATION });

module.exports = mongoose.models.Course || mongoose.model('Course', courseSchema);
