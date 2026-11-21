// Offline regression tests. Every write stays in a newly created temporary directory.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'qqagent-sober-test-'));
process.env.QQ_AGENT_DATA_DIR = temporary;
globalThis.fetch = async () => { throw new Error('Network is disabled in the sober offline test'); };
const config = await import('./config.js');
assert.equal(config.DATA_DIR, temporary);
config.setRuntimeConfig({ ...structuredClone(config.DEFAULT_CONFIG), sober: { dailyBudget: 2000 } });
const { createSober, loadScripts, stepsOf, culpritOf } = await import('./sober.js');
const script = loadScripts()[0];
assert.ok(script, 'A bundled script is required');
const culprit = culpritOf(script);
const culpritName = script.characters.find((c) => c.character_id === culprit).name;
const innocent = script.characters.find((c) => c.character_id !== culprit).character_id;
const savedFile = path.join(temporary, 'sober.json');
const silence = () => {};

function response(args, mode = 'culprit') {
  if (args.maxTokens !== 120) return { message: { content: '需要核对公开线索，逐一确认案发时间线。' } };
  const prompt = args.messages.at(-1).content;
  const options = prompt.match(/【现在投票】在 (.+?) 里选出/u)[1].split('、');
  const target = mode === 'culprit' && options.includes(culpritName) ? culpritName : options.find((n) => n !== culpritName) || options[0];
  return { message: { content: target + '｜时间线与公开证据吻合' } };
}
function fresh(chat = async (args) => response(args)) {
  if (fs.existsSync(savedFile)) fs.unlinkSync(savedFile);
  return createSober({ chat, log: silence, observe: silence });
}
function start(engine, role = innocent) {
  return engine.act({ action: 'start', scriptId: script.script_id, role });
}
function kind(engine) {
  const game = engine.view().game;
  return game.steps[game.step].kind;
}
async function reach(engine, target) {
  while (kind(engine) !== target) {
    await engine.idle();
    engine.act({ action: 'next' });
  }
}
function rejectsBusy(fn) {
  assert.throws(fn, (error) => error.status === 409);
}

