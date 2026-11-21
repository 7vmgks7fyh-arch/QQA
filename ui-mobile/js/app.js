// 应用外壳：连接闸门、页签、路由。
//
// 路由用 hash，不用 History API —— 手机加到主屏幕后是 standalone 模式，
// pushState 的深层路径在刷新时没有服务端兜底，hash 最省心。
import { store, baseURL, normalizeURL, ping, pair, req, subscribe, ApiError } from './api.js';
import { icon, esc, toast, haptic } from './ui.js';
import { peerOf } from './avatar.js';
import { app, hooks } from './state.js';

import home from './views/home.js';
import sessions from './views/sessions.js';
import chats from './views/chats.js';
import memory from './views/memory.js';
import more from './views/more.js';

const TABS = [
  { id: 'home', label: '首页', icon: 'home' },
  { id: 'sessions', label: '会话', icon: 'list' },
  { id: 'chats', label: '聊天', icon: 'chat' },
  { id: 'memory', label: '记忆', icon: 'users' },
  { id: 'more', label: '更多', icon: 'compass' }
];

const VIEWS = { home, sessions, chats, memory, more };

const shell = document.getElementById('shell');
const navEl = document.getElementById('nav');
const viewEl = document.getElementById('view');
const tabbarEl = document.getElementById('tabbar');
const gateEl = document.getElementById('gate');

/* ── 全局状态（放在 state.js，避免与视图互相 import）────────────────── */
hooks.refreshBadge = () => refreshBadge();
hooks.setUnread = (n) => setUnread(n);

/* ── 页签 ────────────────────────────────────────────────────────────── */
let lastTabsKey = '';

