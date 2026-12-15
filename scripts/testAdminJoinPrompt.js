const assert = require('assert');
const fs = require('fs');
const {
  ADMIN_PROMPT_PHOTO,
  ADMIN_RIGHT_TOKENS,
  PROMPT_TEXT,
  buildAdminGrantUrl,
  classifyMyChatMember,
  noteGroupMigration,
  recordAdminGrant,
  rememberPrompt,
  shouldSendAdminPrompt,
  takePrompt
} = require('../controllers/adminJoinPrompt');

function update(type, prev, next) {
  return {
    chat: { id: -1001, type },
    old_chat_member: { status: prev },
    new_chat_member: { status: next, user: { id: 1, is_bot: true } }
  };
}

assert.ok(fs.existsSync(ADMIN_PROMPT_PHOTO));
assert.strictEqual(PROMPT_TEXT, '将机器人设为管理员，以便使用更多功能。');
assert.ok(!PROMPT_TEXT.includes('•'));

const url = buildAdminGrantUrl('@EuroUS_bot');
assert.strictEqual(
  url,
  'https://t.me/EuroUS_bot?startgroup=needadmin&admin=' + ADMIN_RIGHT_TOKENS.join('+')
);
assert.ok(!/(^|\+)anonymous(\+|$)/.test(url), 'anonymous must stay off');
for (const token of [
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
]) {
  assert.ok(url.includes(token), token);
}

assert.strictEqual(classifyMyChatMember(update('supergroup', 'left', 'member')), 'prompt');
assert.strictEqual(classifyMyChatMember(update('group', 'kicked', 'member')), 'prompt');
assert.strictEqual(classifyMyChatMember(update('supergroup', 'member', 'administrator')), 'confirm');
assert.strictEqual(classifyMyChatMember(update('supergroup', 'left', 'administrator')), 'confirm');
assert.strictEqual(classifyMyChatMember(update('supergroup', 'administrator', 'administrator')), null);
assert.strictEqual(classifyMyChatMember(update('channel', 'left', 'member')), null);
assert.strictEqual(classifyMyChatMember(update('private', 'left', 'member')), null);
assert.strictEqual(classifyMyChatMember(update('supergroup', 'member', 'member')), null);

const oldGroup = { chat: { id: -200, type: 'group' }, migrate_to_chat_id: -100200 };
const newGroup = {
  chat: { id: -100200, type: 'supergroup' },
  old_chat_member: { status: 'left' },
  new_chat_member: { status: 'member', user: { id: 1, is_bot: true } }
};
recordAdminGrant(-200, 'member');
assert.strictEqual(noteGroupMigration(oldGroup), true);
assert.strictEqual(shouldSendAdminPrompt(newGroup), true);

recordAdminGrant(-200, 'administrator');
noteGroupMigration({ chat: { id: -100200, type: 'supergroup' }, migrate_from_chat_id: -200 });
assert.strictEqual(shouldSendAdminPrompt(newGroup), false);
assert.strictEqual(classifyMyChatMember(newGroup), 'prompt');

rememberPrompt(-1001, 42);
assert.strictEqual(takePrompt('-1001'), 42);
assert.strictEqual(takePrompt(-1001), undefined);

console.log('admin join prompt ok');
