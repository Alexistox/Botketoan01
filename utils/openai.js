const axios = require('axios');
const { parseExtractedMoneyText } = require('./formatter');

const GOOGLE_AI_KEY = process.env.GOOGLE_AI_API_KEY || process.env.GEMINI_API_KEY || '';
const GOOGLE_AI_MODEL = process.env.GOOGLE_AI_MODEL || 'gemini-3.5-flash-lite';
const GOOGLE_AI_BASE = String(
  process.env.GOOGLE_AI_BASE_URL ||
    'https://generativelanguage.googleapis.com/v1beta/openai/'
).replace(/\/$/, '');
const VISION_PROVIDER = String(process.env.VISION_PROVIDER || 'google').toLowerCase();
const PIC_VISION_MODEL = process.env.OPENROUTER_MODEL || 'qwen/qwen3.7-flash';
const PIC_VISION_FALLBACK_MODELS = String(process.env.OPENROUTER_FALLBACK_MODELS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const OPENAI_VISION_MODEL = process.env.OPENAI_MODEL || 'gpt-4o-mini';

function picVisionUrl() {
  const base = process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1';
  return `${String(base).replace(/\/$/, '')}/chat/completions`;
}

function openRouterVisionModels() {
  const seen = new Set();
  const models = [];
  for (const m of [PIC_VISION_MODEL, ...PIC_VISION_FALLBACK_MODELS]) {
    const id = String(m || '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    models.push(id);
  }
  return models;
}

function stripModelFences(content) {
  return String(content || '')
    .trim()
    .replace(/^```(?:json|text)?/i, '')
    .replace(/```$/, '')
    .trim();
}

function emptyToNull(value) {
  if (value == null) return null;
  const text = String(value).trim();
  if (!text || /^(null|none|n\/a|không tìm thấy|khong tim thay|未找到)$/i.test(text)) return null;
  return text;
}

function visionError(label, error) {
  const status = error.response && error.response.status;
  const detail = error.response && error.response.data
    ? JSON.stringify(error.response.data).slice(0, 200)
    : error.message;
  console.error(`Vision ${label}${status ? ` HTTP ${status}` : ''}: ${detail}`);
}

async function visionChatOnce({ url, headers, model, prompt, imageBuffer, maxTokens, label }) {
  const base64Url = `data:image/jpeg;base64,${imageBuffer.toString('base64')}`;
  const response = await axios.post(url, {
    model,
    temperature: 0,
    max_tokens: maxTokens,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: prompt },
          { type: 'image_url', image_url: { url: base64Url } }
        ]
      }
    ]
  }, {
    timeout: 30000,
    headers
  });
  const content = response.data?.choices?.[0]?.message?.content;
  if (!content) {
    console.error(`Vision ${label}: invalid response`);
    return null;
  }
  return stripModelFences(content);
}

