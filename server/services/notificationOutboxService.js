const Outbox = require('../models/NotificationOutbox');
const Notification = require('../models/Notification');

// Delivery remains best-effort. Keep failed entries for the next inbox read instead of dropping them.
async function flushForRecipient(recipient) {
  try {
    const pending = await Outbox.find({ recipient }).sort({ createdAt: 1, _id: 1 }).limit(100).lean();
    for (const notice of pending) {
      try {
        try {
          await Notification.create({ _id: notice._id, recipient: notice.recipient, type: notice.type,
            message: notice.message, link: notice.link, createdAt: notice.createdAt });
        } catch (error) {
          // A previous delivery may have succeeded before removing the queue entry. Preserve its read state.
          if (error.code !== 11000) throw error;
        }
        await Outbox.deleteOne({ _id: notice._id });
      } catch (error) {
        console.error('Notification remains queued for retry:', error.message);
      }
    }
  } catch (error) {
    console.error('Could not read queued notifications:', error.message);
  }
}

module.exports = { flushForRecipient };
