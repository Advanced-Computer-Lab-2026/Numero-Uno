const mongoose = require('mongoose');

const STATUSES = Object.freeze({
  PENDING: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
});

const NOTE_MAX_LENGTH = 1000;

const schema = new mongoose.Schema({
  student: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    immutable: true,
  },
  course: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Course',
    required: true,
    immutable: true,
  },
  // The second mandatory course involved in a restricted-pair request.
  relatedCourse: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Course',
    immutable: true,
  },
  advisor: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    immutable: true,
  },
  reason: {
    type: String,
    required: true,
    trim: true,
    maxlength: 2000,
    immutable: true,
  },
  grounds: {
    type: String,
    enum: [
      'first_makeup',
      'second_makeup',
      'deferral_hours',
      'deferral_pairs',
    ],
    immutable: true,
    required: true,
  },
  status: {
    type: String,
    enum: Object.values(STATUSES),
    default: STATUSES.PENDING,
    required: true,
  },
  response: {
    note: {
      type: String,
      trim: true,
      maxlength: NOTE_MAX_LENGTH,
    },
    decidedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    decidedAt: Date,
  },
}, { timestamps: true });

schema.index({ status: 1, createdAt: -1 });
schema.index({ student: 1, course: 1, createdAt: -1 });
schema.index({ advisor: 1, status: 1, createdAt: -1 });

module.exports =
  mongoose.models.MandatoryCourseRemovalRequest ||
  mongoose.model('MandatoryCourseRemovalRequest', schema);

module.exports.STATUSES = STATUSES;
module.exports.NOTE_MAX_LENGTH = NOTE_MAX_LENGTH;