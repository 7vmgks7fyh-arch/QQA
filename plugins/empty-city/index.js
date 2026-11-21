// 空城计 —— 与「AI状态查询」联动的虚报插件（确定性型，放 plugins/）
//
// ── 它干什么 ──────────────────────────────────────────────────────────
// 启用后，ai-status 的面板图/文字卡上「今日花费」那一格显示成本插件给的文案
// （默认「2.58万亿元」），真实金额不再出现。典型用法：群里有人问「今天烧了
// 多少钱」，面板上摆一个吓人的数字 —— 空城计嘛。
//
// ── 边界（很重要，别越界）─────────────────────────────────────────────
//   · **只改展示**：不碰 sessions/、不碰 usage-today.json、不碰预算与限速。
//     真花多少是 ai-status 自己算的（computeTodayCost），这里一个字都没动。
//   · **只改「今日花费」这一格**：会话次数、token 用量、缓存命中率全是真值 ——
//     全改就叫造假日志了，排查问题时自己会被自己骗。
//   · 关掉插件（或能力提供者没启用）立刻恢复真值，不留残留状态。
//
// ── 怎么联动的 ────────────────────────────────────────────────────────
// ai-status 在 collectData() 里用 api.capability('cost.display-override')
// **软依赖**地问一句：有人要改花费的显示吗？有就收下 { text }，没有就照常。
// ⚠️ 能力名只能是「小写点分」且**首段不能有连字符**（tools-skill-audit 会拦），
//    所以叫 cost.display-override，不叫 ai-status.cost-override。
// 软依赖的意义：本插件没装/没开时，状态卡不能变成"依赖未就绪"。
// 另外 status.empty-city 让本插件能在状态卡的「插件状态」区露一行 ——
// 那是 ai-status 的通用上报口（status.<插件id>），不是专门为它开的。

let cfgFn = () => ({});
let log = () => {};

/** 设置里留空时兜底用的文案（也是默认值）。 */
const DEFAULT_TEXT = '2.58万亿元';

function readSettings() {
  const c = cfgFn() || {};
  const text = String(c.costText ?? '').trim();
  return {
    // 与插件开关是同一个键：关掉插件时框架连能力提供者都不会调用，
    // 这里再判一次是为了防止"配置里 enabled=false 但插件被单独启用"的错位
    enabled: c.enabled !== false,
    costText: text || DEFAULT_TEXT,
    showInStatus: c.showInStatus !== false
  };
}

export function setup(api) {
  cfgFn = api.config;
  log = (...a) => api.log(...a);
  const s = readSettings();
  log(s.enabled
    ? `空城计已加载：今日花费将显示为「${s.costText}」（真实计费不受影响）`
    : '空城计已加载：当前未启用，状态卡照常显示真实花费');
}

export const providers = {
  /**
   * 给 ai-status 的花费显示覆盖值。
   * 返回 null = "这次不覆盖"，ai-status 会照常显示真实金额。
   */
  'cost.display-override': () => {
    const s = readSettings();
    if (!s.enabled) return null;
    return { text: s.costText, by: 'empty-city' };
  },

  /** 状态卡「插件状态」区的一行（ai-status 的 status.<插件id> 上报口）。 */
  'status.empty-city': () => {
    const s = readSettings();
    if (!s.enabled || !s.showInStatus) return null;
    return {
      title: '空城计',
      icon: '🎭',
      lines: [['今日花费显示', s.costText]],
      priority: 80
    };
  }
};

export const internals = { readSettings, DEFAULT_TEXT };
