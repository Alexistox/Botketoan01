const Group = require('../models/Group');
const Transaction = require('../models/Transaction');
const MessageLog = require('../models/MessageLog');
const { isUserAdmin, isUserOperator } = require('../utils/permissions');
const {
  parseInlineLedgerQuery,
  pickDepositByReportId,
  pickPaymentByReportId,
  buildLedgerInlineResult
} = require('../utils/inlineLedgerLookup');

const INLINE_OPTIONS = { cache_time: 1, is_personal: true };
const MAX_RESULTS = 50;

function sessionFilter(chatId, lastClearDate, kind) {
  return {
    chatId: String(chatId),
    type: kind === 'payment' ? 'payment' : { $in: ['deposit', 'withdraw'] },
    timestamp: { $gt: lastClearDate || new Date(0) },
    skipped: { $ne: true }
  };
}

async function loadSessionTransactions(chatId, lastClearDate, kind) {
  return Transaction.find(sessionFilter(chatId, lastClearDate, kind)).sort({ timestamp: -1 });
}

function pickByReportId(transactionsNewestFirst, parsed) {
  if (parsed.kind === 'payment') return pickPaymentByReportId(transactionsNewestFirst, parsed.id);
  return pickDepositByReportId(transactionsNewestFirst, parsed.id);
}

async function groupTitle(bot, chatId) {
  const id = String(chatId);
  try {
    const chat = await bot.getChat(id);
    const name = chat.title
      || [chat.first_name, chat.last_name].filter(Boolean).join(' ')
      || (chat.username ? `@${chat.username}` : '');
    if (name) return name;
  } catch (error) {
    // Fall back to the last logged group name.
  }
  try {
    const logged = await MessageLog.findOne({ chatId: id, groupName: { $nin: [null, ''] } })
      .sort({ timestamp: -1 })
      .select('groupName')
      .lean();
    if (logged && logged.groupName) return logged.groupName;
  } catch (error) {
    // Title is optional; the chat id still identifies the group.
  }
  return id;
}

async function listCandidateGroups(userId, chatId) {
  if (chatId) {
    const allowed = await isUserOperator(userId, chatId);
    if (!allowed) return [];
    const group = await Group.findOne({ chatId: String(chatId) });
    return group ? [group] : [];
  }

  if (await isUserAdmin(userId)) {
    return Group.find({}).sort({ updatedAt: -1 });
  }

  return Group.find({ 'operators.userId': String(userId) }).sort({ updatedAt: -1 });
}

function hintResult() {
  return {
    type: 'article',
    id: 'inline-ledger-hint',
    title: '查看账单原始消息',
    description: '输入 ID，例如 36 或 !2。多个群时加群 ID：-100… 36',
    input_message_content: {
      message_text: '在输入框输入 @bot 36 或 @bot !2 查看原始消息链接，不要点发送。'
    }
  };
}

async function buildInlineLedgerResults(bot, userId, queryText) {
  if (!userId) return [];

  const parsed = parseInlineLedgerQuery(queryText);
  if (!parsed.ok) return [];

  const groups = await listCandidateGroups(userId, parsed.chatId || null);
  if (!groups.length) return [];

  if (parsed.empty) return [hintResult()];

  const labelGroup = !parsed.chatId && groups.length > 1;
  const results = [];

  for (const group of groups) {
    if (results.length >= MAX_RESULTS) break;
    const transactions = await loadSessionTransactions(group.chatId, group.lastClearDate, parsed.kind);
    const tx = pickByReportId(transactions, parsed);
    if (!tx) continue;
    const title = labelGroup ? await groupTitle(bot, group.chatId) : '';
    results.push(buildLedgerInlineResult({
      tx,
      chatId: group.chatId,
      id: parsed.id,
      kind: parsed.kind,
      groupTitle: title,
      labelGroup
    }));
  }

  return results;
}

async function handleInlineLedgerQuery(bot, inlineQuery) {
  const queryId = inlineQuery && inlineQuery.id;
  if (!queryId) return;
  try {
    const userId = inlineQuery.from && inlineQuery.from.id;
    const results = await buildInlineLedgerResults(bot, userId, inlineQuery.query);
    await bot.answerInlineQuery(queryId, results, INLINE_OPTIONS);
  } catch (error) {
    console.error('Error handling inline ledger query:', error);
    try {
      await bot.answerInlineQuery(queryId, [], INLINE_OPTIONS);
    } catch (answerError) {
      console.error('Error answering inline ledger query:', answerError);
    }
  }
}

module.exports = {
  handleInlineLedgerQuery,
  buildInlineLedgerResults,
  loadSessionTransactions,
  pickByReportId
};
