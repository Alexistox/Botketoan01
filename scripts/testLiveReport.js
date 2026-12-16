const assert = require('assert');
const {
  PAYMENT_PAGE_SIZE,
  shouldKeepLiveReport,
  nextLiveReportPointer,
  clearLiveReportPointer,
  publishLiveReport
} = require('../utils/liveReport');

assert.strictEqual(shouldKeepLiveReport(1), false);
assert.strictEqual(shouldKeepLiveReport(4), false);
assert.strictEqual(shouldKeepLiveReport(5), true);
assert.strictEqual(shouldKeepLiveReport(6), false);
assert.strictEqual(shouldKeepLiveReport(10), true);
assert.strictEqual(shouldKeepLiveReport(15), true);
assert.strictEqual(shouldKeepLiveReport(0), false);
assert.strictEqual(PAYMENT_PAGE_SIZE, 3);
assert.strictEqual(shouldKeepLiveReport(3, PAYMENT_PAGE_SIZE), true);
assert.strictEqual(shouldKeepLiveReport(2, PAYMENT_PAGE_SIZE), false);
assert.strictEqual(shouldKeepLiveReport(6, PAYMENT_PAGE_SIZE), true);
assert.deepStrictEqual(nextLiveReportPointer([1], [2], 3, PAYMENT_PAGE_SIZE, 'payment'), {
  deleteIds: [1],
  liveReportMessageIds: [2],
  liveReportKept: true,
  liveReportKind: 'payment'
});

assert.deepStrictEqual(nextLiveReportPointer([11], [22], 4), {
  deleteIds: [11],
  liveReportMessageIds: [22],
  liveReportKept: false,
  liveReportKind: 'deposit'
});
assert.deepStrictEqual(nextLiveReportPointer([44], [55], 5), {
  deleteIds: [44],
  liveReportMessageIds: [55],
  liveReportKept: true,
  liveReportKind: 'deposit'
});
assert.deepStrictEqual(nextLiveReportPointer([], [66], 6), {
  deleteIds: [],
  liveReportMessageIds: [66],
  liveReportKept: false,
  liveReportKind: 'deposit'
});
assert.deepStrictEqual(
  nextLiveReportPointer({ ids: [70], kept: true, kind: 'deposit' }, [71], 6, 5, 'deposit'),
  { deleteIds: [], liveReportMessageIds: [71], liveReportKept: false, liveReportKind: 'deposit' }
);
assert.deepStrictEqual(
  nextLiveReportPointer({ ids: [50], kept: true, kind: 'deposit' }, [51], 1, PAYMENT_PAGE_SIZE, 'payment'),
  { deleteIds: [50], liveReportMessageIds: [51], liveReportKept: false, liveReportKind: 'payment' }
);
assert.deepStrictEqual(
  nextLiveReportPointer({ ids: [80], kept: true, kind: 'payment' }, [81], 4, PAYMENT_PAGE_SIZE, 'payment'),
  { deleteIds: [], liveReportMessageIds: [81], liveReportKept: false, liveReportKind: 'payment' }
);
assert.deepStrictEqual(
  nextLiveReportPointer({ ids: [60], kept: true, kind: 'payment' }, [61], 6, 5, 'deposit'),
  { deleteIds: [60], liveReportMessageIds: [61], liveReportKept: false, liveReportKind: 'deposit' }
);

const cleared = { liveReportMessageIds: [1, 2], liveReportKept: true, liveReportKind: 'deposit' };
clearLiveReportPointer(cleared);
assert.deepStrictEqual(cleared.liveReportMessageIds, []);
assert.strictEqual(cleared.liveReportKept, false);
assert.strictEqual(cleared.liveReportKind, null);

function fakeBot(deleted) {
  let seq = 100;
  return {
    async sendMessage() {
      seq += 1;
      return { message_id: seq };
    },
    async deleteMessage(_chatId, id) {
      deleted.push(id);
    },
    lastId() {
      return seq;
    }
  };
}

function fakeGroup() {
  return {
    liveReportMessageIds: [],
    async save() {
      this.snapshot = [...this.liveReportMessageIds];
    }
  };
}

async function publishCount(bot, group, n, html) {
  await publishLiveReport(
    bot,
    group,
    -1001,
    html || `report ${n}`,
    { parse_mode: 'HTML' },
    { totalCount: n, entries: [] }
  );
}

