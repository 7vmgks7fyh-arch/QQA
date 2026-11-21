// plugins/group-timeline/album.js
// ─────────────────────────────────────────────────────────────────────────────
// 群相册：列相册 + 传图。
//
// 走哪条路：**直接调协议端的 OneBot HTTP 接口**（SnowLuma 默认 127.0.0.1:3000）。
//
// 为什么不通过宿主应用转发：确定性型插件的 setup(api) 拿不到 onebot 客户端
// （那是对话时 ctx 才有的东西）。而协议端本身就开着 HTTP 接口、配置里也有令牌，
// 插件直接调它最省事 —— 不需要改宿主应用、不需要重启、行为也不依赖应用版本。
// （宿主应用里也提供了一组转发路由（/api/group/<群>/albums 等）作为备选，
//   将来若协议端不再暴露 HTTP，可切过去。）
//
// 用到的接口：
//   · get_qun_album_list        相册列表（album_id / name / upload_number）
//   · upload_image_to_qun_album 传图（需要 album_id + album_name + file 本地路径）
// ─────────────────────────────────────────────────────────────────────────────
import fs from 'node:fs';
import path from 'node:path';

const CALL_TIMEOUT_MS = 20000;
const UPLOAD_TIMEOUT_MS = 180000;   // 传原图要等协议端上传腾讯，给足时间

/** 把 get_qun_album_list 的各种返回形态统一成 [{ id, name, count }]。 */
export function normalizeAlbumList(data) {
  const raw = Array.isArray(data?.album_list) ? data.album_list
    : (Array.isArray(data?.albumList) ? data.albumList
      : (Array.isArray(data?.albums) ? data.albums
        : (Array.isArray(data) ? data : [])));
  return raw.map((a) => ({
    id: String(a?.album_id ?? a?.albumId ?? a?.id ?? ''),
    name: String(a?.album_name ?? a?.albumName ?? a?.name ?? ''),
    count: Number(a?.upload_number ?? a?.photo_count ?? a?.photoCount
      ?? a?.media_count ?? a?.mediaCount ?? a?.count ?? 0) || 0
  })).filter((a) => a.id || a.name);
}

/** 按名字挑相册：完全同名优先，其次包含关系；只有一个相册时直接用它。 */
export function pickAlbum(albums, wanted) {
  const want = String(wanted || '').trim();
  if (!albums.length) return { album: null, reason: '群里还没有任何相册（先在群里建一个）' };
  if (!want) {
    if (albums.length === 1) return { album: albums[0], reason: '' };
    // 多个相册又不指定名字时**不乱猜**：群里可能有一堆相册，默默传错地方比失败更糟
    return {
      album: null,
      reason: `群里不止一个相册，请先在插件设置里填「相册名」。现有：${albums.map((a) => a.name || a.id).slice(0, 12).join('、')}`
    };
  }
  const exact = albums.find((a) => a.name === want);
  if (exact) return { album: exact, reason: '' };
  const fuzzy = albums.find((a) => a.name.includes(want) || want.includes(a.name));
  if (fuzzy) return { album: fuzzy, reason: `没有完全同名的相册，用了最接近的「${fuzzy.name}」` };
  if (albums.length === 1) return { album: albums[0], reason: `没有「${want}」，群里只有一个相册，已用它` };
  return {
    album: null,
    reason: `没有叫「${want}」的相册；现有：${albums.map((a) => a.name || a.id).slice(0, 12).join('、')}`
  };
}

/** 从配置里解析协议端地址与令牌（兼容 httpUrl / snowluma.httpUrl 两种写法）。 */
export function resolveOnebotHttp(appConfig = {}) {
  const node = appConfig.snowluma || appConfig.onebot || {};
  const url = String(node.httpUrl || node.httpURL || node.http || '').trim();
  const token = String(node.httpAccessToken || node.accessToken || node.token || '').trim();
  return { url: url || '', token };
}

/** 调一个 OneBot action，返回 data 字段。失败抛错（带协议端给的原因）。 */
export async function onebotCall({ url, token }, action, params = {}, timeoutMs = CALL_TIMEOUT_MS) {
  if (!url) throw new Error('没找到协议端 HTTP 地址（设置里的 snowluma.httpUrl）');
  const res = await fetch(`${url.replace(/\/+$/, '')}/${action}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {})
    },
    body: JSON.stringify(params),
    signal: AbortSignal.timeout(timeoutMs)
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`HTTP ${res.status}${body?.message ? `：${body.message}` : ''}`);
  if (body && body.retcode !== undefined && body.retcode !== 0) {
    throw new Error(`协议端返回 retcode=${body.retcode}${body.message || body.wording ? `：${body.message || body.wording}` : ''}`);
  }
  if (body?.status && body.status !== 'ok' && body.retcode !== 0) {
    throw new Error(`协议端返回 status=${body.status}`);
  }
  return body?.data ?? body;
}

/** 列群相册。 */
export async function listAlbums(conn, groupId) {
  const data = await onebotCall(conn, 'get_qun_album_list', { group_id: Number(groupId) });
  return normalizeAlbumList(data);
}

/**
 * 传一张本地图片到群相册。
 * @param {{url:string, token:string}} conn
 * @param {{groupId:number|string, file:string, albumName?:string}} o
 * @returns {Promise<{ok:boolean, error?:string, album?:object, note?:string, albums?:string[]}>}
 */
export async function uploadToAlbum(conn, { groupId, file, albumName = '' }) {
  const gid = Number(groupId);
  if (!Number.isInteger(gid) || gid <= 0) return { ok: false, error: `群号不合法：${groupId}` };
  const abs = file ? path.resolve(String(file)) : '';
  if (!abs) return { ok: false, error: '缺少图片路径' };
  let stat = null;
  try { stat = fs.statSync(abs); } catch { /* 下面统一报错 */ }
  if (!stat || !stat.isFile()) return { ok: false, error: `图片不存在：${abs}` };

  let albums = [];
  try {
    albums = await listAlbums(conn, gid);
  } catch (error) {
    return { ok: false, error: `列相册失败：${error?.message ?? error}` };
  }
  const { album, reason } = pickAlbum(albums, albumName);
  if (!album) return { ok: false, error: reason, albums: albums.map((a) => a.name) };

  try {
    await onebotCall(conn, 'upload_image_to_qun_album', {
      group_id: gid,
      album_id: String(album.id),
      album_name: String(album.name),
      file: abs
    }, UPLOAD_TIMEOUT_MS);
  } catch (error) {
    return { ok: false, error: `上传失败：${error?.message ?? error}`, album: { id: album.id, name: album.name } };
  }
  return { ok: true, album: { id: album.id, name: album.name, count: album.count }, note: reason };
}
