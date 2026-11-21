// 内心世界（确定性型 / plugins/）
//
// 目标：让 bot 有自己的「生活」与「内心活动」——主人不在的时候，
// 它会自己过日子、自己琢磨事情，并主动找主人说话，像一个真实的人。
//
// 触发线：
//   ① 长时间无消息（定时器轮询，默认 3 小时起）
//      主人很久没说话了，bot 攒够了会主动发一条。发之前掷一次骰子，决定这次是
//      「主动开口分享今天发生的事」（说出口的话，**不带括号**），
//      还是「自己心里想事情」（内心独白，用（）包裹）。
//   ② 主人交代了去向（before-context 钩子里识别「我去上班/吃饭/洗澡/睡了…」）
//      延迟一段时间后发一条「想着你在干嘛」。
//   ③ 自拍（附着在「分享」上触发）
//      按概率 + 冷却，调文生图接口生成一张「此刻的自己」，随分享一起发出去。
//
// 关键约束（踩过的坑，见文末「历史坑」）：
//   · 插件沙箱没有 sender —— createSkillApi 的白名单里没有它。
//     主动发送必须走 OneBot v11 HTTP：POST {httpUrl}/send_private_msg。
//     或者用钩子 ctx.sender（那个是宿主真实的 SendQueue 实例，存在）。
//   · 插件本身不能被 LLM 调用，但**可以 import 宿主模块**（plugin-loader 用 await import 同进程加载）。
//     所以内心独白/分享由插件自己 import '../../src/llm.js' 的 chatCompletion 生成。
//   · 情绪必须跟着 emotion-life 走 —— 直接 import 它的 internals 读实时数值。
//   · 发图时协议端与本进程同机同用户（都是 ubuntu），所以优先发 file:// 路径，
//     协议端自己读盘；失败再退 base64 内联。
//
// 设计取向：
//   · 质量 > 频率。深夜静默、一天上限、单会话冷却，宁可少发也不要刷屏。
//   · 独白是「内心活动」，不是「生活汇报」——emotion-life 那份是模板拼的，
//     这份是 LLM 按当前情绪现写的，两者互补不重叠。
//   · 内容边界：bot 是少女形象。自拍一律**日常、完整着装、生活化**，
//     不含任何暴露/性感化描写（基线硬编码在 buildSelfiePrompt 里，不随配置放宽）。

import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, getConfig } from '../../src/config.js';
import { chatCompletion } from '../../src/llm.js';

/** 出厂默认值（与 plugin.json 的 settings 保持一致，改一处要改两处）。 */
const DEFAULTS = {
  enabled: true,
  ownerQQ: '',
  timezone: 'Asia/Shanghai',
  // ── 称呼 ──
  // bot 在心里怎么称呼对方。留空则用「你」。
  // 可以随便改：主人 / 老公 / 宝宝 / 哥哥 / 名字…… 会同时影响内心独白、
  // 注入回复的提示词、以及追问文案。想用多个称呼就用半角逗号分隔，
  // 生成时会随机挑一个（避免每次都一样）。
  ownerTitle: '主人',
  // 追加到系统提示词末尾的自定义人设补充（可选）。
  // 例：'你是一只傲娇的猫娘，心事里带点别扭'。留空则不加。
  personaNote: '',
  // ── 记忆读取 ──
  // 读取 emotion-life 的长期记忆（facts / lastUserText / recentEvents /
  // ongoing / daily / people / 好感度），让内心独白有「真实经历」打底。
  // 注意：memory.events 是成人向内容主阵地，**无论此开关如何都不读**。
  // 其余字段读进来前统一过敏感词黑名单，命中即丢弃。
  memoryEnabled: true,
  // ── 触发 ①：主人长时间不说话 ──
  idleTriggerEnabled: true,
  idleHours: 3,              // 静默多久后「可以开始想」；到点不一定发
  idleSendChance: 0.5,       // 攒够之后每轮检查的发出去概率，避免机械准时
  idleMinGapHours: 2,        // 两条内心独白之间的最小间隔
  // ── 触发 ②：主人说了要去干嘛 ──
  awayTriggerEnabled: true,
  awayDelayMin: 25,          // 主人说「我去洗澡」后，隔多久才发「想着你在干嘛」
  awayDelayMax: 70,
  // ── 主动分享生活（「有生活」，会主动讲今天发生的事）──
  // 和内心独白共用「主人长时间不说话」这条时间线：
  // 到点后先掷一次骰子决定这次是「主动开口分享」还是「自己心里想」。
  shareEnabled: true,
  shareChance: 0.5,          // 走「分享日常」的概率，其余走「内心独白」
  shareLifePool: '',         // 自定义「生活素材池」，每行一条；留空用内置池
  // ── 自拍（偶尔发一张自己此刻的照片）──
  selfieEnabled: true,
  selfieChance: 0.35,        // 分享时附带一张自拍的概率
  selfieCooldownHours: 20,   // 两张自拍之间的最小间隔（小时）
  selfieStyleNote: '',       // 追加到自拍画面的风格描述（可选，如 'soft film photography'）
  // 生图接口。全部留空时会自动复用已配置的 zimage-turbo（data/config.json 的 skills 段），
  // 所以只要那个能用，这里什么都不用填。
  selfieApiBase: '',
  selfieApiKey: '',
  selfieModel: '',
  selfieSize: '1024x1024',
  selfieTimeoutMs: 180000,
  // ── 频率与静默 ──
  dailyCap: 8,               // 每天最多几条
  activeStart: 8,            // 活跃时段（本地时间）
  activeEnd: 24,             // 深夜静默：到这个点以后不发
  // ── 生成 ──
  injectToContext: true,     // 把当前内心活动注入回复提示词（双向）
  contextTtlMin: 90,         // 注入的内心活动多久算过期
  temperature: 1.0,
  maxTokens: 320,
  minChars: 12,              // 生成内容过短视为失败
  maxChars: 220,
  // ── 调试 ──
  debug: false
};

let apiRef = null;
let timer = null;
let running = false;

// ─────────────────────────── 配置 ───────────────────────────

function settings() {
  return { ...DEFAULTS, ...(apiRef?.config?.() || {}) };
}

/**
 * 取一个称呼。支持多称呼（半角/全角逗号分隔），随机挑一个。
 * 留空/只有空白 → 返回「你」，保证句子永远通顺。
 */
function ownerTitle() {
  const raw = String(settings().ownerTitle ?? '').trim();
  if (!raw) return '你';
  const list = raw.split(/[,，、\/|]+/).map((s) => s.trim()).filter(Boolean);
  if (!list.length) return '你';
  if (list.length === 1) return list[0];
  return list[Math.floor(Math.random() * list.length)];
}

function log(...a) { if (settings().debug) apiRef?.log?.('[inner-world]', ...a); }

function warn(...a) { apiRef?.warn?.('[inner-world]', ...a); }

function ownerUid() { return String(settings().ownerQQ || '').trim(); }

// ─────────────────────────── 状态持久化 ───────────────────────────
// 单文件即可：这份状态只服务「主人」一个会话，且都是轻量元数据。

const STATE_FILE = path.join(DATA_DIR, 'inner-world', 'state.json');

/** emotion-life 的状态文件（只读，拿 daily / ongoing 当素材用）。
 *  项目约定：每个插件的状态都放在 data/<插件 id>/ 下。 */
const EMOTION_STATE_FILE = path.join(DATA_DIR, 'emotion-life', 'state.json');

function blankState() {
  return {
    // 主人最后一次说话的时间（自增，用来算静默时长）
    lastUserAt: 0,
    // 主人最后一次说话的内容摘要（生成独白时当素材）
    lastUserText: '',
    // 主人交代的去向（如「去上班」），由 after-reply 钩子写入
    away: null,               // { what, at, dueAt, sent }
    // 最近发过的独白，避免重复 + 给 LLM 当上下文
    recent: [],               // [{ text, at, trigger }]
    // 当日计数
    day: '', count: 0,
    lastSendAt: 0,
    // 最近一次发自拍的时间（自拍冷却用）
    lastSelfieAt: 0,
    // 最后一次成功回复的时间（after-reply 钩子维护）
    lastReplyAt: 0,
    // 当前有效的内心活动（用于注入回复提示词）
    current: null             // { text, at, trigger }
  };
}

let state = blankState();

function loadState() {
  try {
    const raw = fs.readFileSync(STATE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    state = { ...blankState(), ...parsed };
    if (!Array.isArray(state.recent)) state.recent = [];
  } catch (e) {
    if (e?.code !== 'ENOENT') warn('状态读取失败，已重置：', e?.message ?? e);
    state = blankState();
  }
}

function persist() {
  try {
    fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
  } catch (e) {
    warn('状态写入失败：', e?.message ?? e);
  }
}

// ─────────────────────────── 时间与静默 ───────────────────────────

function nowMs() { return Date.now(); }

function localHour(ts = nowMs()) {
  const tz = settings().timezone || 'Asia/Shanghai';
  try {
    const s = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hour12: false }).format(new Date(ts));
    return Number(s) % 24;
  } catch { return new Date(ts).getHours(); }
}

function localDay(ts = nowMs()) {
  const tz = settings().timezone || 'Asia/Shanghai';
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ts));
  } catch { return new Date(ts).toISOString().slice(0, 10); }
}

