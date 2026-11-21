// 禁漫漫画下载（jm-comic）—— 异步任务版
// ---------------------------------------------------------------------------
// 类型：**技能**（LLM 型），放 skills/。插件注册的工具不会进模型的工具列表，
// 只有 skills/ 里的模块才有这待遇（doc/extend_development/plugin-development.md 第 6 节）。
//
// 一次请求的完整链路（全部异步，不阻塞模型回合）：
//   群友发 jm123456
//     └─ 钩子识别 ID → 提示模型调用工具
//          └─ 工具：权限校验 → 入队 → **立即返回**（模型马上能继续说话）
//               └─ 后台任务：
//                    ① engine 下载原图（纯 Node，零依赖）
//                    ② 现查 scramble_id
//                    ③ pdf.js → Python+Pillow 还原竖切并合成 PDF（可选增强）
//                    ④ upload.js 上传到「提出请求的那个会话」
//                    ⑤ 发消息汇报；记录留痕，失败可见
//
// 设计取舍（都踩过坑，写下来免得以后改错）：
//   · 不在模型回合里同步下载：一本 300 页要几十秒到几分钟，会把模型请求挂住、
//     白烧 token，还可能撞上大模型调用超时（群友连发几本直接卡死）。
//   · 工具的 execute(ctx) 里**没有** triggerEntries，所以"谁在下指令"只能靠
//     before-tool 钩子里记下来的 callerLog（文档 skill-development.md 第 5 节）。
//   · 任务持久化到 data/jm-comic/tasks.json：热重载/重启后仍能看到历史与失败记录。
//   · 所有 catch 都打日志：静默吞异常会让"装好了没反应"变成无头案。
// ---------------------------------------------------------------------------

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA_DIR, getConfig } from '../../src/config.js';

import * as engine from './engine.js';
import * as pdfBridge from './pdf.js';
import { uploadFile, groupQuota, deleteGroupFile, humanSize } from './upload.js';
// 2026-10-09：接回「更新JM / 搜索JM」管道（每日更新采集 + 封面卡片渲染 + 站点搜索）。
// 该文件与 2.1.0 分支无关，是 2.0.0 时代就存在的伴生模块（cron 每 30 分钟调用它采集）。
import * as dailyUpdates from './daily_updates.mjs';

const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TASKS_FILE = () => path.join(downloadRoot(), 'tasks.json');

// ───────────────────────── 模块级状态 ─────────────────────────
// ⚠️ 热重载会重新 import 本文件，这些变量会被重置（正常行为）。

let api = null;
const activeTasks = new Map(); // albumId -> task
const activeByChat = new Map(); // chatKey -> albumId（每个会话同时只跑一本）
const callerLog = new Map(); // sessionId/chatKey -> { candidates, at }
const pendingHint = new Map(); // sessionId/chatKey -> { id, who, at }

// 「今日JM」指令命中标记：sessionId/chatKey -> { who, at }
const pendingToday = new Map();
const controlRequests = new Map(); // session/chat -> { action, id, who, at }
const firstSubmitters = new Map(); // `${chatKey}:${albumId}` -> { id, name, at }

// 2026-10-06：原来是一张手写的 152 字对照表，实测漏得很厉害 ——
//   獵奇/女僕裝/項圈/妖精/蓮/潛/別/檔 全都转不过来，群友看到的还是繁体。
// 现在用 OpenCC（npm 包 opencc-js，1.4.2）做真正的繁转简；
// 装不上时自动退回下面那张小表，保证功能不因缺依赖而挂掉。
let openccConvert = null;
try {
  const OpenCC = await import('opencc-js');
  const factory = OpenCC.Converter || OpenCC.default?.Converter;
  if (factory) {
    // tw→cn 比 t→cn 更贴合站点上的台湾用语（例：裡→里、妳→你）
    openccConvert = factory({ from: 'tw', to: 'cn' });
  }
} catch (error) {
  console.warn(`[jm-comic] opencc-js 不可用，退回内置小表：${error?.message ?? error}`);
}

const TRAD_TO_SIMP = new Map(Object.entries({
  '麗':'丽','組':'组','藝':'艺','體':'体','語':'语','譯':'译','畫':'画','圖':'图','書':'书','學':'学','術':'术','與':'与','為':'为','這':'这','個':'个','們':'们','來':'来','發':'发','後':'后','過':'过','點':'点','時':'时','間':'间','長':'长','開':'开','關':'关','門':'门','風':'风','雲':'云','電':'电','腦':'脑','愛':'爱','夢':'梦','薔':'蔷','壞':'坏','專':'专','傳':'传','說':'说','從':'从','將':'将','對':'对','於':'于','無':'无','萬':'万','號':'号','臺':'台','裏':'里','貓':'猫','鳥':'鸟','龍':'龙','劍':'剑','戰':'战','勝':'胜','敗':'败','強':'强','經':'经','濟':'济','線':'线','網':'网','區':'区','頁':'页','會':'会','讓':'让','實':'实','現':'现','應':'应','該':'该','種':'种','樣':'样','頭':'头','見':'见','聽':'听','讀':'读','寫':'写','舊':'旧','簡':'简','單':'单','處':'处','係':'系','還':'还','沒':'没','帶':'带','絕':'绝','極':'极','視':'视','覺':'觉','氣':'气','陰':'阴','陽':'阳','獸':'兽','兒':'儿','兩':'两','內':'内','劃':'划','劉':'刘','廣':'广','東':'东','滿':'满','給':'给','華':'华','麥':'麦','黃':'黄','聖':'圣','騎':'骑','機':'机','貝':'贝','類':'类','館':'馆','醫':'医','藥':'药','練':'练','緩':'缓','難':'难','雜':'杂','親':'亲','遠':'远','違':'违','導':'导','響':'响','繪':'绘','訂':'订','閱':'阅','價':'价','錢':'钱','貴':'贵','賣':'卖','買':'买','顯':'显','標':'标','題':'题','記':'记','錄':'录','總':'总','結':'结','預':'预','備':'备','運':'运','動':'动','際':'际','稱':'称','則':'则','復':'复','製':'制','續':'续','斷':'断','業':'业','創':'创','作':'作','漢':'汉','測':'测','試':'试','繁':'繁',
}));

function toSimplified(value) {
  const text = String(value ?? '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  if (openccConvert) {
    try { return openccConvert(text); } catch { /* 退回小表 */ }
  }
  return [...text].map((ch) => TRAD_TO_SIMP.get(ch) || ch).join('');
}

function controlKey(ctx) { return callerKey(ctx); }

// ───────────────────── 日语标题翻译（2026-10-06）─────────────────────
// 群友要求"本子的名字也翻译"。繁→简用 OpenCC 就够，但日语标题（例：
// 「ホモであることを認めない系男子」）需要真正的翻译，只能走模型。
//
// 设计要点：
//   · 结果**按原文缓存到磁盘**（jp-cache.json）。同一本子只翻一次，
//     列表每次刷新不会重复烧 token —— 否则「今日JM」一点就是几十次调用。
//   · 只在标题**确实含假名**时才翻。纯中文/纯英文标题直接跳过（省钱且更快）。
//   · 批量翻（一次请求多本），翻译失败不影响主流程，退回原文。
//   · 翻完写回 metadata.json，下次主流程直接读译文，不用再调模型。
const KANA_RE = /[\u3040-\u309f\u30a0-\u30ff]/;
// 数据目录跟随核心（QQ_AGENT_DATA_DIR / 多实例 data-N）；以前写死 <程序目录>/data，安装版的真实数据目录在 exe 旁边
const JP_CACHE_FILE = () => path.join(DATA_DIR, 'jm-comic', 'jp-cache.json');
let jpCache = null;
let jpCacheLoaded = false;

async function loadJpCache() {
  if (jpCacheLoaded) return jpCache;
  try {
    jpCache = JSON.parse(await fsp.readFile(JP_CACHE_FILE(), 'utf8'));
  } catch { jpCache = {}; }
  jpCacheLoaded = true;
  return jpCache;
}

async function saveJpCache() {
  try {
    await fsp.mkdir(path.dirname(JP_CACHE_FILE()), { recursive: true });
    await fsp.writeFile(JP_CACHE_FILE(), JSON.stringify(jpCache, null, 2), 'utf8');
  } catch (error) {
    warn(`日语翻译缓存写入失败：${error?.message ?? error}`);
  }
}

const hasKana = (s) => KANA_RE.test(String(s || ''));

/** 读 agent 的全局模型配置（技能自己的 cfg() 里没有 API key）。 */
function agentModelConfig() {
  try {
    // 直接用核心内存里的配置：以前读 <程序目录>/data/config.json，安装版/多实例下读到的是别的（或不存在的）配置
    const c = getConfig();
    const p = c?.api || {};
    const pid = p.provider;
    const key = (c?.dshProviderKeys || {})[pid] || p.apiKey || '';
    return { baseUrl: p.baseUrl || '', apiKey: key || '', model: p.model || '' };
  } catch (error) {
    warn(`读取全局模型配置失败：${error?.message ?? error}`);
    return { baseUrl: '', apiKey: '', model: '' };
  }
}

/** 调模型批量翻译日文标题。返回 { 原文: 译文 }。失败返回空对象。 */
async function translateTitles(texts) {
  const c = cfg();
  if (c.translateTitles === false) return {};
  const list = [...new Set(texts.filter((t) => t && hasKana(toSimplified(t))))];
  if (!list.length) return {};

  // 技能设置可覆盖；没配就用 agent 的全局模型
  const g = agentModelConfig();
  const baseUrl = String(c.translateBaseUrl || g.baseUrl || '').replace(/\/$/, '');
  const apiKey = c.translateApiKey || g.apiKey;
  const model = c.translateModel || g.model;
  if (!baseUrl || !apiKey || !model) {
    warn('日语翻译跳过：没有可用的模型配置');
    return {};
  }

  const prompt = [
    '把下面每条日文漫画标题翻译成简体中文。规则：',
    '1. 只翻译日文部分，已有的中文/英文/罗马音原样保留',
    '2. 方括号 [] 里通常是作者、社团、汉化组名 —— **原样保留，不要翻译**',
    '3. 圆括号 () 里的作品名（如 ブルーアーカイブ）用中文常用译名（蔚蓝档案）',
    '4. 逐行输出，格式严格为「序号|译文」，不要编号以外的任何解释',
    '',
    ...list.map((t, i) => `${i + 1}. ${t}`),
  ].join('\n');

  const out = {};
  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: prompt }],
        max_tokens: 200 + list.length * 120,
        temperature: 0,
      }),
      signal: AbortSignal.timeout(90000),
    });
    const text = await res.text();
    if (res.status >= 400) throw new Error(`HTTP ${res.status}: ${text.slice(0, 150)}`);
    const content = JSON.parse(text)?.choices?.[0]?.message?.content || '';
    for (const line of content.split('\n')) {
      const m = line.match(/^\s*(\d+)\s*[|｜]\s*(.+?)\s*$/);
      if (!m) continue;
      const idx = Number(m[1]) - 1;
      if (idx >= 0 && idx < list.length) out[list[idx]] = m[2].trim();
    }
    log(`日语标题翻译完成：${Object.keys(out).length}/${list.length} 条`);
  } catch (error) {
    warn(`日语标题翻译失败（退回原文）：${error?.message ?? error}`);
  }
  return out;
}

/**
 * 给一批标题补译文。会读写磁盘缓存，并把译文回填到传入的对象上。
 * 任何一步失败都不抛错 —— 翻译只是锦上添花，绝不能拖垮下载/列表。
 */
async function ensureTranslatedTitles(items) {
  // items: [{ key, title, apply(translated) }]
  try {
    const cache = await loadJpCache();
    const need = [];
    for (const it of items) {
      const t = String(it.title || '').trim();
      if (!t || !hasKana(t)) continue;
      if (cache[t]) { it.apply(cache[t]); continue; }
      need.push(t);
    }
    if (!need.length) return;
    // 一次最多翻 25 条，避免 prompt 过大
    const fresh = await translateTitles(need.slice(0, 25));
    let changed = false;
    for (const [src, dst] of Object.entries(fresh)) {
      if (dst && dst !== src) { cache[src] = dst; changed = true; }
    }
    if (changed) await saveJpCache();
    for (const it of items) {
      const t = String(it.title || '').trim();
      if (cache[t]) it.apply(cache[t]);
    }
  } catch (error) {
    warn(`标题翻译流程出错（忽略）：${error?.message ?? error}`);
  }
}

