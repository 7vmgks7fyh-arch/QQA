// plugins/group-timeline/index.js
// ─────────────────────────────────────────────────────────────────────────────
// 群时间线（group-timeline）v3
//
// 做什么：
//   按周期（或手动）把群聊存档 → 导出成规范 JSON → 一次调用同时产出「短总结 + 长总结」
//   → 生成静态时间线网站（首页总览 + 每个群一个子页）→ 记录哪些时间段已经被总结过。
//
// 为什么是 plugins/（确定性型）：
//   触发时机是死条件（到点就跑 / 设置里点一下就跑），不需要模型理解人话，
//   按文档三问的第一问归到确定性型；总结要动脑子是流程内部的一步，
//   不改变“谁决定何时执行”。对外提供 timeline.export 能力供其它技能触发。
//
// v3 变更（2026-09，本次）：
//   · 站点美术重做 + 回到顶部按钮 / 阅读进度 / 快捷键 / 导出 PDF（详见 template.js）
//   · **模板自包含**：CSS 与浏览器端脚本内嵌在 template.js，site.css / site-client.js
//     缺失也能正常出站（这两个文件现在只是「可覆盖的自定义层」）
//   · **别人装上就能用**：首次启用即产出可看的网站、同步自检并打印可操作的下一步指引；
//     没有存档 / 没配模型 / 没有发送白名单时，日志里直接说清该怎么修
//   · 会话名兜底：控制台接口不可用时，退回读群存档里的元信息
//   · 注册时自检产物目录可写（装到只读目录这类硬故障，启动就能看见）
//
// 硬约束（对照 skill-reference.md §14）：
//   · available() 同步；配置一律执行时用 cfg() 读
//   · 定时器 activate 建、deactivate/dispose 清
//   · 失败全部写 state.json 并打日志，不静默
//   · 发消息走控制台官方接口（带白名单校验），默认关闭
//
// 产物（数据目录 data/group-timeline/ 下）：
//   exports/<会话>/<起>-<止>.json   每期一份规范化群聊记录 JSON
//   site/index.html                 首页（总览曲线 / 日期跳转 / 搜索 / 排行榜）
//   site/group_<群号>.html          每个群一个子页
//   site/data.json                  网站主数据（机器可读）
//   state.json                      上次运行状态 / token 用量 / 最近错误
// ─────────────────────────────────────────────────────────────────────────────
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getConfig, DATA_DIR } from '../../src/config.js';
import { setSkillConfig } from '../../src/skills/config.js';
// ⚠️ 所有 ./ 相对模块的动态 import 都带 ?t=Date.now()：Node 的 ESM 实例一旦加载
//    就无法在进程内清除，热重载时被 import 的子模块会一直停在旧版（这个坑踩过三次：
//    旧 site-client → 页面空白、旧公网服务 → 公网页串群、旧 share/local → 面板不更新）。
// 分享密钥的生成与校验（纯函数，放在 share/ 里；服务与隧道是懒加载的）
import { newToken, isValidToken } from './share/util.js';
// ⚠️ 这里刻意用「命名空间导入」而不是 `import { renderPage, composeCss } from './template.js'`：
//    Node 的 ESM 模块实例一旦加载就**无法在进程内清除**（只有换 worker 才行）。
//    热重载时加载器给 index.js 加了 ?t= 时间戳，但 template.js 是用裸路径导入的，
//    于是应用进程里可能一直留着**旧版 template.js**。命名导入在这种情况下会直接抛
//    「does not provide an export named 'composeCss'」，整个插件加载失败、退回旧版本；
//    换成命名空间导入 + 运行时兜底，就不会因为模板升级而把插件打挂。
import * as tpl from './template.js';

// 从命名空间里取，缺失时有默认值兜底（见上面的说明）。
const SITE_CSS = typeof tpl.SITE_CSS === 'string' ? tpl.SITE_CSS : '';
const SITE_CLIENT = typeof tpl.SITE_CLIENT === 'string' ? tpl.SITE_CLIENT : '';
const SITE_VERSION = String(tpl.SITE_VERSION || '3.0.0');
const PLUGIN_ID = String(tpl.PLUGIN_ID || 'group-timeline');
const DATA_SCHEMA = String(tpl.DATA_SCHEMA || 'qq-agent.group-timeline/3');

/**
 * 取「当前的」模板模块。
 *
 * 为什么不直接用文件顶部那个静态导入：Node 的 ESM 实例一旦加载就无法在进程内清除。
 * 应用热重载时，loader 给 index.js 加了 ?t= 时间戳，但 index.js 里 `import * as tpl`
 * 用的是裸路径 —— 于是应用进程里可能一直是**旧版 template.js**。后果是
 * 「插件代码升级了，但生成的页面还是老样子」，甚至拿到带 bug 的旧脚本、页面直接空白。
 *
 * 这里用一个带时间戳的显式 URL 再 import 一次：它一定能拿到磁盘上的最新模板
 * （URL 不同 = 模块实例不同）。失败了就退回静态导入，绝不因此让插件挂掉。
 */
async function currentTemplate() {
  try {
    const fresh = await import(`${assetURL('template.js').href}?t=${Date.now()}`);
    if (typeof fresh.renderPage === 'function' && typeof fresh.SITE_CLIENT === 'string') return fresh;
  } catch (error) {
    api?.warn(`读取最新 template.js 失败（改用已加载的版本）：${error?.message ?? error}`);
  }
  return null;
}

/**
 * 样式组装：内嵌基础样式 + 可选的 site.css 补丁层。
 *
 * 以前这段在 template.js 里导出为 composeCss。放到 index.js 的好处是：
 * 就算应用进程里缓存着旧版 template.js（见文件头的说明），样式组装照样工作。
 * 也保留「完全自定义」的口子：site.css 以 @replace 注释标记开头时整份顶掉基础样式。
 */
function composeCss(patch, baseCss = SITE_CSS) {
  const p = String(patch ?? '');
  if (!p.trim()) return baseCss;
  if (/^\s*\/\*\s*@replace\s*\*\//.test(p)) return p;
  return `${baseCss}\n\n/* ── site.css 自定义层 ── */\n${p}`;
}

const ID = PLUGIN_ID;
const CAP = 'timeline.export';
const LONG_CAP = 'timeline.longshot';
const SHARE_CAP = 'timeline.share';

const TICK_MS = 15000;          // 每 15 秒检查一次“该不该跑”
const MAX_LOG_CHARS = 12000;    // 喂给模型的聊天记录上限（防爆上下文）
const MAX_MSG_CHARS = 1800;     // 单条群消息长度上限（切块发送，仅在开启发送时用）
const MAX_SEND_CHUNKS = 3;
const EXPORT_PREVIEW_LIMIT = 50;// 子页内嵌的聊天记录预览条数
const SITE_KEEP = 60;           // 每个群最多保留多少期
const LEADERBOARD_TOP = 20;
const MIN_FRESH_MSGS = 3;       // 窗口内新消息少于这个数就跳过（不值得烧一次模型）
const REASON_LABEL = { schedule: '定时', manual: '手动', capability: '调用', direct: '直跑' };
const LONG_KEEP = 40;           // 长图最多保留多少张（按文件数，超了删最旧的）

// ── 模块状态 ────────────────────────────────────────────────────────────────
let cfg = () => ({});
let api = null;
let fetchImpl = null;
let ticker = null;
let tickBusy = false;
let jobBusy = false;
let lastRunAt = 0;
let consolePort = 0;
let chatNames = null;

// ── 路径 ────────────────────────────────────────────────────────────────────
const baseDir = () => path.join(DATA_DIR, 'group-timeline');
const stateFile = () => path.join(baseDir(), 'state.json');
const siteDir = () => path.join(baseDir(), 'site');
const exportDir = () => path.join(baseDir(), 'exports');
const dataFile = () => path.join(siteDir(), 'data.json');
const indexFile = () => path.join(siteDir(), 'index.html');
const longDir = () => path.join(baseDir(), 'longshots');
const longDirOf = (chatKey) => path.join(longDir(), String(chatKey).replace(/[^a-z0-9_]/gi, '_'));
const longStateFile = () => path.join(baseDir(), 'longshots-state.json');
const shareStateFile = () => path.join(baseDir(), 'share.json');
const binDir = () => path.join(baseDir(), 'bin');
const archiveDir = () => path.join(DATA_DIR, 'messages');
const archiveFile = (chatKey) => path.join(archiveDir(), `${String(chatKey).replace(/[^a-z0-9_]/gi, '_')}.json`);

// 插件自己的可选资源（site.css / site-client.js）。用 new URL 而不是字符串拼接：
// 热重载时 index.js 的 URL 带 ?t= 时间戳，字符串拼接会把 ?t= 带进文件名。
const assetURL = (name) => new URL(`./${name}`, import.meta.url);

/**
 * 读可选覆盖资源：读不到就用 template.js 里的内嵌版本。
 * 这条兜底很重要 —— 别人从市场装插件时，只要 index.js + plugin.json + template.js
 * 落地，站点就必须能生成出来，不能因为少一个 css 文件就整个插件失败。
 */
function readAssetOr(name, fallback) {
  try {
    const text = fs.readFileSync(fileURLToPath(assetURL(name)), 'utf8');
    return text.trim() ? text : fallback;
  } catch {
    api?.log?.(`未找到可选资源 ${name}，使用内嵌默认样式/脚本`);
    return fallback;
  }
}

/**
 * 浏览器端脚本：优先读 site-client.js。
 *
 * 三种形态都要照顾到：
 *   ① 不存在 / 空 → 用 template.js 内嵌的 SITE_CLIENT
 *   ② 转发模块（很短，或显式写着 `export default SITE_CLIENT`）→ 直接用内嵌的 SITE_CLIENT
 *   ③ 自定义整份脚本（长长的 IIFE）→ 原样注入
 *
 * 为什么 ② 不真去 import 那个转发模块：Node 的 ESM 实例无法在进程内清除，
 * 应用进程里可能留着**旧版 site-client.js 的实例**。转发模块自己 import
 * template.js 时用的又是裸路径，于是会拿到旧模板、返回旧脚本 —— 表现就是
 * 「页面壳是新的、脚本是旧的，按钮点了没反应」，而且极难查（踩过两次）。
 * 直接取内嵌常量，既拿到最新版，又完全不碰模块缓存。
 *
 * 注意：本模块**不能**再 import site-client.js —— 它会 import 回 template.js，
 * 形成自我转发，注入出来的就是空的。
 */
async function loadClient(embedded = SITE_CLIENT) {
  let text = '';
  try {
    text = fs.readFileSync(fileURLToPath(assetURL('site-client.js')), 'utf8').trim();
  } catch {
    return embedded;
  }
  if (!text) return embedded;

  // 转发层：以显式标记或“默认导出内嵌脚本”为准；命中就直接取内嵌常量（不碰模块缓存）
  const forwarder = text.includes("FORWARDED_FROM = 'template.js#SITE_CLIENT'")
    || /export\s+default\s+SITE_CLIENT\b/.test(text)
    || (text.length < 1500 && /export\s+default\b/.test(text) && text.includes('template.js'));
  if (forwarder) return embedded;

  // 自定义脚本：先用文本；看着像模块（有 export）就走 import 取默认导出
  if (!/\bexport\s+(default|const|function)\b/.test(text)) return text;
  try {
    const mod = await import(`${assetURL('site-client.js').href}?t=${Date.now()}`);
    const value = mod?.default ?? mod?.SITE_CLIENT;
    if (typeof value === 'string' && value.trim()) return value;
    api?.warn('site-client.js 没能给出脚本字符串，已回退到内嵌版本');
  } catch (error) {
    api?.warn(`site-client.js 加载失败（回退内嵌版本）：${error?.message ?? error}`);
  }
  return embedded;
}

// ── 小工具 ──────────────────────────────────────────────────────────────────
function clampInt(v, lo, hi, dflt) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return dflt;
  return Math.min(hi, Math.max(lo, n));
}

function readJson(file, fallback) {
  try {
    let text = fs.readFileSync(file, 'utf8');
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    const parsed = JSON.parse(text);
    return parsed === null || parsed === undefined ? fallback : parsed;
  } catch {
    return fallback;
  }
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

function writeState(patch) {
  try {
    const cur = readJson(stateFile(), {});
    writeJson(stateFile(), { ...cur, ...patch, updatedAt: new Date().toISOString() });
  } catch (error) {
    api?.warn('写 state.json 失败：', error?.message ?? error);
  }
}

/** 本机已存档的群（存档文件名就是 group_<群号>.json）。 */
function archivedGroups() {
  try {
    return fs.readdirSync(archiveDir())
      .filter((f) => /^group_\d+\.json$/.test(f))
      .map((f) => /^group_(\d+)\.json$/.exec(f)[1]);
  } catch {
    return [];
  }
}

function fmtTime(ts) {
  const d = new Date(Number(ts) || Date.now());
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function stamp(ts) {
  const d = new Date(Number(ts) || Date.now());
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

function trunc(s, n) {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n)}…` : t;
}

function escHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function chunkText(text, max) {
  const out = [];
  let cur = '';
  for (const rawLine of String(text ?? '').split('\n')) {
    let line = rawLine;
    while (line.length > max) {
      if (cur) { out.push(cur); cur = ''; }
      out.push(line.slice(0, max));
      line = line.slice(max);
    }
    const next = cur ? `${cur}\n${line}` : line;
    if (next.length > max) { out.push(cur); cur = line; }
    else cur = next;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

// ── 存档读取 ────────────────────────────────────────────────────────────────
function readArchive(chatKey) {
  return readJson(archiveFile(chatKey), null);
}

function readAllMessages(chatKey) {
  const st = readArchive(chatKey);
  const list = Array.isArray(st?.messages) ? st.messages : [];
  return list.slice().sort((a, b) => Number(a.ts) - Number(b.ts));
}

function computeStats(messages) {
  const senders = new Map();
  const hours = new Map();
  let selfCount = 0;
  for (const m of messages) {
    if (m.self) { selfCount += 1; continue; }
    const who = String(m.senderName || m.senderId || '未知');
    senders.set(who, (senders.get(who) || 0) + 1);
    const h = new Date(Number(m.ts) || 0).getHours();
    hours.set(h, (hours.get(h) || 0) + 1);
  }
  const top = [...senders.entries()].sort((a, b) => b[1] - a[1]);
  const busiest = [...hours.entries()].sort((a, b) => b[1] - a[1])[0];
  return {
    messages: messages.length,
    selfMessages: selfCount,
    people: senders.size,
    topSenders: top.slice(0, 5).map(([name, count]) => ({ name, count })),
    busiestHour: busiest ? busiest[0] : null
  };
}

/** 发言数排行榜：按整个存档累计（排除机器人自己），前 N 名。 */
function computeLeaderboard(allMessages) {
  const map = new Map();
  for (const m of allMessages) {
    if (m.self) continue;
    const who = String(m.senderName || m.senderId || '未知');
    map.set(who, (map.get(who) || 0) + 1);
  }
  return [...map.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, LEADERBOARD_TOP)
    .map(([name, count]) => ({ name, count }));
}

function buildLogText(messages, maxChars) {
  // 每行带 [n] 编号：模型按话题切分时要靠它指出「这段是第几条到第几条」
  const lines = messages.map((m, i) => {
    const t = new Date(Number(m.ts) || 0).toLocaleString('zh-CN', { hour12: false });
    const who = m.self ? '机器人' : String(m.senderName || m.senderId || '未知');
    return `[${i + 1}] [${t}] ${who}: ${String(m.text ?? '').replace(/\s+/g, ' ').trim()}`;
  });
  let text = lines.join('\n');
  if (text.length > maxChars) {
    text = `（记录过长，仅保留最近 ${maxChars} 字）\n${text.slice(-maxChars)}`;
  }
  return text;
}

/** 导出一份规范 JSON，返回相对 baseDir 的路径（正斜杠，供页面链接用）。 */
function writeExport(chatKey, { from, to, scannedFrom, scannedTo, stats, messages, summaryShort, summary, summarySource, reason, topics, usage, usageModel }) {
  const safe = String(chatKey).replace(/[^a-z0-9_]/gi, '_');
  const file = path.join(exportDir(), safe, `${stamp(from)}_${stamp(to)}.json`);
  const pt = Number(usage?.prompt_tokens ?? usage?.promptTokens) || 0;
  const ct = Number(usage?.completion_tokens ?? usage?.completionTokens) || 0;
  const payload = {
    schema: DATA_SCHEMA,
    siteVersion: SITE_VERSION,
    chatKey,
    exportedAt: new Date().toISOString(),
    reason,
    window: { from, to, fromISO: new Date(from).toISOString(), toISO: new Date(to).toISOString() },
    scanned: { from: scannedFrom, to: scannedTo },
    stats,
    summaryShort,
    summary,
    summarySource,
    // 这一期花了多少 token、实际用的哪个模型 —— 导出是"完整副本"，
    // 缺了它就没法回头算成本（之前就是这样，历史用量只能靠全局账本）
    usage: (pt || ct) ? { promptTokens: pt, completionTokens: ct, totalTokens: pt + ct } : null,
    usageModel: String(usageModel || ''),
    topics: Array.isArray(topics) ? topics : [],
    messages: messages.map((m) => ({
      ts: Number(m.ts) || 0,
      time: new Date(Number(m.ts) || 0).toISOString(),
      senderId: m.senderId ?? null,
      senderName: m.senderName ?? '',
      self: Boolean(m.self),
      text: String(m.text ?? ''),
      ...(m.reply ? { reply: m.reply } : {})
    }))
  };
  writeJson(file, payload);
  return path.relative(baseDir(), file).split(path.sep).join('/');
}

// ── 模型总结（一次调用同时产出：短总结 + 长总结 + 话题分段）─────────────────
const LENGTH_HINT = {
  '短': '用三五句白话',
  '中': '用 6~10 条要点',
  '长': '分段详细复盘：发生了什么 / 热点话题 / 谁最活跃 / 值得记住的瞬间'
};

/** 拆分标记：行首「短：」或「【短】」（老格式兜底用）。 */
const SHORT_MARK = /(?:^|\n)\s*(?:【短】\s*|短\s*[:：]\s*)/;
const LONG_MARK = /(?:^|\n)\s*(?:【长】\s*|长\s*[:：]\s*)/;

/** 一次调用要求模型输出 JSON：短总结、长总结、话题分段（带消息编号区间）。 */
const JSON_INSTRUCTION = `你是群聊记录分析师。只输出**一个 JSON 对象**，不要输出任何解释、不要用代码块包裹，结构固定为：
{
  "short": "一句话概括（40字以内，不带引号）",
  "long": "- 要点一\\n- 要点二\\n（详细总结，简体中文，每条以「- 」开头）",
  "topics": [
    { "title": "话题名（6~14字，概括这段在聊什么）",
      "from": 起始消息编号, "to": 结束消息编号,
      "summary": "这段聊了什么（40字以内）",
      "points": ["关键点一", "关键点二"] }
  ]
}
话题分段是这个任务的**重点**，规则必须遵守：
· 消息编号就是每行前面的 [n]，必须是真实存在的编号，且 from <= to。
· **每个话题就是一张卡片**：它要能独立看懂 —— 标题说清"在聊什么"，
  summary 和 points 都只写这一段里的内容，不要跟别的话题混着说。
· **连续覆盖、不重叠、不留空隙**：第 1 个话题从 1 开始，
  相邻话题必须首尾相接（上一个的 to + 1 = 下一个的 from），
  最后一个话题的 to 必须等于最后一条消息的编号。
  中间几句闲聊也归到它当时所属的话题里，**不要跳过**。
· 话题 3~8 个：太少等于没切（一件事一整个话题），太多会碎。
  对话换了主题就开一个新话题。
· 只写记录里真实出现的内容，不要编造；拿不准的宁可不写。`;

/** 从模型输出里抠出 JSON（容忍 ```json 包裹、前后废话）。 */
function extractJson(text) {
  const s = String(text ?? '').trim();
  if (!s) return null;
  const tryParse = (t) => { try { return JSON.parse(t); } catch { return null; } };
  const direct = tryParse(s);
  if (direct) return direct;
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(s);
  if (fenced) {
    const v = tryParse(fenced[1].trim());
    if (v) return v;
  }
  // 退一步：从第一个 { 做括号配对（跳过字符串里的花括号）
  const start = s.indexOf('{');
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < s.length; i += 1) {
    const ch = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return tryParse(s.slice(start, i + 1));
    }
  }
  return null;
}

