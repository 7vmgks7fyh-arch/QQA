// 连接层：地址簿 + 令牌 + 请求封装 + 实时事件。
//
// 手机端最烦的两件事，都在这里解决：
//   ① 地址会变（家里局域网 / 外面公网），用户不该每次手改 —— 多地址自动探活切换。
//   ② 手机切后台再回来，SSE 早就断了 —— 指数退避自动重连，并在重连后全量刷新。

const LS = {
  token: 'qqa.token',
  addrs: 'qqa.addrs',
  active: 'qqa.active',
  device: 'qqa.device'
};

export class ApiError extends Error {
  constructor(message, status, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

/* ── 存储 ────────────────────────────────────────────────────────────── */
export const store = {
  get token() { try { return localStorage.getItem(LS.token) || ''; } catch { return ''; } },
  set token(v) { try { v ? localStorage.setItem(LS.token, v) : localStorage.removeItem(LS.token); } catch { /* ignore */ } },

  get addrs() {
    try {
      const raw = JSON.parse(localStorage.getItem(LS.addrs) || '[]');
      return Array.isArray(raw) ? raw.filter((a) => a && typeof a.url === 'string') : [];
    } catch { return []; }
  },
  set addrs(list) {
    try { localStorage.setItem(LS.addrs, JSON.stringify(list)); } catch { /* ignore */ }
  },

  get active() { try { return localStorage.getItem(LS.active) || ''; } catch { return ''; } },
  set active(v) { try { v ? localStorage.setItem(LS.active, v) : localStorage.removeItem(LS.active); } catch { /* ignore */ } },

  get device() { try { return localStorage.getItem(LS.device) || ''; } catch { return ''; } },
  set device(v) { try { localStorage.setItem(LS.device, v || ''); } catch { /* ignore */ } }
};

/** 规范化地址：补协议、去尾部斜杠、去掉误粘贴的 /m/ 后缀。 */
export function normalizeURL(input) {
  let s = String(input || '').trim();
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) s = `http://${s}`;
  s = s.replace(/\/+$/, '');
  s = s.replace(/\/m$/i, '');
  try {
    const u = new URL(s);
    return `${u.protocol}//${u.host}`;
  } catch { return ''; }
}

/** 当前使用的服务地址；空串表示还没配对。 */
export function baseURL() {
  const a = store.active;
  if (a) return a;
  // 兜底：页面本身就是这台电脑发的，同源必然可用
  if (typeof location !== 'undefined' && /^https?:$/.test(location.protocol)) return location.origin;
  return '';
}

/** 记一条地址（去重，最近用的排最前）。 */
export function rememberAddr(url, label = '') {
  const u = normalizeURL(url);
  if (!u) return;
  const list = store.addrs.filter((a) => a.url !== u);
  list.unshift({ url: u, label: label || guessLabel(u), at: Date.now() });
  store.addrs = list.slice(0, 6);
  store.active = u;
}

function guessLabel(url) {
  try {
    const h = new URL(url).hostname;
    if (/^(127\.|localhost)/.test(h)) return '本机';
    if (/^192\.168\.|^10\.|^172\.(1[6-9]|2\d|3[01])\./.test(h)) return '局域网';
    if (/\.local$/i.test(h)) return '局域网';
    return '公网';
  } catch { return ''; }
}

/* ── 探活 ────────────────────────────────────────────────────────────── */
/** 问一句"你是不是 QQ Agent"。用于配对前确认地址、以及多地址切换。 */
export async function ping(url, timeoutMs = 3500) {
  const base = normalizeURL(url);
  if (!base) return null;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(`${base}/api/m/ping`, { signal: ctl.signal, cache: 'no-store' });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.ok ? { ...data, base } : null;
  } catch { return null; } finally { clearTimeout(timer); }
}

/* ── 请求 ────────────────────────────────────────────────────────────── */
/**
 * 调 /api/m/<path>。
 * 网络层失败时自动换一条已知地址重试一次 —— 从公司回家、WiFi 切 4G 的场景
 * 全靠这一步，否则用户看到的就是"连不上"，得手动去改地址。
 */
export async function req(path, opts = {}) {
  const { method = 'GET', body, timeout = 20000, raw = false, retryOther = true } = opts;
  const doFetch = async (base) => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeout);
    try {
      const res = await fetch(`${base}/api/m${path}`, {
        method,
        signal: ctl.signal,
        cache: 'no-store',
        headers: {
          'content-type': 'application/json',
          'x-mobile-token': store.token
        },
        body: body === undefined ? undefined : JSON.stringify(body)
      });
      const text = await res.text();
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
      if (!res.ok) {
        const msg = data?.error || `请求失败（${res.status}）`;
        throw new ApiError(msg, res.status, data);
      }
      return raw ? data : data;
    } finally { clearTimeout(timer); }
  };

  let base = baseURL();
  if (!base) throw new ApiError('还没有连接电脑，请先配对', 0, null);

  try {
    return await doFetch(base);
  } catch (error) {
    // 401/403 是令牌问题，换地址没用，直接抛给上层去重新配对
    if (error instanceof ApiError && error.status >= 400) throw error;
    if (!retryOther) throw error;

    const others = store.addrs.map((a) => a.url).filter((u) => u !== base);
    for (const candidate of others) {
      const info = await ping(candidate, 2500);
      if (!info) continue;
      store.active = candidate;
      return await doFetch(candidate);
    }
    throw new ApiError('连不上电脑，检查一下是不是同一个网络', 0, null);
  }
}