function parseControl(text) {
  const raw = String(text || '').replace(/@\S+\s*/g, '').trim();
  const m = raw.match(/^(暂停下载|继续下载|删除\s*JM)\s*[-_:#：]?\s*(?:JM)?(\d{2,9})$/i);
  if (!m) return null;
  return { action: m[1].startsWith('暂停') ? 'pause' : m[1].startsWith('继续') ? 'resume' : 'delete', id: engine.normalizeAlbumId(m[2]) };
}

function isPaused(task) { return task?.control?.paused === true; }
async function waitIfPaused(task) {
  if (!task?.control) return;
  while (task.control.paused && !task.control.deleted) await new Promise((resolve) => setTimeout(resolve, 800));
  if (task.control.deleted) throw new Error('任务已被删除，停止处理');
}

function ensureAlive(task) {
  if (task?.control?.deleted) throw new Error('任务已被删除，停止处理');
}

/** 找一个本子的本地目录（jm-<id>/ 下唯一子目录）。 */
async function albumDirOf(albumId) {
  const base = path.join(downloadRoot(), `jm-${albumId}`);
  try {
    const subs = (await fsp.readdir(base, { withFileTypes: true })).filter((e) => e.isDirectory());
    if (subs.length === 1) return path.join(base, subs[0].name);
    if (!fs.existsSync(base)) return '';
    return base;
  } catch {
    return '';
  }
}

/** 删除本子的本地目录。 */
async function removeLocalAlbum(albumId) {
  const base = path.join(downloadRoot(), `jm-${albumId}`);
  if (!fs.existsSync(base)) return { ok: true, removed: 0, freed: 0 };
  const before = await dirSize(base).catch(() => ({ bytes: 0, files: 0 }));
  await fsp.rm(base, { recursive: true, force: true });
  return { ok: true, removed: before.files, freed: before.bytes };
}

/** 删除这个本子之前上传到群里的文件（按文件名前缀匹配，跨重启也尽量能删）。 */
async function removeGroupFiles(albumId, onebot, chatKey) {
  const results = [];
  if (!onebot) return results;
  const groups = [...uploadedGroupFiles.entries()].filter(([, item]) => {
    const key = String(item?.chatKey || '');
    return (!chatKey || key === String(chatKey)) && String(item?.name || '').startsWith(`JM${albumId}`);
  });
  for (const [key, item] of groups) {
    uploadedGroupFiles.delete(key);
    const [, groupId] = String(item.chatKey).split(':');
    const r = await deleteGroupFile(onebot, groupId, item.fileId);
    results.push({ name: item.name, ok: r.ok });
  }
  return results;
}

/**
 * 执行一条控制指令。返回要发到会话里的文本。
 * @param {object} opts { action, albumId, onebot, chatKey }
 */
async function performControl({ action, albumId, onebot, chatKey }) {
  const task = activeTasks.get(albumId);
  if (action === 'pause') {
    if (!task) return `JM${albumId} 当前没有正在处理的任务，不用暂停。`;
    if (task.control?.paused) return `JM${albumId} 本来就处于暂停状态。`;
    if (!task.control) task.control = { paused: false, deleted: false, child: null };
    task.control.paused = true;
    task.control.pausedAt = Date.now();
    log(`JM${albumId} 已暂停（群指令）`);
    return `⏸ JM${albumId} 已暂停下载。发「继续下载 JM${albumId}」就能接着跑。`;
  }
  if (action === 'resume') {
    if (!task) return `JM${albumId} 当前没有正在处理的任务。`;
    if (!task.control?.paused) return `JM${albumId} 没有暂停，正在正常处理。`;
    task.control.paused = false;
    log(`JM${albumId} 已继续（群指令）`);
    return `▶️ JM${albumId} 已继续下载，接着刚才的进度跑。`;
  }
  // delete：终止任务 + 杀掉 Python 子进程 + 删本地目录 + 尽量删已传的群文件
  const wasActive = Boolean(task);
  if (task) {
    if (!task.control) task.control = { paused: false, deleted: false, child: null };
    task.control.paused = false; // 先解除暂停，让等待循环能退出
    task.control.deleted = true;
    try { task.control.child?.kill('SIGKILL'); } catch { /* ignore */ }
  }
  // 本地目录：先删图片目录里的独立子目录，再兜底删 jm-<id> 根
  const dir = await albumDirOf(albumId);
  let local = { ok: false, removed: 0, freed: 0 };
  if (dir) {
    try {
      local = await removeLocalAlbum(albumId);
    } catch (error) {
      warn(`删除本地目录失败 JM${albumId}：${error?.message ?? error}`);
    }
  }
  let groupResults = [];
  try {
    groupResults = await removeGroupFiles(albumId, onebot, chatKey);
  } catch (error) {
    warn(`删除群文件失败 JM${albumId}：${error?.message ?? error}`);
  }
  taskHistory = taskHistory.filter((h) => String(h.id) !== String(albumId)).concat(
    taskHistory.filter((h) => String(h.id) === String(albumId)).map((h) => ({ ...h, ok: false, stage: 'deleted', error: '群指令删除' })),
  ).slice(0, 50);
  void saveHistory();
  log(`JM${albumId} 已删除（群指令）：本地 ${local.removed} 个文件，群文件 ${groupResults.length} 个`);
  // 精简：只说"删干净了"，不报文件个数/释放多少空间这类细节
  const parts = [
    `🗑 JM${albumId} 已删除`,
    local.removed ? '本地文件已清理' : '',
    groupResults.length ? `群文件已删 ${groupResults.filter((r) => r.ok).length}/${groupResults.length} 个` : '',
  ].filter(Boolean);
  return parts.join('，') + '。';
}


// 「今日JM」触发词：今日JM / 今天的JM / 今天有啥JM / JM列表 / 禁漫列表 等常见说法
const TODAY_JM_RE = /^(?:(?:今日|今天|本日)\s*(?:的|有(?:啥|什么|哪些))?\s*)?(?:JM|jm|Jm|禁漫|本子)\s*(?:列表|清单|目录|有哪些|有啥|有什么|都有啥|都有什么)?$/;
// 「更新JM」：抓当日站点更新并渲染封面卡片图（daily_updates.mjs 管道）
const UPDATE_JM_RE = /^(?:更新|刷新|抓取)\s*(?:JM|jm|Jm|禁漫|本子)$|^(?:JM|jm|Jm|禁漫|本子)\s*(?:更新|日更)$/;
// 「搜索JM 关键词」/「JM搜索 关键词」：站点搜索（两个 alternation 各有一个捕获组）
const SEARCH_JM_RE = /^(?:搜索|查找|搜|找)\s*(?:JM|jm|Jm|禁漫)\s*[：:，,、\s]\s*(.+)$|^(?:JM|jm|Jm|禁漫)\s*(?:搜索|查找|搜)\s*[：:，,、]?\s*(.+)$/;
// 「JM作者 名字」：作者名精确搜索（search_type=author）
const SEARCH_AUTHOR_RE = /^(?:JM|jm|Jm|禁漫)\s*作者\s*[：:，,、]?\s*(.+)$/;
// 「JM关键词」裸搜索（如「JM少妇」）：只收 2-8 个纯汉字，避免和 ID/英文混淆
const BARE_JM_SEARCH_RE = /^(?:JM|jm|Jm|禁漫)([\u4e00-\u9fa5]{2,8})$/;
let taskHistory = []; // 最近的任务记录（持久化）
let historyLoaded = false;
let cleanupTimer = null;
let workerCache = { at: 0, result: null };

// ───────────────────────── 配置 ─────────────────────────

function num(v, dflt, min, max) {
  const n = Number(v);
  if (!Number.isFinite(n)) return dflt;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

function cfg() {
  const c = api?.config?.() || {};
  return {
    enabled: c.enabled !== false,
    downloadDir: String(c.downloadDir ?? '').trim(),
    domains: String(c.domains ?? '').trim(),
    maxPages: num(c.maxPages, 500, 1, 5000),
    multiChapter: c.multiChapter !== false,
    concurrency: num(c.concurrency, 4, 1, 8),
    timeoutSeconds: num(c.timeoutSeconds, 30, 5, 300),
    restore: c.restore !== false,
    outputFormat: String(c.outputFormat || 'pdf').toLowerCase() === 'images' ? 'images' : 'pdf',
    deleteImagesAfterPdf: c.deleteImagesAfterPdf === true,
    pdfQuality: num(c.pdfQuality, 85, 30, 95),
    pdfMaxDim: num(c.pdfMaxDim, 0, 0, 6000),
    uploadMode: ['off', 'request', 'group', 'private'].includes(String(c.uploadMode))
      ? String(c.uploadMode)
      : 'request',
    rejectOversize: c.rejectOversize === true,
    maxUploadMB: num(c.maxUploadMB, 200, 1, 4096),
    checkQuota: c.checkQuota !== false,
    allowIds: String(c.allowIds ?? '').trim(),
    // PDF 成品缓存按小时控制；默认 12 小时，支持同一个 @JMXXX 重复请求时直接重发。
    keepHours: num(c.keepHours, 12, 0, 24 * 365),
    keepDays: num(c.keepDays, 0, 0, 365),
    groupFileKeepDays: num(c.groupFileKeepDays, 0, 0, 365),
    pythonPath: String(c.pythonPath ?? '').trim(),
    progress: c.progress !== false,
    // 日语标题翻译（2026-10-06）：默认开；可关掉避免烧 token
    translateTitles: c.translateTitles !== false,
    translateBaseUrl: String(c.translateBaseUrl ?? '').trim(),
    translateApiKey: String(c.translateApiKey ?? '').trim(),
    translateModel: String(c.translateModel ?? '').trim(),
  };
}

/** 下载根目录：优先配置，其次 resources/app/data/jm-comic。 */
function downloadRoot() {
  return cfg().downloadDir || path.join(DATA_DIR, 'jm-comic');
}

/** 在 keepHours 内复用已有 PDF；命中后每次请求都会重新发送。 */
async function findCachedPdf(albumId, keepHours) {
  const hours = Number(keepHours);
  if (!Number.isFinite(hours) || hours <= 0) return null;
  const base = path.join(downloadRoot(), `jm-${albumId}`);
  const cutoff = Date.now() - hours * 3600000;
  const found = [];
  async function walk(dir) {
    let entries;
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.isFile() && path.extname(entry.name).toLowerCase() === '.pdf') {
        try {
          const st = await fsp.stat(full);
          if (st.size > 1024 && st.mtimeMs >= cutoff) {
            found.push({ path: full, dir: path.dirname(full), mtimeMs: st.mtimeMs, bytes: st.size });
          }
        } catch {}
      }
    }
  }
  await walk(base);
  if (!found.length) return null;
  found.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const hit = found[0];
  let meta = {};
  try { meta = JSON.parse(await fsp.readFile(path.join(hit.dir, 'metadata.json'), 'utf8')); } catch {}
  return { ...hit, meta };
}

function fetchImpl() {
  if (typeof api?.fetch === 'function') return api.fetch;
  if (typeof globalThis.fetch === 'function') return globalThis.fetch.bind(globalThis);
  return null;
}

const log = (...a) => api?.log?.(...a);
const warn = (...a) => api?.warn?.(...a);

/** 建一个绑定当前配置的引擎客户端。 */
function client() {
  return engine.createClient({
    fetchImpl: fetchImpl(),
    timeoutMs: () => cfg().timeoutSeconds * 1000,
    domains: cfg().domains,
    warn,
  });
}

// ───────────────────────── Python 能力探测（带缓存）─────────────────────────

function detectWorker(force = false) {
  const c = cfg();
  if (!force && workerCache.result && Date.now() - workerCache.at < 60000) return workerCache.result;
  const result = c.restore || c.outputFormat === 'pdf'
    ? pdfBridge.detect(c.pythonPath)
    : { ok: false, error: '未启用还原/PDF' };
  workerCache = { at: Date.now(), result };
  return result;
}

// ───────────────────────── 任务持久化 ─────────────────────────

async function loadHistory() {
  if (historyLoaded) return;
  historyLoaded = true;
  try {
    const raw = await fsp.readFile(TASKS_FILE(), 'utf8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) taskHistory = parsed.slice(0, 50);
  } catch {
    taskHistory = [];
  }
}

async function saveHistory() {
  try {
    await fsp.mkdir(downloadRoot(), { recursive: true });
    await fsp.writeFile(TASKS_FILE(), JSON.stringify(taskHistory.slice(0, 50), null, 2), 'utf8');
  } catch (error) {
    warn(`任务记录写入失败（不影响下载）：${error?.message ?? error}`);
  }
}

function pushHistory(entry) {
  taskHistory.unshift({ ...entry, at: new Date().toISOString() });
  taskHistory = taskHistory.slice(0, 50);
  void saveHistory();
}

// ───────────────────────── 权限 ─────────────────────────

/**
 * 谁能触发。留空 = 所有人；填了 QQ 号 → 只有管理员/群主/白名单能触发。
 * 注意：工具的 ctx 里没有发送者，只能读 before-tool 钩子记下的 callerLog。
 */
async function checkPermission(ctx) {
  const c = cfg();
  if (!c.allowIds) return { ok: true };

  const allow = new Set(
    c.allowIds.split(/[\s,;，、]+/).map((s) => s.trim()).filter(Boolean),
  );
  const caller = lookupCaller(ctx);
  const candidate = caller && Date.now() - caller.at < 120000 ? caller.candidates?.[0] : null;

  if (!candidate?.id) {
    return {
      ok: false,
      reason: '这个技能设置了「允许触发的 QQ」，但我认不出是谁在下指令。'
        + '请让有权限的人在消息里 @ 一下我再说一次。',
    };
  }
  if (allow.has(candidate.id)) return { ok: true, caller: candidate };

  if (String(ctx?.kind) === 'group' && ctx?.onebot) {
    try {
      const info = await ctx.onebot.call('get_group_member_info', {
        group_id: Number(ctx.chatId),
        user_id: Number(candidate.id),
        no_cache: true,
      });
      const role = String(info?.role || 'member');
      if (role === 'owner' || role === 'admin') return { ok: true, caller: candidate, role };
    } catch (error) {
      warn(`权限校验时查群身份失败（按拒绝处理）：${error?.message ?? error}`);
    }
  }
  return { ok: false, reason: `这个技能只对管理员或白名单 QQ 开放。要放开请把 ${candidate.id} 加进「允许触发的 QQ」。` };
}

// ───────────────────────── 下载一个本子 ─────────────────────────

/**
 * 下载整本（不含 PDF/上传）。返回结构供后续步骤复用。
 * @param {object} job { albumId, chatKey, onProgress }
 */
async function downloadAlbum({ albumId, chatKey, onProgress, control }) {
  const c = cfg();
  const task = { control };
  const api0 = client();
  const album = await api0.albumInfo(albumId);

  const chapters = album.series.length
    ? (c.multiChapter ? album.series : album.series.slice(0, 1))
    : [{ id: album.id, name: album.name, sort: 1 }];

  const albumDir = path.join(downloadRoot(), `jm-${album.id}`, engine.sanitizeSegment(`${album.id}-${album.name}`, `JM${album.id}`));
  await fsp.mkdir(albumDir, { recursive: true });

  const totals = { total: 0, ok: 0, fail: 0, pages: 0 };
  const failed = [];
  const chapterResults = [];

  for (let i = 0; i < chapters.length; i++) {
    const chapter = chapters[i];
    let photo;
    try {
      photo = await api0.photoInfo(chapter.id);
    } catch (error) {
      failed.push({ chapter: chapter.id, error: `章节信息读取失败：${error?.message ?? error}` });
      onProgress?.({ stage: 'download', chapter: i + 1, chapters: chapters.length, ...totals });
      continue;
    }
    if (!photo.images.length) {
      failed.push({ chapter: chapter.id, error: '这一章没有图片（可能已被删除）' });
      onProgress?.({ stage: 'download', chapter: i + 1, chapters: chapters.length, ...totals });
      continue;
    }

    let names = photo.images.map((n, idx) => engine.imageFileName(n, idx + 1));
    let skipped = 0;
    if (names.length > c.maxPages) {
      skipped = names.length - c.maxPages;
      names = names.slice(0, c.maxPages);
    }

    const chapterDir = chapters.length > 1
      ? path.join(
          albumDir,
          engine.sanitizeSegment(
            // 实测：/album 的 series[].name 常常是空串，真正的章节名在 /chapter 的 name 里
            `${String(chapter.sort || i + 1).padStart(3, '0')}-${chapter.name || photo.name || ''}`,
            `ch-${chapter.id}`,
          ),
        )
      : albumDir;
    await fsp.mkdir(chapterDir, { recursive: true });

    const pages = [];
    let cursor = 0;
    const worker = async () => {
      for (;;) {
        const idx = cursor++;
        if (idx >= names.length) return;
        await waitIfPaused(task);
        const target = path.join(chapterDir, names[idx]);
        totals.total += 1;
        try {
          if (fs.existsSync(target) && (await fsp.stat(target)).size > 1024) {
            totals.ok += 1; // 之前下过（同一 ID 重发时补下）
          } else {
            const buf = await api0.fetchImage(photo.id || chapter.id, names[idx]);
            await fsp.writeFile(target, buf);
            totals.ok += 1;
          }
          pages[idx] = target;
        } catch (error) {
          totals.fail += 1;
          failed.push({ chapter: chapter.id, error: `${names[idx]}：${error?.message ?? error}` });
        }
        totals.pages += 1;
        if (totals.pages % 5 === 0) {
          onProgress?.({ stage: 'download', chapter: i + 1, chapters: chapters.length, ...totals });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(c.concurrency, names.length)) }, worker));
    onProgress?.({ stage: 'download', chapter: i + 1, chapters: chapters.length, ...totals });

    chapterResults.push({
      id: photo.id || chapter.id,
      name: chapter.name || photo.name || `第${i + 1}话`,
      sort: chapter.sort || i + 1,
      skipped,
      pages: pages.filter(Boolean),
    });
  }

  // scramble_id 每次现查（写死会把本来正常的图弄花）
  let scrambleId = 0;
  if (c.restore && chapterResults.length) {
    scrambleId = await api0.fetchScrambleId(chapterResults[0].id);
  }

  return { album, albumDir, chapters: chapterResults, totals, failed, scrambleId };
}

// ───────────────────────── 主任务 ─────────────────────────

async function runJob(job) {
  const c = cfg();
  const { albumId, chatKey, kind, sender, onebot, who, whoName } = job;
  const say = (text) => sendText(sender, onebot, chatKey, text);
  await waitIfPaused(job);

  await loadHistory();
  await fsp.mkdir(downloadRoot(), { recursive: true });

  let lastReport = 0;
  const report = (text) => {
    if (!c.progress) return;
    const now = Date.now();
    if (now - lastReport < 12000) return; // 报太勤会把发言配额吃光
    lastReport = now;
    void say(text);
  };

  const record = { id: albumId, chatKey, who, ok: false, stage: 'download', startedAt: Date.now() };

  try {
    // ① 优先复用近期已完成的 PDF；没有缓存才走下载流程
    const cachedPdf = c.outputFormat === 'pdf' ? await findCachedPdf(albumId, c.keepHours) : null;
    const dl = cachedPdf
      ? {
          cachedPdf,
          album: { id: albumId, name: cachedPdf.meta?.name || `JM${albumId}`, description: cachedPdf.meta?.description || '', authors: cachedPdf.meta?.authors || [], tags: cachedPdf.meta?.tags || [] },
          albumDir: cachedPdf.dir,
          chapters: Array.from({ length: Math.max(1, Number(cachedPdf.meta?.chapters) || 1) }, (_, i) => ({ name: `第${i + 1}话`, pages: [] })),
          totals: { total: Number(cachedPdf.meta?.pages) || 0, ok: Number(cachedPdf.meta?.pagesOk || cachedPdf.meta?.pages) || 0, fail: 0 },
          failed: [],
          scrambleId: 0,
        }
      : (await (async () => {
          await say(`🔍 开始处理 JM${albumId}…`);
          return downloadAlbum({
            albumId,
            chatKey,
            control: job.control,
            onProgress: (p) => {
              if (p.stage === 'download' && p.total > 0) {
                report(`📥 下载中：第 ${p.chapter}/${p.chapters} 话，已存 ${p.ok}/${p.total} 张（失败 ${p.fail}）`);
              }
            },
          });
        })());
    if (cachedPdf) await say(`📦 JM${albumId} 命中最近 ${c.keepHours} 小时内的 PDF，直接重新发送，不重新下载。`);
    record.title = toSimplified(dl.album.name);
    record.description = toSimplified(dl.album.description || '');
    record.pages = dl.totals.total;
    record.pagesOk = dl.totals.ok;
    record.dir = dl.albumDir;
    if (!dl.totals.ok) {
      throw new Error(`一张图都没下下来（失败 ${dl.totals.fail} 张）。多半是站点限速或网络问题，稍后重发同一个 ID 会接着补下。`);
    }

    // ② 生成 PDF（可选增强）
    // ②.4 日语标题翻译（2026-10-06）：必须放在**生成 PDF 文件名之前**，
    // 否则群文件会继续用日文原名（群友点开是「ホモであることを認めない系男子」）。
    // 翻了就写进 metadata，报名字/群文件名/以后的列表全都用中文，且不用重复翻。
    // 注：baseName/jpName 提到外层作用域，下面写 metadata 时要用。
    const baseName = toSimplified(dl.album.name);
    let jpName = '';
    if (c.translateTitles !== false) {
      await ensureTranslatedTitles([{
        title: baseName,
        apply: (t) => { jpName = toSimplified(String(t || '').trim()); },
      }]);
      if (jpName && jpName !== baseName) {
        log(`标题翻译：${baseName} -> ${jpName}`);
        dl.album.name = jpName;
      }
    }

    let deliverPath = '';
    let deliverName = '';
    let pdfInfo = null;
    const wantPdf = c.outputFormat === 'pdf';
    const worker = wantPdf ? detectWorker() : { ok: false, error: '输出格式设为「原始图片」' };

    if (wantPdf && dl.cachedPdf) {
      record.stage = 'pdf';
      const cachedInfo = dl.cachedPdf;
      pdfInfo = { ok: true, output: cachedInfo.path, bytes: cachedInfo.bytes, pages: Number(cachedInfo.meta?.pages) || dl.totals.total, pagesOk: Number(cachedInfo.meta?.pagesOk || cachedInfo.meta?.pages) || dl.totals.ok, restored: Number(cachedInfo.meta?.pdf?.restored) || 0 };
      deliverPath = cachedInfo.path;
      deliverName = path.basename(cachedInfo.path);
      record.cacheHit = true;
      record.pdf = { bytes: pdfInfo.bytes, pages: pdfInfo.pages, pagesOk: pdfInfo.pagesOk, restored: pdfInfo.restored, cached: true };
    } else if (wantPdf && worker.ok) {
      record.stage = 'pdf';
      await say(`🖼 下载完成（${dl.totals.ok} 张），正在${c.restore ? '还原竖切并' : ''}合成 PDF…`);
      const pdfName = `${engine.sanitizeSegment(`JM${dl.album.id}-${dl.album.name}`, `JM${dl.album.id}`)}.pdf`;
      const outPath = path.join(dl.albumDir, pdfName);
      const task = {
        album_id: dl.album.id,
        control: job.control,
        title: dl.album.name,
        scramble_id: dl.scrambleId,
        descramble: c.restore,
        output: outPath,
        quality: c.pdfQuality,
        max_dim: c.pdfMaxDim,
        chapters: dl.chapters.map((ch) => ({ name: ch.name, pages: ch.pages })),
      };
      const res = await pdfBridge.runTask({
        python: worker.python,
        task,
        timeoutMs: Math.max(180000, dl.totals.total * 4000),
        onProgress: (p) => {
          if (p.stage === 'descramble') {
            report(`🎨 还原中：${p.done}/${p.total}（失败 ${p.fail}）`);
          } else if (p.stage === 'pdf') {
            report('📄 正在写入 PDF…');
          }
        },
      });
      if (res.ok) {
        pdfInfo = res;
        deliverPath = res.output;
        deliverName = pdfName;
        record.pdf = { bytes: res.bytes, pages: res.pages, pagesOk: res.pagesOk, restored: res.restored };
      } else if (task?.control?.deleted) {
        throw new Error('任务已被删除，停止处理');
      } else {
        // 降级：PDF 没成，但图已经下来了，不能算整体失败
        warn(`PDF 生成失败（已降级为原样图片）：${res.error}`);
        record.pdfError = res.error;
      }
    } else if (wantPdf) {
      record.pdfError = worker.error;
      warn(`PDF 不可用（降级为原样图片）：${worker.error}`);
    }

    // ②.5 写 metadata.json（书架工具要靠它显示本子名；也必须早于"删除原图"）
    // ⚠️ 这里踩过一次：v2 重写时把这个写入漏掉了，metadata.json 只被读、从不被写，
    //    于是 library 工具一直拿目录名硬猜本子名，而"删除原图"也少了要保护的文件。
    try {
      const meta = {
        id: dl.album.id,
        name: toSimplified(dl.album.name),
        description: toSimplified(dl.album.description || '').slice(0, 500),
        authors: (dl.album.authors || []).map(toSimplified),
        tags: (dl.album.tags || []).map(toSimplified),
        firstSubmitter: (() => {
          const s = firstSubmitters.get(`${chatKey}:${albumId}`) || (whoName ? { id: who || '', name: whoName } : null);
          // 名字和 QQ 号都没有 → 存 null，别把 "群友" 这种占位名永久写进存档
          if (!s || !(s.name || s.id)) return null;
          return { id: s.id || '', name: s.name || '', at: s.at || Date.now() };
        })(),
        chapters: dl.chapters.length,        pages: dl.totals.total,
        pagesOk: dl.totals.ok,
        downloadedAt: new Date().toISOString(),
        dir: dl.albumDir,
        // 名字被翻译过时留一份日文原文，方便回溯/纠错（没翻就不写这个字段）
        ...(jpName && jpName !== baseName ? { nameOriginal: baseName } : {}),
        pdf: pdfInfo ? { bytes: pdfInfo.bytes, pages: pdfInfo.pages, pagesOk: pdfInfo.pagesOk, restored: pdfInfo.restored } : null,
        pdfError: record.pdfError || '',
        deletedImages: false,
        note: '图片为站点原始文件；较新的本子带站点防爬的竖切打乱，本技能会按站点返回的 scramble_id 还原。',
      };
      await fsp.writeFile(path.join(dl.albumDir, 'metadata.json'), JSON.stringify(meta, null, 2), 'utf8');
    } catch (error) {
      warn(`metadata.json 写入失败（不影响下载）：${error?.message ?? error}`);
    }

    if (!deliverPath) {
      record.stage = 'images';
      deliverPath = '';
    }

    ensureAlive(job);

    // ③ 上传（若开启「合成 PDF 后删除原图」，这里只是收尾顺序的前半段 —— 见 ④）
    const dest = resolveUploadTarget(c, chatKey, kind);
    let uploadNote = '';
    let deliveryConfirmed = false;
    if (c.uploadMode === 'off') {
      deliveryConfirmed = true;
      uploadNote = '（当前设置不上传文件，图片已存在本地）';
    } else if (!dest) {
      uploadNote = '（当前设置不上传文件，图片已存在本地）';
    } else if (!deliverPath) {
      uploadNote = '⚠️ 没有生成可上传的文件（PDF 不可用），图片已存在本地';
    } else {
      record.stage = 'upload';
      const size = fs.statSync(deliverPath).size;
      const limit = c.maxUploadMB * 1024 * 1024;
      if (size > limit) {
        if (c.rejectOversize) {
          uploadNote = `⚠️ 文件 ${humanSize(size)} 超过单文件上限 ${c.maxUploadMB} MB，按设置没有上传（可调大上限或允许分卷）`;
        } else {
          // 不能按字节切 PDF：PDF 的目录和对象会被截断，分卷不是合法 PDF，阅读器会显示图片撕裂/缺页。
          uploadNote = `⚠️ PDF ${humanSize(size)} 超过单文件上传上限 ${c.maxUploadMB} MB，未上传损坏分卷；完整 PDF 已保存在本地：${deliverPath}`;
        }
      } else {
        const r = await uploadFile({
          onebot, chatKey: dest, filePath: deliverPath, name: deliverName || path.basename(deliverPath),
          checkQuota: c.checkQuota,
        });
        if (r.ok) {
          deliveryConfirmed = true;
          rememberGroupFile(dest, r.fileId, deliverName || path.basename(deliverPath));
          uploadNote = dest.startsWith('group:')
            ? `📎 已上传到本群群文件：${deliverName || path.basename(deliverPath)}（${humanSize(size)}）${r.note ? `\nℹ️ ${r.note}` : ''}`
            : `📎 已发送文件：${deliverName || path.basename(deliverPath)}（${humanSize(size)}）`;
        } else {
          uploadNote = `⚠️ 文件上传失败（已自动重试，原图已保留）：${r.error}`;
        }
      }
    }

    // ④ 按需删除原图（省空间模式）
    // 顺序说明：删除排在"上传"之后 —— 上传用的是 PDF 而不是原图，
    //          放在这里还能保证"上传失败时原图仍在"，便于重发补传。
    const wantCleanup = c.deleteImagesAfterPdf && c.outputFormat === 'pdf' && Boolean(pdfInfo) && deliveryConfirmed;

    let cleanup = null;
    if (wantCleanup) {
      cleanup = await deleteImages(dl.albumDir);
      record.deletedImages = cleanup.files;
      record.freedBytes = cleanup.freed;
      log(`已删除原图 ${cleanup.files} 个（释放 ${humanSize(cleanup.freed)}），只保留 PDF：${dl.albumDir}`);
      // 在 metadata 里留痕：这本的原图已被删除（事后能说清"为什么只剩 PDF"）
      try {
        const metaPath = path.join(dl.albumDir, 'metadata.json');
        const meta = JSON.parse(await fsp.readFile(metaPath, 'utf8'));
        meta.deletedImages = true;
        meta.deletedAt = new Date().toISOString();
        meta.freedBytes = cleanup.freed;
        await fsp.writeFile(metaPath, JSON.stringify(meta, null, 2), 'utf8');
      } catch (error) {
        warn(`metadata 更新删除标记失败（不影响结果）：${error?.message ?? error}`);
      }
    } else if (c.deleteImagesAfterPdf && !pdfInfo) {
      // 用户开了省空间，但 PDF 没生成 → 明确说明"没删"，避免他以为删了
      warn(`设置了「合成 PDF 后删除原图」，但本次 PDF 未生成 → 已保留原图，未做删除`);
    }

    // ⑤ 汇报
    // 2026-10-06 精简：群友不想看"本地目录：/home/ubuntu/..."和"已删除原图 N 个，
    // 释放 X MB"这类运维细节 —— 这些只进日志，不进群消息。
    const lines = [];
    const displayName = toSimplified(dl.album.name);
    lines.push(`✅ 「${displayName}」（JM${dl.album.id}）处理好啦`);
    if (dl.album.description) lines.push(`简介：${toSimplified(dl.album.description).slice(0, 500)}`);
    const submitter = firstSubmitters.get(`${chatKey}:${albumId}`) || (whoName ? { id: who || '', name: whoName } : null);
    // 首次发车：昵称 + QQ 号（认不出人时整行不发，也不显示空占位）
    const subName = String(submitter?.name || '').trim();
    const subId = String(submitter?.id || '').trim();
    if (subName && subId) lines.push(`首次发车：${subName}(${subId})`);
    else if (subName || subId) lines.push(`首次发车：${subName || subId}`);
    lines.push(`共 ${dl.chapters.length} 话 · ${dl.totals.ok} 张`);
    if (pdfInfo) lines.push(`PDF ${pdfInfo.pages} 页（${humanSize(pdfInfo.bytes)}）`);
    if (record.pdfError) lines.push(`PDF 没生成：${record.pdfError}`);
    if (uploadNote) lines.push(uploadNote);
    if (dl.totals.fail > 0) lines.push(`有 ${dl.totals.fail} 张没下下来，重发同一个 ID 会接着补下。`);
    await say(lines.join('\n'));

    // 运维细节只写日志
    if (cleanup) log(`已删除原图 ${cleanup.files} 个（释放 ${humanSize(cleanup.freed)}），只保留 PDF：${dl.albumDir}`);
    else if (c.deleteImagesAfterPdf && !pdfInfo) log(`设置了「合成 PDF 后删除原图」，但本次 PDF 未生成 → 已保留原图`);
    if (pdfInfo) log(`JM${dl.album.id} 完成：${pdfInfo.pages} 页/${humanSize(pdfInfo.bytes)}，目录 ${dl.albumDir}`);

    record.stage = 'done';
    record.ok = true;
    record.finishedAt = Date.now();
    pushHistory(record);
    return record;
  } catch (error) {
    if (job?.control?.deleted) {
      // 群指令删除：不报"处理失败"，不发消息，只留一条痕迹
      record.stage = 'deleted';
      record.error = '群指令删除';
      record.finishedAt = Date.now();
      pushHistory(record);
      log(`JM${albumId} 已按群指令删除（不作为失败处理）`);
      return record;
    }
    record.stage = 'failed';
    record.error = humanize(error?.message ?? String(error));
    record.finishedAt = Date.now();
    pushHistory(record);
    await say(`❌ JM${albumId} 处理失败：${record.error}`);
    warn(`JM${albumId} 任务失败：${error?.stack ?? error}`);
    return record;
  }
}

/** 上传目标：按设置决定传到哪个会话。 */
function resolveUploadTarget(c, chatKey, kind) {
  if (c.uploadMode === 'off') return '';
  if (c.uploadMode === 'request') return chatKey; // 在哪个会话提出就传回哪里
  if (c.uploadMode === 'group') return String(kind) === 'group' ? chatKey : '';
  if (c.uploadMode === 'private') return String(kind) === 'private' ? chatKey : '';
  return chatKey;
}

/**
 * 删除某一本的所有原始图片，只保留 PDF 与 metadata.json（"省空间"模式）。
 *
 * 三道保险，缺一不可：
 *   ① 调用方必须已确认 PDF 生成成功（PDF 失败时绝不删，否则等于白下）
 *   ② 目标路径必须在 albumDir 之内（解析后 path.relative 校验，防误删）
 *   ③ 只删图片后缀的文件（不碰 .pdf / .partNofM / metadata.json）
 *
 * @returns {Promise<{freed:number, files:number, dirs:number}>} 释放的字节数与文件数
 */
async function deleteImages(albumDir) {
  const result = { freed: 0, files: 0, dirs: 0 };
  if (!albumDir || !fs.existsSync(albumDir)) return result;

  const rootResolved = path.resolve(albumDir);
  // ⚠️ 必须用严格版（isImageFileName）：suffixOf() 会把 .pdf/.json 回退成 '.jpg'，
  //    用它做删除判断会把 PDF 和 metadata.json 一起删掉（实测踩过）。
  const isImage = (name) => engine.isImageFileName(name);
  const isPart = (name) => /\.part\d+of\d+\.[a-z0-9]+$/i.test(name);

  // 先删文件，再自底向上清理空目录
  async function walk(dir, depth = 0) {
    let entries = [];
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const target = path.join(dir, e.name);
      // 保险②：必须仍在本子目录之内
      const rel = path.relative(rootResolved, path.resolve(target));
      if (rel.startsWith('..') || path.isAbsolute(rel)) {
        warn(`跳过可疑路径（不在本子目录内）：${target}`);
        continue;
      }
      if (e.isDirectory()) {
        await walk(target, depth + 1);
        continue;
      }
      // 保险③：只删图片，且分卷文件不动
      if (!isImage(e.name) || isPart(e.name)) continue;
      // 保险④：白名单永不动（万一上面的后缀判定哪天又出错，这一条兜底）
      if (/\.pdf$/i.test(e.name) || e.name.toLowerCase() === 'metadata.json') {
        warn(`跳过受保护文件：${e.name}`);
        continue;
      }
      try {
        const size = (await fsp.stat(target)).size;
        await fsp.unlink(target);
        result.freed += size;
        result.files += 1;
      } catch (error) {
        warn(`删除原图失败（已跳过）：${e.name} — ${error?.message ?? error}`);
      }
    }
    // 目录空了就删掉（最后只留下 PDF 与 metadata.json 所在的根目录）
    if (depth > 0) {
      try {
        if ((await fsp.readdir(dir)).length === 0) {
          await fsp.rmdir(dir);
          result.dirs += 1;
        }
      } catch {
        /* 非空或已被删，忽略 */
      }
    }
  }

  await walk(rootResolved);
  return result;
}

