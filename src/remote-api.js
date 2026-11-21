// 手机遥控 API：给「QQA 遥控」App 用。
//
// 核心思路：App 上的每个按钮**不是直接改数值**，而是**注入一条「主人说的话」**，
// 然后立刻唤醒 orchestrator —— bot 照常走模型生成反应，和主人在 QQ 里打字完全同一条路径。
//
// ⚠️ 本项目踩过的坑（症状都是"手机连不上 / 接口不返回"）：
//   ① 宿主进程里 `import` 插件 → ESM 循环依赖 → await **永久挂起**。
//      正解：读 state.json（或离线生成的文件），绝不 import 插件。
//   ② `execFileSync` 取数据 → **同步阻塞事件循环** → 所有请求一起超时。
//      正解：离线生成 remote-meta.json，运行时只读文件。
//   ③ **handler 必须自己调 `json(res, ...)` 写响应** —— 框架只 `return await route.handler(...)`，
//      返回值没人接；直接 return 对象 = 响应永不发出 = 客户端等到超时。
//   ④ 服务端监听地址原为硬编码 127.0.0.1，且 `originAllowed` 要求 Host 是 loopback
//      → 手机（局域网 IP）一律被 403。曾给 /api/remote/* 整段开豁免（完全不校验，
//      同一 Wi-Fi 的人或任意网页都能冒充主人）。2026-11-21 起改为 app.js 的 remoteAllowed()：
//      本机同源请求直接放行；局域网 / 跨源要带 x-remote-token（server.token 或手机配对令牌）。
//   ⑤ **CORS**：App 界面来自 `file://`，页内 fetch 到 http 属于跨域，服务端不放行就是
//      "Failed to fetch"（而浏览器直接打开该 URL 是导航、不受 CORS 约束 —— 这个差异是关键线索）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getConfig, updateConfig, DATA_DIR } from './config.js';
import { skillManager } from './skills/manager.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STATE_FILE = path.join(DATA_DIR, 'emotion-life', 'state.json');
const META_FILE = path.join(DATA_DIR, 'emotion-life', 'remote-meta.json');
// inner-world 的 state（生活日记存在这里）。同样只读文件，不 import 插件。
const INNER_STATE_FILE = path.join(DATA_DIR, 'inner-world', 'state.json');

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, x-remote-token',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Max-Age': '86400'
};

/** 取主人 QQ（遥控只服务主人）。 */
function ownerQQ() {
  const cfg = getConfig();
  const e = (cfg.skills || {})['emotion-life'] || {};
  return String(e.ownerQQ || cfg.ownerQQ || '').trim();
}
function ownerChatKey() {
  const q = ownerQQ();
  return q ? `private:${q}` : '';
}

/** 读 state.json（同步读本地小文件，毫秒级）。 */
function readState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8').replace(/^\uFEFF/, ''));
  } catch { return null; }
}
function chatOf(st, chatKey) {
  return (st && st.chats && st.chats[chatKey]) || null;
}

/**
 * 改 emotion-life 的状态。
 *
 * ⚠️ 2026-11-21：以前这里 readState() → 改 → fs.writeFileSync(state.json)。但 emotion-life
 *    只在启动时读一次 state.json、之后一直用内存副本，下次 persist() 就把整个文件写回去 ——
 *    手机/看板上改的情绪值、生理期、空间设置，机器人回下一条消息就被打回原样。
 *    而且直接 writeFileSync 不是原子写，写一半断电会损坏文件。
 * 现在优先走插件提供的能力 emotion.state-mutate（在插件内存里改、由插件原子落盘）；
 * 插件没加载时才退回「读文件 → 改 → tmp+rename 原子写」。仍然不 import 插件（见顶部 ①）。
 */
