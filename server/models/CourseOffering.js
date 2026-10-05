const mongoose = require('mongoose');
const { SEASONS } = require('../utils/termRules');

const eligibleGroupSchema = new mongoose.Schema(
  {
    major: {
      type: String,
      enum: ['CS', 'DMET'],
      required: true,
    },
    semester: {
      type: Number,
      required: true,
      min: 1,
      max: 8,
    },
  },
  { _id: false },
);

const slotSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ['lecture', 'tutorial', 'lab'],
      required: true,
    },

    groupNumber: {
      type: Number,
      required: true,
    },

    day: {
      type: String,
      required: true,
    },

    startTime: {
      type: String,
      required: true,
    },

    endTime: {
      type: String,
      required: true,
    },

    room: {
      type: String,
      required: true,
    },

    maxCapacity: {
      type: Number,
      required: true,
      min: 1,
    },

    assignedStudentCount: {
      type: Number,
      default: 0,
      min: 0,
    },
  },
  { _id: true },
);

slotSchema.virtual('remainingCapacity').get(function () {
  return this.maxCapacity - this.assignedStudentCount;
});

const courseOfferingSchema = new mongoose.Schema(
  {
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

    instructors: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
    ],

    eligibleGroups: {
      type: [eligibleGroupSchema],
      required: true,
    },

    published: {
      type: Boolean,
      default: false,
    },

    slots: {
      type: [slotSchema],
      default: [],
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  },
);



module.exports =
  mongoose.models.CourseOffering ||
  mongoose.model('CourseOffering', courseOfferingSchema);