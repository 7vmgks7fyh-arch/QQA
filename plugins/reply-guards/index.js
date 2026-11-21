// 回复护栏·复读接梗（确定性型 / plugins/，纯 hooks，不改核心）
//
// 上游是 0.2 散在四处的一批保护：
//   · src/tools.js       定型短句闸门：短句刚回过就不再原样回一遍
//   · src/orchestrator.js NARRATION_RE：拦住"（…）"这类整条旁白
//   · src/prompt.js      detectEcho / 空呼叫提示：群里复读、只 @ 不说话的提示
//   · src/prompt.js      isBareCall：【只是叫了你一声】
// 0.4 里这些都没有（代码与文档 0 命中），但 0.4 给了足够的钩子，所以这里全部
// 用 hooks 重写，**一行核心都不用改**：
//
//   before-context        记下本轮触发文本（before-llm-messages 的载荷里没有）
//   before-llm-messages   往 system 末尾追加提示（空呼叫接上文 / 复读接梗 / 自我复读）
//   before-tool           发送前拦截：返回 {block:true, reason} → 模型看到「错误：…」
//                         然后自己换一句（0.4 的约定，比硬改文本更透明）
//   after-response        记录本轮实际发出的每一条（跨轮去重的事实来源）
//
// 记录落在 data/reply-guards-state.json（重启不丢）。全部是本地字符串比较，
// 不调模型、不花钱、耗时微秒级（钩子有 5 秒超时的约定，这里远够）。

import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../../src/config.js';
import * as promptCore from '../../src/prompt.js';

/**
 * 把护栏提示注入到请求**末尾**（别动 system 前缀，否则整条缓存作废）。
 *
 * ⚠️ 可移植性：`appendDynamicTail` 是较新的 0.4 核心才有的函数。装在旧版上时
 * 命名导入不报错、**调用时**才抛 "is not a function"，插件会整个失效。
 * 所以做存在性回退：有就用核心的，没有就自己追加到最后一条 user 消息。
 */
const appendToSystem = typeof promptCore.appendDynamicTail === 'function'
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

/** 出厂默认值（与 plugin.json 的 settings 保持一致）。 */
const DEFAULTS = {
  enabled: true,
  repeatWindowMin: 10,
  shortLen: 12,
  guardNarration: true,
  echoHint: true,
  echoMinCount: 3,
  echoWindowMin: 10,
  bareCallHint: true,
  selfRepeatHint: true
};

const STATE_FILE = path.join(DATA_DIR, 'reply-guards-state.json');
const MESSAGES_DIR = path.join(DATA_DIR, 'messages');
const MAX_PER_CHAT = 80;      // 每个会话最多记这么多条自己发过的话
const MAX_CHATS = 40;         // 最多记这么多个会话

let api = null;
/** { chatKey: [{ text, norm, at }] } —— 我们最近发出去的话。 */
let sentLog = {};
let loaded = false;
/** 本轮触发文本（before-context 收集，before-llm-messages 消费）。 */
const pendingTrigger = new Map();
/** 本轮已经记过的正文（按会话），保证"一条只记一次"。 */
const recordedNorms = new Map();

function settings() {
  const raw = (api && typeof api.config === 'function' ? api.config() : null) || {};
  const out = { ...DEFAULTS };
  for (const [k, v] of Object.entries(raw)) {
    if (v !== undefined && v !== null) out[k] = v;
  }
  return out;
}

function loadOnce() {
  if (loaded) return;
  loaded = true;
  try {
    const data = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    if (data && typeof data.sent === 'object' && data.sent) sentLog = data.sent;
  } catch { /* 首次运行 */ }
}

