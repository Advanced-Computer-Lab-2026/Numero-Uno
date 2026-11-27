const mongoose = require('mongoose');
const Notification = require('../models/Notification');
const AppError = require('../utils/AppError');
const { flushForRecipient } = require('./notificationOutboxService');

// Newest N only; paging is out of scope for now but the list must never grow unbounded.
const LIST_LIMIT = 100;

const NOT_FOUND = 'Notification not found.';

// The shape sent to the client. `recipient` is left out: it is always the caller.
const toDto = (n) => ({ id: n.id, type: n.type, message: n.message, link: n.link ?? null, read: n.read, createdAt: n.createdAt });

// Like profileService, every read/write here takes the authenticated user (from the verified token)
// and puts `recipient: user._id` in the query itself. There is no way to name another user's
// notifications, and no separate "is this yours?" check that could be forgotten.

async function listOwn(user) {
  await flushForRecipient(user._id);
  const [notifications, unreadCount] = await Promise.all([
    Notification.find({ recipient: user._id }).sort({ createdAt: -1 }).limit(LIST_LIMIT),
    Notification.countDocuments({ recipient: user._id, read: false }),
  ]);
  return { notifications: notifications.map(toDto), unreadCount };
}

// Idempotent: marking an already-read notification returns it unchanged. Someone else's notification
// and one that doesn't exist look identical (404), so ids can't be probed.
async function markOwnRead(user, id) {
  if (!mongoose.isValidObjectId(id)) throw new AppError(404, NOT_FOUND);
  const notification = await Notification.findOneAndUpdate(
    { _id: id, recipient: user._id },
    { read: true },
    { returnDocument: 'after' },
  );
  if (!notification) throw new AppError(404, NOT_FOUND);
  return toDto(notification);
}

async function markAllOwnRead(user) {
  const { modifiedCount } = await Notification.updateMany(
    { recipient: user._id, read: false },
    { read: true },
  );
  return { updated: modifiedCount };
}

// The entry point for later requirements (swap requests, approval decisions, ...) to notify a user.
// Not called by anything in Req 5 itself; it keeps "how a notification is created" in one place.
// `link` (optional, Req 117) is the key of the page the notification is about. Students are notified through
// studentNotificationService.notifyStudent, which also checks the event is for that student's type.
async function createNotification({ recipient, message, type, link }) {
  return Notification.create({ recipient, message, type, link });
}

module.exports = { listOwn, markOwnRead, markAllOwnRead, createNotification };
