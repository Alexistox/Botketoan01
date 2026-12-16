const path = require('path');

const ADMIN_PROMPT_PHOTO = path.join(__dirname, '..', 'assets', 'admin-join-prompt.png');

const ADMIN_RIGHT_TOKENS = [
  'change_info',
  'send_welcome_messages',
  'delete_messages',
  'restrict_members',
  'invite_users',
  'pin_messages',
  'manage_video_chats',
  'post_stories',
  'edit_stories',
  'delete_stories',
  'manage_tags',
  'promote_members'
];

const PROMPT_TEXT = '将机器人设为管理员，以便使用更多功能。';

const CONFIRM_TEXT = '已获得管理员权限。';
const BUTTON_TEXT = '授予权限';

const promptMessageIds = new Map();
const grantedAdminChatIds = new Set();
const skipPromptChatIds = new Set();
const SUPERGROUP_JOIN_WAIT_MS = 1500;

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function recordAdminGrant(chatId, status) {
  if (status === 'administrator' || status === 'creator') {
    grantedAdminChatIds.add(String(chatId));
  }
}

function linkAdminMigration(oldChatId, newChatId) {
  if (!grantedAdminChatIds.has(String(oldChatId))) return;
  const nextId = String(newChatId);
  skipPromptChatIds.add(nextId);
  grantedAdminChatIds.add(nextId);
}

function noteGroupMigration(msg) {
  if (!msg) return false;
  if (msg.migrate_to_chat_id) {
    linkAdminMigration(msg.chat.id, msg.migrate_to_chat_id);
    return true;
  }
  if (msg.migrate_from_chat_id) {
    linkAdminMigration(msg.migrate_from_chat_id, msg.chat.id);
    return true;
  }
  return false;
}

function shouldSendAdminPrompt(update) {
  if (classifyMyChatMember(update) !== 'prompt') return false;
  return !skipPromptChatIds.has(String(update.chat.id));
}

function buildAdminGrantUrl(username) {
  const name = String(username || '').replace(/^@/, '');
  return `https://t.me/${name}?startgroup=needadmin&admin=${ADMIN_RIGHT_TOKENS.join('+')}`;
}

function classifyMyChatMember(update) {
  const chatType = update && update.chat && update.chat.type;
  if (chatType !== 'group' && chatType !== 'supergroup') return null;

  const next = update.new_chat_member && update.new_chat_member.status;
  const prev = update.old_chat_member && update.old_chat_member.status;
  const joined = prev === 'left' || prev === 'kicked';

  if (next === 'member' && joined) return 'prompt';
  if (next === 'administrator' && prev !== 'administrator') return 'confirm';
  return null;
}

function rememberPrompt(chatId, messageId) {
  promptMessageIds.set(String(chatId), messageId);
}

function takePrompt(chatId) {
  const key = String(chatId);
  const messageId = promptMessageIds.get(key);
  promptMessageIds.delete(key);
  return messageId;
}

let usernamePromise = null;

function getBotUsername(bot) {
  if (!usernamePromise) {
    usernamePromise = bot.getMe().then((me) => {
      if (!me || !me.username) throw new Error('Bot username missing');
      return me.username;
    }).catch((error) => {
      usernamePromise = null;
      throw error;
    });
  }
  return usernamePromise;
}

async function sendAdminPrompt(bot, chatId) {
  const username = await getBotUsername(bot);
  const sent = await bot.sendPhoto(chatId, ADMIN_PROMPT_PHOTO, {
    caption: PROMPT_TEXT,
    reply_markup: {
      inline_keyboard: [[{ text: BUTTON_TEXT, url: buildAdminGrantUrl(username) }]]
    }
  }, {
    filename: 'admin-join-prompt.png',
    contentType: 'image/png'
  });
  if (sent && sent.message_id) rememberPrompt(chatId, sent.message_id);
}

async function confirmAdminPrompt(bot, chatId) {
  const messageId = takePrompt(chatId);
  if (!messageId) return;
  await bot.editMessageCaption(CONFIRM_TEXT, {
    chat_id: chatId,
    message_id: messageId,
    reply_markup: { inline_keyboard: [] }
  });
}

async function botIsAdmin(bot, chatId, userId) {
  try {
    const member = await bot.getChatMember(chatId, userId);
    return !!member && (member.status === 'administrator' || member.status === 'creator');
  } catch (error) {
    return false;
  }
}

async function handleMyChatMember(bot, update) {
  const chatId = update.chat && update.chat.id;
  const next = update.new_chat_member && update.new_chat_member.status;
  if (chatId != null && next) recordAdminGrant(chatId, next);

  const action = classifyMyChatMember(update);
  if (!action) return;

  if (action === 'confirm') {
    await confirmAdminPrompt(bot, chatId);
    return;
  }

  if (update.chat.type === 'supergroup') {
    await wait(SUPERGROUP_JOIN_WAIT_MS);
  }
  if (!shouldSendAdminPrompt(update)) return;

  const userId = update.new_chat_member.user && update.new_chat_member.user.id;
  if (userId && await botIsAdmin(bot, chatId, userId)) return;

  await sendAdminPrompt(bot, chatId);
}

module.exports = {
  ADMIN_PROMPT_PHOTO,
  ADMIN_RIGHT_TOKENS,
  PROMPT_TEXT,
  CONFIRM_TEXT,
  BUTTON_TEXT,
  buildAdminGrantUrl,
  classifyMyChatMember,
  handleMyChatMember,
  noteGroupMigration,
  recordAdminGrant,
  rememberPrompt,
  shouldSendAdminPrompt,
  takePrompt
};
