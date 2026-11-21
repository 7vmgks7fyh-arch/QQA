// 她拍下的照片（2026-11-04）：小屋页「她拍一张」、聊天里她自己拍、朋友圈配图，都存在这里。
//   data/house-photos/<角色 id>/<时间戳>.jpg + index.json（最近 60 张的说明：在哪、天色天气、当时在做什么）
//   网页上用 /api/house-photos/<角色 id>/<文件名> 看图（routes.js）
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.js';

export const PHOTO_DIR = path.join(DATA_DIR, 'house-photos');
const KEEP = 60;
const ID_RE = /^[a-z0-9_-]{1,32}$/;
const FILE_RE = /^[\w.-]{1,80}\.jpg$/;

function indexFile(char) { return path.join(PHOTO_DIR, char, 'index.json'); }
function readIndex(char) {
  try { const d = JSON.parse(fs.readFileSync(indexFile(char), 'utf8').replace(/^﻿/, '')); return Array.isArray(d) ? d : []; } catch { return []; }
}

export function photoUrl(char, file) { return `/api/house-photos/${char}/${file}`; }

/** 存一张。image：data:image/jpeg;base64,... 或 Buffer。返回这张照片的记录（带 url、file 绝对路径）。 */
export function savePhoto({ char, image, where = '', line = '', title = '', by = 'page' }) {
  if (!ID_RE.test(String(char || ''))) throw Object.assign(new Error('角色 id 不对'), { status: 400 });
  let buf = image;
  if (typeof image === 'string') {
    const m = image.match(/^data:image\/jpe?g;base64,([A-Za-z0-9+/=\s]+)$/);
    if (!m) throw Object.assign(new Error('只收 JPEG 照片'), { status: 400 });
    buf = Buffer.from(m[1], 'base64');
  }
  if (!Buffer.isBuffer(buf) || buf.length < 2000 || buf[0] !== 0xff || buf[1] !== 0xd8) throw Object.assign(new Error('照片是空的'), { status: 400 });
  if (buf.length > 4 * 1024 * 1024) throw Object.assign(new Error('照片太大'), { status: 413 });
  const dir = path.join(PHOTO_DIR, char);
  fs.mkdirSync(dir, { recursive: true });
  const at = Date.now(), file = `${at}.jpg`;
  fs.writeFileSync(path.join(dir, file), buf);
  const rec = { file, at, where: String(where).slice(0, 60), line: String(line).slice(0, 200), title: String(title).slice(0, 60), by };
  const list = readIndex(char).concat(rec);
  // 只留最近 KEEP 张，旧的连文件一起删掉
  for (const old of list.splice(0, Math.max(0, list.length - KEEP))) { try { fs.unlinkSync(path.join(dir, old.file)); } catch { /* 已经没了 */ } }
  const tmp = indexFile(char) + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(list, null, 1));
  fs.renameSync(tmp, indexFile(char));
  return { ...rec, char, url: photoUrl(char, file), path: path.join(dir, file) };
}

export function listPhotos(char, limit = 20) {
  if (!ID_RE.test(String(char || ''))) return [];
  return readIndex(char).slice(-limit).reverse().map((r) => ({ ...r, char, url: photoUrl(char, r.file) }));
}

/** 给路由用：校验过的绝对路径，不合法返回 null。 */
export function photoFile(char, file) {
  if (!ID_RE.test(String(char || '')) || !FILE_RE.test(String(file || ''))) return null;
  const p = path.join(PHOTO_DIR, char, file);
  return fs.existsSync(p) ? p : null;
}