/**
 * ── 正文清洗：把"漏进正文的 JSON"清掉 ─────────────────────────────────────
 *
 * 模型偶尔不守约：明明要求"只输出一个 JSON 对象"，它却把结构片段写进字段值里。
 * 实测到两种，两种都会让页面上直接露出引号和花括号（用户就是这么发现的）：
 *
 *   ① 嵌了一整个对象当值：summary = `{"short":"…","long":"- 要点…"}`
 *      —— 短/长总结都变成了这坨，页面上全是引号。
 *   ② 正文后面拖着结构尾巴：
 *      summary = `- 要点一\n- 要点二", "topics": [{"title":"怼","from":265,"to":291,…
 *      —— 用户看到的就是这一种。
 *
 * 清洗策略（尽量保住人话，只丢结构）：
 *   · 整串就是个 JSON 对象 → 取出里面的 short/long/摘要字段当作正文
 *   · 文字后面跟着 JSON → 只保留 JSON 之前的那段文字
 *   · 整串以 { 或 [ 开头且解析不出来 → 整串丢掉（它本来就不是给人看的）
 *
 * 这些函数也用在**读取旧数据**时（见 loadMaster），所以库里已经存下的脏数据
 * 会在下次重建站点时自动变干净，不用手动改文件。
 */

/** 括号配对扫描：返回 text[from] 对应结构的结束下标（含），跳过字符串里的括号。 */
function matchBracket(text, from) {
  const s = String(text || '');
  const open = s[from];
  if (open !== '{' && open !== '[') return -1;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = from; i < s.length; i += 1) {
    const ch = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '{' || ch === '[') depth += 1;
    else if (ch === '}' || ch === ']') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** 这是不是"JSON 结构的开头"（`{"` / `[{"` / `["`）。 */
function looksLikeJsonStart(s) {
  const t = String(s || '').trimStart();
  return /^\{\s*"/.test(t) || /^\[\s*[\{"]/.test(t);
}

/** 字符串里是否出现了 JSON 结构（用于判断"要不要清洗"）。 */
function hasJsonSmell(s) {
  const t = String(s ?? '');
  return /"\s*(?:topics|title|summary|points|short|long|from|to|count)\s*"\s*:/.test(t)
    || looksLikeJsonStart(t);
}

/**
 * 最后一道兜底：JSON 解析不了（被截断/引号没配对）时，用正则把字段值抠出来。
 * 只认 short/long/summary 这几个正文键，按需要挑一个。
 * 值可能是**没闭合的**（模型被 max_tokens 截断），所以第二种写法要吃到结尾。
 */
function looseField(text, keys) {
  const s = String(text || '');
  const unescape = (raw) => {
    try { return JSON.parse(`"${raw}"`); }
    catch {
      return raw.replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    }
  };
  for (const k of keys) {
    // ① 值有闭合引号
    const closed = new RegExp(`"${k}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`).exec(s);
    if (closed) {
      const v = unescape(closed[1]);
      if (v.trim()) return v;
      continue;
    }
    // ② 值被截断（没有闭合引号）→ 取到结尾
    const open = new RegExp(`"${k}"\\s*:\\s*"([\\s\\S]+)$`).exec(s);
    if (open) {
      const v = unescape(open[1]);
      if (v.trim()) return v;
    }
  }
  return '';
}

/**
 * 捞出来的东西是不是"结构残渣"（不是人话）。
 *
 * 判据刻意保守：短、且含 JSON 的典型符号。中文句子即使带引号也不会短到 8 个字以下
 * 还同时含 `{` `[` `"` 这些符号，所以这个判断不会误伤正常摘要。
 */
