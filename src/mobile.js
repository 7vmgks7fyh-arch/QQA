// 手机端网关：让 iPhone 能用上整套控制台功能，而不需要把任何逻辑搬到手机上。
//
// 设计取舍（为什么是"网关"而不是"另写一套手机 API"）：
//   桌面端有 100+ 个接口，逐个人工搬一遍 = 必然漏、必然和桌面端行为漂移。
//   这里把 /api/m/<rest> **原样转发**给 /api/<rest>，功能天然 100% 对齐；
//   手机端只负责界面，服务端只多一道令牌闸门。
//
// 安全边界：
//   ① 桌面端 /api/* 靠"请求必须来自回环 Host"防 CSRF；手机是局域网 IP，天然过不了。
//      所以只给 /api/m/* 这个前缀开豁免，且**必须持令牌**才放行。
//   ② 令牌 32 位十六进制，存在 URL 片段（#t=）里，不会进服务器日志/Referer。
//   ③ 首次连接用 6 位配对码换令牌：5 分钟有效、一次即焚、每分钟最多 5 次尝试。
//      直接让用户手打 32 位令牌是不现实的，而把 6 位码当长期令牌又太弱。
//   ④ 配对码只在**本机**（回环地址）能签发 —— 手机上无法自己给自己发码。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { DATA_DIR, ROOT } from './config.js';

const MOBILE_FILE = path.join(DATA_DIR, 'mobile.json');
export const MOBILE_DIR = path.resolve(ROOT, 'ui-mobile');

const PAIR_TTL_MS = 5 * 60 * 1000;
const PAIR_MAX_TRIES = 5;
const PAIR_WINDOW_MS = 60 * 1000;

/** 读 mobile.json（不存在就建一份）。 */
function readFileCfg() {
  try {
    const raw = JSON.parse(fs.readFileSync(MOBILE_FILE, 'utf8').replace(/^\uFEFF/, ''));
    return raw && typeof raw === 'object' ? raw : {};
  } catch { return {}; }
}

function writeFileCfg(patch) {
  const next = { ...readFileCfg(), ...patch };
  try {
    fs.mkdirSync(path.dirname(MOBILE_FILE), { recursive: true });
    fs.writeFileSync(MOBILE_FILE, JSON.stringify(next, null, 2), 'utf8');
  } catch { /* 只读盘时静默：令牌留在内存里也能用，只是重启后失效 */ }
  return next;
}

let cached = null;

/** 手机端配置（令牌、设备名、公网地址）。 */
export function mobileConfig() {
  if (cached) return cached;
  let cfg = readFileCfg();
  if (!cfg.token) {
    cfg = writeFileCfg({
      token: crypto.randomBytes(16).toString('hex'),
      createdAt: Date.now(),
      deviceName: '',
      publicBase: ''
    });
  }
  cached = cfg;
  return cached;
}

export function mobileToken() {
  return String(mobileConfig().token || '');
}

/** 换一个新令牌（旧手机会立刻掉线）。 */
export function rotateMobileToken() {
  cached = null;
  const next = writeFileCfg({ token: crypto.randomBytes(16).toString('hex'), createdAt: Date.now() });
  cached = next;
  pairState.code = '';
  return next.token;
}

export function updateMobileConfig(patch) {
  const next = writeFileCfg(patch || {});
  cached = next;
  return next;
}

/* ── 配对码 ──────────────────────────────────────────────────────────── */
const pairState = { code: '', exp: 0, tries: [] };

/** 签发一个 6 位配对码（5 分钟有效）。重复调用会作废旧码。 */
export function issuePairCode() {
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  pairState.code = code;
  pairState.exp = Date.now() + PAIR_TTL_MS;
  pairState.tries = [];
  return { code, expiresAt: pairState.exp };
}

/** 当前有效配对码（过期返回空）。 */
export function currentPairCode() {
  if (!pairState.code || Date.now() > pairState.exp) return null;
  return { code: pairState.code, expiresAt: pairState.exp };
}

/** 校验配对码：成功即作废，失败计入频率限制。 */
export function verifyPairCode(input) {
  const code = String(input || '').replace(/\D/g, '').slice(0, 6);
  if (!pairState.code || Date.now() > pairState.exp) return { ok: false, error: '配对码已过期，请在电脑上重新生成' };

  const now = Date.now();
  pairState.tries = pairState.tries.filter((t) => now - t < PAIR_WINDOW_MS);
  if (pairState.tries.length >= PAIR_MAX_TRIES) {
    return { ok: false, error: '尝试次数过多，请等一分钟，或回电脑重新生成配对码' };
  }
  pairState.tries.push(now);

  // 定长比较，避免按字符逐位试探的时序侧信道
  const a = Buffer.from(code.padEnd(6, ' '));
  const b = Buffer.from(String(pairState.code).padEnd(6, ' '));
  const same = a.length === b.length && crypto.timingSafeEqual(a, b);
  if (!same) return { ok: false, error: '配对码不正确' };

  pairState.code = '';
  pairState.exp = 0;
  return { ok: true, token: mobileToken() };
}

/* ── 令牌校验 ────────────────────────────────────────────────────────── */
/** 从请求里取令牌：优先请求头，其次 ?mt= （SSE / img 标签只能用查询串）。 */
export function mobileAuth(req, url) {
  const token = mobileToken();
  if (!token) return false;
  const given = String(req.headers['x-mobile-token'] || url?.searchParams?.get('mt') || '');
  if (!given || given.length !== token.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(given), Buffer.from(token));
  } catch { return false; }
}

