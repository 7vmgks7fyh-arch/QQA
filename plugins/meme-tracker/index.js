// 梗候选追踪 v2（确定性型 / plugins/）
//
// ── 与 v1 的两处关键变化（按需求改）──────────────────────────────────────
// ① 长文也算梗：maxLen 默认 0 = 不限制。整段复制粘贴的话被反复刷，同样计入统计
//    （只保留 4000 字符的硬上限，防止把整篇文章塞进统计文件）。
// ② 确认搬到了插件编辑界面：梗不再存在插件自己的 JSON 里，而是**直接落在本插件的
//    设置字段上**（slot1..slot6，每张卡 = 写法 / 备注 / 攻击性程度 / 状态）。
//    这样你在控制台「插件」页签打开它就能手动确认、改写内容与备注、标注攻击性；
//    全程不需要在群里跟机器人对话确认。
//    写入用的是核心自己的 setSkillConfig()（与设置页保存走同一条路径），不碰数据文件。
//
// ── 为什么放 plugins/ 而不是 skills/ ─────────────────────────────────────
// 需求是"每条消息都要看、满足条件必然记录"。这是规则能写死的确定性活：
//   · plugins/ 的钩子由核心在固定时机调用 —— 不经过模型、模型想忽略也忽略不掉；
//   · skills/ 的工具由模型自己决定用不用 —— 统计这种活会漏。
// "写备注 / 判攻击性"才交给模型（registerTool），两型能力等价，放这里是选对语义。
//
// ── 数据流 ────────────────────────────────────────────────────────────────
//   ① before-context：从消息存档 ctx.store 增量读新消息（含没触发机器人的那些）
//      → 归一化计数 → 聚类（谐音/错别字算同一簇）→ 够格的自动占一张空白梗卡
//   ② before-llm-messages：把够格但备注还糙的候选放到模型眼前，让它用 record 工具
//      写好备注与攻击性程度（有冷却与条数上限，省 token）
//   ③ 你在插件页改卡：改写法/备注、把状态改成「已确认」或「忽略」→ 完成确认，
//      没有任何一步需要机器人在群里问你
//
// 计数与聚类全是本地字符串运算，不调模型、不花钱。

import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../../src/config.js';
import { setSkillConfig } from '../../src/skills/config.js';
import * as promptCore from '../../src/prompt.js';

const SKILL_ID = 'meme-tracker';
/** 梗卡数量（与 plugin.json 的 slotN_* 字段一一对应）。 */
const SLOTS = 6;
const LEVELS = ['轻', '中', '重'];
/**
 * 状态（工作台与正式库共用一套词）：
 *   待确认 —— 只在工作台：等你过目，还没进正式库
 *   已确认 —— 进正式库；按全局「梗怎么进提示词」生效（命中才注入 / 每轮都注入）
 *   常驻   —— 进正式库，且**无论全局模式如何都一直带在提示词里**
 *   忽略   —— 进正式库但永不注入（保留记录，避免同一条被反复当候选提出来）
 * 在**工作台**里把状态改成后三者，就会触发"归档进正式库并释放这一条"。
 */
const STATUSES = ['待确认', '已确认', '常驻', '忽略'];
/** 长文的硬上限：maxLen=0（不限制）时仍然拦住"整篇文章"级别的文本。 */
const ABS_MAX_LEN = 4000;
/** 写进卡片/样例时的展示截断长度。 */
const SHOW_CHARS = 160;

/**
 * 把提示注入到请求**末尾**（别动 system 前缀，否则整条前缀缓存作废）。
 * `appendDynamicTail` 是较新核心的函数；旧版没有它 → 命名导入不报错但调用时抛
 * "is not a function"，整个插件会静默失效。所以做存在性回退。
 */
const appendToTail = typeof promptCore.appendDynamicTail === 'function'
  ? promptCore.appendDynamicTail
  : (messages, text) => {
    if (!Array.isArray(messages) || !text) return false;
    const block = `\n\n${String(text).trim()}`;
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i];
      if (!m || m.role !== 'user') continue;
      if (typeof m.content === 'string') { m.content += block; return true; }
      if (Array.isArray(m.content)) { m.content.push({ type: 'text', text: block }); return true; }
    }
    messages.push({ role: 'user', content: block.trim() });
    return true;
  };

/** 出厂默认值（必须与 plugin.json 的 settings 一致）。 */
const DEFAULTS = {
  enabled: true,
  autoFill: true,
  maxPending: 3,
  injectMode: '命中才注入',
  hitLimit: 3,
  lastInject: '',
  librarySummary: '',
  minCount: 3,
  minSenders: 2,
  windowDays: 14,
  minLen: 2,
  maxLen: 0,
  scanLimit: 300,
  sweepIntervalMin: 15,
  maxCounters: 400,
  injectLimit: 5,
  injectCooldownMin: 20,
  scope: 'group'
};

/** 归一化要滤掉的"不算梗"的说法：语法词、应答词（纯@、纯表情占位符在上游已去掉）。 */
const STOPWORDS = new Set([
  '的', '了', '是', '在', '我', '你', '他', '她', '它', '们', '这', '那', '不', '就', '都', '和', '与', '也', '有', '没',
  '吗', '呢', '吧', '啊', '哦', '嗯', '呀', '嘛', '么', '着', '过', '把', '被', '给', '让', '对', '好', '行', '可以',
  '什么', '怎么', '为什么', '是不是', '有没有', '这个', '那个', '这样', '那样', '然后', '但是', '因为', '所以', '如果',
  '就是', '不是', '没有', '真的', '应该', '可能', '现在', '今天', '明天', '昨天', '谢谢', '好的', '收到',
  'ok', 'okay', 'yes', 'no', 'the', 'and', 'you', 'are', 'http', 'https', 'www'
]);

const DIR = path.join(DATA_DIR, 'meme-tracker');
const STATE_FILE = path.join(DIR, 'state.json');
const LEGACY_KB_FILE = path.join(DIR, 'kb.json');
/**
 * 梗知识库的**表格文件**：与设置里的「梗知识 1~6」内容一致。
 * 这是"梗知识库存哪"的答案之一（另一处就是插件设置本身）：
 *   · 可直接打开阅读；
 *   · 直接编辑本文件，下次加载时会被读回（状态列可省略，省略=已确认）。
 */
const KB_FILE = path.join(DIR, 'kb.md');
/**
 * 忽略名单：状态被设成「忽略」的梗**不进正式库**（直接清除），但它的归一化写法记在这里，
 * 统计时永远不会再作为候选冒出来（"不再被拉起"）。想恢复：把它从本文件删掉，或让机器人重新收录一次。
 */
const IGNORED_FILE = path.join(DIR, 'ignored.json');
/** 相似度阈值：越高越严格。0.5 能聚住「泰裤辣/泰酷辣」（改一个字）。 */
const SIM_THRESHOLD = 0.5;
/** 每个说法最多留几条样例（给模型看语气用）。 */
const SAMPLES_PER_KEY = 4;
/** 一段注入最多多长字符（兜底，防止提示词被撑爆）。 */
const INJECT_MAX_CHARS = 1600;
/** 长文本参与相似度比较时只看前 N 个字符（控成本）。 */
const SIM_SLICE = 120;

let api = null;
/** 工具注册后拿到的真实 id（带 skillId 前缀），注入提示时用它，不靠猜。 */
const toolIds = { candidates: null, record: null, kb: null };

let state = { version: 2, chats: {}, counters: {}, candidates: {}, meta: { lastClusterAt: 0, lastSweepAt: 0, lastInjectAt: {} } };
let loaded = false;
/** before-context 记下本会话，before-llm-messages 消费（两个钩子的载荷不同）。 */
const pendingChat = new Map();
/**
 * 本轮的触发文本（before-context 收集，before-llm-messages 消费）。
 * 用途：检测"群里这轮说的话里有没有你收录过的梗"。
 * before-llm-messages 的载荷里**没有** triggerEntries，所以必须在这里转存一次。
 */
const pendingTriggerTexts = new Map();

const truncate = (text, n = SHOW_CHARS) => {
  const s = String(text ?? '');
  return s.length > n ? `${s.slice(0, n)}…` : s;
};

function settings() {
  const raw = (api && typeof api.config === 'function' ? api.config() : null) || {};
  const out = { ...DEFAULTS };
  for (const [k, v] of Object.entries(raw)) {
    if (v !== undefined && v !== null) out[k] = v;
  }
  out.autoFill = out.autoFill !== false;
  out.maxPending = Math.max(0, Number(out.maxPending) || 0);
  // 注入方式：下拉里存的是中文（渲染器直接把 values 当下拉文字），这里统一映射成内部值。
  // 兼容旧配置里的布尔开关 injectHits:false → 不注入。
  out.injectMode = normInjectMode(raw.injectMode !== undefined ? raw.injectMode : (raw.injectHits === false ? '不注入' : '命中才注入'));
  out.hitLimit = Math.max(1, Math.min(6, Number(out.hitLimit) || DEFAULTS.hitLimit));
  out.minCount = Math.max(2, Number(out.minCount) || DEFAULTS.minCount);
  out.minSenders = Math.max(1, Number(out.minSenders) || DEFAULTS.minSenders);
  out.windowDays = Math.max(1, Number(out.windowDays) || DEFAULTS.windowDays);
  out.minLen = Math.max(1, Number(out.minLen) || DEFAULTS.minLen);
  out.maxLen = Math.max(0, Number(out.maxLen) || 0);          // 0 = 不限制
  out.scanLimit = Math.max(50, Number(out.scanLimit) || DEFAULTS.scanLimit);
  out.sweepIntervalMin = Math.max(1, Number(out.sweepIntervalMin) || DEFAULTS.sweepIntervalMin);
  out.maxCounters = Math.max(50, Number(out.maxCounters) || DEFAULTS.maxCounters);
  out.injectLimit = Math.max(1, Number(out.injectLimit) || DEFAULTS.injectLimit);
  out.injectCooldownMin = Math.max(1, Number(out.injectCooldownMin) || DEFAULTS.injectCooldownMin);
  out.scope = normScope(out.scope);
  return out;
}