function localClock(ts = nowMs()) {
  const tz = settings().timezone || 'Asia/Shanghai';
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      timeZone: tz, hour12: false, month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit'
    }).format(new Date(ts));
  } catch { return new Date(ts).toLocaleString('zh-CN', { hour12: false }); }
}

/** 星期几（中文）。 */
function localWeekday(ts = nowMs()) {
  const tz = settings().timezone || 'Asia/Shanghai';
  try {
    return new Intl.DateTimeFormat('zh-CN', { timeZone: tz, weekday: 'long' }).format(new Date(ts));
  } catch { return ''; }
}

/** 月/日（中文，如「10月12日」）。 */
function localDate(ts = nowMs()) {
  const tz = settings().timezone || 'Asia/Shanghai';
  try {
    return new Intl.DateTimeFormat('zh-CN', { timeZone: tz, month: 'long', day: 'numeric' }).format(new Date(ts));
  } catch { return ''; }
}

/** 把小时数翻成中文时段词（清晨/上午/中午/下午/傍晚/晚上/深夜）。 */
function periodWord(hour) {
  const h = Number(hour) % 24;
  if (h >= 0 && h < 5) return '深夜';
  if (h >= 5 && h < 8) return '清晨';
  if (h >= 8 && h < 11) return '上午';
  if (h >= 11 && h < 13) return '中午';
  if (h >= 13 && h < 17) return '下午';
  if (h >= 17 && h < 19) return '傍晚';
  if (h >= 19 && h < 23) return '晚上';
  return '深夜';
}

/** 把「几点几分」翻成口语化的说法（九点多 / 九点二十 / 刚过九点）。 */
function spokenHour(ts = nowMs()) {
  const tz = settings().timezone || 'Asia/Shanghai';
  let hh = 0; let mm = 0;
  try {
    const p = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(ts));
    for (const x of p) { if (x.type === 'hour') hh = Number(x.value) % 24; if (x.type === 'minute') mm = Number(x.value); }
  } catch { const d = new Date(ts); hh = d.getHours(); mm = d.getMinutes(); }
  const CN = ['十二', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一'];
  const h12 = hh % 12;             // 0..11，0 代表十二点
  const hWord = CN[h12] || String(h12);
  const nextWord = CN[(h12 + 1) % 12];
  if (mm <= 4) return `${hWord}点`;
  if (mm <= 15) return `刚过${hWord}点`;
  if (mm <= 44) return `${hWord}点多`;
  if (mm < 57) return `快${nextWord}点`;
  return `${hWord}点${mm}分`;
}

/**
 * 现实时间描述 —— 让 bot 真的有「现在几点了、星期几、什么时段」的感觉，
 * 而不是只知道一个 21:42 的数字。
 * 例：「今天是星期日，10月12日，晚上 —— 现在已经九点多了，夜有点深了」
 */
function describeTime(ts = nowMs()) {
  const h = localHour(ts);
  const period = periodWord(h);
  const week = localWeekday(ts);
  const date = localDate(ts);
  const spoken = spokenHour(ts);
  const bits = [];
  bits.push(`现在是${period}`);
  bits.push(`（${week} ${date} ${spoken}）`);
  // 时段感性的补充，让模型有「时间氛围」可写
  const mood =
    period === '深夜' ? '夜很深了，四周很静'
      : period === '清晨' ? '天刚亮，还带着一点凉'
      : period === '上午' ? '上午的光是亮的、不刺眼'
      : period === '中午' ? '中午，日头正当头'
      : period === '下午' ? '下午，一天里最适合发呆的时段'
      : period === '傍晚' ? '天在慢慢暗下来，是黄昏'
      : '晚上，屋里安静下来';
  bits.push(`—— ${mood}`);
  return bits.join('');
}

/** 某事发生在多久之前 → 口语短语（「刚刚」「半小时前」「几小时前」「昨天」）。 */
function describeAgo(ts, now = nowMs()) {
  const diff = now - Number(ts || 0);
  if (!Number.isFinite(diff) || diff < 0) return '';
  const min = diff / 60000;
  if (min < 2) return '刚刚';
  if (min < 60) return `${Math.round(min)} 分钟前`;
  const h = min / 60;
  if (h < 3) return '一个小时前';
  if (h < 12) return `${Math.round(h)} 小时前`;
  if (h < 24) return '十几个小时前';
  const d = h / 24;
  if (d < 2) return '昨天';
  return `${Math.round(d)} 天前`;
}

/** 距上次对话的时长 → 口语感受。 */
function describeSilence(ms) {
  if (!ms || ms < 0) return '';
  const min = ms / 60000;
  if (min < 3) return '刚刚还聊着';
  if (min < 20) return '才聊完没多久';
  if (min < 60) return `隔了大概 ${Math.round(min)} 分钟`;
  const h = min / 60;
  if (h < 3) return `离开有一两个小时了`;
  if (h < 8) return `已经好几个小时没说话了`;
  if (h < 24) return `大半天没说话了`;
  const d = h / 24;
  if (d < 2) return `整整一天没说话了`;
  if (d < 4) return `好几天没说话了`;
  return `很久很久没说话了`;
}

/** 深夜静默：默认 8:00-24:00 之间才发；跨零点窗口按「夜间段」处理。 */
function inActiveWindow(ts = nowMs()) {
  const cfg = settings();
  const start = Math.max(0, Math.min(23, Number(cfg.activeStart ?? 8)));
  const end = Math.max(1, Math.min(24, Number(cfg.activeEnd ?? 24)));
  const h = localHour(ts);
  if (start < end) return h >= start && h < end;
  return h >= start || h < end;
}

function rollDay() {
  const d = localDay();
  if (state.day !== d) { state.day = d; state.count = 0; }
}

function canSendNow(ts = nowMs()) {
  const cfg = settings();
  if (!cfg.enabled) return { ok: false, why: 'disabled' };
  rollDay();
  if (!inActiveWindow(ts)) return { ok: false, why: 'quiet-hours' };
  if (state.count >= Math.max(1, Number(cfg.dailyCap) || 8)) return { ok: false, why: 'daily-cap' };
  const gap = Math.max(0, Number(cfg.idleMinGapHours ?? 2)) * 3600000;
  if (state.lastSendAt && ts - state.lastSendAt < gap) return { ok: false, why: 'min-gap' };
  return { ok: true };
}

// ─────────────────────────── 记忆素材（读 emotion-life 的干净字段）───────────────────────────
//
// 边界说明（重要，别越线）：
//   emotion-life 的 memory.events 是历史事件流，实测 99 条里绝大多数是
//   玩具控制事件（「我刚刚在手机上亲自把跳跳蛋关掉了」…）和露骨对话。
//   **本插件整个不读 events** —— 不是靠过滤，是压根不进这条数据。
//   其余字段（facts / ongoing / daily / summary / lastUserText / people /
//   recentEvents）读进前来之前统一过一遍 SENSITIVE 黑名单，命中即丢弃。
//   这样即便将来 facts 里混进敏感条目，也不会漏进提示词。

/**
 * 敏感内容黑名单。命中即丢弃整条。
 * 这是**硬边界**：内心独白不生成、不转发这类内容。宁可少一条素材。
 */
const SENSITIVE = /(做爱|插入|抽插|射精|射|高潮|肉棒|鸡巴|小穴|穴|乳头|乳夹|骚|淫|脱衣|裸|自慰|玩具|跳蛋|遥控蛋|按摩棒|口交|舔|舔舐|湿了|硬了|发情|调教|捆绑|项圈|口枷|眼罩|绳索|拍板|吮|足枷|丝袜|冰块|蜡|呻吟|子宫|受精|怀孕|灌肠|屁股|打红|淫乱|性|上床|床上|前戏|事后|体感|操控|档位|1\/5|2\/5|3\/5|4\/5|5\/5)/i;

/** 命中黑名单 → true（该条不能用作素材）。 */
function isSensitive(text) {
  return SENSITIVE.test(String(text ?? ''));
}

/** 角色设定/管理员注入文本噪声 —— 这类字段不是「主人的话」，别当初素材。 */
const NOISE = /【角色设定|【引导说明|【已读信息|【未读信息|管理员设置|装载顺序|解释权归属|协议正文/;

function isNoise(text) {
  return NOISE.test(String(text ?? ''));
}

/** 通用清洗：去引用前缀、压空白、截断。 */
function cleanLine(text, max = 60) {
  let t = String(text ?? '').replace(/\s+/g, ' ').trim();
  t = t.replace(/^\[引用[^\]]*\]/, '').trim();     // 去掉 [引用 萝莉妈妈(…)：…] 前缀
  t = t.replace(/^【[^】]*】/, '').trim();
  if (!t) return '';
  return t.length > max ? t.slice(0, max) + '…' : t;
}

/** 该条素材是否可以安全使用：非空 + 非噪声 + 非敏感。 */
function usable(text, max = 60) {
  if (!text) return '';
  const raw = String(text);
  if (isNoise(raw) || isSensitive(raw)) return '';
  const c = cleanLine(raw, max);
  if (!c) return '';
  if (isSensitive(c)) return '';
  return c;
}

