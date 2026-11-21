// 子宫档案 ↔ 情绪插件端到端：node test-womb-integration.mjs（临时数据目录）
import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qqa-womb-')); process.env.QQ_AGENT_DATA_DIR = dir;
const mod = await import('./index.js'); const i = mod.internals; const tools = new Map();
const cfg = { enabled: true, injectContext: true, cognitionEnabled: false, ownerQQ: 'test', adultStateEnabled: true, lewdEnabled: true, cycleEnabled: false, proactiveGreetings: false, thresholdAlerts: false };
mod.setup({ config: () => cfg, registerTool: t => tools.set(t.id, t), log: () => {}, warn: m => { throw new Error('warn: ' + m); }, capability: () => undefined });
const womb = mod.providers['emotion.womb'];
const owner = 'private:test';
try {
  // 1. 控制台读写：欲望就是性欲值
  let r = womb({ op: 'get' });
  assert.equal(r.record.storage, 0);
  r = womb({ op: 'set', patch: { desire: 85, storage: 40, event: '控制台调整' } });
  assert.equal(r.record.storage, 40); assert.equal(r.record.desire, 85);
  assert.equal(Math.round(i.ensureState(owner).values['性欲值']), 85);
  assert.equal(r.record.events[0].text, '控制台调整');
  assert.equal(womb({ chatKey: 'private:other', op: 'get' }).error.includes('主人私聊'), true);

  // 2. QQ 里上报亲密（小穴、留在里面）→ 档案储存增加
  const ctx = { chatKey: owner, kind: 'private', userId: 'test', senderId: 'test', sessionId: 's1', triggerEntries: [{ text: '抱我', senderId: 'test', messageId: 'm1' }] };
  const rep = await tools.get('intimacy_report').execute(ctx, { zones: ['小穴'], acts: 1, orgasms: 1 });
  assert.ok(!rep.isError, rep.content);
  r = womb({ op: 'get' });
  assert.ok(r.record.storage >= 40 + 28 - 0.5, 'sex report fills storage: ' + r.record.storage);
  assert.match(r.record.events[0].text, /亲密 · 1 次 高潮 1/);
  // 外射：只记体感
  i.ensureState(owner).values['性欲值'] = 90;
  const before = womb({ op: 'get' }).record.storage;
  await tools.get('intimacy_report').execute(ctx, { zones: ['小穴'], inside: false });
  assert.ok(Math.abs(womb({ op: 'get' }).record.storage - before) < 0.5);

  // 3. 主人私聊提示词里能感受到；群聊没有
  const messages = [{ role: 'system', content: 'fixture' }, { role: 'user', content: '在干嘛' }];
  await mod.hooks['before-context'](ctx); await mod.hooks['before-llm-messages']({ ...ctx, messages });
  const injected = messages.map(m => m.content).join('\n');
  assert.match(injected, /【子宫体感——仅主人私聊】/);
  const group = { chatKey: 'group:1', kind: 'group', userId: 'test', senderId: 'test', sessionId: 'g1', triggerEntries: [{ text: '在干嘛', senderId: 'test', messageId: 'g1' }] };
  const gm = [{ role: 'system', content: 'fixture' }, { role: 'user', content: '在干嘛' }];
  await mod.hooks['before-context'](group); await mod.hooks['before-llm-messages']({ ...group, messages: gm });
  assert.doesNotMatch(gm.map(m => m.content).join('\n'), /子宫体感/);

  // 4. 成人状态关闭：提示词与写入都停
  cfg.adultStateEnabled = false;
  assert.ok(womb({ op: 'get' }).error);
  const off = [{ role: 'system', content: 'fixture' }, { role: 'user', content: '在干嘛' }];
  await mod.hooks['before-llm-messages']({ ...ctx, sessionId: 's2', messages: off });
  assert.doesNotMatch(off.map(m => m.content).join('\n'), /子宫体感/);
  cfg.adultStateEnabled = true;

  // 5. 档案动画一轮 → 储存 +8
  const s0 = womb({ op: 'get' }).record.storage;
  const anim = mod.providers['emotion.bio-archive']({ chatKey: owner, eventId: 'bio-archive:t:1' });
  assert.ok(anim.values.storage >= s0 + 7.5, 'archive round adds storage');
  // 6. 主人私聊口令 → 指令队列；群聊口令无效
  const say = async (text, c = ctx) => mod.hooks['before-context']({ ...c, sessionId: 'cmd-' + text, triggerEntries: [{ text, senderId: 'test', messageId: 'cmd-' + text }] });
  const seq0 = womb({ op: 'live' }).seq;
  await say('插进去，慢一点'); await say('快点'); await say('射了');
  const lv = womb({ op: 'live', after: seq0 });
  assert.deepEqual(lv.commands.map(c => c.action), ['insert', 'speed', 'speed', 'cum']);
  assert.equal(lv.live.state, 'release');
  await say('插进去', group);
  assert.equal(womb({ op: 'live' }).seq, lv.seq);
  const btn = womb({ op: 'command', command: { action: 'stop' } });
  assert.equal(btn.live.state, 'idle');
  console.log('test-womb-integration: all passed');
} finally { mod.dispose(); fs.rmSync(dir, { recursive: true, force: true }); }
