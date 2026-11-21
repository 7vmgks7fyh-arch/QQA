import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { internals } from './index.js';

const messages = [
  { senderId: '12345678', senderName: '小林', ts: 1, text: '早上好呀！', self: false },
  { senderId: 'self', senderName: '我', ts: 2, text: '早', self: true },
  { senderId: '12345678', senderName: '小林', ts: 3, text: '今天也要加油哦', self: false },
  { senderId: '22345678', senderName: '小林', ts: 4, text: '同名但不是同一人', self: false },
  { senderId: '12345678', senderName: '小林', ts: 5, text: '[图片]', self: false }
];
assert.equal(internals.safeId('12345678'), '12345678');
assert.equal(internals.safeId('../12345678'), '');
assert.deepEqual(internals.authorizedRequester({ kind: 'private', chatKey: 'private:12345678', session: { trigger: [{ senderId: '12345678', self: false }] } }, { allowedUserIds: '12345678,87654321' }), { ok: true, requester: '12345678' });
assert.equal(internals.authorizedRequester({ kind: 'group', chatKey: 'group:12345678' }, { allowedUserIds: '12345678' }).ok, false);
assert.equal(internals.authorizedRequester({ kind: 'private', chatKey: 'private:12345678', session: { trigger: [{ senderId: '12345678', self: false }] } }, { allowedUserIds: '' }).ok, false);
assert.equal(internals.recentAuthors(messages).length, 2);
assert.deepEqual(internals.targetMessages(messages, '12345678', 1, 2).map((m) => m.text), ['今天也要加油哦']);
assert.deepEqual(internals.targetMessages(messages, '12345678', 2000, 2).map((m) => m.text), ['早上好呀！', '今天也要加油哦']);
assert.equal(internals.readableText({ text: '[图片]' }), '');
assert.equal(internals.readableText({ text: '   ' }), '');

const many = Array.from({ length: 2205 }, (_, i) => ({ senderId: '12345678', ts: i, text: `消息 ${i}`, self: false }));
const capped = internals.targetMessages(many, '12345678', 2000, 2);
assert.equal(capped.length, 2000);
assert.equal(capped[0].text, '消息 205');
assert.equal(capped.at(-1).text, '消息 2204');

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'member-persona-test-'));
try {
  const file = path.join(temp, 'group_12345678_user_12345678.json');
  const saved = { groupId: '12345678', userId: '12345678', name: '小林', text: '# 角色卡：小林', persona: '# 角色卡：小林', sampleCount: 6 };
  fs.writeFileSync(file, JSON.stringify(saved), 'utf8');
  const loaded = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(loaded.text, saved.text);
  assert.equal(loaded.persona, saved.persona);
  fs.unlinkSync(file);
  assert.equal(fs.existsSync(file), false);
} finally { fs.rmSync(temp, { recursive: true, force: true }); }
console.log('member-persona selftest passed');
