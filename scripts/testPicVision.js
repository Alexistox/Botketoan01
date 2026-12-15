const assert = require('assert');

delete process.env.OPENROUTER_API_KEY;
const { extractMoneyAmountFromImage, extractBankInfoFromImage } = require('../utils/openai');

Promise.all([
  extractMoneyAmountFromImage(Buffer.from('not-an-image')),
  extractBankInfoFromImage(Buffer.from('not-an-image'))
]).then(([amount, bank]) => {
  assert.strictEqual(amount, null);
  assert.strictEqual(bank, null);
  console.log('pic and /c vision missing key ok');
}).catch((error) => {
  console.error(error);
  process.exit(1);
});
