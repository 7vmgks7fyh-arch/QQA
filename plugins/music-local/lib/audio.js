// 音频处理：找 ffmpeg、转成适合当 QQ 语音发的 MP3、超限切段。
//
// 为什么必须转码：QQ 语音（OneBot record 段）单条有体积上限，一首 4 分钟
// 128kbps 的 MP3 约 3.8MB，base64 后 5MB —— 会超。而语音消息在 QQ 端本来
// 就会压缩播放，高码率没意义。64kbps 单声道下 5 分钟约 2.4MB，安全落在上限内。
//
// 实现对齐 qq-bridge-main/src/music.js 的 prepareForSend / splitForSend（同一套
// 参数与 8% 余量估算），所以桥接那边验证过的行为在这里同样成立。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** 本文件在 <app>/plugins/music-local/lib/ 下 → 回到 QQ Agent 程序根目录。 */
const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(HERE, '..', '..', '..');

export const DEFAULT_BITRATE_KBPS = 64;
export const DEFAULT_MAX_BYTES = 4 * 1024 * 1024;
export const MAX_SEGMENT_BYTES = 8 * 1024 * 1024;

const ffCache = new Map();

/** ffmpeg 候选路径（按优先级）。QQ Agent 自带的那份排在最前，免安装。 */
function candidates(hint) {
  const list = [];
  const h = String(hint || '').trim();
  if (h) list.push(h);
  list.push(path.join(APP_ROOT, 'ffmpeg.exe'));
  list.push('C:\\Program Files\\ffmpeg\\bin\\ffmpeg.exe');
  if (process.env.LOCALAPPDATA) {
    list.push(path.join(process.env.LOCALAPPDATA, 'Programs', 'ffmpeg', 'bin', 'ffmpeg.exe'));
  }
  list.push('ffmpeg');   // 走 PATH
  return list;
}

/**
 * 找 ffmpeg，找不到返回 null（由调用方给出可读错误）。
 * 纯路径候选只判断存在性；`ffmpeg` 这种裸命令会真的执行 `-version` 探活。
 */
export function findFfmpeg(hint = '') {
  const key = String(hint || '');
  if (ffCache.has(key)) return ffCache.get(key);
  let found = null;
  for (const c of candidates(key)) {
    try {
      if (c.includes('\\') || c.includes('/')) {
        if (fs.existsSync(c)) { found = c; break; }
      } else {
        execFileSync(c, ['-version'], { stdio: 'ignore', timeout: 15000 });
        found = c;
        break;
      }
    } catch { /* 换下一个候选 */ }
  }
  ffCache.set(key, found);
  return found;
}

/** 清掉缓存（改了设置里的 ffmpegPath 后要重新探）。 */
export function resetFfmpegCache() {
  ffCache.clear();
}

function mb(n) {
  return (n / 1024 / 1024).toFixed(1);
}

/**
 * 转码 + 按需切段，产物是一组可以直接当语音发出的 MP3 路径。
 *
 * @param {string} inputPath 源音频
 * @param {object} [opts]
 * @param {string} [opts.ffmpeg]
 * @param {string} [opts.outDir] 临时目录（默认系统 temp）
 * @param {number} [opts.bitrateKbps] 默认 64
 * @param {number} [opts.maxBytes] 单段上限，默认 4MB
 * @param {number} [opts.maxSegments] 最多发几段，默认 3（超出只发前几段并说明）
 * @param {number} [opts.timeoutMs]
 * @returns {{ok:boolean, error?:string, segments:Array<{path:string,bytes:number,seconds:number}>,
 *            total:number, bitrateKbps:number, segmentSeconds:number, segmentsTotal:number,
 *            truncated:boolean, warning:string}}
 */
