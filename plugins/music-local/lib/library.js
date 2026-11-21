// 本地曲库：扫描目录、播放状态、三种模式挑歌。
//
// 行为对齐 qq-bridge-main/src/music.js（按顺序 / 随机 / 单曲循环、指定歌名优先于
// 模式、随机尽量不重复上一首、历史只留最近 20 条）。差别只有两处：
//   · 状态文件路径由调用方给（QQ Agent 的数据目录），不写死在代码里；
//   · 找不到歌时的提示指向本插件的 music_list 工具。
import fs from 'node:fs';
import path from 'node:path';

/** 识别的音频扩展名。 */
export const AUDIO_EXT = ['.mp3', '.flac', '.wav', '.m4a', '.aac', '.ogg', '.opus', '.wma', '.ape'];

export const MODES = ['sequential', 'shuffle', 'repeat-one'];
export const MODE_ALIASES = {
  '顺序': 'sequential', '按顺序': 'sequential', sequential: 'sequential', order: 'sequential',
  '随机': 'shuffle', '随机播放': 'shuffle', shuffle: 'shuffle', random: 'shuffle',
  '单曲循环': 'repeat-one', '循环': 'repeat-one', '单曲': 'repeat-one', 'repeat-one': 'repeat-one', single: 'repeat-one',
};
export const MODE_LABELS = { sequential: '按顺序', shuffle: '随机', 'repeat-one': '单曲循环' };

/** 把用户给的模式名规范化；认不出来返回 null。 */
export function normalizeMode(input) {
  const raw = String(input ?? '').trim();
  return MODE_ALIASES[raw.toLowerCase()] || MODE_ALIASES[raw] || null;
}

/**
 * 扫描曲库（递归子目录，按标题排序）。
 * 目录不存在或没权限时返回空数组，不抛错 —— 调用方据此提示模型。
 */
export function scanLibrary(dir) {
  if (!dir || !fs.existsSync(dir)) return [];
  const out = [];
  const walk = (d) => {
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { walk(p); continue; }
      const ext = path.extname(e.name).toLowerCase();
      if (!AUDIO_EXT.includes(ext)) continue;
      let bytes = 0;
      try { bytes = fs.statSync(p).size; } catch { continue; }
      out.push({ name: e.name, title: path.basename(e.name, ext), path: p, bytes, ext });
    }
  };
  walk(dir);
  out.sort((a, b) => a.title.localeCompare(b.title, 'zh'));
  return out;
}

/** 把扩展名从歌名里去掉（用于关键词比对）。 */
export function stripExt(s) {
  return String(s ?? '').toLowerCase().replace(/\.(mp3|flac|wav|m4a|aac|ogg|opus|wma|ape)$/i, '');
}

const DEFAULT_STATE = { mode: 'sequential', index: -1, lastTitle: '', playCount: 0, history: [], lastPanelMode: '' };

/** 读播放状态（文件不存在 / 坏了都给默认值）。 */
export function loadState(file) {
  try {
    const raw = fs.readFileSync(file, 'utf8');
    return { ...DEFAULT_STATE, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_STATE };
  }
}

/** 写播放状态（历史只留最近 20 条，避免无限增长）。 */
export function saveState(file, st) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  st.history = (st.history || []).slice(-20);
  fs.writeFileSync(file, JSON.stringify(st, null, 2), 'utf8');
}

/**
 * 按模式挑下一首。
 *
 * @param {Array} library 曲库
 * @param {object} st      播放状态（会被就地更新）
 * @param {object} [opts]
 * @param {string} [opts.request] 指定歌名/关键词（给了就忽略模式，直接找这首）
 * @param {() => number} [opts.rand] 注入随机数，便于测试
 * @returns {{track:object, reason:string}|{error:string}}
 */
export function pickNext(library, st, { request = '', rand = Math.random } = {}) {
  if (!library.length) return { error: '曲库是空的。把音乐文件放进曲库目录、或在插件设置里改「曲库目录」。' };

  const norm = (s) => stripExt(s).trim();

  // 指定歌名：忽略模式，直接定位（先精确、再标题包含、最后文件名包含）
  if (request) {
    const q = norm(request);
    let hit = library.find((t) => norm(t.title) === q);
    if (!hit) hit = library.find((t) => norm(t.title).includes(q));
    if (!hit) hit = library.find((t) => norm(t.name).includes(q));
    if (!hit) return { error: `曲库里找不到「${request}」。用 music_list 看看有哪些歌。` };
    st.index = library.indexOf(hit);
    st.lastTitle = hit.title;
    st.playCount = (st.playCount || 0) + 1;
    st.history = [...(st.history || []), hit.title];
    return { track: hit, reason: '按你指定的歌名播放' };
  }

  if (st.mode === 'repeat-one') {
    if (st.index < 0 || st.index >= library.length) st.index = 0;
    const track = library[st.index];
    st.lastTitle = track.title;
    st.playCount = (st.playCount || 0) + 1;
    st.history = [...(st.history || []), track.title];
    return { track, reason: '单曲循环：继续这首' };
  }

  if (st.mode === 'shuffle') {
    if (library.length === 1) {
      st.index = 0;
    } else {
      let i;
      let guard = 0;
      do {
        i = Math.floor(rand() * library.length);
        guard += 1;
      } while (i === st.index && guard < 50);   // 尽量不重复上一首
      st.index = i;
    }
    const track = library[st.index];
    st.lastTitle = track.title;
    st.playCount = (st.playCount || 0) + 1;
    st.history = [...(st.history || []), track.title];
    return { track, reason: '随机：抽到这首' };
  }

  // sequential（默认）
  st.index = (st.index + 1) % library.length;
  const track = library[st.index];
  st.lastTitle = track.title;
  st.playCount = (st.playCount || 0) + 1;
  st.history = [...(st.history || []), track.title];
  return { track, reason: `按顺序：第 ${st.index + 1}/${library.length} 首` };
}