// ── 梗卡（设置字段即知识库）──────────────────────────────────────────────

function normLevel(value) {
  const s = String(value ?? '').trim();
  if (LEVELS.includes(s)) return s;
  if (/重|高|强|脏|冒犯/.test(s)) return '重';
  if (/轻|低|弱|温和/.test(s)) return '轻';
  return '中';
}

function normStatus(value) {
  const s = String(value ?? '').trim();
  if (STATUSES.includes(s)) return s;
  if (/忽|不要|删|拒绝|否/.test(s)) return '忽略';
  if (/常驻|一直|永远|总是带|always/i.test(s)) return '常驻';
  if (/已?确认|通过|正式|采纳|ok/i.test(s)) return '已确认';
  return '待确认';
}

/**
 * 注入方式（下拉里存的是中文，因为渲染器直接把 values 当下拉文字显示）：
 *   hit    命中才注入（默认，最省）
 *   always 每轮都注入（全部已确认 + 常驻，全文）
 *   index  索引常驻（常驻条全文 + 其余只给「梗名 + 强度」一行，详情让模型按需用工具拉）
 *   off    不注入（只靠模型自己调用查梗工具）
 */
function normInjectMode(value) {
  const s = String(value ?? '').trim().toLowerCase();
  if (/索引/.test(s)) return 'index';
  if (/每轮|总是|全部|always|all/.test(s)) return 'always';
  if (/不注|关闭|off|none|禁用/.test(s)) return 'off';
  return 'hit';
}

/** 统计范围：只统计群 / 群和私聊都统计。 */
function normScope(value) {
  const s = String(value ?? '').trim().toLowerCase();
  if (s === 'all' || /私聊/.test(s)) return 'all';
  return 'group';
}

/** 读出 6 张梗卡（空卡 = text 为空）。 */
function readSlots(s = settings()) {
  const out = [];
  for (let i = 1; i <= SLOTS; i += 1) {
    const text = String(s[`slot${i}_text`] ?? '').trim();
    out.push({
      n: i,
      text,
      note: String(s[`slot${i}_note`] ?? '').trim(),
      level: normLevel(s[`slot${i}_level`]),
      status: normStatus(s[`slot${i}_status`]),
      filled: Boolean(text)
    });
  }
  return out;
}

/** 写梗卡：走核心的 setSkillConfig（与设置页保存同一条路径，不碰数据文件）。 */
function writeSlot(n, patch = {}) {
  const clean = {};
  if (patch.text !== undefined) clean[`slot${n}_text`] = String(patch.text).slice(0, 300);
  if (patch.note !== undefined) clean[`slot${n}_note`] = String(patch.note).slice(0, 400);
  if (patch.level !== undefined) clean[`slot${n}_level`] = normLevel(patch.level);
  if (patch.status !== undefined) clean[`slot${n}_status`] = normStatus(patch.status);
  if (!Object.keys(clean).length) return false;
  try {
    setSkillConfig(SKILL_ID, clean);
    return true;
  } catch (error) {
    api?.warn?.('梗卡写入失败（无法写设置）：', error?.message ?? error);
    return false;
  }
}

/** 卡上的写法（可能用「、」写了多个变体）拆开用于匹配。 */
function slotKeys(slot) {
  return String(slot.text || '')
    .split(/[、,，/|]|\s{2,}/)
    .map((x) => keyOf(x))
    .filter(Boolean);
}

/** 某个候选是否已经占了卡（含被标成忽略的）。 */
function slotOfCandidate(c, slots = readSlots()) {
  const keys = new Set([keyOf(c.display), ...(c.variants || []).map((v) => keyOf(v.text))]);
  for (const slot of slots) {
    if (!slot.filled) continue;
    for (const k of slotKeys(slot)) if (keys.has(k)) return slot;
  }
  return null;
}

/** 这条候选是否已经处理过：工作台占了、正式库有了，或进了忽略名单（永不再拉起）。 */
function candidateHandled(c, slots = readSlots()) {
  if (!c) return false;
  const keys = [keyOf(c.display), ...(c.variants || []).map((v) => keyOf(v.text))].filter(Boolean);
  if (keys.some((k) => ignoredKeys.has(k))) return true;      // 被忽略过 → 不再当候选
  if (slotOfCandidate(c, slots)) return true;
  return library.some((r) => keys.includes(keyOf(r.ming)));
}

/**
 * 拼「梗」列：清洗 + 去重 + 限量。
 * 曾经的坑：模型把 5~6 个几乎一样的写法（还含 @某人）一起塞进来，界面上就是
 * 「泰裤辣、泰酷辣、太酷啦、泰裤辣、…」这种大量重复。
 * 规则：先清洗（去 @/占位符）→ 同形或高度相似（≥0.8）的只留第一个 → 最多 3 段、总长 ≤80。
 */
function buildMemeText(primary, variants = []) {
  const parts = [];
  const push = (raw) => {
    const clean = truncate(cleanDisplay(raw, { key: keyOf(raw) }), 60);
    if (!clean) return;
    const k = keyOf(clean);
    if (!k) return;
    if (parts.some((p) => p.k === k)) return;
    if (parts.some((p) => similarity(p.k, k) >= 0.8)) return;
    parts.push({ text: clean, k });
  };
  push(primary);
  for (const v of Array.isArray(variants) ? variants : []) push(v);
  return truncate(parts.slice(0, 3).map((p) => p.text).join('、'), 80);
}

/** 把一段可能已经含「、」的文本重新清洗去重（修复历史脏数据也用它）。 */
function rebuildText(rawText) {
  const segs = String(rawText ?? '').split(/[、,，/|]/).map((x) => x.trim()).filter(Boolean);
  if (!segs.length) return '';
  return buildMemeText(segs[0], segs.slice(1));
}

/**
 * 一次性修复历史脏数据：把工作台与正式库里「梗」列的重复变体、@提及清掉。
 * 用 state.meta.repairedTextsAt 做标记，只跑一次；下次改版本号时清掉标记即可再跑。
 */
function repairTexts(s) {
  let fixed = 0;
  // ① 回洗历史计数表：早期版本把**未清洗的原文**（含 @某人）存进了 forms/samples，
  //    不清掉的话"候选展示/样例"会一直带着 @，模型照着抄、再写回工作台。
  if (!state.meta.countersCleanedAt) {
    for (const c of Object.values(state.counters || {})) {
      if (!c) continue;
      const nextForms = {};
      for (const [form, n] of Object.entries(c.forms || {})) {
        const clean = truncate(cleanDisplay(form, { key: c.key }), SHOW_CHARS) || form;
        nextForms[clean] = (nextForms[clean] || 0) + Number(n || 0);
      }
      if (JSON.stringify(nextForms) !== JSON.stringify(c.forms || {})) { c.forms = nextForms; fixed += 1; }
      c.samples = (c.samples || []).map((x) => ({ ...x, text: truncate(cleanDisplay(x.text, { key: c.key }), SHOW_CHARS) || x.text }));
    }
    state.meta.countersCleanedAt = Date.now();
    api?.log?.('已回洗历史计数表（去掉 forms/samples 里的 @提及）');
  }
  // 候选表是从计数表**派生**的，但它自己存了一份 display/variants/samples：
  // 回洗计数表后必须重新聚类，否则旧候选仍带着 @，会被自动占位写回工作台 ——
  // 这就是"@ 清掉了又冒回来"的真正原因。
  // 用独立标记：早先的版本可能已经置过 countersCleanedAt，共用标记会让这一步永远不跑。
  if (!state.meta.candidatesRebuiltAt) {
    clusterCounters(s);
    state.meta.candidatesRebuiltAt = Date.now();
    api?.log?.('已按清洗后的计数表重建候选表');
  }
  // 一次性迁移：早期版本把「忽略」当成"留在正式库里当记录"；新语义是"直接清除 + 记入忽略名单"。
  if (!state.meta.ignoredMigratedAt) {
    const leftIgnored = library.filter((r) => r.status === '忽略');
    if (leftIgnored.length) {
      for (const r of leftIgnored) ignoredKeys.add(keyOf(r.ming));
      library = library.filter((r) => r.status !== '忽略');
      saveIgnored();
      saveLibrary();
      fixed += leftIgnored.length;
      api?.log?.(`已把 ${leftIgnored.length} 条旧的「忽略」记录迁进忽略名单（不再留在正式库）`);
    }
    state.meta.ignoredMigratedAt = Date.now();
  }
  if (state.meta.repairedTextsAt) { writeState(); return fixed; }
  // ② 清洗工作台与正式库的「梗」列（去 @、去重复变体）
  for (const slot of readSlots(s)) {
    if (!slot.filled) continue;
    const better = rebuildText(slot.text);
    if (better && better !== slot.text) { writeSlot(slot.n, { text: better }); fixed += 1; }
  }
  loadLibrary();
  for (const row of library) {
    const better = rebuildText(row.ming);
    if (better && better !== row.ming) { row.ming = better; fixed += 1; }
  }
  state.meta.repairedTextsAt = Date.now();
  writeState();
  if (fixed) {
    saveLibrary();
    api?.log?.(`已清洗 ${fixed} 条梗的写法（去掉 @提及 与重复变体）`);
  }
  return fixed;
}

