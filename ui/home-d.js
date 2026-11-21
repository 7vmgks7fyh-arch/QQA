/* D 方案主界面（2026-10-31，用户选定「A + C 融合」样板）：
   常驻分组侧栏 + 顶部状态条 + 右侧卡片栏。这里只搬动 / 补充 DOM，
   原有元素的 id、事件和数据刷新逻辑一律不动；样式见 home-d.css。
   <body> 去掉 home-d 这个 class 即回到旧版布局。 */
(() => {
'use strict';
const body = document.body;
if (!body.classList.contains('home-d')) return;
const $ = (s, root = document) => root.querySelector(s);
const nav = $('#tabs'), home = $('#view-lobby'), topbar = $('#topbar');
if (!nav || !home || !topbar) return;
const go = (tab) => nav.querySelector(`.tab[data-tab="${tab}"]`)?.click();

const PATHS = {
  lobby: '<path d="M12 3l2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4z"/>',
  characters: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.6 6.5-5.6s5.9 2 6.5 5.6M16 4.6a3.5 3.5 0 0 1 0 6.8M18.5 14.6c1.8.8 2.8 2.6 3 5.4"/>',
  moments: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v6.2M20.1 9.4l-5.9 1.9M17 19l-3.6-5M7 19l3.6-5M3.9 9.4l5.9 1.9"/>',
  messages: '<path d="M4 5.5h16v10H9.5L5 19.5v-4H4z"/><path d="M8 10.5h.01M12 10.5h.01M16 10.5h.01"/>',
  games: '<rect x="2.5" y="7" width="19" height="11" rx="5.5"/><path d="M7.5 10.5v4M5.5 12.5h4M15.5 11.5h.01M18 13.5h.01"/>',
  models: '<rect x="5" y="5" width="14" height="14" rx="3"/><path d="M9 2.5V5M15 2.5V5M9 19v2.5M15 19v2.5M2.5 9H5M2.5 15H5M19 9h2.5M19 15h2.5"/>',
  sessions: '<path d="M20.5 12a8.5 8.5 0 0 1-12.4 7.5L3.5 20.5l1.2-4.3A8.5 8.5 0 1 1 20.5 12z"/>',
  story: '<path d="M12 6.5C10 5 7 4.5 3.5 5v14c3.5-.5 6.5 0 8.5 1.5 2-1.5 5-2 8.5-1.5V5C17 4.5 14 5 12 6.5zM12 6.5v14"/>',
  emotion: '<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z"/>',
  'bio-archive': '<path d="M12 21v-3c0-2-5-3-5-8 0-2 2-3 5-3s5 1 5 3c0 5-5 6-5 8M7 9C6 6 4 6 3 8m14 1c1-3 3-3 4-1"/><circle cx="3" cy="10" r="1.2"/><circle cx="21" cy="10" r="1.2"/>',
  house: '<path d="M3.5 11.5 12 4l8.5 7.5M6 9.5V20h12V9.5M10 20v-5.5h4V20"/>',
  chats: '<rect x="3" y="4" width="18" height="4.5" rx="1.2"/><path d="M5 8.5V19a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19V8.5M10 12.5h4"/>',
  memory: '<path d="M6.5 4h11L21 9l-9 11L3 9zM3 9h18M9.5 4 8 9l4 11 4-11-1.5-5"/>',
  shihai: '<path d="M2.5 9c2.4-2 4.8-2 7.2 0s4.8 2 7.2 0c1.6-1.3 3-1.6 4.6-1M2.5 15c2.4-2 4.8-2 7.2 0s4.8 2 7.2 0c1.6-1.3 3-1.6 4.6-1"/>',
  schedule: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  skills: '<path d="M11 3.5l1.7 4.8 4.8 1.7-4.8 1.7L11 16.5l-1.7-4.8L4.5 10l4.8-1.7zM18 14.5l.8 2.2 2.2.8-2.2.8L18 20.5l-.8-2.2-2.2-.8 2.2-.8z"/>',
  plugins: '<path d="M9.5 4.5H5v4.6a2.2 2.2 0 1 1 0 4.3v5.1h5.1a2.2 2.2 0 1 1 4.3 0h5.1v-5.1a2.2 2.2 0 1 0 0-4.3V4.5h-4.6a2.2 2.2 0 1 0-4.4 0z"/>',
  usage: '<path d="M3.5 20.5h17M7 17v-5M12 17V6.5M17 17v-8"/>',
  snowluma: '<path d="M12 2.5v19M3.8 7.2l16.4 9.6M20.2 7.2 3.8 16.8M9.3 4.2 12 6l2.7-1.8M9.3 19.8 12 18l2.7 1.8"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
  runs: '<path d="M3 12h4l2.5-6 5 12 2.5-6h4"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.3-4.3"/>',
  model: '<rect x="5" y="5" width="14" height="14" rx="3"/><path d="M9 2.5V5M15 2.5V5M9 19v2.5M15 19v2.5M2.5 9H5M2.5 15H5M19 9h2.5M19 15h2.5"/>',
  other: '<circle cx="12" cy="12" r="8.5"/>'
};
const icon = (key) => `<svg class="hd-i" viewBox="0 0 24 24" aria-hidden="true">${PATHS[key] || PATHS.other}</svg>`;

/* ── 1. 常驻侧栏：品牌 + 分组页签 + 社区入口 ── */
const brand = document.createElement('div');
brand.className = 'hd-brand';
brand.innerHTML = '<span class="hd-logo" aria-hidden="true">Q</span><div><b>QQ Agent</b><small>鲸屿终端</small></div>';
nav.prepend(brand);
nav.setAttribute('aria-label', '主导航');

const GROUPS = [
  ['陪伴', ['lobby', 'messages', 'characters', 'moments', 'games', 'sessions', 'story', 'emotion', 'bio-archive', 'house']],
  ['记录', ['chats', 'memory', 'shihai', 'schedule']],
  ['能力', ['models', 'skills', 'plugins', 'usage']],
  ['系统', ['snowluma', 'settings']]
];
const list = document.createElement('div');
list.className = 'hd-nav';
brand.after(list);
const placed = new Set();
for (const [title, tabs] of GROUPS) {
  const head = document.createElement('div');
  head.className = 'hd-group';
  head.textContent = title;
  list.append(head);
  for (const name of tabs) {
    const btn = nav.querySelector(`.tab[data-tab="${name}"]`);
    if (!btn) continue;
    btn.insertAdjacentHTML('afterbegin', icon(name));
    list.append(btn);
    placed.add(btn);
  }
}
// 以后新增 / 插件注入的页签不丢：放进「其他」组
function adoptStrayTabs() {
  const strays = [...nav.querySelectorAll('.tab[data-tab]')].filter((b) => !placed.has(b));
  if (!strays.length) return;
  let head = $('.hd-group-other', list);
  if (!head) {
    head = document.createElement('div');
    head.className = 'hd-group hd-group-other';
    head.textContent = '其他';
    list.append(head);
  }
  for (const b of strays) {
    if (!b.querySelector('.hd-i')) b.insertAdjacentHTML('afterbegin', icon(b.dataset.tab));
    list.append(b);
    placed.add(b);
  }
}
adoptStrayTabs();

const badge = document.createElement('span');
badge.className = 'hd-badge';
badge.hidden = true;
nav.querySelector('.tab[data-tab="sessions"]')?.append(badge);

const foot = document.createElement('div');
foot.className = 'hd-foot';
const comm = document.createElement('div');
comm.className = 'hd-comm';
const more = document.createElement('div');
more.className = 'hd-more';
const quoteBtn = $('#quote-btn'), feedbackBtn = $('#feedback-btn');
// 这两个按钮的文字会被 10-feedback.js 用 textContent 改写，图标走 CSS，不往里塞节点
if (quoteBtn) comm.append(quoteBtn);
if (feedbackBtn) comm.append(feedbackBtn);
for (const id of ['skill-market-btn', 'plugin-market-btn', 'persona-plaza-btn', 'mobile-pair-btn', 'open-site-btn']) {
  const el = document.getElementById(id);
  if (el) more.append(el);
}
const confirmBtn = $('#quote-confirm-btn');
if (confirmBtn) foot.append(confirmBtn);
foot.append(comm, more);
nav.append(foot);

/* ── 2. 顶部状态条：资源胶囊 + 连接 / 就绪 / 主题 / 暂停 ── */
const chips = $('.top-chips', topbar), status = $('.top-status', topbar);
function chip(el, key) {
  if (!el) return null;
  const wrap = document.createElement('span');
  wrap.className = 'hd-chip';
  if (key) wrap.insertAdjacentHTML('afterbegin', `<i aria-hidden="true">${icon(key)}</i>`);
  el.before(wrap);
  wrap.append(el);
  return wrap;
}
if (chips) {
  const usageWidget = $('#workspace-usage-widget');
  if (usageWidget) {
    usageWidget.title = '今日花费 · 点击查看用量详情';
    usageWidget.setAttribute('role', 'button');
    usageWidget.tabIndex = 0;
    const open = (e) => { if (e.target.closest('a')) return; go('usage'); };
    usageWidget.addEventListener('click', open);
    usageWidget.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go('usage'); } });
    chips.prepend(usageWidget);
  }
  chip($('#usage-label'), 'runs');
  chip($('#search-count-label'), 'search');
  chip($('#model-label'), 'model');
  const dot = $('#onebot-dot'), label = $('#onebot-label');
  if (dot && label) {
    const ob = document.createElement('span');
    ob.className = 'hd-chip hd-ob';
    ob.append(dot, label);
    const ready = $('#readiness-dots', topbar);
    if (ready) ready.before(ob); else status?.prepend(ob);
  }
}

