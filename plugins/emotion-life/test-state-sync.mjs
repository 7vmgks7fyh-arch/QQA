// 回复后状态补记：node test-state-sync.mjs（临时数据目录，不碰真实数据，不调用真实模型）
import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qqa-state-sync-')); process.env.QQ_AGENT_DATA_DIR = dir;
const { parseStateSyncCalls, calledThisTurn, stateSyncTools, STATE_SYNC_TOOL_IDS } = await import('./state-sync.mjs');
const { noteIncoming } = await import('../../src/proactive-coordinator.mjs');
const mod = await import('./index.js'); const i = mod.internals; const tools = new Map();
const cfg = { enabled: true, injectContext: true, cognitionEnabled: false, ownerQQ: 'test', age: 24, adultStateEnabled: true, lewdEnabled: true, cycleEnabled: false, proactiveGreetings: false, thresholdAlerts: false, masturbEnabled: false, nsfwImageEnabled: false, galleryEnabled: false };
const logs = [];
mod.setup({ config: () => cfg, registerTool: t => tools.set(t.id, t), log: m => logs.push(String(m)), warn: m => { throw new Error('warn: ' + m); }, capability: () => undefined });
const owner = 'private:test';
const call = (name, args) => ({ id: 'c' + Math.random(), type: 'function', function: { name, arguments: JSON.stringify(args) } });
let reply = { message: {} }; let seenTools = []; let calls = 0;
i.setStateSyncComplete(async ({ tools: offered }) => { calls++; seenTools = offered.map(t => t.function.name); if (reply instanceof Error) throw reply; return reply; });
let n = 0;
const turn = (text, extra = {}) => {
  const id = 'm' + (++n);
  return { chatKey: owner, kind: 'private', userId: 'test', senderId: 'test', sessionId: 's' + id, character: '',
    triggerEntries: [{ text, senderId: 'test', messageId: id }], session: { id: 's' + id, messages: [] },
    sender: { sendTextBatch: async () => ({ sent: [] }) }, onebot: { connected: true }, ...extra };
};
const finishTurn = async (ctx, botText = '嗯') => {
  await mod.hooks['before-context'](ctx);
  return i.afterReplyStateSync({ ...ctx, status: 'done', sent: [{ type: 'text', text: botText }] });
};
const interrupt = () => { noteIncoming(owner); mod.hooks['message-received']({ chatKey: owner, entry: { senderId: 'test' } }); };