/** 自动占卡时写的备注：把原始统计先摆上，等人改。 */
function autoNote(c) {
  const smp = (c.samples || [])[0];
  const who = smp ? `${smp.name}(${fmtTime(smp.ts)})「${truncate(smp.text, 30)}」` : '';
  return truncate(`【待你判断】程序统计：${c.totalN} 次 / ${c.senderCount} 人。最近：${who}`, 180);
}

/** 把够格的候选自动填进空白梗卡（受 autoFill / maxPending 控制）。 */
function autoFillSlots(s) {
  if (!s.autoFill) return 0;
  const slots = readSlots(s);
  const pending = slots.filter((x) => x.filled && x.status === '待确认').length;
  let budget = Math.max(0, s.maxPending - pending);
  if (!budget) return 0;
  let filled = 0;
  const list = Object.values(state.candidates || {})
    .filter((c) => c && c.status !== 'ignored')
    .sort((a, b) => (b.totalN * (1 + b.senderCount)) - (a.totalN * (1 + a.senderCount)));
  for (const c of list) {
    if (budget <= 0) break;
    if (candidateHandled(c, slots)) continue;
    const free = slots.find((x) => !x.filled);
    if (!free) break;
    if (!writeSlot(free.n, { text: truncate(c.display), note: autoNote(c), level: '中', status: '待确认' })) break;
    free.filled = true;
    free.text = truncate(c.display);
    free.note = autoNote(c);
    free.status = '待确认';
    free.level = '中';
    c.kbSlot = free.n;
    budget -= 1;
    filled += 1;
  }
  return filled;
}

// ── 正式梗知识库（kb.md 表格 = 唯一真源，条数不限）────────────────────────
//
// 两级结构（v4）：
//   ① 候选工作台 = 插件设置里的「候选梗 1~6」：只放自动统计出来的新候选，等你过目；
//      在那里把状态改成 已确认 / 常驻 / 忽略 → 立刻**归档进本表并释放条位**。
//   ② 正式库 = 本文件（kb.md）：条数**不限**，常驻的条目就在这里长期待着，
//      再也不占工作台条位 —— 这就是"常驻不挤占条目"的实现方式。
// 注入提示词时读的是正式库（+ 工作台里还没归档的已确认条）。

/** 内存里的正式库：[{ ming, note, level, status }]，与 kb.md 同步。 */
let library = [];
/** 忽略名单（归一化写法 → true）：进了这里就永不再当候选。 */
let ignoredKeys = new Set();

/** 读忽略名单（ignored.json）。 */
function loadIgnored() {
  try {
    const j = JSON.parse(fs.readFileSync(IGNORED_FILE, 'utf8'));
    const list = Array.isArray(j) ? j : (Array.isArray(j?.keys) ? j.keys : []);
    ignoredKeys = new Set(list.map(String).filter(Boolean));
  } catch { ignoredKeys = new Set(); }
  return ignoredKeys.size;
}

/** 写忽略名单（原子写）。 */
function saveIgnored() {
  try {
    fs.mkdirSync(DIR, { recursive: true });
    const tmp = `${IGNORED_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ keys: [...ignoredKeys] }, null, 1), 'utf8');
    fs.renameSync(tmp, IGNORED_FILE);
    return true;
  } catch (error) {
    api?.warn?.('忽略名单写入失败：', error?.message ?? error);
    return false;
  }
}

/** 该写法是否已被忽略。 */
const isIgnored = (text) => ignoredKeys.has(keyOf(text));

/** 解析表格文本 → 行数组（表头、分隔行、非表格行自动跳过）。 */
function parseKbTable(text) {
  const rows = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const t = line.trim();
    if (!t.startsWith('|')) continue;
    const cells = t.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim().replace(/\\\|/g, '|'));
    if (!cells.length || !cells[0]) continue;
    if (/^-{2,}$/.test(cells[0]) || cells[0] === '梗') continue;        // 分隔行 / 表头
    const [ming, note = '', level = '', status = '', injectText = ''] = cells;
    if (!ming) continue;
    // 表里写别的状态一律当"已确认"（既然你把它写进正式库，就是认可它）
    const raw = status ? normStatus(status) : '已确认';
    rows.push({
      ming: truncate(ming, 300),
      note: truncate(note, 400),
      level: normLevel(level),
      status: raw === '待确认' ? '已确认' : raw,
      // 「最近注入」列当**不透明展示文本**原样保留（重写文件时照抄），运行时再更新
      injectText: truncate(injectText, 40)
    });
  }
  return rows;
}

/** 正式库 → kb.md（原子写）。 */
function saveLibrary() {
  try {
    // 保险丝：内存里空、但磁盘上还有行 —— 这只会发生在"内存没载入成功"时（曾经因此把整个
    // 正式库写成了 0 条）。宁可拒绝这次写入并重新载入，也绝不清空文件。
    if (!library.length && fs.existsSync(KB_FILE)) {
      const onDisk = parseKbTable(fs.readFileSync(KB_FILE, 'utf8'));
      if (onDisk.length) {
        library = onDisk;
        state.meta.kbExportedAt = fs.statSync(KB_FILE).mtimeMs;
        api?.warn?.(`已阻止一次清空正式库的写入：磁盘上原有 ${onDisk.length} 条，已重新载入`);
        return false;
      }
    }
    const count = (st) => library.filter((x) => x.status === st).length;
    const cell = (v) => String(v ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
    const lastAt = library.reduce((mx, r) => Math.max(mx, r.injectAt || 0), 0);
    const lastKind = (library.find((r) => lastAt && (r.injectAt || 0) === lastAt) || {}).injectKind || '';
    const lines = [
      '# 梗知识库（正式库）',
      '',
      '<!-- 由 QQ Agent 插件「梗知识收录」自动维护；本文件是正式梗知识库的唯一真源，条数不限 -->',
      `<!-- 存储位置：${KB_FILE} -->`,
      '<!-- 可直接编辑本表：状态列可省略（省略=已确认）；改完保存，插件下次加载时会自动读回 -->',
      '<!-- 状态：已确认=按全局模式注入；常驻=无论什么模式都一直带着；忽略=永不注入（保留记录） -->',
      '<!-- 「最近注入」列由插件自动填写，用来确认某条到底有没有进过提示词；手改这一列没有意义 -->',
      `<!-- last-write: ${new Date().toISOString()} -->`,
      '',
      `共 ${library.length} 条（已确认 ${count('已确认')} · 常驻 ${count('常驻')} · 忽略 ${count('忽略')}）`,
      `最近注入：${lastAt ? `${fmtTimeFull(lastAt)}（${lastKind}）` : '尚未注入过 —— 把某条状态改成 已确认 或 常驻，机器人下次说话时就会带上'}`,
      '',
      '| 梗 | 含义 / 怎么接 | 强度 | 状态 | 最近注入 |',
      '|---|---|---|---|---|'
    ];
    for (const x of library) lines.push(`| ${cell(x.ming)} | ${cell(x.note)} | ${x.level} | ${x.status} | ${cell(x.injectText || '—')} |`);
    lines.push('');
    fs.mkdirSync(DIR, { recursive: true });
    const tmp = `${KB_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, lines.join('\n'), 'utf8');
    fs.renameSync(tmp, KB_FILE);
    state.meta.kbExportedAt = Date.now();
    return true;
  } catch (error) {
    api?.warn?.('正式梗库写入失败：', error?.message ?? error);
    return false;
  }
}

/**
 * 读正式库（kb.md = 唯一真源）。
 *
 * ⚠️ 这里曾经有一个**致命的丢数据 bug**（v4.0~v4.4，已修）：
 *   `if (!force && ours && library.length) return;` … `if (!ours || force) library = rows;`
 *   插件每次热重载时模块级 `library` 都是空的，而文件"是我们自己写的"（ours=true），
 *   于是解析出来的行**被丢弃**、内存保持空；紧接着 setup 里的 saveLibrary() 把 0 行写回
 *   文件 —— 整个正式梗库被抹掉。今天插件被重载 102 次，这条必然发生过。
 * 现在：内存为空时**必须**从文件载入（文件就是真源）；只有在"内存已有内容且文件是我们
 * 刚写的"这种情况下才跳过重读，避免覆盖内存里的新改动。
 */
function loadLibrary({ force = false } = {}) {
  try {
    if (!fs.existsSync(KB_FILE)) { library = []; return library.length; }
    const mtime = fs.statSync(KB_FILE).mtimeMs;
    const ours = mtime <= (state.meta.kbExportedAt || 0) + 1500;
    if (!force && ours && library.length) return library.length;
    const rows = parseKbTable(fs.readFileSync(KB_FILE, 'utf8'));
    library = rows;
    state.meta.kbExportedAt = mtime;
    if (library.length) api?.log?.(`正式梗库已载入 ${library.length} 条（来自 kb.md）`);
    return library.length;
  } catch (error) {
    api?.warn?.('正式梗库读取失败：', error?.message ?? error);
    return library.length;
  }
}

/** 按「梗」的归一化写法在正式库里找同一条。 */
function libraryFind(ming) {
  const key = keyOf(ming);
  if (!key) return null;
  return library.find((r) => keyOf(r.ming) === key) || null;
}

/** 写/更新正式库里的一条（同名合并，不重复追加）。 */
function upsertLibrary({ ming, note, level, status }) {
  const text = truncate(String(ming ?? '').trim(), 300);
  if (!text) return null;
  const exist = libraryFind(text);
  if (exist) {
    if (note) exist.note = truncate(note, 400);
    if (level) exist.level = normLevel(level);
    if (status) exist.status = normStatus(status);
    return exist;
  }
  const row = { ming: text, note: truncate(String(note ?? ''), 400), level: normLevel(level || '中'), status: normStatus(status || '已确认') };
  library.push(row);
  return row;
}

