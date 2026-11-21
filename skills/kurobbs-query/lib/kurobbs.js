// 库街区（KuroBBS）接口客户端 —— 按前端 bundle 的真实实现写。
//
// ── 权威来源（别凭记忆改这些约定）─────────────────────────────────────────
//   库街区数据终端前端 bundle：https://web-static.kurobbs.com/mcbox/assets/index-*.js
//   里面的 axios 请求拦截器就是这些接口的真实请求头实现；
//   接口路径与响应字段另与 Kuro-API-Collection 文档、Haiyu 源码交叉核对过。
//
// ── 五个必须记住的坑（每一个都踩过或差点踩）────────────────────────────────
//   ① **所有接口都是 POST + application/x-www-form-urlencoded**，body 是 k=v& 拼接。
//      没有一个是 JSON body。写成 JSON 会被网关当参数错误。
//   ② `/aki/roleBox/akiBox/*` 的响应 `data` 是**字符串包裹的 JSON**，
//      要再 JSON.parse 一次才能拿到字段（直接当对象用会全是 undefined）。
//   ③ 同一批接口的 data 还可能是**AES-128-ECB/PKCS7 密文**（前端 mutateAxios 的
//      兜底解密逻辑）。所以解析顺序必须是：JSON.parse → 失败再 AES 解密 → 再 parse。
//      漏掉②③的表现都是"请求成功但没数据"，极难排查。
//   ④ 练度查询要**两个 id**：`roleId` 是账号的，`id` 才是角色的。
//      传错不会报错，只会返回别人的/空的数据。
//   ⑤ `b-at`（dataToken）会过期，失效时接口返回 code 10903，
//      必须重新 requestToken 后**重试原请求**。这是"会静默失败"的真凶。
//
// ── 安全约定（用户明确要求「token 只存本地、别外传」）─────────────────────
//   · token / devCode / b-at 只在内存与技能配置里流转，不写日志
//   · 所有请求只发往 apiBase（默认 api.kurobbs.com）与取 IP 用的同一个域
//   · 抛出前统一过 redact()，把凭据从报文里抹掉
//   · 只用 node: 内置模块，不引入任何第三方依赖，不上报任何数据

import crypto from 'node:crypto';

export const BASE_DEFAULT = 'https://api.kurobbs.com';

// 进程内固定的自动设备码（见 deviceCode）
let stableDeviceCode = '';
let cachedIp = '';

export const ENDPOINTS = {
  /** 账号绑定的游戏角色（拿账号级 roleId / serverId / userId / 账号等级） */
  roleList: {
    path: '/gamer/role/list',
    body: (p) => ({ gameId: p.gameId ?? 3 })
  },

  /** 绑定账号列表（备用，字段少一些） */
  roleListAlt: {
    path: '/user/role/findRoleList',
    body: (p) => ({ gameId: p.gameId ?? 3 })
  },

  /** 换 b-at（dataToken）。响应 data 是字符串 JSON：{ accessToken, tokenRequire } */
  requestToken: {
    path: '/aki/roleBox/requestToken',
    body: (p) => ({ roleId: p.roleId, serverId: p.serverId, userId: p.userId, gameId: p.gameId ?? 3 }),
    noBAt: true
  },

  /**
   * 账号下**可玩角色**列表（每个角色的 roleId + 等级 + 突破 + 星级）。
   * ⚠️ 这里的 roleList[].roleId 是「角色的 id」，与账号的 roleId 不是一回事。
   */
  roleData: {
    path: '/aki/roleBox/akiBox/roleData',
    body: (p) => ({ gameId: p.gameId ?? 3, roleId: p.roleId, serverId: p.serverId })
  },

  /**
   * 单个角色的练度详情（等级 / 共鸣链 / 武器 / 技能等级 / 声骸）。
   * ⚠️ 必传两个 id：roleId=账号的，id=角色的。
   */
  roleDetail: {
    path: '/aki/roleBox/akiBox/getRoleDetail',
    body: (p) => ({
      gameId: p.gameId ?? 3,
      roleId: p.roleId,
      serverId: p.serverId,
      id: p.characterId,
      channelId: 19,
      countryCode: 1
    })
  },

  /** 地图探索度（国家 / 地区两级） */
  explore: {
    path: '/aki/roleBox/akiBox/exploreIndex',
    body: (p) => ({
      gameId: p.gameId ?? 3,
      roleId: p.roleId,
      serverId: p.serverId,
      channelId: 19,
      countryCode: 1
    })
  },

  /** 基础数据（备用） */
  baseData: {
    path: '/aki/roleBox/akiBox/baseData',
    body: (p) => ({ gameId: p.gameId ?? 3, roleId: p.roleId, serverId: p.serverId })
  }
};

