import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createSceneNarration, renderNarration } from './scene-narration.mjs';

const dir = mkdtempSync(path.join(tmpdir(), 'qqa-narration-'));
process.env.QQ_AGENT_DATA_DIR = dir;
const flush = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => {
  let resolve;
  return { promise: new Promise(r => { resolve = r; }), resolve };
};

try {
  const raw = '{"text":"刚才险些开口。我先定了定神，觉得还是等呼吸匀些再说。"}';
  assert.match(renderNarration(raw, true, () => true), /^（心想：[^）]+）$/);
  assert.doesNotMatch(renderNarration(raw, false, () => true), /心想：/);
  assert.equal(renderNarration(raw, true, () => false), '');
  assert.equal(renderNarration('{"text":"","reasoning":"never expose"}', true, () => true), '');
  const key = 'private:test';
  let time = 0, id = 0, stamp = 0, snapshotVersion = 0;
  const timers = new Map(), delivered = [], prompts = [];
  const advance = async by => {
    const end = time + by;
    while (true) {
      const next = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
      if (!next || next[1].at > end) break;
      time = next[1].at;
      timers.delete(next[0]);
      next[1].fn();
      await flush();
    }
    time = end;
  };
  let holdDraft, signal;
  const scene = createSceneNarration({
    now: () => time,
    clock: (fn, delay) => { timers.set(++id, { fn, at: time + delay }); return id; },
    cancel: timer => timers.delete(timer),
    intervalMs: 10, idleMs: 45,
    revision: () => stamp,
    available: () => true,
    inspect: () => {
      const version = snapshotVersion;
      return { isCurrent: () => version === snapshotVersion };
    },
    compose: (current, _snapshot, abortSignal) => {
      signal = abortSignal;
      prompts.push({ text: current.userText, history: current.history });
      return holdDraft?.promise ?? `独白 ${prompts.length}`;
    },
    deliver: (_current, draft, valid) => {
      if (!valid()) return false;
      delivered.push(draft);
      return true;
    },
  });
  const turn = text => {
    scene.interrupt(key, ++stamp);
    return { id: String(stamp), key, stamp, text };
  };
  const first = turn('这段已经开始，你自己接着讲');
  assert.equal(scene.choose(first, 'start'), true);
  await advance(11);
  assert.equal(delivered.length, 0, 'requires a successful regular reply before scheduling');
  scene.settle(first, '我知道了', true);
  await advance(20);
  assert.deepEqual(delivered, ['独白 1', '独白 2']);
  assert.deepEqual(prompts[1].history, ['我知道了', '独白 1']);

  holdDraft = deferred();
  await advance(10);
  const staleSignal = signal;
  const slower = turn('慢一点，还是接着来');
  assert.equal(staleSignal.aborted, true);
  holdDraft.resolve('旧稿应当丢弃');
  holdDraft = null;
  await flush();
  assert.equal(delivered.length, 2);
  assert.equal(scene.choose(slower, 'continue', '慢一点'), true);
  scene.settle(slower, '我跟上你的新节奏了', true);
  await advance(10);
  assert.equal(prompts.at(-1).text, '慢一点，还是接着来');
  assert.equal(delivered.at(-1), '独白 4');

  holdDraft = deferred();
  await advance(10);
  snapshotVersion++;
  holdDraft.resolve('根据已失效的身体状态生成');
  holdDraft = null;
  await flush();
  assert.equal(delivered.length, 3, 'a change to live body facts discards a drafted paragraph');
  const finished = turn('刚刚已经射了');
  assert.equal(scene.choose(finished, 'continue'), true);
  assert.equal(scene.choose(finished, 'finish'), true);
  assert.equal(scene.choose(finished, 'start'), false, 'completion wins within the same turn');
  scene.settle(finished, '本轮的最后回应', true);
  await advance(100);
  assert.equal(scene.get(key), null);
  assert.equal(delivered.length, 3, 'no scheduled epilogue or extra paragraph after confirmed completion');

  const resume = turn('现在可以开始新的场景');
  assert.equal(scene.choose(resume, 'start'), true);
  scene.settle(resume, '好的', true);
  await advance(100);
  const countAtIdle = delivered.length;
  assert.equal(scene.get(key).status, 'paused', 'silence pauses transport without inventing completion');
  await advance(100);
  assert.equal(delivered.length, countAtIdle);
  const unrelated = turn('明天会下雨吗');
  scene.settle(unrelated, '可以查一下', true);
  await advance(100);
  assert.equal(delivered.length, countAtIdle, 'unrelated conversation never resumes automatic narration');
  scene.reset();
  assert.equal(timers.size, 0);

  const { SendQueue } = await import('../../src/sender.js');
  const started = deferred(), release = deferred(), messages = [];
  let shouldSend = true;
  const queue = new SendQueue({
    onebot: { async sendText(_kind, _id, text) {
      messages.push(text);
      if (text === '另一个正在发送的消息') { started.resolve(); await release.promise; }
      return { message_id: messages.length };
    } },
    store: { appendSelf() {} },
  });
  const blockingSend = queue.sendTextBatch(key, ['另一个正在发送的消息']);
  await started.promise;
  const delayed = queue.sendTextBatch(key, ['这段已经进队列但过时了'], { shouldSend: () => shouldSend });
  shouldSend = false;
  release.resolve();
  await blockingSend;
  assert.equal((await delayed).sent[0].skipped, true);
  assert.deepEqual(messages, ['另一个正在发送的消息']);

  const plugin = await import('./index.js');
  const config = { ownerQQ: 'test', adultStateEnabled: true, adultContinuousMode: true, cognitionEnabled: false,
    galleryEnabled: false, nsfwImageEnabled: false, cycleEnabled: false };
  const tools = new Map();
  plugin.setup({ config: () => config, registerTool: t => tools.set(t.id, t), log() {}, warn() {} });
  const narrator = tools.get('scene_narration');
  assert.ok(narrator);
  const host = {
    chatKey: key, kind: 'private', onebot: { connected: false },
    sender: { sendTextBatch: () => assert.fail('disconnected fixture must not send') },
    triggerEntries: [{ id: 'read-fresh', senderId: 'test', text: '这段继续就好' }],
    session: { id: 'turn-test', chatKey: key, sent: [] },
  };
  await plugin.hooks['before-context'](host);
  const messagesForPrompt = [{ role: 'system', content: 'test' }, { role: 'user', content: '这段继续就好' }];
  await plugin.hooks['before-llm-messages']({ ...host, messages: messagesForPrompt });
  assert.match(messagesForPrompt[0].content, /【连续叙述】[\s\S]*内心独白/);
  assert.equal((await narrator.execute(host, { action: 'start', quote: '未经本轮确认' })).isError, true);
  assert.equal((await narrator.execute({ ...host, kind: 'group' }, { action: 'start', quote: '这段继续' })).isError, true);
  assert.equal((await narrator.execute(host, { action: 'start', quote: '这段继续' })).isError, false);
  const contact = tools.get('intimate_partner_contact');
  assert.equal((await contact.execute(host, { site: 'unknown', steps: ['arrive'], quote: '这段继续' })).isError, false);
  assert.equal((await narrator.execute(host, { action: 'continue', quote: '这段继续' })).isError, true,
    'a successful partner arrival prevents rearming that turn even if its destination is unknown');
  plugin.deactivate();
  console.log('PASS scene narration, interruption, transport and owner-only integration');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