/** 分卷（超过单文件上限时）。 */
function splitForUpload(filePath, maxBytes) {
  const size = fs.statSync(filePath).size;
  const parts = Math.max(2, Math.ceil(size / maxBytes));
  const chunk = Math.ceil(size / parts);
  const ext = (filePath.match(/\.[a-zA-Z0-9]{1,6}$/) || [''])[0];
  const stem = ext ? filePath.slice(0, -ext.length) : filePath;
  const out = [];
  const fd = fs.openSync(filePath, 'r');
  try {
    for (let i = 0; i < parts; i++) {
      const start = i * chunk;
      const len = Math.min(chunk, size - start);
      if (len <= 0) break;
      const target = `${stem}.part${i + 1}of${parts}${ext}`;
      const buf = Buffer.allocUnsafe(len);
      fs.readSync(fd, buf, 0, len, start);
      fs.writeFileSync(target, buf);
      out.push(target);
    }
  } finally {
    fs.closeSync(fd);
  }
  return out;
}

function humanize(msg) {
  const s = String(msg);
  if (/所有禁漫域名都连不上/.test(s)) return s;
  if (/album_missing|本子.*不存在|章节.*不存在/.test(s)) return `这本子不存在或已被删除（原文：${s}）`;
  if (/Restricted Access|ip地区|HTTP 403/.test(s)) return `站点拒绝了本机 IP（可能需要挂代理，或在设置里换域名）。原文：${s}`;
  if (/超时|TimeoutError/.test(s)) return `请求超时（可能是网络慢或被限速）。可以调大「单次请求超时」。原文：${s}`;
  return s;
}