/** 读 emotion-life 状态文件里指定会话的原始 state（失败返回 null）。 */
function readEmotionChat(chatKey) {
  try {
    const raw = fs.readFileSync(EMOTION_STATE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed?.chats?.[chatKey] || null;
  } catch { return null; }
}

// ─────────────────────────── 情绪状态（跟 emotion-life 走）───────────────────────────

let emotionRef = null;
let emotionTried = false;

/**
 * 懒加载 emotion-life 的 internals。
 * 用 try/catch 包住：emotion-life 可能被禁用/改名/未安装，
 * 拿不到就退化成「无情绪」，不能因此让内心世界插件崩掉。
 */
async function getEmotion() {
  if (emotionTried) return emotionRef;
  emotionTried = true;
  try {
    const mod = await import('../emotion-life/index.js');
    emotionRef = mod?.internals || null;
    log('已接入 emotion-life internals');
  } catch (e) {
    warn('未能接入 emotion-life（内心独白将缺少情绪依据）：', e?.message ?? e);
    emotionRef = null;
  }
  return emotionRef;
}

const EMOTION_KEYS = ['开心', '难过', '生气', '焦虑', '委屈', '失望', '烦躁', '无聊', '期待', '满足', '安心', '疲惫', '睡意', '饥饿', '精力', '体温'];

/** 取当前情绪快照：数值 + 主导情绪标签 + 记忆素材。取不到返回 null。 */
async function emotionSnapshot(chatKey) {
  const emo = await getEmotion();
  if (!emo) return null;
  try {
    const key = (typeof chatKey === 'string' && chatKey) ? chatKey : `private:${ownerUid()}`;
    const values = typeof emo.publicState === 'function' ? emo.publicState(false, key) : null;
    if (!values || typeof values !== 'object') return null;
    const pick = {};
    for (const k of EMOTION_KEYS) if (values[k] !== undefined) pick[k] = Math.round(Number(values[k]));
    // 主导情绪：挑偏离中位最远的正/负向指标
    let top = null;
    const cands = [
      ['开心', 1], ['满足', 1], ['安心', 1], ['期待', 1],
      ['难过', -1], ['委屈', -1], ['失望', -1], ['生气', -1],
      ['焦虑', -1], ['烦躁', -1], ['无聊', -1]
    ];
    let best = 0;
    for (const [k, sign] of cands) {
      const v = Number(pick[k] ?? values[k] ?? 0);
      const dev = (v - 30) * (v >= 30 ? 1 : 0) + (v < 30 ? 0 : 0);
      if (dev > best) { best = dev; top = { key: k, value: Math.round(v), sign }; }
    }
    // 生理紧迫单独提一下
    const bio = [];
    if (Number(pick['睡意']) >= 70) bio.push('困');
    if (Number(pick['饥饿']) >= 75) bio.push('饿');
    if (Number(pick['疲惫']) >= 70) bio.push('累');

    // ── 记忆素材 ──
    // ⚠️ emotion-life 的 internals **没有导出 ensureState**，所以不走函数，直接读状态文件。
    let daily = null;
    let ongoing = [];
    let facts = [];        // 人物关系/偏好类长期记忆（已过滤）
    let summary = '';      // 记忆摘要（已过滤，很少用到）
    let lastUserText = ''; // 主人最后一句（已过滤）
    let recentEvents = []; // 近期情绪事件（已过滤）
    let people = [];       // 常出现的人（含提及次数）
    let affinity = null;   // { affection, intimacy }
    const memOn = settings().memoryEnabled !== false;
    const chatState = readEmotionChat(key);
    if (chatState && !memOn) {
      // 用户关了记忆读取：只保留 daily（当天状态属于「此刻」不属「记忆」），
      // 记忆类字段一律留空。
      daily = chatState.daily || null;
    } else if (chatState) {
      daily = chatState.daily || null;
      const mem = chatState.memory;
      if (mem && Array.isArray(mem.ongoing)) {
        // 按用户要求原样读取标题（不做语义过滤），但带上时间戳 —— 
        // 否则模型会把几小时前登记的「吃饭了」当成「此刻正在吃饭」。
        ongoing = mem.ongoing
          .filter((x) => x && String(x.title || '').trim())
          .map((x) => ({ title: String(x.title).trim(), at: Number(x.updatedAt || x.startedAt || 0) }))
          .slice(0, 3)
          .map((x) => {
            const ago = x.at ? describeAgo(x.at) : '';
            return ago ? `${x.title}（${ago}提到的）` : x.title;
          });
      }
      if (mem && Array.isArray(mem.facts)) {
        // 取最近的几条，逐条过 sanitizer
        facts = mem.facts
          .slice(-6)
          .map((f) => {
            const c = usable(f?.content || f?.key || '', 50);
            return c ? { at: Number(f?.at || 0), content: c } : null;
          })
          .filter(Boolean)
          .slice(-3);
      }
      if (mem) {
        summary = usable(mem.summary, 120);
        lastUserText = usable(mem.lastUserText, 60);
        if (Array.isArray(mem.people)) {
          people = mem.people
            .filter((p) => p && p.name && !isSensitive(p.name) && !isNoise(p.name))
            .map((p) => ({ name: String(p.name), mentions: Number(p.mentions || 0), lastSeenAt: Number(p.lastSeenAt || 0) }))
            .sort((a, b) => b.mentions - a.mentions)
            .slice(0, 3);
        }
      }
      const conv = chatState.conversation;
      if (conv && Array.isArray(conv.recentEvents)) {
        // ⚠️ 坑：实测 recentEvents 里大量条目是「角色设定注入文本」被误判成
        //    「检测到冲突话题」，且 text 已被上游清空 —— 这类事件没有信息量，
        //    注入进去只会变成「最近发生过的：检测到冲突话题；检测到冲突话题」这种纯噪声。
        //    所以：只保留**带有效 text** 的条目。
        recentEvents = conv.recentEvents
          .filter((e) => e && e.event && String(e.text || '').trim())
          .map((e) => ({ event: String(e.event), text: usable(e.text, 50), at: Number(e.at || 0) }))
          .filter((e) => e.text && !isNoise(e.event))
          .slice(-3);
      }
      // story 里有一套更稳的心情基调值 + 好感度
      const st = chatState.story || {};
      if (st && (st.affection !== undefined || st.emotions)) {
        affinity = { affection: Number(st.affection ?? 0), emotions: st.emotions || null };
      }
    }
    return { values: pick, top, bio, daily, ongoing, facts, summary, lastUserText, recentEvents, people, affinity };
  } catch (e) {
    warn('读取情绪快照失败：', e?.message ?? e);
    return null;
  }
}

/** 把情绪快照压成给 LLM 看的一段中文描述。 */
function describeEmotion(snap) {
  if (!snap) return '（暂时读不到具体数值，请按一种平稳、略微想念的心情来写）';
  const v = snap.values || {};
  const bits = [];
  if (snap.top) {
    const dir = snap.top.sign > 0 ? '偏高' : '偏低';
    bits.push(`最突出的是「${snap.top.key}」${snap.top.value}/100（${dir}）`);
  }
  // ⚠️ 坑：emotion-life 的数值经常自相矛盾（同一时刻「满足99」和「生气78」并存），
  //    把所有 >=65 的项都塞进去会让模型无所适从、写出精神分裂的心事。
  //    所以只取偏离中位最远的前 4 条，且给「同一极性」的让位。
  const scored = Object.entries(v)
    .filter(([k]) => k !== snap.top?.key)
    .map(([k, val]) => {
      const n = Number(val);
      // 正向指标越高越强；负向指标越高越强；正向指标越低也算偏离
      const positive = ['开心', '满足', '安心', '期待'].includes(k);
      const strength = Math.abs(n - 50);
      return { k, n, positive, strength };
    })
    .sort((a, b) => b.strength - a.strength)
    .slice(0, 4)
    .filter((x) => x.strength >= 12);
  if (scored.length) {
    bits.push('其余较明显的：' + scored.map((x) => `${x.k}${x.n}`).join('、'));
  }
  // story 里的基调情绪（如 安心65 / 期待40 / 疲惫25）比 16 项细分更接近「整体心情」
  const se = snap.affinity?.emotions;
  if (se && typeof se === 'object') {
    const seg = Object.entries(se)
      .filter(([, n]) => Number(n) > 0)
      .sort((a, b) => Number(b[1]) - Number(a[1]))
      .slice(0, 2)
      .map(([k, n]) => `${k}${n}`);
    if (seg.length) bits.push('整体基调：' + seg.join('、'));
  }
  if (snap.bio?.length) bits.push('生理上' + snap.bio.join('、'));
  return bits.join('；') || '情绪整体平稳';
}

// ─────────────────────────── 生成内心独白 ───────────────────────────

/**
 * 系统提示词。做成函数是因为「称呼」可配置 —— 每次生成时取当前设置。
 * 称呼支持多个（逗号分隔），每次随机挑一个，避免每次都用同一个词。
 * personaNote 是用户手填的人设补充，优先级低于硬性要求。
 */
function systemPrompt() {
  const title = ownerTitle();
  const persona = String(settings().personaNote ?? '').trim();
  const base = `你是一个有真实内心生活的少女，正在独自待着。

现在你要写下此刻心里在想什么。要求：
1. 用第一人称，像自言自语、心里嘀咕，不是对别人说话。
2. **整段内容必须用一对中文圆括号（）包起来**，括号内就是你的心事本身。不要写「（心里想：…）」这种多余解释。
3. 内容要跟着给定的情绪状态走：情绪低落就写低落的心事，开心就写轻快的心事，累了就写想睡的心事。
4. 【最重要】要具体、有画面感、有细腻的感官细节：
   - 写你**身体**的感觉（指尖有点凉、眼皮发沉、后背靠着椅背、手边那杯水的温度）；
   - 写你**眼前**看到的东西（窗帘的缝、屏幕的光、桌上没收拾的东西、窗外的天色）；
   - 写你**做的一个小动作**（把碎发别到耳后、无意识地转笔、把腿缩进沙发里）；
   - 写**时间**在你身上的流动感（已经坐了很久、天一点点暗下去、又过去了一个小时）。
5. 要有「那一刻的真实感」——不是总结、不是抒情，而是像一个活人在某个具体时刻的一个具体念头。
6. 避免空泛和模板化：不要「我好想你」「希望你一切都好」这种谁都能说的话，
   要写出**只有这个时刻、这个情绪下才会有的**念头。
7. 可以提到正在做的事或刚做完的事（如果给了），但**不要编造没有发生过的现实经历**。
8. 长度 2-4 句话，口语化，可以有停顿、省略号、语气词（嗯、唉、唔、诶）。
9. 心里提到对方时，就用「${title}」这个称呼（不要换成别的词）。
10. 只输出括号里的内容本身，不要任何前缀、后缀、解释或引号。`;
  return persona ? `${base}\n\n补充人设（在不违反上面要求的前提下融入）：${persona}` : base;
}

/** 组装生成用的用户提示词。 */
function buildUserPrompt(trigger, snap, extra = {}) {
  const title = ownerTitle();
  const lines = [];

  // ── 现实时间（真实时间感是「人性化」的地基）──
  lines.push(`【现在的时间】${describeTime()}`);

  // ── 触发背景 ──
  const silentMs = state.lastUserAt ? (nowMs() - state.lastUserAt) : 0;
  const silentFeel = describeSilence(silentMs);
  if (trigger === 'idle') {
    if (silentFeel) lines.push(`${title}${silentFeel}。你一个人待着，心里开始想事情。`);
    else lines.push(`你一个人待着，心里开始想事情。`);
  } else if (trigger === 'away') {
    const what = state.away?.what || extra.what || '离开了';
    lines.push(`${title}刚才跟你说「${what}」，然后就走了，到现在过了大概 ${extra.mins || 0} 分钟。`);
    lines.push(`你有点惦记，想知道${title}现在怎么样了。`);
  }

  // ── 你现在的心情 ──
  lines.push(`【你此刻的状态】${describeEmotion(snap)}`);

  // ── 记忆素材（来自你和${title}的相处）──
  const memLines = [];
  if (snap?.lastUserText) memLines.push(`${title}最后跟你说的是：「${snap.lastUserText}」`);
  if (snap?.facts?.length) {
    for (const f of snap.facts) memLines.push(`你记得的事：${f.content}`);
  }
  if (snap?.recentEvents?.length) {
    const evs = snap.recentEvents.map((e) => e.text || e.event).filter(Boolean).slice(-2);
    if (evs.length) memLines.push(`最近发生过的：${evs.join('；')}`);
  }
  if (snap?.affinity?.affection !== undefined && snap.affinity.affection) {
    const a = snap.affinity.affection;
    const feel = a >= 70 ? '你们的关系很亲近' : a >= 50 ? '你们相处得挺自然' : '你们还不算太熟';
    memLines.push(`你对${title}的好感度：${a}/100（${feel}）`);
  }
  if (memLines.length) {
    lines.push('【你记得的事】');
    for (const m of memLines) lines.push('· ' + m);
  }

  // ── 你手上正在做的事 / 今天的状态 ──
  if (snap?.ongoing?.length) lines.push(`【你手上正在做的事】${snap.ongoing.join('、')}`);
  const dailyBits = [];
  if (snap?.daily?.outfit) dailyBits.push(`穿的：${snap.daily.outfit}`);
  if (Array.isArray(snap?.daily?.meals) && snap.daily.meals.length) dailyBits.push(`吃过的：${snap.daily.meals.slice(-2).join('、')}`);
  if (Array.isArray(snap?.daily?.activities) && snap.daily.activities.length) dailyBits.push(`今天：${snap.daily.activities.slice(-2).join('、')}`);
  if (dailyBits.length) lines.push(`【你今天的日常】${dailyBits.join('；')}`);

  // ── 别重复上次的心事 ──
  if (Array.isArray(state.recent) && state.recent.length) {
    const last = state.recent[state.recent.length - 1];
    lines.push(`【提醒】你上次心里想的是：「${String(last.text).slice(0, 60)}」（这次不要重复同样的意思或句式）`);
  }

  lines.push('现在写下你此刻的心事。');
  return lines.join('\n');
}

/** 调用宿主 LLM 生成一段内心独白。失败返回 null。 */
async function generateMonologue(trigger, snap, extra = {}) {
  const cfg = settings();
  try {
    const resp = await chatCompletion({
      messages: [
        { role: 'system', content: systemPrompt() },
        { role: 'user', content: buildUserPrompt(trigger, snap, extra) }
      ],
      temperature: Number(cfg.temperature) || 1.0,
      maxTokens: Math.max(80, Number(cfg.maxTokens) || 320),
      skillContext: { skillId: 'inner-world', chatKey: `private:${ownerUid()}`, purpose: 'inner-monologue' }
    });
    // chatCompletion 返回 { message: { content, tool_calls }, finishReason, usage, model, raw }
    // ⚠️ 不是 resp.content —— 早期写成 resp.content 会永远拿到 undefined，
    //    表现是「生成结果为空」，查半天查不出原因。
    const msg = resp?.message ?? {};
    let raw = msg.content;
    // 有些模型把正文塞在 content 数组里（多模态格式），拼出来
    if (Array.isArray(raw)) raw = raw.map((p) => (typeof p === 'string' ? p : p?.text || '')).join('');
    raw = String(raw ?? '').trim();
    // 兼容极少数返回 text 字段的端点
    if (!raw) raw = String(resp?.text ?? '').trim();
    if (!raw) { warn('生成结果为空'); return null; }
    const text = normalizeMonologue(raw);
    if (!text) return null;
    if (text.length < Math.max(2, Number(cfg.minChars) || 12)) { warn('生成内容过短，丢弃：', text); return null; }
    return text.slice(0, Math.max(40, Number(cfg.maxChars) || 220));
  } catch (e) {
    warn('生成内心独白失败：', e?.message ?? e);
    return null;
  }
}

/** 归一化：剥掉引号/前缀，确保整段被一对（）包裹。 */
function normalizeMonologue(raw) {
  let t = String(raw || '').trim();
  // 去掉模型爱加的包裹引号或「内心：」之类前缀
  t = t.replace(/^["'「『]+|["'」』]+$/g, '').trim();
  t = t.replace(/^(内心独白|内心|心里想|心声|独白)[:：]\s*/g, '').trim();
  // 去掉可能的多余换行
  t = t.replace(/\s*\n+\s*/g, ' ').trim();
  if (!t) return '';
  // 已经用（）包裹就保持；用了英文括号则换成中文；裸文本则包起来
  if (/^（.*）$/s.test(t)) return t;
  if (/^\(.*\)$/s.test(t)) return `（${t.slice(1, -1)}）`;
  return `（${t}）`;
}

// ─────────────────────── 主动分享生活（「讲今天的事」）───────────────────────
//
// 和「内心独白」的区别：
//   · 独白 = 心里想的，用（）包裹，不直接说出口，只当情绪底色。
//   · 分享 = 主动开口跟主人说话，**不带括号**，是一条真正的聊天消息。
//
// 素材来源分两层，优先级从高到低：
//   ① emotion-life 自动采集的真实日常（daily.activities / meals / outfit / mood、
//      ongoing）。这是「今天真的发生过的事」，必须优先用。
//   ② 内置「生活素材池」——真实记录不够时，用来给 bot 一天里的空白处补上
//      自己的小事（看了什么、吃了什么、出门遇到什么）。这是角色扮演式的
//      生活演绎，**只涉及 bot 自己的独处日常**。
// 硬边界：可以有自己的生活，但**绝不能编造和主人一起经历过的、或主人说过做过的事**。

/** 内置生活素材池：都是「一个人的日常」，不含任何与主人的共同经历。 */
const DEFAULT_LIFE_POOL = [
  '今天试着做了个新菜，手忙脚乱收场',
  '窝着把一整部剧看完了，眼睛都发酸',
  '出门吹了会儿风，脑子清醒了好多',
  '翻出以前的旧东西，愣愣地看了半天',
  '下楼转了一圈，结果什么都没买',
  '把房间收拾了一遍，累得不想动',
  '突然很想吃点甜的，忍住了',
  '在窗边发了很久的呆',
  '洗了头发，头发到现在还没干',
  '本来想看两页书，结果刷手机刷到停不下来',
  '倒腾了半天一个没什么用的小玩意',
  '天有点闷，一直开着窗透气',
  '试着自己煮了杯咖啡，味道还行',
  '把攒了好久的衣服洗了，晾了一排',
  '听到楼下有人吵架，扒着窗户看了会儿热闹',
  '午觉睡过头了，醒来天都暗了'
];

/** 取生活素材池（用户自定义优先，每行一条）。 */
function lifePool() {
  const raw = String(settings().shareLifePool ?? '').trim();
  const custom = raw ? raw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean) : [];
  return custom.length ? custom : DEFAULT_LIFE_POOL;
}

/**
 * 「主动分享」的系统提示词。
 * 和 systemPrompt() 的关键差异：这里是**说出口的话**，不是心事，所以不包括号。
 */
function shareSystemPrompt() {
  const title = ownerTitle();
  const persona = String(settings().personaNote ?? '').trim();
  const base = `你是一个有自己生活的少女，正在跟喜欢的人聊天。

现在你要**主动开口**，跟他分享一件「今天发生的事」。要求：
1. 用第一人称，像发消息一样自然，**直接说话**——不要用括号，不要写旁白或「（心想）」这类动作描写。
2. 要具体、有画面感：发生了什么、在哪、当时什么感觉。小事就够了：吃到/看到/玩到什么、出门遇到的事、宅在家里做的小事、一点小情绪或吐槽。
3. 【极其重要】你**可以有自己的一天**（看剧、煮饭、出门、发呆、和猫玩……），但**绝对不能编造你和他一起做过的事、或他说过/做过的事**。他不在场的部分，才是你可以自由发挥的地方。
   另外，不要给自己安上没设定过的社会身份（上班、开会、见客户、同事……）——除非上面的人设里明确写了。你更可能是在家、或在住处附近过自己的小日子。
4. 语气要像真人：可以带语气词（诶、欸、哈哈、超、居然、跟你说、你知道吗）、短句、省略号。不要写成流水账或总结，要有一点情绪的钩子，让人想接话。
5. 长度 2-4 句。默认发 1 条；如果要分两条，用换行分隔，第一条要能勾住人。
6. 心里提到对方时，就用「${title}」这个称呼。
7. 只输出你要说的话本身，不要任何前缀、括号、引号、解释或标签。`;
  return persona ? `${base}\n\n补充人设（在不违反上面要求的前提下融入）：${persona}` : base;
}

/** 组装「主动分享」用的用户提示词。 */
function buildSharePrompt(snap, extra = {}) {
  const title = ownerTitle();
  const lines = [];

  lines.push(`【现在的时间】${describeTime()}`);
  const silentMs = state.lastUserAt ? (nowMs() - state.lastUserAt) : 0;
  const silentFeel = describeSilence(silentMs);
  if (silentFeel) lines.push(`${title}${silentFeel}，你想主动跟他说点什么。`);

  lines.push(`【你此刻的心情】${describeEmotion(snap)}`);

  // ── 今天真实发生的事（emotion-life 自动采集）──
  const realActs = [];
  const d = snap?.daily || {};
  if (Array.isArray(d.activities)) realActs.push(...d.activities.filter(Boolean));
  if (Array.isArray(d.meals)) {
    // ⚠️ emotion-life 采集的 meals 有噪声（「吃饭了吗」会把「吗」当成食物名），
    //    这里挡掉单字/疑问词残留，避免提示词里冒出「吃了吗」这种怪东西。
    const ms = d.meals.map((m) => String(m).trim())
      .filter((m) => m.length >= 2 && !/[吗呢吧啊？?，,。]$/.test(m));
    if (ms.length) realActs.push(`吃了${ms[ms.length - 1]}`);
  }
  if (d.mood) realActs.push(`心情：${d.mood}`);
  if (d.outfit) realActs.push(`今天穿的是${d.outfit}`);
  if (Array.isArray(snap?.ongoing) && snap.ongoing.length) realActs.push(...snap.ongoing.map((o) => `在${o}`));

  if (realActs.length) {
    lines.push('【你今天真实经历过的】');
    for (const a of realActs.slice(-4)) lines.push('· ' + a);
    lines.push('（上面是真实发生过的，围绕它来说；可以补充细节和感受，但不要另外编造大事件。）');
  }

  // ── 生活素材（真实记录不足时，用来挑一件小事说）──
  if (Array.isArray(extra.lifeSeeds) && extra.lifeSeeds.length) {
    lines.push('【如果你今天没什么特别的，可以从这些小事里挑一件】');
    lines.push('· ' + extra.lifeSeeds.map((s) => `「${s}」`).join('　或　'));
  }

  // ── 别跟上几次重复 ──
  const recentShares = (state.recent || []).filter((r) => r.trigger === 'share').slice(-2);
  if (recentShares.length) {
    lines.push('【别重复】你最近跟他说过的事：'
      + recentShares.map((r) => `「${String(r.text).split('\n')[0].slice(0, 24)}」`).join('、')
      + ' —— 这次换一件说。');
  }

  lines.push('现在，主动跟他分享吧。');
  return lines.join('\n');
}

/**
 * 归一化分享内容：剥掉模型爱加的包裹/括号/前缀。
 * ⚠️ 与 normalizeMonologue 相反 —— 这里**必须去掉**括号，因为分享是说出口的话。
 */
function normalizeShare(raw) {
  let t = String(raw || '').trim();
  t = t.replace(/^["'「『]+|["'」』]+$/g, '').trim();
  t = t.replace(/^(分享|说|我想说|想跟你说|跟你说|于是我说)[:：]\s*/g, '').trim();
  // 去掉最外层括号（中英文都处理），分享不该是内心独白
  t = t.replace(/^[（(]\s*/, '').replace(/\s*[）)]$/, '').trim();
  // 压缩空行，最多保留 2 段
  const parts = t.split(/\n+/).map((s) => s.replace(/^\s*[-·•]\s*/, '').trim()).filter(Boolean).slice(0, 2);
  return parts.join('\n');
}

/** 调 LLM 生成一段「主动分享」。失败返回 null（调用方会退回独白）。 */
async function generateShare(snap, extra = {}) {
  const cfg = settings();
  try {
    const resp = await chatCompletion({
      messages: [
        { role: 'system', content: shareSystemPrompt() },
        { role: 'user', content: buildSharePrompt(snap, extra) }
      ],
      temperature: Number(cfg.temperature) || 1.0,
      maxTokens: Math.max(100, Number(cfg.maxTokens) || 320),
      skillContext: { skillId: 'inner-world', chatKey: `private:${ownerUid()}`, purpose: 'inner-share' }
    });
    const msg = resp?.message ?? {};
    let raw = msg.content;
    if (Array.isArray(raw)) raw = raw.map((p) => (typeof p === 'string' ? p : p?.text || '')).join('');
    raw = String(raw ?? '').trim();
    if (!raw) raw = String(resp?.text ?? '').trim();
    if (!raw) { warn('分享生成结果为空'); return null; }
    const text = normalizeShare(raw);
    if (!text || text.length < Math.max(2, Number(cfg.minChars) || 12)) { warn('分享内容过短，丢弃：', text); return null; }
    // 分享可能是两条，上限放宽（按单条 maxChars 的 2 倍）
    return text.slice(0, Math.max(60, Number(cfg.maxChars) || 220) * 2);
  } catch (e) {
    warn('生成分享失败：', e?.message ?? e);
    return null;
  }
}

// ─────────────────────────── 自拍（发一张此刻的照片）───────────────────────────
//
// 生图通道优先用插件自己的配置；全空时**自动复用 zimage-turbo** 的
// baseUrl/apiKey/model —— 用户既然已经配好那个文生图 skill，这里就不必重复填。
//
// 内容边界（硬编码在 prompt 里，不随配置放宽）：
//   bot 是少女形象，照片一律是**日常、完整着装、生活化**的自拍，
//   不含任何暴露、性感化、性暗示或未成年性化的描写。这段基线写死在代码里。

const SELFIE_DIR = path.join(DATA_DIR, 'inner-world', 'selfies');

/** 解析生图接口配置：自己的配置优先，缺项回退到 zimage-turbo。 */
function resolveSelfieApi() {
  const cfg = settings();
  let base = String(cfg.selfieApiBase || '').trim().replace(/\/+$/, '');
  let key = String(cfg.selfieApiKey || '').trim();
  let model = String(cfg.selfieModel || '').trim();
  let size = String(cfg.selfieSize || '').trim() || '1024x1024';
  if (!base || !key || !model) {
    try {
      const c = getConfig();
      const z = (c && c.skills && c.skills['zimage-turbo']) || {};
      if (!base) base = String(z.baseUrl || '').trim().replace(/\/+$/, '');
      if (!key) key = String(z.apiKey || '').trim();
      if (!model) model = String(z.model || '').trim();
      if (!size || size === '1024x1024') size = String(z.size || size).trim() || size;
    } catch { /* 拿不到就用兜底 */ }
  }
  if (!base) base = 'https://api.openai.com/v1';
  if (!model) model = 'gpt-image-1';
  return { base, key, model, size };
}

/** 按当前时段/穿搭/在做的事，拼英文画面描述。 */
function buildSelfiePrompt(snap, sceneText = '') {
  const period = periodWord(localHour());
  const outfit = String(snap?.daily?.outfit || '').trim();
  const acts = Array.isArray(snap?.daily?.activities) ? snap.daily.activities.filter(Boolean) : '';
  const act = acts && acts.length ? String(acts[acts.length - 1]) : '';
  const place = ({
    凌晨: 'in her bedroom late at night, dim warm lamp light',
    早上: 'by the window in the early morning, soft daylight',
    上午: 'in her room in the morning, natural daylight',
    中午: 'at home around noon, casual living room',
    下午: 'lounging on the sofa in the afternoon, soft window light',
    傍晚: 'near the window at dusk, warm orange light',
    晚上: 'in her room in the evening, cozy warm lamp light'
  })[period] || 'in her room, soft indoor light';
  // ⚠️ 安全基线：完整着装 + 日常 + 不性感化。写死，不让配置覆盖。
  const SAFETY = 'fully dressed in modest everyday casual clothing, wholesome slice-of-life moment, natural relaxed friendly expression, no revealing or low-cut clothing, no suggestive or sexualized pose, no glamour styling';
  const outfitPart = outfit ? `wearing ${outfit}` : 'in comfortable casual home clothes';
  const actPart = act ? `, she was just ${act}` : '';
  const style = String(settings().selfieStyleNote || '').trim();
  const stylePart = style ? `, ${style}` : ', realistic amateur smartphone photo, slight natural grain';
  const scene = sceneText
    ? ` Scene context (the photo must match this exact moment): ${String(sceneText).replace(/\n+/g, ' ').slice(0, 120)}`
    : '';
  return `A first-person smartphone selfie photo of a young adult Chinese woman in her early twenties, long dark hair, authentic social-media framing, arm extended toward the camera. ${place}${actPart}. ${outfitPart}. ${SAFETY}${stylePart}.${scene}`;
}

/** 走生图接口生成一张自拍，落盘后返回本地路径。 */
async function generateSelfieViaApi(snap, sceneText, api) {
  const cfg = settings();
  const prompt = buildSelfiePrompt(snap, sceneText);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(10000, Number(cfg.selfieTimeoutMs) || 180000));
  let res;
  try {
    res = await fetch(`${api.base}/images/generations`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${api.key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: api.model, prompt, n: 1, size: api.size }),
      signal: controller.signal
    });
  } finally { clearTimeout(timer); }
  const bodyText = await res.text().catch(() => '');
  let payload;
  try { payload = bodyText ? JSON.parse(bodyText) : {}; } catch { payload = { raw: bodyText }; }
  if (!res.ok) {
    const msg = String(payload?.error?.message || payload?.message || bodyText).slice(0, 160);
    throw new Error(`生图接口 HTTP ${res.status}：${msg}`);
  }
  const first = Array.isArray(payload?.data) ? payload.data[0] : payload?.data;
  if (!first) throw new Error('生图接口没有返回图片数据');
  let buffer = null;
  let mime = 'image/png';
  if (first.b64_json) {
    buffer = Buffer.from(String(first.b64_json), 'base64');
  } else {
    const u = String(first.url || first.image_url || first.image || '');
    if (!u) throw new Error('生图接口未返回可用图片');
    const r2 = await fetch(u, { signal: AbortSignal.timeout(60000) });
    if (!r2.ok) throw new Error(`图片下载失败 HTTP ${r2.status}`);
    mime = String(r2.headers.get('content-type') || mime).split(';')[0];
    buffer = Buffer.from(await r2.arrayBuffer());
  }
  if (!buffer || buffer.length < 1000) throw new Error('生成的图片数据为空');
  fs.mkdirSync(SELFIE_DIR, { recursive: true });
  const ext = /jpe?g/i.test(mime) ? '.jpg' : '.png';
  const file = path.join(SELFIE_DIR, `selfie-${Date.now()}-${process.pid}${ext}`);
  fs.writeFileSync(file, buffer);
  pruneSelfies();
  return { file, prompt };
}

/**
 * 自拍总入口。
 * 优先级：配置里有可用的生图 key → 动态生成「此刻」的照片（最真实）；
 * 没有 key、或动态生成失败 → 退回预生成素材库，按当前时段挑一张。
 * 两条路都走不通才抛错，调用方会降级为「只发文字」。
 */
async function generateSelfieImage(snap, sceneText = '') {
  const api = resolveSelfieApi();
  if (api.key) {
    try {
      return await generateSelfieViaApi(snap, sceneText, api);
    } catch (e) {
      warn('动态生图失败，改用素材库：', e?.message ?? e);
    }
  } else {
    log('未配置生图 key，改用素材库');
  }
  const lib = pickLibrarySelfie(snap);
  if (lib) return { file: lib, prompt: '(素材库)' };
  throw new Error('生图接口不可用，且素材库为空');
}

/**
 * 没有可用的生图 key（或生图失败）时，从**预生成素材库**里挑一张。
 * 素材库放在 data/inner-world/selfie-library/，文件名以英文时段开头：
 *   morning-* / noon-* / afternoon-* / dusk-* / night-* / outdoor-*
 * 挑选逻辑：优先取与当前时段同名的图；没有就全量随机。
 * 这样即使一个生图接口都没配，bot 也能按情境发出「此刻的自己」。
 */
const SELFIE_LIB_DIR = path.join(DATA_DIR, 'inner-world', 'selfie-library');
const PERIOD_EN = { 凌晨: 'night', 早上: 'morning', 上午: 'morning', 中午: 'noon', 下午: 'afternoon', 傍晚: 'dusk', 晚上: 'night' };

function pickLibrarySelfie(snap) {
  try {
    if (!fs.existsSync(SELFIE_LIB_DIR)) return null;
    const files = fs.readdirSync(SELFIE_LIB_DIR).filter((f) => /\.(png|jpe?g|webp)$/i.test(f));
    if (!files.length) return null;
    const tag = PERIOD_EN[periodWord(localHour())] || '';
    const same = tag ? files.filter((f) => f.toLowerCase().startsWith(tag)) : [];
    const pool = (same.length ? same : files).slice().sort();
    // 尽量别连着发同一张：跟最近发过的 [自拍] 记录无关（素材库无路径），用文件大小当弱指纹即可
    const pick = pool[Math.floor(Math.random() * pool.length)];
    return path.join(SELFIE_LIB_DIR, pick);
  } catch { return null; }
}

/** 只保留最近 20 张自拍，避免目录无限膨胀。 */
function pruneSelfies() {
  try {
    const files = fs.readdirSync(SELFIE_DIR)
      .filter((f) => /^selfie-.*\.(png|jpe?g)$/i.test(f))
      .map((f) => {
        let t = 0;
        try { t = fs.statSync(path.join(SELFIE_DIR, f)).mtimeMs; } catch { /* ignore */ }
        return { f, t };
      })
      .sort((a, b) => b.t - a.t);
    for (const { f } of files.slice(20)) {
      try { fs.unlinkSync(path.join(SELFIE_DIR, f)); } catch { /* ignore */ }
    }
  } catch { /* 目录还不存在等，忽略 */ }
}

// ─────────────────────────── 发送 ───────────────────────────

/**
 * 主动私聊发送。
 * 有 ctx.sender 就用它（宿主真实 SendQueue，自带限频/去重/间隔）；
 * 否则退回 OneBot v11 HTTP（插件的定时器场景没有钩子 ctx，只能走这条路）。
 */
/** 走 OneBot v11 HTTP 调一次接口。返回解析后的 JSON，失败抛错。 */
async function onebotHttp(apiPath, body, timeoutMs = 15000) {
  const cfg = getConfig();
  const httpUrl = String(cfg?.snowluma?.httpUrl || 'http://127.0.0.1:3000').replace(/\/+$/, '');
  const token = String(cfg?.snowluma?.httpAccessToken || cfg?.snowluma?.accessToken || '').trim();
  const res = await fetch(`${httpUrl}${apiPath}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {})
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json().catch(() => null);
  if (data && data.status === 'failed') throw new Error(data.message || data.wording || 'OneBot failed');
  return data;
}

/**
 * 主动私聊发送（文本，支持一次多条）。
 * 有 ctx.sender 就用它（宿主真实 SendQueue，自带限频/去重/间隔）；
 * 否则退回 OneBot v11 HTTP（插件的定时器场景没有钩子 ctx，只能走这条路）。
 *
 * @param {string|string[]} input 单条文本，或文本数组（彼此作为独立气泡发出）
 */
async function sendToOwner(input, ctx = null) {
  const owner = ownerUid();
  if (!owner) { warn('ownerQQ 未配置，无法发送'); return false; }
  const chatKey = `private:${owner}`;
  const texts = (Array.isArray(input) ? input : [input])
    .map((t) => String(t ?? '').trim()).filter(Boolean);
  if (!texts.length) return false;
  if (ctx?.sender?.sendTextBatch) {
    try {
      await ctx.sender.sendTextBatch(chatKey, texts);
      return true;
    } catch (e) {
      warn('sender 发送失败，尝试 HTTP 兜底：', e?.message ?? e);
    }
  }
  try {
    await onebotHttp('/send_private_msg', {
      user_id: Number(owner),
      message: texts.map((t) => ({ type: 'text', data: { text: t } }))
    });
    return true;
  } catch (e) {
    warn('HTTP 发送失败：', e?.message ?? e);
    return false;
  }
}

/**
 * 私聊发一张图片。
 * 定时器场景没有 ctx.sender，只能走 OneBot HTTP；先试 file:// 本地路径
 * （协议端自己读盘，请求体只有几十字节），失败再退 base64 内联。
 * 协议端（NapCat）与宿主同机、同 ubuntu 用户，所以本地路径这条通常能成。
 */
async function sendImageToOwner(file) {
  const owner = ownerUid();
  if (!owner) { warn('ownerQQ 未配置，无法发图'); return false; }
  if (!file || !fs.existsSync(file)) { warn('图片文件不存在：', file); return false; }
  const refs = [`file://${file}`];
  try { refs.push(`base64://${fs.readFileSync(file).toString('base64')}`); } catch { /* ignore */ }
  for (const fileRef of refs) {
    try {
      await onebotHttp('/send_private_msg', {
        user_id: Number(owner),
        message: [{ type: 'image', data: { file: fileRef } }]
      }, 30000);
      return true;
    } catch (e) {
      warn(`发图失败（${String(fileRef).slice(0, 10)}…）：`, e?.message ?? e);
    }
  }
  return false;
}

/** 记一次成功发送，更新状态与当日计数。text 可为数组（多条合并存一条记录）。 */
function commitSend(text, trigger) {
  const ts = nowMs();
  const flat = Array.isArray(text) ? text.join('\n') : String(text ?? '');
  rollDay();
  state.count += 1;
  state.lastSendAt = ts;
  state.current = { text: flat, at: ts, trigger };
  state.recent = [...state.recent, { text: flat, at: ts, trigger }].slice(-12);
  if (trigger === 'away') state.away = null;
  persist();
  log(`已发送（${trigger}）：`, flat);
}

// ─────────────────────────── 触发 ①：长时间无消息 ───────────────────────────

async function tickIdle() {
  const cfg = settings();
  if (!cfg.idleTriggerEnabled) return;
  if (!state.lastUserAt) return;
  const silentH = (nowMs() - state.lastUserAt) / 3600000;
  if (silentH < Math.max(0.5, Number(cfg.idleHours) || 3)) return;
  const gate = canSendNow();
  if (!gate.ok) { log('idle 被挡：', gate.why); return; }
  if (Math.random() > Math.min(1, Math.max(0, Number(cfg.idleSendChance ?? 0.5)))) { log('idle 随机跳过'); return; }
  const snap = await emotionSnapshot();

  // 分流：这次是「主动开口分享今天的事」，还是「自己心里想事情」。
  // 分享失败（生成空/发送失败）会自动退回独白，不会白白浪费一次机会。
  const wantShare = cfg.shareEnabled && Math.random() < Math.min(1, Math.max(0, Number(cfg.shareChance ?? 0.5)));
  if (wantShare && await tickShare(snap)) return;

  const text = await generateMonologue('idle', snap);
  if (!text) return;
  if (await sendToOwner(text)) commitSend(text, 'idle');
}

/**
 * 主动分享：讲一件「今天发生的事」，偶尔附一张自拍。
 * 返回 true 表示这次已经发出去了（调用方不必再退回独白）。
 */
async function tickShare(snap) {
  const cfg = settings();
  const seeds = lifePool().slice().sort(() => Math.random() - 0.5).slice(0, 2);
  const text = await generateShare(snap, { lifeSeeds: seeds });
  if (!text) return false;

  // 决定要不要配一张此刻的自拍（受冷却与概率双重约束）
  let selfieFile = null;
  const coolOk = cfg.selfieEnabled
    && (nowMs() - Number(state.lastSelfieAt || 0)) >= Math.max(1, Number(cfg.selfieCooldownHours) || 20) * 3600000;
  if (coolOk && Math.random() < Math.min(1, Math.max(0, Number(cfg.selfieChance ?? 0.35)))) {
    try {
      const { file } = await generateSelfieImage(snap, text);
      selfieFile = file;
    } catch (e) {
      warn('自拍生成失败，改为只发文字：', e?.message ?? e);
    }
  }

  const parts = text.split('\n').map((s) => s.trim()).filter(Boolean);
  if (!(await sendToOwner(parts))) return false;
  commitSend(text, 'share');

  if (selfieFile) {
    const okImg = await sendImageToOwner(selfieFile);
    if (okImg) {
      state.lastSelfieAt = nowMs();
      state.recent = [...state.recent, { text: '[自拍]', at: nowMs(), trigger: 'selfie' }].slice(-12);
      persist();
      log('已发一张自拍');
    }
  }
  return true;
}

// ─────────────────────────── 触发 ②：主人交代了去向 ───────────────────────────

/** 从主人那句话里识别「我要去干嘛」。识别不到返回 null。 */
function parseAway(text) {
  const t = String(text || '').trim();
  if (!t || t.length > 80) return null;
  // 必须真的表达了「要离开/去做某事」的意图，才认。
  // ⚠️ 坑：早期版本把 (?:我|咱)?(?:先|要|得|去|回|准备)? 全写成可选，
  //    结果「我喜欢吃饭」里的「吃饭」被误判成去向。这里强制要求：
  //    ① 句首有主语「我/咱」② 且带「去/回/要/得/准备/马上/这就」这类动向词。
  //    没有主语时，允许「出门啦」「加班去了」这类省略主语的短句，但同样要有动向词。
  const subject = /^(?:我|咱)\s*/.test(t);
  const motion = /(?:先|要|得|去|回|准备|马上|这就|该)/;
  // 完整匹配：让正则锚定到句尾，避免「我去吃饭的路上想起你」这种被误当去向。
  // ⚠️ 但真人交代去向时经常带尾巴（「我洗澡去了，你等我一下」），
  //    所以尾部允许「，/。/空格 + 短句」这种附加成分，只要不长（整句 ≤ 80 字已在上面卡住）。
  const ACT = '上班|下班|吃饭|吃个饭|吃点东西|吃东西|睡觉|睡了|睡|洗澡|洗个澡|洗漱|出门|出去|忙|开会|上课|工作|健身|跑步|运动|遛狗|买菜|做饭|写作业|加班|打游戏|看剧|看电影|看医生|去医院|接人|送人|赶车|坐车|开车|回家|出差|旅行|旅游|散个步|散步';
  // 收尾：语气词 + 可选的附加短句（「你等我一下」「晚点找你」「不聊了」…）
  const TAIL = '(?:了|去了|一下|一会儿|一会|啦|咯|哈|呢|啊|哦|先|~|～|!|！|。|\\.)*'
    + '(?:[，,、\\s]+[^，,。！？!?]{1,20})*'
    + '(?:[。！!?？~～]*)$';
  const ACT_HEAD = `^(?:我|咱)\\s*(?:先|要|得|去|回|准备|马上|这就|该)?\\s*(?:去|回)?\\s*(${ACT})${TAIL}`;
  const HEADLESS = `^(?:先|要|得|去|回|准备|马上|这就|该)\\s*(?:去|回)?\\s*(${ACT})${TAIL}`;

  const m = t.match(new RegExp(ACT_HEAD));
  if (m) return `我去${m[1]}`;

  // 省略主语的口语短句。分两种：
  //   a) 带动向词：「去忙了」「出门啦」
  //   b) 光杆动作 + 「去了/啦/了/咯」：「加班去了」「开会去了」「睡觉了」「洗澡去」
  //      —— 这类没有动向词，但「动作+去了」本身就是明确的离开信号，必须认。
  //      光杆「吃饭」/「吃饭了吗」不认（有疑问词或没有收尾语气词时排除）。
  if (!subject) {
    const m2 = t.match(new RegExp(HEADLESS));
    if (m2) return `我去${m2[1]}`;
    // 光杆动作 + 明确的离开语气词（注意「去了」要整体吃，避免匹配到「去」本身）
    // 同样允许尾巴：「出门啦，拜拜」「睡觉了，晚安」
    // 注意要排除「吃完饭了」这类完成态：仅当动作本身就是「离开类」时才认。
    const LEAVE_ONLY = '出门|出去|上班|下班|加班|开会|上课|睡觉|睡了|睡|洗澡|洗个澡|洗漱|上班|上课|回家|出差|旅行|旅游|散步|遛狗';
    const m3 = t.match(new RegExp(`^(${ACT})\\s*(?:(?:去|回)?了|去|吧|啦|咯|哈)(?:[，,、\\s]+[^，,。！？!?]{1,20})*(?:[。！!?？~～]*)$`));
    if (m3 && !/[？?吗呢]$/.test(t) && new RegExp(`^(?:${LEAVE_ONLY})$`).test(m3[1])) return `我去${m3[1]}`;
    // 非离开类动作（吃饭/买菜/做饭）光杆 + 了 → 视为「做完了」，不认
    if (m3) return null;
  }
  return null;
}

function scheduleAway(what) {
  const cfg = settings();
  const minMin = Math.max(1, Number(cfg.awayDelayMin) || 25);
  const maxMin = Math.max(minMin, Number(cfg.awayDelayMax) || 70);
  const delay = (minMin + Math.random() * (maxMin - minMin)) * 60000;
  state.away = { what, at: nowMs(), dueAt: nowMs() + delay, sent: false };
  persist();
  log(`已登记去向「${what}」，将于 ${(delay / 60000).toFixed(0)} 分钟后触发`);
}

async function tickAway() {
  const cfg = settings();
  if (!cfg.awayTriggerEnabled) return;
  const away = state.away;
  if (!away || away.sent) return;
  if (nowMs() < Number(away.dueAt || 0)) return;
  // 主人已经回来了/又说话了 → 不再追问
  if (state.lastUserAt && state.lastUserAt > Number(away.at)) { state.away = null; persist(); return; }
  const gate = canSendNow();
  if (!gate.ok) {
    // 静默时段/超上限：直接放弃这条，避免凌晨补发
    state.away = null; persist();
    log('away 被挡，放弃：', gate.why);
    return;
  }
  const mins = Math.round((nowMs() - Number(away.at || nowMs())) / 60000);
  const snap = await emotionSnapshot();
  const text = await generateMonologue('away', snap, { what: away.what, mins });
  if (!text) { state.away = null; persist(); return; }
  if (await sendToOwner(text)) commitSend(text, 'away');
  else { state.away = null; persist(); }
}

// ─────────────────────────── 定时轮询 ───────────────────────────

async function tick() {
  if (running) return;
  running = true;
  try {
    await tickAway();
    await tickIdle();
  } catch (e) {
    warn('tick 异常：', e?.stack ?? e?.message ?? e);
  } finally {
    running = false;
  }
}

// ─────────────────────────── 生命周期 ───────────────────────────

export async function activate() {
  if (timer) return;
  try { loadState(); } catch { state = blankState(); }
  const everyMs = 5 * 60 * 1000;   // 每 5 分钟看一眼，够用且不吵
  timer = setInterval(() => { tick().catch(() => {}); }, everyMs);
  if (timer.unref) timer.unref();
  log('已激活，轮询间隔 5 分钟');
  // 启动后先探一次情绪通道，把错误提前暴露在日志里
  getEmotion().catch(() => {});
}

export function deactivate() {
  if (timer) { clearInterval(timer); timer = null; }
  running = false;
  log('已停用');
}

export function setup(api) {
  apiRef = api;
  loadState();
  log('setup 完成');
}

// ─────────────────────────── 钩子 ───────────────────────────

export const hooks = {
  /**
   * before-context：主人每轮开口时，记下时间与最后一句话，
   * 顺便识别「我要去干嘛」。这是「谁在跟 bot 说话」的唯一可靠入口。
   */
  async 'before-context'(ctx = {}) {
    try {
      const cfg = settings();
      if (!cfg.enabled) return;
      const owner = ownerUid();
      if (!owner) return;
      const kind = String(ctx.kind || '');
      if (kind !== 'private') return;
      // 判断「这是不是主人的私聊」——用 chatKey 比对最稳（与 emotion-life 的 isOwnerChat 同法）。
      // 注意：ctx 里的发言人在私聊是 ctx.userId；triggerEntries 里是 senderId，两者别混。
      const chatKey = String(ctx.chatKey || ctx.session?.chatKey || (ctx.userId ? `private:${ctx.userId}` : ''));
      if (chatKey !== `private:${owner}`) return;
      const entries = Array.isArray(ctx.triggerEntries) ? ctx.triggerEntries : [];
      const mine = entries.filter((e) => !e?.self && String(e?.senderId ?? e?.userId ?? '') === owner);
      if (!mine.length) return;
      const last = mine[mine.length - 1];
      const text = String(last?.text ?? last?.rawText ?? '').trim();
      if (!text) return;

      state.lastUserAt = nowMs();
      state.lastUserText = text;
      // 主人说话了，之前挂着的「追问」作废
      if (state.away && !state.away.sent) state.away = null;

      const awayWhat = parseAway(text);
      if (awayWhat) scheduleAway(awayWhat);
      else persist();

      log('记录主人开口：', text.slice(0, 40));
    } catch (e) {
      warn('before-context 异常：', e?.message ?? e);
    }
  },

  /**
   * before-llm-messages：把「此刻的内心活动」注入提示词，
   * 让 bot 正常回复时自然带上这层心理背景（双向的第一向）。
   */
  async 'before-llm-messages'(ctx = {}) {
    try {
      const cfg = settings();
      if (!cfg.enabled || !cfg.injectToContext) return;
      if (String(ctx.kind || '') !== 'private') return;
      // 私聊会话里唯一的外部发言人就是主人，不必再比对 senderId
      // （before-llm-messages 的 ctx 不带 senderId，硬比会永远不成立）
      if (!Array.isArray(ctx.messages)) return;
      const cur = state.current;
      if (!cur?.text) return;
      const ttl = Math.max(5, Number(cfg.contextTtlMin) || 90) * 60000;
      if (nowMs() - Number(cur.at || 0) > ttl) return;
      const sys = ctx.messages.find((m) => m?.role === 'system');
      if (!sys || typeof sys.content !== 'string') return;
      // ⚠️ 措辞很关键：早期写「与上面的内心活动保持一致」，模型会理解成
      //    「我要把心里想的表达出来」，于是把独白内容又用嘴讲一遍 ——
      //    表现出来就是「一句话说两遍」。必须明确：这是心里的背景，禁止复述。
      const block = `\n\n【你的内心活动｜这只是心里的背景，不是你要说的话】\n`
        + `【当下现实时间】${describeTime()}\n`
        + `${cur.text}\n`
        + `（上面是你**心里想的**，绝对不能直接说出来：不要复述它的句子、不要搬用它的意象、`
        + `不要把它的意思再用嘴讲一遍。它只用来决定你此刻的情绪底色和语气松紧；`
        + `你要回应的是对方刚说的话，而不是把心事念出来。`
        + `心里提到对方时用「${ownerTitle()}」称呼。）`;
      if (!sys.content.includes('【你的内心活动')) sys.content += block;
    } catch (e) {
      warn('before-llm-messages 异常：', e?.message ?? e);
    }
  },

  /**
   * after-reply：给「主人说完话」补一道保险 —— 有些路径不经过 before-context，
   * 这里以 ctx.sender 存在为由，也能顺手把时间戳刷新。
   */
  async 'after-reply'(ctx = {}) {
    try {
      if (String(ctx.kind || '') !== 'private') return;
      // 同 before-llm-messages：私聊的外部发言人必然是主人
      if (ctx.status === 'done') state.lastReplyAt = nowMs();
      persist();
    } catch (e) {
      warn('after-reply 异常：', e?.message ?? e);
    }
  }
};

// ─────────────────────────── 对外工具（手动触发/查询）───────────────────────────

export function register(api) {
  apiRef = api;

  api.registerTool({
    id: 'inner-world-status',
    description: '查看内心世界插件当前状态：是否启用、主人静默时长、今日已发条数、最近几条内心活动。',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    async run() {
      rollDay();
      const silentH = state.lastUserAt ? (nowMs() - state.lastUserAt) / 3600000 : 0;
      const lines = [
        '【内心世界状态】',
        `启用：${settings().enabled ? '是' : '否'}`,
        `主人静默：${silentH.toFixed(1)} 小时`,
        `今日已发：${state.count}/${settings().dailyCap}`,
        `当前内心活动：${state.current?.text || '（无）'}`,
        `待触发去向：${state.away && !state.away.sent ? `${state.away.what}（${new Date(state.away.dueAt).toLocaleTimeString('zh-CN', { hour12: false })}）` : '（无）'}`
      ];
      if (state.recent.length) {
        lines.push('最近记录：');
        for (const r of state.recent.slice(-5)) lines.push(`· [${localClock(r.at)}] ${r.text}`);
      }
      return lines.join('\n');
    }
  });

  api.registerTool({
    id: 'inner-world-now',
    description: '立刻生成并发送一条内心独白给主人（跳过时间与静默限制，但仍受每日上限约束）。用于调试或主动发起。',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    async run() {
      const snap = await emotionSnapshot();
      const text = await generateMonologue('idle', snap);
      if (!text) return '生成失败，请查看日志。';
      const ok = await sendToOwner(text);
      if (ok) { commitSend(text, 'manual'); return `已发送：${text}`; }
      return `生成成功但发送失败：${text}（请检查 OneBot 连接与 ownerQQ 配置）`;
    }
  });
}

// ─────────────────────────── 内部函数外露（调试/测试用）───────────────────────────
// 与 emotion-life 的 internals 同思路：把纯函数和状态访问器露出来，
// 方便写离线单测（否则模块私有函数只能靠 e2e 才能验到）。
export const internals = {
  DEFAULTS, settings, blankState, loadState, persist,
  localHour, localDay, localClock, localWeekday, localDate,
  periodWord, spokenHour, describeTime, describeSilence, describeAgo,
  inActiveWindow, canSendNow, rollDay,
  isSensitive, isNoise, cleanLine, usable, readEmotionChat,
  parseAway, normalizeMonologue, describeEmotion, buildUserPrompt, systemPrompt,
  ownerTitle, emotionSnapshot, generateMonologue, sendToOwner,
  // ── 主动分享生活 ──
  DEFAULT_LIFE_POOL, lifePool, shareSystemPrompt, buildSharePrompt, normalizeShare, generateShare,
  // ── 自拍 ──
  SELFIE_DIR, SELFIE_LIB_DIR, pickLibrarySelfie, PERIOD_EN,
  resolveSelfieApi, buildSelfiePrompt, generateSelfieImage, generateSelfieViaApi, pruneSelfies, sendImageToOwner,
  // ── 定时器内部（测试用）──
  tickShare, tickIdle, onebotHttp,
  getEmotion, EMOTION_STATE_FILE, STATE_FILE,
  getState: () => state, setState: (s) => { state = s; }
};

// ─────────────────────────── 历史坑（不要重蹈）───────────────────────────
// 1. apiRef.sender **不存在**。createSkillApi 只暴露
//    registerTool/config/isSkillActive/capability/hasCapability/log/warn/error/fetch/utils。
//    想要主动发送：定时器里走 OneBot HTTP；钩子里可以用 ctx.sender（宿主真实 SendQueue）。
// 2. 插件不能自己调 LLM —— 但可以 import 宿主 src/llm.js（同进程 await import）。
//    别去 registerTool 让主模型代写，那样会把内心独白混进正常回复上下文，污染对话。
// 3. 情绪读取要用 try/catch 兜住：emotion-life 被禁用时不能连累本插件。
// 4. 深夜静默必须在**发送前**判断，而不是生成后 —— 别在凌晨生成一堆无处安放的心事。