/** 取出口 IP 的公共服务（前端用的就是这个）。响应体是**纯字符串 IP**。 */
export const IP_SERVICE = 'https://event.kurobbs.com/event/ip';
export const DEFAULT_IP = '127.127.127.127';

/**
 * 进程内固定一个设备码。
 * ⚠️ 必须只生成一次并复用：每次请求现生成的话，同一次查询里几个请求带着
 *    不同的 devcode，服务端会当作设备切换（容易出现"第一次能查、第二次空数据"）。
 */
export function deviceCode(configured) {
  const c = String(configured || '').trim();
  if (c) return c;
  if (!stableDeviceCode) {
    const hex = '0123456789ABCDEF';
    stableDeviceCode = Array.from({ length: 40 }, () => hex[Math.floor(Math.random() * 16)]).join('');
  }
  return stableDeviceCode;
}

/** devCode 是 base64(JSON) 时里面通常带 did；用户只抓了 devCode 也能跑 */
export function extractDid(devCode) {
  try {
    const json = JSON.parse(Buffer.from(String(devCode || ''), 'base64').toString('utf8'));
    const id = json?.did ?? json?.deviceId ?? json?.device_id;
    return id ? String(id) : '';
  } catch {
    return '';
  }
}

// ══════════════════════════════════════════════════════════════════════════
// 请求头
// ══════════════════════════════════════════════════════════════════════════

const WEB_UA_VERSION = '3.1.2';

function webUserAgent() {
  return `Mozilla/5.0 (Linux; Android 9; 22021211RC Build/SKQ1.211103.001; wv) `
    + `AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/91.0.4472.114 `
    + `Mobile Safari/537.36 Kuro/${WEB_UA_VERSION} KuroGameBox/${WEB_UA_VERSION}`;
}

/**
 * 构造请求头。
 *
 * `profile` 有两套，**不能混用**（这是最容易静默失败的地方）：
 *   app  —— /gamer/role/list、/user/role/* 这类老 APP 端接口：
 *           devcode 是 32~40 位 hex，UA 是 okhttp
 *   web  —— /aki/roleBox/** 数据面板接口：
 *           devCode 必须是 "<出口IP>, <浏览器UA>" 这种逗号拼接形式，UA 是浏览器 UA
 *
 * 用户填了 devCode 就一律用它（抓包来的最准）；没填时按 profile 各自兜底。
 */
export function buildHeaders(profile, { token, devCode, did, bAt, ip }) {
  const configured = String(devCode || '').trim();
  if (profile === 'app') {
    const dev = configured || deviceCode('');
    return {
      'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8',
      'Accept': 'application/json, text/plain, */*',
      'Accept-Encoding': 'gzip, deflate',
      'Accept-Language': 'zh-CN,zh;q=0.9',
      'User-Agent': 'okhttp/3.11.0',
      'source': 'android',
      'token': String(token || '').trim(),
      'devCode': dev,
      'devcode': dev,
      'did': String(did || '').trim() || dev,
      'osVersion': 'Android',
      'osversion': 'Android',
      'countryCode': 'CN',
      'countrycode': 'CN',
      'ip': String(ip || '').trim() || DEFAULT_IP,
      'model': '2211133C',
      'lang': 'zh-Hans',
      'version': '3.1.2',
      'versionCode': '30102',
      'versioncode': '30102',
      'channelId': '2'
    };
  }
  // web profile
  const dev = configured || `${String(ip || '').trim() || DEFAULT_IP}, ${webUserAgent()}`;
  return {
    'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8',
    'Accept': 'application/json, text/plain, */*',
    'Accept-Encoding': 'gzip, deflate',
    'Accept-Language': 'zh-CN,zh;q=0.9',
    'User-Agent': webUserAgent(),
    'source': 'android',
    'token': String(token || '').trim(),
    'devCode': dev,
    'devcode': dev,
    'did': String(did || '').trim() || deviceCode(''),
    'b-at': String(bAt || '').trim(),
    'origin': 'https://web-static.kurobbs.com',
    'referer': 'https://web-static.kurobbs.com/',
    'X-Requested-With': 'com.kurogame.kjq'
  };
}

