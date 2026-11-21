// 本地点歌：把本地曲库里的歌以 QQ 语音消息发出去。
//
// 与 resources/app/skills/music（在线点歌）的分工 —— 这条边界是本插件存在的理由：
//   · 歌在本地曲库里（「放首本地的」「听曲库里的」「本地那首XX」）→ 本插件，发语音消息
//   · 歌在网上（「我要听歌」「放首歌」没指定本地）→ music 技能，发网易云/QQ音乐分享卡片
// 两者抢同一个意图就会互相打断，所以 prompt 段里明确写了判据。
//
// 出站一律走 ctx.sender.sendMedia（串行 → 限频 → 去重 → 留档），绝不直接调
// onebot.sendSegments —— 那样会跳过节流与留档，表现为「媒体把文字配额吃光后
// 突然发不出话」和「下一次运行不知道自己发过，重复刷屏」。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  MODES, MODE_LABELS, normalizeMode, scanLibrary,
  loadState, saveState, pickNext,
} from './lib/library.js';
import {
  findFfmpeg, resetFfmpegCache, prepareSegments, cleanupFiles, purgeOldTemp,
  DEFAULT_BITRATE_KBPS, DEFAULT_MAX_BYTES, MAX_SEGMENT_BYTES,
} from './lib/audio.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));

let api = null;
let coreModPromise = null;
let dataDirCache = null;
const scanCache = new Map();          // dir -> { at, list }
const SCAN_TTL_MS = 30000;

/** 数据目录（QQ Agent 的 DATA_DIR；读不到就退到插件目录下的 data/）。 */
async function dataDir() {
  if (dataDirCache) return dataDirCache;
  try {
    const mod = await import('../../src/config.js');
    dataDirCache = mod.DATA_DIR || path.join(HERE, 'data');
  } catch {
    dataDirCache = path.join(HERE, 'data');
  }
  return dataDirCache;
}

async function coreConfig() {
  try {
    if (!coreModPromise) coreModPromise = import('../../src/config.js');
    const mod = await coreModPromise;
    return mod.getConfig ? mod.getConfig() : null;
  } catch {
    return null;
  }
}

async function statePath() {
  return path.join(await dataDir(), 'music-local', 'state.json');
}

function tempDir() {
  return path.join(dataDirCache || path.join(HERE, 'data'), 'music-local', 'tmp');
}

