// 群里有人 @ 她 / 拍她 / 主人说过话时，sisters 的轮值和判官不能把这一轮吞掉。
// node plugins/sisters/test-must-answer.mjs（用临时数据目录，不碰真实数据）
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
if (!process.env.QQ_AGENT_DATA_DIR) process.env.QQ_AGENT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'qqa-sisters-'));
const { mustAnswer, hooks } = await import('./index.js');
const owner = '3353364419';
assert.equal(mustAnswer([{ senderId: '1', text: '@萝莉妈妈 你多大了', atMe: true }], owner), true, '群友 @ 她（群名片不是角色名）也要回');
assert.equal(mustAnswer([{ senderId: owner, text: '@萝莉妈妈 你能拉爆他吗', atMe: true }, { senderId: '2', text: '我要领1块钱奖励' }], owner), true, '主人 @ 后面跟了别人的话，也要回');
assert.equal(mustAnswer([{ senderId: owner, text: '在吗' }, { senderId: '2', text: '哈哈' }], owner), true, '这批里主人说过话就回');
assert.equal(mustAnswer([{ senderId: '2', text: '某某 拍了拍 我', isPoke: true }], owner), true, '拍一拍');
assert.equal(mustAnswer([{ senderId: '2', text: '今天好冷' }, { senderId: '3', text: '是啊', atMe: false }], owner), false, '普通闲聊照旧交给判官');
assert.equal(mustAnswer([{ self: true, text: '@自己', atMe: true }], owner), false, '自己的消息不算');
assert.equal(mustAnswer([], owner), false);
// 钩子：被 @ 时直接放行（不返回 handled）
const r = await hooks['before-context']({ chatKey: 'group:1124443563', triggerEntries: [{ senderId: '99', text: '@萝莉妈妈 你多大了', atMe: true }] });
assert.equal(r?.handled, undefined, '被 @ 的这一轮不会被截掉');
console.log('PASS sisters：@ / 拍一拍 / 主人消息不再被轮值吞掉');
process.exit(0);