// ───────────────────────── 发消息 ─────────────────────────

async function sendText(sender, onebot, chatKey, text) {
  try {
    if (!chatKey || !text) return false;
    if (sender?.sendTextBatch) {
      await sender.sendTextBatch(chatKey, [text]);
      return true;
    }
    const [kind, id] = String(chatKey).split(':');
    if (onebot?.sendSegments) {
      await onebot.sendSegments(kind, id, [{ type: 'text', data: { text: String(text) } }]);
      return true;
    }
    return false;
  } catch (error) {
    warn(`发消息失败（不影响任务）：${error?.message ?? error}`);
    return false;
  }
}

// ───────────────────────── 群文件到期删除 ─────────────────────────

const uploadedGroupFiles = new Map(); // `${groupId}:${fileId}` -> { name, at, onebot }

function rememberGroupFile(chatKey, fileId, name) {
  if (!String(chatKey).startsWith('group:') || !fileId) return;
  uploadedGroupFiles.set(`${chatKey}:${fileId}`, { chatKey, fileId, name, at: Date.now() });
}

async function cleanupGroupFiles() {
  const days = cfg().groupFileKeepDays;
  if (!days) return;
  const deadline = Date.now() - days * 86400000;
  for (const [key, item] of uploadedGroupFiles) {
    if (item.at > deadline) continue;
    uploadedGroupFiles.delete(key);
    const onebot = currentOnebotRef;
    if (!onebot) continue;
    const [, groupId] = String(item.chatKey).split(':');
    const r = await deleteGroupFile(onebot, groupId, item.fileId);
    log(`群文件到期清理：${item.name} → ${r.ok ? '已删除' : `删除失败 ${r.error}`}`);
  }
}