function save() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const keys = Object.keys(sentLog);
    if (keys.length > MAX_CHATS) {
      // 只留最近有动静的会话
      const keep = keys
        .map((k) => ({ k, last: Math.max(0, ...(sentLog[k] || []).map((e) => e.at)) }))
        .sort((a, b) => b.last - a.last)
        .slice(0, MAX_CHATS)
        .map((x) => x.k);
      const next = {};
      for (const k of keep) next[k] = sentLog[k];
      sentLog = next;
    }
    const tmp = `${STATE_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ sent: sentLog }), 'utf8');
    fs.renameSync(tmp, STATE_FILE);
  } catch (error) {
    api?.warn?.('护栏状态写入失败：', error?.message ?? error);
  }
}

/** 归一化：去掉标点/空格/大小写差异，只留"话本身"。 */
function normalize(text) {
  return String(text ?? '')
    .replace(/[\s\u3000]/g, '')
    .replace(/[，。！？、；：""''「」『』（）()【】\[\]…~～!?,.;:♡·\-—_*#>]/g, '')
    .toLowerCase();
}

/** 整条就是舞台提示/旁白？ */
const NARRATION_RE = /^[（(【\[][^）)】\]]{0,60}[）)】\]]$/;
const NARRATION_WORD_RE = /^(（?沉默|（?无语|（?翻白眼|（?叹气|本轮结束|心里想|内心os)/i;

function isNarration(text) {
  const t = String(text ?? '').trim();
  if (!t) return true;
  if (NARRATION_RE.test(t)) return true;
  if (/^[（(]/.test(t) && NARRATION_WORD_RE.test(t.replace(/^[（(]/, ''))) return true;
  if (/本轮结束|无需回复|不再回复|（无输出）/.test(t) && t.length <= 30) return true;
  return false;
}

/** 只 @ 了名字、没别的内容（空呼叫）。 */
function isBareCall(text) {
  const raw = String(text ?? '');
  const stripped = raw
    .replace(/\[CQ:at,[^\]]*\]/g, '')
    .replace(/@\S{0,24}/g, '')
    .replace(/小鲸鱼|鲸鱼娘|本鲸|D指导|d指导/g, '')
    .replace(/[\s\u3000，。！？、~～!?,.]/g, '');
  return stripped.length === 0;
}

function chatOf(ctx = {}) {
  return String(ctx.chatKey || ctx.session?.chatKey || '');
}

function chatFile(chatKey) {
  const [kind, id] = String(chatKey || '').split(':');
  if (!kind || !id) return null;
  return path.join(MESSAGES_DIR, `${kind}_${id}.json`);
}

function recentWindow(min) {
  return Math.max(1, Number(min) || 10) * 60000;
}

/** 窗口内我们自己发过的、与 text 同形的记录（最新一条）。 */
function findSelfRepeat(chatKey, text, windowMs) {
  loadOnce();
  const norm = normalize(text);
  if (!norm) return null;
  const now = Date.now();
  const list = sentLog[chatKey] || [];
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const e = list[i];
    if (now - e.at > windowMs) break;
    if (e.norm === norm) return e;
  }
  return null;
}

/** 窗口内同一句发过几次。 */
function selfRepeatCount(chatKey, text, windowMs) {
  loadOnce();
  const norm = normalize(text);
  const now = Date.now();
  return (sentLog[chatKey] || []).filter((e) => e.norm === norm && now - e.at <= windowMs).length;
}

function recordSent(chatKey, texts) {
  loadOnce();
  if (!chatKey) return;
  const now = Date.now();
  const list = sentLog[chatKey] || [];
  for (const t of texts) {
    const text = String(t ?? '').trim();
    if (!text) continue;
    list.push({ text: text.slice(0, 200), norm: normalize(text), at: now });
  }
  sentLog[chatKey] = list.slice(-MAX_PER_CHAT);
  save();
}

/** 群里最近的复读（同一句、多个不同的人）。 */
function detectEcho(chatKey, windowMs, minCount) {
  const file = chatFile(chatKey);
  if (!file) return null;
  let data = null;
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
  const list = Array.isArray(data?.messages) ? data.messages : [];
  const now = Date.now();
  const buckets = new Map();
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const m = list[i];
    if (!m || m.self || m.isPoke) continue;
    const at = Number(m.ts) || 0;
    if (!at || now - at > windowMs) continue;
    const text = String(m.text ?? '').trim();
    if (text.length < 2 || text.length > 30) continue;
    const norm = normalize(text);
    if (norm.length < 2) continue;
    const b = buckets.get(norm) || { text, count: 0, people: new Set() };
    b.count += 1;
    if (m.senderId) b.people.add(String(m.senderId));
    b.text = text;                       // 用最新一条的原始写法
    buckets.set(norm, b);
  }
  let best = null;
  for (const b of buckets.values()) {
    if (b.count < minCount || b.people.size < 2) continue;
    if (!best || b.count > best.count) best = { text: b.text, count: b.count, people: b.people.size };
  }
  return best;
}

// 提示词的注入位置由 prompt.js 的 appendDynamicTail 决定（追加到请求最末尾）：
// 放 system 里会让它后面整段历史都失去缓存命中，放尾部只影响几百 token。
// ── 生命周期 ──────────────────────────────────────────────────────────────

export function setup(a) {
  api = a;
  loadOnce();
}

export function activate() {
  loadOnce();
  api?.log?.(`回复护栏已启用：复读窗口 ${settings().repeatWindowMin} 分钟 · 记着 ${Object.keys(sentLog).length} 个会话的近况`);
}

export function deactivate() {
  save();
}

// ── 钩子 ──────────────────────────────────────────────────────────────────

export const hooks = {
  /** 记下本轮触发文本（只存内存，用完即删）。 */
  async 'before-context'(ctx = {}) {
    try {
      const entries = Array.isArray(ctx.triggerEntries) ? ctx.triggerEntries : [];
      const texts = entries.map((e) => String(e?.text ?? '')).filter(Boolean);
      pendingTrigger.set(String(ctx.sessionId || ctx.chatKey || ''), texts);
      if (pendingTrigger.size > 50) {
        const first = pendingTrigger.keys().next().value;
        pendingTrigger.delete(first);
      }
    } catch { /* 收集失败只是少一条提示 */ }
  },

  /** 提示词侧：空呼叫接上文 / 复读接梗 / 自我复读。 */
  async 'before-llm-messages'(ctx = {}) {
    const s = settings();
    if (s.enabled === false) return;
    const chatKey = chatOf(ctx);
    const key = String(ctx.sessionId || chatKey || '');
    const triggerTexts = pendingTrigger.get(key) || [];
    pendingTrigger.delete(key);

    const tips = [];

    // ① 空呼叫：只 @ 了名字
    if (s.bareCallHint !== false && triggerTexts.length) {
      const meaningful = triggerTexts.filter((t) => !isBareCall(t));
      if (!meaningful.length) {
        tips.push('【只是叫了你一声】这条只是 @ 了你、没有别的内容：不要当打招呼或问"怎么了"，直接接着上文说（有人复读就接梗，有人 @ 你问事就答那件事）。');
      }
    }

    // ② 复读接梗
    if (s.echoHint !== false) {
      const echo = detectEcho(chatKey, recentWindow(s.echoWindowMin), Math.max(2, Number(s.echoMinCount) || 3));
      if (echo) {
        tips.push(`【群里在复读】「${echo.text}」已被 ${echo.people} 个人刷了 ${echo.count} 次：可以接一句梗（换个角度、加一层意思），但别原样复读，也别为了接梗硬凑。`);
      }
    }

    // ③ 自我复读提醒（拦下来之后别再撞一次）
    if (s.selfRepeatHint !== false && triggerTexts.length) {
      for (const t of triggerTexts) {
        const n = selfRepeatCount(chatKey, t, recentWindow(s.repeatWindowMin));
        if (n >= 2) {
          tips.push(`【别重复自己】「${String(t).slice(0, 20)}」这句你最近已经说过 ${n} 次了，换个说法。`);
          break;
        }
      }
    }

    if (tips.length) appendToSystem(ctx.messages, tips.join('\n'));
  },

  /**
   * 发送前拦截。
   * 返回 {block:true, reason} → 工具调用被拒，模型看到「错误：reason」，
   * 可以自己改写重发（这比偷偷改文本更透明，也让模型学到"别复读"）。
   */
  async 'before-tool'(ctx = {}) {
    const s = settings();
    if (s.enabled === false) return;
    const tool = String(ctx.toolName || '');
    if (tool !== 'send_message' && tool !== 'send_to') return;

    let args = null;
    try { args = api?.utils?.safeJsonParse?.(ctx.argsRaw, null) ?? JSON.parse(ctx.argsRaw || '{}'); } catch { return; }
    const raw = args?.messages;
    const texts = (Array.isArray(raw) ? raw : [raw]).map((t) => String(t ?? '')).filter((t) => t.trim());
    if (!texts.length) return;

    const chatKey = tool === 'send_to' ? String(args?.targetChatKey || chatOf(ctx)) : chatOf(ctx);
    const windowMs = recentWindow(s.repeatWindowMin);
    const shortLen = Math.max(2, Number(s.shortLen) || 12);

    for (const text of texts) {
      // ① 旁白/动作描写：整条都是舞台提示
      if (s.guardNarration !== false && isNarration(text)) {
        return {
          block: true,
          reason: `「${text.slice(0, 30)}」整条都是旁白/动作描写，群里没人看得见这种东西。直接说你真要说的话（可以只发一个「？」或一个表情）。`
        };
      }
      // ② 复读自己：窗口内一模一样
      const prev = findSelfRepeat(chatKey, text, windowMs);
      if (prev) {
        const mins = Math.max(1, Math.round((Date.now() - prev.at) / 60000));
        const kind = normalize(text).length <= shortLen ? '这句定型短句' : '这句';
        return {
          block: true,
          reason: `${kind}你 ${mins} 分钟前刚发过（「${prev.text.slice(0, 30)}」）。换一种说法，或者这次干脆别发——同一句话重复第二遍只会显得掉线。`
        };
      }
    }
    return undefined;
  },

  /** 工具调用成功后记录（唯一真源：只有真发出去的才记，避免"记录两次"）。 */
  async 'after-tool'(ctx = {}) {
    const s = settings();
    if (s.enabled === false) return;
    const tool = String(ctx.toolName || '');
    if (tool !== 'send_message' && tool !== 'send_to') return;
    if (ctx.result?.isError) return;                    // 发送失败的不记（下次还得能发）
    try {
      const args = api?.utils?.safeJsonParse?.(ctx.argsRaw, null) ?? JSON.parse(ctx.argsRaw || '{}');
      const raw = args?.messages;
      const texts = (Array.isArray(raw) ? raw : [raw]).map((t) => String(t ?? '')).filter((t) => t.trim());
      const chatKey = tool === 'send_to' ? String(args?.targetChatKey || chatOf(ctx)) : chatOf(ctx);
      if (!texts.length) return;
      recordSent(chatKey, texts);
      const sid = String(ctx.session?.id || '');
      if (sid) {
        const set = recordedNorms.get(sid) || new Set();
        for (const t of texts) set.add(normalize(t));
        recordedNorms.set(sid, set);
      }
    } catch { /* 记录失败不影响对话 */ }
  },

  /** 本轮收尾：补记那些没走工具记录路径的（例如自动分条），然后清掉本轮的标记。 */
  async 'after-response'(ctx = {}) {
    const s = settings();
    if (s.enabled === false) return;
    try {
      const chatKey = chatOf(ctx);
      const sid = String(ctx.session?.id || '');
      const seen = recordedNorms.get(sid) || new Set();
      const sent = Array.isArray(ctx.session?.sent) ? ctx.session.sent : [];
      const fresh = [];
      for (const x of sent) {
        const text = typeof x === 'string' ? x : x?.text;
        if (!text || !String(text).trim()) continue;
        if (seen.has(normalize(text))) continue;        // 已经由 after-tool 记过
        fresh.push(text);
      }
      if (fresh.length) recordSent(chatKey, fresh);
      if (sid) recordedNorms.delete(sid);               // 一轮结束，标记作废
    } catch { /* 记录失败不影响对话 */ }
  }
};

// ── 能力：给 UI/技能看状态 ────────────────────────────────────────────────

export const providers = {
  'reply.guard-state': () => {
    loadOnce();
    return {
      ok: true,
      settings: settings(),
      chats: Object.keys(sentLog).length,
      recent: Object.fromEntries(Object.entries(sentLog).map(([k, v]) => [k, (v || []).slice(-5).map((e) => e.text)]))
    };
  },
  'reply.echo-state': (args = {}) => {
    const s = settings();
    const chatKey = String(args?.chatKey || '');
    if (!chatKey) return { ok: false, error: '需要 chatKey' };
    const echo = detectEcho(chatKey, recentWindow(args?.windowMin || s.echoWindowMin), Math.max(2, Number(args?.minCount || s.echoMinCount) || 3));
    return { ok: true, echo };
  }
};