/* 角色说话的气泡是 position:fixed，但它原本放在主界面面板里；面板切换时播放的进场动画带 transform，
   这期间 fixed 会改为相对面板定位，气泡就整体偏出「侧栏宽 + 顶栏高」那么远。挪到 body 下就不受影响。 */
const speech = $('#companion-bubble');
if (speech && speech.parentElement !== body) body.append(speech);

/* ── 3. 主界面：右侧卡片栏 + 底部渐隐 ── */
const fade = document.createElement('div');
fade.id = 'hd-fade';
fade.setAttribute('aria-hidden', 'true');
home.prepend(fade);

const right = document.createElement('aside');
right.id = 'hd-right';
right.setAttribute('aria-label', '主界面信息栏');
home.append(right);

// 会话中心卡：直接读会话列表的现成数据（state.sessions），不另发请求
const sessionsCard = document.createElement('section');
sessionsCard.className = 'hd-sessions';
sessionsCard.innerHTML = '<button type="button" class="hd-sessions-head"><strong>会话中心</strong><small>CONVERSATIONS</small><span class="hd-live" hidden></span><span class="hd-go" aria-hidden="true">↗</span></button><div class="hd-recent" role="list"></div>';
$('.hd-sessions-head', sessionsCard).addEventListener('click', () => go('sessions'));
const recent = $('.hd-recent', sessionsCard), live = $('.hd-live', sessionsCard);
right.append(sessionsCard);