// 清理群文件需要一个 onebot 客户端；任务跑完时在上下文里取一个最可靠的
let currentOnebotRef = null;

// ───────────────────────── 本地文件清理 ─────────────────────────

async function cleanupLocal() {
  const days = cfg().keepDays;
  if (!days) return { removed: 0 };
  const root = downloadRoot();
  if (!fs.existsSync(root)) return { removed: 0 };
  const deadline = Date.now() - days * 86400000;
  let removed = 0;
  try {
    const groups = await fsp.readdir(root, { withFileTypes: true });
    for (const g of groups) {
      if (!g.isDirectory() || !/^jm-\d+$/.test(g.name)) continue;
      const gp = path.join(root, g.name);
      for (const item of await fsp.readdir(gp, { withFileTypes: true })) {
        const target = path.join(gp, item.name);
        try {
          const st = await fsp.stat(target);
          if (st.mtimeMs < deadline) {
            await fsp.rm(target, { recursive: true, force: true });
            removed += 1;
          }
        } catch {
          /* 单个失败不影响其它 */
        }
      }
      // 组目录空了就删掉
      try {
        if ((await fsp.readdir(gp)).length === 0) await fsp.rmdir(gp);
      } catch {
        /* ignore */
      }
    }
  } catch (error) {
    warn(`本地清理出错（已跳过）：${error?.message ?? error}`);
  }
  return { removed };
}

// ───────────────────────── 指令来源 ─────────────────────────

/**
 * 2026-10-06 修复「首次发车：群友」：
 *
 * 原来的键只取 sessionId，但**同一个群每轮对话都是新 session**。
 * 于是场景一变就认不出人：
 *   · 群友在私聊里发 JM123 → 归属记在 private:xxx 的 session 上；
 *   · 同一个本子后来在群里被引用（命中 12 小时 PDF 缓存）→ 群 session 查自己的
 *     键查不到 → first 为 null → 落到字面占位符 "群友"，
 *     结果所有人都被记成同一个"群友"。
 *
 * 现在改成**按会话（chatKey）记**，session 只作为兜底：
 * 同一个群里不管换多少轮 session，认到的都是同一个人。
 */
function callerKeys(ctx = {}) {
  const keys = [];
  const chat = String(ctx?.chatKey || '');
  const sess = String(ctx?.sessionId || '');
  if (chat) keys.push(`chat:${chat}`);
  if (sess) keys.push(`sess:${sess}`);
  return keys;
}

/** 兼容旧调用：取第一个（最优先）的键。 */
const callerKey = (ctx) => callerKeys(ctx)[0] || '';

function recordCallers(ctx = {}) {
  try {
    const entries = Array.isArray(ctx.triggerEntries) ? ctx.triggerEntries : [];
    const keys = callerKeys(ctx);
    if (!keys.length || !entries.length) return;

    const candidates = [];
    // 2026-10-06 修复「首次发车认错人」：
    //   原来 first = 批次里**最早**的一条非自己消息 —— 但触发器批次里
    //   经常先有别人插话（"脑子?"），于是把旁观者记成了发车的人。
    //   真正下指令的是 **@了机器人** 的那条；没有 @ 才退回最早的一条。
    const atMe = entries.filter((e) => e && !e.self && e.atMe === true
      && (e.senderId || e.senderName));
    const firstReal = entries.find((e) => e && !e.self && (e.senderId || e.senderName));
    const first = atMe[0] || firstReal;

    for (const e of entries) {
      if (e?.atMe === true) candidates.push({ id: String(e.senderId || ''), name: String(e.senderName || '') });
    }
    const last = entries[entries.length - 1];
    if (last && !last.self) candidates.push({ id: String(last.senderId || ''), name: String(last.senderName || '') });
    // 兜底：连 @ 都没有时，把最早说话的人也放进候选
    if (firstReal) candidates.push({ id: String(firstReal.senderId || ''), name: String(firstReal.senderName || '') });

    const rec = {
      first: first ? { id: String(first.senderId || ''), name: String(first.senderName || '') } : null,
      candidates,
      at: Date.now()
    };
    for (const k of keys) callerLog.set(k, rec);
  } catch (error) {
    warn(`记录指令来源失败：${error?.message ?? error}`);
  }
}

/** 读回指令来源：先按会话找，再退回本 session。 */
function lookupCaller(ctx = {}) {
  for (const k of callerKeys(ctx)) {
    const hit = callerLog.get(k);
    if (hit && Date.now() - hit.at < 15 * 60 * 1000) return hit;
  }
  return null;
}

// ───────────────────────── 生命周期 ─────────────────────────

