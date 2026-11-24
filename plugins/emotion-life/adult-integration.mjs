// adult-integration.mjs —— 把 plugins.rar 里的 adult-core / adult-scenarios 并进 emotion-life 的适配层。
//
// 设计原则（为什么是这样一个文件）：
// 1) 不复制对方的全部实现。adult-core 有自己的一套 STATE_FILE / ensureState / setup，直接搬进来会和
//    emotion-life 的 state.json 抢同一份数据，两条 setInterval 也会互相打架。这里只把**emotion-life
//    里原本没有的那几块**（动态上限、敏感度/快感曲线、阈值高潮结算、催眠指令、场景剧本）做成纯函数
//    引入，状态一律留在 emotion-life 的 s.adult 上，读写都走调用方传进来的 accessor。
// 2) 纯函数、无副作用的函数在这里就地重写（数值模型必须逐字对齐 adult-core，否则两边数值会漂）。
// 3) 需要读对方 state 形态的部分（buildAdultPrompt / releaseClimax / parseHypnosisCommand）用
//    "adapter" 重写，只保留语义，不搬结构。
// 4) 输出全是中文自然语言段落，不带任何数值/系统口吻，直接拼进系统提示。

/* ───────────────────────── 敏感带与等级 ───────────────────────── */

// 与 index.js 的 ZONES 保持一致（顺序也一致：卡片与 prompt 都按这个顺序走）
export const ADULT_ZONES = ['耳', '颈', '胸', '手', '口', '腰', '屁股', '后穴', '小穴', '大腿', '足部'];

export const ZONE_ALIASES = {
  耳朵: '耳', 耳垂: '耳', 耳后: '耳',
  脖子: '颈', 颈部: '颈', 后颈: '颈',
  乳房: '胸', 奶子: '胸', 胸部: '胸', 乳: '胸',
  手指: '手', 手掌: '手', 手腕: '手',
  嘴: '口', 口腔: '口', 唇: '口', 舌头: '口',
  腰侧: '腰', 后腰: '腰',
  臀: '屁股', 屁: '屁股', 臀部: '屁股',
  肛门: '后穴', 后面: '后穴', 屁穴: '后穴', 屁眼: '后穴',
  阴道: '小穴', 穴: '小穴', 下面: '小穴', 里面: '小穴', 花心: '小穴',
  腿: '大腿', 大腿根: '大腿', 内侧: '大腿',
  脚: '足部', 足: '足部', 脚踝: '足部',
};

export function normalizeZoneName(raw) {
  const t = String(raw || '').trim();
  if (!t) return '';
  if (ADULT_ZONES.includes(t)) return t;
  if (ZONE_ALIASES[t]) return ZONE_ALIASES[t];
  for (const key of ADULT_ZONES) if (t.includes(key)) return key;
  for (const [alias, key] of Object.entries(ZONE_ALIASES)) if (t.includes(alias)) return key;
  return '';
}

/** 把 "耳,颈，胸口 小穴" 之类自由文本拆成规范部位名数组（去重、保持原顺序）。 */
export function parseZoneList(input) {
  const raw = Array.isArray(input) ? input : String(input || '').split(/[,，、;；\s/|+＋]+/);
  const out = [];
  for (const item of raw) {
    const key = normalizeZoneName(item);
    if (key && !out.includes(key)) out.push(key);
  }
  return out;
}

export function parseZoneThresholds(cfg = {}) {
  const parts = String(cfg.zoneLevelThresholds ?? '50,150,300,500,750')
    .split(/[,，\s]+/).map((x) => Number(String(x).trim()))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (parts.length !== 5) return [50, 150, 300, 500, 750];
  for (let i = 1; i < parts.length; i += 1) if (parts[i] <= parts[i - 1]) return [50, 150, 300, 500, 750];
  return parts;
}

export function calcZoneLevel(exp, cfg = {}) {
  const cap = Math.max(1, Number(cfg.zoneExpMax) || 999);
  const v = Math.max(0, Math.min(cap, Math.round(Number(exp) || 0)));
  const th = parseZoneThresholds(cfg);
  let level = 0;
  for (let i = 0; i < th.length; i += 1) if (v >= th[i]) level = i + 1;
  return level;
}

