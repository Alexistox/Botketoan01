const assert = require('assert');
const BroadcastGroupSet = require('../models/BroadcastGroupSet');
const {
  parseBroadcastGCommand,
  handleBroadcastG
} = require('../controllers/broadcastCommands');

assert.deepStrictEqual(parseBroadcastGCommand('/g'), {
  ok: false,
  error: 'missing_tag'
});
assert.deepStrictEqual(parseBroadcastGCommand('/g vip'), {
  ok: true,
  tag: 'vip',
  chatIds: []
});
assert.deepStrictEqual(parseBroadcastGCommand('/g VIP -100111'), {
  ok: true,
  tag: 'vip',
  chatIds: ['-100111']
});
assert.deepStrictEqual(parseBroadcastGCommand('/g vip -100111 -100222 -100333'), {
  ok: true,
  tag: 'vip',
  chatIds: ['-100111', '-100222', '-100333']
});
assert.deepStrictEqual(parseBroadcastGCommand('/g vip -100111,-100222, -100333'), {
  ok: true,
  tag: 'vip',
  chatIds: ['-100111', '-100222', '-100333']
});
assert.deepStrictEqual(parseBroadcastGCommand('/g vip -100111 -100111 -100222'), {
  ok: true,
  tag: 'vip',
  chatIds: ['-100111', '-100222']
});
assert.deepStrictEqual(parseBroadcastGCommand('/g@MyBot vip 123'), {
  ok: true,
  tag: 'vip',
  chatIds: ['123']
});
assert.deepStrictEqual(parseBroadcastGCommand('/g vip abc'), {
  ok: false,
  error: 'invalid_ids',
  tag: 'vip',
  invalid: ['abc']
});

function makeBot() {
  const sent = [];
  return {
    sent,
    sendMessage: async (chatId, text) => {
      sent.push({ chatId, text });
    }
  };
}

async function runHandlerTests() {
  const updates = [];
  BroadcastGroupSet.findOneAndUpdate = async (filter, update) => {
    updates.push({ filter, update });
    return {};
  };

  {
    const bot = makeBot();
    await handleBroadcastG(bot, {
      chat: { id: -100999, type: 'supergroup' },
      text: '/g vip'
    });
    assert.deepStrictEqual(updates[0], {
      filter: { tag: 'vip' },
      update: {
        $setOnInsert: { tag: 'vip' },
        $addToSet: { chatIds: { $each: ['-100999'] } }
      }
    });
    assert.strictEqual(bot.sent[0].text, '已将本群加入集合 "vip"。');
  }

  {
    const bot = makeBot();
    await handleBroadcastG(bot, {
      chat: { id: 111, type: 'private' },
      text: '/g vip -100111'
    });
    assert.deepStrictEqual(updates[1].update.$addToSet.chatIds.$each, ['-100111']);
    assert.strictEqual(bot.sent[0].text, '已将群组 -100111 加入集合 "vip"。');
  }

  {
    const bot = makeBot();
    await handleBroadcastG(bot, {
      chat: { id: 111, type: 'private' },
      text: '/g vip -100111 -100222 -100333'
    });
    assert.deepStrictEqual(updates[2].update.$addToSet.chatIds.$each, [
      '-100111',
      '-100222',
      '-100333'
    ]);
    assert.match(bot.sent[0].text, /已将 3 个群组加入集合 "vip"/);
    assert.match(bot.sent[0].text, /-100111/);
    assert.match(bot.sent[0].text, /-100222/);
    assert.match(bot.sent[0].text, /-100333/);
  }

  {
    const bot = makeBot();
    await handleBroadcastG(bot, {
      chat: { id: 111, type: 'private' },
      text: '/g vip'
    });
    assert.strictEqual(updates.length, 3);
    assert.match(bot.sent[0].text, /私聊中请填写群组ID/);
  }

  {
    const bot = makeBot();
    await handleBroadcastG(bot, {
      chat: { id: -100999, type: 'group' },
      text: '/g vip not-an-id'
    });
    assert.strictEqual(updates.length, 3);
    assert.match(bot.sent[0].text, /群组ID无效：not-an-id/);
  }
}

runHandlerTests()
  .then(() => {
    console.log('broadcast /g ids ok');
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
