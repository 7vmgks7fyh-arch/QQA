// 子宫档案联动单测：node test-womb-link.mjs（不碰真实数据）
import assert from 'node:assert/strict';
import { ensureWomb, wombApply, wombNow, wombRecord, wombPrompt, wombZone, importLegacy, absorbMultiplier, WOMB_GAIN } from './womb-link.mjs';

const H = 3600000;
const t0 = Date.parse('2026-11-20T12:00:00+08:00');
const normal = { enabled: true, phase: 'normal', label: '平常' };
const period = { enabled: true, phase: 'period', label: '经期', dayInPeriod: 2 };

// 写入、吸收、上限
{
  const adult = {};
  const r = wombApply(adult, { delta: WOMB_GAIN.sexActInside * 2, text: '亲密 · 2 次', pulse: '被填满', cycle: normal, now: t0 });
  assert.equal(r.after, 44); assert.equal(adult.womb.events[0].delta, 44);
  assert.equal(wombNow(adult.womb, t0 + 2 * H, normal), 36);          // 4/h
  assert.equal(wombNow(adult.womb, t0 + 2 * H, period), 20);          // 经期 3 倍
  wombApply(adult, { delta: 999, cycle: normal, now: t0 });
  assert.equal(adult.womb.storage, 200);
  assert.equal(absorbMultiplier({ enabled: true, phase: 'ovulation' }), 0.7);
}

// 0 增量只记感受，不改储存
{
  const adult = {};
  wombApply(adult, { delta: 30, cycle: normal, now: t0 });
  const r = wombApply(adult, { pulse: '跳蛋的刺激', cycle: normal, now: t0 + H });
  assert.equal(r.delta, 0); assert.equal(adult.womb.lastPulse, '跳蛋的刺激');
  assert.equal(adult.womb.events.length, 0);
}

// 区间与提示词：不出现数值，私聊外不由本模块决定
{
  assert.equal(wombZone(10), '渴求'); assert.equal(wombZone(100), '满足'); assert.equal(wombZone(170), '满溢');
  const adult = {};
  wombApply(adult, { delta: 160, text: '亲密 · 1 次', pulse: '被填满', cycle: normal, now: t0 });
  const calm = wombPrompt({ adult, desire: 20, cycle: normal, now: t0 + 10 * 60000 });
  assert.match(calm, /满得发烫/); assert.match(calm, /不主动提起/); assert.doesNotMatch(calm, /\d+\s*\/\s*200/);
  const hot = wombPrompt({ adult, desire: 90, cycle: period, afterglow: 60, intimate: true, now: t0 + 10 * 60000 });
  assert.match(hot, /intimacy_report/); assert.match(hot, /经期第 2 天/); assert.match(hot, /发紧/);
}

// 控制台记录形状 + 旧档案迁入只发生一次
{
  const adult = {};
  assert.equal(importLegacy(adult, { storage: 80, desire: 40, absorb: false, rate: 2, at: t0 - H, events: [{ text: '旧', at: t0 - H, delta: 80 }] }, t0), true);
  assert.equal(importLegacy(adult, { storage: 10 }, t0), false);
  const rec = wombRecord(adult, 55, normal, t0);
  assert.equal(rec.storage, 80); assert.equal(rec.desire, 55); assert.equal(rec.absorb, false); assert.equal(rec.events[0].text, '旧');
  ensureWomb(adult); assert.equal(adult.womb.rate, 2);
}

console.log('test-womb-link: all passed');

// 口令解析 + 指令状态 + 抵扣
{
  const { parseWombCommands, wombCommand, consumeCredit, liveState } = await import('./womb-link.mjs');
  assert.deepEqual(parseWombCommands('插进去，快点'), [{ action: 'insert' }, { action: 'speed', speed: 1.5 }]);
  assert.deepEqual(parseWombCommands('别射'), []);
  assert.deepEqual(parseWombCommands('不要插进去'), []);
  assert.deepEqual(parseWombCommands('用手指插进去'), [{ action: 'insert', mode: 'hand' }]);
  assert.deepEqual(parseWombCommands('射了'), [{ action: 'cum' }]);
  assert.deepEqual(parseWombCommands('拔出来'), [{ action: 'stop' }]);
  const adult = {};
  assert.equal(wombCommand(adult, { action: 'speed', speed: 2.2 }, { cycle: normal, now: t0 }).ok, false); // 没插入时变速无效
  assert.equal(wombCommand(adult, { action: 'insert' }, { cycle: normal, now: t0 }).ok, true);
  wombCommand(adult, { action: 'speed', speed: 2.2 }, { cycle: normal, now: t0 + 1000 });
  assert.equal(liveState(adult.womb, t0 + 2000).state, 'motion');
  assert.match(wombPrompt({ adult, desire: 50, cycle: normal, now: t0 + 2000 }), /正在被他抽插，节奏极快/);
  wombCommand(adult, { action: 'cum' }, { cycle: normal, now: t0 + 3000 });
  assert.equal(adult.womb.storage, 22);
  assert.equal(consumeCredit(adult, 28, t0 + 4000), 6);   // 随后的 intimacy_report 只补差额
  assert.equal(consumeCredit(adult, 28, t0 + 5000), 28);
  assert.deepEqual(adult.womb.commands.map(c => c.action), ['insert', 'speed', 'cum']);
  const p = {};
  assert.equal(wombCommand(p, { action: 'insert' }, { cycle: period, now: t0 }).blocked, true);
  assert.match(wombPrompt({ adult: p, desire: 50, cycle: period, now: t0 + 1000 }), /经期，这一步必须/);
}
console.log('test-womb-link commands: all passed');
