// 身体系统接入情绪插件的集成测试：照顾、触摸、提示词、定时变化、指令、存档、开关。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = process.env.QQ_AGENT_DATA_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'body-integration-'));
process.env.QQ_AGENT_DATA_DIR = dir;
const mod = await import('./index.js');
const i = mod.internals;
const OWNER = '1000000000';
const cfg = { enabled: true, injectContext: true, ownerQQ: OWNER, bodySystemsEnabled: true, personalLifeEnabled: false };
const tools = [];
mod.setup({ config: () => cfg, log: () => {}, warn: () => {}, registerTool: (t) => tools.push(t) });
const key = `private:${OWNER}`;
const sent = [];
const sender = { sendTextBatch: async (k, texts) => { sent.push(...texts); return true; }, sendImage: async () => true };
const ctxOf = (text, extra = {}) => ({ kind: 'private', chatKey: key, userId: OWNER, chatId: OWNER, senderId: OWNER, sender, session: { sent: [] }, triggerEntries: [{ senderId: OWNER, text, messageId: 'm-' + Math.random() }], ...extra });

// 1. 新存档：根上有身体，看板视图在定时变化后出现
i.ensureState(key);
const body = i.ensureBody();
assert.ok(body.organs && Object.keys(body.organs).length >= 70, '身体已建立');
body.lastTickAt = Date.now() - 2 * 3600000;
i.ensureState(key).lastNaturalAt = Date.now() - 2 * 3600000;
i.naturalTick({ chatKey: key, proactive: false });
const root = JSON.parse(JSON.stringify(i.ensureBody()));
assert.ok(root.lastTickAt > Date.now() - 60000, '定时变化推进了身体');

// 2. 提示词：平常一句话
let ctx = ctxOf('今天吃什么');
i.bodyBeforeContext(ctx, key);
assert.ok(ctx.systemLines.some((l) => l.includes('此刻的身体')), '注入了身体段');

// 3. 生病 → 提示词里有病名；照顾 → 情绪上升、提示词出现“刚刚”
assert.ok((await i.bodyCommand(ctxOf('测试生病 感冒'), key, '测试生病 感冒'))?.handled);
assert.match(sent.at(-1), /感冒/);
const b = i.ensureBody();
b.ailments[0].progressH = b.ailments[0].durationH * 0.3; // 推到最难受
b.lastTickAt = Date.now() - 3600000;
i.ensureState(key).lastNaturalAt = Date.now() - 3600000;
i.naturalTick({ chatKey: key, proactive: false });
const before = i.ensureState(key).values['安心'];
ctx = ctxOf('快去吃点感冒药，多喝热水');
i.bodyBeforeContext(ctx, key);
const line = ctx.systemLines.find((l) => l.includes('此刻的身体'));
assert.match(line, /感冒第 1 天/);
assert.match(line, /刚刚/);
assert.match(line, /吃了药/);
assert.ok(i.ensureState(key).values['安心'] > before, '被照顾更安心');
assert.equal(i.ensureBody().events.medsLog.length, 1);

// 4. 健康感、疼痛、体温跟着身体走
i.ensureBody().lastTickAt = Date.now() - 3 * 3600000;
i.ensureState(key).lastNaturalAt = Date.now() - 3 * 3600000;
i.naturalTick({ chatKey: key, proactive: false });
const vals = i.ensureState(key).values;
assert.ok(vals['疼痛'] >= 22, `疼痛 ${vals['疼痛']}`);
assert.ok(vals['健康感'] < 78, `健康感 ${vals['健康感']}`);

// 5. 触摸首页角色图：私密部位不联动
i.ensureBody().organs.shoulders = 55; i.ensureBody().causes.shoulders = '久坐不动';
ctx = ctxOf('（首页点击互动）我轻轻点击了你的左肩。肩膀可以借出去。请以当前人设自然回应，一到两句，不要解释这是测试或互动协议。');
i.bodyBeforeContext(ctx, key);
assert.match(ctx.systemLines.find((l) => l.includes('此刻的身体')), /被碰到的左肩/);
const notesBefore = i.ensureBody().notes.length;
i.bodyBeforeContext(ctxOf('（首页点击互动）我轻轻点击了你的腿间。'), key);
assert.equal(i.ensureBody().notes.length, notesBefore);

// 6. 群聊只提一句；非主人私聊不记照顾
ctx = { kind: 'group', chatKey: 'group:1', groupId: '1', triggerEntries: [{ senderId: '2', text: '快吃药' }] };
const meds = i.ensureBody().events.medsLog.length;
i.bodyBeforeContext(ctx, 'group:1');
assert.match(ctx.systemLines.find((l) => l.includes('身体')), /群里/);
assert.equal(i.ensureBody().events.medsLog.length, meds);

// 7. 回复里说话会累嗓子，提过的症状会记下
const speechBefore = i.ensureBody().vitals.speech;
i.bodyAfterReply({ sent: [{ type: 'text', text: '鼻塞，难受' }, { type: 'voice' }] }, '鼻塞，难受');
assert.ok(i.ensureBody().vitals.speech > speechBefore);

// 8. 主人指令：关闭生病、身体重置；文字版状态工具
assert.ok((await i.bodyCommand(ctxOf('关闭生病'), key, '关闭生病'))?.handled);
assert.equal(i.ensureBody().prefs.illness, false);
assert.ok((await i.bodyCommand(ctxOf('身体重置'), key, '身体重置'))?.handled);
assert.equal(i.ensureBody().ailments.length, 0);
assert.equal(i.ensureBody().prefs.illness, false, '重置保留主人的开关');
assert.equal(await i.bodyCommand({ ...ctxOf('关闭生病'), kind: 'group', chatKey: 'group:1' }, 'group:1', '关闭生病'), null, '群里不能改');
const tool = tools.find((t) => t.id === 'body_status');
assert.ok(tool);
const out = await tool.execute({ ...ctxOf('身体'), kind: 'private' }, { action: 'status' });
assert.match(out.content, /体温/);
const care = await tool.execute(ctxOf('揉揉'), { action: 'care', act: 'massage', quote: '帮你揉揉腰' });
assert.match(care.content, /腰/);

// 9. 存档落盘并能读回；root.bodyView 给看板用
i.flushState();
const saved = JSON.parse(fs.readFileSync(path.join(dir, 'emotion-life', 'state.json'), 'utf8'));
assert.ok(saved.body && saved.body.organs && saved.bodyView && saved.bodyView.systems.length >= 12);
assert.doesNotMatch(JSON.stringify(saved.body), /stamina/i);

// 10. 关掉身体系统：不注入、不处理指令
cfg.bodySystemsEnabled = false;
ctx = ctxOf('吃药');
i.bodyBeforeContext(ctx, key);
assert.ok(!(ctx.systemLines || []).some((l) => l.includes('此刻的身体')));
assert.equal(await i.bodyCommand(ctxOf('身体状态'), key, '身体状态'), null);
console.log('PASS body integration');
process.exit(0);