/* ── 网络信息（配对页要显示"手机该填什么地址"）──────────────────────── */
function lanAddresses() {
  const out = [];
  const ifaces = os.networkInterfaces() || {};
  for (const [name, list] of Object.entries(ifaces)) {
    for (const item of list || []) {
      if (item.family !== 'IPv4' || item.internal) continue;
      const ip = String(item.address || '');
      // 这些地址手机连不上，排在前面只会让用户照着填错：
      //   169.254.x.x  → 没拿到 DHCP 的自动地址
      //   198.18.0.0/15 → 基准测试保留段，Clash / Surge 之类 TUN 代理会占它
      if (/^169\.254\./.test(ip) || /^198\.(18|19)\./.test(ip)) continue;

      const virtual = /vmware|virtualbox|vethernet|hyper-v|wsl|docker|loopback|tailscale|zerotier|tap|tun/i.test(name);
      // 家用/办公网段优先：192.168 > 10 > 172.16-31 > 其它
      const score = /^192\.168\./.test(ip) ? 0
        : /^10\./.test(ip) ? 1
          : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : 3;
      out.push({ iface: name, address: ip, virtual, score });
    }
  }
  out.sort((a, b) => (Number(a.virtual) - Number(b.virtual)) || (a.score - b.score));
  return out;
}

export function mobileNetInfo(port) {
  const host = String(os.hostname() || '').replace(/\.local$/i, '');
  const addrs = lanAddresses();
  const ip = addrs[0]?.address || '';
  return {
    port,
    hostname: host,
    // iOS 支持 Bonjour：<主机名>.local 在家用路由器下通常比 IP 更稳（IP 会被 DHCP 换掉）
    bonjour: host ? `http://${host.toLowerCase()}.local:${port}/m/` : '',
    lan: ip ? `http://${ip}:${port}/m/` : '',
    lanAll: addrs.map((a) => `http://${a.address}:${port}/m/`),
    publicBase: String(mobileConfig().publicBase || '')
  };
}

/* ── 静态文件 ────────────────────────────────────────────────────────── */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8'
};

/**
 * 把 /m/xxx 映射成 ui-mobile/xxx 并写出响应。
 * @returns {boolean} 是否已处理
 */
export function serveMobileStatic(req, res, pathname) {
  let rel = pathname.replace(/^\/m\/?/, '');
  if (!rel || rel.endsWith('/')) rel += 'index.html';
  if (rel === 'index.html' && pathname === '/m') rel = 'index.html';

  let decoded;
  try { decoded = decodeURIComponent(rel); } catch { decoded = ''; }
  const segs = decoded.split(/[/\\]+/).filter(Boolean);
  if (!segs.length || segs.some((s) => s === '..' || s === '.' || /[\x00-\x1f]/.test(s))) {
    res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return true;
  }

  const full = path.join(MOBILE_DIR, ...segs);
  const relCheck = path.relative(MOBILE_DIR, full);
  if (!relCheck || relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
    res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return true;
  }

  try {
    const data = fs.readFileSync(full);
    const ext = path.extname(full).toLowerCase();
    const headers = {
      'content-type': MIME[ext] || 'application/octet-stream',
      // 手机端会频繁改，且必须让 Service Worker 拿到新版本 → 一律协商缓存
      'cache-control': ext === '.html' || ext === '.js' || ext === '.css' ? 'no-cache' : 'public, max-age=86400'
    };
    if (ext === '.html') {
      // 手机页面的 CSP 比桌面宽松一点点（要允许 manifest / sw / 内联样式），
      // 但依然禁止内联脚本与外部脚本，避免把令牌暴露给第三方。
      headers['content-security-policy'] = [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob: http: https:",
        "media-src 'self' data: blob:",
        "connect-src 'self' http: https:",
        "worker-src 'self'",
        "manifest-src 'self'",
        "font-src 'self' data:",
        "object-src 'none'",
        "base-uri 'none'",
        "frame-ancestors 'none'"
      ].join('; ');
      headers['x-content-type-options'] = 'nosniff';
      headers['referrer-policy'] = 'no-referrer';
    }
    res.writeHead(200, headers);
    res.end(data);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  }
  return true;
}

/** 手机 UA 判定：用来把 "/" 自动导到手机版。 */
export function isMobileUA(ua) {
  const s = String(ua || '');
  return /iPhone|iPad|iPod|Android.*Mobile|Mobile.*Safari/i.test(s)
    || (/Macintosh/.test(s) && /Mobile/.test(s)); // iPadOS 13+ 伪装成 Mac
}

/* ── 手机端的界面状态（置顶会话 / 收藏消息）───────────────────────────
   这些是"我怎么看"，不是"机器人怎么想"，所以单独存一份，不塞进 config.json
   （配置是给运行时用的，塞进去会触发无关的配置变更广播）。 */
const UI_FILE = path.join(DATA_DIR, 'mobile-ui.json');
let uiCache = null;

export function readUiState() {
  if (uiCache) return uiCache;
  let raw = {};
  try { raw = JSON.parse(fs.readFileSync(UI_FILE, 'utf8')) || {}; } catch { raw = {}; }
  uiCache = {
    pins: raw.pins && typeof raw.pins === 'object' ? raw.pins : {},
    stars: Array.isArray(raw.stars) ? raw.stars : []
  };
  return uiCache;
}

export function writeUiState(patch = {}) {
  const cur = readUiState();
  uiCache = { ...cur, ...patch };
  try {
    fs.mkdirSync(path.dirname(UI_FILE), { recursive: true });
    fs.writeFileSync(UI_FILE, JSON.stringify(uiCache, null, 2), 'utf8');
  } catch { /* 写不了就只留在内存，不影响使用 */ }
  return uiCache;
}

/** 上传目录（图片 / 视频 / 语音）。 */
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