/** 本地路径 → OneBot 认的 file URI。优先用核心的 toFileUri（转义规则一致）。 */
async function toFileUri(p) {
  try {
    const mod = await import('../../src/sender.js');
    if (typeof mod.toFileUri === 'function') return mod.toFileUri(p);
  } catch { /* 退到下面的实现 */ }
  const slash = String(p).replace(/\\/g, '/');
  const body = slash.replace(/^\/+/, '');
  const encoded = encodeURI(body).replace(/[?#]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  return 'file:///' + encoded;
}

/** 取配置（面板设置合并了 plugin.json 里的默认值）。 */
function cfgOf() {
  const raw = (api && typeof api.config === 'function' ? api.config() : null) || {};
  const clamp = (v, lo, hi, def) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return def;
    return Math.min(hi, Math.max(lo, n));
  };
  return {
    musicDir: String(raw.musicDir || '').trim(),
    mode: normalizeMode(raw.mode) || 'sequential',
    bitrateKbps: clamp(raw.bitrateKbps, 24, 320, DEFAULT_BITRATE_KBPS),
    maxSendMb: clamp(raw.maxSendMb, 0.5, MAX_SEGMENT_BYTES / 1024 / 1024, DEFAULT_MAX_BYTES / 1024 / 1024),
    maxSegments: clamp(raw.maxSegments, 1, 10, 3),
    keepTemp: raw.keepTemp === true,
    tempKeepDays: clamp(raw.tempKeepDays, 0, 90, 3),
    ffmpegPath: String(raw.ffmpegPath || '').trim(),
    allowCrossChat: raw.allowCrossChat === true,
    crossChatAllow: String(raw.crossChatAllow || ''),
    quoteTrigger: raw.quoteTrigger !== false,
    listLimit: clamp(raw.listLimit, 1, 200, 25),
  };
}

/** 曲库（带 30 秒缓存；同一轮里连续调用不会反复读盘）。 */
function libraryOf(cfg, { fresh = false } = {}) {
  const dir = cfg.musicDir;
  if (!dir) return { dir, list: [], error: '还没设置「曲库目录」——去 设置 → 工具与技能 → 本地点歌 里填上音乐文件夹。' };
  const hit = scanCache.get(dir);
  if (!fresh && hit && Date.now() - hit.at < SCAN_TTL_MS) return { dir, list: hit.list };
  const list = scanLibrary(dir);
  scanCache.set(dir, { at: Date.now(), list });
  return { dir, list };
}

/** 跨会话白名单：'group:123 private:456' / 逗号或换行分隔；留空 = 不限制。 */
function allowedCrossTarget(cfg, chatKey) {
  const raw = cfg.crossChatAllow.split(/[\s,，;；]+/).map((s) => s.trim()).filter(Boolean);
  if (!raw.length) return true;
  const norm = (s) => {
    const m = /^(group|private)[:_]?(\d+)$/i.exec(s.replace(/群|私聊|私/g, '').trim());
    if (m) return `${m[1].toLowerCase()}:${m[2]}`;
    return /^\d+$/.test(s) ? null : s.toLowerCase();
  };
  const key = norm(chatKey);
  return raw.some((r) => norm(r) === key);
}

/** 解析模型给的 target（'group:123' / '群 123' / 'private:456' / '私聊 456'）。 */
function parseTarget(input) {
  const s = String(input || '').trim();
  if (!s) return null;
  let m = /^(group|private)\s*[:：_]?\s*(\d+)$/i.exec(s);
  if (m) return { kind: m[1].toLowerCase(), id: m[2] };
  m = /^(群|群里|群聊|g)\s*[:：_]?\s*(\d+)$/i.exec(s);
  if (m) return { kind: 'group', id: m[2] };
  m = /^(私聊|私|好友|private|p)\s*[:：_]?\s*(\d+)$/i.exec(s);
  if (m) return { kind: 'private', id: m[2] };
  m = /^(\d+)$/.exec(s);
  if (m) return { kind: '?', id: m[1] };
  return null;
}

function ok(text) { return { content: text }; }
function fail(text) { return { content: text, isError: true }; }

function fmtBytes(n) {
  if (n < 1024) return `${n}B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)}KB`;
  return `${(n / 1024 / 1024).toFixed(1)}MB`;
}
function fmtDuration(sec) {
  const s = Math.round(Number(sec) || 0);
  if (!s) return '未知时长';
  const m = Math.floor(s / 60);
  return m ? `${m} 分 ${s % 60} 秒` : `${s} 秒`;
}

const stats = { plays: 0, segments: 0, bytes: 0, lastAt: 0, lastTitle: '', lastTarget: '', lastError: '' };

// ── 工具 ────────────────────────────────────────────────────────────────────

async function toolList(ctx, args = {}) {
  const cfg = cfgOf();
  const { dir, list, error } = libraryOf(cfg, { fresh: true });
  if (error) return fail(error);
  if (!list.length) return fail(`曲库是空的：${dir} 里没有找到音频文件。把歌放进去，或在设置里改「曲库目录」。`);

  const q = String(args.query || '').trim().toLowerCase();
  const hit = q ? list.filter((t) => t.title.toLowerCase().includes(q) || t.name.toLowerCase().includes(q)) : list;
  const limit = Math.min(Number(args.limit) || cfg.listLimit, 200);
  const st = loadState(await statePath());
  const mode = MODE_LABELS[st.mode] || MODE_LABELS[cfg.mode];
  const shown = hit.slice(0, limit).map((t, i) => `${i + 1}. ${t.title}（${fmtBytes(t.bytes)}）`);

  const head = q
    ? `曲库「${dir}」里匹配「${args.query}」的有 ${hit.length} 首（共 ${list.length} 首）：`
    : `曲库「${dir}」共 ${list.length} 首，当前模式：${mode}${st.lastTitle ? `，上次播放：${st.lastTitle}` : ''}：`;
  const tail = hit.length > shown.length ? `\n（还有 ${hit.length - shown.length} 首没列，用 query 缩小范围）` : '';
  return ok(`${head}\n${shown.join('\n')}${tail}`);
}

async function toolPlay(ctx, args = {}) {
  const cfg = cfgOf();
  if (!ctx?.sender || typeof ctx.sender.sendMedia !== 'function') {
    return fail('发送通道不可用（ctx.sender 缺失），这首歌没能发出去。');
  }

  // 目标会话：默认当前会话；换会话要同时过「本插件开关」和「核心的跨会话发送开关」
  const current = String(ctx.chatKey || '');
  const wanted = parseTarget(args.target);
  let chatKey = current;
  if (wanted) {
    const resolved = wanted.kind === '?' ? (current.startsWith('group:') ? `group:${wanted.id}` : `private:${wanted.id}`) : `${wanted.kind}:${wanted.id}`;
    if (resolved !== current) {
      if (!cfg.allowCrossChat) {
        return fail('跨会话发送没开：先在 设置 → 工具与技能 → 本地点歌 里打开「允许发到别的会话」，并填好白名单。');
      }
      const core = await coreConfig();
      if (core && core.tools && core.tools.crossChatSend !== true) {
        return fail('核心的「跨会话发送」开关是关的（设置 → 工具与技能），本插件不会绕过它。');
      }
      if (!allowedCrossTarget(cfg, resolved)) {
        return fail(`目标 ${resolved} 不在本插件的跨会话白名单里。`);
      }
      chatKey = resolved;
    }
  }

  const { dir, list, error } = libraryOf(cfg, { fresh: true });
  if (error) return fail(error);

  const file = await statePath();
  const st = loadState(file);
  // 面板里的「播放模式」是默认值。判据：它和上次记下的面板值不同 = 用户在面板上改过 →
  // 以面板为准；否则保留群里最后一次切换的模式，不然群友说「随机」下一轮就被默认值抹掉。
  if (String(st.lastPanelMode ?? '') !== String(cfg.mode || '')) {
    if (!args.mode && !args.song) st.mode = cfg.mode;
    st.lastPanelMode = cfg.mode;
  }
  if (args.mode) {
    const m = normalizeMode(args.mode);
    if (!m) return fail(`认不出模式「${args.mode}」。可用：${MODES.join(' / ')}（或中文的 顺序 / 随机 / 单曲循环）。`);
    st.mode = m;
  }
  if (!MODES.includes(st.mode)) st.mode = 'sequential';

  const picked = pickNext(list, st, { request: String(args.song || '').trim() });
  if (picked.error) return fail(picked.error);
  const track = picked.track;
  saveState(file, st);

  // 转码（+ 必要时切段）
  purgeOldTemp(tempDir(), cfg.tempKeepDays);
  const ff = findFfmpeg(cfg.ffmpegPath);
  const prep = prepareSegments(track.path, {
    ffmpeg: ff,
    outDir: tempDir(),
    bitrateKbps: cfg.bitrateKbps,
    maxBytes: Math.round(cfg.maxSendMb * 1024 * 1024),
    maxSegments: cfg.maxSegments,
  });
  if (!prep.ok) {
    stats.lastError = String(prep.error || '转码失败');
    return fail(`这首歌没能发出去：${prep.error}`);
  }

  const quote = cfg.quoteTrigger && chatKey === current && ctx.replyToMessageId ? ctx.replyToMessageId : null;
  let sentCount = 0;
  let firstError = '';
  const total = prep.segments.length;
  for (let i = 0; i < total; i += 1) {
    const seg = prep.segments[i];
    const suffix = total > 1 ? `（${i + 1}/${total} 段）` : '';
    try {
      await ctx.sender.sendMedia(chatKey, [{ type: 'record', data: { file: await toFileUri(seg.path) } }], {
        label: `[语音] ${track.title}${suffix}`,
        // 分钟桶：同一分钟内重复触发同一首会被去重挡住（防误双发），过一分钟又能再播
        // —— 单曲循环模式靠这个才不会被自己挡住。
        dedupeKey: `music-local:${track.path}:${Math.floor(Date.now() / 60000)}:${i}`,
        ...(i === 0 && quote ? { replyToMessageId: quote } : {}),
      });
      sentCount += 1;
      stats.segments += 1;
      stats.bytes += seg.bytes;
    } catch (err) {
      if (!firstError) firstError = String(err?.message ?? err);
      break;      // 限频/重复等原因失败就别硬撑着把剩下几段也砸出去
    }
  }

  if (!cfg.keepTemp) cleanupFiles(prep.segments.map((s) => s.path));

  if (!sentCount) {
    stats.lastError = firstError || '发送失败';
    return fail(`语音发送失败：${firstError || '未知原因'}。可以改用 send_message 打字说明。`);
  }

  stats.plays += 1;
  stats.lastAt = Date.now();
  stats.lastTitle = track.title;
  stats.lastTarget = chatKey;
  stats.lastError = '';

  const modeLabel = MODE_LABELS[st.mode] || st.mode;
  const bits = [
    `已发出语音：《${track.title}》`,
    `${sentCount}/${total} 段，共 ${fmtBytes(prep.segments.slice(0, sentCount).reduce((a, s) => a + s.bytes, 0))}，`
      + `${cfg.bitrateKbps}kbps 单声道，约 ${fmtDuration(prep.segmentSeconds * sentCount)}`,
    `模式：${modeLabel}（${picked.reason}）`,
  ];
  if (chatKey !== current) bits.push(`已发到 ${chatKey}`);
  if (prep.warning) bits.push(prep.warning);
  if (!ff) bits.push('没找到 ffmpeg，未转码（可能超限）');
  bits.push('接下来不要复述歌名、也不要贴链接，直接结束这一轮。');
  return ok(bits.join('；'));
}

async function toolMode(ctx, args = {}) {
  const cfg = cfgOf();
  const file = await statePath();
  const st = loadState(file);
  if (!args.mode) {
    const now = MODE_LABELS[st.mode] || st.mode;
    return ok(`当前模式：${now}。可选：${MODES.map((m) => `${m}（${MODE_LABELS[m]}）`).join(' / ')}。`);
  }
  const m = normalizeMode(args.mode);
  if (!m) return fail(`认不出模式「${args.mode}」。可用：顺序 / 随机 / 单曲循环。`);
  st.mode = m;
  saveState(file, st);
  const extra = m === 'repeat-one'
    ? (st.lastTitle ? `会一直重发《${st.lastTitle}》。` : '还没播过歌，先点一首。')
    : (m === 'shuffle' ? '下次随机抽一首，尽量不重复上一首。' : '下次按曲库顺序播下一首。');
  return ok(`模式已切换为「${MODE_LABELS[m]}」。${extra}`);
}

// ── 插件入口 ────────────────────────────────────────────────────────────────

export function setup(a) {
  api = a;

  a.registerTool({
    id: 'music_list',
    name: '查本地曲库',
    category: 'query',
    description: '列出或搜索本地音乐曲库里的歌（歌名 + 大小 + 当前播放模式）。想点歌但不确定曲库里有没有、或需要歌名时先调它。',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '关键词，按歌名/文件名模糊匹配；留空则列出全部（截断到 limit 条）。' },
        limit: { type: 'number', description: '最多列几条，默认取设置里的「列表条数」（25）。' },
      },
    },
    execute: toolList,
  });

  a.registerTool({
    id: 'music_play',
    name: '点本地歌',
    category: 'media',
    description: '从本地曲库挑一首歌，转码后以 QQ 语音消息发出（发到当前会话；换会话需要面板里开跨会话发送）。群友明确要听本地/曲库里的歌时用它，别用文字列歌名代替。',
    parameters: {
      type: 'object',
      properties: {
        song: { type: 'string', description: '歌名或关键词（可只给一部分）。给了就忽略播放模式，直接找这首；没给就按当前模式挑下一首。' },
        mode: { type: 'string', description: '临时切换模式：sequential/顺序、shuffle/随机、repeat-one/单曲循环。不改面板设置，只影响这一次与之后的记忆。' },
        target: { type: 'string', description: '发送目标，如 group:123456 或 private:10001；留空 = 当前会话。需要面板里打开「允许发到别的会话」。' },
      },
    },
    execute: toolPlay,
  });

  a.registerTool({
    id: 'music_mode',
    name: '设置播放模式',
    category: 'query',
    description: '查看或设置本地曲库的播放模式：顺序（sequential）、随机（shuffle）、单曲循环（repeat-one）。',
    parameters: {
      type: 'object',
      properties: {
        mode: { type: 'string', description: '顺序 / 随机 / 单曲循环（或 sequential / shuffle / repeat-one）。留空只看当前模式。' },
      },
    },
    execute: toolMode,
  });

  a.log('本地点歌已加载：工具 music_list / music_play / music_mode');
  return { id: 'music-local' };
}

/** 面板/排障用的状态快照；同时把渲染与曲库能力开放给别的插件。 */
export const providers = {
  'music-local.status': () => {
    const cfg = cfgOf();
    const { dir, list } = libraryOf(cfg);
    const ff = findFfmpeg(cfg.ffmpegPath);
    return {
      dir,
      tracks: list.length,
      mode: cfg.mode,
      ffmpeg: ff || '',
      bitrateKbps: cfg.bitrateKbps,
      maxSendMb: cfg.maxSendMb,
      crossChat: cfg.allowCrossChat,
      ...stats,
    };
  },
  'music.local': (query = {}) => {
    const cfg = cfgOf();
    const { dir, list } = libraryOf(cfg, { fresh: query.fresh === true });
    const q = String(query.query || '').trim().toLowerCase();
    const hit = q ? list.filter((t) => t.title.toLowerCase().includes(q)) : list;
    return { dir, count: list.length, matches: hit.slice(0, Number(query.limit) || 20).map((t) => ({ title: t.title, path: t.path, bytes: t.bytes })) };
  },
};

export function dispose() {
  scanCache.clear();
  resetFfmpegCache();
  api = null;
}