/**
 * 归档：把工作台里状态不是「待确认」的条目搬进正式库，并**清空该条位**。
 * 这一步是"常驻不再挤占条位"的关键 —— 你点了确认/常驻/忽略，条位立刻腾出来。
 */
function fileFinishedSlots(s) {
  const ready = readSlots(s).filter((x) => x.filled && x.status !== '待确认');
  if (!ready.length) return 0;
  let filed = 0;
  for (const slot of ready) {
    // 「忽略」= 直接清除：不进正式库，只把写法记进忽略名单（以后不再当候选冒出来）
    if (slot.status === '忽略') {
      ignoredKeys.add(keyOf(slot.text));
      saveIgnored();
      const row = libraryFind(slot.text);
      if (row) { library.splice(library.indexOf(row), 1); saveLibrary(); }   // 若曾在正式库里 → 一并清掉
      writeSlot(slot.n, { text: '', note: '', level: '中', status: '待确认' });
      filed += 1;
      continue;
    }
    upsertLibrary({ ming: slot.text, note: slot.note, level: slot.level, status: slot.status });
    // 写盘成功才释放条位：否则会出现"既没进正式库、工作台也空了"的静默丢数据
    if (!saveLibrary()) {
      api?.warn?.(`正式库写盘失败，保留工作台第 ${slot.n} 条不释放（内容不会丢）`);
      const back = libraryFind(slot.text);
      if (back) library.splice(library.indexOf(back), 1);   // 回滚内存里的这半次写入
      continue;
    }
    writeSlot(slot.n, { text: '', note: '', level: '中', status: '待确认' });
    filed += 1;
  }
  if (filed) api?.log?.(`工作台已处理 ${filed} 条：归档进正式库 / 忽略并清除`);
  return filed;
}

/** 参与提示词注入的条目 = 正式库（已确认/常驻）+ 工作台里还没归档的已确认条。 */
function injectPool(s = settings()) {
  const out = [];
  for (const r of library) {
    if (r.status === '已确认' || r.status === '常驻') {
      out.push({ text: r.ming, note: r.note, level: r.level, status: r.status, from: 'kb' });
    }
  }
  for (const slot of readSlots(s)) {
    if (slot.filled && slot.status === '已确认') {
      out.push({ text: slot.text, note: slot.note, level: slot.level, status: '已确认', from: 'workbench', slot: slot.n });
    }
  }
  return out;
}

// ── 计数与聚类 ────────────────────────────────────────────────────────────

function loadOnce() {
  if (loaded) return;
  loaded = true;
  try {
    const s = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    if (s && typeof s === 'object') {
      state = { ...state, ...s };
      state.chats = state.chats && typeof state.chats === 'object' ? state.chats : {};
      state.counters = state.counters && typeof state.counters === 'object' ? state.counters : {};
      state.candidates = state.candidates && typeof state.candidates === 'object' ? state.candidates : {};
      state.meta = state.meta && typeof state.meta === 'object' ? state.meta : { lastClusterAt: 0, lastSweepAt: 0, lastInjectAt: {} };
      state.meta.lastInjectAt = state.meta.lastInjectAt && typeof state.meta.lastInjectAt === 'object' ? state.meta.lastInjectAt : {};
    }
  } catch { /* 首次运行 */ }
  migrateLegacyKb();
}

/** v1 的 kb.json → 搬进空白梗卡，然后改名留存（一次性）。 */
function migrateLegacyKb() {
  try {
    if (!fs.existsSync(LEGACY_KB_FILE)) return;
    const old = JSON.parse(fs.readFileSync(LEGACY_KB_FILE, 'utf8'));
    const entries = Array.isArray(old?.entries) ? old.entries : [];
    if (entries.length) {
      const slots = readSlots();
      let moved = 0;
      for (const e of entries) {
        const free = slots.find((x) => !x.filled);
        if (!free) break;
        const okWrite = writeSlot(free.n, {
          text: truncate([e.name, ...(e.variants || [])].filter(Boolean).join('、')),
          note: truncate(String(e.note || ''), 300),
          level: e.level || '中',
          status: e.status === 'confirmed' ? '已确认' : (e.status === 'rejected' ? '忽略' : '待确认')
        });
        if (!okWrite) break;
        free.filled = true;
        moved += 1;
      }
      if (moved) api?.log?.(`已把旧梗库的 ${moved} 条搬进梗卡`);
    }
    fs.renameSync(LEGACY_KB_FILE, `${LEGACY_KB_FILE}.migrated`);
  } catch (error) {
    api?.warn?.('旧梗库迁移跳过：', error?.message ?? error);
  }
}

function writeState() {
  try {
    fs.mkdirSync(DIR, { recursive: true });
    const tmp = `${STATE_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state), 'utf8');
    fs.renameSync(tmp, STATE_FILE);
  } catch (error) {
    api?.warn?.('梗统计写入失败：', error?.message ?? error);
  }
}

/**
 * 归一化：占位符/@ → 全角转半角 → 去标点空格与表情 → 小写。
 * 折叠（哈哈/哈哈哈 同一说法）单独放 foldKey，长度门槛必须看**折叠前**的串，
 * 否则「哈哈」会被折成「哈」而被 minLen=2 误杀。
 */
function normalize(raw) {
  let s = String(raw ?? '');
  s = s.replace(/\[[^\]]{1,8}\]/g, '');          // [图片] [表情] [视频] 等
  s = s.replace(/@[^\s@]{1,24}/g, '');           // @某人
  s = s.replace(/[\uFF01-\uFF5E]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)); // 全角→半角
  s = s.replace(/[\s\u3000]/g, '');
  s = s.replace(/[\u{1F000}-\u{1FAFF}\u{2190}-\u{21FF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/gu, '');
  s = s.replace(/[，。！？、；：""''「」『』（）()【】\[\]{}…~～!?,.;:♡·\-—_*#>|/\\^$+=%&"'`]/g, '');
  return s.toLowerCase();
}

function foldKey(s) {
  return String(s ?? '').replace(/(.)\1+/gu, '$1');
}

const keyOf = (text) => foldKey(normalize(text));

/** 只留"有实义字符"的：中文/字母/数字（纯表情、纯符号不算）。 */
const hasSubstance = (key) => /[\u4e00-\u9fff\u3400-\u4dbfa-z0-9]/.test(key);

function bigrams(s) {
  const out = new Set();
  if (s.length <= 1) { out.add(s); return out; }
  for (let i = 0; i < s.length - 1; i += 1) out.add(s.slice(i, i + 2));
  return out;
}

/**
 * 字面相似度。中文短句改一个字，二元组会全不重合（泰裤辣 vs 泰酷辣），所以：
 *   · 短句（<5 字）用字符集 Jaccard —— 改一个字仍能拿到 0.5；
 *   · 长句取 Jaccard 与二元组 Dice 的较大值，并且只比前 120 字符（控成本）。
 * 跨字谐音（泰裤辣 ↔ 太酷啦）字面规则无解，交给模型归并。
 */
function similarity(a, b) {
  if (a === b) return 1;
  const x = a.length > SIM_SLICE ? a.slice(0, SIM_SLICE) : a;
  const y = b.length > SIM_SLICE ? b.slice(0, SIM_SLICE) : b;
  const lenDiff = Math.abs(x.length - y.length);
  if (lenDiff > 1) {
    if (lenDiff <= 2 && (x.includes(y) || y.includes(x))) return 0.8;
    return 0;
  }
  const sa = new Set([...x]);
  const sb = new Set([...y]);
  if (!sa.size || !sb.size) return 0;
  let inter = 0;
  for (const c of sa) if (sb.has(c)) inter += 1;
  const jac = inter / (sa.size + sb.size - inter);
  if (x.length < 5) return jac;
  const A = bigrams(x);
  const B = bigrams(y);
  let bi = 0;
  for (const c of A) if (B.has(c)) bi += 1;
  const dice = (2 * bi) / (A.size + B.size);
  return Math.max(jac, dice);
}

/**
 * 展示/入库用的清洗（与 normalize 不同：normalize 是给计数用的"折叠键"，这个是给人看的文本）。
 * 去掉 @提及、媒体占位符，压平空白 —— **原始消息里的 @某人 绝不该进梗库**
 * （它只是"这句话是对谁说的"，不是梗的一部分）。
 *
 * ⚠️ 踩过的坑：协议端把 @ 段**渲染进正文且没有分隔符**（形如 `@某位群友今天群里真热闹`），
 * 昵称边界不可知 —— 贪婪的 `@[^\s@]{1,24}` 会把整句吃掉，回退成原文等于没洗。
 * 所以：① 优先用存档里现成的 atNames 精确剔除；② 若清洗后仍以 @ 开头（边界不可知），
 * 直接用归一化 key 当展示文本（key 本来就已去掉提及）；③ 其余情况才用正则。
 */
function cleanDisplay(raw, { atNames = [], key = '' } = {}) {
  let s = String(raw ?? '');
  s = s.replace(/\[[^\]]{1,8}\]/g, '');
  for (const n of Array.isArray(atNames) ? atNames : []) {
    const needle = String(n ?? '').trim();
    if (needle) s = s.split(needle).join(' ');
  }
  if (s.trim().startsWith('@')) {
    // 句首的提及边界不可知 → 用 key（已是干净写法），绝不把昵称留在梗里
    const fallback = String(key || '').trim();
    if (fallback) return cleanDisplay(fallback, { atNames: [] }) || fallback;
  }
  s = s.replace(/@[^\s@]{1,24}/g, ' ').replace(/@/g, ' ');
  s = s.replace(/[\uFF01-\uFF5E]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
  return s.replace(/\s+/g, ' ').trim();
}