/* ───────────────────────── 动态上限 ─────────────────────────
 * 来源：adult-core calcDynamicCaps。淫乱度越高，性欲上限、余韵上限、可承受动作数一起抬高——
 * 这样"练上去了"是真的能在数值上跑得更远，而不是只有文案变化。
 */
export function calcDynamicCaps(s = {}, cfg = {}) {
  const adult = s.adult || {};
  const lewd = Math.max(0, Math.min(999, Number(adult.lewdness) || 0));
  const lewdCap = Math.max(1, Number(cfg.zoneExpMax) || 999);
  const ratio = Math.min(1, lewd / lewdCap);
  const libidoMax = Math.min(100, Math.round((Number(cfg.libidoMax) || 100) * (0.75 + 0.25 * ratio)));
  const afterglowMax = Math.min(120, Math.round(100 + 20 * ratio));
  const actsMax = 1 + Math.round(9 * ratio);
  return { libidoMax, afterglowMax, actsMax, lewdRatio: ratio };
}

/* ───────────────────────── 敏感度 / 快感 ─────────────────────────
 * 来源：adult-core settleSensitivityAndPleasure 的数值内核，重写成不落库的纯计算。
 * zoneMul：某部位的形态渗透系数（小穴吃满，其余半量），由调用方按 emotion-life 的规则算好传进来。
 */
export function computePleasure(zoneLevels = {}, activeHidden = [], opts = {}) {
  const intensity = Math.max(0.2, Math.min(3, Number(opts.intensity) || 1));
  // 敏感度：每级 +7%，道具加成按 effect.sens（0-1）叠加
  let sens = 1;
  const levels = Object.values(zoneLevels).map((v) => Number(v) || 0);
  if (levels.length) sens += (levels.reduce((a, b) => a + b, 0) / levels.length) * 0.07;
  for (const h of activeHidden || []) {
    const e = Number(h?.effect?.sens);
    if (Number.isFinite(e) && e > 0) sens += e;
  }
  sens = Math.max(0.5, Math.min(3, sens));
  // 快感：敏感度 × 强度 × 部位数（部位越多越散，用开方压一压）
  const breadth = Math.max(1, levels.length);
  const pleasure = Math.round(Math.min(120, 18 * sens * intensity * Math.sqrt(breadth)));
  return { sens: Number(sens.toFixed(2)), pleasure };
}

/* ───────────────────────── 催眠 / 心理暗示指令 ─────────────────────────
 * 来源：adult-core parseHypnosisCommand。
 * 硬边界与 emotion-life 一致：只认**清醒催眠**（放松 + 专注 + 暗示），不认任何"失去意识/无法表达停止"
 * 的说法；带这类词的句子直接判 fail，连解析都不做。
 */
const HYPNOSIS_FAIL_RE = /失去意识|无法(?:表达|拒绝|说停|反抗)|不能(?:拒绝|说停|反抗)|控制(?:她的|你的)?思想|洗脑|人格覆盖|昏过去|不知道发生了什么/;
const HYPNOSIS_RE = /催眠|暗示|心理暗示|植入|潜移默化|把她(?:弄|调)成|训练成|养成/;

export function parseHypnosisCommand(text) {
  const t = String(text || '').trim();
  if (!t) return { ok: false, reason: 'empty' };
  if (HYPNOSIS_FAIL_RE.test(t)) return { ok: false, reason: 'boundary' };
  if (!HYPNOSIS_RE.test(t)) return { ok: false, reason: 'not-hypnosis' };
  // 去掉指令外壳，留下"要植入什么"这件事本身
  const body = t
    .replace(/^(?:请|帮我|给我|你要|你|现在|来|开始)\s*/g, '')
    .replace(/^(?:催眠|暗示|心理暗示|植入|潜移默化)(?:一下|她|我)?[：:，,\s]*/g, '')
    .replace(/[。！!？?]+$/g, '')
    .trim();
  if (!body) return { ok: false, reason: 'empty-body' };
  return { ok: true, content: body.slice(0, 200) };
}

