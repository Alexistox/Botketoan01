const Group = require('../models/Group');
const Transaction = require('../models/Transaction');

function normalizeGroupChatId(raw) {
  if (raw == null) return null;
  const s = String(raw).trim().split('@')[0].trim();
  if (!s || !/^-?\d+$/.test(s)) return null;
  if (s.startsWith('-')) return s;
  return `-100${s}`;
}

function parseLedgerIdStart(text) {
  const match = String(text || '').trim().match(/^\/nid(?:@\w+)?\s+(-?\d+)\s+(\d+)\s*$/i);
  if (!match) return { ok: false };
  const chatId = normalizeGroupChatId(match[1]);
  const n = Number(match[2]);
  if (!chatId || !Number.isInteger(n) || n < 1) return { ok: false };
  return { ok: true, chatId, n };
}

function displayedDepositId(tx, indexFromNewest, total) {
  if (tx && tx.displayId != null && Number.isFinite(Number(tx.displayId))) {
    return Number(tx.displayId);
  }
  return total - indexFromNewest;
}

function maxDisplayedDepositId(oldestFirst) {
  let max = 0;
  (oldestFirst || []).forEach((tx, index) => {
    const id = tx && tx.displayId != null && Number.isFinite(Number(tx.displayId))
      ? Number(tx.displayId)
      : index + 1;
    if (id > max) max = id;
  });
  return max;
}

function usesStoredDepositIds(group, transactions) {
  if (group && group.nextDepositId != null) return true;
  return (transactions || []).some((tx) => tx && tx.displayId != null);
}

function sessionDepositFilter(chatId, lastClearDate) {
  return {
    chatId: String(chatId),
    type: { $in: ['deposit', 'withdraw'] },
    timestamp: { $gt: lastClearDate || new Date(0) },
    skipped: { $ne: true }
  };
}

async function loadSessionDeposits(chatId, lastClearDate) {
  return Transaction.find(sessionDepositFilter(chatId, lastClearDate)).sort({ timestamp: 1 });
}

async function freezeDepositDisplayIds(chatId, lastClearDate) {
  const transactions = await loadSessionDeposits(chatId, lastClearDate);
  for (let i = 0; i < transactions.length; i += 1) {
    const tx = transactions[i];
    if (tx.displayId != null) continue;
    tx.displayId = i + 1;
    await tx.save();
  }
  return transactions;
}

async function ensureGroup(chatId) {
  let group = await Group.findOne({ chatId: String(chatId) });
  if (!group) {
    group = new Group({ chatId: String(chatId), lastClearDate: new Date() });
    await group.save();
  }
  return group;
}

async function setNextDepositId(chatId, n) {
  const group = await ensureGroup(chatId);
  const transactions = await freezeDepositDisplayIds(chatId, group.lastClearDate);
  const max = maxDisplayedDepositId(transactions);
  if (n <= max) {
    return { ok: false, reason: 'too_small', max, n };
  }
  group.nextDepositId = n;
  await group.save();
  return { ok: true, n, max };
}

async function takeNextDepositDisplayId(chatId) {
  const before = await Group.findOneAndUpdate(
    { chatId: String(chatId), nextDepositId: { $ne: null } },
    { $inc: { nextDepositId: 1 } },
    { new: false }
  );
  if (!before || before.nextDepositId == null) return null;
  return Number(before.nextDepositId);
}

async function findDepositTransactionById(chatId, group, id) {
  const transactions = await loadSessionDeposits(chatId, group && group.lastClearDate);
  if (!transactions.length) return null;
  if (usesStoredDepositIds(group, transactions)) {
    return transactions.find((tx) => Number(tx.displayId) === id) || null;
  }
  return transactions[id - 1] || null;
}

function clearNextDepositId(group) {
  if (group) group.nextDepositId = null;
}

module.exports = {
  normalizeGroupChatId,
  parseLedgerIdStart,
  displayedDepositId,
  maxDisplayedDepositId,
  usesStoredDepositIds,
  freezeDepositDisplayIds,
  setNextDepositId,
  takeNextDepositDisplayId,
  findDepositTransactionById,
  clearNextDepositId
};