export function setup(injected) {
  api = injected;
  void loadHistory();
  workerCache = { at: 0, result: null };

  // ── 工具 1：下载 ──────────────────────────────────────────────────────────
  api.registerTool({
    id: 'download_album',
    name: '下载禁漫漫画',
    category: 'media',
    icon: '📚',
    description:
      '把一本禁漫天堂（JMComic）漫画按 ID 下载到机器人本地，并（按设置）还原竖切、合成 PDF、'
      + '上传到「提出请求的这个会话」。'
      + '当群友发来漫画 ID（如 123456、jm123456、JM-123456）或 album 链接并希望下载时使用。'
      + '参数 album_id 传纯数字 ID（从对方消息里取，不要自己编）。'
      + '只在对方明确想下载时调用；消息里随便出现一个数字不要调用，拿不准先问一句。'
      + '这个工具是**异步入队**：调用后立刻返回，下载在后台进行，结果会自动发到群里，'
      + '不要因为看不到结果就重复调用同一个 ID。',
    parameters: {
      type: 'object',
      properties: {
        album_id: {
          type: ['integer', 'string'],
          description: '禁漫漫画 ID，纯数字，例如 123456（6~7 位）。也可传整条链接，工具会自己提取数字。',
        },
      },
      required: ['album_id'],
    },
    async execute(ctx, args) {
      const chatKey = String(ctx?.chatKey || '');
      const albumId = engine.normalizeAlbumId(args?.album_id);
      try {
        const c = cfg();
        if (!c.enabled) {
          return { content: '漫画下载功能被关掉了（技能设置里的「启用下载功能」）。请让管理员打开。', isError: true };
        }
        if (!albumId) {
          return { content: '没有拿到有效的漫画 ID：album_id 必须是纯数字（例如 123456）。请从对方消息里取出数字再试。', isError: true };
        }
        if (activeTasks.has(albumId)) {
          const t = activeTasks.get(albumId);
          return { content: `JM${albumId} 已经在处理中（阶段：${t.stage}，已开始 ${Math.round((Date.now() - t.startedAt) / 1000)} 秒）。不要重复调用。` };
        }
        if (!chatKey) return { content: '拿不到会话信息，无法在群里汇报结果。请在群聊里再试一次。', isError: true };

        // 权限（工具的 ctx 里没有发送者，用钩子记下的 callerLog）
        const perm = await checkPermission(ctx);
        if (!perm.ok) return { content: perm.reason, isError: true };

        // 每个会话同时只跑一本，避免群友连发把机器人带宽/配额打满
        const running = activeByChat.get(chatKey);
        if (running) {
          return { content: `这个会话已经有一本（JM${running}）在处理了，等它结束再发下一本。` };
        }

        const c2 = cfg();
        // 2026-10-06：查不到人时**不要**再写死 "群友" 进存档 ——
        // 那会把所有认不出的人都写成同一个名字，而且会永久落盘。
        // 宁可为空（显示层会跳过这一行），也不要写进一个假名字。
        const caller = lookupCaller(ctx);
        const firstCaller = caller?.first || perm.caller || { id: '', name: '' };
        const attributionKey = `${chatKey}:${albumId}`;
        if (!firstSubmitters.has(attributionKey)) {
          firstSubmitters.set(attributionKey, {
            id: firstCaller.id || '',
            name: firstCaller.name || '',
            at: Date.now()
          });
          if (!firstCaller.name) {
            warn(`JM${albumId} 没能认出首次发车的人（caller 为空）→ 这次先留空，不写占位名`);
          }
        }
        const task = {
          albumId,
          chatKey,
          kind: String(ctx?.kind || ''),
          who: firstCaller.id || '',
          whoName: firstCaller.name || '',
          control: { paused: false, deleted: false, child: null },
          stage: 'queued',
          startedAt: Date.now(),
          sender: ctx?.sender ?? null,
          onebot: ctx?.onebot ?? null,
        };
        activeTasks.set(albumId, task);
        activeByChat.set(chatKey, albumId);
        if (ctx?.onebot) currentOnebotRef = ctx.onebot;

        // 后台跑；这里立刻返回，不阻塞模型回合（这是本版最重要的改动）
        void (async () => {
          try {
            await runJob(task);
          } catch (error) {
            if (!task?.control?.deleted) warn(`后台任务异常（已记录）：${error?.stack ?? error}`);
          } finally {
            activeTasks.delete(albumId);
            if (activeByChat.get(chatKey) === albumId) activeByChat.delete(chatKey);
            void cleanupGroupFiles();
          }
        })();

        const worker = detectWorker();
        const plan = [
          c2.outputFormat === 'pdf' ? '合成 PDF' : '保留图片',
          c2.restore && worker.ok ? '还原竖切' : '',
          c2.uploadMode === 'off' ? '不上传' : '上传到本会话',
        ].filter(Boolean).join(' + ');

        return {
          content:
            `JM${albumId} 已经排上队开始处理了（${plan}）。`
            + '进度和结果会自动发到群里，你不需要再说什么、更不要重复调用这个工具；'
            + '只用一句话告诉群友「已开始处理，稍等」即可。',
        };
      } catch (error) {
        activeTasks.delete(albumId);
        if (activeByChat.get(chatKey) === albumId) activeByChat.delete(chatKey);
        warn(`入队失败 JM${albumId}：${error?.message ?? error}`);
        return { content: `排任务失败：${error?.message ?? error}`, isError: true };
      }
    },
  });

  // ── 工具 2：查任务状态 ────────────────────────────────────────────────────
  api.registerTool({
    id: 'control',
    name: '控制JM任务（暂停/继续/删除）',
    category: 'media',
    icon: '🎮',
    description:
      '控制一个正在处理的禁漫任务：action 填 "pause" 暂停下载、"resume" 继续下载、"delete" 删除（终止任务并清掉本地文件与已上传的群文件）。'
      + 'album_id 传纯数字 ID。群友发「暂停下载 JM123」「继续下载 JM123」「删除JM123」这类指令时使用。'
      + '结果由工具自己发到群里；调用一次就够，不要重复调用，也不要自己再编一条结果。',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['pause', 'resume', 'delete'],
          description: 'pause=暂停下载，resume=继续下载，delete=删除（任务+本地文件+群文件）',
        },
        album_id: {
          type: ['integer', 'string'],
          description: '禁漫漫画 ID，纯数字，例如 123456。',
        },
      },
      required: ['action', 'album_id'],
    },
    async execute(ctx, args) {
      try {
        const action = String(args?.action || '').toLowerCase();
        const albumId = engine.normalizeAlbumId(args?.album_id);
        if (!['pause', 'resume', 'delete'].includes(action)) {
          return { content: 'action 只能是 pause / resume / delete。', isError: true };
        }
        if (!albumId) return { content: 'album_id 必须是纯数字 ID（如 123456）。', isError: true };
        const chatKey = String(ctx?.chatKey || '');
        const text = await performControl({ action, albumId, onebot: ctx?.onebot ?? null, chatKey });
        // 结果直接发到当前会话（跟 today_list 一样自己发，避免模型复述丢消息）
        const sent = await sendText(ctx?.sender, ctx?.onebot, chatKey, text);
        return {
          content: sent
            ? `结果已直接发到群里（${text}）。你**不要**再复述这条结果，也不要重复调用本工具。`
            : `${text}\n（注意：这条结果没能自动发出去，请原样转告群友。）`,
        };
      } catch (error) {
        warn(`控制指令执行失败：${error?.message ?? error}`);
        return { content: `控制指令执行失败：${error?.message ?? error}`, isError: true };
      }
    },
  });

  api.registerTool({
    id: 'task_status',
    name: '查询漫画下载进度',
    category: 'media',
    icon: '⏳',
    description:
      '查询正在处理的漫画下载任务，以及最近的处理记录（成功/失败原因）。'
      + '当群友问「下好了吗」「刚才那个怎么没动静」「为什么失败了」时使用。无参数。',
    parameters: { type: 'object', properties: {} },
    async execute(ctx) {
      try {
        await loadHistory();
        const chatKey = String(ctx?.chatKey || '');
        const lines = [];

        const mine = [...activeTasks.values()].filter((t) => !chatKey || t.chatKey === chatKey);
        if (mine.length) {
          lines.push(`正在处理 ${mine.length} 本：`);
          for (const t of mine) {
            lines.push(`· JM${t.albumId}（${t.stage}，已 ${Math.round((Date.now() - t.startedAt) / 1000)} 秒）`);
          }
        } else {
          lines.push('当前没有正在处理的下载。');
        }

        const recent = taskHistory.filter((h) => !chatKey || h.chatKey === chatKey).slice(0, 5);
        if (recent.length) {
          lines.push('', '最近记录：');
          for (const h of recent) {
            const when = String(h.at || '').slice(5, 16).replace('T', ' ');
            lines.push(h.ok
              ? `· ${when} JM${h.id}「${toSimplified(h.title || '')}」成功，${h.pagesOk || 0}/${h.pages || 0} 张`
              : `· ${when} JM${h.id} 失败（${h.stage}）：${h.error || '未知原因'}`);
          }
        }
        return { content: lines.join('\n') };
      } catch (error) {
        warn(`查询任务状态失败：${error?.message ?? error}`);
        return { content: `查询失败：${error?.message ?? error}`, isError: true };
      }
    },
  });

  // ── 工具 3：本地收藏 ──────────────────────────────────────────────────────
  // ── 工具 5：今日JM 列表（编号 + 漫画名 + 作者/页数/标签）────────────────────
  api.registerTool({
    id: 'today_list',
    name: '今日JM',
    category: 'media',
    icon: '📋',
    description:
      '列出机器人本地已下载的所有禁漫漫画，每个编号后面标注漫画名、作者、页数、标签。'
      + '当群友说「今日JM」「今天的JM」「今天有什么JM」「JM列表」「本地有哪些漫画」时使用。无参数。'
      + '返回的内容是**已经排好版的成品文本**，请把它原样发给群友，不要改写、不要总结、不要加自己的话。',
    parameters: { type: 'object', properties: {} },
    async execute(ctx) {
      // today_list_selfsend
      // ⚠️ 这个工具**自己把消息发出去**，不靠模型再说一轮。
      //    原因：config.api.maxRounds = 1，模型只有一轮 —— 它调完工具后循环就结束了，
      //    根本没有第二次机会把工具结果发出来（会话会以 noreply 收尾，用户什么也看不到）。
      //    下载工具也是同样的思路：后台自己发消息，工具只负责入队。
      const chatKey = String(ctx?.chatKey || '');
      try {
        const root = downloadRoot();
        const built = fs.existsSync(root) ? await buildTodayList(root) : { text: '', count: 0 };
        const fallback = built.text
          || (fs.existsSync(root) ? '本地漫画列表是空的。把漫画编号发给我就能下。' : '本地还没有任何漫画。把漫画编号发给我就能下。');

        // 直接发到当前会话（群 / 私聊都走 sender）
        const sent = await sendText(ctx?.sender, ctx?.onebot, chatKey, fallback);

        return {
          content: sent
            ? '今日JM 列表已经直接发给群友了（工具自己发的）。你**不要**再复述一遍列表，'
              + '也不要调用 send_message 重复发送，更不要重复调用本工具。'
            : fallback,
        };
      } catch (error) {
        warn(`生成今日JM列表失败：${error?.message ?? error}`);
        return { content: `生成今日JM列表失败：${error?.message ?? error}`, isError: true };
      }
    },
  });

  api.registerTool({
    id: 'update_daily',
    name: '更新JM',
    category: 'media',
    icon: '🖼️',
    description:
      '抓取今天的禁漫站点更新，渲染成一张封面网格卡片图直接发到当前会话。'
      + '当群友说「更新JM」「JM更新」「今天有什么新本子」等时使用。无参数。'
      + '卡片由本工具自己发送，你**不要**再复述清单、不要调用 send_message、不要重复调用本工具。',
    parameters: { type: 'object', properties: {} },
    async execute(ctx) {
      const chatKey = String(ctx?.chatKey || '');
      // 同钩子口径：立即返回，后台渲染发送（工具执行同样可能被超时砍掉）
      dispatchJmCard(chatKey, '更新JM', ctx?.sender, ctx?.onebot, (c) => runUpdateJm(c, chatKey));
      return { content: '收到，正在抓取今天的更新并渲染封面卡片图，几秒内直接发到本会话。你不需要再发任何消息，不要调用 send_message，也不要重复调用本工具。' };
    },
  });

  api.registerTool({
    id: 'search_jm',
    name: '搜索JM',
    category: 'media',
    icon: '🔎',
    description:
      '按关键词或作者名搜索禁漫站点，把结果渲染成封面卡片图直接发到当前会话。'
      + '当群友想找某本漫画但没给编号时使用（如「搜JM 少妇」「找一下作者xxx的本子」）。'
      + 'keyword 填关键词或作者名；author 填 true 表示按作者名精确搜索。'
      + '卡片由本工具自己发送，你**不要**再复述结果、不要调用 send_message、不要重复调用本工具。',
    parameters: {
      type: 'object',
      properties: {
        keyword: { type: 'string', description: '搜索词：漫画名关键词或作者名' },
        author: { type: 'boolean', description: 'true = 按作者名精确搜索（默认 false = 全站搜索）' },
      },
      required: ['keyword'],
    },
    async execute(ctx, args) {
      const chatKey = String(ctx?.chatKey || '');
      const keyword = String(args?.keyword ?? '').trim();
      if (!keyword) return { content: 'keyword 不能为空。', isError: true };
      const mode = args?.author === true ? 'author' : 'site';
      // 同钩子口径：立即返回，后台渲染发送
      dispatchJmCard(chatKey, '搜索JM', ctx?.sender, ctx?.onebot, (c) => runSearchJm(c, chatKey, keyword, mode));
      return { content: `收到，正在搜索「${keyword}」并渲染结果卡片图，几秒到几十秒内直接发到本会话。你不需要再发任何消息，不要调用 send_message，也不要重复调用本工具。` };
    },
  });

  api.registerTool({
    id: 'library',
    name: '查看本地漫画收藏',
    category: 'media',
    icon: '🗂️',
    description:
      '列出机器人本地已经下载好的禁漫漫画（每本一行：ID、名称、图片数、时间）。'
      + '当群友问「本地有哪几本」「收藏里有没有 xxx」时使用。无参数。',
    parameters: { type: 'object', properties: {} },
    async execute() {
      try {
        const root = downloadRoot();
        if (!fs.existsSync(root)) return { content: `本地还没有任何漫画（目录 ${root} 还不存在）。` };
        const entries = await scanLibrary(root);
        if (!entries.length) return { content: '本地收藏是空的。群友把漫画 ID 发给我就能下。' };
        entries.sort((a, b) => b.mtime - a.mtime);
        const lines = entries.slice(0, 30).map((e) => {
          const when = new Date(e.mtime).toISOString().slice(0, 16).replace('T', ' ');
          return `· JM${e.id}「${e.name}」${e.pages ? `${e.pages} 张 · ` : ''}${e.pdf ? '有 PDF · ' : ''}${when}`;
        });
        return {
          content: `本地收藏共 ${entries.length} 本（列出最近 ${Math.min(30, entries.length)} 本）：\n${lines.join('\n')}\n\n目录：${root}`,
        };
      } catch (error) {
        warn(`读取本地收藏失败：${error?.message ?? error}`);
        return { content: `读取本地收藏失败：${error?.message ?? error}`, isError: true };
      }
    },
  });

  // ── 工具 4：存储与能力自检 ────────────────────────────────────────────────
  api.registerTool({
    id: 'storage',
    name: '查看存储与能力状态',
    category: 'system',
    icon: '🔧',
    description:
      '查看这个技能的环境状态：下载目录占用、是否具备还原/PDF 能力（Python + Pillow）、'
      + '当前群的群文件配额。当群友问「支持 PDF 吗」「磁盘满了吗」「群文件还有空间吗」时使用。无参数。',
    parameters: { type: 'object', properties: {} },
    async execute(ctx) {
      try {
        const c = cfg();
        const root = downloadRoot();
        const usage = await dirSize(root);
        const worker = detectWorker(true);
        const lines = [
          `下载目录：${root}`,
          `已占用：${humanSize(usage.bytes)}（${usage.files} 个文件）`,
          `清理策略：本地保留 ${c.keepDays || '不'} 天${c.groupFileKeepDays ? `，群文件 ${c.groupFileKeepDays} 天后自动删除` : ''}`,
          `输出格式：${c.outputFormat === 'pdf' ? 'PDF' : '原始图片'}${c.restore ? '（开启竖切还原）' : ''}`,
          `合成 PDF 后删除原图：${c.deleteImagesAfterPdf ? '已开启（PDF 失败时会自动保留原图）' : '未开启'}`,
          `还原/PDF 能力：${worker.ok
            ? `可用（Python ${worker.python.split(/[\\/]/).pop()}，Pillow ${worker.pillow}）`
            : `不可用 —— ${worker.error}。会降级为原样保存图片。`}`,
          `上传模式：${{ off: '不上传', request: '传回提出请求的会话', group: '只传群', private: '只传私聊' }[c.uploadMode]}`,
          `单文件上限：${c.maxUploadMB} MB（超限不切分 PDF，保留完整本地文件）`,
          `允许触发：${c.allowIds ? `仅管理员/白名单（${c.allowIds}）` : '所有人'}`,
        ];
        if (String(ctx?.kind) === 'group' && ctx?.onebot) {
          const q = await groupQuota(ctx.onebot, ctx.chatId);
          lines.push(q.ok
            ? `本群群文件：${q.fileCount}/${q.limitCount} 个，已用 ${humanSize(q.usedSpace)} / ${humanSize(q.totalSpace)}`
            : `本群群文件配额查询失败：${q.error}`);
        }
        return { content: lines.join('\n') };
      } catch (error) {
        warn(`存储自检失败：${error?.message ?? error}`);
        return { content: `自检失败：${error?.message ?? error}`, isError: true };
      }
    },
  });

  // 定时清理（本地 + 群文件）。activate 里起，deactivate 里必须清掉。
  log(`禁漫漫画下载技能已加载（目录：${downloadRoot()}，输出：${cfg().outputFormat}）`);
}

export function activate() {
  if (cleanupTimer) clearInterval(cleanupTimer);
  cleanupTimer = setInterval(() => {
    void cleanupLocal();
    void cleanupGroupFiles();
  }, 6 * 3600 * 1000);
  // 启动时先跑一次，别等 6 小时
  setTimeout(() => {
    void cleanupLocal();
  }, 20000);
  log('已启动：定时清理与任务队列就绪');
}

export function deactivate() {
  if (cleanupTimer) {
    clearInterval(cleanupTimer);
    cleanupTimer = null;
  }
  log('已停用：定时清理已停止（正在进行的下载任务不会被中断）');
}

export function dispose() {
  if (cleanupTimer) clearInterval(cleanupTimer);
  cleanupTimer = null;
  activeTasks.clear();
  activeByChat.clear();
  callerLog.clear();
  pendingHint.clear();
  uploadedGroupFiles.clear();
  currentOnebotRef = null;
}

// ───────────────────────── 目录统计 / 收藏扫描 ─────────────────────────