/* ── 实时事件 ────────────────────────────────────────────────────────── */
/**
 * 订阅服务端 SSE。
 * 返回 { close() }。断线自动重连（1s → 2s → 4s … 最多 15s），
 * 重连成功后回调 onReconnect，让页面把断线期间漏掉的状态补上。
 */
export function subscribe(handlers = {}) {
  const { onEvent, onReconnect, onState } = handlers;
  let es = null;
  let closed = false;
  let attempt = 0;
  let lastAlive = Date.now();
  let reconnectedOnce = false;
  let retryTimer = null;

  const connect = () => {
    if (closed) return;
    const base = baseURL();
    if (!base || !store.token) return;
    try {
      es = new EventSource(`${base}/api/m/events?mt=${encodeURIComponent(store.token)}`);
    } catch { scheduleRetry(); return; }

    es.addEventListener('hello', () => {
      attempt = 0;
      lastAlive = Date.now();
      onState?.('open');
      if (reconnectedOnce) onReconnect?.();
      reconnectedOnce = true;
    });

    // 服务端每 15 秒发一次 tick。iOS 切后台再回来，连接常常是"半死"的
    // （readyState 仍是 OPEN，但一个字节都收不到），只有靠这个心跳能发现。
    es.addEventListener('tick', () => { lastAlive = Date.now(); });

    es.onmessage = (evt) => {
      try { onEvent?.({ event: 'message', data: JSON.parse(evt.data || '{}') }); } catch { /* ignore */ }
    };

    // 服务端用具名事件推送（emit 的名字即事件名），逐个接
    const NAMED = ['status', 'session-start', 'session-update', 'session-end', 'chat-update',
      'memory-update', 'usage', 'log', 'banner', 'paused', 'resumed'];
    for (const name of NAMED) {
      es.addEventListener(name, (evt) => {
        let data = {};
        try { data = JSON.parse(evt.data || '{}'); } catch { /* ignore */ }
        onEvent?.({ event: name, data });
      });
    }

    es.onerror = () => {
      onState?.('closed');
      try { es?.close(); } catch { /* ignore */ }
      es = null;
      scheduleRetry();
    };
  };

  const scheduleRetry = () => {
    if (closed) return;
    attempt += 1;
    const delay = Math.min(15000, 1000 * 2 ** Math.min(attempt - 1, 4));
    clearTimeout(retryTimer);
    retryTimer = setTimeout(connect, delay);
  };

  connect();

  // 看门狗：45 秒没心跳就当连接死了，直接重建
  const watchdog = setInterval(() => {
    if (closed) return;
    if (Date.now() - lastAlive > 45000) {
      try { es?.close(); } catch { /* ignore */ }
      es = null;
      attempt = 0;
      clearTimeout(retryTimer);
      connect();
    }
  }, 15000);

  // 手机切回前台：浏览器可能已经把连接静默掐了，主动探一次
  const onVisible = () => {
    if (document.visibilityState !== 'visible') return;
    const stale = Date.now() - lastAlive > 20000;
    if (!es || es.readyState === 2 || stale) { attempt = 0; clearTimeout(retryTimer); connect(); }
  };
  document.addEventListener('visibilitychange', onVisible);

  return {
    close() {
      closed = true;
      clearTimeout(retryTimer);
      clearInterval(watchdog);
      document.removeEventListener('visibilitychange', onVisible);
      try { es?.close(); } catch { /* ignore */ }
    }
  };
}

/* ── 配对 ────────────────────────────────────────────────────────────── */
/** 用 6 位配对码换长期令牌。 */
export async function pair(url, code) {
  const base = normalizeURL(url);
  if (!base) throw new ApiError('地址格式不对', 0, null);
  const res = await fetch(`${base}/api/m/pair`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code: String(code || '') })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok) throw new ApiError(data?.error || '配对失败', res.status, data);
  store.token = data.token;
  rememberAddr(base);
  return data;
}

/** 解绑：让服务端换掉令牌（旧设备立刻失效），并清本地。 */
export async function unpair() {
  try { await req('/device', { method: 'DELETE' }); } catch { /* 连不上也要能本地解绑 */ }
  store.token = '';
}
