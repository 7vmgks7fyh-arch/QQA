import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { captureChatContinuity, currentTurnText, renderChatContinuity } from './chat-continuity.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qqa-chat-continuity-'));
process.env.QQ_AGENT_DATA_DIR = dir;
try {
  const chatKey = 'private:17001';
  const latest = { id: 5, senderId: '17001', text: '画到哪了？', read: true };
  const history = [
    { id: 1, text: '那条已经撤回', recalled: true, read: true },
    { id: 2, self: true, character: 'guest', text: '在做饭', read: true },
    { id: 3, self: true, character: 'main', text: '在画海面，刚画完底色。', read: true },
    { id: 4, senderId: '17001', text: '要是画晴天的话，会加云吗？', read: true },
    latest, { id: 6, senderId: '17001', text: '下一轮的新消息', read: false },
  ];
  const ctx = { chatKey, kind: 'private', character: 'main', sessionId: 'r1',
    session: { id: 'r1', chatKey, trigger: [latest] },
    store: { recent: key => { assert.equal(key, chatKey); return history; } } };
  const recent = captureChatContinuity(ctx, chatKey);
  const prompt = renderChatContinuity(recent, [], id => id === 'guest' ? '客座角色' : id);
  assert.match(prompt, /其他角色（客座角色）："在做饭"/);
  assert.match(prompt, /你已发出："在画海面，刚画完底色。"/);
  assert.match(prompt, /对方本轮："画到哪了？"/);
  assert.doesNotMatch(prompt, /已经撤回|下一轮的新消息/);
  assert.equal(prompt.match(/画到哪了？/g).length, 1);
  assert.equal(currentTurnText(ctx, '旧话'), latest.text);
  assert.equal(currentTurnText({ ...ctx, proactive: true }, '旧话'), '');
  assert.equal(currentTurnText({ session: { trigger: [] } }, '【已读信息】旧话'), '');
  const interleaved = captureChatContinuity({
    ...ctx, store: { recent: () => [...history, { id: 7, self: true, character: 'main', text: '又补了一句', read: true }] },
  }, chatKey);
  assert.deepEqual(interleaved.lines.slice(-2).map(e => e.text), ['画到哪了？', '又补了一句']);

  const plugin = await import('./index.js');
  const tools = new Map();
  const cfg = { enabled: true, injectContext: true, statePromptPlacement: 'user', ownerQQ: '17001',
    cognitionContextBudget: 2048, adultStateEnabled: false, proactiveGreetings: false, cycleEnabled: false };
  plugin.setup({ config: () => cfg, registerTool: t => tools.set(t.id, t), log() {}, warn() {} });
  await plugin.hooks['before-context']({ ...ctx, character: undefined, triggerEntries: [latest] });
  const state = plugin.internals.ensureState(chatKey);
  state.memory.lastUserText = '旧的缓存：我正在看电影';
  const messages = [{ role: 'system', content: 'system' }, { role: 'user', content: '【已读信息】上文可能很多' }];
  await plugin.hooks['before-llm-messages']({ ...ctx, messages });
  assert.equal(state.conversation.lastUserText, latest.text);
  assert.match(messages[1].content, /【本会话最近的原话与当前状态】[\s\S]*在画海面[\s\S]*画到哪了/);
  assert.doesNotMatch(messages[1].content, /旧的缓存|下一轮的新消息/);

  const proactive = { ...ctx, sessionId: 'auto', session: { id: 'auto', chatKey, trigger: [] }, proactive: true };
  const count = state.conversation.turns;
  await plugin.hooks['before-llm-messages']({ ...proactive, messages: [{ role: 'system', content: 'system' }, { role: 'user', content: '主动机会' }] });
  assert.equal(state.conversation.turns, count, 'proactive run must not replay stale incoming facts');
  plugin.internals.recordDailyFromText('在洗澡，等我一下。朋友在打游戏。我们正在看电影？', chatKey);
  assert.deepEqual(state.daily.activities, []);
  plugin.internals.recordDailyFromText('我们刚才一起看电影了。', chatKey);
  assert.deepEqual(state.daily.activities, ['看电影']);

  cfg.adultStateEnabled = true;
  const adult = plugin.internals.ensureAdult(state);
  Object.assign(adult, { scene: 'morning-light', scenePhase: 0, sceneAt: Date.now(), currentPose: 'missionary' });
  const reply = [{ type: 'text', text: '刚才靠着你，我还没起身。' }];
  const quietTurn = { chatKey, kind: 'private', sessionId: 'ordinary', status: 'done', sent: reply,
    triggerEntries: [{ id: 14, senderId: '17001', text: '现在几点了？' }] };
  await plugin.hooks['after-reply'](quietTurn);
  assert.equal(adult.scenePhase, 0, 'an old pose and a delivered reply do not progress the scene');
  const confirmed = { ...quietTurn, sessionId: 'shared-action',
    triggerEntries: [{ id: 15, senderId: '17001', text: '我现在伸手握住你' }] };
  const change = await tools.get('body_gesture_update').execute(confirmed, {
    kind: 'handhold', action: 'hold', role: 'receive', quote: '我现在伸手握住你',
  });
  assert.equal(change.isError, false, change.content);
  await plugin.hooks['after-reply'](confirmed);
  assert.equal(adult.scenePhase, 1, 'a confirmed scene change can progress the scene');
  plugin.deactivate();
  console.log('PASS: confirmed current input, recent role attribution, chronology and shared daily history');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