function mutateEmotionState(mutate) {
  const provider = skillManager.getCapabilityProviders('emotion.state-mutate')[0];
  if (provider) return provider.fn({ mutate });
  const st = readState() || { chats: {} };
  if (!st.chats || typeof st.chats !== 'object') st.chats = {};
  const result = mutate(st);
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  const tmp = `${STATE_FILE}.${process.pid}.remote.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(st, null, 2), 'utf8');
  fs.renameSync(tmp, STATE_FILE);
  return result;
}

/** 读 inner-world 的 state.json（只读文件，不 import 插件）。 */
export function readInnerState() {
  try {
    return JSON.parse(fs.readFileSync(INNER_STATE_FILE, 'utf8').replace(/^\uFEFF/, ''));
  } catch { return null; }
}

/** 「日常」页签数据源：今天穿什么 / 现在吃了什么 / 心事列表。
 *  衣橱/饮食/心事系统都把摘要落在 emotion-life/state.json 里（wr.outfitName、
 *  mealPlan.decided、heart.items），这里只读文件汇总成一行行给 App。
 *  布局原则：不列 1000 件衣服/食物——只给「今天穿什么」「现在吃了什么」。 */
export function dailyOf() {
  const st = readState();
  const c = chatOf(st, ownerChatKey()) || {};
  const now = Date.now();
  const SLOT_LABEL = { breakfast: '早餐', lunch: '午餐', dinner: '晚餐', night: '夜宵', drink: '饮品' };
  const STATUS_LABEL = { eat: '已吃', refused: '赌气没吃', refused_coax: '要哄才吃', refused_still: '哄了也没吃' };

  const wr = (c.wardrobe && typeof c.wardrobe === 'object') ? c.wardrobe : {};
  const today = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const todayKey = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
  const daily = c.daily?.date === todayKey ? c.daily : {};
  const outfitName = wr.date === todayKey ? (wr.outfit || wr.outfitName || daily.outfit) : daily.outfit;
  const wardrobe = outfitName
    ? { name: String(outfitName), season: String(wr.outfitSeason || ''), style: String(wr.outfitStyle || ''), tone: String(wr.outfitTone || ''), reported: Boolean(wr.reported), fresh: true }
    : null;

  const mp = (c.mealPlan && typeof c.mealPlan === 'object') ? c.mealPlan : {};
  const decided = mp.date === todayKey ? { ...(mp.decided || {}) } : {};
  if (mp.date === todayKey) for (const [slot, value] of Object.entries(mp.meals || {})) {
    if (!decided[slot]) decided[slot] = typeof value === 'string' ? { name: value, status: 'planned' } : value;
  }
  const labels = { ...STATUS_LABEL, eating: '正在吃/喝', planned: '计划', recorded: '已记录' };
  const meals = Object.keys(decided).map((k) => ({
    slot: k, label: SLOT_LABEL[k] || k,
    status: String(decided[k]?.status || 'recorded'),
    statusLabel: labels[decided[k]?.status || 'recorded'] || '已记录',
    name: String(decided[k]?.name || ''),
  })).filter(x => x.name);
  for (const name of Array.isArray(daily.meals) ? daily.meals : []) {
    if (!meals.some(x => x.name === name)) meals.push({ slot: `record-${meals.length}`, label: '饮食记录', status: 'recorded', statusLabel: '已记录', name: String(name) });
  }

  const items = Array.isArray(c.heart) ? c.heart : Array.isArray(c.heart?.items) ? c.heart.items : [];
  const heart = items
    .filter((x) => x.text && (x.expiresAt ? Number(x.expiresAt) > now : now - Number(x.at) < 86400000))
    .map((x) => {
      const at = Number(x.at) || now;
      const mins = Math.max(0, Math.round((now - at) / 60000));
      const held = x.spokenAt ? '已经说出口' : mins < 60 ? '刚冒出来' : mins < 1440 ? `憋了 ${Math.floor(mins / 60)} 小时` : '憋了 1 天+';
      return {
        text: String(x.text || '').slice(0, 120),
        mood: String(x.mood || '复杂'),
        cat: String(x.cat || ''),
        at,
        ripe: now >= Number(x.releaseAt),
        held,
      };
    })
    .sort((a, b) => b.at - a.at)
    .slice(0, 8);

  const microItems = (Array.isArray(c.micro?.items) ? c.micro.items : [])
    .filter((x) => now - Number(x.at) < Number(x.ttl || 90000))
    .map((x) => ({ text: String(x.text || '').slice(0, 40), cat: String(x.cat || ''), at: Number(x.at) || now }));

  return { wardrobe, meals, heart, heartCount: heart.length, micro: microItems, today: todayKey };
}

/** 「日记与记忆」——手机端「日记」页签的数据源。
 *
 *  四块内容分别落在三处，这里统一读齐：
 *    · 她的生活日记   → inner-world/state.json 的 lifeDiary（今天新加的功能）
 *    · 他在忙的事     → emotion-life/state.json 的 memory.ongoing
 *    · 没兑现的约定   → emotion-life/state.json 的 promises（未 resolved）
 *    · 纪念日         → config 里 emotion-life 段的 anniversaries（"名称:日期,…"）
 *
 *  一律只读文件、缺字段给空数组，App 侧不用做防御。 */
export function diaryOf() {
  const st = readState();
  const c = chatOf(st, ownerChatKey()) || {};
  const iw = readInnerState() || {};
  const cfg = getConfig() || {};
  const el = (cfg.skills || {})['emotion-life'] || {};

  const diary = (Array.isArray(iw.reflectiveDiary) ? iw.reflectiveDiary : [])
    .filter((d) => d && d.text && d.owner===ownerQQ())
    .map((d) => ({ id:d.id, title:String(d.title||''), text: String(d.text), at: Number(d.at) || 0, kind:'reflection',sourceIds:d.sourceIds||[] }))
    .sort((a, b) => b.at - a.at)
    .slice(0, 30);

  const ongoing = (Array.isArray(c.memory?.ongoing) ? c.memory.ongoing : [])
    .filter((x) => x && x.status === '进行中')
    .map((x) => ({ title: String(x.title || '').slice(0, 80), latest: String(x.latest || '').slice(0, 120), updatedAt: Number(x.updatedAt) || 0 }))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 10);

  const promises = (Array.isArray(c.promises) ? c.promises : [])
    .filter((x) => x && x.text && !x.resolved)
    .map((x) => ({ text: String(x.text).slice(0, 100), at: Number(x.at) || 0 }))
    .sort((a, b) => b.at - a.at)
    .slice(0, 10);

  // anniversaries 的格式是 "名称:2026-01-01,名称2:03-14"；日期里也可能带冒号，所以从最后一个冒号切
  const anniversaries = String(el.anniversaries || '')
    .split(/[,，;；\n]/).map((s) => s.trim()).filter(Boolean)
    .map((s) => {
      const i = s.lastIndexOf(':');
      return i > 0
        ? { name: s.slice(0, i).trim(), date: s.slice(i + 1).trim() }
        : { name: s, date: '' };
    })
    .filter((x) => x.name)
    .slice(0, 12);

  return { connected: true, diary, ongoing, promises, anniversaries };
}

/** 选项清单（离线生成，只读文件 + 缓存）。
 *
 * 缓存按 mtime 失效：改完插件数据重跑 gen-remote-meta.mjs 后，
 * 手机上刷新一次就能拿到新清单，不用重启 QQ Agent。
 */
let META_CACHE = null;
let META_MTIME = -1;
function loadMeta() {
  let mtime = -1;
  try { mtime = fs.statSync(META_FILE).mtimeMs; } catch { /* 文件不存在 */ }

  if (META_CACHE && mtime === META_MTIME) return META_CACHE;

  try {
    META_CACHE = JSON.parse(fs.readFileSync(META_FILE, 'utf8').replace(/^\uFEFF/, ''));
    META_MTIME = mtime;
  } catch (e) {
    META_CACHE = {
      zones: [], toys: [], poses: [], plays: [], hidden: [], cards: [], catLabels: {},
      error: '选项清单不存在（' + (e?.message || e) + '），请在电脑上运行 gen-remote-meta.mjs'
    };
    META_MTIME = -1;
  }
  return META_CACHE;
}

/** 情绪分组（与插件 GROUPS 同口径，只用于 App 分组显示）。 */
const GROUP_KEYS = {
  emotion: ['开心', '幸福', '兴奋', '难过', '生气', '烦躁', '焦虑', '紧张', '孤独', '安心', '满足', '期待', '失望', '委屈', '吃醋', '害羞', '无聊', '疲惫', '吵架后情绪', '被需要', '依恋', '失控感', '羞耻', '空落'],
  body: ['精力', '压力', '睡意', '饥饿', '口渴', '舒适度', '健康感', '疼痛', '安全感', '亲密需求'],
  life: ['体温', '整洁度', '社交电量', '工作投入', '创作欲', '食欲', '心情稳定', '今日完成度']
};

/** 时区内的「相对天数」：两个时间戳都过这个函数，差值就是天差（插件 dayFloor 同源算法）。 */
function dayIndexIn(ts, tz) {
  const d = new Date(Number(ts) || Date.now());
  let s;
  try { s = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d); }
  catch { s = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d); }
  const [y, m, dd] = String(s).split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, dd) / 86400000);
}

/** 时区内的「M月D日」。 */
function fmtDay(ts, tz) {
  const n = Number(ts);
  if (!n) return '—';
  const d = new Date(n);
  try { return new Intl.DateTimeFormat('zh-CN', { timeZone: tz, month: 'numeric', day: 'numeric' }).format(d); }
  catch { return `${d.getMonth() + 1}月${d.getDate()}日`; }
}

/** 相对今天：+3 天 → 「3 天后」，-2 → 「2 天前」。 */
function relDay(deltaDays) {
  if (deltaDays === 0) return '今天';
  return deltaDays > 0 ? `${deltaDays} 天后` : `${-deltaDays} 天前`;
}

const CYCLE_PHASE_TEXT = { period: '经期', pms: '经前', ovulation: '排卵期', normal: '平常', unset: '未记录', off: '已关闭' };

/**
 * 纯函数：按权重表算「同意倾向」。
 *
 * 与插件 periodConsent 的差别只有一个：**不含随机抖动**。
 * 那是"她当时的心情"，给主人一个确定值反而是误导，所以这里只给倾向值。
 */
export function consentScore(values, tbl, base, jitter) {
  const v = (k) => Number(values?.[k]) || 0;
  if (!tbl) return null;

  let good = 0, bad = 0;
  const pos = [], neg = [];
  for (const [k, w] of tbl.positive || []) {
    const c = v(k) * w; good += c;
    if (c > 0) pos.push({ key: k, value: Math.round(v(k)), impact: Math.round(c), dir: 1 });
  }
  for (const [k, w] of tbl.inverse || []) {
    const c = (100 - v(k)) * w; bad += c;
    if (c > 0) neg.push({ key: k, value: Math.round(v(k)), impact: Math.round(c), dir: -1, hint: '偏低' });
  }
  for (const [k, w] of tbl.negative || []) {
    const c = v(k) * w; bad += c;
    if (c > 0) neg.push({ key: k, value: Math.round(v(k)), impact: Math.round(c), dir: -1 });
  }

  const b = Number.isFinite(Number(base)) ? Number(base) : (tbl.base ?? 20);
  const tendency = Math.round(good - bad + b);

  const bands = tbl.bands || [[45, 'well'], [0, 'ok'], [-45, 'no'], [-999, 'hard-no']];
  const level = (bands.find(([min]) => tendency >= min) || bands[bands.length - 1])[1];
  const LABEL = { well: '愿意', ok: '可以商量', no: '不太愿意', 'hard-no': '明确不愿意' };

  return {
    ok: tendency >= 0,
    level,
    label: LABEL[level] || level,
    tendency,
    base: Math.round(b),
    jitter: Math.round(Math.max(0, Number(jitter)) || (tbl.jitter ?? 15)),
    good: Math.round(good),
    bad: Math.round(bad),
    plus: pos.sort((a, b2) => b2.impact - a.impact).slice(0, 2),
    minus: neg.sort((a, b2) => b2.impact - a.impact).slice(0, 3)
  };
}

/**
 * 经期「同意倾向」：用 meta.cycle.consent 的权重表复算。
 *
 * 为什么自己算而不 import 插件：宿主进程 import 插件会触发 ESM 循环依赖，
 * await 永久挂起（这个坑踩过）。所以权重表由生成器导出，这里照表复算。
 */
function consentOf(values, e) {
  const tbl = loadMeta()?.cycle?.consent;
  if (!tbl) return null;
  return consentScore(values, tbl, e.cycleConsentBase, e.cycleConsentJitter);
}

/**
 * 纯函数：给定「今天」和起始日，算出阶段。
 *
 * 抽出来是为了能单测 —— 阶段判定是这套系统里最容易写歪的一块
 * （经前多一个铺垫日、排卵期只在 normal 时判、天差要走时区零点），
 * 埋在里面就只能靠肉眼看，改一次赌一次。
 *
 * @returns {{dayIdx:number, phase:string}}
 */
export function cyclePhaseOf(nowTs, startTs, L, P, PMS, tz) {
  const today = dayIndexIn(nowTs, tz);
  const since = today - dayIndexIn(startTs, tz);
  const dayIdx = ((since % L) + L) % L;               // 0 = 第 1 天

  let phase = 'normal';
  if (dayIdx < P) phase = 'period';
  else if (PMS > 0 && dayIdx >= L - PMS) phase = 'pms';
  else if (PMS > 0 && dayIdx === L - PMS - 1) phase = 'pms';
  if (phase === 'normal') {
    const ovu = Math.floor(L / 2);
    if (dayIdx >= ovu - 1 && dayIdx <= ovu + 1) phase = 'ovulation';
  }
  return { dayIdx, phase };
}

/**
 * 周期推算 —— 与插件 cycleInfo 逐字同口径。
 *
 * 三处容易写歪的地方（都对齐过了）：
 *   ① 天差必须走 dayIndexIn（时区零点），直接拿毫秒差整除会在半夜差一天；
 *   ② 经前多一个 `L-PMS-1` 的铺垫日，不是只有 `>= L-PMS`；
 *   ③ 排卵期只在非经期/非经前时判定。
 */
function cycleOf(chatKey) {
  const cfg = getConfig();
  const e = (cfg.skills || {})['emotion-life'] || {};
  const tz = String(e.timezone || 'Asia/Shanghai');

  const c = chatOf(readState(), chatKey) || {};
  const cyc = c.cycle || {};
  const metaCycle = loadMeta()?.cycle || {};

  const L = Math.max(21, Math.min(40, Math.round(Number(e.cycleLength) || 28)));
  const P = Math.max(2, Math.min(10, Math.round(Number(e.periodLength) || 5)));
  const PMS = Math.max(0, Math.min(14, Math.round(e.pmsDays == null ? 5 : Number(e.pmsDays))));

  const settings = {
    cycleEnabled: e.cycleEnabled !== false,
    cycleLength: L, periodLength: P, pmsDays: PMS,
    timezone: tz,
    cycleLastStartAt: Number(e.cycleLastStartAt) || 0,
    pinned: Number(e.cycleLastStartAt) > 0,
    cycleSexBlocked: e.cycleSexBlocked !== false,
    cycleNonInsertAsk: e.cycleNonInsertAsk !== false
  };

  if (!settings.cycleEnabled) {
    return { enabled: false, phase: 'off', label: '已关闭', detail: '生理期系统在电脑端被关掉了', ...settings };
  }

  const start = settings.cycleLastStartAt > 0 ? settings.cycleLastStartAt : Number(cyc.lastStartAt) || 0;

  const pain = Math.round(Number(cyc.painLevel) || 0);
  const sens = Math.round(Number(cyc.sensitiveLevel) || 0);
  const history = (Array.isArray(cyc.history) ? cyc.history : [])
    .slice(-6).reverse()
    .map((h) => ({ at: Number(h.at) || 0, date: fmtDay(h.at, tz), note: String(h.note || '') }));

  if (!start) {
    return {
      enabled: true, phase: 'unset', label: '未记录', active: false,
      detail: '还没记录过她的起始日。她来例假时点「她的经期开始了」，之后按现实时间自动推进。',
      dayInCycle: 0, dayInPeriod: 0, daysToPeriod: 0, daysToNext: L,
      intensity: 0, progressPct: 0, painLevel: pain, sensitiveLevel: sens,
      profile: metaCycle.profile?.normal || null, consent: null,
      gate: { blocked: false, needAsk: false, kind: 'none', text: '未进入周期，无门禁' },
      history, ...settings
    };
  }

  const today = dayIndexIn(Date.now(), tz);
  const { dayIdx, phase } = cyclePhaseOf(Date.now(), start, L, P, PMS, tz);

  const dayInCycle = dayIdx + 1;
  const active = phase === 'period';
  const daysToPeriod = active ? 0 : (PMS > 0 && dayIdx >= L - PMS ? 0 : (L - dayIdx) % L);

  // 症状强度：经期第 1 天最猛，之后缓降；经前中等；排卵轻微
  const intensity = active
    ? (dayIdx <= 0 ? 1 : dayIdx <= 1 ? 0.9 : 0.7)
    : phase === 'pms' ? Math.min(1, 0.45 + 0.1 * Math.max(0, dayIdx - (L - PMS)))
      : phase === 'ovulation' ? 0.12 : 0.05;

  // 下一次经期开始的预计日期
  const cyclesPassed = Math.floor((today - dayIndexIn(start, tz)) / L);
  const nextStartDay = dayIndexIn(start, tz) + (cyclesPassed + 1) * L;
  const daysToNextStart = nextStartDay - today;
  const nextStartAt = Number(start) + (cyclesPassed + 1) * L * 86400000;

  const profile = (metaCycle.profile || {})[phase] || metaCycle.profile?.normal || null;
  const consent = consentOf(c.values, e);

  // 门禁：经期中 ① 插入小穴硬禁止 ② 非插入类要征询 + 看她情绪
  let gate;
  if (!active) {
    gate = { blocked: false, needAsk: false, kind: 'none', text: '经期门禁未生效，按平常状态即可' };
  } else if (settings.cycleSexBlocked) {
    gate = {
      blocked: true, needAsk: false, kind: 'vaginal',
      text: `经期第 ${dayIdx + 1} 天：不能进入小穴（硬规则，和情绪无关）`
    };
  } else if (!settings.cycleNonInsertAsk) {
    gate = { blocked: false, needAsk: false, kind: 'period-nonrestrict', text: '经期不设限（设置里关掉了非插入征询）' };
  } else {
    gate = {
      blocked: false, needAsk: true,
      kind: consent?.ok ? 'consent-yes' : 'consent-no',
      text: consent?.ok
        ? '非插入类亲密：要先征询她，她现在倾向愿意'
        : '非插入类亲密：先征询她，她现在倾向不愿意'
    };
  }

  return {
    enabled: true, phase, label: CYCLE_PHASE_TEXT[phase] || phase, active,
    dayInCycle, dayInPeriod: active ? dayIdx + 1 : 0,
    daysToPeriod, daysToNext: L - dayIdx,
    intensity, progressPct: Math.round((dayInCycle / L) * 100),
    painLevel: pain, sensitiveLevel: sens,
    periodDaysLeft: active ? Math.max(0, P - dayInCycle) : 0,
    startedAt: Number(start), startedDate: fmtDay(start, tz),
    daysSinceStart: Math.max(0, today - dayIndexIn(start, tz)),
    nextStartAt, nextStartDate: fmtDay(nextStartAt, tz),
    nextPeriodEndDate: fmtDay(nextStartAt + (P - 1) * 86400000, tz),
    daysToNextStart, nextStartRel: relDay(daysToNextStart),
    profile, consent, gate, history, ...settings
  };
}

/**
 * 各亲密子系统的「可见/可用」性欲线。
 *
 * 必须与插件保持一致（插件里是 `settings().xxxLibidoGate`）：
 *   pose   → poseLibidoGate   默认 50
 *   play   → playLibidoGate   默认 50
 *   hidden → hiddenLibidoGate 默认 30
 *   lewd   → lewdTriggerLibido（玩具/敏感带/语音/自拍通用）默认 60
 * 这里读的是同一份 config，所以改了电脑端设置，手机上会自动跟着变。
 */
function gatesOf() {
  const cfg = getConfig() || {};
  const e = (cfg.skills || {})['emotion-life'] || {};
  const num = (x, d) => {
    const n = Number(x);
    if (!Number.isFinite(n)) return d;
    return Math.max(0, Math.min(100, n));
  };
  return {
    pose: num(e.poseLibidoGate, 50),
    play: num(e.playLibidoGate, 50),
    hidden: num(e.hiddenLibidoGate, 30),
    lewd: num(e.lewdTriggerLibido, 60),
    adultEnabled: Boolean(e.adultStateEnabled),
    lewdEnabled: Boolean(e.lewdEnabled),
    // 各系统的总开关（未配置 = 开启，跟插件里 `!== false` 的判断一致）
    posesEnabled: e.posesEnabled !== false,
    playsEnabled: e.playsEnabled !== false,
    hiddenEnabled: e.hiddenEnabled !== false,
    toysEnabled: e.toysEnabled !== false
  };
}

/**
 * 允许手机端切换的开关白名单。
 *
 * 必须白名单：`updateConfig` 是深合并，随便传 key 就能改到插件不认识的字段，
 * 甚至碰到别的 skill 的配置。这里只放「运行期开关」，不放阈值/密钥这类。
 */
const SWITCH_KEYS = [
  // 总开关（关掉会让下面的子系统一起失效）
  'adultStateEnabled', 'lewdEnabled',
  // 子系统
  'toysEnabled', 'posesEnabled', 'playsEnabled', 'hiddenEnabled',
  'masturbEnabled', 'voiceEnabled', 'galleryEnabled', 'nsfwImageEnabled',
  // 互动反馈
  'orgasmTracking', 'lewdEmotionFeedback', 'hiddenTipInReply', 'playTipInReply',
  // 生理期
  'cycleEnabled', 'cycleInjectContext',
  // 其他
  'privateAdultState', 'thresholdAlerts', 'injectContext'
];

/**
 * 各开关的默认值（未配置时用）。
 *
 * 与 plugin.json 的 settings 段逐字对齐 —— 不对齐会出现「App 显示开、
 * 插件实际按关跑」这种鬼打墙。cycleEnabled / cycleInjectContext 在
 * plugin.json 里没有默认值，插件用 `=== false` 判断，即 undefined = 开。
 *
 * ⚠️ 故意不含 `enabled`：那是整个 skill 的启停，误关会让手机上所有
 *    功能一起失灵，不适合放进随手点的面板里。
 */
const SWITCH_DEFAULTS = {
  adultStateEnabled: false, lewdEnabled: false,
  toysEnabled: true, posesEnabled: true, playsEnabled: true, hiddenEnabled: true,
  masturbEnabled: true, voiceEnabled: true, galleryEnabled: true, nsfwImageEnabled: true,
  orgasmTracking: true, lewdEmotionFeedback: true, hiddenTipInReply: true, playTipInReply: true,
  cycleEnabled: true, cycleInjectContext: true,
  privateAdultState: true, thresholdAlerts: true, injectContext: true
};

function switchesOf() {
  const cfg = getConfig() || {};
  const e = (cfg.skills || {})['emotion-life'] || {};
  const out = {};
  for (const k of SWITCH_KEYS) {
    const v = e[k];
    out[k] = (v === undefined || v === null) ? SWITCH_DEFAULTS[k] : Boolean(v);
  }
  return out;
}

/** 熟练度原始计量：zones 是经验值，其余是使用次数。前端配 meta.levels 算档位。 */
function levelsOf(c) {
  const a = (c && c.adult) || {};
  const pick = (obj) => {
    const out = {};
    for (const [k, v] of Object.entries(obj || {})) {
      const n = Number(typeof v === 'object' && v !== null ? v.count : v);
      if (Number.isFinite(n)) out[k] = Math.round(n * 100) / 100;
    }
    return out;
  };
  return {
    zones: pick(a.zones),
    toys: pick(a.toys),
    poses: pick(a.poses),
    plays: pick(a.plays),
    hidden: pick(a.hidden)
  };
}

/**
 * 成就：只读 state，一点都不重算。
 *
 * 统计口径（淫乱度怎么算、某个部位算不算"开发过"）全在插件里，
 * 在这里抄一份必然有一天对不上。所以插件把两样东西写进 state：
 *   achievements        —— { id: { at, value, retro } }，只写首次
 *   achievementProgress —— { id: 当前进度值 }
 * 服务端照抄过来，成就表本身（名字/图标/门槛）从 meta 取。
 */
function achievementsOf(c) {
  const unlocked = (c && c.achievements && typeof c.achievements === 'object') ? c.achievements : {};
  const progress = (c && c.achievementProgress && typeof c.achievementProgress === 'object') ? c.achievementProgress : {};
  const ids = Object.keys(unlocked);
  return {
    unlocked,
    progress,
    unlockedCount: ids.length,
    // 最近解锁的 5 条，App 用来做「刚刚达成」的提示
    latest: ids
      .map((id) => ({ id, ...unlocked[id] }))
      .sort((x, y) => Number(y.at || 0) - Number(x.at || 0))
      .slice(0, 5)
  };
}

/**
 * 节日与生日。
 * 假日部分读插件写的 data/emotion-life/festival.json（mtime 缓存，同 meta）——
 * 宿主不重算农历，避免和插件口径分裂；
 * 生日部分自己实时算（纯 MM-DD 数学），这样手机上刚改完生日横幅立刻变。
 */
let FESTIVAL_CACHE = { mtime: 0, data: null };
function loadFestivalFile() {
  try {
    const file = path.join(DATA_DIR, 'emotion-life', 'festival.json');
    const mtime = fs.statSync(file).mtimeMs;
    if (FESTIVAL_CACHE.mtime !== mtime) {
      FESTIVAL_CACHE = { mtime, data: JSON.parse(fs.readFileSync(file, 'utf8')) };
    }
    return FESTIVAL_CACHE.data;
  } catch { return null; }
}
function normMD(v) {
  const m = String(v || '').match(/(\d{1,2})-(\d{1,2})\s*$/);
  if (!m) return '';
  const mo = Number(m[1]), da = Number(m[2]);
  if (mo < 1 || mo > 12 || da < 1 || da > 31) return '';
  return `${String(mo).padStart(2, '0')}-${String(da).padStart(2, '0')}`;
}
function birthdayOf(md, name, type, now) {
  if (!md) return null;
  const mk = (y) => new Date(`${y}-${md}T00:00:00`);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  let d = mk(now.getFullYear());
  if (isNaN(d)) return null;
  let diff = Math.round((d - today) / 86400000);
  if (diff < -1) { d = mk(now.getFullYear() + 1); diff = Math.round((d - today) / 86400000); }
  if (isNaN(d)) return null;
  return { key: type, name, icon: '🎂', type, date: `${d.getFullYear()}-${md}`, diff };
}
function festivalOf() {
  const cfg = getConfig();
  const e = (cfg.skills || {})['emotion-life'] || {};
  const file = loadFestivalFile();
  if (e.festivalEnabled === false) return { enabled: false, today: null, next: null, recent: null, card: null };
  const now = new Date();
  const bot = birthdayOf(normMD(e.botBirthday), '她的生日', 'botBirthday', now);
  const owner = birthdayOf(normMD(e.ownerBirthday), '你的生日', 'ownerBirthday', now);
  const birthdays = [bot, owner].filter(Boolean).sort((a, b) => a.diff - b.diff);
  const holToday = file?.today && file.today.type === 'holiday' ? file.today : null;
  const holNext = file?.next && file.next.type === 'holiday' ? file.next : null;
  const bNext = birthdays.find((b) => b.diff > 0) || null;
  const bToday = birthdays.find((b) => b.diff === 0) || null;
  const bRecent = birthdays.find((b) => b.diff === -1) || null;
  const today = bToday || holToday;
  let next = null;
  if (bNext && holNext) next = bNext.diff <= holNext.diff ? bNext : holNext;
  else next = bNext || holNext;
  const recent = bRecent || (file?.recent && file.recent.type === 'holiday' ? file.recent : null);
  return {
    enabled: true,
    today, next, recent,
    upcoming: (file?.upcoming || []).filter((f) => f.type === 'holiday'),
    card: today ? { say: '节日卡', name: today.name, icon: today.icon } : null,
    birthdays: { bot: normMD(e.botBirthday), owner: normMD(e.ownerBirthday) }
  };
}

/** 把 App 的动作变成一条"主人发来的消息"并唤醒 bot。 */
function inject(store, orchestrator, text) {
  const chatKey = ownerChatKey();
  if (!chatKey) throw new Error('还没配置主人 QQ（电脑端设置里填 ownerQQ）');
  const clean = String(text || '').trim().slice(0, 300);
  if (!clean) throw new Error('内容为空');
  store.appendIncoming(chatKey, {
    mid: -Date.now(), ts: Date.now(), senderId: ownerQQ(), senderName: '主人', text: clean
  });
  orchestrator.scheduleWake(chatKey, 0, { verified: true });
  return { chatKey, text: clean };
}

export function createRemoteRoutes(deps) {
  const { store, orchestrator, readBody } = deps;

  /** 带 CORS 的 json 响应（框架自带的 json 不带跨域头）。 */
  function jc(res, code, data, json) {
    for (const [k, v] of Object.entries(CORS)) { try { res.setHeader(k, v); } catch { /* ignore */ } }
    return json(res, code, data);
  }

  return [
    /* 预检：POST + content-type: json 会先发 OPTIONS；路由是精确匹配的，不给它一条会 404 */
    {
      method: 'OPTIONS',
      pattern: /^\/api\/remote\//,
      handler: async ({ res }) => {
        res.writeHead(204, CORS);
        res.end();
      }
    },

    /* ── PC 看板：GET /pc 直接在浏览器里跑手机同款界面（同源，无 CORS / 无第二进程）──
    *  文件只认三个白名单名，目录遍历没门。文件缺失时给出明确指引。 */
    {
      method: 'GET',
      pattern: /^\/pc(?:\/(app\.js|style\.css))?$/,
      handler: async ({ req, res, json }) => {
        try {
          let u = String(req.url || '/pc').replace(/^https?:\/\/[^\/]+/i, '');
          const wanted = u.split('?')[0].replace(/^\/pc\/?/, '');
          const name = wanted === 'app.js' || wanted === 'style.css' ? wanted : 'index.html';
          const file = path.join(DATA_DIR, 'pc-remote', name);
          if (!fs.existsSync(file)) {
            return json(res, 404, { error: '看板文件缺失：data/pc-remote/' + name + '。重新解压 PC 看板包或让我重新生成。' });
          }
          const MIME = { 'index.html': 'text/html; charset=utf-8', 'app.js': 'text/javascript; charset=utf-8', 'style.css': 'text/css; charset=utf-8' };
          res.writeHead(200, { 'content-type': MIME[name], 'cache-control': 'no-cache' });
          res.end(fs.readFileSync(file));
        } catch (e) {
          return json(res, 500, { error: String(e?.message || e) });
        }
      }
    },

    /* ── 选项清单 ── */
    {
      method: 'GET',
      pattern: '/api/remote/meta',
      handler: async ({ res, json }) => {
        try { return jc(res, 200, loadMeta(), json); }
        catch (e) { return jc(res, 500, { error: String(e?.message || e) }, json); }
      }
    },

    /* ── 日记与记忆（她的生活日记 / 他在忙的事 / 没兑现的约定 / 纪念日）── */
    {
      method: 'GET',
      pattern: '/api/remote/diary',
      handler: async ({ res, json }) => {
        try { return jc(res, 200, diaryOf(), json); }
        catch (e) { return jc(res, 500, { error: String(e?.message || e) }, json); }
      }
    },

    /* ── 日常（今天穿什么 / 现在吃了什么 / 心事列表）── */
    {
      method: 'GET',
      pattern: '/api/remote/daily',
      handler: async ({ res, json }) => {
        try { return jc(res, 200, dailyOf(), json); }
        catch (e) { return jc(res, 500, { error: String(e?.message || e) }, json); }
      }
    },

    /* ── 身体系统（插件把看板用的快照写在 state.json 根上的 bodyView）── */
    {
      method: 'GET',
      pattern: '/api/remote/body',
      handler: async ({ res, json }) => {
        try {
          const e = (getConfig().skills || {})['emotion-life'] || {};
          const enabled = e.bodySystemsEnabled !== false;
          const view = readState()?.bodyView || null;
          return jc(res, 200, {
            enabled,
            connected: Boolean(orchestrator?.onebot?.selfId),
            view: view && typeof view === 'object' ? view : null,
            notice: view ? '' : (enabled ? '身体还没有快照：和她聊一句，或等下一次自然变化（约一分钟）。' : '身体系统已关闭，可在「身体系统」分组里打开。')
          }, json);
        } catch (err) { return jc(res, 500, { error: String(err?.message || err) }, json); }
      }
    },

    /* ── 情绪状态 ── */
    {
      method: 'GET',
      pattern: '/api/remote/state',
      handler: async ({ res, json }) => {
        try {
          const chatKey = ownerChatKey();
          const c = chatOf(readState(), chatKey);
          if (!c) {
            return jc(res, 200, {
              connected: Boolean(orchestrator?.onebot?.selfId),
              emotion: [], body: [], life: [],
              error: chatKey ? '还没有这个会话的状态（先和机器人聊一句）' : '还没配置主人 QQ'
            }, json);
          }
          const v = c.values || {};
          const adult = c.adult || {};
          const libido = Math.round(Number(v['性欲值']) || 0);

          /* 走势（sparkline 用）：从**当前真实值往回倒推** history 里的 delta。
           * 不能从 0 正着累加 —— history 被裁到最近 240 条后，正推会失真、
           * 曲线末端和数值条对不上。倒推则始终以当前值为准。
           * history 结构：[{ at, delta:{key:数值}, reason, src }] */
          const hist = Array.isArray(c.history) ? c.history.slice(-240) : [];
          const trendOf = (k) => {
            const cur = Math.round((Number(v[k]) || 0) * 10) / 10;
            const out = [cur];
            let acc = Number(v[k]) || 0;
            for (let i = hist.length - 1; i >= 0 && out.length < 14; i -= 1) {
              const d = hist[i]?.delta;
              if (d && typeof d === 'object') {
                acc -= Number(d[k]) || 0;
                out.push(Math.round(Math.max(0, Math.min(100, acc)) * 10) / 10);
              }
            }
            return out.reverse();
          };

          const pack = (keys) => keys.map((k) => ({
            key: k,
            value: Math.round((Number(v[k]) || 0) * 10) / 10,
            trend: trendOf(k)
          }));
          return jc(res, 200, {
            connected: Boolean(orchestrator?.onebot?.selfId),
            libido,
            // 门槛值必须跟插件同一个来源（config 的 emotion-life 段）；
            // 写死会让 App 显示的和插件实际执行的不一致。
            gates: gatesOf(),
            switches: switchesOf(),
            festival: festivalOf(),
            levels: levelsOf(c),
            achievements: achievementsOf(c),
            totals: {
              lewdness: Math.round(Number(adult.lewdness) || 0),
              orgasms: Math.round(Number(adult.orgasms) || 0),
              sexCount: Math.round(Number(adult.sexCount) || 0),
              masturbCount: Math.round(Number(adult.masturbCount) || 0)
            },
            emotion: pack(GROUP_KEYS.emotion),
            body: pack(GROUP_KEYS.body),
            life: pack(GROUP_KEYS.life),
            intimateStats: {
              libido,
              lewdness: Math.round(Number(adult.lewdness) || 0),
              afterglow: Math.round(Number(adult.afterglow) || 0)
            },
            cycle: cycleOf(chatKey)
          }, json);
        } catch (e) {
          return jc(res, 500, { error: String(e?.message || e) }, json);
        }
      }
    },

    /* ── 情绪数值直改 ── */
    {
      method: 'POST',
      pattern: '/api/remote/state',
      handler: async ({ req, res, json }) => {
        try {
          const body = await readBody(req).catch(() => ({}));
          const chatKey = ownerChatKey();
          if (!chatKey) throw new Error('还没配置主人 QQ');
          const key = String(body.key || '');
          const all = [...GROUP_KEYS.emotion, ...GROUP_KEYS.body, ...GROUP_KEYS.life, '性欲值'];
          if (!all.includes(key)) throw new Error('无效的情绪字段：' + key);
          const next = mutateEmotionState((st) => {
            const c = chatOf(st, chatKey);
            if (!c) throw new Error('还没有这个会话的状态数据');
            if (!c.values || typeof c.values !== 'object') c.values = {};
            const v = Math.max(0, Math.min(100, Math.round(((Number(c.values[key]) || 0) + (Number(body.delta) || 0)) * 10) / 10));
            c.values[key] = v;
            return v;
          });
          return jc(res, 200, { ok: true, key, value: next }, json);
        } catch (e) {
          return jc(res, 500, { error: String(e?.message || e) }, json);
        }
      }
    },

    /* ── 核心：注入动作，让 bot 走模型反应 ── */
    {
      method: 'POST',
      pattern: '/api/remote/act',
      handler: async ({ req, res, json }) => {
        try {
          const body = await readBody(req).catch(() => ({}));
          const r = inject(store, orchestrator, String(body.text || ''));
          return jc(res, 200, { ok: true, ...r, note: '已作为你的消息发给 bot，正在走模型生成反应' }, json);
        } catch (e) {
          return jc(res, 500, { error: String(e?.message || e) }, json);
        }
      }
    },

    /* ── 生理期 ── */
    {
      method: 'GET',
      pattern: '/api/remote/cycle',
      handler: async ({ res, json }) => {
        try { return jc(res, 200, cycleOf(ownerChatKey()), json); }
        catch (e) { return jc(res, 500, { error: String(e?.message || e) }, json); }
      }
    },
    {
      method: 'POST',
      pattern: '/api/remote/festival',
      handler: async ({ req, res, json }) => {
        try {
          const body = await readBody(req).catch(() => ({}));
          if (String(body.action || '') === 'set') {
            const patch = {};
            if (body.botBirthday !== undefined) { const v = normMD(body.botBirthday); if (!v && String(body.botBirthday || '').trim() !== '') throw new Error('她的生日格式不对，用 MM-DD'); patch.botBirthday = v; }
            if (body.ownerBirthday !== undefined) { const v = normMD(body.ownerBirthday); if (!v && String(body.ownerBirthday || '').trim() !== '') throw new Error('你的生日格式不对，用 MM-DD'); patch.ownerBirthday = v; }
            if (body.festivalEnabled !== undefined) patch.festivalEnabled = Boolean(body.festivalEnabled);
            if (!Object.keys(patch).length) throw new Error('没有要保存的内容');
            updateConfig({ skills: { 'emotion-life': patch } });
          }
          return jc(res, 200, { ok: true, ...festivalOf() }, json);
        } catch (e) {
          return jc(res, 500, { error: String(e?.message || e) }, json);
        }
      }
    },
    {
      method: 'POST',
      pattern: '/api/remote/cycle',
      handler: async ({ req, res, json }) => {
        try {
          const body = await readBody(req).catch(() => ({}));
          const chatKey = ownerChatKey();
          if (!chatKey) throw new Error('还没配置主人 QQ');
          const action = String(body.action || '');

          /** 取（必要时建）这个会话的 cycle 段。 */
          const cycleSlot = (st) => {
            st.chats = st.chats || {};
            const c = st.chats[chatKey] || (st.chats[chatKey] = { values: {} });
            c.cycle = c.cycle && typeof c.cycle === 'object'
              ? c.cycle
              : { lastStartAt: 0, history: [], painLevel: 0, sensitiveLevel: 0, lastTickAt: 0 };
            if (!Array.isArray(c.cycle.history)) c.cycle.history = [];
            return c.cycle;
          };

          if (action === 'start') {
            /* 记录一次经期开始。
             * 两处都要写：
             *   ① state.cycle → 插件 markPeriodStart 用的就是这里
             *   ② config.cycleLastStartAt → 插件 cycleInfo **优先**读这个；
             *      只写 state 的话，一旦电脑端钉过起始日，手机记录就完全不起作用。
             * 支持 when（YYYY-MM-DD 或时间戳）补记，很多人是第 2、3 天才想起来的。
             */
            let at = Date.now();
            if (body.when !== undefined && body.when !== null && body.when !== '') {
              const w = typeof body.when === 'number' ? body.when : Date.parse(String(body.when));
              if (!Number.isFinite(w)) throw new Error('日期格式不对，用 YYYY-MM-DD');
              at = w;
              if (at > Date.now() + 86400000) throw new Error('不能记到未来');
            }
            mutateEmotionState((st) => {
              const cyc = cycleSlot(st);
              cyc.lastStartAt = at;
              cyc.painLevel = 0;
              cyc.sensitiveLevel = 0;
              cyc.lastTickAt = Date.now();
              cyc.history.push({ at, note: '手机记录' });
              if (cyc.history.length > 24) cyc.history = cyc.history.slice(-24);
            });
            updateConfig({ skills: { 'emotion-life': { cycleLastStartAt: at } } });
            try { inject(store, orchestrator, '（我在手机上帮你记下了：你的经期今天开始）'); } catch { /* ignore */ }
          } else if (action === 'set') {
            /* 周期设置。之前**只实现了 start**，所以手机点「保存设置」是空操作 ——
             * 界面看着改了，一刷新就打回原值，这就是"设置完不生效"的根因。 */
            const patch = {};
            const num = (v, lo, hi) => {
              const n = Number(v);
              if (!Number.isFinite(n)) return null;
              return Math.max(lo, Math.min(hi, Math.round(n)));
            };
            const L = num(body.cycleLength, 21, 40);
            const P = num(body.periodLength, 2, 10);
            const PMS = num(body.pmsDays, 0, 14);
            if (L !== null) patch.cycleLength = L;
            if (P !== null) patch.periodLength = P;
            if (PMS !== null) patch.pmsDays = PMS;
            if (body.cycleEnabled !== undefined) patch.cycleEnabled = Boolean(body.cycleEnabled);
            if (!Object.keys(patch).length) throw new Error('没有要修改的设置项');
            updateConfig({ skills: { 'emotion-life': patch } });
          } else if (action === 'symptom') {
            /* 今日腹痛 / 敏感度：允许手机直接校正。
             * 电脑端要等 naturalTick 才会累加，刚记录完经期时是 0，
             * 主人想立刻改成"现在疼得厉害"只能靠这里。 */
            mutateEmotionState((st) => {
              const cyc = cycleSlot(st);
              if (body.painLevel !== undefined) {
                cyc.painLevel = Math.max(0, Math.min(100, Number(body.painLevel) || 0));
              }
              if (body.sensitiveLevel !== undefined) {
                cyc.sensitiveLevel = Math.max(0, Math.min(100, Number(body.sensitiveLevel) || 0));
              }
              cyc.lastTickAt = Date.now();
            });
          } else if (action === 'clear') {
            /* 清空记录（回到「未记录」）。config 上钉的起始日也要一起清，
             * 否则清了 state 界面还显示旧周期。 */
            mutateEmotionState((st) => {
              const cyc = cycleSlot(st);
              cyc.lastStartAt = 0;
              cyc.history = [];
              cyc.painLevel = 0;
              cyc.sensitiveLevel = 0;
            });
            updateConfig({ skills: { 'emotion-life': { cycleLastStartAt: 0 } } });
          } else {
            throw new Error('未知操作：' + (action || '(空)'));
          }

          return jc(res, 200, { ok: true, action, ...cycleOf(chatKey) }, json);
        } catch (e) {
          return jc(res, 500, { error: String(e?.message || e) }, json);
        }
      }
    },

    /* ── 开关：直接写回 config 的 emotion-life 段 ──
     * 用主程序的 updateConfig（深合并 + 原子写：tmp → rename），
     * 不自己动 config.json —— 那会和主程序内存里的副本打架。 */
    {
      method: 'POST',
      pattern: '/api/remote/switch',
      handler: async ({ req, res, json }) => {
        try {
          const body = await readBody(req).catch(() => ({}));
          const key = String(body.key || '');
          if (!SWITCH_KEYS.includes(key)) throw new Error('不允许修改的开关：' + (key || '(空)'));
          const value = Boolean(body.value);
          updateConfig({ skills: { 'emotion-life': { [key]: value } } });
          return jc(res, 200, { ok: true, key, value, switches: switchesOf() }, json);
        } catch (e) {
          return jc(res, 500, { error: String(e?.message || e) }, json);
        }
      }
    },

    /* ── 心事 ── */
    {
      method: 'GET',
      pattern: '/api/remote/heart',
      // 以前写成 `async handle(req, res, { json, chatKey })`：分发器只调 route.handler，
      // chatKey 也从没人传 —— 这个接口一直 500。
      handler: async ({ res, json }) => {
        try {
          const chatKey = ownerChatKey();
          const st = readState() || { chats: {} };
          const c = st.chats?.[chatKey] || {};
          const heart = Array.isArray(c.heart) ? c.heart : [];
          
          const unspoken = heart.filter(x => !x.spokenAt);
          const spoken = heart.filter(x => x.spokenAt).slice(-10); // 最近10条已说过的
          
          return jc(res, 200, {
            unspoken: unspoken.map(x => ({
              id: x.id,
              category: x.cat,
              text: x.text,
              priority: x.priority,
              at: x.at
            })),
            spoken: spoken.map(x => ({
              id: x.id,
              category: x.cat,
              text: x.text,
              spokenAt: x.spokenAt
            }))
          }, json);
        } catch (e) {
          return jc(res, 500, { error: String(e?.message || e) }, json);
        }
      }
    },

    /* ── QQ空间 ── */
    {
      method: 'GET',
      pattern: '/api/remote/qzone',
      handler: async ({ res, json }) => {
        try {
          const st = readState();
          const chatKey = ownerChatKey();
          const c = chatOf(st, chatKey);
          if (!c) {
            return jc(res, 200, { posts: [], config: {} }, json);
          }
          const qzone = (c.qzone && typeof c.qzone === 'object') ? c.qzone : {};
          const posts = Array.isArray(qzone.posts) ? qzone.posts : [];
          const config = {
            maxPerDay: 3,
            minIntervalHours: 3,
            ...(qzone.config || {})
          };
          return jc(res, 200, { posts, config }, json);
        } catch (e) {
          return jc(res, 500, { error: String(e?.message || e) }, json);
        }
      }
    },
    {
      method: 'POST',
      pattern: '/api/remote/qzone',
      handler: async ({ req, res, json }) => {
        try {
          const body = await readBody(req).catch(() => ({}));
          const action = String(body.action || '');
          const chatKey = ownerChatKey();
          if (!chatKey) throw new Error('还没配置主人 QQ');

          if (action === 'auto' || action === 'force') {
            // 触发 emotion-life 的 qzone_post 工具
            const msg = action === 'auto' 
              ? '帮我发个QQ空间动态吧' 
              : '立刻发一条QQ空间动态';
            const r = inject(store, orchestrator, msg);
            return jc(res, 200, { ok: true, triggered: action, chatKey: r.chatKey }, json);
          }
          
          if (action === 'config') {
            // 保存配置到 state.json
            const maxPerDay = Number(body.maxPerDay);
            const minIntervalHours = Number(body.minIntervalHours);
            if (!Number.isFinite(maxPerDay) || maxPerDay < 1 || maxPerDay > 10) {
              throw new Error('每日最多发布数必须在 1-10 之间');
            }
            if (!Number.isFinite(minIntervalHours) || minIntervalHours < 1 || minIntervalHours > 24) {
              throw new Error('最小间隔必须在 1-24 小时之间');
            }
            
            // 经插件改内存状态并由插件落盘（插件没加载时原子写文件），见 mutateEmotionState
            mutateEmotionState((st) => {
              st.chats = st.chats || {};
              st.chats[chatKey] = st.chats[chatKey] || { values: {} };
              st.chats[chatKey].qzone = st.chats[chatKey].qzone || {};
              st.chats[chatKey].qzone.config = {
                maxPerDay,
                minIntervalHours
              };
            });
            
            return jc(res, 200, { ok: true, config: { maxPerDay, minIntervalHours } }, json);
          }

          throw new Error('未知操作: ' + action);
        } catch (e) {
          return jc(res, 500, { error: String(e?.message || e) }, json);
        }
      }
    }
  ];
}