const STATUS = { running: ['● 运行中', 'is-live'], waiting: ['等待中', 'is-live'], error: ['出错', 'is-error'] };
let lastKey = '';
function sessionName(s) {
  try {
    if (typeof formatChatTitle === 'function') return formatChatTitle(s.chatKey, typeof chatNameOf === 'function' ? chatNameOf(s.chatKey) : '');
  } catch {}
  return String(s.chatKey || '会话');
}
function sessionTime(s) {
  try { if (typeof fmtTime === 'function') return fmtTime(s.startedAt); } catch {}
  return '';
}
function renderSessions() {
  const all = (typeof state !== 'undefined' && Array.isArray(state.sessions)) ? state.sessions : null;
  if (!all) return;
  const active = all.filter((s) => s.status === 'running' || s.status === 'waiting').length;
  const top = [...all].sort((a, b) => (Date.parse(b.startedAt) || 0) - (Date.parse(a.startedAt) || 0)).slice(0, 2);
  const key = active + '|' + top.map((s) => [s.id, s.status, s.activity, s.trigger].join('~')).join('|');
  if (key === lastKey) return;
  lastKey = key;
  live.textContent = active + ' 进行中';
  live.hidden = !active;
  badge.textContent = String(active);
  badge.hidden = !active;
  recent.replaceChildren();
  if (!top.length) {
    const empty = document.createElement('p');
    empty.className = 'hd-empty';
    empty.textContent = '还没有会话记录 · 有人找小鲸鱼时会出现在这里';
    recent.append(empty);
    return;
  }
  for (const s of top) {
    const row = document.createElement('button');
    row.type = 'button';
    row.setAttribute('role', 'listitem');
    const name = document.createElement('b'), text = document.createElement('span'), time = document.createElement('time');
    name.textContent = sessionName(s);
    text.textContent = (s.status === 'running' && s.activity) || s.trigger || '';
    const st = STATUS[s.status];
    time.textContent = st ? st[0] : sessionTime(s);
    if (st) time.className = st[1];
    row.title = name.textContent + (text.textContent ? ' · ' + text.textContent : '');
    row.append(name, text, time);
    row.addEventListener('click', () => {
      go('sessions');
      if (typeof selectSession === 'function') { try { selectSession(s.id); } catch {} }
    });
    recent.append(row);
  }
}
let askedSessions = false;
function refreshSessions() {
  if (typeof state !== 'undefined' && !askedSessions && !(state.sessions || []).length && typeof loadSessions === 'function') {
    askedSessions = true;
    loadSessions({ quiet: true }).catch(() => {});
  }
  renderSessions();
}