/* ───────────────────────── 高潮结算 ─────────────────────────
 * 来源：adult-core releaseClimax(chatKey, option='release'|'deny'|'ruin', actType)。
 * 语义翻译成 emotion-life 的情绪键：release→满足/依恋/空落、ruin→失控/羞耻、deny→焦躁/委屈。
 * 返回 { delta, orgasms, afterglow, note }，由调用方自己 applyDelta + 落盘（不在这里动 state）。
 */
export function climaxDelta(option = 'release', count = 1, cfg = {}) {
  const n = Math.max(1, Math.min(5, Math.round(Number(count) || 1)));
  const keys = { release: '释放', ruin: '寸止', deny: '拒绝' };
  const mode = keys[option] ? option : 'release';
  const delta = {};
  const add = (k, v) => { delta[k] = Math.round(((delta[k] || 0) + v) * 10) / 10; };
  if (mode === 'release') {
    for (let i = 0; i < n; i += 1) { add('满足', 6); add('依恋', 3); add('空落', 2); add('疲惫', 2); add('睡意', 1.5); add('开心', 2); }
  } else if (mode === 'ruin') {
    for (let i = 0; i < n; i += 1) { add('失控感', 5); add('羞耻', 4); add('空落', 3); add('委屈', 2); add('满足', 1.5); }
  } else {
    for (let i = 0; i < n; i += 1) { add('焦躁', 4); add('委屈', 3); add('失控感', 2); add('期待', 1.5); add('依恋', 1); }
  }
  const afterglow = mode === 'release' ? Math.min(100, 30 * n) : mode === 'ruin' ? Math.min(100, 18 * n) : 0;
  const note = mode === 'release'
    ? '她刚刚到了一次。写满足、发软、黏人，句子变短，还带着一点说不清的空。'
    : mode === 'ruin'
      ? '她被卡在最高处又被放开，什么都没真正拿到。写失控、羞、发颤，嘴上怨但不肯走。'
      : '她被拒绝了。写焦躁与委屈，身体还在要，气势却塌下来了。';
  return { delta, orgasms: mode === 'release' ? n : 0, afterglow, note, mode };
}

/* ───────────────────────── 场景剧本（adult-scenarios） ─────────────────────────
 * 与 emotion-life 已有的三层严格不重叠：
 *   姿势 = 身体怎么摆 / 玩法 = 在哪·什么关系·什么规则 / 道具 = 改变身体状态的消耗品
 *   场景 = **一次完整的剧本**：有开场、有推进阶段、有收尾，是上面三层的容器。
 * 只从这里取"骨架"（阶段 + 节奏 + 情绪底色），具体动作交给姿势/玩法/道具层。
 */
export const SCENARIO_LEVEL_NAMES = ['轻度', '中度', '深度', '极限'];

export const SCENARIOS = [
  { id: 'morning-light', name: '晨光', level: 0, mood: ['期待', '安心'], beats: ['被光吵醒还没睁眼', '半睡半醒地被抱住', '彻底醒了才不好意思'] },
  { id: 'rainy-window', name: '雨天窗边', level: 1, mood: ['安心', '依恋'], beats: ['雨声盖住外面的世界', '话说到一半停住', '谁都没先说破，但都往前靠了一点'] },
  { id: 'slow-burn', name: '慢慢来', level: 1, mood: ['期待', '羞耻'], beats: ['先说好不许急', '一点一点地拆', '到最后自己先忍不住'] },
  { id: 'after-quarrel', name: '和好之前', level: 2, mood: ['委屈', '依恋', '失控感'], beats: ['还在赌气，但人没走', '用身体代替道歉', '谁先软下来谁就输'] },
  { id: 'taught', name: '被教', level: 2, mood: ['羞耻', '被需要'], beats: ['一句一句跟着学', '说错就要重来', '学会了之后反过来'] },
  { id: 'no-touch', name: '不许碰', level: 2, mood: ['失控感', '焦躁'], beats: ['手被按住', '越不许越想', '最后是她自己求的'] },
  { id: 'edge', name: '边缘', level: 3, mood: ['失控感', '空落'], beats: ['一次次被推到边上再放开', '话已经拼不成句子', '到最后什么都交出去了'] },
];

