const mongoose = require('mongoose');

const studentCourseRecordSchema = new mongoose.Schema(
  {
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },

    course: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Course',
      required: true,
    },

    academicTerm: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'AcademicTerm',
      required: true,
    },

    examSession: {
      type: String,
      enum: ['regular', 'first-makeup', 'second-makeup'],
      default: 'regular',
      required: true,
    },

    status: {
      type: String,
      enum: ['completed', 'current', 'failed', 'unattended'],
      required: true,
      index: true,
    },

    grade: {
      type: String,
      trim: true,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

studentCourseRecordSchema.index(
  {
    student: 1,
    course: 1,
    academicTerm: 1,
    examSession: 1,
  },
  {
    unique: true,
  },
);

module.exports =
  mongoose.models.StudentCourseRecord ||
  mongoose.model('StudentCourseRecord', studentCourseRecordSchema);
