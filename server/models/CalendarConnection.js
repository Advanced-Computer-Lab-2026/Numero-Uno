const mongoose = require('mongoose');

// Req 116: a student's link to their third-party calendar, made through OAuth. Only the provider's refresh token
// is kept (never a calendar password), and it never leaves the server.
const calendarConnectionSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    provider: { type: String, enum: ['google'], required: true },
    refreshToken: { type: String, required: true, select: false },
    calendarId: { type: String, default: 'primary' },
    // The events created by the last synchronization, so the next one replaces them instead of adding copies.
    syncedEventIds: { type: [String], default: [] },
    lastSyncedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

module.exports = mongoose.models.CalendarConnection || mongoose.model('CalendarConnection', calendarConnectionSchema);