function looksLikeJunk(v) {
  const t = String(v ?? '').trim();
  if (!t) return true;
  if (t.length <= 8 && /[{}[\]"]/.test(t)) return true;     // 例如 "{" / `", "` / `[{`
  if (/^[{}[\],:"'\s]+$/.test(t)) return true;              // 只有符号
  return false;
}

/**
 * 从"被 JSON 污染"的字符串里救回正文。
 *
 * 三种输入、三种处理：
 *   ① 有真人话，只是后面/前面粘着结构 → **只保留人话**
 *      `- 要点一\n- 要点二", "topics":[{…}]}` → `- 要点一\n- 要点二`
 *   ② 整串就是结构，但里面有正文字段 → **把字段取出来**
 *      `{"short":"…","long":"- …"}` → 取 short 或 long
 *   ③ 整串就是结构且取不出人话 → **返回空**（让展示层用长摘要兜底），不留残渣
 *
 * ⚠️ 这里的"返回空"和早期版本的"返回空"不是一回事：早期版本会**把有内容的
 *    摘要清空**（踩过坑，靠导出文件才补回来）。现在的规则是"有真人话就必须捞出来，
 *    捞不出来才返回空"，并且由 prose-check.mjs 用真实样本盯着。
 *
 * @param {string} s
 * @param {{prefer?: 'short'|'long'}} [o] 取字段时优先哪个
 */
function cleanProse(s, o = {}) {
  const original = String(s ?? '').trim();
  if (!original) return '';
  // 整串就是 JSON 符号（`{` / `[]` / `", "`）→ 本来就没有内容可救。
  // 这类输入会绕过下面的"结构痕迹"判断（它没有 "key": 这种形态），
  // 所以要在最前面拦掉，否则残渣会被原样带进页面。
  if (looksLikeJunk(original) && /^[{}[\]",:\s]+$/.test(original)) return '';

  /** 只有确认捞出人话才采用；否则交给调用方决定（不要在这里擅自返回原文或空）。 */
  const pick = (out) => {
    const v = String(out ?? '').trim();
    if (!v || looksLikeJunk(v)) return '';
    return v;
  };
  /** 最终交付：捞到人话就用，捞不到就返回空（空表示"这段没救"）。 */
  const done = (out) => pick(out);

  let t = original;
  if (t.startsWith('```')) t = t.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  if (!t) return '';

  const prefer = o.prefer || 'long';
  const pickKeys = prefer === 'short'
    ? ['short', 'summaryShort', 'summary', 'long']
    : ['long', 'summary', 'short'];
  const fromObject = (v) => {
    if (!v || typeof v !== 'object') return '';
    for (const k of pickKeys) {
      const x = v[k];
      if (typeof x === 'string' && x.trim()) return x.trim();
    }
    return '';
  };

  // ① 整串是一个 JSON 值（可能后面还跟着人话）
  if (looksLikeJsonStart(t)) {
    const end = matchBracket(t, 0);
    if (end > 0) {
      const after = t.slice(end + 1).trim();
      let prose = '';
      try { prose = fromObject(JSON.parse(t.slice(0, end + 1))); } catch { /* 用正则兜底 */ }
      if (!prose) prose = looseField(t.slice(0, end + 1), pickKeys);
      const merged = [prose, after].filter(Boolean).join('\n');
      const got = done(merged);
      if (got) return got;
      // 结构里没救出东西，但结构后面有独立的人话 → 用后面的
      const tail = done(after.replace(/^[\s,，;；、]+/, ''));
      return tail || '';
    }
    // 结构没闭合：正则捞字段；捞不到就认输（返回空，不是返回残渣）
    return done(looseField(t, pickKeys));
  }

  // ② 文字后面粘着结构尾巴：只保留结构之前的人话
  const at = t.search(/"\s*(?:topics|title|summary|points|short|long)\s*"\s*:/);
  if (at >= 0) {
    let head = t.slice(0, at);
    // 尾巴一般从 `", "topics"` 这种"多余引号/逗号/花括号"开始，一并削掉
    head = head.replace(/[\s,，、;；]*["'”’\}\]]*[\s,，、;；]*$/, '').trim();
    const got = done(head);
    if (got) return got;
    // 前缀里没文字（整串都是结构）→ 试着整体取字段
    const b = t.indexOf('{');
    if (b >= 0) {
      const e2 = matchBracket(t, b);
      if (e2 > b) {
        try {
          const prose = fromObject(JSON.parse(t.slice(b, e2 + 1)));
          const g2 = done(prose);
          if (g2) return g2;
        } catch { /* 落到正则 */ }
      }
      const loose = done(looseField(t.slice(b), pickKeys));
      if (loose) return loose;
    }
    return '';
  }

  // ③ 没有结构痕迹：原样保留（正常摘要走的就是这条路）
  return original;
}

/**
 * 把模型失败原因翻译成**给用户看的人话**。
 *
 * 为什么不能直接透传：`sum.reason` 是原始异常文本，里面有完整的 API 响应体，例如
 *   `模型 API HTTP 502：{"error":{"message":"Rate limit exceeded...","type":"server_error","param":null,"code":null}}`
 * 它会被写进 `summarySource`，然后出现在网站的胶囊、导出的 JSON、甚至**公网页**上。
 * 既是隐私（暴露用的哪个端点/供应商的错误格式），也很难看。
 *
 * 完整原因仍然写进日志和 state.json（排查要用），只是不上面向用户的字段。
 */
function explainModelFailure(reason) {
  const s = String(reason || '');
  // 措辞刻意不带括号：它会被包进 `统计摘要（…）` 里，
  // 自己再带一层括号就成了 `统计摘要（模型限流（额度用尽））`，读起来很吵。
  if (/rate\s*limit|too many requests|429/i.test(s)) return '模型限流，请稍后重试';
  if (/(^|\D)(502|503|504)(\D|$)/.test(s)) return '模型服务暂时不可用';
  if (/timeout|超时|ETIMEDOUT|aborted/i.test(s)) return '模型响应超时';
  if (/未配置模型|no model/i.test(s)) return '没有配置模型';
  if (/401|403|unauthor|invalid.*key|api key/i.test(s)) return '模型鉴权失败，请检查密钥';
  if (/insufficient|quota|余额|欠费/i.test(s)) return '模型额度不足';
  if (/连接|ECONNREFUSED|ENOTFOUND|fetch failed/i.test(s)) return '连不上模型服务';
  return s ? '模型暂时不可用' : '模型暂时不可用';
}

/**
 * 清洗历史数据里的 `summarySource`。
 *
 * 旧版本把原始异常直接写进去了：
 *   `统计摘要（模型不可用：模型 API HTTP 502：{"error":{"message":"Rate limit ..."}})`
 * 它会出现在网站胶囊、导出 JSON 和**公网页**上 —— 既是隐私（暴露用的哪家端点、
 * 它的错误格式），也很难看。这里换成等价的人话。
 *
 * ⚠️ **必须幂等**：这个函数每次读数据都会跑，而它的输出也会被存回去。
 *    第一版没注意，结果 `统计摘要（模型限流）` 被反复包一层，套成
 *    `统计摘要（模型限流（额度用尽或请求太密））` 这种括号套括号（实测踩到）。
 *    所以判据是"输入里有没有**原始错误特征**"，而不是"见没见过这种文本"。
 */
function sanitizeSource(s) {
  const t = String(s || '').trim();
  if (!t) return '';
  // 已经是人话（无 HTTP 状态码、无 JSON 片段、无"模型不可用："前缀）→ 原样返回
  const looksRaw = /模型 API HTTP \d{3}/.test(t)
    || /"(error|type|param|code)"\s*:/.test(t)
    || /模型不可用[：:]/.test(t);
  if (!looksRaw) return t;
  return `统计摘要（${explainModelFailure(t)}）`;
}

/**
 * 把每条消息都归到某个话题（**话题的意义：每条消息都有归属**）。
 *
 * 模型给的话题区间之间常有空隙（它只标"这段在聊什么"，中间几句闲聊就不管了），
 * 那些消息以前会掉进"其余聊天记录"那张卡里。但话题卡才是给人看的主视图，
 * 所以这里按"就近归属"补齐：
 *   · 落在某个话题区间内 → 归它
 *   · 落在两个话题之间的空隙 → 归**前一个**（闲聊通常延续前一个话题）
 *   · 在第一个话题之前 → 归第一个
 *
 * 注意：优先尊重模型已有的归属，只补它没管到的，不重算全部。
 */
function fillTopicAssignment(topics, preview) {
  const list = Array.isArray(topics) ? topics : [];
  if (!list.length || !Array.isArray(preview) || !preview.length) return preview;
  const n = preview.length;
  for (let i = 0; i < n; i += 1) {
    const msg = preview[i];
    const idx = Number(msg.i) || i + 1;
    // 已经归好了就别动（模型给的归属优先）
    if (Number(msg.topic) > 0 && Number(msg.topic) <= list.length) continue;
    let pick = 0;
    for (let t = 0; t < list.length; t += 1) {
      if (idx >= Number(list[t].from) && idx <= Number(list[t].to)) { pick = t; break; }
      if (idx >= Number(list[t].from)) pick = t;          // 最近的"前一个"话题
    }
    msg.topic = pick + 1;
  }
  return preview;
}

/**
 * 这个标题算不算"坏标题"（旧数据里被写坏的那些）。
 *
 * 出现在历史数据里的三类：
 *   ① 统计元信息：「共 N 条消息，M 人发言」「发言最多：…」「最活跃时段：…」
 *   ② 带聊天痕迹的原始行：`星浔：[引用 jf2543(QQ:…)] 还护着那张招牌呢`
 *   ③ 普通聊天行 / 超长标题：`白羽应要求推荐轻小说：先推《86 -不存在的战区…`
 *
 * 这些一旦落盘就会在卡片上显示成话题标题 —— 又长又带着群友原话。
 * 读取时判出来就丢掉重切（重切一律按时间，不会再抄原文）。
 */
function isStatMetaLine(s) {
  const t = String(s || '').trim();
  if (!t) return true;
  // "标题只有日期"（`9月28日 19:12~19:18`）也是坏标题 —— 等于没标题。
  // 这是早先兜底逻辑的产物，落盘后必须能被判出来重切（否则一直是"话题只有日期"）。
  if (/^\d{1,2}月\d{1,2}日\s+\d{1,2}:\d{2}\s*[~-]\s*\d{1,2}:\d{2}$/.test(t)) return true;
  if (/条消息/.test(t) || /人发言/.test(t) || /发言最多/.test(t)
    || /最活跃时段/.test(t) || /^最近几条/.test(t) || /^共\s*\d+/.test(t)) return true;
  // 话题标题应该是短的；超过 24 字的只可能是抄来的原文
  if (t.length > 24) return true;
  return isChatLine(t);
}

/**
 * 这行像不像"聊天记录原文"（而不是一句总结要点）。
 *
 * 只在**读取旧数据**时用来认脏标题；兜底切分已经不依赖它了
 * （那条路改成按时间均分，从根上不会抄原文）。
 */
function isChatLine(s) {
  const t = String(s || '').trim();
  if (!t) return true;
  if (/\[\s*引用|QQ[:：]\s*\d{4,}|\[reply\]|\[image\]|\[CQ:/i.test(t)) return true;
  // `昵称：内容`（昵称不含空格与标点，长度 1~20）
  const m = /^([^\s：:，。！？、]{1,20})[：:]\s*(\S.*)$/.exec(t);
  if (m) {
    // 排掉"要点：xxx"这种以常见标签词开头的（不是昵称）
    const label = m[1];
    if (/^(议题|要点|结论|总结|建议|原因|后续|背景|结果|重点|主题|话题|说明|备注|注意|今日|昨天|本周|热点|数据|统计)$/.test(label)) {
      return false;
    }
    return true;
  }
  return false;
}

/**
 * 为"没有时间戳的消息列表"合成时间戳。
 *
 * 为什么需要：读取路径上 `messagesPreview` 只有 {i,time,who,text}，没有 ts。
 * 而按时间兜底切话题需要起止时间 —— 没有就只能放弃，于是回退成旧数据
 * （实测就是这样：明明判定出"这些话题都是元信息"，却因为拿不到时间而没重切）。
 * 这里按这一期的 from~to 均匀铺开，只用来算区间的**展示标签**，不参与任何统计。
 */
function deriveTimes(messages, from, to) {
  const list = Array.isArray(messages) ? messages : [];
  const n = list.length;
  const a = Number(from) || 0;
  const b = Number(to) || 0;
  if (!n || !(b > a)) return list;
  const step = (b - a) / Math.max(1, n - 1);
  return list.map((m, i) => (Number(m.ts) > 0 ? m : { ...m, ts: Math.round(a + i * step) }));
}

/**
 * 话题的兜底：模型没给话题时，也要给出**能看的**话题卡。
 *
 * 交付要求是"一天 = 若干卡片 = 各自标题与大纲"，所以标题**不能只是日期**。
 * 做法：按消息时间均分成几段，再从**每一段的真实消息里**提炼标题与大纲：
 *
 *   · 标题 = 「谁：这事的开头几个字」（取该段发言最多的人）
 *   · 大纲 = 该段第一条有内容的话，要点取前 3 条
 *
 * 这是从这一段的原话里取词，不是编造；那些消息本来就列在该卡下面，
 * 把开头一句提到标题上只是让人一眼看懂这段在聊什么。
 *
 * 历史教训（两次都错，别再往回改）：
 *   ① "用摘要里的要点切话题" → 统计摘要附带的原始聊天行被抄成标题
 *      （`白羽应要求推荐轻小说：先推《86…`），又长又乱
 *   ② "标题只写时间范围" → 变成"话题只有日期"，等于没标题
 * 现在是折中：**结构按时间切，标题与大纲取该段原话**。
 *
 * 产出带 `timeOnly: true`（=降级切分）+ `synthesized: true`，
 * 模型恢复后重新生成会被真正的语义话题替换。
 */
function synthesizeTopics({ messageCount = 0, messages = [], segments = 4 } = {}) {
  if (messageCount < 8) return [];
  const list = (Array.isArray(messages) ? messages : []).filter((m) => Number(m.ts) > 0);
  if (list.length < 2) return [];
  const t0 = Number(list[0].ts);
  const t1 = Number(list[list.length - 1].ts);
  if (!(t1 > t0)) return [];

  const parts = Math.max(2, Math.min(6, segments));
  const out = [];
  for (let i = 0; i < parts; i += 1) {
    const from = Math.floor((messageCount * i) / parts) + 1;
    const to = i === parts - 1 ? messageCount : Math.floor((messageCount * (i + 1)) / parts);
    if (to < from) continue;

    // 这一段对应的消息。messages 是整期的预览（条数可能远少于 messageCount），按比例取。
    const ratio = list.length / Math.max(1, messageCount);
    const a = Math.floor((from - 1) * ratio);
    const b = Math.max(a + 1, Math.ceil(to * ratio));
    const seg = list.slice(a, b);

    const segA = t0 + ((t1 - t0) * (from - 1)) / Math.max(1, messageCount);
    const segB = t0 + ((t1 - t0) * to) / Math.max(1, messageCount);
    const range = `${fmtMonthDay(segA)} ${fmtHourMin(segA)}~${fmtHourMin(segB)}`;

    out.push({
      title: segTitle(seg, range),
      from,
      to,
      count: to - from + 1,
      summary: segOutline(seg),
      points: segPoints(seg),
      // 时间范围仍然保留（页面上当副标题显示），只是不再当标题
      timeRange: range,
      synthesized: true,
      timeOnly: true
    });
  }
  return out.length >= 2 ? out : [];
}

/**
 * 去掉消息里的占位符（`[图片]` `[卡片消息]` `[拍一拍]` …），返回真正可读的文本。
 *
 * 返回空串表示"这条消息没有文字内容"。**这类消息不能当标题**——
 * 截图里就出现过标题写成 `空白：[卡片消息]` 的情况（又没信息又难看）。
 */
function textWithoutPlaceholders(s) {
  return String(s || '')
    .replace(/\[[^\]]{0,14}\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 一条消息属于哪种占位符（没有可读文字时用它描述这段在干什么）。 */
function placeholderKind(s) {
  const t = String(s || '');
  if (/\[图片\]|\[动画表情\]|\[表情\]/.test(t)) return '图片';
  if (/\[卡片消息\]|\[链接\]|\[分享\]|\[小程序\]/.test(t)) return '卡片/链接';
  if (/\[拍一拍\]/.test(t)) return '拍一拍';
  if (/\[语音\]|\[视频\]|\[文件\]/.test(t)) return '语音/视频';
  return '';
}

/** 从一段消息里起个标题。取不出真实文字时才用占位符/时间兜底。 */
function segTitle(seg, fallback) {
  const msgs = Array.isArray(seg) ? seg : [];
  if (!msgs.length) return fallback;
  // 该段发言最多的人（并列时取先出现的，符合时间顺序的直觉）
  const tally = new Map();
  for (const m of msgs) {
    const who = String(m.who || m.senderName || '').trim() || '群友';
    tally.set(who, (tally.get(who) || 0) + 1);
  }
  let topWho = '';
  let topN = 0;
  for (const [who, n] of tally) if (n > topN) { topN = n; topWho = who; }

  // ① 优先用这个人说的第一句**有文字**的话
  const said = msgs
    .filter((m) => (String(m.who || m.senderName || '').trim() || '群友') === topWho)
    .map((m) => textWithoutPlaceholders(m.text))
    .filter(Boolean);
  if (said.length) return trunc(`${topWho}：${trunc(said[0], 14)}`, 24);
  const anySaid = msgs.map((m) => textWithoutPlaceholders(m.text)).filter(Boolean);
  if (anySaid.length) return trunc(anySaid[0], 24);

  // ② 整段都是占位符（连续发图 / 连发卡片）→ 用占位符描述它，这本身就是这段的"话题"
  const kinds = new Map();
  for (const m of msgs) {
    const k = placeholderKind(m.text);
    if (k) kinds.set(k, (kinds.get(k) || 0) + 1);
  }
  if (kinds.size) {
    const top = [...kinds.entries()].sort((a, b) => b[1] - a[1])[0];
    return trunc(`${topWho && topWho !== '群友' ? `${topWho} ` : ''}连发 ${top[1]} 条${top[0]}`, 24);
  }
  return fallback;
}

/** 一段的一句话大纲（第一条有文字的消息）。 */
function segOutline(seg) {
  const msgs = (Array.isArray(seg) ? seg : [])
    .map((m) => ({ who: String(m.who || m.senderName || '').trim(), text: textWithoutPlaceholders(m.text) }))
    .filter((m) => m.text);
  if (!msgs.length) return '';
  return trunc(msgs[0].who ? `${msgs[0].who}：${msgs[0].text}` : msgs[0].text, 60);
}

/** 一段的要点（最多 3 条，只收有文字的）。 */
function segPoints(seg) {
  return (Array.isArray(seg) ? seg : [])
    .map((m) => ({ who: String(m.who || m.senderName || '').trim(), text: textWithoutPlaceholders(m.text) }))
    .filter((m) => m.text)
    .slice(0, 3)
    .map((m) => trunc(m.who ? `${m.who}：${m.text}` : m.text, 80));
}

function fmtMonthDay(ts) {
  const d = new Date(Number(ts) || Date.now());
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}
function fmtHourMin(ts) {
  const d = new Date(Number(ts) || Date.now());
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
/** `9月28日 20:17` —— 面板上说"上次生成是什么时候"用。 */
function fmtMonthDayTime(ts) {
  return `${fmtMonthDay(ts)} ${fmtHourMin(ts)}`;
}

/** 归一化话题分段：校验编号、裁剪越界、限制条数与长度。 */
function normalizeTopics(raw, messageCount) {
  const list = Array.isArray(raw) ? raw : [];
  const out = [];
  for (const t of list) {
    if (!t || typeof t !== 'object') continue;
    let from = Math.round(Number(t.from));
    let to = Math.round(Number(t.to));
    if (!Number.isFinite(from) || !Number.isFinite(to)) continue;
    if (to < from) { const tmp = from; from = to; to = tmp; }
    from = Math.max(1, Math.min(messageCount, from));
    to = Math.max(from, Math.min(messageCount, to));
    const title = trunc(String(cleanProse(t.title)).replace(/\s+/g, ' ').trim(), 24);
    if (!title) continue;
    const points = (Array.isArray(t.points) ? t.points : [])
      .map((p) => trunc(String(cleanProse(p, { prefer: 'short' })).replace(/\s+/g, ' ').trim(), 80))
      .filter(Boolean)
      .slice(0, 3);
    out.push({
      title,
      from,
      to,
      count: to - from + 1,
      summary: trunc(String(cleanProse(t.summary, { prefer: 'short' })).replace(/\s+/g, ' ').trim(), 60),
      points,
      // 兜底切出来的话题带这个标记（页面上可以提示"按要点均分"）
      synthesized: t.synthesized === true
    });
    if (out.length >= 8) break;
  }
  return out.sort((a, b) => a.from - b.from);
}

/**
 * 把话题区间修成**连续覆盖**：首尾相接、不留空隙、不重叠。
 *
 * 模型答应"连续覆盖"但经常做不到（实测话题之间有整段空隙，那些消息就没人领）。
 * 这里做确定性修正：按 from 排序后，把每个话题的起点接上一个的终点 +1，
 * 并让最后一个话题收到最后一条消息。
 *
 * 只改边界，不合并/拆分话题 —— 话题的**语义**仍然由模型决定。
 */
function makeTopicsContinuous(topics, messageCount) {
  const list = (Array.isArray(topics) ? topics.slice() : []).sort((a, b) => a.from - b.from);
  if (!list.length) return list;
  let cursor = 1;
  for (const t of list) {
    t.from = Math.max(cursor, 1);
    t.to = Math.max(t.from, Number(t.to) || t.from);
    cursor = t.to + 1;
  }
  // 最后一段收到结尾（模型常把尾巴漏掉）
  const last = list[list.length - 1];
  if (messageCount > 0 && last.to < messageCount) last.to = messageCount;
  for (const t of list) t.count = t.to - t.from + 1;
  return list.filter((t) => t.to >= t.from);
}

/** 短总结统一清洗：去掉“短：/【短】”前缀、列表符号，压成一行并截断。 */
function cleanShort(s, max = 120) {
  let t = cleanProse(s, { prefer: 'short' }).replace(/\s+/g, ' ').trim();
  t = t.replace(/^【短】\s*/i, '').replace(/^短\s*[:：]\s*/i, '');
  t = t.replace(/^[-*·•–—]+\s*/, '');
  return trunc(t.trim(), max);
}

/** 容错解析「短：… 长：…」两段式输出（老格式/模型不听话时兜底）。 */
function splitSummary(text) {
  const t = String(text ?? '').trim();
  const mShort = SHORT_MARK.exec(t);
  const mLong = LONG_MARK.exec(t);
  let short = '';
  let long = '';
  let fromMarker = false;
  if (mShort && mLong && mLong.index > mShort.index) {
    short = cleanShort(t.slice(mShort.index, mLong.index));
    long = t.slice(mLong.index + mLong[0].length).trim();
    fromMarker = true;
  } else if (mShort) {
    short = cleanShort(t.slice(mShort.index));
    long = t.slice(mShort.index + mShort[0].length).trim();
    fromMarker = true;
  }
  if (!short) short = cleanShort(t.split('\n').find((s) => s.trim()) || t, 80);
  if (!long) long = t;

  if (fromMarker) {
    const lines = long.split('\n');
    while (lines.length && !lines[0].trim()) lines.shift();
    if (lines.length && short && cleanShort(lines[0]) === short) lines.shift();
    long = lines.join('\n').trim() || short;
  }
  return { short, long };
}

/** 把逗号/换行分隔的设置项拆成数组。 */
function splitList(s) {
  return String(s || '').split(/[,，\n]/).map((x) => x.trim()).filter(Boolean);
}

/**
 * 读「模型管理」里已接入的提供商（含真实 Key）。
 *
 * ⚠️ 刻意**不自己读 config.json**：数据目录有四种可能（安装目录/data、项目/data、
 * 多开时的 data-N、QQ_AGENT_DATA_DIR 指定的），自己拼路径必然漏；而且提供商的 Key
 * 已经从 `providers[]` 挪到 `dshProviderKeys`，只有 `currentProviders()` 能解出明文。
 * 这个做法与 skills/image-delegate 完全一致。
 */
async function collectModelSources() {
  try {
    const configModule = await import(`../../src/config.js?t=${Date.now()}`);
    const providersModule = await import(`../../src/providers.js?t=${Date.now()}`);
    const appConfig = configModule.getConfig() || {};
    const providers = (providersModule.currentProviders() || []).map((p) => ({
      id: String(p.id || ''),
      name: String(p.displayName || p.id || '未命名提供商'),
      baseUrl: String(p.baseURL || '').trim().replace(/\/+$/, ''),
      apiKey: String(p.apiKey || '').trim(),
      models: (Array.isArray(p.models) ? p.models : [])
        .map((m) => (typeof m === 'string' ? m.trim() : String(m?.id ?? m?.model ?? '').trim()))
        .filter(Boolean)
    })).filter((p) => p.baseUrl && p.models.length);
    const api = appConfig.api || {};
    return {
      ok: true,
      providers,
      host: {
        baseUrl: String(api.baseUrl || '').trim().replace(/\/+$/, ''),
        apiKey: String(api.apiKey || '').trim(),
        model: String(api.model || '').trim()
      }
    };
  } catch (error) {
    return { ok: false, providers: [], host: { baseUrl: '', apiKey: '', model: '' }, error: String(error?.message ?? error) };
  }
}

/**
 * 组装总结用的**候选模型链**（按顺序接力，谁先成功用谁）。
 *
 * 顺序规则，与 skills/image-delegate 同一套：
 *   1. 各提供商按「模型管理」里的顺序 → 每个挑一个模型（受 preferModels 影响）
 *   2. 宿主主设置里的模型那一套（`api.model`）
 *   3. `useProviders` 限定时只保留列出的提供商，并按**你写的顺序**排
 *   4. `preferModels` 把匹配的候选提到前面，并直接用你写的模型名替换该候选的模型
 *
 * 为什么这么做：时间线的总结对模型能力要求不高，但**很怕限流** ——
 * 免费模型一限流整期就降级成统计摘要。所以默认把已接入的模型全排上，
 * 一个不行自动换下一个，用户不用配任何东西。
 */
function buildModelChain(settings, sources) {
  const entries = [];
  const seen = new Set();
  const host = sources.host || {};
  /** @param e {{overrides?: null}} overrides:null 表示"用宿主自己的凭据" */
  const push = (e) => {
    const key = `${e.baseUrl}|${e.model}`.toLowerCase();
    if (!e.baseUrl || !e.model || seen.has(key)) return;
    seen.add(key);
    entries.push(e);
  };

  const wanted = splitList(settings.useProviders).map((s) => s.toLowerCase());
  const providers = sources.providers.filter((p) => {
    if (!wanted.length) return true;
    return wanted.some((w) => p.id.toLowerCase().includes(w) || p.name.toLowerCase().includes(w));
  });
  // useProviders 写了顺序 → 按写的顺序排（rank 小的在前）
  if (wanted.length) {
    const rankOf = (p) => {
      const i = wanted.findIndex((w) => p.id.toLowerCase().includes(w) || p.name.toLowerCase().includes(w));
      return i < 0 ? 999 : i;
    };
    providers.sort((a, b) => rankOf(a) - rankOf(b));
  }

  // preferModels 按顺序匹配：命中的候选提前，并用**你写的那个模型名**替换
  const preferred = splitList(settings.preferModels);

  // ① 优先模型排最前：按你写的顺序，逐个在所有（已过滤的）提供商里找匹配
  if (preferred.length) {
    for (const want of preferred) {
      const w = want.toLowerCase();
      for (const p of providers) {
        const hit = p.models.find((m) => m.toLowerCase() === w)
          || p.models.find((m) => m.toLowerCase().includes(w));
        if (hit) {
          push({
            kind: 'provider',
            label: `指定「${hit}」`,
            baseUrl: p.baseUrl,
            apiKey: p.apiKey,
            model: hit
          });
          break;   // 一个优先项只占一个候选位
        }
      }
    }
  }

  // ② 每个提供商再补上它其余的模型作为接力备选。
  //
  // ⚠️ 关键点：常见情况是**只有 1 个提供商、但它下面挂了十几个模型**。
  //    如果每个提供商只推一个，候选链就只有 1~2 个，一个限流就整期降级 ——
  //    这正是"模型罢工"的根源。所以这里把**所有模型都排上**，一个不行换下一个。
  //    顺序就是「模型管理」里的顺序；想调整就把想用的写进「优先模型」。
  const MAX_CANDIDATES = 24;   // 上限：别让一个挂了的中转站拖到几百次请求
  for (const p of providers) {
    for (const model of p.models) {
      if (entries.length >= MAX_CANDIDATES) break;
      push({
        kind: 'provider',
        label: `提供商「${p.name}」`,
        baseUrl: p.baseUrl,
        apiKey: p.apiKey,
        model
      });
    }
    if (entries.length >= MAX_CANDIDATES) break;
  }

  // 宿主主设置那一套：**不自己拼 baseUrl/apiKey**，而是留一个「用宿主默认」的候选。
  //
  // ⚠️ 这一点踩过：早先手工传 `api.baseUrl + api.apiKey`，结果 401 ——
  //    因为提供商的真实 Key 存在 `dshProviderKeys` 里，`api.apiKey` 常常是空的，
  //    只有宿主自己的 `effectiveApi()`（resolveApiKey）能把它解出来。
  //    所以这里给 overrides: null，由 chatCompletion 走宿主默认那套。
  if (host.baseUrl || host.model) {
    push({
      kind: 'host',
      label: `主设置「${host.model || '默认模型'}」`,
      baseUrl: host.baseUrl || '__host__',
      apiKey: '',
      model: host.model || '__host__',
      overrides: null,
      note: '用宿主自己的凭据'
    });
  }

  return entries;
}

/**
 * 当前会用哪套模型（给状态行/面板用，不发起请求）。
 * 返回 { label, model, count, source }。
 */
function describeModelPlan() {
  const c = cfg();
  const hostModel = String(getConfig()?.api?.model || '');
  const useProviders = String(c.useProviders || '').trim();
  const preferModels = String(c.preferModels || '').trim();
  if (!useProviders && !preferModels) {
    return { model: hostModel, count: 0, source: 'host', label: `跟随主设置（${hostModel || '未配置'}）` };
  }
  const bits = [];
  if (useProviders) bits.push(`只用 ${useProviders}`);
  if (preferModels) bits.push(`优先 ${preferModels}`);
  return { model: preferModels || hostModel, count: 0, source: 'custom', label: bits.join(' · ') };
}

/** 估个费用：宿主配了单价就用，否则按 0 显示（不编造价格）。 */
function estimateCost(promptTokens, completionTokens) {
  const a = getConfig()?.api || {};
  const pin = Number(a.priceInputPerM) || 0;
  const pout = Number(a.priceOutputPerM) || 0;
  if (!pin && !pout) return null;
  return ((promptTokens || 0) / 1e6) * pin + ((completionTokens || 0) / 1e6) * pout;
}

async function summarize({ windowLabel, stats, logText, length, messageCount = 0 }) {
  const model = String(getConfig()?.api?.model || '').trim();
  if (!model) return { ok: false, reason: '未配置模型', usage: null };
  const hint = LENGTH_HINT[length] || LENGTH_HINT['中'];
  const maxTokens = length === '长' ? 2200 : (length === '短' ? 900 : 1500);
  const userContent = `下面是某个 QQ 会话在 ${windowLabel} 的聊天记录。每行前面的 [n] 是消息编号。\n`
    + `统计：共 ${stats.messages} 条消息，${stats.people} 人发言；`
    + `发言最多：${stats.topSenders.map((s) => `${s.name}(${s.count})`).join('、') || '—'}。\n\n`
    + `“long”的篇幅要求：${hint}。\n\n`
    + `--- 聊天记录 ---\n${logText}`;

  try {
    // ── 候选模型链接力 ────────────────────────────────────────────────────
    //
    // 用 `chatCompletion`（**单次**请求）配合**我们自己的 overrides**，
    // 逐个候选试到成功为止。为什么不直接用宿主的 chatCompletionWithRetry：
    // 它只会换 `api.fallbackModels`（用户可能一个都没配），而我们要的是
    // "把「模型管理」里已接入的模型全都当成备选" —— 时间线总结怕的是限流，
    // 不是能力，多几个候选就能显著减少"整期降级成统计摘要"。
    //
    // 每个候选都用宿主自己的 chatCompletion 发（它负责鉴权/超时/解析），
    // 只是把 baseUrl/apiKey/model 换成候选那一套 —— 与 skills/image-delegate 同思路。
    const llm = await import(`../../src/llm.js?t=${Date.now()}`);
    const sources = await collectModelSources();
    const chain = buildModelChain(cfg(), sources);
    if (!sources.ok) {
      api?.warn('读「模型管理」失败，将只用宿主主设置里的模型：', sources.error);
    }
    api?.log(`总结模型候选 ${chain.length} 个：${chain.map((e) => e.model).join(' → ') || '(空，将用宿主主设置)'}`);

    let usedEntry = null;
    const once = async (system, user, temp) => {
      const res = await llm.chatCompletion({
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
        temperature: temp,
        maxTokens
      });
      const raw = res?.message?.content;
      const text = Array.isArray(raw) ? raw.map((p) => p?.text ?? '').join('') : String(raw ?? '');
      return {
        text: String(text ?? '').trim(),
        usage: res?.usage ?? null,
        model: String(res?._usedModel || res?.model || '')
      };
    };

    /** 用某个候选发一次。`overrides === null` 表示"沿用宿主自己的凭据"。 */
    const onceWith = async (entry, system, user, temp) => {
      // ⚠️ entry.overrides === null 时**不要**传 overrides：让宿主用自己的
      //    resolveApiKey() 取真实 Key（提供商的 Key 存在 dshProviderKeys 里，
      //    api.apiKey 往往是空的，自己拼会 401 —— 实测踩过）
      const overrides = entry && entry.overrides !== null
        ? { baseUrl: entry.baseUrl, apiKey: entry.apiKey, model: entry.model, timeoutMs: Number(getConfig()?.api?.timeoutMs) || 180000 }
        : undefined;
      const res = await llm.chatCompletion({
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
        temperature: temp,
        maxTokens,
        ...(overrides ? { overrides } : {})
      });
      const raw = res?.message?.content;
      const text = Array.isArray(raw) ? raw.map((p) => p?.text ?? '').join('') : String(raw ?? '');
      return {
        text: String(text ?? '').trim(),
        usage: res?.usage ?? null,
        model: String(res?._usedModel || res?.model || entry?.model || '')
      };
    };

    /**
     * 候选列表。
     *
     * `buildModelChain` 已经在最后放了一个「用宿主默认凭据」的候选
     * （`overrides: null`）；链为空时补一个同样的 —— 保证任何情况下都有兜底，
     * 也不会出现两个相同的兜底候选。
     */
    const candidates = chain.length ? chain : [{ kind: 'host', label: '主设置', overrides: null }];

    /**
     * 依次接力，直到拿到非空文本。
     *
     * 单个候选失败就换下一个（**不等**）：链本身够长，等待只会让按钮卡住。
     * 全部失败时抛出**最后一个错误**（用户从原因里能看出是限流还是鉴权）。
     */
    const callAny = async (system, user, temp) => {
      let lastError = null;
      for (let ci = 0; ci < candidates.length; ci += 1) {
        const entry = candidates[ci];
        try {
          const r = await onceWith(entry, system, user, temp);
          if (r.text) {
            if (entry) {
              usedEntry = entry;
              api?.log(`总结用的是 ${entry.label}（候选 ${ci + 1}/${candidates.length}）`);
            }
            return r;
          }
          lastError = null;   // 返回空也算这个候选不行，继续下一个
        } catch (error) {
          lastError = error;
          const why = String(error?.message ?? error).slice(0, 70);
          const who = entry ? entry.label : '主设置';
          api?.warn(`候选 ${ci + 1}/${candidates.length}（${who}）失败：${why}`);
        }
      }
      if (lastError) throw lastError;
      return { text: '', usage: null, model: '' };
    };

    // 兼容旧调用点：call 就是 callAny
    const call = callAny;

    // 第一次：正常提示词
    let r = await call(JSON_INSTRUCTION, userContent, 0.4);
    if (!r.text) return { ok: false, reason: '模型连续返回为空', usage: r.usage };
    let parsed = extractJson(r.text);
    let usage = r.usage;

    // 没给出 JSON，或给了但没切出话题 → 追一次「只输出 JSON」的重试
    // （小模型偶发不听话；重试一次的成本远低于丢掉整期的话题分段）
    if (!parsed || !Array.isArray(parsed.topics) || !parsed.topics.length) {
      api?.log?.('模型没按 JSON 输出话题，正在追问一次…');
      try {
        const retry = await call(
          JSON_INSTRUCTION,
          `${userContent}\n\n注意：这次**只允许输出 JSON 本体**，第一个字符必须是 { ，最后一个字符必须是 }，不要任何解释、不要代码块。`,
          0.2
        );
        const p2 = extractJson(retry.text);
        if (p2 && (p2.topics?.length || p2.short || p2.long)) {
          parsed = p2;
          r = retry;
          usage = retry.usage || usage;
        }
      } catch (error) {
        api?.warn('追问 JSON 失败（沿用第一次的结果）：', error?.message ?? error);
      }
    }

    if (parsed && (parsed.short || parsed.long || parsed.topics)) {
      // 走 cleanProse：模型偶尔把 JSON 片段写进 short/long 里（页面上会露引号）
      const short = cleanShort(parsed.short || parsed.long || r.text, 80);
      const long = cleanProse(parsed.long || parsed.short || '') || short;
      const topics = normalizeTopics(parsed.topics, messageCount || stats.messages || 0);
      return { ok: true, short, long, topics, usage, format: 'json', usedModel: r.model || model };
    }

    // 两次都没 JSON：退回老的两段式解析，至少不丢内容
    const parts = splitSummary(r.text);
    return {
      ok: true,
      short: cleanProse(parts.short, { prefer: 'short' }),
      long: cleanProse(parts.long),
      topics: [],
      usage, format: 'text', usedModel: r.model || model
    };
  } catch (error) {
    return { ok: false, reason: String(error?.message ?? error), usage: null };
  }
}

/** 模型不可用时的兜底：纯统计摘要，保证这一期不是空的。 */
function fallbackDigest(stats, messages) {
  const lines = [`共 ${stats.messages} 条消息，${stats.people} 人发言`];
  if (stats.topSenders.length) {
    lines.push(`发言最多：${stats.topSenders.map((s) => `${s.name}(${s.count})`).join('、')}`);
  }
  if (stats.busiestHour !== null) lines.push(`最活跃时段：${stats.busiestHour}:00 起`);
  const picks = messages.filter((m) => !m.self && String(m.text ?? '').trim().length >= 6).slice(-5);
  if (picks.length) {
    lines.push('最近几条：');
    for (const m of picks) lines.push(`· ${String(m.senderName || m.senderId || '')}：${String(m.text).slice(0, 60)}`);
  }
  return lines.join('\n');
}

// ── 控制台接口（仅在开启“发到会话”时使用）────────────────────────────────────
async function findPort() {
  if (consolePort) return consolePort;
  const base = Number(getConfig()?.server?.port) || 3210;
  for (let p = base; p < base + 10; p += 1) {
    try {
      const res = await fetchImpl(`http://127.0.0.1:${p}/api/status`, { signal: AbortSignal.timeout(1200) });
      if (res.ok) { consolePort = p; return p; }
    } catch { /* 下一个 */ }
  }
  return 0;
}

/** 会话显示名：优先问控制台；问不到就退回读存档里的元信息（离线/端口变了也能用）。 */
async function loadChatNames() {
  if (chatNames) return chatNames;
  const map = new Map();
  let fromConsole = false;
  try {
    const port = await findPort();
    if (port) {
      const res = await fetchImpl(`http://127.0.0.1:${port}/api/chats`, { signal: AbortSignal.timeout(4000) });
      const body = await res.json();
      for (const c of Array.isArray(body?.chats) ? body.chats : []) {
        map.set(String(c.key), String(c.chatName || c.key));
      }
      fromConsole = map.size > 0;
    }
  } catch { /* 下面的兜底会补上 */ }

  if (!fromConsole) {
    for (const gid of archivedGroups()) {
      const st = readArchive(`group:${gid}`);
      const label = String(st?.groupName || st?.chatName || st?.name || '').trim();
      if (label) map.set(`group:${gid}`, label);
    }
    if (map.size) api?.log('控制台接口不可用，已从群存档里读取群名兜底');
  }

  // 只有拿到东西才缓存，避免一次失败之后再也试不出来
  if (map.size) chatNames = map;
  return map;
}

/** 走控制台官方发送接口（白名单 + 留档）。默认关闭，只有用户显式打开才走这里。 */
async function postToChat(chatKey, text) {
  const port = await findPort();
  if (!port) return { ok: false, error: '找不到控制台端口（应用服务没起来？）' };
  const token = String(getConfig()?.server?.token || '');
  const url = `http://127.0.0.1:${port}/api/chats/${String(chatKey).replace(':', '_')}/test-send`;
  const headers = { 'content-type': 'application/json' };
  if (token) headers['x-console-token'] = token;
  const chunks = chunkText(text, MAX_MSG_CHARS).slice(0, MAX_SEND_CHUNKS);
  if (!chunks.length) return { ok: false, error: '内容为空' };
  for (const chunk of chunks) {
    try {
      const res = await fetchImpl(url, { method: 'POST', headers, body: JSON.stringify({ text: chunk }) });
      const body = await res.json().catch(() => null);
      if (!res.ok || body?.error) {
        consolePort = 0;
        return { ok: false, error: String(body?.error || `HTTP ${res.status}`) };
      }
    } catch (error) {
      consolePort = 0;
      return { ok: false, error: String(error?.message ?? error) };
    }
  }
  return { ok: true, chunks: chunks.length };
}

// ── 主数据（site/data.json）─────────────────────────────────────────────────
function groupFileOf(chatKey) {
  return `${String(chatKey).replace(/[^a-z0-9_]/gi, '_')}.html`;
}

/** 兼容 v1/v2 数据（顶层 periods、无 summaryShort / scanned）并规整结构。 */
function normalizeMaster(raw) {
  const master = {
    title: String(raw?.title || '群聊时间线'),
    updatedAt: String(raw?.updatedAt || new Date().toISOString()),
    schema: DATA_SCHEMA,
    siteVersion: SITE_VERSION,
    groups: []
  };
  const byKey = new Map();
  const ensure = (chatKey) => {
    if (!byKey.has(chatKey)) {
      byKey.set(chatKey, {
        chatKey,
        label: String(chatKey),
        file: groupFileOf(chatKey),
        leaderboard: [],
        periods: []
      });
      master.groups.push(byKey.get(chatKey));
    }
    return byKey.get(chatKey);
  };

  if (Array.isArray(raw?.groups)) {
    for (const g of raw.groups) {
      if (!g?.chatKey) continue;
      const bucket = ensure(String(g.chatKey));
      if (g.label) bucket.label = String(g.label);
      if (Array.isArray(g.leaderboard)) bucket.leaderboard = g.leaderboard;
      if (Array.isArray(g.periods)) bucket.periods.push(...g.periods);
    }
  }
  if (Array.isArray(raw?.periods)) {
    // v1：平铺的 periods
    for (const p of raw.periods) {
      if (!p?.chatKey) continue;
      ensure(String(p.chatKey)).periods.push(p);
    }
  }

  for (const g of master.groups) {
    g.periods = g.periods.map((p) => {
      const scannedFrom = Number(p.scannedFrom || p.from) || 0;
      const scannedTo = Number(p.scannedTo || p.to) || 0;
      const from = Number(p.contentFrom || p.from) || scannedFrom;
      const to = Number(p.contentTo || p.to) || scannedTo;

      let summary = String(p.summary || '');
      let summaryShort = String(p.summaryShort || '');
      // 修复三类历史数据：
      //   · v1 只有一份长总结（短总结是它的截断，展示会重复）
      //   · v2 初版因正则 bug 没拆开的「短：… 长：…」
      //   · v3 模型把 JSON 结构写进了正文（页面上会露出引号花括号）——
      //     这一步让存量脏数据在重建站点时自动变干净，不用手改 data.json
      if (hasJsonSmell(summary)) summary = cleanProse(summary);
      if (hasJsonSmell(summaryShort)) summaryShort = cleanProse(summaryShort, { prefer: 'short' });
      const shortIsMarked = /^(?:【短】|短\s*[:：])/.test(summaryShort);
      if (summary && (shortIsMarked || SHORT_MARK.test(summary) || LONG_MARK.test(summary))) {
        const parts = splitSummary(summary);
        summary = parts.long;
        if (!summaryShort || shortIsMarked) summaryShort = parts.short;
      }
      summaryShort = cleanShort(summaryShort || trunc(summary, 60));

      return {
        id: String(p.id || `${from}-${to}`),
        from, to, scannedFrom, scannedTo,
        reason: String(p.reason || ''),
        stats: p.stats || { messages: 0, people: 0, topSenders: [], busiestHour: null },
        summaryShort,
        summary,
        // 读取时也洗一遍：旧数据里可能有原始 API 错误体（会出现在公网页上）
        summarySource: sanitizeSource(p.summarySource),
        // 这一期是谁写的、花了多少 token（页面上显示，便于盯住消耗）
        usageModel: String(p.usageModel || ''),
        usage: p.usage && typeof p.usage === 'object'
          ? {
            promptTokens: Number(p.usage.promptTokens ?? p.usage.prompt_tokens) || 0,
            completionTokens: Number(p.usage.completionTokens ?? p.usage.completion_tokens) || 0,
            totalTokens: Number(p.usage.totalTokens) || 0
          }
          : null,
        exportFile: String(p.exportFile || ''),
        messageCount: Number(p.messageCount) || 0,
        // 话题分段。三种来源，优先级从高到低：
        //   ① 数据里存了话题（模型切好的）→ 用，并修成连续覆盖
        //   ② 没存但这一期有内容 → **展示层兜底切一份**（不落盘），
        //      这样"每期都有话题卡"这件事连老数据也成立
        topics: (() => {
          const raw = Array.isArray(p.topics)
            ? p.topics.filter((t) => t && t.title).map((t) => ({
              title: String(cleanProse(t.title)).slice(0, 40),
              from: Number(t.from) || 0,
              to: Number(t.to) || 0,
              count: Number(t.count) || Math.max(0, (Number(t.to) || 0) - (Number(t.from) || 0) + 1),
              summary: String(cleanProse(t.summary, { prefer: 'short' })),
              points: Array.isArray(t.points)
                ? t.points.map((x) => String(cleanProse(x, { prefer: 'short' }))).filter(Boolean).slice(0, 3)
                : [],
              synthesized: t.synthesized === true,
              timeOnly: t.timeOnly === true,
              // 降级切分时的时间范围（标题是内容摘要，时间当副标题）
              timeRange: String(t.timeRange || ''),
              fromTime: String(t.fromTime || ''),
              toTime: String(t.toTime || '')
            }))
            : [];
          const count = Number(p.messageCount) || 0;
          const preview = Array.isArray(p.messagesPreview) ? p.messagesPreview : [];
          // 兜底一律按时间均分（不抄摘要里的原文），所以这里不需要判断摘要类型
          const synth = () => synthesizeTopics({
            messageCount: count,
            // 页面数据里没有 ts，补一份合成时间（只用于区间标签）
            messages: deriveTimes(preview, from, to)
          });
          if (raw.length) {
            // ⚠️ 旧版本（兜底逻辑还没改好时）可能把统计行、聊天行、超长原文
            //    当成了话题标题并落盘。读取时判一遍：**只要有一个坏标题就丢掉重切**
            //    （重切一律按时间，不会抄原文）。这里不再要求"多数是坏"——
            //    实测有一期 7 个话题里混了 3 个坏标题，按"多数"判就漏了。
            const badCount = raw.filter((t) => isStatMetaLine(t.title)).length;
            if (badCount > 0) {
              const s = synth();
              if (s.length) return makeTopicsContinuous(s, count);
              // 重切不出来（消息太少）→ 至少把坏标题截短，别让它撑破卡片
              return makeTopicsContinuous(raw.map((t) => (
                isStatMetaLine(t.title) ? { ...t, title: trunc(t.title, 14) } : t
              )), count);
            }
            return makeTopicsContinuous(raw, count);
          }
          // 没有话题数据 → 展示层兜底切一份（同样只在内存里）
          const s2 = synth();
          return s2.length ? makeTopicsContinuous(s2, count) : raw;
        })(),
        // 话题归属也补齐（老数据里 topic 可能是 0）
        messagesPreview: (() => {
          const prev = Array.isArray(p.messagesPreview) ? p.messagesPreview : [];
          const ts = Array.isArray(p.topics) ? p.topics : [];
          return prev.length && ts.length ? fillTopicAssignment(ts, prev) : prev;
        })()
      };
    }).sort((a, b) => a.from - b.from).slice(-SITE_KEEP);
  }
  return master;
}

function loadMaster() {
  return normalizeMaster(readJson(dataFile(), {}));
}

/**
 * 站点页面要用的"全局用量"信息。
 *
 * 每期胶囊上显示的是**单期**消耗（存在期记录里）；这里给的是**合计**，
 * 放在首页统计卡上 —— 用户最关心的就是"总共花了多少"。
 * 数据来自 state.json 的 usageTotals（跨期累计，重启也不丢）。
 */
function siteUsageInfo() {
  const u = usageSummary();
  if (!u.calls && !u.totalTokens) return null;
  return {
    totalTokens: u.totalTokens,
    promptTokens: u.promptTokens,
    completionTokens: u.completionTokens,
    calls: u.calls,
    cost: u.cost,
    byModel: u.byModel,
    lastRunAt: u.lastRunAt,
    // 总结用的是哪套模型（跟随主设置 / 自定义提供商与优先模型）——面板上要能一眼看出来
    apiSource: describeModelPlan().source,
    apiModel: describeModelPlan().model || String(getConfig()?.api?.model || '')
  };
}

/** 已总结覆盖区间（取该群各期的扫描窗口）。 */
function coverageOf(group) {
  return (group.periods || [])
    .map((p) => [Number(p.scannedFrom || p.from) || 0, Number(p.scannedTo || p.to) || 0])
    .filter(([a, b]) => b > a)
    .sort((a, b) => a[0] - b[0]);
}

// ── 页面生成 ────────────────────────────────────────────────────────────────
function stripPreviews(master) {
  return {
    ...master,
    // 全局用量（首页统计卡用）：合计 token / 调用次数 / 估算费用 / 用的哪套 API
    usage: siteUsageInfo(),
    groups: master.groups.map((g) => ({
      ...g,
      periods: g.periods.map(({ messagesPreview, ...rest }) => rest)
    }))
  };
}

/**
 * 生成/更新「公网版」页面（写进 site/public/）。
 *
 * 为什么不直接把站内子页拿去公网分享：页面里的 <script id="tl-data"> 与客户端导航
 * 会带上**全部群**的 chatKey / 文件名 —— A 群链接的访问者因此能知道还有哪些群、
 * 以及它们的子页文件名。所以公网版单独渲染：数据里只有本群、导航只回分享首页。
 *
 * 产物（都放在 site/public/ 下，不带扩展名，谁都能直接静态服务）：
 *   · index.html           分享首页（只列被分享的群，每条带自己的密钥链接）
 *   · <密钥>.html          该群的公网版页面（数据里只有自己）
 *   · <密钥>.json          该群的数据（只含自己；防止 data.json 泄漏全量）
 *
 * ⚠️ 同时把 site/index.html 也写成分享首页：宿主应用里跑着的 HTTP 服务，
 *    可能因为 Node 的 ESM 模块缓存而停留在旧版实现（这个坑踩过两次）。
 *    把"该给公网看的那份首页"直接落到它必定会读的位置，改不改服务端都能防护住。
 *    私网页面的入口因此挪到 site/home.html。
 */
async function buildPublicPages({ master, render, css, client }) {
  const dir = path.join(siteDir(), 'public');
  const sharing = cfg().sharePublic === true;
  const st = readShareState();
  const groups = sharing ? (st.groups || {}) : {};
  const baseUrl = String(sharePublicUrl || st.publicUrl || '').replace(/\/+$/, '');
  const all = master || loadMaster();

  try { fs.mkdirSync(dir, { recursive: true }); } catch { return { written: 0 }; }

  let written = 0;
  const alive = new Set(['index.html']);
  for (const g of all.groups || []) {
    const info = groups[g.chatKey];
    if (!info?.token || !isValidToken(info.token)) continue;
    alive.add(`${info.token}.html`);
    alive.add(`${info.token}.json`);

    // ① 该群的公网版页面：数据里只有自己，导航只回分享首页
    const solo = { ...g, file: 'index.html', shareUrl: '' };
    const html = render({
      mode: 'group',
      data: {
        title: all.title,
        updatedAt: all.updatedAt,
        group: solo,
        publicShare: {
          selfUrl: baseUrl ? `${baseUrl}/g/${info.token}/` : '/',
          backUrl: baseUrl ? `${baseUrl}/` : '/',
          banner: cfg().shareIncludePreview === true
            ? '只读分享页 · 含聊天记录原文'
            : '只读分享页 · 已隐藏聊天记录原文'
        }
      },
      css, client
    });
    fs.writeFileSync(path.join(dir, `${info.token}.html`), html, 'utf8');

    // ② 该群的数据（只含自己）
    fs.writeFileSync(path.join(dir, `${info.token}.json`), JSON.stringify({
      title: all.title,
      updatedAt: all.updatedAt,
      schema: DATA_SCHEMA,
      siteVersion: SITE_VERSION,
      groups: [solo]
    }, null, 2), 'utf8');
    written += 1;
  }

  // ③ 分享首页（公网入口）：只列被分享的群
  const { renderPublicHome } = await import(`./share/util.js?t=${Date.now()}`);
  const cards = Object.entries(groups).map(([chatKey, info]) => ({
    token: info.token,
    chatKey,
    label: info.label || chatKey,
    file: info.file || '',
    periods: Number(info.periods) || 0,
    people: Number(info.people) || 0,
    updatedAt: Number(info.updatedAt) || 0,
    short: String(info.short || '')
  })).sort((a, b) => b.updatedAt - a.updatedAt);
  const home = renderPublicHome({
    title: String(cfg().siteTitle || '群聊时间线'),
    subtitle: '',
    host: baseUrl,
    cards
  });
  fs.writeFileSync(path.join(dir, 'index.html'), home, 'utf8');
  if (sharing) fs.writeFileSync(indexFile(), home, 'utf8');

  // ④ 清掉已失效密钥对应的文件（换过密钥/群没了）
  try {
    for (const f of fs.readdirSync(dir)) {
      if (alive.has(f)) continue;
      api?.log(`清理过期公网文件：${f}`);
      fs.unlinkSync(path.join(dir, f));
    }
  } catch { /* 忽略 */ }
  api?.log(`公网版页面：写出 ${written} 个群（密钥 ${Object.keys(groups).length} 个）→ ${dir}`);
  return { written };
}

/**
 * 生成/更新整站：首页 + 每个群一个子页 + data.json + 公网版页面，并清理过期子页。
 * 每次都会重新渲染，所以样式/脚本升级后（改 template.js 或 site.css）重新生成即可生效。
 */
async function buildSite(master, title) {
  const dir = siteDir();
  fs.mkdirSync(dir, { recursive: true });

  // 以磁盘上的最新模板为准（见 currentTemplate 的说明）
  const fresh = await currentTemplate();
  const baseCss = (fresh && typeof fresh.SITE_CSS === 'string') ? fresh.SITE_CSS : SITE_CSS;
  const embeddedClient = (fresh && typeof fresh.SITE_CLIENT === 'string') ? fresh.SITE_CLIENT : SITE_CLIENT;
  const render = (fresh && typeof fresh.renderPage === 'function') ? fresh.renderPage : (typeof tpl.renderPage === 'function' ? tpl.renderPage : null);
  if (!render) throw new Error('template.js 缺少 renderPage —— 无法生成站点，请检查插件文件是否完整');

  const css = composeCss(readAssetOr('site.css', ''), baseCss);
  let client = await loadClient(embeddedClient);

  // 最后一道闸：脚本语法编译不过就别写进页面。
  // 页面里的脚本一旦语法错误，整页会变成空白（浏览器只在控制台报一行 SyntaxError），
  // 这种故障对使用者来说完全不可诊断 —— 宁可退回内嵌版本，也不能交出白页。
  if (client !== embeddedClient) {
    try {
      // eslint-disable-next-line no-new-func
      new Function(client);
    } catch (error) {
      api?.warn(`site-client.js 语法错误（${error?.message ?? error}），已改用内嵌脚本`);
      client = embeddedClient;
    }
  }

  master.title = String(title || master.title || '群聊时间线');
  master.updatedAt = new Date().toISOString();
  master.schema = DATA_SCHEMA;
  master.siteVersion = SITE_VERSION;
  // ⚠️ 顺序要紧：分享状态（密钥）必须先落盘，公网版页面才能按密钥生成。
  //    之前先写 data.json、后写 share.json，结果 buildPublicPages 读到的是旧状态、
  //    一个公网页都没生成（首页倒是写出来了）。
  if (cfg().sharePublic === true) {
    try {
      syncShareTokens({ includePreview: cfg().shareIncludePreview === true });
    } catch (error) {
      api?.warn('同步分享密钥失败：', error?.message ?? error);
    }
  }
  writeJson(dataFile(), master);

  // 打开「对外分享」时，给每个群的卡片带上公网链接（方便直接复制发给群友）
  let shareUrls = null;
  if (cfg().sharePublic === true) {
    const st = readShareState();
    shareUrls = (chatKey) => {
      const info = (st.groups || {})[chatKey];
      if (!info?.token) return '';
      const base = String(sharePublicUrl || st.publicUrl || '').replace(/\/+$/, '');
      return base ? `${base}/g/${info.token}/` : '';
    };
  }
  const decorate = (data) => {
    if (!shareUrls) return data;
    return {
      ...data,
      groups: (data.groups || []).map((g) => {
        const u = shareUrls(g.chatKey);
        return u ? { ...g, shareUrl: u } : g;
      })
    };
  };

  // 私网首页（完整版：列出全部群）—— 分享开启时 index.html 要让给分享首页，
  // 所以私网首页落在 home.html，站内链接（brand/返回首页）都指向它。
  const privateHome = render(decorate({
    mode: 'home', data: stripPreviews(master), css, client
  }));
  fs.writeFileSync(path.join(dir, 'home.html'), privateHome, 'utf8');
  if (cfg().sharePublic !== true) fs.writeFileSync(indexFile(), privateHome, 'utf8');
  else writeJson(dataFile(), master);

  const expected = new Set(['index.html', 'home.html', 'data.json']);
  for (const g of master.groups) {
    if (!g.periods.length) continue;
    expected.add(g.file);
    fs.writeFileSync(path.join(dir, g.file), render({
      mode: 'group',
      data: { title: master.title, updatedAt: master.updatedAt, group: g },
      css, client
    }), 'utf8');
  }

  // 公网版页面（只含本群、导航只回分享首页）
  await buildPublicPages({ master, render, css, client });

  // 兜底校验：开着对外分享时，site/index.html 必须与分享首页一致。
  // 宿主应用里跑着的 HTTP 服务可能停在旧版实现（Node 的 ESM 模块缓存），
  // 它会把 site/index.html 当作公网首页返回 —— 那份必须是"只列被分享的群"。
  if (cfg().sharePublic === true) {
    try {
      const pubHome = path.join(dir, 'public', 'index.html');
      if (fs.existsSync(pubHome)) {
        const a = fs.readFileSync(pubHome, 'utf8');
        const b = fs.existsSync(indexFile()) ? fs.readFileSync(indexFile(), 'utf8') : '';
        if (a !== b) {
          fs.writeFileSync(indexFile(), a, 'utf8');
          api?.log('已把 site/index.html 校正为对外分享首页（公网入口）');
        }
      }
    } catch (error) {
      api?.warn('校正分享首页失败：', error?.message ?? error);
    }
  }

  // 清掉“这个群已经没有数据”的旧子页，避免首页死链
  try {
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.html')) continue;
      if (expected.has(f)) continue;
      fs.unlinkSync(path.join(dir, f));
      api?.log(`清理过期子页：${f}`);
    }
  } catch { /* 目录读不了就跳过 */ }

  return indexFile();
}

// ── 长图 + 群相册 ──────────────────────────────────────────────────────────
// 自动生成时，把本期的内容渲染成一张竖直长图（PNG）并传进群相册。
//
// 配置语义（v3.4 起只有一条规则，见 albumNameOf）：
//   · 相册名留空 → 完全不渲染长图（省时间也不占磁盘）
//   · 相册名填了 → 生成时间线时自动出图 + 自动传相册
//   · 自动周期上传有 12 小时冷却，防刷爆相册；手动/指令触发不受限
function readLongState() {
  return readJson(longStateFile(), {});
}

function writeLongState(patch) {
  try {
    const cur = readLongState();
    writeJson(longStateFile(), { ...cur, ...patch, updatedAt: new Date().toISOString() });
  } catch (error) {
    api?.warn('写 longshots-state.json 失败：', error?.message ?? error);
  }
}

/** 长图保留策略：每个会话最多 LONG_KEEP 张，超了删最旧的。 */
function pruneLongshots(dir) {
  try {
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.png'))
      .map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs }))
      .sort((a, b) => b.t - a.t);
    for (const { f } of files.slice(LONG_KEEP)) fs.unlinkSync(path.join(dir, f));
  } catch { /* 目录不存在或读不了就跳过 */ }
}

/**
 * 为一次运行生成「新生成的那几期」的长图。
 * @returns {Promise<{ok:boolean, path?:string, bytes?:number, periods?:number, renderer?:string,
 *                    note?:string, error?:string, album?:object, uploaded?:boolean}>}
 */
async function buildLongshot(chatKey, { label = '', records = [], config, context = [] } = {}) {
  const fresh = (records || []).filter(Boolean);
  if (!fresh.length) return { ok: false, error: '本期没有新生成的内容，不需要长图' };

  let out = null;
  try {
    const mod = await import(`./longshot/index.js?t=${Date.now()}`);
    out = mod.renderLongshot({
      chat: { chatKey, label },
      periods: fresh.sort((a, b) => a.from - b.from),
      context,
      title: String(config.siteTitle || '群聊时间线'),
      options: {
        // 长图的排版参数不再暴露成设置项：默认值就是大多数群合适的样子。
        // 想调的人在 config.json 里写 longshotSummaryLines / longshotMessages / longshotTopics 仍然生效。
        maxSummaryLines: clampInt(config.longshotSummaryLines, 1, 20, 6),
        maxMessages: clampInt(config.longshotMessages, 0, 20, 6),
        maxTopics: clampInt(config.longshotTopics, 1, 8, 5),
        browserPath: String(config.longshotBrowser || '').trim()
      }
    });
  } catch (error) {
    return { ok: false, error: `长图渲染失败：${error?.message ?? error}` };
  }

  let file = '';
  try {
    const dir = longDirOf(chatKey);
    fs.mkdirSync(dir, { recursive: true });
    file = path.join(dir, `${stamp(Date.now())}-${fresh.length}p.png`);
    fs.writeFileSync(file, out.buffer);
    pruneLongshots(dir);
  } catch (error) {
    return { ok: false, error: `长图写入失败：${error?.message ?? error}` };
  }

  return {
    ok: true,
    path: file,
    bytes: out.buffer.length,
    periods: fresh.length,
    renderer: out.renderer,
    width: out.width,
    height: out.height,
    note: out.note || ''
  };
}

/**
 * 相册名就是长图的**总开关**（v3.4 起的配置语义）。
 *
 * 为什么改成这样：原来需要用户同时理解「生成长图」「长图同步传进群相册」「相册名」
 * 三个开关的相互作用，还出现过"开了生图但没填相册名、于是传不出去"的困惑。
 * 现在只有一条规则：
 *   · 相册名留空     → 彻底不生成长图（省时间也不占磁盘）
 *   · 相册名填了     → 生成时间线时自动出长图，并自动传进这个相册
 */
function albumNameOf(config = {}) {
  const name = String(config.longshotAlbum || '').trim();
  if (name) return name;
  // 兼容旧配置：老版本用 longshotEnabled + longshotToAlbum + 相册名 三个键。
  // 老用户只要曾经开过生图，就别因为改名而突然不出图了。
  if (config.longshotEnabled === true || config.longshotToAlbum === true) return '__AUTO__';
  return '';
}

/** 是否要生成长图。 */
function longshotWanted(config = {}) {
  return albumNameOf(config) !== '';
}

/** 按配置决定要不要传相册，并执行。 */
async function maybeUploadLongshot(chatKey, shot, { config, manual = false } = {}) {
  if (!shot?.ok) return { uploaded: false, skipped: '没有可上传的长图' };
  const albumName = albumNameOf(config);
  if (!albumName) return { uploaded: false, skipped: '未填相册名（等于不出长图）' };

  const kind = String(chatKey).split(':')[0];
  if (kind !== 'group') return { uploaded: false, skipped: '只有群才有相册' };

  const state = readLongState();
  // v3.4 起「自动传相册的最小间隔」不再是配置项：手动/指令触发一律直接传，
  // 自动周期触发用固定的 12 小时兜底，避免把相册刷爆。
  const cooldown = manual ? 0 : 720 * 60000;
  const last = Number(state.lastUploadAt?.[chatKey]) || 0;
  if (cooldown > 0 && Date.now() - last < cooldown) {
    const mins = Math.ceil((cooldown - (Date.now() - last)) / 60000);
    return { uploaded: false, skipped: `距上次上传还不到 ${Math.round(cooldown / 60000)} 分钟（还要等约 ${mins} 分钟）` };
  }

  try {
    const { resolveOnebotHttp, uploadToAlbum } = await import(`./album.js?t=${Date.now()}`);
    const conn = resolveOnebotHttp(getConfig() || {});
    const r = await uploadToAlbum(conn, {
      groupId: String(chatKey).split(':')[1],
      file: shot.path,
      // '__AUTO__' 表示"留空相册名"，交给上传逻辑：只有一个相册就用它，多个则不猜
      albumName: albumName === '__AUTO__' ? '' : albumName
    });
    if (!r.ok) {
      api?.warn(`长图传相册失败（${chatKey}）：${r.error}`);
      return { uploaded: false, error: r.error, albums: r.albums || [] };
    }
    const map = { ...(state.lastUploadAt || {}) };
    map[chatKey] = Date.now();
    writeLongState({ lastUploadAt: map });
    api?.log(`长图已传进相册「${r.album?.name}」：${chatKey}${r.note ? `（${r.note}）` : ''}`);
    return { uploaded: true, album: r.album, note: r.note || '' };
  } catch (error) {
    api?.warn(`长图传相册异常（${chatKey}）：${error?.message ?? error}`);
    return { uploaded: false, error: String(error?.message ?? error) };
  }
}

// ── 只出长图（不烧模型、不发消息）────────────────────────────────────────────
/**
 * 手动/能力触发：把「最近一期」渲染成长图，可选传相册。
 * 不调用模型，所以很快；传相册不受自动上传的冷却限制。
 */
async function runLongshotOnly({ chatKey = '', upload = false, reason = 'manual' } = {}) {
  const config = cfg();
  // 相册名留空 = 明确表示"不要长图"（v3.4 的配置语义），别硬生成
  if (!longshotWanted(config)) {
    return { ok: false, error: '没有配置相册名，等于关闭了长图（在插件设置里填「长图相册名」即可开启）' };
  }
  const master = loadMaster();
  const targets = chatKey
    ? master.groups.filter((g) => g.chatKey === chatKey)
    : master.groups.filter((g) => (g.periods || []).length);
  if (!targets.length) {
    return { ok: false, error: chatKey ? `没有这个会话的数据：${chatKey}` : '还没有任何已总结的期，先跑一期再出长图' };
  }

  const results = [];
  const names = await loadChatNames().catch(() => new Map());
  for (const g of targets) {
    const periods = (g.periods || []).slice(-1);            // 默认只画最新一期
    const context = (g.periods || []).slice(0, -1);
    const shot = await buildLongshot(g.chatKey, {
      label: names.get(g.chatKey) || g.label,
      records: periods,
      context,
      config
    });
    if (!shot.ok) { results.push({ chatKey: g.chatKey, ok: false, error: shot.error }); continue; }
    api?.log(`长图已生成（${g.chatKey}）：${shot.path}（${shot.width}x${shot.height}，${Math.round(shot.bytes / 1024)}KB）`);
    const up = upload ? await maybeUploadLongshot(g.chatKey, shot, { config, manual: true })
      : { uploaded: false, skipped: '未要求上传' };
    results.push({
      chatKey: g.chatKey, ok: true, path: shot.path, width: shot.width, height: shot.height,
      bytes: shot.bytes, renderer: shot.renderer, album: up.album || null,
      uploaded: up.uploaded, error: up.error || '', skipped: up.skipped || ''
    });
  }
  writeState({ lastLongshotAt: Date.now(), lastLongshotReason: REASON_LABEL[reason] || reason, longshotResults: results });
  return { ok: results.some((r) => r.ok), results };
}

// ── 对外分享（每群一个随机密钥 + 隧道发布）──────────────────────────────────
// 安全设计见 share/util.js 与 share/site.js 顶部说明。要点：
//   · 默认关闭；打开才起服务与隧道
//   · 首页只列被分享的群；A 群密钥看不到 B 群
//   · 默认不发布原始聊天记录（公网只放总结/统计/曲线）
//   · 服务只监听回环，公网入口只能走隧道
let shareServer = null;      // { listen(), close(), url(token), port }  对外分享（隧道指向它）
let localServer = null;      // { listen(), close(), url, siteUrl }      本地网站（点链接打开用）
let shareTunnel = null;      // { url, provider, child }
let shareTunnelPort = 0;     // 隧道当前转发到的本地端口（热重载后服务会换端口，靠它发现隧道走偏）
let shareTunnelBusy = false;
let sharePublicUrl = '';

/** 本地网站服务（懒加载，只起一次）。控制台里点链接就靠它给的那个 http 地址。 */
async function ensureLocalServer() {
  if (localServer?.port) return localServer;
  try {
    const { createLocalSite } = await import(`./share/local.js?t=${Date.now()}`);
    localServer = createLocalSite({
      siteDir,
      longDir,
      getInfo: () => {
        const master = loadMaster();
        const st = readShareState();
        const base = String(sharePublicUrl || st.publicUrl || '').replace(/\/+$/, '');
        return {
          title: String(master.title || cfg().siteTitle || '群聊时间线'),
          updatedAt: master.updatedAt,
          publicUrl: base,
          groups: (master.groups || []).map((g) => ({
            chatKey: g.chatKey,
            label: g.label,
            file: g.file,
            periods: (g.periods || []).length,
            shareUrl: base && st.groups?.[g.chatKey]?.token ? `${base}/g/${st.groups[g.chatKey].token}/` : ''
          }))
        };
      },
      log: (m) => api?.log(m)
    });
    await localServer.listen();
    return localServer;
  } catch (error) {
    localServer = null;
    api?.warn('本地网站服务启动失败：', error?.message ?? error);
    return null;
  }
}

/**
 * 本地网站地址（设置页里"点击跳转"用的就是它）。
 * localServer 还没起来时回落到宿主的 /open-site 转发路由（同源 302，一样能打开）。
 */
function localSiteUrl() {
  if (localServer?.siteUrl || localServer?.url) return localServer.siteUrl || localServer.url;
  const port = Number(getConfig()?.server?.port) || 3210;
  return `http://127.0.0.1:${port}/api/skills/${ID}/open-site`;
}

/**
 * "打开时间线网站"点开哪个地址。
 *
 * 规则（v3.4 起）：**开了公网分享就打开公网网址**。
 * 理由：用户点这个按钮，十有八九是想把网址发给别人看 —— 给他一个
 * `127.0.0.1:随机端口` 对本机以外的任何人都没有意义，还得再回设置里找公网地址。
 * 没开公网分享时才退回本机页面（此时也只能本机看）。
 */
function openSiteHref() {
  const st = readShareState();
  const base = String(sharePublicUrl || st.publicUrl || '').replace(/\/+$/, '');
  if (cfg().sharePublic === true && base) return `${base}/`;
  if (localServer?.url) return localServer.siteUrl || localServer.url;   // 服务已就绪：直接用，少一跳
  const port = Number(getConfig()?.server?.port) || 3210;
  return `http://127.0.0.1:${port}/api/skills/${ID}/open-site`;
}

/**
 * 给宿主用：configSchema 里 type:'link' 的项现算地址。
 * 宿主在渲染设置弹窗时会调它 —— 因为本地服务是随机端口，地址只有运行期才知道。
 */
export function linkTarget(key) {
  const k = String(key || '');
  if (k === 'openSite') return openSiteHref();
  return '';
}

/**
 * 给宿主用：configSchema 里 type:'note' 的项现算只读文本。
 *
 * note 块放的是**运行期状态**（累计 token 消耗、正在用哪套 API），
 * 这类文本写不进 manifest，只能现算。这里按 key 分派。
 */
export function noteText(key) {
  const k = String(key || '');
  if (k === 'usageNote') {
    const u = usageSummary();
    const lines = [];
    if (!u.calls && !u.totalTokens) {
      lines.push('还没有消耗 —— 这个插件还没生成过任何一期。');
    } else {
      lines.push(`累计：${usageText(u)}`);
      if (u.lastRunAt) lines.push(`上次生成：${fmtMonthDayTime(u.lastRunAt)}`);
      const models = Object.entries(u.byModel || {})
        .sort((a, b) => (b[1].calls || 0) - (a[1].calls || 0))
        .slice(0, 4);
      if (models.length) {
        lines.push('');
        lines.push('按模型：');
        for (const [m, v] of models) {
          const tot = (v.promptTokens || 0) + (v.completionTokens || 0);
          const c = estimateCost(v.promptTokens || 0, v.completionTokens || 0);
          lines.push(`· ${m} —— ${tot} token / ${v.calls || 0} 次${c === null ? '' : `（约 ¥${c < 0.01 ? c.toFixed(4) : c.toFixed(2)}）`}`);
        }
      }
      // 消耗提醒：按当前节奏粗估一个月要花多少
      if (u.calls >= 3 && u.cost !== null && u.lastRunAt) {
        const perRun = u.cost / Math.max(1, u.calls);
        const intervalMin = clampInt(cfg().intervalMinutes, 1, 60 * 24 * 30, 1440);
        const runsPerDay = (24 * 60) / intervalMin;
        const monthly = perRun * runsPerDay * 30;
        if (monthly > 0) {
          lines.push('');
          lines.push(`⚠️ 按现在「每 ${intervalMin} 分钟一期」的节奏，一个月大约 ¥${monthly.toFixed(2)}（每期约 ¥${perRun.toFixed(4)}）。`
            + '想省就把间隔调长、或把「总结篇幅」调成「短」。');
        }
      }
    }
    return lines.join('\n');
  }
  if (k === 'modelNote') {
    const plan = describeModelPlan();
    const hostModel = String(getConfig()?.api?.model || '(未配置)');
    const c = cfg();
    const head = `当前：${plan.label}`;
    const tips = [
      '',
      '默认什么都不用填：总结会按「模型管理」里的顺序，在已接入的模型之间依次接力 ——',
      '某个模型限流或报错就自动换下一个，所以不用自己配 URL 和 Key。',
      '',
      '· 留空「只用这些提供商」＝ 所有已接入的提供商都参与',
      '· 留空「优先模型」＝ 每个提供商用它列表里的第一个模型',
      `· 主设置里的模型（${hostModel}）永远排在最后兜底`
    ];
    if (plan.source === 'custom') {
      tips.push('', `已按你的设置过滤/排序：${plan.label}`);
    }
    return head + '\n' + tips.join('\n');
  }
  return '';
}

/**
 * 插件卡片上那一行运行态（默认显示"公网地址"）。
 *
 * 用户反馈过："每次生成新的，我都不知道新的公网在哪里" —— 临时域名每次重启都会换，
 * 光写在设置或日志里等于找不到。所以把它钉在插件卡片上，一眼能看到、一键能复制。
 */
export function statusLine() {
  const st = readShareState();
  const base = String(sharePublicUrl || st.publicUrl || '').replace(/\/+$/, '');
  const count = Object.keys(st.groups || {}).length;
  const plan = describeModelPlan();
  // 用量只显示"总数 + 费用"，太长会挤爆卡片；点开设置能看到按模型的明细
  const u = usageSummary();
  const uTxt = u.calls ? `已用 ${usageText(u)}` : '';

  if (cfg().sharePublic === true) {
    if (base) {
      const alive = shareTunnel?.child && shareTunnel.child.exitCode === null;
      const parts = [`公网 ${base}`, `${count} 个群`];
      if (!alive) parts.push('（隧道可能已断，可在设置里刷新）');
      if (uTxt) parts.push(uTxt);
      return parts.join(' · ');
    }
    return `公网未就绪${st.tunnelError ? `：${String(st.tunnelError).slice(0, 60)}` : '（在设置里点「立即启动/刷新对外分享」）'}`;
  }
  const local = localServer?.url || '';
  const parts = [];
  if (local) parts.push(`本地网站 ${local}`);
  if (plan.source === 'custom') parts.push(`总结用：${plan.label}`);
  if (uTxt) parts.push(uTxt);
  return parts.join(' · ');
}

/**
 * 给宿主用：设置面板里的动作按钮（schema 里 type:'action'）。
 *
 * 每个动作都**当场执行并返回一句人话**（前端把它显示在按钮旁边）。
 * 不放"改了配置再等定时器"的中间态 —— 按钮点了就应该有结果。
 */
export async function runAction(key, _args = {}) {
  const k = String(key || '');
  const fail = (m) => { api?.warn(`动作 ${k} 失败：${m}`); return { ok: false, error: m, message: m }; };

  try {
    // ① 立即生成一次
    if (k === 'manualRun') {
      const before = Date.now();
      const r = await trigger('manual');
      const secs = Math.round((Date.now() - before) / 1000);
      const n = Number(r?.generated) || 0;
      if (r?.ok && n > 0) {
        const shots = (r.brief || []).filter((b) => b.longshot).length;
        return {
          ok: true,
          message: `已生成 ${n} 期（耗时 ${secs}s）${shots ? `，长图 ${shots} 张` : ''}`,
          generated: n, total: r.total, done: r.done
        };
      }
      if (r?.ok) return { ok: true, message: `跑完了，但没有新内容需要总结（${r.error || '窗口内新消息太少'}）`, generated: 0 };
      return fail(r?.error || '这一期没有生成内容');
    }

    // ② 刷新公网链接（换临时域名，保留各群密钥）
    if (k === 'refreshShare') {
      if (cfg().sharePublic !== true) return fail('还没打开「对外分享」，先在下面把它打开');
      const r = await publishShare({ force: true });
      if (!r?.ok) return fail(r?.error || '隧道没起来（看日志）');
      return { ok: true, message: `已刷新：${r.publicUrl}`, publicUrl: r.publicUrl };
    }

    // ③ 换新密钥（收回旧链接）
    if (k === 'rotateShare') {
      const info = syncShareTokens({ rotate: true });
      const r = await publishShare({ force: false });
      const base = r?.publicUrl || sharePublicUrl || readShareState().publicUrl || '';
      return {
        ok: true,
        message: `已为 ${info.total || 0} 个群换新密钥，旧链接立即失效${base ? ` · ${base}` : ''}`,
        publicUrl: base
      };
    }

    // ④ 发一条通知试试
    if (k === 'notifyNow') {
      const chatKey = String(cfg().shareNotifyChat || '').trim();
      if (!chatKey) return fail('先在下面填一个会话（例如 group:123456）再发通知');
      const r = await notifyShare({
        config: { ...cfg(), shareNotify: true, shareNotifyChat: chatKey },
        reason: '检查'
      });
      if (r?.sent) return { ok: true, message: `已发送到 ${r.chatKey}` };
      return fail(r?.error || r?.skipped || '发送失败');
    }

    // ⑤ 看看候选模型链 + 挨个测连通性
    if (k === 'checkModels') {
      const sources = await collectModelSources();
      if (!sources.ok) return fail(`读「模型管理」失败：${sources.error}`);
      const chain = buildModelChain(cfg(), sources);
      if (!chain.length) return fail('没有可用的模型（「模型管理」里没接入提供商，主设置里也没配模型）');

      // 冒烟测试：只让每个候选回两个字，尽量少花 token
      const llm = await import(`../../src/llm.js?t=${Date.now()}`);
      const results = [];
      for (const e of chain) {
        let status = '';
        try {
          // overrides:null 的候选 = 用宿主自己的凭据，不能传 overrides
          const useOv = e.overrides !== null;
          const res = await llm.chatCompletion({
            messages: [{ role: 'user', content: '只回复两个字：可以' }],
            maxTokens: 8,
            temperature: 0,
            ...(useOv ? { overrides: { baseUrl: e.baseUrl, apiKey: e.apiKey, model: e.model, timeoutMs: 30000 } } : {})
          });
          const raw = res?.message?.content;
          const text = Array.isArray(raw) ? raw.map((x) => x?.text ?? '').join('') : String(raw ?? '');
          status = text.trim() ? `可用（回了「${text.trim().slice(0, 12)}」）` : '返回空';
        } catch (error) {
          status = `失败：${String(error?.message ?? error).slice(0, 60)}`;
        }
        results.push(`${e.label} → ${status}`);
        api?.log(`候选模型测试：${e.label} → ${status}`);
      }
      const good = results.filter((r) => r.includes('可用')).length;
      return {
        ok: good > 0,
        message: `候选 ${chain.length} 个，可用 ${good} 个：\n${results.join('\n')}`,
        candidates: chain.length,
        available: good
      };
    }

    return fail(`未实现的动作：${k}`);
  } catch (error) {
    return fail(String(error?.message ?? error));
  }
}

/**
 * 供宿主使用：把"本地网站地址"登记出去。
 * 控制台的 /api/skills/group-timeline/open-site 会 302 到它 —— 这样设置弹窗里
 * 的「打开网站」按钮点一下就跳到系统浏览器里的时间线网站。
 */
export { localSiteUrl };

function readShareState() {
  return readJson(shareStateFile(), {});
}

function writeShareState(patch) {
  try {
    const cur = readShareState();
    // ⚠️ 硬护栏：绝不因为"这次算出来是空的"而把磁盘上已有的密钥丢掉。
    //    密钥是已发出去的链接，丢了就再也拿不回来（旧链接全部 404，只能重新发链接）。
    //    合并后如果某个群的密钥会消失，就保留磁盘上的那份。
    if (patch && patch.groups && typeof patch.groups === 'object') {
      const next = { ...patch.groups };
      let kept = 0;
      for (const [key, info] of Object.entries(cur.groups || {})) {
        if (info?.token && !next[key]?.token) { next[key] = info; kept += 1; }
      }
      if (kept) api?.warn(`分享状态合并：保留了 ${kept} 个已有密钥（本次没有算出它们）`);
      patch = { ...patch, groups: next };
    }
    writeJson(shareStateFile(), { ...cur, ...patch, updatedAt: new Date().toISOString() });
  } catch (error) {
    api?.warn('写 share.json 失败：', error?.message ?? error);
  }
}

/** 分享状态：给 HTTP 服务读的那份（含每个群的密钥与可见范围）。 */
function getShareState() {
  const st = readShareState();
  return {
    enabled: st.enabled !== false,
    title: String(cfg().siteTitle || '群聊时间线'),
    subtitle: st.subtitle || '',
    host: st.host || '',
    groups: st.groups || {}
  };
}

/**
 * 让每个群都有密钥（并刷新元信息）。
 * @param {{rotate?:string[]|boolean, includePreview?:boolean}} o
 *   rotate: true = 给所有群换新密钥；字符串数组 = 只换这几个群
 */
function syncShareTokens({ rotate = false, includePreview = false } = {}) {
  const st = readShareState();
  const master = loadMaster();
  const groups = { ...(st.groups || {}) };
  const rotateAll = rotate === true;
  const rotateList = Array.isArray(rotate) ? rotate.map(String) : [];
  let created = 0;
  let rotated = 0;

  // ⚠️ 护栏：算出来一个群都没有、磁盘上却已经有密钥时，**绝不写回**。
  //    曾经因为"读状态失败 → 算出空 → 写回"，把已经发出去的密钥整批清空了
  //    （表现为所有公网链接一夜之间全 404，而且再也拿不回原来的链接）。
  const hasPeriods = master.groups.some((g) => (g.periods || []).length);
  if (!hasPeriods && !rotateAll && !rotateList.length) {
    const kept = Object.keys(groups).length;
    if (kept) api?.warn(`本次没有可发布的群（站点数据可能还没生成），已保留现有 ${kept} 个密钥不动`);
    return { groups, created: 0, rotated: 0, total: kept, skipped: true };
  }

  for (const g of master.groups) {
    if (!(g.periods || []).length) continue;      // 没有内容就不发布
    const key = g.chatKey;
    const prev = groups[key] || {};
    const needNew = !isValidToken(prev.token) || rotateAll || rotateList.includes(key);
    if (needNew) {
      groups[key] = { ...prev, token: newToken(), createdAt: Date.now() };
      if (prev.token) rotated += 1; else created += 1;
    }
    const newest = g.periods[g.periods.length - 1] || {};
    groups[key] = {
      ...groups[key],
      label: String(g.label || key),
      file: String(g.file || ''),
      periods: (g.periods || []).length,
      people: new Set((g.leaderboard || []).map((r) => r.name)).size,
      updatedAt: Number(newest.to) || Date.now(),
      short: String(newest.summaryShort || '').slice(0, 80),
      dir: String(key).replace(/[^a-z0-9_]/gi, '_'),
      includePreview: includePreview === true
    };
  }

  // 群里已经没数据的（被删除/清空）不再发布
  const alive = new Set(master.groups.filter((g) => (g.periods || []).length).map((g) => g.chatKey));
  for (const key of Object.keys(groups)) if (!alive.has(key)) delete groups[key];

  writeShareState({ groups, enabled: true, includePreview: includePreview === true });
  return { groups, created, rotated, total: Object.keys(groups).length };
}

/** 公网链接（没起隧道时返回空）。 */
function shareUrlOf(chatKey) {
  const st = readShareState();
  const info = (st.groups || {})[chatKey];
  if (!info?.token) return '';
  const base = (sharePublicUrl || '').replace(/\/+$/, '');
  return base ? `${base}/g/${info.token}/` : '';
}

/**
 * 起分享服务（懒加载，只起一次）。
 *
 * 用的是插件**自己**的服务（share/site.js），隧道直接指向它 —— 不经过宿主应用的
 * HTTP 服务。原因：宿主进程里那份旧服务实现会被 Node 的 ESM 模块缓存锁在旧版，
 * 我改的路由分支永远不生效（公网页因此带出过别的群）。
 */
async function ensureShareServer() {
  if (shareServer) return shareServer;
  try {
    const { createShareSite } = await import(`./share/site.js?t=${Date.now()}`);
    shareServer = createShareSite({
      getState: getShareState,
      siteDir,
      longDir,
      log: (m) => api?.log(m)
    });
    await shareServer.listen();
    return shareServer;
  } catch (error) {
    shareServer = null;
    api?.error('对外分享服务启动失败：', error?.message ?? error);
    return null;
  }
}

/** 起隧道（懒加载，带健康检查与重试节流）。 */
async function ensureTunnel({ force = false } = {}) {
  // 已经有活着的隧道：先用一次真实请求确认它还通，通了就直接复用。
  // （免账号隧道本身不保证可用性；不确认就重复 spawn，会堆出一堆 cloudflared
  //   进程、还会把 Cloudflare 那边的临时隧道配额刷满，全部变成 530。）
  if (!force && shareTunnel?.url && shareTunnel.child && shareTunnel.child.exitCode === null) {
    return shareTunnel;
  }
  if (shareTunnelBusy) return null;
  const server = await ensureShareServer();
  if (!server?.port) return null;

  shareTunnelBusy = true;
  try {
    // 先收掉自己起的旧进程，避免堆积
    try { shareTunnel?.child?.kill(); } catch { /* 忽略 */ }
    shareTunnel = null;

    const { startTunnel } = await import(`./share/tunnel.js?t=${Date.now()}`);
    const c = cfg();
    const r = await startTunnel({
      port: server.port,
      provider: String(c.shareTunnelProvider || 'auto'),
      binDir: binDir(),
      binary: String(c.shareCloudflaredPath || '').trim(),
      allowDownload: c.shareAllowDownload !== false,
      sshHost: String(c.shareSshHost || '').trim() || 'localhost.run',
      timeoutMs: 90000,
      log: (m) => api?.log(m)
    });
    if (!r.ok) {
      const hint = r.hint || '';
      api?.warn('隧道启动失败：', hint || r.error);
      writeShareState({ tunnelError: hint || r.error, tunnelAt: Date.now() });
      return null;
    }
    shareTunnel = r;
    sharePublicUrl = r.url;
    // 记下隧道转发到的本地端口：热重载后服务会换端口，靠这个能发现"隧道指向了旧端口"，
    // 从而就地重连，而不是让公网链接变成 530（用户看到的是"打不开了"）。
    shareTunnelPort = server.port;
    writeShareState({ publicUrl: r.url, tunnelProvider: r.provider, tunnelAt: Date.now(), tunnelError: '' });
    api?.log(`对外分享已发布：${r.url}（方式：${r.provider}）`);
    r.child?.on('exit', (code) => {
      if (shareTunnel === r) {
        shareTunnel = null;
        sharePublicUrl = '';
        api?.warn(`隧道已断开（code=${code}），下次刷新会自动重连`);
      }
    });
    return r;
  } finally {
    shareTunnelBusy = false;
  }
}

/** 本机子页面的健康检查（判断"隧道还在不在"用）。 */
async function shareServerHealthy() {
  if (!shareServer?.port) return false;
  const st = readShareState();
  const token = Object.values(st.groups || {})[0]?.token;
  if (!token) return false;
  try {
    const res = await fetchImpl(`http://127.0.0.1:${shareServer.port}/g/${token}/`, {
      method: 'GET',
      signal: AbortSignal.timeout(4000)
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** 发布/刷新分享：同步密钥 + 确保服务与隧道在跑。 */
async function publishShare({ rotate = false, force = false } = {}) {
  const c = cfg();
  if (c.sharePublic !== true) return { ok: false, skipped: '未开启「对外分享」' };
  if (!force && shareTunnelBusy) return { ok: false, skipped: '正在启动隧道中' };
  const info = syncShareTokens({
    rotate,
    includePreview: c.shareIncludePreview === true
  });
  const server = await ensureShareServer();
  if (!server) return { ok: false, error: '本地分享服务起不来（看日志）', ...info };

  // force（用户点「刷新」）才重建隧道；否则先检查现有隧道是否还活着
  let tunnel = shareTunnel;
  if (force) {
    const r = await ensureTunnel({ force: true });
    tunnel = r;
  } else {
    // 隧道进程还在、且本地服务健康 → 直接复用，不重复 spawn
    if (shareTunnel?.url && shareTunnel.child && shareTunnel.child.exitCode === null) {
      tunnel = shareTunnel;
    } else {
      tunnel = await ensureTunnel();
    }
  }
  writeShareState({ enabled: true, lastPublishAt: Date.now() });
  // 密钥同步后立刻重渲染站点：这样公网版页面（site/public/<密钥>.html）
  // 与本地卡片上的分享链接会马上跟上，不用等下一期生成
  let siteBuilt = false;
  try {
    await buildSite(loadMaster(), String(cfg().siteTitle || '群聊时间线'));
    siteBuilt = true;
  } catch (error) {
    api?.warn('发布后重渲染站点失败：', error?.message ?? error);
  }
  return {
    ok: Boolean(tunnel?.url),
    publicUrl: tunnel?.url || '',
    provider: tunnel?.provider || '',
    port: server.port,
    groups: info.total,
    rotated: info.rotated,
    created: info.created,
    siteBuilt,
    error: tunnel?.url ? '' : '隧道没起来（看日志；可能是网络受限）'
  };
}

/** 对外分享的汇总信息（写进 state.json，方便排查）。 */
function shareSummary() {
  const st = readShareState();
  const groups = Object.entries(st.groups || {});
  return {
    enabled: cfg().sharePublic === true,
    publicUrl: sharePublicUrl || st.publicUrl || '',
    provider: shareTunnel?.provider || st.tunnelProvider || '',
    port: shareServer?.port || 0,
    groupCount: groups.length,
    passwords: groups.map(([chatKey, v]) => ({ chatKey, token: v.token, url: shareUrlOf(chatKey) }))
  };
}

/**
 * 发布后发一条提示到指定会话。
 *
 * ⚠️ 刻意**不发链接、不发密钥**：插件这台机器上能看到全部链接，但把带密钥的链接
 *    发进群里等于对所有人公开（且收不回来）。所以这里只说"已更新/已发布"，
 *    链接由你按需私发。想改这个行为的人请自行权衡。
 */
async function notifyShare({ config, reason = '发布' } = {}) {
  // v3.4 起"发布后通知"由「通知哪个会话」这个字段本身决定：
  // 填了会话就会通知，留空就不通知 —— 少一个开关要理解。
  if (!String(config.shareNotifyChat || '').trim()) return { sent: false, skipped: '没填通知会话' };

  let chatKey = String(config.shareNotifyChat || '').trim();
  if (!chatKey) {
    const first = resolveChats(config)[0];
    chatKey = first || '';
  }
  if (!chatKey) return { sent: false, skipped: '没有可发送的会话（填「提示发到哪个会话」，或配置「目标会话」）' };

  const st = readShareState();
  const count = Object.keys(st.groups || {}).length;
  const base = String(sharePublicUrl || st.publicUrl || '');
  const text = [
    `🗓 群时间线已${reason}`,
    `已发布 ${count} 个群 · 公网入口${base ? '正常' : '未就绪（看插件日志）'}`,
    '（分享链接与密钥只保存在本机，需要时在电脑上打开时间线网站复制）'
  ].join('\n');

  const r = await postToChat(chatKey, text);
  if (r.ok) {
    api?.log(`已发送提示到 ${chatKey}（不含密钥）`);
    writeShareState({ lastNotifyAt: Date.now(), lastNotifyChat: chatKey });
    return { sent: true, chatKey };
  }
  api?.warn(`发送提示失败（${chatKey}）：${r.error}`);
  return { sent: false, chatKey, error: r.error };
}

/**
 * 处理对外分享的开关，以及**配置里残留的动作请求**。
 *
 * 动作按钮的正路是 runAction()（走宿主同源路由 POST /api/skills/<id>/action/<key>），
 * 但那条路由依赖宿主的服务端代码 —— 应用**没重启**时按钮点下去会 404。
 * 所以这里再兜一层：定时器每个周期看一眼配置里有没有动作请求键，
 * 有就当场执行并立刻清掉。两种触发方式共用同一份实现，行为一致。
 */
async function handleShareActions(config) {
  const st = readShareState();
  const out = {};
  const clear = (key) => { try { setSkillConfig(ID, { [key]: false }); } catch { /* 忽略 */ } };

  // ① 动作请求（可能是"按钮点了但宿主路由还没生效"，也可能是老配置里留下的 true）
  for (const key of ['refreshShare', 'rotateShare', 'notifyNow']) {
    if (config[key] !== true) continue;
    clear(key);
    out[key] = await runAction(key);
    api?.log(`分享动作「${key}」：${out[key].message || out[key].error || ''}`);
  }

  // ② 关了开关就停掉服务与隧道
  if (config.sharePublic !== true && (shareServer || shareTunnel)) {
    stopShare();
    if (st.autoStart) writeShareState({ autoStart: false });
    api?.log('对外分享已关闭（服务与隧道都已停止）');
    return out;
  }

  // ③ 开着但隧道不在（重启/掉线）：自动接上。只有"由关到开"才发通知，
  //    免得每次重启都往群里发一条没信息量的提示。
  if (config.sharePublic === true && !shareTunnel) {
    await reapOrphanTunnels();          // 先清掉热重载残留，再起新的
    out.start = await publishShare();
    if (out.start?.ok) {
      api?.log(`对外分享已就绪：${out.start.publicUrl}`);
      if (!st.autoStart) out.notify = await notifyShare({ config, reason: '发布' });
      writeShareState({ autoStart: true });
    } else if (out.start && !out.start.skipped) {
      api?.warn(`对外分享未就绪：${out.start.error || ''}`);
    }
  }
  return out;
}

// ── 目标会话 ────────────────────────────────────────────────────────────────
// 白名单口径与控制台 test-send 一致：deny 优先；allow 非空必须在内；
// allow 为空时看 allowAllWhenEmpty。按 group / private 分开算。
//
// 抽成独立函数是因为**群指令也要用同一把尺子**：能被动生成时间线的群，
// 才允许用指令把网址取出来。两处各写一遍迟早会漂移（一个放行一个拦截）。
function chatAllowed(chatKey) {
  const appCfg = getConfig() || {};
  const list = (node, plural) => (node?.[plural] ?? node?.[`${plural}s`] ?? []).map(String);
  const allowAll = appCfg.allowAllWhenEmpty === true;
  const rules = {
    group: { deny: list(appCfg.deny, 'group'), allow: list(appCfg.allow, 'group') },
    private: { deny: list(appCfg.deny, 'private'), allow: list(appCfg.allow, 'private') }
  };
  const [kind, num] = String(chatKey).split(':');
  const r = rules[kind];
  if (!r) return false;
  if (r.deny.includes(num)) return false;
  return r.allow.length ? r.allow.includes(num) : allowAll;
}

function resolveChats(config) {
  const ids = String(config.chats || '')
    .split(/[,，\s]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const explicit = /^(group|private):(\d+)$/.exec(s);
      if (explicit) return `${explicit[1]}:${explicit[2]}`;
      const bare = /^(\d+)$/.exec(s);
      return bare ? `group:${bare[1]}` : '';
    })
    .filter(Boolean);

  const auto = ids.length
    // 自动模式只看群（这个功能是为群聊做的）；想包含某个私聊请在「目标会话」里写 private:QQ号
    ? ids
    : archivedGroups().map((gid) => `group:${gid}`);

  return [...new Set(auto)].filter(chatAllowed);
}

// ── 群指令：把本群的时间线网址发出来 ────────────────────────────────────────
// 为什么做这个：公网链接是本插件最值得分享的东西，但它藏在插件卡片/设置页里，
// 只有装插件的人看得到 —— 群友根本不知道去哪找。群指令把"要网址"变成一句话的事。
//
// 设计取舍：
//   · **只认指令词本身**（默认「时间线」，可加期数如「时间线 3」）。
//     不做模糊匹配、不做关键词包含 —— 否则群里聊到"时间线"三个字就被打断。
//   · 必须先过发送白名单（chatAllowed）：能被插件发的群，才允许用指令取网址。
//   · 取的是**公网网址**；没开公网分享就直说没开，而不是把本机地址发出去
//     （本机地址对群友毫无用处）。
//   · 有冷却：同一个群 30 秒内只回一次，避免有人连点刷屏。
//   · 处理完返回 { handled: true }，让核心跳过这次模型调用（答案不依赖模型）。

const CMD_COOLDOWN_MS = 30000;
const cmdLastAt = new Map();

/** 从一条消息里认出指令，返回 { hit, periods }。 */
export function matchCommand(text, keyword) {
  const kw = String(keyword || '').trim();
  if (!kw) return { hit: false, periods: 1 };
  // 允许前缀 # / # 与空格：常见写法「时间线」「#时间线」「时间线 3」
  const re = new RegExp(`^[#＃]?\\s*${kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*(\\d{1,2})?\\s*$`);
  const m = re.exec(String(text || '').trim());
  if (!m) return { hit: false, periods: 1 };
  return { hit: true, periods: clampInt(m[1], 1, 10, 1) };
}

/** 取某个群最新的 N 期，拼成一段可直接发群里的文字（含公网网址）。 */
function composeTimelineReply(chatKey, periods, config) {
  const master = loadMaster();
  const g = (master.groups || []).find((x) => x.chatKey === chatKey);
  const st = readShareState();
  const info = st.groups?.[chatKey];
  const base = String(sharePublicUrl || st.publicUrl || '').replace(/\/+$/, '');
  const url = base && info?.token ? `${base}/g/${info.token}/` : '';
  const label = g?.label || chatKey;
  const list = (g?.periods || []).slice(-periods).reverse();

  const lines = [];
  if (url) {
    lines.push(`📊 ${label} 的时间线（点开就能看，手机也能）`);
    lines.push(url);
  } else if (cfg().sharePublic === true) {
    lines.push(`📊 ${label} 的时间线还没发布到公网，暂时只能在本机看。`);
    lines.push('（请管理员在插件设置里点「刷新公网链接」后再试）');
  } else {
    lines.push(`📊 ${label} 的时间线目前只在本机保存，没有对外分享。`);
    lines.push('（请管理员在插件设置 →「更多设置」里打开「对外分享」）');
  }

  if (list.length) {
    lines.push('');
    for (const p of list) {
      const when = fmtDay(p.to || p.from);
      const short = String(p.summaryShort || p.summary || '').replace(/\s+/g, ' ').trim().slice(0, 120);
      lines.push(`【${when}】${short}`);
    }
  } else if (url) {
    lines.push('');
    lines.push('（还没有生成过总结，下一期出来就有内容了）');
  }
  return lines.join('\n');
}

function fmtDay(ts) {
  const d = new Date(Number(ts) || Date.now());
  const p2 = (n) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}月${d.getDate()}日 ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}

/** 直接通过协议端发一条文本（群/私聊都支持）。 */
async function onebotSendText(chatKey, text) {
  const [kind, id] = String(chatKey).split(':');
  if (!/^\d+$/.test(String(id || ''))) return { ok: false, error: `会话标识不合法：${chatKey}` };
  const { resolveOnebotHttp, onebotCall } = await import(`./album.js?t=${Date.now()}`);
  const conn = resolveOnebotHttp(getConfig() || {});
  const action = kind === 'private' ? 'send_private_msg' : 'send_group_msg';
  const params = kind === 'private'
    ? { user_id: Number(id), message: [{ type: 'text', data: { text } }] }
    : { group_id: Number(id), message: [{ type: 'text', data: { text } }] };
  await onebotCall(conn, action, params, 15000);
  return { ok: true };
}

/**
 * before-context 钩子：识别群指令并当场回复。
 *
 * 返回 { handled: true } 表示"这条已经处理完"，核心会跳过本次模型调用
 * （见 orchestrator.js 里 handledBySkill 那段）。
 */
async function onBeforeContext(ctx = {}) {
  const config = cfg();
  const keyword = String(config.cmdKeyword || '').trim();
  if (!keyword) return undefined;

  const chatKey = String(ctx.chatKey || '');
  if (!/^group:\d+$/.test(chatKey)) return undefined;      // 只对群响应
  if (!chatAllowed(chatKey)) return undefined;              // 白名单外一律不理

  const entries = Array.isArray(ctx.triggerEntries) ? ctx.triggerEntries : [];
  let hit = null;
  for (const m of entries) {
    if (m?.self) continue;
    const r = matchCommand(m?.text, keyword);
    if (r.hit) { hit = { ...r, mid: m.mid ?? null, sender: m.senderName || m.senderId || '' }; break; }
  }
  if (!hit) return undefined;

  // 冷却：同一个群 30 秒内只回一次
  const last = cmdLastAt.get(chatKey) || 0;
  if (Date.now() - last < CMD_COOLDOWN_MS) {
    api?.log(`群指令命中但还在冷却中（${chatKey}），这次不回复`);
    return { handled: true, skillId: ID, reason: 'cooldown' };
  }
  cmdLastAt.set(chatKey, Date.now());

  try {
    const text = composeTimelineReply(chatKey, hit.periods, config);
    await onebotSendText(chatKey, text);
    api?.log(`群指令「${keyword}」已回复${chatKey}（${hit.sender || '有人'}，${hit.periods} 期）`);
  } catch (error) {
    api?.warn(`群指令回复失败（${chatKey}）：${error?.message ?? error}`);
    // 回复失败就别吞掉这条消息，交给模型正常处理
    return undefined;
  }
  return { handled: true, skillId: ID, reason: 'command' };
}

// ── 单个会话的一期 ──────────────────────────────────────────────────────────
async function processChat(chatKey, { from, to, config, reason, master, names }) {
  const group = master.groups.find((g) => g.chatKey === chatKey)
    || { chatKey, label: chatKey, file: groupFileOf(chatKey), leaderboard: [], periods: [] };
  if (!master.groups.includes(group)) master.groups.push(group);
  group.file = groupFileOf(chatKey);
  group.label = names.get(chatKey) || group.label || chatKey;

  const all = readAllMessages(chatKey);
  if (!all.length) return { chatKey, ok: false, reason: '没有存档' };

  group.leaderboard = computeLeaderboard(all);   // 排行榜永远按最新存档算

  const inWindow = all.filter((m) => Number(m.ts) >= from && Number(m.ts) <= to);
  if (!inWindow.length) return { chatKey, ok: false, reason: '窗口内没有消息' };

  // 已总结覆盖：落在任何已总结区间内的消息不再重复总结
  const covered = coverageOf(group);
  const fresh = inWindow.filter((m) => {
    const ts = Number(m.ts);
    return !covered.some(([a, b]) => ts >= a && ts <= b);
  });
  if (!fresh.length) return { chatKey, ok: true, covered: true, reason: '本期窗口已被总结过，跳过' };
  if (fresh.length < MIN_FRESH_MSGS) {
    return { chatKey, ok: false, reason: `窗口内新消息只有 ${fresh.length} 条，太少先不总结` };
  }

  const contentFrom = Number(fresh[0].ts);
  const contentTo = Number(fresh[fresh.length - 1].ts);
  const windowLabel = `${fmtTime(from)} ~ ${fmtTime(to)}`;
  const stats = computeStats(fresh);

  const sum = await summarize({
    windowLabel,
    stats,
    logText: buildLogText(fresh, MAX_LOG_CHARS),
    length: String(config.summaryLength || '中'),
    messageCount: fresh.length
  });
  const summaryShort = sum.ok ? sum.short : trunc(fresh[fresh.length - 1]?.text || '', 40) || `${stats.messages} 条消息`;
  const summary = sum.ok ? sum.long : fallbackDigest(stats, fresh);
  // 话题分段（模型按话题切出来的，带消息编号区间）。
  //
  // ⚠️ 默认必须是"开"：schema 里写了 default 但**运行期读配置不会自动套用默认值**
  //    （老配置里没有 topicSplit 这个键，读出来是 undefined）。早先写成
  //    `config.topicSplit !== false` 还看不出问题，可一旦别处按 `=== true` 判断，
  //    就会静默变成"没有话题"——实测就有好几期话题为 0，包括 2217 条的大期。
  //    所以这里明确：只有显式写 false 才关。
  const topicEnabled = config.topicSplit !== false;
  let topics = topicEnabled && Array.isArray(sum.topics) ? sum.topics : [];
  // 模型没给话题 → 兜底切一份，保证"每期都有话题卡"。
  // 兜底**一律按时间均分**：不尝试从摘要里抠要点，因为摘要可能是降级的统计摘要，
  // 里面混着原始聊天行，那会被抄成又长又带原话的话题标题（见 synthesizeTopics 的说明）。
  if (topicEnabled && !topics.length) {
    const synth = synthesizeTopics({ messageCount: fresh.length, messages: fresh });
    if (synth.length) {
      topics = synth;
      api?.log(`${chatKey}：模型没给话题，已按时间均分兜底切出 ${synth.length} 个话题`);
    }
  }
  // 最后统一修成连续覆盖：话题之间不留空隙（否则那几句没人领，只能堆在"其余记录"里）
  if (topics.length) topics = makeTopicsContinuous(topics, fresh.length);
  const summarySource = sum.ok
    ? (topics.length
      ? `模型总结 · ${topics.length} 个话题${topics.some((t) => t.synthesized) ? '（兜底切分）' : ''}`
      : '模型总结')
    // ⚠️ 这里**只写人话**，不写原始异常：它会被写进数据、出现在页面上、公网页上。
    //    完整原因进日志与 state.json（见 explainModelFailure 的说明）。
    //    旧数据里已有的原始错误体，由读取路径的 sanitizeSource 兜住。
    : `统计摘要（${explainModelFailure(sum.reason)}）`;
  if (!sum.ok) api?.warn(`${chatKey}：模型不可用，已退回统计摘要 —— ${sum.reason}`);
  // 双保险：无论哪条分支，落盘的都是清洗过的文本
  const summarySourceSafe = sanitizeSource(summarySource);

  const exportFile = writeExport(chatKey, {
    from: contentFrom, to: contentTo, scannedFrom: from, scannedTo: to,
    stats, messages: fresh, summaryShort, summary, summarySource: summarySourceSafe, reason, topics,
    usage: sum.usage, usageModel: sum.usedModel
  });

  const record = {
    id: `${contentFrom}-${contentTo}`,
    from: contentFrom,
    to: contentTo,
    scannedFrom: from,
    scannedTo: to,
    reason: REASON_LABEL[reason] || String(reason || ''),
    stats,
    summaryShort,
    summary,
    summarySource: summarySourceSafe,
    // 这一期是谁写的、花了多少 token（页面上会显示，便于盯住消耗）
    usageModel: String(sum.usedModel || ''),
    usage: sum.usage
      ? {
        promptTokens: Number(sum.usage.prompt_tokens) || 0,
        completionTokens: Number(sum.usage.completion_tokens) || 0,
        totalTokens: (Number(sum.usage.prompt_tokens) || 0) + (Number(sum.usage.completion_tokens) || 0)
      }
      : null,
    exportFile,
    messageCount: fresh.length,
    topics: topics.map((t) => ({
      ...t,
      fromTime: fmtTime(fresh[t.from - 1]?.ts),
      toTime: fmtTime(fresh[t.to - 1]?.ts)
    })),
    messagesPreview: fillTopicAssignment(topics, fresh.slice(0, EXPORT_PREVIEW_LIMIT).map((m, i) => ({
      i: i + 1,
      time: fmtTime(m.ts),
      who: m.self ? '机器人' : String(m.senderName || m.senderId || '未知'),
      text: String(m.text ?? ''),
      self: Boolean(m.self),
      // 这条消息属于哪个话题（1 起）；先按模型给的区间标，再由 fillTopicAssignment 补齐空隙
      topic: topics.findIndex((t) => i + 1 >= t.from && i + 1 <= t.to) + 1
    })))
  };

  let post = { ok: false, skipped: true };
  if (config.postToGroup === true) {
    post = await postToChat(chatKey, formatGroupMessage(record));
    if (!post.ok) api?.warn(`${chatKey} 发送失败：`, post.error);
  }

  const history = group.periods.slice();          // 本期之前的期，作为长图曲线的历史参照
  group.periods.push(record);
  group.periods.sort((a, b) => a.from - b.from);
  if (group.periods.length > SITE_KEEP) group.periods = group.periods.slice(-SITE_KEEP);

  return {
    chatKey,
    ok: true,
    record,
    history,
    usage: sum.usage,
    // 实际干活的模型（宿主可能降级到备选）—— 用量记账按它分开统计
    usedModel: String(sum.usedModel || ''),
    summarySource,
    posted: post.ok === true,
    post
  };
}

function formatGroupMessage(rec) {
  const s = rec.stats || {};
  const top = (s.topSenders || []).slice(0, 3).map((x) => `${x.name}(${x.count})`).join('、');
  const head = `🗓 群时间线 ${fmtTime(rec.from)} ~ ${fmtTime(rec.to)}`;
  const stat = `消息 ${s.messages ?? 0} 条 · ${s.people ?? 0} 人发言${top ? ` · 最活跃：${top}` : ''}`;
  return `${head}\n${stat}\n\n${rec.summaryShort}\n\n${rec.summary || ''}`;
}

// ── 一期任务（永不抛错，永远返回对象）────────────────────────────────────────
async function runJob({ reason = 'schedule' } = {}) {
  if (jobBusy) return { ok: false, error: '上一期还在生成中', total: 0, done: 0 };
  jobBusy = true;
  const startedAt = Date.now();
  const brief = [];
  let done = 0;
  let total = 0;
  let generated = 0;
  let lastError = '';
  const usageTotals = { promptTokens: 0, completionTokens: 0, calls: 0 };
  // 按模型分别累计：宿主换备选时能看清"这次实际是谁在写"
  const byModel = {};

  try {
    const config = cfg();
    const windowHours = clampInt(config.windowHours, 1, 24 * 90, 24);
    const from = startedAt - windowHours * 3600000;
    const chats = resolveChats(config);
    total = chats.length;

    if (!total) {
      lastError = '没有可处理的会话（检查「目标会话」设置与发送白名单）';
      api?.warn(lastError);
      return { ok: false, error: lastError, total: 0, done: 0 };
    }

    const master = loadMaster();
    const names = await loadChatNames();
    const freshByChat = new Map();          // chatKey → { label, records, context }（长图用）
    api?.log(`开始生成：${total} 个会话，回看 ${windowHours} 小时，触发=${REASON_LABEL[reason] || reason}`);

    for (const chatKey of chats) {
      try {
        const r = await processChat(chatKey, { from, to: startedAt, config, reason, master, names });
        if (r.ok) {
          done += 1;
          if (r.covered) {
            brief.push({ chatKey, ok: true, covered: true, reason: r.reason });
          } else if (r.record) {
            generated += 1;
            if (r.usage) {
              const pt = Number(r.usage.prompt_tokens) || 0;
              const ct = Number(r.usage.completion_tokens) || 0;
              usageTotals.promptTokens += pt;
              usageTotals.completionTokens += ct;
              usageTotals.calls += 1;
              const m = String(r.usedModel || r.record?.usageModel || '未知');
              byModel[m] = byModel[m] || { promptTokens: 0, completionTokens: 0, calls: 0 };
              byModel[m].promptTokens += pt;
              byModel[m].completionTokens += ct;
              byModel[m].calls += 1;
            }
            const label = (master.groups.find((g) => g.chatKey === chatKey) || {}).label || chatKey;
            freshByChat.set(chatKey, { label, records: [r.record], context: r.history || [] });
            brief.push({
              chatKey,
              label,
              ok: true,
              generated: true,
              summarySource: r.summarySource,
              tokens: r.usage
                ? (Number(r.usage.prompt_tokens) || 0) + (Number(r.usage.completion_tokens) || 0)
                : 0,
              model: String(r.record?.usageModel || ''),
              posted: Boolean(r.posted),
              sendError: r.post && r.post.ok === false && !r.post.skipped ? r.post.error : ''
            });
          }
        } else {
          brief.push({ chatKey, ok: false, reason: r.reason });
          if (r.reason && !/没有存档/.test(r.reason)) api?.log(`${chatKey}：${r.reason}`);
        }
      } catch (error) {
        lastError = String(error?.message ?? error);
        brief.push({ chatKey, ok: false, reason: lastError });
        api?.error(`${chatKey} 处理失败：`, lastError);
      }
    }

    // 无论这一期有没有新内容，都重渲染一次网站：
    // 样式/脚本升级、群名变化、排行榜刷新都靠这一步落地。
    const sitePath = await buildSite(master, String(config.siteTitle || '群聊时间线'));
    api?.log(`网站已更新：${sitePath}`);

    // ── 长图 + 传相册 ──────────────────────────────────────────────────
    // 放在网站之后：即使长图这一步失败，网站也已经是最新的，不影响主产物。
    // 触发条件只有一个：填了相册名（见 albumNameOf 的说明）。
    if (longshotWanted(config) && freshByChat.size) {
      for (const [chatKey, info] of freshByChat) {
        const shot = await buildLongshot(chatKey, {
          label: info.label, records: info.records, context: info.context, config
        });
        const entry = brief.find((b) => b.chatKey === chatKey && b.generated);
        if (!shot.ok) {
          if (entry) entry.longshotError = shot.error;
          api?.warn(`长图生成失败（${chatKey}）：${shot.error}`);
          continue;
        }
        if (entry) {
          entry.longshot = shot.path;
          entry.longshotSize = `${shot.width}x${shot.height}`;
          entry.longshotRenderer = shot.renderer;
        }
        api?.log(`长图已生成（${chatKey}）：${shot.path}（${shot.width}x${shot.height}，${Math.round(shot.bytes / 1024)}KB，${shot.renderer === 'browser' ? '浏览器排版' : '内置渲染'}）`);
        if (shot.note) api?.warn(`长图提示：${shot.note}`);

        const up = await maybeUploadLongshot(chatKey, shot, { config, manual: reason === 'manual' || reason === 'capability' });
        if (entry) {
          entry.albumUploaded = up.uploaded;
          if (up.album) entry.album = up.album;
          if (up.error) entry.albumError = up.error;
          if (up.skipped) entry.albumSkipped = up.skipped;
        }
      }
    }

    const ok = generated > 0 || (done > 0 && !brief.some((b) => !b.ok && b.reason && !/没有存档/.test(b.reason)));
    if (!ok && !lastError) lastError = '本期没有可生成的新内容';
    return { ok, total, done, generated, results: brief, error: lastError, sitePath, durationMs: Date.now() - startedAt };
  } catch (error) {
    lastError = String(error?.message ?? error);
    api?.error('生成任务异常：', lastError);
    return { ok: false, error: lastError, total, done, generated, results: brief };
  } finally {
    jobBusy = false;
    lastRunAt = Date.now();
    const prev = readJson(stateFile(), {});
    const totals = prev.usageTotals || { promptTokens: 0, completionTokens: 0, calls: 0 };
    writeState({
      lastRunAt,
      lastRunReason: REASON_LABEL[reason] || String(reason),
      lastOk: generated > 0,
      lastError,
      lastDone: done,
      lastGenerated: generated,
      lastTotal: total,
      lastResults: brief,
      sitePath: indexFile(),
      siteVersion: SITE_VERSION,
      usageTotals: {
        promptTokens: (totals.promptTokens || 0) + usageTotals.promptTokens,
        completionTokens: (totals.completionTokens || 0) + usageTotals.completionTokens,
        calls: (totals.calls || 0) + usageTotals.calls,
        // 按模型分别累计（宿主换备选时能看清到底是谁在写、花了多少）
        byModel: (() => {
          const out = { ...(totals.byModel || {}) };
          for (const [m, v] of Object.entries(byModel)) {
            const p = out[m] || { promptTokens: 0, completionTokens: 0, calls: 0 };
            out[m] = {
              promptTokens: (p.promptTokens || 0) + v.promptTokens,
              completionTokens: (p.completionTokens || 0) + v.completionTokens,
              calls: (p.calls || 0) + v.calls
            };
          }
          return out;
        })()
      }
    });
  }
}

/** 累计用量（含按模型明细）——状态行、设置面板、网站都用它。 */
function usageSummary() {
  const st = readJson(stateFile(), {});
  const t = st.usageTotals || {};
  const pt = Number(t.promptTokens) || 0;
  const ct = Number(t.completionTokens) || 0;
  return {
    promptTokens: pt,
    completionTokens: ct,
    totalTokens: pt + ct,
    calls: Number(t.calls) || 0,
    byModel: t.byModel || {},
    cost: estimateCost(pt, ct),
    lastRunAt: Number(st.lastRunAt) || 0
  };
}

/** 一行用量文案：`1.2M token / 17 次 · 约 ¥0.14`。 */
function usageText(u = usageSummary()) {
  if (!u.calls && !u.totalTokens) return '还没有消耗（还没生成过）';
  const fmt = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : (n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n)));
  const cost = u.cost === null ? '' : ` · 约 ¥${u.cost < 0.01 ? u.cost.toFixed(4) : u.cost.toFixed(2)}`;
  return `${fmt(u.totalTokens)} token（输入 ${fmt(u.promptTokens)} / 输出 ${fmt(u.completionTokens)}）· ${u.calls} 次调用${cost}`;
}

// ── 触发层 ──────────────────────────────────────────────────────────────────
async function trigger(reason) {
  if (!api) return;
  tickBusy = true;
  try {
    let r = null;
    try {
      r = await api.capability(CAP, { reason });
    } catch (error) {
      api.warn('通过能力触发失败：', error?.message ?? error);
      r = null;
    }
    if (!r || typeof r !== 'object') r = await runJob({ reason });
    if (r?.ok) api.log(`生成完成：新出 ${r.generated ?? 0} 期 / 处理 ${r.done}/${r.total}，耗时 ${Math.round((r.durationMs || 0) / 1000)}s`);
    else if (r?.error) api.warn('生成未完成：', r.error);
  } catch (error) {
    api.error('触发失败：', error?.message ?? error);
  } finally {
    tickBusy = false;
  }
}

function stopTicker() {
  if (ticker) { clearInterval(ticker); ticker = null; }
}

async function tick() {
  if (tickBusy || !api) return;
  let config;
  try { config = cfg(); } catch { return; }

  // 兼容旧配置：老版本用「立即生成一次」这个布尔开关触发，现在改成按钮了。
  // 别人机器上残留的 manualRun: true 不能让它永远卡着不复位 —— 跑一次就清掉。
  if (config.manualRun === true) {
    await trigger('manual');
    try { setSkillConfig(ID, { manualRun: false }); }
    catch (error) { api.warn('清理旧的「立即生成一次」开关失败：', error?.message ?? error); }
    return;
  }

  const intervalMs = clampInt(config.intervalMinutes, 1, 43200, 1440) * 60000;
  if (Date.now() - lastRunAt >= intervalMs) await trigger('schedule');
}

/** 定时检查里的分享维护：动作开关 + 隧道掉线重连。 */
async function shareTick() {
  if (!api) return;
  let config;
  try { config = cfg(); } catch { return; }
  try {
    await handleShareActions(config);
    if (config.sharePublic === true) {
      // 隧道进程还在，但它**转发到的本地端口**可能已经换了（热重载会让分享服务
      // 在新端口上重建）。这种情况下隧道看着是活的，公网访问却是 530 ——
      // 用户只会觉得"链接打不开了"。所以这里比对端口，走偏了就地重连。
      if (shareTunnel?.url && shareTunnel.child && shareTunnel.child.exitCode === null) {
        const portDrifted = shareServer?.port && shareTunnelPort && shareServer.port !== shareTunnelPort;
        if (portDrifted) {
          api?.warn(`隧道转发端口已失效（隧道→${shareTunnelPort}，服务在 ${shareServer.port}），正在重连`);
          try { shareTunnel.child.kill(); } catch { /* 忽略 */ }
          shareTunnel = null;
          sharePublicUrl = '';
          await publishShare();
          return;
        }
        if (!(await shareServerHealthy())) {
          api?.warn('分享服务本地健康检查失败，稍后重试');
        }
        return;
      }
      const st = readShareState();
      if (Date.now() - (Number(st.tunnelAt) || 0) > 120000) {
        await publishShare();
      }
    }
  } catch (error) {
    api.warn('分享维护出错：', error?.message ?? error);
  }
}

// ── 首次可用性自检（把“装了没反应”变成日志里的一句话）────────────────────────
/**
 * 装上就能用，靠的是“先跑起来再说 + 说清楚下一步”。
 * 这里检查三件事，并把结论写进日志与 state.json：
 *   ① 有没有群存档（没有的话，任何生成都无从谈起）
 *   ② 有没有配模型（没配就走统计摘要兜底，不该算失败）
 *   ③ 产物目录写不写得进去（只有这一步是真的硬故障）
 * 只有第 ③ 项与“铺一张空页”碰磁盘，其余都是只读，所以调用它很便宜。
 */
async function selfCheck({ buildIfEmpty = false } = {}) {
  const notes = [];
  let sitePath = '';

  try {
    const dir = siteDir();
    fs.mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, '.write-test');
    fs.writeFileSync(probe, 'ok');
    fs.unlinkSync(probe);
  } catch (error) {
    notes.push(`产物目录不可写（${siteDir()}）：${error?.message ?? error} —— 插件无法生成网站，请检查安装目录权限`);
  }

  const groups = archivedGroups();
  if (!groups.length) {
    notes.push(`还没读到任何群聊存档（${archiveDir()} 里没有 group_*.json）—— 让机器人先在群里待一会儿、有人说话后再开「立即生成一次」`);
  }

  const model = String(getConfig()?.api?.model || '').trim();
  if (!model) {
    notes.push('设置里还没选模型：仍能生成统计摘要版时间线，但要“短总结 + 长总结”请先去设置里配模型');
  }

  // 还没有任何一期时先落一张网站（空状态页会直接告诉用户下一步点哪里）
  if (buildIfEmpty && !fs.existsSync(dataFile())) {
    try {
      sitePath = await buildSite(loadMaster(), String(cfg().siteTitle || '群聊时间线'));
      notes.push('已先生成一张空白时间线网站，生成第一期后会自动填上内容');
    } catch (error) {
      notes.push(`预生成网站失败：${error?.message ?? error}`);
    }
  }

  const notesText = notes.length
    ? notes.join('；')
    : `自检通过：${groups.length} 个群有存档，模型已配置`;
  writeState({ selfCheck: { at: new Date().toISOString(), notes, sitePath: sitePath || indexFile() } });
  return { notes, notesText, sitePath };
}

/**
 * 异步版：启用时调用。它只做「查状态 + 必要时铺一张空页 + 打日志」，
 * 不做任何网络/模型调用，所以不会拖慢启动。
 */
async function selfCheckAsync(opts = {}) {
  const r = await selfCheck(opts);
  if (r.notes.length) {
    api?.warn('⚠️ 自检提示：');
    for (const n of r.notes) api?.warn(`   · ${n}`);
  } else {
    api?.log(r.notesText);
  }
  return r;
}

// ── 生命周期 ────────────────────────────────────────────────────────────────

/**
 * 行为钩子：群指令。
 *
 * before-context 会在每次要回复之前跑，此时能拿到触发消息。命中指令就当场回复并
 * 返回 { handled: true }，核心会跳过这次模型调用 —— 指令的答案不依赖模型，
 * 没必要为它花一次请求和几秒延迟（见 orchestrator.js 的 handledBySkill）。
 */
export const hooks = {
  'before-context': (ctx) => onBeforeContext(ctx)
};

export function setup(a) {
  cfg = a.config;
  api = a;
  fetchImpl = a.fetch;
  a.log(`已加载 v${SITE_VERSION}。周期检查每 ${TICK_MS / 1000}s 一次；到点自动生成，或用设置里的「立即生成一次」按钮。默认不向任何会话发消息。`);
}

/** 必须同步：模型没配时给出可读原因。 */
export function available() {
  const model = String(getConfig()?.api?.model || '').trim();
  if (!model) return { ok: false, reason: '还没在设置里选择模型（生成总结需要模型）' };
  return true;
}

/** 提示词片段：让机器人自己也能回答"时间线在哪 / 上个周期群里聊了啥"。 */
export const promptSections = () => [{
  id: 'group-timeline-note',
  title: '群时间线',
  priority: 30,
  content: '后台有一份「群时间线」：按周期把群聊记录做成总结，生成可视化网站（首页曲线 + 每个群一个子页），'
    + '并可把本期内容渲染成一张长图传进群相册。'
    + '当有人问「群里最近聊了什么」「有没有聊天记录总结」「时间线在哪看」「长图/相册里有吗」这类问题时，可以说：'
    + `在群里发一句「${String(cfg()?.cmdKeyword || '时间线').trim() || '时间线'}」就能拿到本群时间线网址（管理员开启对外分享后有效），`
    + '也可以在控制台「插件」页点「立即生成一次」马上出一期。'
    + '不要凭印象编造总结内容 —— 想引用具体内容要先看那一期的导出 JSON。'
}];

export async function activate() {
  stopTicker();
  // 本地网站服务：一直开着（只读、只监听回环），设置页里点链接才能跳转
  try {
    await ensureLocalServer();
  } catch (error) {
    api?.warn('本地网站服务启动失败：', error?.message ?? error);
  }
  // 分享服务（隧道指向它）也要起来 —— 不然"清理残留隧道进程"就没法按端口认人
  if (cfg()?.sharePublic === true) {
    try {
      await ensureShareServer();
      await reapOrphanTunnels();
    } catch (error) {
      api?.warn('启动分享服务失败：', error?.message ?? error);
    }
  }
  const st = readJson(stateFile(), {});
  lastRunAt = Number(st.lastRunAt) || 0;
  if (!lastRunAt) {
    lastRunAt = Date.now();
    writeState({ lastRunAt, note: '首次启用：下一次自动生成将在一个完整周期之后（可先用「立即生成一次」试跑）' });
  }

  // 首次启用/还没有网站时，先生成一张可看的页面，别让用户点进来是 404
  try {
    // 站点为空就顺手建一张：第一次装的人点开「打开时间线网站」不该是 404
    await selfCheckAsync({ buildIfEmpty: true });
  } catch (error) {
    api?.warn('自检失败：', error?.message ?? error);
  }

  ticker = setInterval(() => {
    tick().catch((e) => api?.error('定时检查出错：', e?.message ?? e));
    shareTick().catch((e) => api?.error('分享维护出错：', e?.message ?? e));
  }, TICK_MS);
  ticker.unref?.();

  // 启动即恢复对外分享（如果之前开着）
  try {
    if (cfg().sharePublic === true) {
      const r = await publishShare({ force: true });
      api?.log(r.ok ? `对外分享已恢复：${r.publicUrl}` : `对外分享未就绪：${r.error || r.skipped || ''}`);
    }
  } catch (error) {
    api?.warn('恢复对外分享失败：', error?.message ?? error);
  }
  const c = cfg();
  api?.log(`定时已启动：周期 ${c.intervalMinutes ?? 1440} 分钟，回看 ${c.windowHours ?? 24} 小时，发到会话=${c.postToGroup === true ? '开' : '关（默认）'}`);
}

export function deactivate() {
  stopTicker();
  stopShare();
  api?.log('定时已停止');
}

export function dispose() {
  stopTicker();
  stopShare();
}

/** 停掉分享与本地服务（插件被关闭/卸载时调用）。 */
function stopShare() {
  try { shareTunnel?.child?.kill(); } catch { /* 忽略 */ }
  shareTunnel = null;
  sharePublicUrl = '';
  try { shareServer?.close(); } catch { /* 忽略 */ }
  shareServer = null;
  try { localServer?.close(); } catch { /* 忽略 */ }
  localServer = null;
  if (cfg()?.sharePublic === true) {
    try { writeShareState({ autoStart: true }); } catch { /* 忽略 */ }
  }
}

/**
 * 兜底清理：杀掉**转发到已死端口**的隧道进程（cloudflared 与 ssh 都清）。
 *
 * 为什么需要：热重载时如果旧实例的隧道进程"已经 spawn、引用还没挂到 shareTunnel 上"
 * 就遇上 deactivate，这个子进程就没人管了。攒一阵子会出现几十个隧道进程，
 * 还会把免费服务的配额刷满（表现是所有公网链接一起 530）。
 *
 * ⚠️ 判据必须是"**它指向的本地端口已经没人监听**"，而不是"不是当前端口"。
 *    我第一版写成后者，结果把正在用的隧道当成残留杀掉了（那个隧道指向的是
 *    上一次热重载前的端口，但依然是当前唯一可用的）。教训：清理逻辑宁可漏，
 *    不能误杀 —— 漏掉只是多几个进程，误杀是公网链接直接挂掉。
 */
async function reapOrphanTunnels() {
  if (process.platform !== 'win32') return { killed: 0 };
  try {
    const { execFile } = await import('node:child_process');
    const ps = (cmd) => new Promise((resolve) => {
      execFile('powershell', ['-NoProfile', '-Command', cmd],
        { timeout: 15000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
        (err, stdout) => resolve(err ? '' : String(stdout || '')));
    });

    const [cfdRaw, sshRaw] = await Promise.all([
      ps("Get-CimInstance Win32_Process -Filter \"Name='cloudflared.exe'\" | Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress"),
      ps("Get-CimInstance Win32_Process -Filter \"Name='ssh.exe'\" | Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress")
    ]);

    const parse = (raw) => {
      if (!raw.trim()) return [];
      const j = JSON.parse(raw);
      return Array.isArray(j) ? j : [j];
    };

    // 当前真的在监听的端口（用 node 自己的 net 模块，不依赖外部命令）
    const net = await import('node:net');
    const isListening = (port) => new Promise((resolve) => {
      const sock = net.connect({ host: '127.0.0.1', port });
      const done = (v) => { try { sock.destroy(); } catch { /* 忽略 */ } resolve(v); };
      sock.setTimeout(600, () => done(false));
      sock.once('connect', () => done(true));
      sock.once('error', () => done(false));
    });

    const keep = shareTunnel?.child?.pid || 0;
    let killed = 0;
    const targets = [
      ...parse(cfdRaw).map((p) => ({ p, re: /--url\s+http:\/\/127\.0\.0\.1:(\d+)/ })),
      // ssh 转发写法：-R 80:127.0.0.1:<端口>
      ...parse(sshRaw).map((p) => ({ p, re: /-R\s+\d+:127\.0\.0\.1:(\d+)/ }))
    ];
    for (const { p, re } of targets) {
      const pid = Number(p.ProcessId) || 0;
      const cmd = String(p.CommandLine || '');
      if (!pid || pid === keep) continue;
      const m = re.exec(cmd);
      if (!m) continue;                                    // 不是本插件的隧道，别碰
      const port = Number(m[1]);
      if (!port) continue;
      // eslint-disable-next-line no-await-in-loop
      if (await isListening(port)) continue;               // 端口还活着 → 隧道可能仍在服务，留着
      try { process.kill(pid); killed += 1; } catch { /* 忽略 */ }
    }
    if (killed) api?.log(`已清理 ${killed} 个指向死端口的隧道进程（热重载残留）`);
    return { killed };
  } catch {
    return { killed: 0 };                                  // 拿不到进程信息就什么都不做
  }
}

/** 对外能力：
 *   · timeline.export    —— 别的技能可以 api.capability('timeline.export', { reason }) 触发一期
 *   · timeline.longshot  —— 只生成/上传长图，不烧模型（{ reason, chatKey, upload }）
 *   · timeline.share     —— 发布/刷新对外分享（{ reason, rotate }），返回各群公网链接
 */
export const providers = {
  [CAP]: (args = {}) => runJob({ reason: String(args?.reason || 'capability') }),
  [LONG_CAP]: async (args = {}) => runLongshotOnly({
    chatKey: String(args?.chatKey || ''),
    upload: args?.upload === true,
    reason: String(args?.reason || 'capability')
  }),
  [SHARE_CAP]: async (args = {}) => {
    const r = await publishShare({ rotate: args?.rotate === true, force: true });
    return { ...r, ...shareSummary() };
  }
};

// 仅供自测（加载器不关心额外导出）：短/长总结拆分清洗、站点构建、样式组装、话题解析。
export function cfgSnapshot() { return cfg(); }
export {
  splitSummary, cleanShort, buildSite, loadMaster, selfCheck, composeCss,
  SITE_VERSION, PLUGIN_ID, DATA_SCHEMA,
  extractJson, normalizeTopics, summarize, JSON_INSTRUCTION,
  readShareState, syncShareTokens, shareSummary,
  baseDir, siteDir, shareStateFile,
  // 正文清洗（供自测）：模型把 JSON 写进正文时的兜底
  cleanProse, hasJsonSmell,
  // 来源文本清洗（供自测）：必须幂等，否则会被反复包一层
  sanitizeSource, explainModelFailure,
  // 话题的意义（供自测）：连续覆盖 + 每条消息都有归属 + 没话题时的兜底切分
  makeTopicsContinuous, fillTopicAssignment, synthesizeTopics, isStatMetaLine,
  // 模型候选链（供自测）：从「模型管理」读提供商、按设置过滤排序
  collectModelSources, buildModelChain, splitList, describeModelPlan
};

/** 自测用：按当前磁盘模板渲染一张页面（异步，因为要取最新模板）。 */
export async function renderSite(args) {
  const fresh = await currentTemplate();
  const render = (fresh && typeof fresh.renderPage === 'function') ? fresh.renderPage : tpl.renderPage;
  if (typeof render !== 'function') throw new Error('template.js 缺少 renderPage');
  return render(args);
}