function counterOf(key) {
  let c = state.counters[key];
  if (!c) {
    c = { key, n: 0, senders: {}, chats: {}, firstTs: 0, lastTs: 0, forms: {}, samples: [] };
    state.counters[key] = c;
  }
  return c;
}

function bump(key, { text, atNames = [], senderId, senderName, ts, chatKey }) {
  const c = counterOf(key);
  c.n += 1;
  c.lastTs = Math.max(c.lastTs, ts);
  if (!c.firstTs) c.firstTs = ts;
  const sid = String(senderId || '?');
  const s = c.senders[sid] || { name: String(senderName || sid), n: 0 };
  s.n += 1;
  if (senderName) s.name = String(senderName);
  c.senders[sid] = s;
  c.chats[chatKey] = (c.chats[chatKey] || 0) + 1;
  // 存"清洗过的"原文：模型会照着样例抄，raw 里的 @某人 会污染梗库
  const shown = truncate(cleanDisplay(text, { atNames, key }), SHOW_CHARS) || truncate(String(text ?? '').trim(), SHOW_CHARS);
  c.forms[shown] = (c.forms[shown] || 0) + 1;
  if (c.samples.length < SAMPLES_PER_KEY) c.samples.push({ name: s.name, ts, text: shown });
}

function displayOf(c) {
  let best = truncate(c.key);
  let bestN = 0;
  for (const [form, n] of Object.entries(c.forms || {})) {
    if (n > bestN) { bestN = n; best = form; }
  }
  // 兜底再清洗一次：历史计数表里可能残留未清洗的原文（含 @某人），
  // 绝不能让它们出现在候选展示、样例或自动占位的写法里。
  return cleanDisplay(best, { key: c.key }) || truncate(c.key);
}

function pruneCounters(s) {
  const keys = Object.keys(state.counters);
  if (keys.length <= s.maxCounters) return;
  const sorted = keys
    .map((k) => ({ k, score: (state.counters[k].n || 0) * 1e13 + (state.counters[k].lastTs || 0) }))
    .sort((a, b) => b.score - a.score);
  const keep = new Set(sorted.slice(0, s.maxCounters).map((x) => x.k));
  for (const k of keys) if (!keep.has(k)) delete state.counters[k];
}

/** 增量扫一个会话的新消息（水位 = 见过的最大本地 id）。 */
function ingestChat(store, chatKey, s) {
  const kind = String(chatKey).split(':')[0];
  if (s.scope === 'group' && kind !== 'group') return 0;
  let recent = [];
  try { recent = store.recent(chatKey, { limit: s.scanLimit, includeSelf: false }) || []; } catch { return 0; }
  if (!recent.length) return 0;
  const mark = state.chats[chatKey] || { lastId: 0 };
  const maxId = recent.reduce((mx, m) => Math.max(mx, Number(m?.id) || 0), 0);
  // 长文上限：maxLen=0 时不限制（只留 4000 字符的硬帽）
  const cap = s.maxLen > 0 ? Math.min(s.maxLen, ABS_MAX_LEN) : ABS_MAX_LEN;
  let counted = 0;
  for (const m of recent) {
    const id = Number(m?.id) || 0;
    if (id <= (Number(mark.lastId) || 0)) continue;          // 已处理过
    if (m.self || m.recalled || m.isPoke) continue;
    const text = String(m.text ?? '');
    if (!text) continue;
    const base = normalize(text);                              // 长度门槛看折叠前
    if (!base || base.length < s.minLen || base.length > cap) continue;
    if (!hasSubstance(base)) continue;
    const key = foldKey(base);
    if (STOPWORDS.has(base) || STOPWORDS.has(key)) continue;
    bump(key, { text, atNames: m.atNames, senderId: m.senderId, senderName: m.senderName, ts: Number(m.ts) || Date.now(), chatKey });
    counted += 1;
  }
  state.chats[chatKey] = { lastId: Math.max(Number(mark.lastId) || 0, maxId), at: Date.now() };
  return counted;
}

function sweepOthers(store, s, currentChatKey) {
  const now = Date.now();
  if (now - (state.meta.lastSweepAt || 0) < s.sweepIntervalMin * 60000) return 0;
  state.meta.lastSweepAt = now;
  let chats = [];
  try { chats = store.listChats() || []; } catch { return 0; }
  let counted = 0;
  for (const ck of chats) {
    if (ck === currentChatKey) continue;
    counted += ingestChat(store, ck, s);
  }
  return counted;
}

/** 把计数聚成"说法簇"（谐音/错别字变体并成一簇），整簇够格才算候选。 */
function clusterCounters(s) {
  const now = Date.now();
  const windowMs = s.windowDays * 24 * 3600 * 1000;
  // 门槛放在**整簇**上：这里必须纳入只出现 1 次的写法，否则「泰裤辣×3 + 泰酷辣×1」
  // 里那个变体会被提前丢掉，永远聚不进同一簇。
  const keys = Object.keys(state.counters).filter((k) => {
    const c = state.counters[k];
    return c && c.n >= 1 && now - (c.lastTs || 0) <= windowMs;
  });
  const parent = new Map(keys.map((k) => [k, k]));
  const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  const union = (a, b) => { const ra = find(a); const rb = find(b); if (ra !== rb) parent.set(rb, ra); };
  for (let i = 0; i < keys.length; i += 1) {
    for (let j = i + 1; j < keys.length; j += 1) {
      const a = keys[i];
      const b = keys[j];
      // 长文只在长度接近且开头一致时才比较，避免长文本两两对比拖慢钩子
      if (Math.abs(a.length - b.length) > 2) continue;
      if (a.length > 30 && a.slice(0, 6) !== b.slice(0, 6)) continue;
      if (similarity(a, b) >= SIM_THRESHOLD) union(a, b);
    }
  }
  const groups = new Map();
  for (const k of keys) {
    const root = find(k);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(k);
  }

  const candidates = {};
  for (const [root, members] of groups) {
    const cs = members.map((k) => state.counters[k]).filter(Boolean);
    if (!cs.length) continue;
    let totalN = 0;
    let firstTs = Infinity;
    let lastTs = 0;
    const senders = new Map();
    const chats = new Map();
    const variants = [];
    const samples = [];
    for (const c of cs) {
      totalN += c.n || 0;
      firstTs = Math.min(firstTs, c.firstTs || Infinity);
      lastTs = Math.max(lastTs, c.lastTs || 0);
      for (const [sid, info] of Object.entries(c.senders || {})) {
        const prev = senders.get(sid) || { name: info.name || sid, n: 0 };
        prev.n += info.n || 0;
        prev.name = info.name || prev.name;
        senders.set(sid, prev);
      }
      for (const [ck, n] of Object.entries(c.chats || {})) chats.set(ck, (chats.get(ck) || 0) + n);
      variants.push({ text: displayOf(c), n: c.n || 0, key: c.key });
      for (const smp of c.samples || []) samples.push(smp);
    }
    if (totalN < s.minCount || senders.size < s.minSenders) continue;
    if (now - lastTs > windowMs) continue;
    const sortedVariants = variants.sort((a, b) => b.n - a.n);
    samples.sort((a, b) => (b.ts || 0) - (a.ts || 0));
    const prev = state.candidates[root] || {};
    const totalSenders = [...senders.values()].reduce((acc, x) => acc + (x.n || 0), 0) || 1;
    candidates[root] = {
      key: root,
      display: sortedVariants[0]?.text || truncate(root),
      chars: root.length,
      totalN,
      senderCount: senders.size,
      senders: [...senders.values()]
        .sort((a, b) => b.n - a.n)
        .slice(0, 6)
        .map((x) => ({ name: x.name, n: x.n, share: Math.round((x.n / totalSenders) * 100) })),
      chats: [...chats.keys()],
      variants: sortedVariants.slice(0, 6),
      samples: samples.slice(0, 3),
      firstTs: Number.isFinite(firstTs) ? firstTs : lastTs,
      lastTs,
      status: prev.status === 'ignored' ? 'ignored' : (prev.status === 'prompted' ? 'prompted' : 'new'),
      promptedAt: prev.promptedAt || 0,
      promptedN: prev.promptedN || 0,
      kbSlot: prev.kbSlot || null
    };
  }
  state.candidates = candidates;
  state.meta.lastClusterAt = now;
  return candidates;
}

/** 需要模型动手（写备注/判攻击性）的候选：没占卡的、或占了但状态还是待确认的。 */
function freshCandidates(s, slots = readSlots()) {
  const now = Date.now();
  const out = [];
  for (const c of Object.values(state.candidates || {})) {
    if (!c || c.status === 'ignored') continue;
    // 已经在工作台或正式库里的，不重复提示；只有"未处理过"的才需要模型补含义/强度
    if (candidateHandled(c, slots)) continue;
    const slot = slotOfCandidate(c, slots);
    const isNew = !c.promptedAt;
    const grew = c.promptedAt && c.totalN >= (c.promptedN || 0) + s.minCount;
    const stale = c.promptedAt && now - c.promptedAt > 2 * 3600 * 1000;
    if (isNew || (grew && stale)) out.push({ ...c, slot });
  }
  return out.sort((a, b) => (b.totalN * (1 + b.senderCount)) - (a.totalN * (1 + a.senderCount)));
}

// ── 自动命中：对话里出现已收录的梗 → 把它的含义/强度塞给模型 ───────────────

/**
 * 这批消息里出现了哪些梗。
 * 匹配规则（故意偏保守，防误伤）：
 *   · 梗的写法可能写了多个变体（用「、」分隔），逐个比；
 *   · 长度 ≥2 的才允许"包含"匹配；单字梗（如「哈」）只认完全相等，
 *     否则它会命中几乎所有消息，把提示词塞满；
 *   · 只看「已确认」与「常驻」的条（待确认/忽略不参与 —— 不让没过目的东西影响发言）。
 */