test('sober offline reliability', async (t) => {
  try {
    await t.test('phase mapping and hidden information stay intact', async () => {
      assert.deepEqual(stepsOf(script).map((s) => s.kind), ['intro', 'clue', 'talk', 'clue', 'talk', 'sum', 'vote', 'review']);
      const engine = fresh();
      const game = start(engine);
      assert.equal(game.truth, '');
      assert.equal(game.culprit, null);
      assert.equal(game.votes, null);
      assert.equal(game.mine.character_script, script.characters.find((c) => c.character_id === innocent).character_script);
      assert.ok(engine.view().scripts.every((s) => !('full_truth' in s) && s.characters.every((c) => !('character_script' in c))));
      engine.act({ action: 'end' });
      await engine.idle();
    });

    await t.test('busy starts immediately and server enforces player speech limits', async () => {
      const engine = fresh();
      assert.equal(start(engine).busy, true);
      rejectsBusy(() => engine.act({ action: 'say', text: '抢话' }));
      rejectsBusy(() => engine.act({ action: 'more' }));
      rejectsBusy(() => engine.act({ action: 'next' }));
      await engine.idle();
      assert.equal(engine.view().game.busy, false);
      engine.act({ action: 'say', text: '这是我的第一段自我介绍。' });
      rejectsBusy(() => engine.act({ action: 'say', text: '不能超过一段。' }));
      assert.equal(engine.view().game.spoke[innocent], 1);
      engine.act({ action: 'end' });
    });

    await t.test('failed speeches remain retryable without consuming speech quota', async () => {
      let failing = true;
      const engine = fresh(async (args) => failing ? { message: { content: '' } } : response(args));
      start(engine);
      await engine.idle();
      assert.equal(engine.view().game.canResume, true);
      assert.ok(engine.view().game.cast.filter((c) => c.who !== 'user').every((c) => engine.view().game.spoke[c.cid] === 0));
      failing = false;
      engine.act({ action: 'resume' });
      await engine.idle();
      assert.equal(engine.view().game.canResume, false);
      assert.ok(engine.view().game.cast.filter((c) => c.who !== 'user').every((c) => engine.view().game.spoke[c.cid] === 1));
      engine.act({ action: 'end' });
    });

    await t.test('zero budget reports recovery without charging a model call', async () => {
      config.setRuntimeConfig({ ...structuredClone(config.DEFAULT_CONFIG), sober: { dailyBudget: 0 } });
      try {
        let calls = 0;
        const engine = fresh(async (args) => { calls += 1; return response(args); });
        start(engine);
        await engine.idle();
        assert.equal(calls, 0);
        assert.equal(engine.view().usage.calls, 0);
        assert.equal(engine.view().game.canResume, true);
        assert.match(engine.view().game.recoveryMessage, /额度/u);
        engine.act({ action: 'end' });
      } finally { config.setRuntimeConfig({ ...structuredClone(config.DEFAULT_CONFIG), sober: { dailyBudget: 2000 } }); }
    });

    await t.test('restart during queued speech clears phantom busy and resumes explicitly', async () => {
      const engine = fresh();
      start(engine);
      const interruptedSave = fs.readFileSync(savedFile, 'utf8');
      assert.equal(JSON.parse(interruptedSave).game.pending, 1);
      engine.act({ action: 'end' });
      fs.writeFileSync(savedFile, interruptedSave);
      let calls = 0;
      const restored = createSober({ chat: async (args) => { calls += 1; return response(args); }, log: silence, observe: silence });
      assert.equal(restored.view().game.busy, false);
      assert.equal(restored.view().game.canResume, true);
      assert.equal(calls, 0);
      restored.act({ action: 'resume' });
      await restored.idle();
      assert.equal(calls, script.characters.length - 1);
      assert.equal(restored.view().game.canResume, false);
      restored.act({ action: 'end' });
    });

    await t.test('missing votes are not fabricated and can be resumed after restart', async () => {
      let failing = true;
      const engine = fresh(async (args) => args.maxTokens === 120 && failing ? { message: { content: '暂时不能生成有效票' } } : response(args));
      start(engine);
      await reach(engine, 'vote');
      await engine.idle();
      assert.equal(engine.view().game.votedCount, 0);
      assert.equal(engine.view().game.canResume, true);
      engine.act({ action: 'vote', target: culprit });
      rejectsBusy(() => engine.act({ action: 'next' }));
      const restored = createSober({ chat: async (args) => response(args), log: silence, observe: silence });
      assert.equal(restored.view().game.busy, false);
      assert.equal(restored.view().game.canResume, true);
      const calls = restored.view().usage.calls;
      await restored.idle();
      assert.equal(restored.view().usage.calls, calls, 'Restart must not spend API quota automatically');
      restored.act({ action: 'resume' });
      rejectsBusy(() => restored.act({ action: 'next' }));
      await restored.idle();
      assert.equal(restored.view().game.votedCount, script.characters.length - 1);
      restored.act({ action: 'next' });
      assert.equal(restored.view().game.result.outcome, 'solved');
      assert.ok(Object.values(restored.view().game.votes).every((v) => !/随手|直觉/u.test(v.reason)));
      restored.act({ action: 'end' });
    });

    await t.test('ending a pending request aborts it and releases the next game', async () => {
      let hanging = true, aborted = false;
      const engine = fresh((args) => hanging ? new Promise((resolve, reject) => {
        args.signal.addEventListener('abort', () => { aborted = true; reject(args.signal.reason); }, { once: true });
      }) : Promise.resolve(response(args)));
      const old = start(engine).id;
      await new Promise((resolve) => setImmediate(resolve));
      engine.act({ action: 'end' });
      assert.equal(aborted, true);
      hanging = false;
      const current = start(engine).id;
      assert.notEqual(current, old);
      await engine.idle();
      assert.equal(engine.view().game.id, current);
      assert.equal(engine.view().game.busy, false);
      engine.act({ action: 'end' });
    });

    for (const mode of ['exposed', 'escaped', 'missed']) {
      await t.test('role outcome: ' + mode, async () => {
        const isCulprit = mode !== 'missed';
        const engine = fresh(async (args) => response(args, mode === 'escaped' ? 'other' : 'culprit'));
        assert.equal(start(engine, isCulprit ? culprit : innocent).playerIsCulprit, isCulprit);
        await reach(engine, 'vote');
        await engine.idle();
        const target = script.characters.find((c) => c.character_id !== engine.view().game.me && c.character_id !== culprit).character_id;
        engine.act({ action: 'vote', target });
        engine.act({ action: 'next' });
        const result = engine.view().game.result;
        assert.equal(result.outcome, mode);
        assert.equal(result.won, mode === 'escaped');
        assert.equal(result.right, false, 'Legacy right remains a direct player-vote check');
        assert.equal(engine.view().history[0].outcome, mode);
        assert.equal(engine.view().game.culprit, culprit);
        assert.ok(engine.view().game.truth);
        const legacy = JSON.parse(fs.readFileSync(savedFile, 'utf8'));
        for (const key of ['outcome', 'won', 'playerIsCulprit']) delete legacy.game.result[key];
        fs.writeFileSync(savedFile, JSON.stringify(legacy));
        const compatible = createSober({ chat: async (args) => response(args), log: silence, observe: silence });
        assert.equal(compatible.view().game.result.outcome, mode, 'Legacy completed game gets the corrected result view');
        engine.act({ action: 'end' });
      });
    }
  } finally {
    assert.equal(path.dirname(temporary), path.resolve(os.tmpdir()));
    assert.ok(path.basename(temporary).startsWith('qqagent-sober-test-'));
    fs.rmSync(temporary, { recursive: true, force: true });
  }
});