(async () => {
  const deleted = [];
  const bot = fakeBot(deleted);
  const group = fakeGroup();
  const kept = [];

  for (let n = 1; n <= 11; n += 1) {
    await publishCount(bot, group, n);
    if (n % 5 === 0) {
      kept.push(bot.lastId());
      assert.strictEqual(group.liveReportKept, true, `count ${n} should keep its board`);
      assert.deepStrictEqual(group.liveReportMessageIds, [bot.lastId()]);
    }
  }

  assert.deepStrictEqual(deleted, [101, 102, 103, 104, 106, 107, 108, 109]);
  assert.deepStrictEqual(kept, [105, 110]);
  for (const id of kept) {
    assert.ok(!deleted.includes(id), `kept report ${id} was deleted`);
  }
  assert.deepStrictEqual(group.liveReportMessageIds, [111]);
  assert.deepStrictEqual(group.snapshot, [111]);

  const chunkDeleted = [];
  const chunkBot = fakeBot(chunkDeleted);
  const chunkGroup = fakeGroup();
  await publishCount(chunkBot, chunkGroup, 1, 'x'.repeat(4000));
  assert.strictEqual(chunkGroup.liveReportMessageIds.length, 2);
  const chunkIds = [...chunkGroup.liveReportMessageIds];
  await publishCount(chunkBot, chunkGroup, 2, 'next');
  assert.deepStrictEqual(chunkDeleted, chunkIds);

  const failing = fakeGroup();
  failing.liveReportMessageIds = [7];
  const failingBot = {
    async sendMessage() {
      return { message_id: 8 };
    },
    async deleteMessage() {
      throw new Error('no permission');
    }
  };
  await publishLiveReport(failingBot, failing, -1001, 'still sent', { parse_mode: 'HTML' }, { totalCount: 2 });
  assert.deepStrictEqual(failing.liveReportMessageIds, [8]);

  const payDeleted = [];
  const payBot = fakeBot(payDeleted);
  const payGroup = fakeGroup();
  const payKept = [];
  for (let n = 1; n <= 7; n += 1) {
    await publishLiveReport(
      payBot,
      payGroup,
      -1001,
      `pay ${n}`,
      { parse_mode: 'HTML' },
      { totalCount: n, entries: [] },
      PAYMENT_PAGE_SIZE,
      'payment'
    );
    if (n % PAYMENT_PAGE_SIZE === 0) {
      payKept.push(payBot.lastId());
      assert.strictEqual(payGroup.liveReportKept, true, `payment ${n} should keep its board`);
      assert.strictEqual(payGroup.liveReportKind, 'payment');
    }
  }
  assert.deepStrictEqual(payDeleted, [101, 102, 104, 105]);
  assert.deepStrictEqual(payKept, [103, 106]);
  assert.deepStrictEqual(payGroup.liveReportMessageIds, [107]);

  const mixedDeleted = [];
  const mixedBot = fakeBot(mixedDeleted);
  const mixedGroup = fakeGroup();
  for (let n = 1; n <= 5; n += 1) await publishCount(mixedBot, mixedGroup, n);
  const keptDeposit = 105;
  assert.strictEqual(mixedGroup.liveReportKept, true);
  await publishLiveReport(
    mixedBot,
    mixedGroup,
    -1001,
    'pay 1',
    { parse_mode: 'HTML' },
    { totalCount: 1 },
    PAYMENT_PAGE_SIZE,
    'payment'
  );
  assert.ok(mixedDeleted.includes(keptDeposit), 'incomplete % deletes the finished deposit page');

  const payFirst = fakeGroup();
  const payFirstDeleted = [];
  const payFirstBot = fakeBot(payFirstDeleted);
  for (let n = 1; n <= 3; n += 1) {
    await publishLiveReport(
      payFirstBot,
      payFirst,
      -1001,
      `pay ${n}`,
      { parse_mode: 'HTML' },
      { totalCount: n },
      PAYMENT_PAGE_SIZE,
      'payment'
    );
  }
  const keptPayment = payFirstBot.lastId();
  assert.strictEqual(payFirst.liveReportKept, true);
  await publishLiveReport(
    payFirstBot,
    payFirst,
    -1001,
    'deposit 1',
    { parse_mode: 'HTML' },
    { totalCount: 1 }
  );
  assert.ok(payFirstDeleted.includes(keptPayment), 'incomplete +/- deletes the finished payment page');

  const refreshDeleted = [];
  const refreshBot = fakeBot(refreshDeleted);
  const refreshGroup = fakeGroup();
  await publishCount(refreshBot, refreshGroup, 4);
  const openBoard = refreshBot.lastId();
  await publishCount(refreshBot, refreshGroup, 4);
  assert.deepStrictEqual(refreshDeleted, [openBoard]);
  assert.strictEqual(refreshGroup.liveReportKept, false);

  console.log('live report ok');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