function memeHitsIn(texts, s, pool = injectPool(s)) {
  const usable = pool.filter((x) => x.status === '已确认' || x.status === '常驻');
  if (!usable.length) return [];
  const msgKeys = (Array.isArray(texts) ? texts : []).map((t) => keyOf(t)).filter(Boolean);
  if (!msgKeys.length) return [];
  const hits = [];
  for (const item of usable) {
    const keys = String(item.text).split(/[、,，/|]/).map((x) => keyOf(x)).filter(Boolean);
    const matched = keys.some((k) => msgKeys.some((mk) => (
      mk === k || (k.length >= 2 && mk.length >= 2 && (mk.includes(k) || k.includes(mk)))
    )));
    if (matched) hits.push(item);
    if (hits.length >= s.hitLimit) break;
  }
  return hits;
}

function buildHitBlock(hits) {
  const lines = ['【群里提到了你收录过的梗（能接就自然接，不必刻意）】'];
  for (const x of hits) {
    lines.push(`· 「${truncate(x.text, 40)}」（强度：${x.level}${x.status === '常驻' ? ' · 常驻' : ''}）含义/怎么接：${truncate(x.note, 120)}`);
  }
  lines.push('用得上就用，别为了用梗硬凑；强度是「重」的梗先看场合和对象，不合适就正常聊。');
  return lines.join('\n');
}

/**
 * 「每轮都注入」模式的常驻块：把正式库里**已确认 + 常驻**的梗全部带进提示词。
 * 用紧凑列表而不是 Markdown 表格：同样的信息省掉表格管道符与对齐空格的开销
 * （每轮都要发，省下来的是真金白银）；表格形态留给 kb.md 与查梗工具。
 */
function buildKbBlock(list, s) {
  if (!list.length) return '';
  const lines = [`【本群梗知识库（${list.length} 条，说话时可自然取用）】`];
  for (const x of list) lines.push(`· 「${truncate(x.text, 40)}」（强度：${x.level}${x.status === '常驻' ? ' · 常驻' : ''}）${truncate(x.note, 140)}`);
  lines.push('用得上就自然用，别硬凑；强度「重」的梗先看场合和对象。完整表格见 data/meme-tracker/kb.md');
  return lines.join('\n');
}

/**
 * 「索引常驻」模式的块：**常驻条全文**（核心梗必须在嘴边），其余只给「梗名（强度）」一行。
 * 这是"库很大时"的正确形态 —— 索引每条约 10~20 token，详情让模型按需用查梗工具拉那一条，
 * 比"每轮把整个库全文推一遍"省一个数量级，也比"让模型每轮自己读库"可靠（钩子必然发生）。
 */
function buildIndexBlock(pool, s) {
  if (!pool.length) return '';
  const tid = (k, fallback) => (typeof toolIds[k] === 'string' && toolIds[k] ? toolIds[k] : fallback);
  const alwaysOn = pool.filter((x) => x.status === '常驻');
  const rest = pool.filter((x) => x.status !== '常驻');
  const lines = [`【本群梗知识库（共 ${pool.length} 条：常驻 ${alwaysOn.length} 条全文 + 其余为索引）】`];
  for (const x of alwaysOn) lines.push(`· 「${truncate(x.text, 40)}」（强度：${x.level} · 常驻）含义/怎么接：${truncate(x.note, 140)}`);
  if (rest.length) {
    lines.push('其余（只给索引，需要细节再用工具查）：');
    for (const x of rest) lines.push(`· ${truncate(x.text, 30)}（${x.level}）`);
    lines.push(`要某条的含义/怎么接时，调用 ${tid('kb', 'meme-tracker__kb')} 并传 query=那条梗的写法；不要凭索引里的梗名猜含义。`);
  }
  lines.push('用得上就自然用，别硬凑；强度「重」的梗先看场合和对象。');
  return lines.join('\n');
}

// ── 提示词注入 ────────────────────────────────────────────────────────────

function fmtTime(ts) {
  try {
    const d = new Date(ts);
    const p = (n) => String(n).padStart(2, '0');
    return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  } catch { return ''; }
}

/** 完整时间（正式库「最近注入」列用，带年份以便回读） */
function fmtTimeFull(ts) {
  try {
    const d = new Date(ts);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  } catch { return ''; }
}

/**
 * 把"最近注入时间 / 正式库概况"写进**插件自己的设置字段**，这样你在插件页打开就能看见
 * （设置表单只有 布尔/数字/下拉/文本 四种控件，所以用两个自填文本字段当"只读面板"）。
 * 只在值真的变了才写，避免每轮都动 config.json。
 */
function refreshStatusFields(s) {
  try {
    const total = Number(state.meta.injectCount || 0);
    const lastAt = Number(state.meta.lastInjectAtAll || 0);
    const lastInject = lastAt
      ? `${fmtTimeFull(lastAt)} · 累计第 ${total} 次注入 · ${state.meta.lastInjectDetail || ''}`
      : '尚未注入过 —— 把某条状态改成「已确认」或「常驻」后，机器人下次说话时就会带上';
    const n = (st) => library.filter((x) => x.status === st).length;
    const modeLabel = s.injectMode === 'always' ? '每轮都注入' : (s.injectMode === 'index' ? '索引常驻' : (s.injectMode === 'off' ? '不注入' : '命中才注入'));
    const librarySummary = `正式库 ${library.length} 条（已确认 ${n('已确认')} · 常驻 ${n('常驻')} · 忽略 ${n('忽略')}）｜工作台 ${readSlots(s).filter((x) => x.filled).length}/${SLOTS} 条待处理｜注入方式：${modeLabel}`;
    const patch = {};
    if (String(s.lastInject || '') !== lastInject) patch.lastInject = lastInject;
    if (String(s.librarySummary || '') !== librarySummary) patch.librarySummary = librarySummary;
    if (Object.keys(patch).length) setSkillConfig(SKILL_ID, patch);
  } catch (error) {
    api?.warn?.('状态字段更新失败：', error?.message ?? error);
  }
}

/**
 * 注入留痕：把"这一轮真的把哪些条交给了模型"写进正式库的「最近注入」列。
 * 目的就是让人**直观看到某条梗到底进没进过提示词** —— 以前这件事完全看不出来。
 * 写之前先 loadLibrary()：万一你刚在文件里改过，先读回你的版本再落盘，免得被覆盖。
 */
function markInjected(items, s) {
  try {
    loadLibrary();
    const at = Date.now();
    const kind = s.injectMode === 'always' ? '每轮注入' : (s.injectMode === 'index' ? '索引注入' : '命中注入');
    let n = 0;
    const names = [];
    for (const it of items) {
      const row = libraryFind(it.text);
      if (!row) continue;                     // 还在工作台、没归档的条不在这里留痕
      row.injectAt = at;
      row.injectKind = it.status === '常驻' ? '常驻注入' : kind;
      row.injectText = `${fmtTimeFull(at)} ${row.injectKind}`;
      names.push(truncate(row.ming, 12));
      n += 1;
    }
    if (n) saveLibrary();
    // 插件页可见的"最近注入"：计次 + 细节。即使只注入了工作台里还没归档的条，也要留痕。
    // 措辞按**实际注入方式**拼（可能是"命中 1 条 + 常驻 1 条"这种混合）。
    const kinds = [...new Set(items.map((it) => (it.status === '常驻' ? '常驻注入' : kind)))];
    state.meta.injectCount = Number(state.meta.injectCount || 0) + 1;
    state.meta.lastInjectAtAll = at;
    state.meta.lastInjectDetail = `${items.length} 条${names.length ? `（${names.join('、')}）` : '（尚未归档，仅工作台条）'}｜方式：${kinds.join(' + ')}`;
    writeState();
    refreshStatusFields(s);
    return n;
  } catch (error) {
    api?.warn?.('注入留痕失败：', error?.message ?? error);
    return 0;
  }
}

function buildInjection(list, s, slots) {
  const tid = (k, fallback) => (typeof toolIds[k] === 'string' && toolIds[k] ? toolIds[k] : fallback);
  const lines = [];
  lines.push('【群里反复出现的说法（程序自动统计，供你判断是不是梗）】');
  for (const c of list.slice(0, s.injectLimit)) {
    const variants = (c.variants || []).filter((v) => v.text !== c.display);
    const vText = variants.length ? `；变体：${variants.map((v) => `${truncate(v.text, 24)}(${v.n})`).join('、')}` : '';
    const days = Math.max(1, Math.round((Date.now() - (c.firstTs || c.lastTs)) / 86400000));
    const longTag = c.chars > 60 ? `（长文 ${c.chars} 字）` : '';
    lines.push(`· 「${truncate(c.display, 80)}」${longTag}${c.totalN} 次 / ${c.senderCount} 人${vText}｜跨度约 ${days} 天`);
    const smp = (c.samples || []).map((x) => `${x.name}(${fmtTime(x.ts)})「${truncate(x.text, 40)}」`).join('；');
    if (smp) lines.push(`   最近：${smp}`);
    if (c.slot) lines.push(`   已占「梗知识 ${c.slot.n}」（状态：${c.slot.status}）${c.slot.note ? `，现有含义：${truncate(c.slot.note, 60)}` : ''}`);
  }
  const freeSlots = slots.filter((x) => !x.filled).map((x) => x.n);
  lines.push(
    `处理方式：以上只是"重复出现"的原始统计，**是不是梗、哪些其实是同一个梗，全部由你判断**。`
    + `同一批里若有几条其实是同一个梗的谐音/错别字写法（例如「泰裤辣」与「太酷啦」），请**合并成一条**，别分开记。`
    + `值得收录的，用工具 ${tid('record', 'meme-tracker__record')} 填好：text 写「梗」列（规范写法，其它写法用「、」连上）、`
    + `note 写「含义/使用场景」列（一句话说清它是什么意思、什么场合冒出来、怎么接）、level 给强度（轻/中/重：轻=无恶意调侃，中=日常玩梗，重=带脏话/阴阳/冒犯）。`
    + (freeSlots.length ? `当前空白的梗知识序号：${freeSlots.join('、')}。` : '当前没有空余的梗知识了，若确有必要，提醒玩家在插件设置里清理几条。')
    + `**确认由玩家在 QQ Agent 的插件设置界面手动完成**（他会改写梗/含义、把状态改成已确认或忽略；梗知识库同时导出成表格文件 data/meme-tracker/kb.md）——`
    + `你不需要在群里问他、也不要在群里复述这段统计。你现在只需要把含义和强度写准。`
  );
  let text = lines.join('\n');
  if (text.length > INJECT_MAX_CHARS) text = `${text.slice(0, INJECT_MAX_CHARS)}…`;
  return text;
}

