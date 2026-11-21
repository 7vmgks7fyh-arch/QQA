// 回归测试（2026-11-10）：分条发送的节奏。只依赖纯模块，不加载配置。
// 运行：ELECTRON_RUN_AS_NODE=1 "QQ Agent.exe" resources/app/test-send-pacing.mjs
import assert from 'node:assert/strict';
import { bubbleDelayMs, DEFAULT_PER_CHAR_MS } from './src/send-pacing.js';

const send = { minGapMs: 1000, maxGapMs: 3000, byLengthMs: 150 };
const lo = () => 0;          // 随机数取下界
const hi = () => 0.999999;   // 随机数取上界
const mid = () => 0.5;

// 第一条永远立刻发：模型已经"想"过了，再等没有意义
for (const text of ['嗯', '在呢在呢，叫这么多次', 'x'.repeat(500)]) {
  assert.equal(bubbleDelayMs(text, 0, send, hi), 0);
}
assert.equal(bubbleDelayMs('在呢', undefined, send, hi), 0);
assert.equal(bubbleDelayMs('在呢', -1, send, hi), 0);

// 旧实现的毛病：最后一条不等 → 两条同时到。现在第二条（也是最后一条）必须等
{
  const second = '两点了宝宝，还没睡呀';   // 存档里真实的第二条
  const d = bubbleDelayMs(second, 1, send, mid);
  assert.ok(d >= 1000, `第二条至少等 minGapMs，实际 ${d}`);
  assert.ok(d >= 2000 && d <= 3500, `10 个字应在 2~3.5 秒，实际 ${d}`);
}

// 越长等得越久（同一随机数下单调不减），短句明显短于长句
{
  let prev = 0;
  for (const n of [1, 3, 6, 10, 15, 25, 40]) {
    const d = bubbleDelayMs('字'.repeat(n), 1, send, mid);
    assert.ok(d >= prev, `长度 ${n} 的等待 ${d} 不应短于更短的句子 ${prev}`);
    prev = d;
  }
  const short = bubbleDelayMs('嗯', 1, send, mid);
  const long = bubbleDelayMs('字'.repeat(25), 1, send, mid);
  assert.ok(long - short >= 2500, `25 字应比 1 字多等至少 2.5 秒（${short} → ${long}）`);
}

// 上下界：不低于 minGapMs，不超过 15 秒；打字部分封顶 8 秒
for (const rand of [lo, mid, hi]) {
  for (const n of [0, 1, 5, 20, 100, 5000]) {
    const d = bubbleDelayMs('字'.repeat(n), 2, send, rand);
    assert.ok(d >= 1000 && d <= 15000, `n=${n} d=${d}`);
  }
}
assert.ok(bubbleDelayMs('字'.repeat(5000), 1, send, hi) <= 8000 + 1500 + 1, '超长文本：打字 8 秒封顶 + 停顿');

// 同一句话每次不完全一样（有抖动）
assert.notEqual(bubbleDelayMs('字'.repeat(20), 1, send, lo), bubbleDelayMs('字'.repeat(20), 1, send, hi));

// 配置缺失 / 非法时回落默认值，不抛错、不出 NaN
for (const cfg of [undefined, null, {}, { byLengthMs: 0 }, { byLengthMs: 'abc' }, { minGapMs: -5, maxGapMs: 'x' }]) {
  const d = bubbleDelayMs('字'.repeat(10), 1, cfg, mid);
  assert.ok(Number.isFinite(d) && d >= 200, JSON.stringify(cfg) + ' → ' + d);
}
assert.equal(
  bubbleDelayMs('字'.repeat(10), 1, { minGapMs: 1000, maxGapMs: 3000 }, mid),
  bubbleDelayMs('字'.repeat(10), 1, { minGapMs: 1000, maxGapMs: 3000, byLengthMs: DEFAULT_PER_CHAR_MS }, mid)
);
// maxGapMs 小于 minGapMs 时不出现负区间
assert.ok(bubbleDelayMs('嗯', 1, { minGapMs: 2000, maxGapMs: 500, byLengthMs: 150 }, hi) >= 2000);

console.log('ok: send pacing');
