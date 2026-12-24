const mongoose = require('mongoose');

/** Tin của bot thông báo đã được tự ghi sổ. _id là "chatId:messageId" nên không thể ghi hai lần. */
const AutoNoticeSchema = new mongoose.Schema({
  _id: String,
  createdAt: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 30 }
}, { versionKey: false });

module.exports = mongoose.model('AutoNotice', AutoNoticeSchema);