// 四张入口卡：只放导航，不编造状态
const tiles = document.createElement('nav');
tiles.className = 'hd-tiles';
tiles.setAttribute('aria-label', '常用入口');
for (const [tab, title, sub, tone] of [
  ['story', '剧情', '继续你们的故事', 'teal'],
  ['house', '小屋', '鲸屿大街 · 去串门', 'amber'],
  ['shihai', '识海', '记忆星图', 'indigo'],
  ['schedule', '日程表', '看看今天的安排', 'rose']
]) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'hd-tile hd-tile-' + tone;
  b.innerHTML = `<strong>${title}</strong><p>${sub}</p>${icon(tab)}`;
  b.addEventListener('click', () => go(tab));
  tiles.append(b);
}

// 歌词 + 播放器合成一张卡
const music = document.createElement('section');
music.className = 'hd-music';
music.setAttribute('aria-label', '音乐');

/* 情绪面板、播放器、歌词由各自脚本创建；可能晚于本脚本出现，出现后再搬进右栏 */
function adopt() {
  const emotion = $('#home-emotion');
  if (emotion && emotion.parentElement !== right) {
    sessionsCard.after(emotion);
    emotion.after(tiles);
  }
  const options = $('#home-options');
  if (emotion && options && options.parentElement !== emotion) emotion.append(options);
  if (!music.isConnected) right.append(music);
  const lyrics = $('#view-lobby > .home-lyrics');
  if (lyrics) music.prepend(lyrics);
  const player = $('#view-lobby > .music-player');
  if (player) music.append(player);
  return Boolean(emotion && options && music.querySelector('.home-lyrics') && music.querySelector('.music-player'));
}
if (!adopt()) {
  const mo = new MutationObserver(() => { if (adopt()) mo.disconnect(); });
  mo.observe(home, { childList: true });
  setTimeout(() => mo.disconnect(), 15000);
}
new MutationObserver(adoptStrayTabs).observe(nav, { childList: true });

refreshSessions();
const timer = setInterval(() => { if (home.classList.contains('active') && !document.hidden) refreshSessions(); }, 3000);
document.addEventListener('workspace-tabchange', (e) => { if (e.detail === 'lobby') refreshSessions(); });
window.addEventListener('beforeunload', () => clearInterval(timer));
})();
