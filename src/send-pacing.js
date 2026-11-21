// 分条发送的节奏：每条消息发出前要等多久（纯函数，方便单测）。
//
// ── 背景（2026-11-10）──────────────────────────────────────────────────────
// 旧实现（sender.js #gap）的等待是"按这一条自己的长度算、发这一条**之前**等、
// 最后一条不等"。实际效果正好反了：
//   · 第一条前面白等 1 秒多 —— 而模型已经想了十几秒，这段等待毫无意义
//   · 最后一条不等 —— 于是两条消息几乎同一毫秒到，三条时后两条粘在一起
// 存档统计：65% 的回复恰好两条，且两条时间戳相差不到 1 秒，一眼就不像人打的。
//
// 另外按字数的加成是 20ms/字还折半，15 个字只多等 0.15 秒，等于没有。
//
// ── 现在的规则 ────────────────────────────────────────────────────────────
//   · 第一条立刻发（"想"的时间模型已经花掉了）
//   · 之后每一条发出前，等"打出这一条"需要的时间：
//       停顿（minGapMs~maxGapMs 随机取值的一半） + 字数 × byLengthMs（±20% 抖动）
//     短句等得短，长句等得长，和真人连发消息的节奏一致。

export const DEFAULT_PER_CHAR_MS = 150;   // 手机拼音打字，约每秒 6~7 个字
const MAX_TYPING_MS = 8000;               // 单条"打字时间"封顶，长段落不至于干等
const MAX_DELAY_MS = 15000;               // 单条总等待封顶

/**
 * @param {string} text   这一条要发的内容
 * @param {number} index  它在这一批里的序号（0 = 第一条）
 * @param {object} send   配置里的 send 段：{ minGapMs, maxGapMs, byLengthMs }
 * @param {() => number} rand  [0,1) 随机数，测试时可注入
 * @returns {number} 发出这一条之前要等的毫秒数
 */
export function bubbleDelayMs(text, index, send = {}, rand = Math.random) {
  if (!(index > 0)) return 0;
  const min = Math.max(200, Number(send?.minGapMs) || 1000);
  const max = Math.max(min, Number(send?.maxGapMs) || 3000);
  const perChar = Number(send?.byLengthMs) > 0 ? Number(send.byLengthMs) : DEFAULT_PER_CHAR_MS;
  const pause = (min + (max - min) * rand()) * 0.5;
  const typing = Math.min(MAX_TYPING_MS, String(text ?? '').length * perChar * (0.8 + 0.4 * rand()));
  return Math.round(Math.min(MAX_DELAY_MS, Math.max(min, pause + typing)));
}
