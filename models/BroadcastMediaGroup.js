const mongoose = require('mongoose');

const albumItemSchema = new mongoose.Schema({
  messageId: { type: Number, required: true },
  fileId: { type: String, default: '' },
  caption: { type: String, default: '' }
}, { _id: false });

/**
 * Các message_id của một album Telegram (cùng media_group_id) trong một chat.
 * items giữ file ảnh để /pic on gọi từng ảnh khi được reply.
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
  },
  items: {
    type: [albumItemSchema],
    default: []
  }
}, { timestamps: true });

BroadcastMediaGroupSchema.index({ chatId: 1, mediaGroupId: 1 }, { unique: true });

module.exports = mongoose.model('BroadcastMediaGroup', BroadcastMediaGroupSchema);