export function prepareSegments(inputPath, {
  ffmpeg, outDir, bitrateKbps = DEFAULT_BITRATE_KBPS, maxBytes = DEFAULT_MAX_BYTES,
  maxSegments = 3, timeoutMs = 600000,
} = {}) {
  const empty = {
    ok: false, segments: [], total: 0, bitrateKbps, segmentSeconds: 0,
    segmentsTotal: 0, truncated: false, warning: '',
  };
  const ff = ffmpeg || findFfmpeg();
  if (!ff) {
    return { ...empty, error: '找不到 ffmpeg：可以在插件设置里填「ffmpeg 路径」（QQ Agent 根目录自带一份 ffmpeg.exe）。' };
  }
  if (!inputPath || !fs.existsSync(inputPath)) {
    return { ...empty, error: `音频文件不存在：${inputPath}` };
  }
  const dir = outDir || path.join(os.tmpdir(), 'qq-agent-music-local');
  fs.mkdirSync(dir, { recursive: true });
  const tag = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const mono = path.join(dir, `mono-${tag}.mp3`);

  // 1) 先转码成单声道低码率 MP3（多数情况这一步就够了）
  try {
    execFileSync(ff, [
      '-y', '-v', 'error', '-i', inputPath,
      '-ac', '1', '-ar', '32000',
      '-c:a', 'libmp3lame', '-b:a', `${bitrateKbps}k`,
      '-map_metadata', '-1',
      mono,
    ], { stdio: 'ignore', timeout: timeoutMs });
  } catch (error) {
    return { ...empty, error: `转码失败：${error?.message ?? error}` };
  }
  if (!fs.existsSync(mono)) return { ...empty, error: '转码后没有产出文件' };

  const monoBytes = fs.statSync(mono).size;
  const totalSeconds = Math.round((monoBytes * 8) / (bitrateKbps * 1000));

  // 2) 没超限 → 就这一段
  if (monoBytes <= maxBytes) {
    return {
      ok: true, segments: [{ path: mono, bytes: monoBytes, seconds: totalSeconds }],
      total: monoBytes, bitrateKbps, segmentSeconds: totalSeconds,
      segmentsTotal: 1, truncated: false, warning: '',
    };
  }

  // 3) 超限 → 按时间切段。留 8% 余量：MP3 帧边界与头部开销会让实际略大于
  //    「字节数 / 码率」的估算值，卡太紧会出现「最后一段刚好超限」。
  //    切出来的段仍然超限（VBR 源、码率与估算不符）就缩短时间段重切，最多 3 次。
  const budget = Math.max(64 * 1024, Math.floor(maxBytes * 0.92));
  let segmentSeconds = Math.max(3, Math.floor((budget * 8) / (bitrateKbps * 1000)));
  let all = [];
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const outPattern = path.join(dir, `seg-${tag}-%03d.mp3`);
    try {
      execFileSync(ff, [
        '-y', '-v', 'error', '-i', mono,
        '-f', 'segment', '-segment_time', String(segmentSeconds),
        '-reset_timestamps', '1', '-c', 'copy',
        outPattern,
      ], { stdio: 'ignore', timeout: timeoutMs });
    } catch (error) {
      return { ...empty, total: monoBytes, error: `切段失败：${error?.message ?? error}` };
    }

    all = fs.readdirSync(dir)
      .filter((f) => f.startsWith(`seg-${tag}-`) && f.endsWith('.mp3'))
      .sort()
      .map((f) => {
        const p = path.join(dir, f);
        return { path: p, bytes: fs.statSync(p).size, seconds: segmentSeconds };
      });
    if (!all.length) return { ...empty, total: monoBytes, error: '切段后没有产出文件' };

    const probe = all.slice(0, Math.max(1, maxSegments));
    if (probe.every((s) => s.bytes <= maxBytes)) break;
    if (attempt === 2) break;
    cleanupFiles(all.map((s) => s.path));       // 重切前清掉这一轮的产物
    segmentSeconds = Math.max(3, Math.floor(segmentSeconds * 0.7));
  }

  const kept = all.slice(0, Math.max(1, maxSegments));
  const oversized = kept.filter((s) => s.bytes > maxBytes);
  const notes = [];
  if (all.length > kept.length) notes.push(`整首共 ${all.length} 段，本次只发前 ${kept.length} 段`);
  if (oversized.length) notes.push(`${oversized.length} 段仍超过单段上限（估算偏差）`);
  return {
    ok: true, segments: kept, total: monoBytes, bitrateKbps, segmentSeconds,
    segmentsTotal: all.length, truncated: all.length > kept.length,
    warning: notes.join('；'),
  };
}

/** 删掉一批临时文件（best-effort，删不掉不影响发送结果）。 */
export function cleanupFiles(paths = []) {
  let removed = 0;
  for (const p of paths) {
    try { fs.unlinkSync(p); removed += 1; } catch { /* 已被别的进程删掉 / 被占用 */ }
  }
  return removed;
}

/** 顺手清掉临时目录里超过 keepDays 天的旧文件（渲染/转码失败留下的残渣）。 */
export function purgeOldTemp(dir, keepDays) {
  if (!dir || !Number.isFinite(keepDays) || keepDays <= 0) return 0;
  let removed = 0;
  const cutoff = Date.now() - keepDays * 86400000;
  let entries = [];
  try { entries = fs.readdirSync(dir); } catch { return 0; }
  for (const name of entries) {
    const p = path.join(dir, name);
    try {
      if (fs.statSync(p).mtimeMs < cutoff) { fs.unlinkSync(p); removed += 1; }
    } catch { /* 忽略 */ }
  }
  return removed;
}