async function dirSize(root) {
  let bytes = 0;
  let files = 0;
  async function walk(p) {
    let entries = [];
    try {
      entries = await fsp.readdir(p, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const target = path.join(p, e.name);
      if (e.isDirectory()) {
        await walk(target);
      } else {
        try {
          bytes += (await fsp.stat(target)).size;
          files += 1;
        } catch {
          /* ignore */
        }
      }
    }
  }
  await walk(root);
  return { bytes, files };
}

/**
 * 「今日JM」：列出本地已下载的漫画，每个编号后标注漫画名、作者、页数、标签。
 * 纯本地读取（data/jm-comic/<id>/<子目录>/metadata.json），不联网、不受站点波动影响。
 *
 * 排序：按下载时间倒序（最近下的在前）。
 * 每本一行：
 *   · JM350234「董卓 上+下」— 作者：孫笑川 等 · 50 页 · 标签：中文/劇情向 · 有PDF
 */
async function buildTodayList(root, { limit = 50 } = {}) {
    const entries = await scanLibrary(root);
    if (!entries.length) return { text: '', count: 0 };

    // 尽量读取 metadata.json 拿作者/标签；读不到就用目录名/路径兜底
    const detail = new Map();
    for (const e of entries) {
        let meta = e.meta || null;
        if (!meta) {
            try {
                const dir = e.dir || e.path || '';
                if (dir) {
                    meta = JSON.parse(await fsp.readFile(path.join(dir, 'metadata.json'), 'utf8'));
                }
            } catch {
                meta = null;
            }
        }
        detail.set(String(e.id), meta);
    }

    const stamp = (e) => {
        const iso = detail.get(String(e.id))?.downloadedAt;
        const t = iso ? Date.parse(iso) : NaN;
        return Number.isFinite(t) ? t : Number(e.mtime || 0);
    };
    entries.sort((a, b) => stamp(b) - stamp(a));
    const shown = entries.slice(0, limit);

    // 日语标题翻译（2026-10-06）：标题含假名才翻，结果按原文缓存到磁盘。
    // 把译文写回 meta.name，后面的渲染逻辑就能直接用上。
    await ensureTranslatedTitles(shown.map((e) => {
        const meta = detail.get(String(e.id)) || {};
        const zh = toSimplified(String(meta.name || e.name || '').trim());
        return {
            title: zh,
            apply: (translated) => {
                const t = toSimplified(String(translated || '').trim());
                if (t) meta.name = t;
            },
        };
    }));

    const lines = shown.map((e) => {
        const meta = detail.get(String(e.id)) || {};
        // 2026-10-06：这里有三个坑一起修
        //   ① name/authors/tags/description 之前是从磁盘**原样**读出来的，
        //      没再过 toSimplified，于是列表里全是繁体（简介尤其明显）；
        //   ② "首次发车" 只给了昵称、没给 QQ 号；
        //   ③ 行太长。现在统一化简 + 补 QQ 号。
        const rawName = toSimplified(String(meta.name || e.name || ('JM' + e.id)).trim());
        // 去掉常见的汉化组/翻译组前缀，避免每行都被 [xxx漢化組] 顶满
        // 例："[禁漫漢化組](C108)[餃子部]妄想秘話" -> "妄想秘話"
        let name = rawName
            .replace(/^\s*(?:\[[^\]]*\]|\([^)]*\)|【[^】]*】)+\s*/g, '')
            .replace(/\s*\[[^\]]*?(?:漢化|汉化|翻譯|翻译|漢化組|字幕|掃圖|嵌字)[^\]]*?\]\s*/g, ' ')
            .replace(/\s{2,}/g, ' ')
            .trim();
        if (!name) name = rawName;
        // 仍然过长就截断，保证一行可读
        const shortName = name.length > 42 ? name.slice(0, 42) + '…' : name;
        const authors = Array.isArray(meta.authors)
            ? meta.authors.map((a) => toSimplified(String(a).trim())).filter((a) => a && a !== 'N/A')
            : [];
        const tags = Array.isArray(meta.tags)
            ? meta.tags.map((t) => toSimplified(String(t).trim())).filter(Boolean)
            : [];
        const pages = Number(meta.pages || e.pages || 0);

        const bits = [];
        if (authors.length) bits.push('作者：' + authors.slice(0, 3).join('、') + (authors.length > 3 ? ' 等' : ''));
        if (pages) bits.push(pages + ' 页');
        if (tags.length) bits.push('标签：' + tags.slice(0, 5).join('/') + (tags.length > 5 ? ' 等' : ''));
        if (e.pdf) bits.push('有 PDF');
        // 首次发车：昵称后面带上 QQ 号，方便认人（两者都没有就整段省掉）
        const fsName = toSimplified(String(meta?.firstSubmitter?.name || '').trim());
        const fsId = String(meta?.firstSubmitter?.id || '').trim();
        let submitter = '';
        if (fsName && fsId) submitter = `${fsName}(${fsId})`;
        else if (fsName) submitter = fsName;
        else if (fsId) submitter = fsId;
        const desc = toSimplified(String(meta?.description || '').trim());
        let line = '· JM' + e.id + '「' + shortName + '」' + (bits.length ? '— ' + bits.join(' · ') : '');
        if (submitter) line += '（首次发车：' + submitter + '）';
        if (desc) line += '\n   简介：' + (desc.length > 90 ? desc.slice(0, 90) + '…' : desc);
        return line;
    });

    const head = '本地漫画共 ' + entries.length + ' 本'
        + (entries.length > shown.length ? '（列出最近 ' + shown.length + ' 本）' : '') + '：';
    return {
        text: head + '\n' + lines.join('\n') + '\n\n想下载哪本，直接发编号（如 jm350234）即可。',
        count: entries.length,
    };
}