/** 顺带把 token 写进 Cookie（前端没做，但多个实测项目都带，能提高通过率） */
function withCookie(headers, token) {
  const t = String(token || '').trim();
  if (t) headers.Cookie = `user_token=${t}`;
  return headers;
}

function formEncode(obj) {
  return Object.entries(obj || {})
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
}

// ══════════════════════════════════════════════════════════════════════════
// 响应解析：字符串 JSON + AES 兜底
// ══════════════════════════════════════════════════════════════════════════

// 前端 mutateAxios 里的兜底解密 key（base64），用于 data 是密文的接口
const AES_KEY_B64 = 'MumyIMISem+2coWbBuJT3w==';

/**
 * 解密 AES-128-ECB/PKCS7。
 * 用 node 内置 crypto，不引第三方库（清单里也没法加依赖）。
 */
export function decryptEcb(cipherTextB64) {
  try {
    const key = Buffer.from(AES_KEY_B64, 'base64');
    const decipher = crypto.createDecipheriv('aes-128-ecb', key, null);
    decipher.setAutoPadding(true);
    return Buffer.concat([
      decipher.update(Buffer.from(String(cipherTextB64), 'base64')),
      decipher.final()
    ]).toString('utf8');
  } catch {
    return null;
  }
}

/**
 * 解析响应信封里的 data。
 *
 * 顺序（照抄前端逻辑，缺一步就会"请求成功但没数据"）：
 *   1. data 已经是对象/数组 → 直接用
 *   2. data 是字符串 → 先 JSON.parse
 *   3. parse 失败 → 当作 AES 密文解密后再 JSON.parse
 *
 * @returns {{ value: any, how: 'raw'|'json'|'aes'|'failed' }}
 */
export function parseDataField(data) {
  if (data === null || data === undefined) return { value: null, how: 'raw' };
  if (typeof data === 'object') return { value: data, how: 'raw' };
  const text = String(data).trim();
  if (!text) return { value: null, how: 'raw' };
  try {
    return { value: JSON.parse(text), how: 'json' };
  } catch { /* 继续尝试解密 */ }
  const decrypted = decryptEcb(text);
  if (decrypted) {
    try {
      return { value: JSON.parse(decrypted), how: 'aes' };
    } catch { /* 解密了但不是 JSON */ }
  }
  return { value: null, how: 'failed' };
}

// ══════════════════════════════════════════════════════════════════════════
// 调用
// ══════════════════════════════════════════════════════════════════════════

/** 保留最近若干次成功/失败调用，供「自检」工具展示（不含任何密钥） */
const recentCalls = [];
export function callLog() {
  return recentCalls.slice(-12);
}
function noteCall(entry) {
  recentCalls.push({ at: new Date().toLocaleTimeString('zh-CN', { hour12: false }), ...entry });
  if (recentCalls.length > 24) recentCalls.shift();
}

/** 出口 IP（web profile 的 devCode 需要它）。取一次就缓存，失败也不影响主流程。 */
export async function fetchIp({ fetchImpl, log } = {}) {
  if (cachedIp) return cachedIp;
  const doFetch = fetchImpl || globalThis.fetch;
  if (typeof doFetch !== 'function') return DEFAULT_IP;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await doFetch(IP_SERVICE, { signal: controller.signal });
    clearTimeout(timer);
    const text = String(await res.text()).trim();
    // 期望是纯 IP；拿到 HTML/JSON 都当失败，回退默认值
    cachedIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(text) ? text : DEFAULT_IP;
    if (log) log(`出口 IP：${cachedIp}`);
  } catch {
    cachedIp = DEFAULT_IP;
  }
  return cachedIp;
}

export function cachedIpValue() {
  return cachedIp || DEFAULT_IP;
}