try {
  // 1. 解析：只收给出的工具、合法参数、quote 逐字出自本轮原话
  const allowed = new Set(['body_gesture_update', 'scene_narration']);
  const parsed = parseStateSyncCalls({ tool_calls: [
    call('emotion-life__body_gesture_update', { kind: 'hug', action: 'hold', quote: '抱紧我' }),
    call('body_gesture_update', { kind: 'hug', action: 'hold', quote: '这句没出现过' }),
    call('send_message', { messages: ['x'], quote: '抱紧我' }),
    { type: 'function', function: { name: 'scene_narration', arguments: '{bad json' } },
  ] }, { allowed, userText: '过来，抱紧我' });
  assert.deepEqual(parsed.map(c => c.id), ['body_gesture_update']);
  assert.deepEqual([...calledThisTurn({ messages: [{ tool_calls: [call('emotion-life__worn_items', {}), call('send_message', {})] }] })], ['worn_items']);
  const worn = stateSyncTools([tools.get('worn_items')])[0].function.parameters;
  assert.ok(worn.required.includes('quote') && !worn.properties.action.enum.includes('list'), 'worn_items needs a quote and cannot list');
  for (const id of STATE_SYNC_TOOL_IDS) assert.ok(tools.has(id), 'registered: ' + id);

  // 2. 主模型没调工具，补记把拥抱记下来
  reply = { message: { tool_calls: [call('body_gesture_update', { kind: 'hug', action: 'hold', role: 'receive', quote: '过来让我抱一会' })] } };
  let r = await finishTurn(turn('过来让我抱一会'));
  assert.equal(r.applied.length, 1); assert.ok(r.applied[0].ok, r.applied[0].note);
  assert.ok((i.ensureState(owner).bodyGestureReceipts || []).some(x => x.endsWith(':hug')));
  assert.ok(logs.some(l => l.includes('状态补记：body_gesture_update')));

  // 3. 主模型已经调过的工具不再提供；quote 对不上的不执行
  const ctx3 = turn('亲一下脸');
  ctx3.session.messages = [{ role: 'assistant', tool_calls: [call('emotion-life__body_gesture_update', {})] }];
  reply = { message: { tool_calls: [call('body_touch_update', { zone: 'cheek', action: 'touch', quote: '不在原话里' })] } };
  r = await finishTurn(ctx3);
  assert.ok(!seenTools.includes('body_gesture_update'));
  assert.equal(r.applied.length, 0);

  // 3b. 主干对、可选细节填错（拥抱只有前/后/侧，模型填了 waist）→ 去掉细节后记下主干
  reply = { message: { tool_calls: [call('body_touch_update', { zone: 'waist', action: 'hold', quote: '（一把搂过宝宝的腰抱在身边）' }),
    call('body_gesture_update', { kind: 'hug', action: 'hold', role: 'receive', place: 'waist', quote: '（一把搂过宝宝的腰抱在身边）' })] } };
  r = await finishTurn(turn('（一把搂过宝宝的腰抱在身边）'));
  const hug = r.applied.find(a => a.id === 'body_gesture_update');
  assert.ok(hug?.ok, hug?.note); assert.equal(hug.args.place, undefined);

  // 4. 群聊、他人私聊、未完成的回复都不跑
  const before = calls;
  await i.afterReplyStateSync({ ...turn('抱抱'), chatKey: 'group:1', kind: 'group', status: 'done' });
  await i.afterReplyStateSync({ ...turn('抱抱'), userId: 'other', senderId: 'other', chatKey: 'private:other', triggerEntries: [{ text: '抱抱', senderId: 'other', messageId: 'o1' }], status: 'done' });
  await i.afterReplyStateSync({ ...turn('抱抱'), status: 'error' });
  cfg.stateSyncEnabled = false; await finishTurn(turn('抱抱')); cfg.stateSyncEnabled = true;
  assert.equal(calls, before);

  // 5. 续写：补记选 start → 续写开始
  reply = { message: { tool_calls: [call('scene_narration', { action: 'start', quote: '那就开始吧', focus: '沙发上' })] } };
  await finishTurn(turn('那就开始吧'));
  assert.equal(i.sceneNarrationStatus(owner), 'running');

  // 6. 新消息打断后，下一轮没人喊停 → 接着续写，不再清零
  interrupt(); assert.equal(i.sceneNarrationStatus(owner), 'pending');
  reply = { message: {} };
  await finishTurn(turn('嗯，继续'));
  assert.equal(i.sceneNarrationStatus(owner), 'running');

  // 6b. 续写进行中，补记又选了 start → 按 continue 处理，不清空前面的段落
  interrupt(); assert.equal(i.sceneNarrationStatus(owner), 'pending');
  reply = { message: { tool_calls: [call('scene_narration', { action: 'start', quote: '别停' })] } };
  r = await finishTurn(turn('别停'));
  assert.equal(r.applied[0].args.action, 'continue');
  assert.equal(i.sceneNarrationStatus(owner), 'running');

  // 7. 明确喊停 → 结束
  interrupt();
  reply = { message: { tool_calls: [call('scene_narration', { action: 'stop', quote: '先停下，聊点别的' })] } };
  await finishTurn(turn('先停下，聊点别的'));
  assert.equal(i.sceneNarrationStatus(owner), 'idle');

  // 8. 补记失败时保持旧行为：挂起的续写清零，不擅自继续
  reply = { message: { tool_calls: [call('scene_narration', { action: 'start', quote: '再来一次' })] } };
  await finishTurn(turn('再来一次'));
  assert.equal(i.sceneNarrationStatus(owner), 'running');
  interrupt(); reply = new Error('gateway down');
  await finishTurn(turn('嗯'));
  assert.equal(i.sceneNarrationStatus(owner), 'idle');
  assert.ok(logs.some(l => l.includes('状态补记失败')));

  console.log('test-state-sync: all passed');
} finally {
  await i.flushState?.();
  fs.rmSync(dir, { recursive: true, force: true });
}