// ── 工具（模型侧）──────────────────────────────────────────────────────────

const ok = (payload) => ({ content: typeof payload === 'string' ? payload : JSON.stringify(payload, null, 1) });
const err = (message) => ({ content: `错误：${message}`, isError: true });

function registerTools() {
  if (!api || typeof api.registerTool !== 'function') return;

  toolIds.candidates = api.registerTool({
    id: 'candidates',
    name: '查看候选梗',
    description: '列出程序自动统计出来、还没被你确认的"反复出现的说法"：含出现次数、说过的人数、谐音/错别字变体、字数、最近样例、是否已占梗卡。用于：玩家问"最近群里有什么梗"、你想在记录前看看有没有重复。',
    category: 'knowledge',
    icon: '🔥',
    parameters: {
      type: 'object',
      properties: {
        chatKey: { type: 'string', description: '只看某个会话（group:群号 / private:QQ号），不填=全部' },
        limit: { type: 'number', description: '最多返回几条，默认 10' },
        includeHandled: { type: 'boolean', description: '是否连已占卡/已忽略的也列出来，默认 false' }
      }
    },
    async execute(ctx, args = {}) {
      try {
        const s = settings();
        const slots = readSlots(s);
        const chatKey = String(args.chatKey || '').trim();
        const limit = Math.max(1, Math.min(30, Number(args.limit) || 10));
        let list = Object.values(state.candidates || {});
        if (!args.includeHandled) list = list.filter((c) => c.status !== 'ignored' && !candidateHandled(c, slots));
        if (chatKey) list = list.filter((c) => (c.chats || []).includes(chatKey));
        list = list.sort((a, b) => (b.totalN * (1 + b.senderCount)) - (a.totalN * (1 + a.senderCount))).slice(0, limit);
        if (!list.length) return ok('目前没有待处理的候选（可能都已占卡、已忽略，或还没攒够次数/人数）。');
        return ok({
          阈值: { 至少次数: s.minCount, 至少人数: s.minSenders, 观察窗口天: s.windowDays, 最长字数: s.maxLen === 0 ? '不限制' : s.maxLen },
          候选: list.map((c) => ({
            说法: truncate(c.display, 60),
            字数: c.chars,
            次数: c.totalN,
            人数: c.senderCount,
            变体: (c.variants || []).map((v) => `${truncate(v.text, 30)}×${v.n}`),
            会话: c.chats,
            最近出现: fmtTime(c.lastTs)
          }))
        });
      } catch (error) { return err(error?.message ?? String(error)); }
    }
  });

  toolIds.record = api.registerTool({
    id: 'record',
    name: '收录梗知识',
    description: '把一个反复出现的说法写进（或更新）一条「梗知识」：梗怎么写、含义/使用场景、强度（轻/中/重）。用于：候选清单里有真梗、玩家让你记下某句话、你发现群里在刷某个新说法。梗知识是插件设置里的固定 6 条，玩家会在插件界面手动确认（把状态改成已确认/忽略）——你只负责把含义与强度写准，不要在群里问确认。已确认的条不会被你改动。',
    category: 'knowledge',
    icon: '📝',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '「梗」列：这条梗的规范写法；其它谐音/错别字写法用「、」连在后面' },
        note: { type: 'string', description: '「含义 / 怎么接」列：一句话说明它是什么意思、一般什么场合冒出来、怎么接话' },
        level: { type: 'string', description: '「强度」列：轻（无恶意调侃）/ 中（日常玩梗）/ 重（带脏话、阴阳或冒犯）' },
        variants: { type: 'array', items: { type: 'string' }, description: '其它写法/谐音变体（也可直接写进 text）' },
        chatKey: { type: 'string', description: '这个梗出自哪个会话（group:群号），可选' }
      },
      required: ['note']
    },
    async execute(ctx, args = {}) {
      try {
        const s = settings();
        const note = String(args.note ?? '').trim();
        const variants = Array.isArray(args.variants) ? args.variants.map((v) => String(v).trim()).filter(Boolean).slice(0, 10) : [];
        const primary = String(args.text ?? args.name ?? '').trim();
        if (!note) return err('note（含义/使用场景）不能为空：必须用一句话说明这个梗是什么意思、什么场合用');
        if (!primary && !variants.length) return err('至少要给 text（梗的写法）或 variants');
        const wantText = rebuildText([primary, ...variants].filter(Boolean).join('、'));
        // 显式重新收录一个曾被忽略的写法 → 从忽略名单里移除（明确要求，视为翻案）
        const wantKeys = [keyOf(wantText), ...variants.map((v) => keyOf(v))].filter(Boolean);
        const wasIgnored = wantKeys.filter((k) => ignoredKeys.has(k));
        if (wasIgnored.length) { for (const k of wasIgnored) ignoredKeys.delete(k); saveIgnored(); }
        const level = normLevel(args.level || '中');
        const slots = readSlots(s);
        // ① 候选工作台里已有这条 → 更新它（玩家还会在界面上过目确认）
        const probe = { display: primary || variants[0], variants: variants.map((t) => ({ text: t })) };
        let target = primary ? slotOfCandidate(probe, slots) : null;
        if (!target) {
          const cand = Object.values(state.candidates || {}).find((c) => [keyOf(c.display), ...(c.variants || []).map((v) => keyOf(v.text))].some((k) => k && (k === keyOf(primary) || variants.some((v) => keyOf(v) === k))));
          if (cand) target = slotOfCandidate(cand, slots);
        }
        if (target) {
          if (target.status === '已确认' || target.status === '常驻') {
            return ok({ 位置: `候选工作台第 ${target.n} 条（已由玩家处理）`, 说明: '这条已经人工确认过，我不再改动它。要更新请让玩家在插件界面或正式库表格里改。' });
          }
          const isAutoNote = !target.note || target.note.startsWith('【待你判断】');
          const patch = { text: wantText || target.text, level };
          if (isAutoNote) patch.note = truncate(note, 300);
          writeSlot(target.n, patch);
          return ok({
            位置: `候选工作台第 ${target.n} 条`,
            梗: patch.text,
            '含义/怎么接': isAutoNote ? patch.note : `${target.note}（保留了玩家手写的含义）`,
            强度: level,
            状态: '待确认（等玩家确认）',
            提示: `玩家在「插件」页签的候选工作台里把它改成 已确认 / 常驻 → 会自动归档进正式库（${KB_FILE}）并释放条位。不要在群里问确认。`
          });
        }
        // ② 已经在正式库里的 → 只补空/粗糙的含义与强度，不改状态、不覆盖玩家手写的
        const libHit = libraryFind(primary)
          || library.find((r) => String(r.ming).split(/[、,，/|]/).map((x) => keyOf(x)).some((k) => k && (k === keyOf(primary) || variants.some((v) => keyOf(v) === k))));
        if (libHit) {
          if (libHit.status === '忽略') return ok({ 位置: '正式库', 状态: '已被玩家标为忽略', 说明: '这条梗不要再用。' });
          const isAutoNote = !libHit.note || libHit.note.startsWith('【待你判断】');
          if (isAutoNote) { libHit.note = truncate(note, 400); libHit.level = level; }
          else if (!libHit.level) libHit.level = level;
          saveLibrary();
          return ok({ 位置: '正式库（kb.md）', 梗: libHit.ming, '含义/怎么接': libHit.note, 强度: libHit.level, 状态: libHit.status, 说明: isAutoNote ? '已写入含义与强度。' : '玩家已手写过含义，只做了安全更新。' });
        }
        // ③ 都没有 → 占一条空白工作台条位，交给玩家确认（正式库本身不受条数限制）
        const free = slots.find((x) => !x.filled) || null;
        if (!free) return err('候选工作台 6 条都占满了（正式库不限条数）。请提醒玩家在插件设置里处理几条（改状态即归档并释放条位）后再记。');
        writeSlot(free.n, { text: wantText, note: truncate(note, 300), level, status: '待确认' });
        return ok({
          位置: `候选工作台第 ${free.n} 条（新建）`,
          梗: wantText,
          '含义/怎么接': truncate(note, 300),
          强度: level,
          状态: '待确认',
          提示: `玩家在「插件」页签确认后会归档进正式库（${KB_FILE}）。`
          + (wasIgnored.length ? '（这条曾在忽略名单里，已按你的要求移出）' : '')
        });
      } catch (error) { return err(error?.message ?? String(error)); }
    }
  });

  toolIds.kb = api.registerTool({
    id: 'kb',
    name: '查梗知识库',
    description: '查询梗知识库（含候选工作台里待确认的）：梗、含义/怎么接、强度（轻/中/重）、状态（已确认/常驻/忽略）。用于：有人问某个说法是什么意思、你想知道自己收录过哪些梗、说话前掂量某个梗的强度合不合适。默认只返回已确认的（正式库条数不限）。',
    category: 'knowledge',
    icon: '📚',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '搜索词（梗的写法、含义都能匹配），不填=列出全部' },
        status: { type: 'string', description: '已确认 / 常驻 / 待确认 / 忽略 / 全部，默认只给已确认的' },
        limit: { type: 'number', description: '最多返回几条，默认 20' }
      }
    },
    async execute(ctx, args = {}) {
      try {
        const s = settings();
        const q = keyOf(String(args.query || ''));
        const want = String(args.status || '已确认').trim();
        const limit = Math.max(1, Math.min(50, Number(args.limit) || 20));
        const pool = injectPool(s);
        const pending = readSlots(s)
          .filter((x) => x.filled && x.status === '待确认')
          .map((x) => ({ text: x.text, note: x.note, level: x.level, status: '待确认', from: 'workbench' }));
        const ignored = [...ignoredKeys].map((k) => ({ text: k, note: '已忽略：不进提示词，也不会再作为候选出现', level: '—', status: '忽略', from: 'ignore' }));
        let list;
        if (want === '全部') list = [...pool, ...pending, ...ignored];
        else if (want === '待确认') list = pending;
        else if (want === '忽略') list = ignored;
        else if (want === '常驻') list = pool.filter((x) => x.status === '常驻');
        else list = pool.filter((x) => x.status === '已确认');
        if (q) list = list.filter((x) => keyOf(x.text).includes(q) || keyOf(x.note).includes(q));
        list = list.slice(0, limit);
        if (!list.length) return ok(want === '已确认' ? '梗库里还没有已确认的梗（待确认的可以在 candidates 工具里看，或让玩家在插件界面确认）。' : '没有匹配的梗知识。');
        return ok({
          共: list.length,
          梗知识库: list.map((x) => ({
            梗: x.text,
            '含义/怎么接': x.note,
            强度: x.level,
            状态: x.status,
            来自: x.from === 'kb' ? '正式库' : (x.from === 'ignore' ? '忽略名单' : '候选工作台'),
            最近注入: x.from === 'kb' ? ((libraryFind(x.text) || {}).injectText || '尚未注入') : (x.from === 'ignore' ? '永不注入（已忽略）' : '未归档（确认后才进正式库）')
          })),
          强度口径: '轻=无恶意调侃；中=日常玩梗；重=带脏话、阴阳或冒犯',
          存储位置: `正式库 = ${KB_FILE}（表格，条数不限）；候选工作台 = 插件设置里的「候选梗 1~6」`
        });
      } catch (error) { return err(error?.message ?? String(error)); }
    }
  });
}