function renderTabs(active) {
  const key = `${active}|${app.unread}`;
  if (key === lastTabsKey) return;   // 没变化就别重画，避免底部图标闪
  lastTabsKey = key;
  tabbarEl.innerHTML = TABS.map((t) => `
    <button class="tab ${t.id === active ? 'active' : ''}" data-tab="${t.id}">
      ${icon(t.icon, 23)}
      <span>${t.label}</span>
      ${t.id === 'chats' && app.unread > 0
        ? `<i class="tab-badge">${app.unread > 99 ? '99+' : app.unread}</i>` : ''}
    </button>`).join('');

  tabbarEl.querySelectorAll('.tab').forEach((btn) => {
    btn.onclick = () => {
      haptic();
      const id = btn.dataset.tab;
      if (currentTab() === id) {
        // 已经在这一页：再点一次回到该页首页（列表页常见的"回到顶部/根"手势）
        location.hash = `#/${id}`;
        viewEl.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      location.hash = `#/${id}`;
    };
  });
}

function currentTab() {
  const seg = (location.hash.replace(/^#\/?/, '') || 'home').split('/')[0];
  return VIEWS[seg] ? seg : 'home';
}

/* ── 路由 ────────────────────────────────────────────────────────────── */
function parseRoute() {
  const raw = location.hash.replace(/^#\/?/, '') || 'home';
  const parts = raw.split('/').filter(Boolean);
  const name = VIEWS[parts[0]] ? parts[0] : 'home';
  return { name, params: parts.slice(1) };
}

let renderToken = 0;

async function route(opts = {}) {
  const { name, params } = parseRoute();
  const tab = name;

  // 同一个页面被重画（SSE 推来新消息、保存后刷新）时，别把用户滚动的位置抹掉 ——
  // 之前每次 route() 都 scrollTop=0，表现就是"看着看着突然跳回顶部"。
  const prev = app.current;
  const sameRoute = Boolean(prev)
    && prev.name === name
    && JSON.stringify(prev.params || []) === JSON.stringify(params);
  const keepScroll = sameRoute && opts.keepScroll !== false;
  const prevScroll = viewEl.scrollTop;
  const prevNavKey = navEl.dataset.key || '';

  renderTabs(tab);

  // 上一个视图的清理（定时器、SSE 订阅）
  try { prev?.destroy?.(); } catch { /* ignore */ }
  app.current = null;

  const token = ++renderToken;
  const mod = VIEWS[name];

  let spec = null;
  try {
    spec = await mod({ params, tab });
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) { showGate('登录已失效，请重新配对'); return; }
    viewEl.innerHTML = `<div class="empty">
      <div class="empty-icon">${icon('alert', 22)}</div>
      <div class="empty-title">这一页没打开</div>
      <div class="empty-desc">${esc(error?.message || error)}</div>
    </div>`;
    return;
  }

  if (token !== renderToken || !spec) return;

  // 导航条
  const back = Boolean(spec.back);
  // 聊天详情这类"输入优先"的页面要把底部页签让给输入框
  tabbarEl.style.display = spec.hideTab ? 'none' : '';
  viewEl.style.paddingBottom = spec.hideTab ? '0' : '';
  // 聊天页整页白底（参考图是纯白，不是灰底）
  document.body.classList.toggle('chat-mode', spec.hideTab === true);
  const navKey = [name, spec.title || '', spec.sub || '', back ? 1 : 0, spec.action?.label || ''].join('|');
  if (navKey !== prevNavKey) {
  navEl.dataset.key = navKey;
  navEl.innerHTML = `<div class="nav-row ${back ? 'is-pushed' : 'is-root'}">
    ${back ? `<button class="nav-back" aria-label="返回">${icon('back', 18)}<span>返回</span></button>` : ''}
    <div class="nav-center">
      <h1 class="nav-title">${esc(spec.title || '')}</h1>
      ${spec.sub ? `<div class="nav-sub">${esc(spec.sub)}</div>` : ''}
    </div>
    ${spec.action ? `<button class="nav-action" ${spec.action.disabled ? 'disabled' : ''}>${esc(spec.action.label)}</button>` : ''}
  </div>`;

  const backBtn = navEl.querySelector('.nav-back');
  if (backBtn) {
    backBtn.onclick = () => {
      haptic();
      if (spec.backTo) location.hash = spec.backTo;
      else history.back();
    };
  }
  const actionBtn = navEl.querySelector('.nav-action');
  if (actionBtn && spec.action?.onClick) actionBtn.onclick = () => spec.action.onClick(actionBtn);
  }

  // 视图内容
  viewEl.innerHTML = spec.html || '';
  viewEl.scrollTop = keepScroll ? prevScroll : 0;
  if (!keepScroll) navEl.classList.remove('scrolled');

  const onScroll = () => {
    navEl.classList.toggle('scrolled', viewEl.scrollTop > 4);
  };
  viewEl.onscroll = onScroll;

  app.current = {
    name,
    params,
    destroy: spec.destroy,
    onEvent: spec.onEvent
  };

  try { spec.mount?.(viewEl); } catch (error) {
    console.error('[mount]', error);
    toast(error?.message || '页面渲染出错', 'error');
  }
}

window.addEventListener('hashchange', route);
// 视图内部改完数据后要求重画（走事件而不是直接 import，避免循环依赖）
window.addEventListener('qqa:reload', () => route({ keepScroll: true }));

/* ── 连接闸门 ────────────────────────────────────────────────────────── */
let gateBusy = false;

export function showGate(reason = '') {
  shell.hidden = true;
  gateEl.hidden = false;
  app.sse?.close();
  app.sse = null;

  const saved = store.addrs;
  const guess = baseURL() || (location.protocol.startsWith('http') ? location.origin : '');
  const suggestions = [...new Set([
    guess,
    ...saved.map((a) => a.url)
  ].filter(Boolean))].slice(0, 4);

  gateEl.innerHTML = `
    <div class="gate-logo">${icon('wave', 34)}</div>
    <h1>连接你的电脑</h1>
    <p class="lead">机器人和 QQ 都跑在电脑上，手机这边是遥控台。<br>同一个 WiFi 下填局域网地址就行。</p>

    ${reason ? `<div class="chip bad" style="margin-bottom:14px">${esc(reason)}</div>` : ''}

    <div class="gate-card">
      <div class="field">
        <label class="field-label" for="gate-addr">电脑地址</label>
        <input id="gate-addr" class="input" inputmode="url" autocapitalize="off" autocorrect="off"
          spellcheck="false" placeholder="192.168.1.5:18777" value="${esc(suggestions[0] || '')}" />
      </div>

      ${suggestions.length > 1 ? `<div class="addr-list">
        ${suggestions.map((u, i) => `<button class="addr-item ${i === 0 ? 'active' : ''}" data-url="${esc(u)}">
          <span class="addr-text">${esc(u.replace(/^https?:\/\//, ''))}</span>
          <span class="addr-tag">点这里填入</span>
        </button>`).join('')}
      </div>` : ''}

      <button id="gate-probe" class="btn btn-soft btn-block">检测这个地址</button>

      <div class="field">
        <label class="field-label" for="gate-code">配对码（电脑上打开 /pair 获取）</label>
        <input id="gate-code" class="input input-code" inputmode="numeric" pattern="[0-9]*"
          maxlength="6" placeholder="••••••" autocomplete="one-time-code" />
      </div>

      <button id="gate-go" class="btn btn-primary btn-block">连接</button>
    </div>

    <ol class="gate-steps">
      <li><b>1</b><span>电脑上确保 QQ Agent 正在运行（右下角托盘有图标）</span></li>
      <li><b>2</b><span>电脑浏览器打开 <b class="mono">${esc(location.origin)}/pair</b>，页面上有地址和 6 位配对码</span></li>
      <li><b>3</b><span>把地址填到上面，输入配对码，点连接 —— 只需要做一次</span></li>
      <li><b>4</b><span>连上后点 Safari 底部分享 → 添加到主屏幕，以后就像 App 一样用</span></li>
    </ol>

    <p class="tiny faint center" style="margin-top:auto;padding-top:28px">
      出门在外要用？在电脑端配置公网地址后，把公网地址填到上面即可。
    </p>
  `;

  gateEl.querySelectorAll('.addr-item').forEach((btn) => {
    btn.onclick = () => {
      gateEl.querySelectorAll('.addr-item').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      gateEl.querySelector('#gate-addr').value = btn.dataset.url;
    };
  });

  gateEl.querySelector('#gate-probe').onclick = async (e) => {
    const btn = e.currentTarget;
    const addr = normalizeURL(gateEl.querySelector('#gate-addr').value);
    if (!addr) { toast('先填地址', 'error'); return; }
    btn.disabled = true;
    btn.textContent = '检测中…';
    const info = await ping(addr);
    btn.disabled = false;
    btn.textContent = '检测这个地址';
    if (!info) { toast('这个地址连不上，检查电脑和手机是否同一个网络', 'error'); return; }
    toast(`找到了：QQ Agent ${info.version || ''}`, 'success');
  };

  const goBtn = gateEl.querySelector('#gate-go');
  const codeInput = gateEl.querySelector('#gate-code');
  const addrInput = gateEl.querySelector('#gate-addr');

  const submit = async () => {
    if (gateBusy) return;
    const addr = normalizeURL(addrInput.value);
    const code = String(codeInput.value || '').replace(/\D/g, '');
    if (!addr) { toast('先填电脑地址', 'error'); addrInput.focus(); return; }
    if (code.length !== 6) { toast('配对码是 6 位数字', 'error'); codeInput.focus(); return; }

    gateBusy = true;
    goBtn.disabled = true;
    goBtn.textContent = '连接中…';
    try {
      const info = await ping(addr);
      if (!info) throw new Error('连不上这个地址');
      await pair(addr, code);
      store.device = 'iPhone';
      toast('连接成功', 'success');
      await boot();
    } catch (error) {
      toast(error?.message || '连接失败', 'error');
    } finally {
      gateBusy = false;
      goBtn.disabled = false;
      goBtn.textContent = '连接';
    }
  };

  goBtn.onclick = submit;
  codeInput.onkeydown = (e) => { if (e.key === 'Enter') submit(); };
  addrInput.onkeydown = (e) => { if (e.key === 'Enter') codeInput.focus(); };
  setTimeout(() => (addrInput.value ? codeInput : addrInput).focus(), 220);
}

/* ── 新消息提醒 ──────────────────────────────────────────────────────── */
// 应用内横幅（任何页面都能看到）+ 尽力而为的系统通知。
// iOS 上 Notification 只在"已添加到主屏幕 + HTTPS"时才可用，
// 局域网 http 下拿不到，所以横幅才是主路径。

const notifSeen = new Map();   // chatKey -> 已经提醒过的 lastTs
let bannerEl = null;
let bannerTimer = null;

function currentChatKey() {
  const m = /^#\/chats\/detail\/(.+)$/.exec(location.hash || '');
  return m ? decodeURIComponent(m[1]) : '';
}

function ensureBanner() {
  if (bannerEl) return bannerEl;
  bannerEl = document.createElement('div');
  bannerEl.className = 'banner';
  bannerEl.hidden = true;
  bannerEl.onclick = () => {
    const key = bannerEl.dataset.key;
    hideBanner();
    if (key) location.hash = `#/chats/detail/${encodeURIComponent(key)}`;
  };
  document.body.appendChild(bannerEl);
  return bannerEl;
}

function hideBanner() {
  if (!bannerEl) return;
  clearTimeout(bannerTimer);
  bannerEl.classList.remove('show');
  setTimeout(() => { if (bannerEl) bannerEl.hidden = true; }, 320);
}

function showBanner({ chatKey, name, text, avatar }) {
  const el = ensureBanner();
  el.dataset.key = chatKey;
  el.innerHTML = `
    <span class="banner-avatar">${avatar
      ? `<img src="${esc(avatar)}" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover" />`
      : ''}<i style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-style:normal">${esc((name || '?').slice(0, 1))}</i></span>
    <div class="banner-body">
      <div class="banner-name">${esc(name || '新消息')}</div>
      <div class="banner-text">${esc(text || '发来一条消息')}</div>
    </div>`;
  // 头像加载失败就撤掉图片，露出下面的首字母（CSP 禁内联 onerror）
  const img = el.querySelector('.banner-avatar img');
  if (img) img.addEventListener('error', () => img.remove(), { once: true });

  el.hidden = false;
  // 强制一次重排，否则从 hidden 到 show 的过渡不会播
  void el.offsetHeight;
  el.classList.add('show');
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(hideBanner, 4200);

  // 系统通知：只有 App 在后台、且有权限时才发
  try {
    if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
      new Notification(name || '新消息', { body: text || '', tag: chatKey, silent: false });
    }
  } catch { /* 不支持就算了 */ }
}

/**
 * 有会话更新时判断"要不要提醒"。
 * 只在不是当前正在看的会话、且确实是新消息（lastTs 变新）时提醒。
 */
let notifTimer = null;
function maybeNotify() {
  clearTimeout(notifTimer);
  notifTimer = setTimeout(async () => {
    try {
      const data = await req('/chats', { timeout: 8000 });
      const list = data?.chats || [];
      const viewing = currentChatKey();
      for (const c of list) {
        const key = c.key;
        if (!key || key === viewing) continue;
        const ts = Number(c.lastTs) || 0;
        const prev = notifSeen.get(key) || 0;
        if (ts <= prev) continue;
        notifSeen.set(key, ts);
        if (!prev) continue;          // 第一次见到这个会话，只记不提醒
        if (Date.now() - ts > 60000) continue;  // 太旧的不提醒
        const peer = peerOf(key, { ownerQQ: app.overview?.ownerQQ, botId: app.overview?.selfId, botName: app.overview?.selfName, metaName: c.chatName });
        showBanner({ chatKey: key, name: peer.name, text: c.lastText || '', avatar: peer.avatar });
        break;                        // 一次只弹一条，别糊一屏
      }
    } catch { /* 网络抖动忽略 */ }
  }, 600);
}

/** 启动时把各会话的"已读位置"记下来，避免一进来就弹一堆。 */
async function seedNotifSeen() {
  try {
    const data = await req('/chats', { timeout: 8000 });
    for (const c of data?.chats || []) notifSeen.set(c.key, Number(c.lastTs) || 0);
  } catch { /* ignore */ }
}

/** 第一次点屏幕时顺手要一下通知权限（必须在用户手势里）。 */
function askNotifyPermission() {
  try {
    if (!('Notification' in window)) return;
    if (Notification.permission !== 'default') return;
    Notification.requestPermission?.().catch(() => {});
  } catch { /* ignore */ }
  window.removeEventListener('pointerdown', askNotifyPermission);
  window.removeEventListener('touchstart', askNotifyPermission);
}
window.addEventListener('pointerdown', askNotifyPermission, { once: true });
window.addEventListener('touchstart', askNotifyPermission, { once: true, passive: true });

/* ── 启动 ────────────────────────────────────────────────────────────── */
async function boot() {
  if (!store.token) { showGate(); return; }
  if (!baseURL()) { showGate(); return; }

  let overview;
  try {
    overview = await req('/overview', { timeout: 12000 });
  } catch (error) {
    if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
      store.token = '';
      showGate('令牌已失效，请重新配对');
      return;
    }
    showGate(error?.message || '连不上电脑');
    return;
  }

  app.overview = overview;
  app.unread = Number(overview?.unread) || 0;
  gateEl.hidden = true;
  shell.hidden = false;

  if (!location.hash) location.hash = '#/home';
  await route();
  seedNotifSeen();
  startSSE();
}

function startSSE() {
  app.sse?.close();
  app.sse = subscribe({
    onState: (s) => {
      const next = s === 'open';
      if (next === app.online) return;
      app.online = next;
      window.dispatchEvent(new CustomEvent('qqa:online', { detail: { online: next } }));
    },
    onEvent: (evt) => {
      // 未读角标 + 新消息提醒（不在当前会话里才弹）
      if (evt.event === 'chat-update') { refreshBadge(); maybeNotify(); }
      app.current?.onEvent?.(evt);
      for (const fn of app.listeners) {
        try { fn(evt); } catch { /* ignore */ }
      }
    },
    onReconnect: () => {
      refreshBadge();
      app.current?.onEvent?.({ event: 'reconnect', data: {} });
    }
  });
}

let badgeTimer = null;
function refreshBadge() {
  clearTimeout(badgeTimer);
  badgeTimer = setTimeout(async () => {
    try {
      const o = await req('/overview', { timeout: 8000 });
      app.overview = o;
      const next = Number(o?.unread) || 0;
      if (next !== app.unread) {
        app.unread = next;
        renderTabs(currentTab());
      }
    } catch { /* 网络抖动时忽略 */ }
  }, 400);
}

export function setUnread(n) {
  app.unread = Number(n) || 0;
  renderTabs(currentTab());
}

/* ── PWA ─────────────────────────────────────────────────────────────── */
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/m/sw.js', { scope: '/m/' }).catch(() => { /* 离线壳失败不影响使用 */ });
  });
}

// 从链接里接令牌（电脑上"扫码/复制链接"过来的场景）：#t=<token>
(function takeTokenFromHash() {
  const m = /(?:^|[&#])t=([a-f0-9]{32})/i.exec(location.hash || '');
  if (!m) return;
  store.token = m[1];
  history.replaceState(null, '', location.pathname + location.search + '#/home');
})();

boot();