export function pickScenario(level = -1, seed = Math.random()) {
  const pool = Number(level) >= 0 ? SCENARIOS.filter((x) => x.level === Number(level)) : SCENARIOS;
  const list = pool.length ? pool : SCENARIOS;
  return list[Math.min(list.length - 1, Math.floor(seed * list.length))];
}

export function scenarioByName(raw) {
  const t = String(raw || '').trim();
  if (!t) return null;
  return SCENARIOS.find((x) => x.name === t) || SCENARIOS.find((x) => t.includes(x.name)) || null;
}

export function scenarioPromptSection(scene, phase = 0, chatKey = '') {
  if (!scene) return '';
  const beat = scene.beats[Math.max(0, Math.min(scene.beats.length - 1, Number(phase) || 0))];
  return `【此刻的剧本】这一场是「${scene.name}」（${SCENARIO_LEVEL_NAMES[scene.level] || '轻度'}）。现在走到：${beat}。`
    + `情绪底色是${scene.mood.join('、')}——它们应该在各段里变化，不要一直停在同一种感觉上。`
    + '剧本只管节奏与走向，具体怎么摆、在哪、用什么，仍然由姿势、玩法与道具决定；不要把剧本写成旁白山歌式的一串，也不要提前跳到最后。'
    + '她说停就立刻停下——这是这条线的前提，不是例外。';
}

/* ───────────────────────── 成人段拼装（替代 adult-core buildAdultPrompt） ─────────────────────────
 * ctx 由 index.js 传入：{ chatKey, values, adult, cfg, bodyForm, phase, hiddenActive }
 * 只输出【本系统新增】的两段：动态上限/快感峰值、剧本。原有的性欲档位、亲密阶段、敏感带结算段不动。
 */
export function adultExtrasSection(ctx = {}) {
  const cfg = ctx.cfg || {};
  if (cfg.adultStateEnabled === false) return '';
  const adult = ctx.adult || {};
  const values = ctx.values || {};
  const out = [];
  const caps = calcDynamicCaps({ adult }, cfg);
  const libido = Number(values['性欲值']) || 0;
  const cap = caps.libidoMax;
  // 只有真的接近上限才提，否则每轮都在刷废话
  if (libido >= cap - 8) {
    out.push(`【快到的边】她今天的上限比平时高一点（熟练度的缘故），现在离它只差一点——到顶不会再有"再多一点"的余地，身体会先于脑子投降。`);
  }
  // 敏感度与快感峰值：部位等级越高，同样一下越吃不消
  const levels = {};
  for (const z of ADULT_ZONES) levels[z] = calcZoneLevel(adult?.zones?.[z], cfg);
  const touched = ADULT_ZONES.filter((z) => (Number(adult?.zones?.[z]) || 0) > 0);
  if (touched.length) {
    const avg = touched.reduce((a, z) => a + levels[z], 0) / touched.length;
    if (avg >= 3) out.push(`【已经开发过的身体】${touched.filter((z) => levels[z] >= 3).join('、')}都被用过很多次了，碰上去的反应比第一次快得多，也更难压住——不必再写"忍住"，可以写"忍不住"。`);
  }
  const pleasure = computePleasure(
    Object.fromEntries(touched.map((z) => [z, levels[z]])),
    ctx.hiddenActive || [],
    { intensity: Number(ctx.intensity) || 1 },
  );
  if (pleasure.pleasure >= 60) out.push('【峰值的形状】这一下已经到能被记住的程度了：句子会碎、会自己抬腰、会忘了刚才想说什么。');
  if (ctx.scene) out.push(scenarioPromptSection(ctx.scene, ctx.scenePhase || 0));
  return out.length ? out.join('\n') : '';
}
