// 小屋音乐播放器的「整首能听」在线搜索（2026-11-12）。
//
// 为什么在后端做：网易云接口要 referer、浏览器跨域也拿不到，所以搜索和取播放地址都放这里，
// 页面只调 /api/music/search 和 /api/music/play（routes.js）。
//
// 「整首能听」的判据（2026-11-12 本机匿名实测）：
//   · 搜索用 /api/cloudsearch/pc —— 旧的 /api/search/get/web 现在返回加密串，解析不出来。
//   · 每首歌带 privilege：pl > 0 且 st >= 0 才是匿名能播的；st = -100 的连免费歌也放不了（地区/版权限制）。
//   · 再用 /api/song/enhance/player/url 批量确认：有 url、没有 freeTrialInfo、返回音频时长 ≥ 曲目时长的 90%
//     才算整首；不足 60 秒的片段也不要。
//   · QQ 音乐匿名取不到任何播放地址（vkey 接口回 1000 = 需要登录），所以这里只用网易云。
// 播放地址约 20 分钟过期，所以不把地址交给页面，而是 /api/music/play?id= 每次现取、302 过去。
// CDN（m*.music.126.net）支持 Range、回 Access-Control-Allow-Origin: *，<audio crossorigin> 跟着跳转也能播。

const HEADERS = {
  referer: 'https://music.163.com/',
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36'
};
const TIMEOUT_MS = 10000;
const MIN_SECONDS = 60;
const URL_TTL_MS = 10 * 60 * 1000;
const urlCache = new Map();   // id -> { url, at }

async function getJson(url) {
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`网易云 HTTP ${res.status}`);
  try { return await res.json(); } catch { throw new Error('网易云返回了无法解析的内容'); }
}

const https = (u) => String(u || '').replace(/^http:\/\//, 'https://');

/** 只放行网易云自家 CDN 的地址（302 目标不能是接口随便给的任意站点）。 */
function cdnUrl(u) {
  try {
    const url = new URL(https(u));
    return url.protocol === 'https:' && /(^|\.)(126\.net|163\.com)$/.test(url.hostname) ? url.href : '';
  } catch { return ''; }
}

/** 批量取播放地址。返回 Map<id, {url, ms, trial}>。 */
async function playerUrls(ids) {
  const out = new Map();
  if (!ids.length) return out;
  const u = new URL('https://music.163.com/api/song/enhance/player/url');
  u.searchParams.set('ids', JSON.stringify(ids.map(Number)));
  u.searchParams.set('br', '320000');
  const data = await getJson(u);
  for (const x of Array.isArray(data?.data) ? data.data : []) {
    out.set(String(x.id), { url: x.code === 200 ? cdnUrl(x.url) : '', ms: Number(x.time) || 0, trial: !!x.freeTrialInfo });
  }
  return out;
}

/**
 * 搜整首能听的歌。
 * @returns {Promise<{songs: Array<{id,title,artist,album,art,seconds}>, checked:number}>}
 *   checked = 网易云一共返回了几条（页面据此说明「搜到了但都不能整首听」）。
 */
export async function searchFullTracks(query, { limit = 30 } = {}) {
  const q = String(query ?? '').trim().slice(0, 150);
  if (!q) return { songs: [], checked: 0 };
  const u = new URL('https://music.163.com/api/cloudsearch/pc');
  u.searchParams.set('s', q);
  u.searchParams.set('type', '1');
  u.searchParams.set('limit', String(Math.min(50, Math.max(10, limit))));
  const data = await getJson(u);
  const list = Array.isArray(data?.result?.songs) ? data.result.songs : [];
  // 先用 privilege 粗筛（不用一首首去问），再批量确认真能整首放
  const maybe = list.filter((s) => s?.id && s.privilege && Number(s.privilege.pl) > 0 && Number(s.privilege.st) >= 0);
  const urls = await playerUrls(maybe.map((s) => s.id));
  const now = Date.now();
  const songs = [];
  for (const s of maybe) {
    const p = urls.get(String(s.id));
    const dt = Number(s.dt) || 0;
    if (!p?.url || p.trial || p.ms < MIN_SECONDS * 1000 || (dt && p.ms < dt * 0.9)) continue;
    urlCache.set(String(s.id), { url: p.url, at: now });
    songs.push({
      id: String(s.id),
      title: String(s.name || '').trim() || '（未知歌名）',
      artist: (Array.isArray(s.ar) ? s.ar : []).map((a) => a?.name).filter(Boolean).join(' / ') || '未知歌手',
      album: String(s.al?.name || ''),
      art: s.al?.picUrl ? https(s.al.picUrl) + '?param=100y100' : '',
      seconds: Math.round(p.ms / 1000)
    });
  }
  return { songs: songs.slice(0, limit), checked: list.length };
}

/** 现取一首歌的整首播放地址；取不到 / 只剩试听时返回空串。 */
export async function fullTrackUrl(id) {
  const key = String(id ?? '');
  if (!/^\d{1,15}$/.test(key)) return '';
  const hit = urlCache.get(key);
  if (hit && Date.now() - hit.at < URL_TTL_MS) return hit.url;
  const p = (await playerUrls([key])).get(key);
  if (!p?.url || p.trial) return '';
  urlCache.set(key, { url: p.url, at: Date.now() });
  if (urlCache.size > 500) urlCache.delete(urlCache.keys().next().value);
  return p.url;
}
