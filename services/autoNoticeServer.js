const http = require('http');
const crypto = require('crypto');
const { handleDirectNotice } = require('../controllers/autoLedger');

const MAX_BODY = 4096;
const digest = (value) => crypto.createHash('sha256').update(String(value)).digest();

function readNotice(raw) {
  const data = JSON.parse(raw);
  const valid =
    /^-?\d{1,20}$/.test(String(data.chat_id)) &&
    Number.isSafeInteger(data.message_id) && data.message_id > 0 &&
    ['in', 'out'].includes(data.direction) &&
    Number.isSafeInteger(data.amount) && data.amount > 0 &&
    // Tin thử có ref riêng: thiếu cờ test hoặc cờ đi kèm mã giao dịch thật đều bị từ chối
    (data.test === undefined ? /^\d+:\d+$/.test(data.ref) : data.test === true && data.ref === 'test') &&
    data.from && Number.isSafeInteger(data.from.id) && typeof data.from.first_name === 'string';
  if (!valid) throw new Error('dữ liệu không hợp lệ');
  return data;
}

/**
 * Cổng nhận giao dịch từ bot "Tiền về", vì Telegram không chuyển tin giữa hai bot.
 * Chỉ nghe trong máy (127.0.0.1) và cần AUTO_NOTICE_SECRET. Thiếu cấu hình thì không mở.
 */
function startAutoNoticeServer(bot) {
  const secret = process.env.AUTO_NOTICE_SECRET;
  const port = process.env.AUTO_NOTICE_PORT;
  if (!secret || !port) return null;
  const expected = digest(`Bearer ${secret}`);

  const server = http.createServer(async (req, res) => {
    const reply = (status, result) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ result }));
    };
    if (!crypto.timingSafeEqual(digest(req.headers.authorization || ''), expected)) return reply(401, 'unauthorized');
    if (req.method !== 'POST' || req.url !== '/notice') return reply(404, 'not_found');
    let notice;
    try {
      let raw = '';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > MAX_BODY) return reply(413, 'too_large');
      }
      notice = readNotice(raw);
    } catch (error) {
      return reply(400, 'invalid');
    }
    try {
      return reply(200, await handleDirectNotice(bot, notice));
    } catch (error) {
      console.error('Error in autoNoticeServer:', error.message);
      return reply(503, 'retry');
    }
  });
  server.on('error', (error) => console.error('Auto notice server error:', error.message));
  server.listen(Number(port), '127.0.0.1', () => console.log(`Auto notice server listening on 127.0.0.1:${server.address().port}`));
  return server;
}

module.exports = { startAutoNoticeServer };