/**
 * 调一个接口（含 b-at 失效自动重试）。
 *
 * 失败语义：既看 HTTP 状态，也看 body.code ——
 * 库街区常见的失败是 HTTP 200 + code=220（token 失效）/ 10903（b-at 失效），
 * 只看状态码会把失败当成功，后面拿空数据渲染出一张空卡片。
 */
export async function callApi(name, options = {}) {
  const ep = ENDPOINTS[name];
  if (!ep) throw new Error(`未知接口：${name}`);
  const {
    params = {}, token, devCode, did, base, fetchImpl, log,
    timeoutMs = 20000, retryOnBAtExpired = true
  } = options;
  const doFetch = fetchImpl || globalThis.fetch;
  if (typeof doFetch !== 'function') throw new Error('当前环境没有可用的 fetch');

  const root = String(base || '').trim().replace(/\/+$/, '') || BASE_DEFAULT;
  const url = `${root}${ep.path}`;
  const profile = ep.noBAt ? 'app' : 'web';

  const attempt = async (bAt) => {
    const headers = withCookie(
      buildHeaders(profile, { token, devCode, did, bAt, ip: cachedIpValue() }),
      token
    );
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(3000, Number(timeoutMs) || 20000));
    let res;
    let text = '';
    try {
      res = await doFetch(url, {
        method: 'POST',
        headers,
        body: formEncode(typeof ep.body === 'function' ? ep.body(params) : params),
        signal: controller.signal
      });
      text = await res.text();
    } catch (error) {
      clearTimeout(timer);
      const raw = error?.name === 'AbortError' ? `接口超时（${timeoutMs}ms）` : String(error?.message || error);
      throw new Error(`请求 ${ep.path} 失败：${redact(raw, token, devCode, bAt)}`);
    }
    clearTimeout(timer);
    if (!res.ok) {
      throw new Error(`接口 ${ep.path} 返回 HTTP ${res.status}`
        + `${text ? `：${redact(text.slice(0, 200), token, devCode, bAt)}` : ''}`);
    }
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      throw new Error(`接口 ${ep.path} 返回的不是 JSON（通常是请求头不对被网关拦了）：`
        + `${redact(text.slice(0, 200), token, devCode, bAt)}`);
    }
    return body;
  };

  let body = await attempt(options.bAt);
  noteCall({ api: name, ok: Number(body?.code) === 200, note: `code=${body?.code}` });

  // b-at 失效 → 重新换一次再重试原请求（前端就是这么做的，上限 5 次）
  if (Number(body?.code) === 10903 && retryOnBAtExpired && options.onBAtExpired) {
    warnSafe(log, `b-at 失效，重新换取后重试 ${ep.path}`);
    const fresh = await options.onBAtExpired();
    body = await attempt(fresh);
    noteCall({ api: name, ok: Number(body?.code) === 200, note: `重试后 code=${body?.code}` });
  }

  const code = Number(body?.code);
  if (Number.isFinite(code) && code !== 200) {
    const msg = String(body?.msg || body?.message || '无说明');
    throw new Error(`接口 ${ep.path} 返回 code=${code}：${redact(msg, token, devCode, options.bAt)}`
      + (isTokenError(code, msg) ? '（token 可能已失效，请重新抓包更新）' : ''));
  }
  if (body?.success === false && body?.data === undefined) {
    const msg = String(body?.msg || body?.message || '无说明');
    throw new Error(`接口 ${ep.path} 返回失败：${redact(msg, token, devCode, options.bAt)}`
      + (isTokenError(code, msg) ? '（token 可能已失效，请重新抓包更新）' : ''));
  }

  const { value, how } = parseDataField(body?.data);
  if (how === 'failed') {
    throw new Error(`接口 ${ep.path} 的 data 既不是 JSON 也解不开密（字段结构可能变了）`);
  }
  if (how === 'aes' && log) log(`接口 ${ep.path} 的响应是密文，已解密`);
  if (log) log(`调用 ${ep.path} 成功`);
  return value;
}

function warnSafe(log, msg) {
  if (typeof log === 'function') log(msg);
}

export function isTokenError(code, msg) {
  const n = Number(code);
  if (n === 220 || n === 401 || n === 1002 || n === 1003) return true;
  return /token|登录|未登录|授权/i.test(String(msg || ''));
}

// ══════════════════════════════════════════════════════════════════════════
// b-at（dataToken）
// ══════════════════════════════════════════════════════════════════════════

