// 响应档位滑条的换算：滑条位置（0~100）↔ 档位 / 随机概率。
//
// 刻意做成**零依赖模块**：不 import config.js、prompt.js 等任何东西。
// 因为 config.js（保存配置时派生档位）和 prompt.js（运行时判定档位）
// 都需要它，而 prompt.js 又 import config.js —— 若把这个函数放进任一方
// 都会形成循环依赖（config → prompt → config）。
//
// 滑条分段（长度由用户指定）：
//
//   0 ──── 10 ──── 20 ───────────────── 90 ──── 100
//   │  1 档  │  2 档 │      3 档（70%）      │ 4 档 │
//   仅艾特    +关键词   概率线性增长 0→100%    全响应
//
// 3 档概率线性，公式 prob = (pos - 20) / 70 * 100
//   pos=20 → 0%   pos=55（该段正中）→ 50%   pos=90 → 100%

/** 滑条各段的分界位置 */
export const TIER_SLIDER_BANDS = {
  tier1End: 10,     // 0~10  → 1 档
  tier2End: 20,     // 10~20 → 2 档
  tier3End: 90      // 20~90 → 3 档；90~100 → 4 档
};

/**
 * 滑条位置 → { tier, randomPercent }
 * @param {number} pos 0~100，非法值或 NaN 按 100（4 档）处理
 */
export function sliderToTier(pos) {
  const b = TIER_SLIDER_BANDS;
  const raw = Number(pos);
  if (!Number.isFinite(raw)) return { tier: 4, randomPercent: 100 };
  const p = Math.min(100, Math.max(0, raw));

  if (p <= b.tier1End) return { tier: 1, randomPercent: 0 };
  if (p <= b.tier2End) return { tier: 2, randomPercent: 0 };
  if (p <= b.tier3End) {
    const pct = ((p - b.tier2End) / (b.tier3End - b.tier2End)) * 100;
    return { tier: 3, randomPercent: Math.round(pct * 10) / 10 };
  }
  return { tier: 4, randomPercent: 100 };
}

/**
 * { tier, randomPercent } → 滑条位置（把已保存的配置还原成滑条位置）
 * @param {number} tier 1~4
 * @param {number} randomPercent 仅 tier===3 时有效（0~100）
 */
export function tierToSlider(tier, randomPercent = 0) {
  const b = TIER_SLIDER_BANDS;
  const t = Math.min(4, Math.max(1, Number(tier) || 4));
  const pct = Math.min(100, Math.max(0, Number(randomPercent) || 0));

  if (t === 1) return Math.round(b.tier1End / 2);                     // 该段中点
  if (t === 2) return Math.round((b.tier1End + b.tier2End) / 2);
  if (t === 3) return Math.round(b.tier2End + (pct / 100) * (b.tier3End - b.tier2End));
  return Math.round((b.tier3End + 100) / 2);
}

/**
 * 群里"自己开口"（冷场开话题、挂着的话题回头接）是否被当前档位允许。
 *
 * 档位原来只管"别人说话时要不要接"，她自己在群里开口完全不看档位 ——
 * 用户把档位调到 3 档 50% 后，群里没人说话她照样每隔一阵自己发（2026-11-24 反馈）。
 * 现在自己开口也按同一个档位走：
 *   1 档（仅艾特）、2 档（+关键词）→ 不自己开口（没人叫她）
 *   3 档（+随机 y%）              → 按 y% 再抽一次
 *   4 档（全响应）                → 照旧
 *
 * @param {{contextTier?:number, randomPercent?:number}} storeCfg  storeConfigForChat(chatKey) 的结果
 * @param {number} roll  0~100 的骰子（测试可固定）
 * @returns {{ok:boolean, reason:string}}
 */
export function proactiveAllowedByTier(storeCfg, roll = Math.random() * 100) {
  const raw = Number(storeCfg?.contextTier);
  const tier = Number.isFinite(raw) ? Math.min(4, Math.max(1, Math.round(raw))) : 4;
  if (tier >= 4) return { ok: true, reason: '4 档' };
  if (tier <= 2) return { ok: false, reason: `${tier} 档不自己开口` };
  const pct = Math.max(0, Math.min(100, Number(storeCfg?.randomPercent) || 0));
  return Number(roll) < pct
    ? { ok: true, reason: `3 档随机命中(${Number(roll).toFixed(0)}% < ${pct}%)` }
    : { ok: false, reason: `3 档随机未中(${Number(roll).toFixed(0)}% ≥ ${pct}%)` };
}

/**
 * 活跃期时长（毫秒）。ttlMinutes 是分钟；原来写成 Math.max(60000, 分钟) * 60000，
 * 把 30 分钟算成了 60000 分钟（约 41 天）。最短 1 分钟，没填按 30 分钟。
 */
export function activeTtlMs(ttlMinutes) {
  const m = Number(ttlMinutes);
  return (Number.isFinite(m) && m > 0 ? Math.max(1, m) : 30) * 60000;
}