/** Mặc định Google AI Studio gemini-3.5-flash-lite; openai|openrouter giữ đường cũ. */
async function visionChat(prompt, imageBuffer, maxTokens) {
  const attempts = [];
  const useGoogle =
    GOOGLE_AI_KEY &&
    (VISION_PROVIDER === 'google' ||
      (VISION_PROVIDER !== 'openai' && VISION_PROVIDER !== 'openrouter'));
  if (useGoogle) {
    attempts.push({
      label: `google/${GOOGLE_AI_MODEL}`,
      url: `${GOOGLE_AI_BASE}/chat/completions`,
      model: GOOGLE_AI_MODEL,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${GOOGLE_AI_KEY}`,
      },
    });
  } else {
    if (process.env.OPENROUTER_API_KEY) {
      for (const model of openRouterVisionModels()) {
        attempts.push({
          label: `openrouter/${model}`,
          url: picVisionUrl(),
          model,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
            'HTTP-Referer': 'https://github.com/Alexistox/Botketoan01',
            'X-Title': 'botketoan',
          },
        });
      }
    }
    if (process.env.OPENAI_API_KEY) {
      attempts.push({
        label: `openai/${OPENAI_VISION_MODEL}`,
        url: 'https://api.openai.com/v1/chat/completions',
        model: OPENAI_VISION_MODEL,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        },
      });
    }
  }
  if (!attempts.length) {
    console.error('Vision: thiếu GOOGLE_AI_API_KEY (xem google-ai.env.sample)');
    return null;
  }

  for (let i = 0; i < attempts.length; i++) {
    const a = attempts[i];
    try {
      const content = await visionChatOnce({
        ...a,
        prompt,
        imageBuffer,
        maxTokens,
      });
      if (content) return content;
    } catch (error) {
      visionError(a.label, error);
    }
    const next = attempts[i + 1];
    if (next) console.warn(`Vision: ${a.label} lỗi → thử ${next.label}`);
  }
  return null;
}

/**
 * Trích xuất thông tin ngân hàng từ ảnh lệnh /c, qua OpenRouter Gemini Flash.
 * @param {Buffer} imageBuffer - Buffer chứa dữ liệu ảnh
 * @returns {Object|null} - Thông tin ngân hàng trích xuất được hoặc null nếu thất bại
 */
const extractBankInfoFromImage = async (imageBuffer) => {
  try {
    const prompt = `Nếu ảnh không có tài khoản ngân hàng, QR nhận tiền, hoặc biên lai chuyển khoản, chỉ trả JSON với mọi trường null. Không đoán, không bịa tên ngân hàng hay số tài khoản.

Trích xuất thông tin tài khoản nhìn thấy trên ảnh. Trả về đúng một JSON, không markdown:
{"bankName":null,"bankNameEnglish":null,"accountNumber":null,"accountName":null}

bankName là tên ngân hàng đúng chữ trên ảnh. bankNameEnglish là tên tiếng Anh nếu có trên ảnh, không thì null. accountNumber chỉ gồm chữ số. accountName là tên chủ tài khoản.`;

    const content = await visionChat(prompt, imageBuffer, 300);
    if (!content) return null;

    const jsonMatch = content.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    const parsed = JSON.parse(jsonMatch[0]);
    const bankInfo = {
      bankName: emptyToNull(parsed.bankName),
      bankNameEnglish: emptyToNull(parsed.bankNameEnglish),
      accountNumber: emptyToNull(parsed.accountNumber)
        ? String(parsed.accountNumber).replace(/\s+/g, '')
        : null,
      accountName: emptyToNull(parsed.accountName)
    };
    if (!bankInfo.bankName && !bankInfo.bankNameEnglish && !bankInfo.accountNumber && !bankInfo.accountName) {
      return null;
    }
    return bankInfo;
  } catch (error) {
    console.error('Error parsing bank vision:', error.message);
    return null;
  }
};

/**
 * Trích xuất số tiền từ ảnh khi /pic on, qua OpenRouter Gemini Flash.
 * @param {Buffer} imageBuffer - Buffer chứa dữ liệu ảnh
 * @returns {Number|null} - Số tiền trích xuất được hoặc null nếu thất bại
 */
const extractMoneyAmountFromImage = async (imageBuffer) => {
  try {
    const prompt = `Nếu ảnh không phải biên lai hoặc thông báo biến động số dư, hoặc không nhìn thấy số tiền giao dịch, chỉ trả về null. Không đoán. Không lấy số trong ví dụ làm đáp án.

Hãy tìm SỐ TIỀN GIAO DỊCH trên ảnh biên lai và trả về ĐỦ chữ số.

Số tiền là số in đậm cạnh "đ" / "VND" / "đồng", thường ngay dưới "Thành công".
KHÔNG lấy số tài khoản, mã giao dịch, mã tra soát, mã tham chiếu, ngày, giờ.
Thông báo biến động số dư (vd: "ACB: TK 51491307(VND) - 20,000 luc 20:45 ... So du 50,000"): lấy số ngay sau dấu +/- cạnh (VND) (→ 20000); KHÔNG lấy "Số dư" (50,000), số tài khoản hay mã GD.

Dấu phân cách hàng nghìn (bỏ khi trả về):
- phẩy: 10,000,000 → 10000000
- chấm kiểu Việt Nam: 20.000 → 20000 ; 1.234.567 → 1234567 ; 3.500.000,75 → 3500000.75
- khoảng trắng / narrow space (VPBank): "20 000 đ" → 20000 ; "1 234 567" → 1234567
- 500,000 đ → 500000
- $2,500,000.50 → 2500000.50

"20 000" và "20.000" là HAI MƯƠI NGHÌN. KHÔNG được trả về 20.
Gộp mọi nhóm 3 chữ số sau dấu cách hoặc dấu chấm nghìn. Không bỏ số 0.

Chỉ trả về chữ số (và dấu chấm nếu có phần thập phân thật). Ví dụ: 20000`;

    const content = await visionChat(`${prompt}\n\nChỉ một dòng số, không markdown, không giải thích.`, imageBuffer, 100);
    if (!content) return null;

    const amount = parseExtractedMoneyText(content);
    return amount == null || Number.isNaN(amount) ? null : amount;
  } catch (error) {
    console.error('Error parsing money vision:', error.message);
    return null;
  }
};

module.exports = {
  extractBankInfoFromImage,
  extractMoneyAmountFromImage
};