async function scanLibrary(root) {
  const out = [];
  let groups = [];
  try {
    groups = await fsp.readdir(root, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const g of groups) {
    if (!g.isDirectory()) continue;
    const groupPath = path.join(root, g.name);
    let subs = [];
    try {
      subs = await fsp.readdir(groupPath, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const sub of subs) {
      if (!sub.isDirectory()) continue;
      const dir = path.join(groupPath, sub.name);
      let meta = null;
      try {
        meta = JSON.parse(await fsp.readFile(path.join(dir, 'metadata.json'), 'utf8'));
      } catch {
        meta = null;
      }
      let mtime = Date.now();
      let pdf = false;
      try {
        mtime = (await fsp.stat(dir)).mtimeMs;
        pdf = (await fsp.readdir(dir)).some((f) => f.toLowerCase().endsWith('.pdf'));
      } catch {
        /* ignore */
      }
      const m = String(sub.name).match(/^(\d+)-(.*)$/);
      out.push({
        id: meta?.id || (m ? m[1] : String(g.name).replace(/^jm-/, '')),
        name: meta?.name || (m ? m[2] : sub.name),
        pages: Number(meta?.pagesOk || meta?.pages || 0) || 0,
        pdf,
        mtime,
        dir,            // 供「今日JM」读取 metadata.json 里的作者/标签
        meta,           // 已经解析好的完整元数据，避免二次读盘
      });
    }
  }
  return out;
}

// ───────────────────────── 更新JM / 搜索JM 直发管道 ─────────────────────────
// 2026-10-09：把「更新JM」「搜索JM」做成确定性直发（不经模型）：
//   · before-context 命中指令 → 这里直接渲染卡片 + 发送 → 返回 { handled: true }
//     （orchestrator 见 handled 就跳过模型，群友立刻看到图，不再赌模型那一轮）。
//   · 工具 update_daily / search_jm 走同一管道，供模型自主调用。
//   · 发送失败一律降级（文字清单/错误提示），不让指令无声无息。

/** 构建当日更新的卡片 payload（沿用 daily_updates.mjs --image 的画法）。 */
async function buildDailyPayload() {
  const base = await dailyUpdates.loadDigestItems({ simplify: toSimplified });
  if (!base.items.length) return null;
  return {
    title: `📥 今日禁漫更新 ${base.items.length} 本`,
    subtitle: `${base.date} · 截至 ${base.until} · 发漫画编号即可下载`,
    footnote: `共 ${base.items.length} 本（站点当日新上架/新章节）`,
    items: base.items,
  };
}

/** 保证当日状态新鲜：跨天 / 为空 / 超过 45 分钟没采集，就先静默抓 2 页。 */
async function ensureDailyFresh() {
  try {
    const st = JSON.parse(fs.readFileSync(dailyUpdates.stateFile(), 'utf8'));
    const fresh = st && st.date === dailyUpdates.todayKey() && Array.isArray(st.items) && st.items.length > 0
      && (Date.now() - (Number(st.lastRun) || 0) < 45 * 60 * 1000);
    if (fresh) return;
  } catch { /* 状态缺失/损坏就去采 */ }
  await dailyUpdates.collect({ pages: 2, quiet: true });
}

/** 渲染并发送封面卡片图。返回 { ok } 或 { error }。 */
async function sendCardImage(ctx, chatKey, payload, withCaption) {
  const imagePath = await dailyUpdates.renderDigestImage({
    payload,
    outPath: path.join(downloadRoot(), `daily-card-${Date.now()}.jpg`),
  });
  const r = await dailyUpdates.sendDigestImage({ onebot: ctx?.onebot, chatKey, payload, imagePath, withCaption });
  if (r && r.error) return { error: r.error };
  if (r === false) return { error: 'onebot 不可用（sendSegments 缺失）' };
  return { ok: true, imagePath };
}

/** 「更新JM」直发：保证新鲜 → 构建清单 → 渲染卡片 → 发送；渲染失败降级文字版。 */
async function runUpdateJm(ctx, chatKey) {
  await ensureDailyFresh();
  const payload = await buildDailyPayload();
  if (!payload) {
    await sendText(ctx?.sender, ctx?.onebot, chatKey, '今天还没有采集到禁漫更新（每 30 分钟自动抓一次，过会儿再试）。');
    return { ok: true };
  }
  const r = await sendCardImage(ctx, chatKey, payload, true);
  if (!r.error) return { ok: true };
  // 降级：文字清单 + 前几张封面
  try {
    const digest = await dailyUpdates.buildDigestFromState({ simplify: toSimplified });
    const s = await dailyUpdates.sendDigest({ onebot: ctx?.onebot, chatKey, digest, covers: 10 });
    if (s === true) return { ok: true };
    return { error: `卡片发送失败（${r.error}），文字兜底也失败（${s && s.error ? s.error : 'onebot 不可用'}）` };
  } catch (e) {
    return { error: `卡片发送失败（${r.error}），文字兜底异常（${e?.message ?? e}）` };
  }
}

/** 「搜索JM」直发：站点/作者搜索 → 渲染卡片 → 发送；无结果发短提示。 */
async function runSearchJm(ctx, chatKey, keyword, mode) {
  const found = await dailyUpdates.searchDigestItems({
    keyword,
    simplify: toSimplified,
    maxItems: 36,
    searchType: mode === 'author' ? 'author' : 'site',
  });
  if (!found || !Array.isArray(found.items) || !found.items.length) {
    await sendText(ctx?.sender, ctx?.onebot, chatKey, `没搜到「${keyword}」相关的本子（换个词试试；找作者请发「JM作者 名字」）。`);
    return { ok: true };
  }
  const payload = await dailyUpdates.buildSearchPayload({
    keyword,
    items: found.items,
    mode: mode === 'author' ? 'author' : 'site',
  });
  const r = await sendCardImage(ctx, chatKey, payload, true);
  if (r.error) return { error: r.error };
  return { ok: true };
}

/** 「今日JM」后台直发：优先当日站点更新封面卡片，没有当日数据才发本地列表。 */
async function runTodayJm(ctx, chatKey) {
  await ensureDailyFresh();
  const payload = await buildDailyPayload();
  if (payload) {
    const r = await sendCardImage(ctx, chatKey, payload, true);
    if (!r.error) return { ok: true };
    warn(`今日JM 卡片发送失败，降级本地列表：${r.error}`);
  }
  const root = downloadRoot();
  const built = fs.existsSync(root) ? await buildTodayList(root) : { text: '', count: 0 };
  const text = built.text
    || (fs.existsSync(root) ? '本地漫画列表是空的。把漫画编号发给我就能下。' : '本地还没有任何漫画。把漫画编号发给我就能下。');
  await sendText(ctx?.sender, ctx?.onebot, chatKey, text);
  return { ok: true };
}

// 后台直发防抖：同 chatKey 同类型正在跑就不再起一份
const jmDispatchInflight = new Map(); // `${chatKey}:${kind}` -> true

/** 后台执行 JM 直发。⚠️ 钩子有 5 秒超时（DEFAULT_HOOK_TIMEOUT_MS），慢返回值
 *  会被 Promise.race 丢弃、orchestrator 照样放跑模型（2026-10-09 踩坑）。
 *  所以指令命中一律：同步立即 return {handled:true}，渲染/发送丢到后台跑。 */
function dispatchJmCard(chatKey, kind, sender, onebot, task) {
  const key = `${chatKey}:${kind}`;
  if (jmDispatchInflight.get(key)) return;
  jmDispatchInflight.set(key, true);
  const ctx2 = { sender, onebot };
  (async () => {
    let r = null;
    try { r = await task(ctx2); } catch (error) { r = { error: error?.message ?? String(error) }; }
    if (r && r.error) {
      warn(`JM 直发（${kind}）失败：${r.error}`);
      try { await sendText(sender, onebot, chatKey, `JM ${kind} 失败：${r.error}`); } catch { /* 尽力而为 */ }
    }
  })().finally(() => jmDispatchInflight.delete(key)).catch(() => {});
}

// ───────────────────────── 钩子 ─────────────────────────
// ⚠️ 只有 5 个钩子名有效；工具的 ctx 里没有 triggerEntries，"谁在下指令"只能在这里记。

export const hooks = {
  async 'before-tool'(ctx = {}) {
    try {
      recordCallers(ctx);
    } catch (error) {
      warn(`before-tool 钩子出错（已跳过）：${error?.message ?? error}`);
    }
  },

  /** 组装提示词前：本轮出现"像漫画 ID"的内容时，记下来并在消息正文里补一句。 */
  async 'before-context'(ctx = {}) {
    try {
      recordCallers(ctx);
      if (!api || cfg().enabled === false) return;
      const entries = Array.isArray(ctx.triggerEntries) ? ctx.triggerEntries : [];

      // ── 「暂停下载 / 继续下载 / 删除JM」控制指令 ────────────────────────────
      // 命中就改写成强指令，让模型调用 jm-comic__control 执行（工具自己发确认），
      // 避免模型自由发挥或误把"暂停下载"当成聊天内容。
      for (const e of entries) {
        if (!e || e.self) continue;
        const cmd = parseControl(e.text);
        if (!cmd) continue;
        const who = String(e.senderName || e.senderId || '群友');
        controlRequests.set(callerKey(ctx), { ...cmd, who, at: Date.now() });
        const actionText = cmd.action === 'pause' ? '暂停下载' : cmd.action === 'resume' ? '继续下载' : '删除JM';
        e.text = `${actionText}（${who} 触发的固定指令）：请立刻调用工具 jm-comic__control，`
          + `action 填 "${cmd.action}"，album_id 填 ${cmd.id}。`
          + '工具会自己把结果发到群里，你**不要**再复述、不要补充、不要重复调用。';
        log(`JM 控制指令命中：${actionText} JM${cmd.id}（来自 ${who}）`);
        return;
      }

      // ── 「今日JM / 更新JM / 搜索JM」确定性直发 ─────────────────────────────
      // 2026-10-09：不再把指令全押在模型上（config.api.maxRounds=1，模型调完
      // 工具就没有第二轮；一旦工具自_send失败，整轮 noreply，用户什么都看不到，
      // 今天「今日JM 指令命中」后会话照样 noreply 就是这个坑）。现在命中即
      // 在钩子里直接渲染/发送，返回 { handled: true } 让 orchestrator 跳过模型。
      const chatKey0 = String(ctx.chatKey || ctx.session?.chatKey || '');
      for (const e of entries) {
        if (!e || e.self) continue;
        const raw = String(e.text || '').replace(/@\S+\s*/g, '').trim();

        if (TODAY_JM_RE.test(raw)) {
          const who = String(e.senderName || e.senderId || '群友');
          log('今日JM 指令命中（来自 ' + who + '）→ 后台直发当日更新卡片');
          // ⚠️ 不能在钩子里同步等渲染/发送（5 秒钩子超时会丢返回值、放跑模型），
          //    一律立即 handled + 后台执行。
          dispatchJmCard(chatKey0, '今日JM', ctx?.sender, ctx?.onebot, (c) => runTodayJm(c, chatKey0));
          return { handled: true, stopPropagation: true, skillId: 'jm-comic', reason: 'today-jm-direct' };
        }

        if (UPDATE_JM_RE.test(raw)) {
          const who = String(e.senderName || e.senderId || '群友');
          log('更新JM 指令命中（来自 ' + who + '）→ 后台直发封面卡片');
          dispatchJmCard(chatKey0, '更新JM', ctx?.sender, ctx?.onebot, (c) => runUpdateJm(c, chatKey0));
          return { handled: true, stopPropagation: true, skillId: 'jm-comic', reason: 'update-jm-direct' };
        }

        const authorMatch = raw.match(SEARCH_AUTHOR_RE);
        const searchMatch = !authorMatch ? raw.match(SEARCH_JM_RE) : null;
        const bareMatch = (!authorMatch && !searchMatch) ? raw.match(BARE_JM_SEARCH_RE) : null;
        if (authorMatch || searchMatch || bareMatch) {
          const keyword = String((authorMatch && authorMatch[1]) || (searchMatch && (searchMatch[1] || searchMatch[2])) || (bareMatch && bareMatch[1]) || '').trim();
          if (keyword) {
            const mode = authorMatch ? 'author' : 'site';
            const who = String(e.senderName || e.senderId || '群友');
            log(`搜索JM 指令命中（来自 ${who}，词：${keyword}${authorMatch ? '，作者模式' : ''}）→ 后台直发结果卡片`);
            dispatchJmCard(chatKey0, '搜索JM', ctx?.sender, ctx?.onebot, (c) => runSearchJm(c, chatKey0, keyword, mode));
            return { handled: true, stopPropagation: true, skillId: 'jm-comic', reason: 'search-jm-direct' };
          }
        }
      }

      let hit = null;
      for (const e of entries) {
        if (!e || e.self) continue;
        const text = String(e.text || '');
        // ① 明确写了 jm / JM 前缀，或发了 album/photo 链接 —— 高置信（数字要带边界）
        const jmPrefix = text.match(/(?:^|[^0-9a-zA-Z])(?:jm|JM|Jm)[\s\-_:：#]*(\d{2,9})(?!\d)/);
        const albumLink = text.match(/\/(?:album|photo)\/(\d{2,9})(?!\d)/);
        let m = jmPrefix || albumLink;
        // 明确的 JM 前缀/album 链接就是下载请求，不再交给模型自由猜测。
        let strong = Boolean(m);
        // ② 只有 @ 了机器人 + 一句纯数字 —— 也认为是"让我下这本"
        if (!m && e.atMe === true) {
          const bare = text.replace(/@\S+\s*/g, '').trim().match(/^#?(\d{2,9})$/);
          if (bare) {
            m = bare;
            strong = true;
          }
        }
        if (m && strong) hit = { id: m[1], who: String(e.senderName || e.senderId || '群友'), entry: e };
      }
      if (!hit) return;

      // 两条路都走：① 直接改本轮消息文本；② 留到 before-llm-messages 补 system 消息
      const note = `（这条消息里的 ${hit.id} 看起来是禁漫漫画 ID，来自 ${hit.who}。）`;
      const target = hit.entry;
      if (target && !String(target.text || '').includes('禁漫漫画 ID')) target.text = `${String(target.text || '')}${note}`;
      pendingHint.set(callerKey(ctx), {
        id: hit.id,
        who: hit.who,
        at: Date.now(),
        explicitDownload: /(?:^|[^0-9a-zA-Z])(?:jm|JM|Jm)[\s\-_:：#]*\d{2,9}(?!\d)|\/(?:album|photo)\/\d{2,9}(?!\d)/.test(String(hit.entry?.text || '')),
      });
    } catch (error) {
      warn(`before-context 钩子出错（已跳过）：${error?.message ?? error}`);
    }
  },

  /** 即将发给模型之前：把 ID 提示补成一条 system 消息（messages 是引用，可原地改）。 */
  async 'before-llm-messages'(ctx = {}) {
    try {
      const today = pendingToday.get(callerKey(ctx));
      if (today && Date.now() - today.at < 120000) {
        pendingToday.delete(callerKey(ctx));
        if (Array.isArray(ctx.messages)) {
          ctx.messages.push({
            role: 'system',
            content: '[jm-comic] 本轮是「今日JM」固定指令：调用 jm-comic__today_list，'
              + '并把返回文本原样发出（不改写/不总结/不补充）。',
          });
        }
      }
      const ctrl = controlRequests.get(callerKey(ctx));
      if (ctrl && Date.now() - ctrl.at < 120000) {
        controlRequests.delete(callerKey(ctx));
        if (Array.isArray(ctx.messages)) {
          ctx.messages.push({
            role: 'system',
            content: `[jm-comic] 本轮是固定的「${ctrl.action}」控制指令（来自 ${ctrl.who}）：`
              + `立刻调用 jm-comic__control，action 填 "${ctrl.action}"，album_id 填 ${ctrl.id}。`
              + '结果由工具自己发送；不要重复调用、不要自己编回复。',
          });
        }
      }
      const rec = pendingHint.get(callerKey(ctx));
      if (!rec || Date.now() - rec.at > 120_000) return;
      pendingHint.delete(callerKey(ctx));
      if (!Array.isArray(ctx.messages)) return;
      const content =
        `[jm-comic] 本轮消息里出现了禁漫漫画 ID ${rec.id}（来自 ${rec.who}）。`
        + (rec.explicitDownload
          ? '这是明确的下载指令，必须现在调用工具 '
            + `jm-comic__download_album，album_id 填 ${rec.id}；不要先追问确认，也不要只聊天。`
          : '如果对方是想让你下载这本漫画（或你上一轮已经答应帮他下），现在就调用工具 '
            + `jm-comic__download_album，album_id 填 ${rec.id}；如果只是顺口提到的数字，不要调用，先问一句确认。`)
        + '这个工具是异步的，调用后会立刻返回，不要重复调用。';
      if (ctx.messages.some((m) => String(m?.content || '').includes(`[jm-comic] 本轮消息里出现了禁漫漫画 ID ${rec.id}`))) return;
      ctx.messages.push({ role: 'system', content });
    } catch (error) {
      warn(`before-llm-messages 钩子出错（已跳过）：${error?.message ?? error}`);
    }
  },
};

// ───────────────────────── 可用性自检 ─────────────────────────

export function available() {
  const c = cfg();
  if (!c.enabled) return { ok: false, reason: '技能设置里的「启用下载功能」是关的' };
  if (!fetchImpl()) return { ok: false, reason: '当前运行环境没有可用的 fetch，无法联网下载' };
  const root = downloadRoot();
  try {
    fs.mkdirSync(root, { recursive: true });
  } catch (error) {
    return { ok: false, reason: `下载目录不可写（${root}）：${error?.message ?? error}` };
  }
  // Python/Pillow 缺失只是降级，不算不可用 —— 这里把状态说清楚，UI 里能看到
  const worker = detectWorker();
  if (c.outputFormat === 'pdf' && c.restore && !worker.ok) {
    return {
      ok: true,
      reason: '',
      detail: `PDF/还原不可用（${worker.error}），会降级为「原样保存图片」。装好 Pillow 或在设置里填 Python 路径即可启用。`,
    };
  }
  return { ok: true, detail: worker.ok ? `PDF/还原可用（Pillow ${worker.pillow}）` : '' };
}

export function promptSections() {
  const c = cfg();
  const worker = detectWorker();
  const bits = [];
  if (c.outputFormat === 'pdf' && worker.ok) {
    bits.push(`下载完成后会${c.restore ? '还原竖切并' : ''}合成 PDF`);
  } else {
    bits.push('下载完成后保留原始图片（不生成 PDF）');
  }
  if (c.uploadMode === 'off') bits.push('不会上传文件，只保存在机器人本地');
  else bits.push('会把文件上传到提出请求的那个会话（群文件 / 私聊文件）');
  if (c.allowIds) bits.push('只有管理员或白名单 QQ 才能触发下载');

  return [{
    id: 'jm-comic-rules',
    title: '禁漫漫画下载',
    priority: 50,
    content:
      '本群开了「禁漫漫画下载」技能。规则：\n'
      + `1. 有人发来禁漫漫画 ID（纯数字，如 123456，也常写成 jm123456 或 /album/123456）并想下载时，`
      + '调用 jm-comic__download_album，把数字放进 album_id。\n'
      + '2. 只在对方明确想下载时调用；群里随便出现的数字不要调用，拿不准先问一句确认。\n'
      + '3. 这个工具是**异步**的：调用后立刻返回，下载/还原/合成/上传都在后台跑，完成后会自动发消息。'
      + '**不要因为没立刻看到结果就重复调用同一个 ID。**\n'
      + '4. 群友说「今日JM」「今天有什么JM」「JM列表」时，调用 jm-comic__today_list，'
      + '并把返回文本**原样发出**（不改写、不总结、不补充）。\n'
      + '5. 对方问进度或「怎么没动静」时，调用 jm-comic__task_status；问「本地有哪几本」用 jm-comic__library；'
      + '问「支持 PDF 吗 / 磁盘满了吗 / 群文件还有空间吗」用 jm-comic__storage。\n'
      + '5. 你只需要用一两句话简短回应（本子名 + 页数 + 是否开始处理），**不要复述目录、不要罗列文件名**。\n'
      + '6. 失败时把工具返回的原因如实转达，并给出可照做的下一步，不要编造成功。\n'
      + '7. 这是成人向内容，只在群友主动索要时处理，不要主动推荐、不要描述内容。\n'
      + `当前设置：${bits.join('；')}。`,
  }];
}