// ── 生命周期 ──────────────────────────────────────────────────────────────

export function setup(skillApi) {
  api = skillApi;
  loadOnce();
  loadLibrary();            // 正式库真源 = kb.md（玩家可能直接在文件里改过）
  loadIgnored();            // 忽略名单 = ignored.json（被忽略的写法永不再当候选）
  registerTools();
  const s = settings();
  repairTexts(s);           // 一次性清洗：去掉历史遗留的 @提及 与重复变体
  fileFinishedSlots(s);     // 工作台里已改过状态的 → 归档进正式库并释放条位
  saveLibrary();            // 顺手把表格对齐一次
  refreshStatusFields(s);   // 把「最近注入 / 正式库概况」写进插件页可见的字段
  api?.log?.(`梗知识收录 v4.2 已就绪：阈值 ${s.minCount} 次 / ${s.minSenders} 人，最长 ${s.maxLen === 0 ? '不限制' : s.maxLen} 字；正式库 ${library.length} 条（常驻 ${library.filter((x) => x.status === '常驻').length}），工作台 ${readSlots(s).filter((x) => x.filled).length}/${SLOTS} 条待处理，注入方式=${s.injectMode}`);
}

/** 旧版入口名，兼容用。 */
export function register(skillApi) {
  setup(skillApi);
}

export function activate() {
  loadOnce();
  loadLibrary();
  loadIgnored();
  const s = settings();
  repairTexts(s);
  if (state.meta.lastClusterAt === 0) {
    clusterCounters(s);
    autoFillSlots(s);
    writeState();
  }
  fileFinishedSlots(s);     // 界面上的改动可能发生在插件未运行时
  saveLibrary();
  refreshStatusFields(s);
}

export function deactivate() {
  writeState();
  saveLibrary();
}

export function available() {
  return settings().enabled !== false;
}

export const hooks = {
  /** ① 统计：每次开了会话就顺手把新消息过一遍（含没触发机器人的那些）。 */
  async 'before-context'(ctx = {}) {
    try {
      const s = settings();
      if (!s.enabled) return;
      const chatKey = String(ctx.chatKey || '');
      if (chatKey) pendingChat.set(String(ctx.sessionId || chatKey), chatKey);
      if (pendingChat.size > 50) pendingChat.delete(pendingChat.keys().next().value);
      // 转存本轮触发文本：before-llm-messages 的载荷里没有它们，而"自动命中梗"要用
      const triggerTexts = (Array.isArray(ctx.triggerEntries) ? ctx.triggerEntries : [])
        .map((e) => String(e?.text ?? '')).filter(Boolean);
      if (triggerTexts.length) {
        pendingTriggerTexts.set(String(ctx.sessionId || chatKey), triggerTexts);
        if (pendingTriggerTexts.size > 50) pendingTriggerTexts.delete(pendingTriggerTexts.keys().next().value);
      }
      const store = ctx.store;
      if (!store) return;
      const counted = ingestChat(store, chatKey, s) + sweepOthers(store, s, chatKey);
      const now = Date.now();
      const throttleOk = now - (state.meta.lastClusterAt || 0) > 30000;
      // 没有新消息时也允许"补卡"：玩家刚清空/确认了一张卡，不必干等新消息进来。
      // 但这条路径必须节流（聚类是 O(n²) 量级），且只有确实缺卡时才跑。
      if (!counted) {
        if (!throttleOk) return;
        const slots = readSlots(s);
        const pending = slots.filter((x) => x.filled && x.status === '待确认').length;
        if (!(s.autoFill && slots.some((x) => !x.filled) && pending < s.maxPending)) return;
      }
      pruneCounters(s);
      clusterCounters(s);
      fileFinishedSlots(s);      // 你刚在界面里确认/常驻/忽略的 → 归档进正式库、**释放条位**
      autoFillSlots(s);          // 再用腾出来的条位接新候选
      writeState();
      saveLibrary();             // 同步正式库（kb.md）
      refreshStatusFields(s);    // 插件页可见的「最近注入 / 正式库概况」
    } catch (error) {
      api?.warn?.('梗统计失败：', error?.message ?? error);
    }
  },

  /** ② 提示：把需要写备注/判攻击性的候选放到模型眼前（有冷却与条数上限）。 */
  async 'before-llm-messages'(ctx = {}) {
    try {
      const s = settings();
      if (!s.enabled) return;
      const chatKey = String(ctx.chatKey || pendingChat.get(String(ctx.sessionId || '')) || '');
      const kind = String(chatKey).split(':')[0];
      if (s.scope === 'group' && kind !== 'group') return;
      const now = Date.now();

      // ① 梗进提示词（三选一；「常驻」的条在任何模式下都带）
      //    always：把正式库里已确认 + 常驻的全部带上（随时记得，每轮多花一点 token）
      //    hit   ：常驻的照样带；另外只有这轮真的说到某个已确认的梗，才把那条交给它
      //    off   ：什么都不注入，只靠模型自己调用「查梗知识库」工具
      const pool = injectPool(s);
      if (s.injectMode === 'always') {
        const block = buildKbBlock(pool, s);
        if (block) { appendToTail(ctx.messages, block); markInjected(pool, s); }
      } else if (s.injectMode === 'index') {
        const block = buildIndexBlock(pool, s);
        if (block) { appendToTail(ctx.messages, block); markInjected(pool, s); }
      } else if (s.injectMode === 'hit') {
        const alwaysOn = pool.filter((x) => x.status === '常驻');
        const sessionKey = String(ctx.sessionId || chatKey);
        const texts = pendingTriggerTexts.get(sessionKey) || [];
        pendingTriggerTexts.delete(sessionKey);
        const hits = memeHitsIn(texts, s, pool.filter((x) => x.status === '已确认'));
        const merged = [...alwaysOn, ...hits.filter((h) => !alwaysOn.some((a) => keyOf(a.text) === keyOf(h.text)))];
        if (merged.length) { appendToTail(ctx.messages, buildHitBlock(merged)); markInjected(merged, s); }
      }

      // ② 候选提示（带冷却：防止每轮都把同一批候选塞给模型）
      const lastAt = Number((state.meta.lastInjectAt || {})[chatKey] || 0);
      if (now - lastAt < s.injectCooldownMin * 60000) return;
      if (now - (state.meta.lastClusterAt || 0) > 30000) { clusterCounters(s); writeState(); }
      const slots = readSlots(s);
      const list = freshCandidates(s, slots);
      if (!list.length) return;
      appendToTail(ctx.messages, buildInjection(list, s, slots));
      state.meta.lastInjectAt[chatKey] = now;
      for (const c of list.slice(0, s.injectLimit)) {
        if (state.candidates[c.key]) {
          state.candidates[c.key].promptedAt = now;
          state.candidates[c.key].promptedN = c.totalN;
          if (state.candidates[c.key].status === 'new') state.candidates[c.key].status = 'prompted';
        }
      }
      writeState();
    } catch (error) {
      api?.warn?.('梗候选注入失败：', error?.message ?? error);
    }
  }
};
