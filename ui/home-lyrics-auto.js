/* 自动找歌词（2026-11-03）：本地歌曲播放后，没有歌词就去 LRCLIB（lrclib.net，公开免费的歌词库）找带时间轴的 LRC，
   找到后交给 HomeMusicLyrics.loadLrc 保存，下次直接读本地。歌词卡里多一个「在线找歌词」按钮，再点一次换下一个候选。
   · 商店试听只有整首歌中间的 30 秒，整首歌的时间轴对不上，所以试听不自动找、按钮也停用。
   · 只发送歌名（本地文件名）到 lrclib.net；CSP 的 connect-src 在 index.html 和 src/app.js 两处都要放行。 */
(() => {
'use strict';
const audio = document.querySelector('#music-audio');
const tools = document.querySelector('.home-lyrics-tools');
const state = tools?.querySelector('.home-lyrics-state');
if (!audio || !tools || !state) return;

const API = 'https://lrclib.net/api/search?';
const found = new Map();   // trackKey → { list: 候选, at: 当前用到第几个 }
const missed = new Set();  // 这次打开里已经确认找不到的
let busy = '';

const css = document.createElement('style');
css.textContent = '.home-lyrics-tools button:disabled{opacity:.45;cursor:default}.home-lyrics-tools button[hidden]{display:none}';
document.head.append(css);

const btn = document.createElement('button');
btn.type = 'button';
btn.className = 'home-lyrics-find';
btn.textContent = '在线找歌词';
tools.querySelector('.home-lyrics-import')?.before(btn);

const key = () => audio.dataset.trackKey || '';
// 本地歌曲和网易云整首版（netease:）都是整首，时间轴对得上；只有 iTunes 试听（itunes:）不找（2026-11-12）
const isLocal = () => !!key() && !key().startsWith('itunes:');
const lyricsApi = () => window.HomeMusicLyrics;

/* 本地文件名常见写法：「01. 陈奕迅 - 十年 (Live) [320k]」→「陈奕迅 十年」 */
function cleanTitle(raw) {
  return String(raw || '')
    .replace(/\.[a-z0-9]{2,4}$/i, '')
    .replace(/^\s*\d{1,3}[\s._-]+/, '')
    .replace(/[\[【(（][^\]】)）]*(?:k|kbps|flac|mp3|hq|sq|无损|伴奏|320|128)[^\]】)）]*[\]】)）]/gi, '')
    .replace(/[_\-–—·]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function waitDuration(ms = 3000) {
  if (Number.isFinite(audio.duration) && audio.duration > 0) return Promise.resolve(audio.duration);
  return new Promise((resolve) => {
    const done = () => { clearTimeout(t); audio.removeEventListener('loadedmetadata', done); resolve(Number.isFinite(audio.duration) ? audio.duration : 0); };
    const t = setTimeout(done, ms);
    audio.addEventListener('loadedmetadata', done);
  });
}

/* 候选排序：必须有时间轴；时长越接近越好；歌名出现在搜索词里加分 */
function rank(list, query, duration) {
  const q = query.toLowerCase();
  return list
    .filter((x) => typeof x.syncedLyrics === 'string' && /\[\d+:\d{2}/.test(x.syncedLyrics))
    .map((x) => {
      let score = duration > 0 && x.duration ? Math.abs(x.duration - duration) : 30;
      if (x.trackName && !q.includes(String(x.trackName).toLowerCase())) score += 25;
      if (x.artistName && q.includes(String(x.artistName).toLowerCase())) score -= 5;
      return { x, score };
    })
    .sort((a, b) => a.score - b.score)
    .map((s) => s.x);
}

function sync() {
  const k = key();
  btn.hidden = !k;
  btn.disabled = !!busy || !k || !isLocal();
  btn.title = !k ? '' : !isLocal() ? '试听只有 30 秒片段，歌词时间轴对不上；整首播放的歌才能自动找' : found.get(k)?.list.length > 1 ? '不对的话再点一次，换下一个结果' : '去 LRCLIB 找带时间轴的歌词';
  btn.textContent = busy === k ? '正在找…' : found.get(k)?.list.length > 1 ? '换一个歌词' : '在线找歌词';
}

const RETRY_MS = [1500, 3000, 5000];
async function lookup({ manual = false, retry = RETRY_MS.length } = {}) {
  const k = key(), api = lyricsApi();
  if (!k || !api || !isLocal() || busy) return;
  // 已经有候选：手动点就换下一个
  const have = found.get(k);
  if (have && manual) {
    if (have.list.length < 2) { state.textContent = '只找到这一个版本'; return; }
    have.at = (have.at + 1) % have.list.length;
    apply(k, have);
    return;
  }
  if (!manual && (missed.has(k) || api.getCount() > 0)) return;
  const query = cleanTitle([audio.dataset.trackTitle, audio.dataset.trackArtist].filter(Boolean).join(' '));
  if (!query) return;
  busy = k; sync();
  state.textContent = '正在找「' + query + '」的歌词…';
  try {
    const ac = new AbortController(), timer = setTimeout(() => ac.abort(), 15000);
    const [res, duration] = await Promise.all([
      fetch(API + new URLSearchParams({ q: query }), { signal: ac.signal, credentials: 'omit' }),
      waitDuration()
    ]);
    clearTimeout(timer);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const list = rank(await res.json(), query, duration);
    if (key() !== k) return;
    if (!list.length) { missed.add(k); state.textContent = '没找到带时间轴的歌词 · 可以手动导入 LRC'; return; }
    const entry = { list: list.slice(0, 8), at: 0 };
    found.set(k, entry);
    apply(k, entry);
  } catch (e) {
    // lrclib.net 时不时回 503 或者 15 秒都没响应（实测重试就好）：退避重试最多 3 次
    if (retry > 0 && key() === k) {
      busy = '';
      state.textContent = '歌词库有点忙，稍后自动重试…';
      setTimeout(() => { if (key() === k) lookup({ manual: true, retry: retry - 1 }); }, RETRY_MS[RETRY_MS.length - retry]);
      return;
    }
    if (key() === k) state.textContent = e.name === 'AbortError' ? '找歌词超时 · 稍后再点「在线找歌词」' : '歌词库暂时连不上 · 可以手动导入 LRC';
  } finally {
    if (busy === k) busy = '';
    sync();
  }
}

function apply(k, entry) {
  const pick = entry.list[entry.at];
  if (key() !== k || !pick) return;
  if (lyricsApi()?.loadLrc(pick.syncedLyrics)) {
    const who = [pick.artistName, pick.trackName].filter(Boolean).join(' - ');
    state.textContent = '已自动找到：' + who + (entry.list.length > 1 ? '（' + (entry.at + 1) + '/' + entry.list.length + '）' : '') + ' · 已保存';
    window.HomeLyricsStage?.refresh?.();
  } else state.textContent = '这份歌词解析失败 · 再点一次换一个';
  sync();
}

btn.addEventListener('click', () => lookup({ manual: true }));
// 歌词模块先在同一个事件里读本地保存的歌词；等它读完再判断要不要去找
audio.addEventListener('musictrackchange', () => { sync(); setTimeout(() => lookup(), 0); });
audio.addEventListener('emptied', sync);
sync();

window.HomeLyricsAuto = { lookup: () => lookup({ manual: true }), cleanTitle };
})();