const bAtCache = new Map();     // `${tokenFp}:${userId}:${roleId}` -> { accessToken, at }
const BAT_TTL_MS = 25 * 60 * 1000;

/** token 指纹：不把 token 本身当 Map key 长期驻留内存 */
function tokenFingerprint(token) {
  const s = String(token || '');
  if (!s) return 'anon';
  return `${s.length}_${s.slice(-8)}`;
}

/**
 * 换 b-at。响应 data 是字符串 JSON `{ accessToken, tokenRequire }`，
 * callApi 已经帮我们解析成对象了。
 */
export async function ensureBAt(role, options = {}) {
  const key = `${tokenFingerprint(options.token)}:${role.userId}:${role.roleId}`;
  const hit = bAtCache.get(key);
  if (hit && Date.now() - hit.at < BAT_TTL_MS) return hit.accessToken;

  const data = await callApi('requestToken', {
    ...options,
    params: {
      roleId: role.roleId,
      serverId: role.serverId,
      userId: role.userId,
      gameId: options.gameId ?? 3
    }
  });
  // 双保险：万一 callApi 的解析路径变了，这里再解析一次
  const parsed = typeof data === 'string' ? parseDataField(data).value : data;
  const accessToken = pick(parsed, 'accessToken', 'access_token', 'token');
  if (!accessToken) {
    throw new Error('换 roleBox 通行证（b-at）失败：接口没有返回 accessToken。'
      + '常见原因：roleId / serverId 不对，或 token 权限不足。');
  }
  bAtCache.set(key, { accessToken: String(accessToken), at: Date.now() });
  return String(accessToken);
}

export function clearBAtCache() {
  bAtCache.clear();
}

// ══════════════════════════════════════════════════════════════════════════
// 字段读取工具
// ══════════════════════════════════════════════════════════════════════════

/**
 * 别名取值：接口字段名在版本间改过（roleId / role_id / roleid），
 * 统一用别名列表读，避免"数据其实在、代码读错名字"这种静默失效。
 */
export function pick(obj, ...names) {
  if (obj == null || typeof obj !== 'object') return undefined;
  for (const n of names) {
    const v = obj[n];
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return undefined;
}

/** 递归找列表（按已知 key 名，优先） */
export function findArray(node, depth = 0) {
  if (depth > 4 || node == null) return null;
  if (Array.isArray(node)) return node;
  if (typeof node !== 'object') return null;
  for (const key of ['list', 'records', 'rows', 'items', 'roles', 'roleList', 'exploreList', 'areaInfoList', 'data']) {
    if (Array.isArray(node[key])) return node[key];
  }
  for (const v of Object.values(node)) {
    const found = findArray(v, depth + 1);
    if (found) return found;
  }
  return null;
}

/**
 * 结构自适应找列表：按**形状**打分挑最像目标的那一个数组。
 * 接口字段名一变，写死路径就会静默返回空；打分挑最像的能扛住命名变化。
 */
export function findBestArray(node, scoreOne, minScore = 1) {
  let best = null;
  const visit = (n, depth) => {
    if (depth > 5 || n == null || typeof n !== 'object') return;
    if (Array.isArray(n)) {
      if (!n.length || typeof n[0] !== 'object' || n[0] === null) return;
      let total = 0;
      let count = 0;
      for (const item of n.slice(0, 12)) {
        const sc = scoreOne(item);
        if (Number.isFinite(sc) && sc >= 0) { total += sc; count += 1; }
      }
      if (count) {
        const avg = total / count;
        if (avg >= minScore && (!best || avg > best.score)) best = { list: n, score: avg };
      }
      return;
    }
    for (const v of Object.values(n)) visit(v, depth + 1);
  };
  visit(node, 0);
  return best ? best.list : null;
}

/** 把 token / devCode / b-at 从任意文本里抹掉（错误信息可能回显请求头） */
export function redact(text, ...secrets) {
  let out = String(text ?? '');
  for (const s of secrets) {
    const v = String(s || '').trim();
    if (v.length >= 6) out = out.split(v).join('***');
  }
  return out.replace(/(token["'\s:=]+)[A-Za-z0-9+/=_-]{16,}/gi, '$1***');
}
