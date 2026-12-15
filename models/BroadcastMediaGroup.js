const mongoose = require('mongoose');

/**
 * Các message_id của một album Telegram (cùng media_group_id) trong một chat.
 * Dùng khi /cs và /send cần gửi cả album kèm caption.
 */
const BroadcastMediaGroupSchema = new mongoose.Schema({
  chatId: {
    type: String,
    required: true
  },
  mediaGroupId: {
    type: String,
    required: true
  },
  messageIds: {
    type: [Number],
    default: []
  }
}, { timestamps: true });

BroadcastMediaGroupSchema.index({ chatId: 1, mediaGroupId: 1 }, { unique: true });

module.exports = mongoose.model('BroadcastMediaGroup', BroadcastMediaGroupSchema);
