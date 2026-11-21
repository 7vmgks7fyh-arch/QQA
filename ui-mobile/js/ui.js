// 界面基础件：图标、转义、格式化、Toast、底部弹层。
// 全部零依赖 —— 手机端不值得为几个组件拖进来一个框架。

/* ── 图标（stroke 线性，24×24，跟着 currentColor 走）────────────────── */
const PATHS = {
  home: '<path d="M3.5 10.6 12 3.6l8.5 7V20a1 1 0 0 1-1 1h-5.2v-6.2H9.7V21H4.5a1 1 0 0 1-1-1z"/>',
  list: '<path d="M8.5 6.5h12M8.5 12h12M8.5 17.5h12"/><circle cx="4" cy="6.5" r="1.2"/><circle cx="4" cy="12" r="1.2"/><circle cx="4" cy="17.5" r="1.2"/>',
  chat: '<path d="M20.5 11.5a7.5 7.5 0 0 1-10.9 6.7L4 20l1.8-5.4A7.5 7.5 0 1 1 20.5 11.5z"/>',
  memory: '<path d="M12 3.5 13.9 9l5.6 1.9-5.6 1.9L12 18.4l-1.9-5.6L4.5 10.9 10.1 9z"/><path d="M18.5 16.5 19.4 19l2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9z"/>',
  grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="2.2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2.2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2.2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2.2"/>',
  back: '<path d="M15 19l-7-7 7-7"/>',
  right: '<path d="M9 5l7 7-7 7"/>',
  refresh: '<path d="M20.5 12a8.5 8.5 0 1 1-2.6-6.1"/><path d="M20.5 4v5h-5"/>',
  power: '<path d="M12 3.5v8"/><path d="M7.2 6.6a7.6 7.6 0 1 0 9.6 0"/>',
  play: '<path d="M7.5 5.2 18.5 12 7.5 18.8z"/>',
  pause: '<path d="M9 5v14M15 5v14"/>',
  send: '<path d="M4.5 12 20 4.5l-5.4 15.5-3.2-6.1z"/><path d="m11.4 13.9 3.2-3.2"/>',
  check: '<path d="M4.5 12.5 9.5 17.5 20 6.5"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  alert: '<path d="M12 3.8 21 19.5H3z"/><path d="M12 9.5v4.2M12 16.6v.1"/>',
  info: '<circle cx="12" cy="12" r="8.6"/><path d="M12 11v5.4M12 7.7v.1"/>',
  sliders: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
  chart: '<path d="M4 20V9M10 20V4M16 20v-7M22 20H2"/>',
  puzzle: '<path d="M12 3.2 3 7.6l9 4.4 9-4.4z"/><path d="m3 12.2 9 4.4 9-4.4"/><path d="m3 16.6 9 4.4 9-4.4"/>',
  heart: '<path d="M12 20.4S4.6 15.9 4.6 10.3A4.2 4.2 0 0 1 12 7.5a4.2 4.2 0 0 1 7.4 2.8c0 5.6-7.4 10.1-7.4 10.1z"/>',
  calendar: '<rect x="3.8" y="5.2" width="16.4" height="15" rx="3"/><path d="M8 3v4M16 3v4M3.8 10h16.4"/>',
  copy: '<rect x="9" y="9" width="11.5" height="11.5" rx="2.6"/><path d="M15.5 6.2A2.7 2.7 0 0 0 12.8 3.5H6.1A2.6 2.6 0 0 0 3.5 6.1v6.7c0 1.2.8 2.2 1.9 2.5"/>',
  trash: '<path d="M4.5 7h15M9.5 7V4.8h5V7M6.5 7l.9 13h9.2l.9-13"/>',
  edit: '<path d="M4 20h4.2L20 8.2 15.8 4 4 15.8z"/><path d="M14 5.8 18.2 10"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  wifi: '<path d="M4 9.5a12 12 0 0 1 16 0M7 13a8 8 0 0 1 10 0M10 16.4a4 4 0 0 1 4 0"/><circle cx="12" cy="19.6" r=".9" fill="currentColor" stroke="none"/>',
  server: '<rect x="3.5" y="4" width="17" height="6.4" rx="2"/><rect x="3.5" y="13.6" width="17" height="6.4" rx="2"/><path d="M7 7.2v.1M7 16.8v.1"/>',
  clock: '<circle cx="12" cy="12" r="8.6"/><path d="M12 7.4V12l3.2 1.9"/>',
  zap: '<path d="M13.2 2.5 4.6 13.8h6.3l-.9 7.7 8.6-11.3h-6.3z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m16.2 16.2 4.3 4.3"/>',
  users: '<circle cx="9" cy="8" r="3.4"/><path d="M3 20.2c0-3.2 2.7-5.2 6-5.2s6 2 6 5.2"/><path d="M16.5 5.2a3.2 3.2 0 0 1 0 6M18 15.4c2 .6 3.4 2.2 3.4 4.4"/>',
  bot: '<rect x="4" y="7.5" width="16" height="12" rx="4"/><path d="M12 3.2v4.3"/><circle cx="9" cy="13" r="1.1" fill="currentColor" stroke="none"/><circle cx="15" cy="13" r="1.1" fill="currentColor" stroke="none"/>',
  inbox: '<path d="M3.8 12.6 6.4 5.4A2.4 2.4 0 0 1 8.7 3.8h6.6a2.4 2.4 0 0 1 2.3 1.6l2.6 7.2v5.6a2.2 2.2 0 0 1-2.2 2.2H6a2.2 2.2 0 0 1-2.2-2.2z"/><path d="M3.8 12.6h4.4l1.1 2.3h5.4l1.1-2.3h4.4"/>',
  wave: '<path d="M3 12c1.8 0 1.8-4 3.6-4s1.8 8 3.6 8 1.8-8 3.6-8 1.8 8 3.6 8 1.8-4 3.6-4"/>',
  link: '<path d="M10.5 13.5a4 4 0 0 0 5.7 0l2.6-2.6a4 4 0 0 0-5.7-5.7L11.7 6.6"/><path d="M13.5 10.5a4 4 0 0 0-5.7 0l-2.6 2.6a4 4 0 0 0 5.7 5.7l1.4-1.4"/>',
  down: '<path d="M12 4.5v11M8 11.5l4 4 4-4M5 19.5h14"/>',
  up: '<path d="M12 19.5v-11M8 12.5l4-4 4 4M5 4.5h14"/>',
  share: '<path d="M12 15.5V3.8M8.4 7.2 12 3.6l3.6 3.6"/><path d="M5.5 13.5v5.2a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-5.2"/>',
  filter: '<path d="M4 6.5h16M7 12h10M10 17.5h4"/>',
  dots: '<circle cx="6" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="18" cy="12" r="1.4" fill="currentColor" stroke="none"/>',
  key: '<circle cx="8" cy="12" r="4.2"/><path d="M12.2 12H21M18 12v3.4M15.2 12v2.4"/>',
  book: '<path d="M4.5 5.2A2.2 2.2 0 0 1 6.7 3h12.8v18H6.7a2.2 2.2 0 0 1-2.2-2.2z"/><path d="M4.5 17.4h15"/>',
  camera: '<path d="M4 8h2.6L8 5.8h8L17.4 8H20a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.4" r="3.2"/>',
  video: '<rect x="3" y="6.2" width="12.4" height="11.6" rx="3"/><path d="m15.4 12 5.1-3v6z"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.6 11a6.4 6.4 0 0 0 12.8 0M12 17.6V21"/>',
  smile: '<circle cx="12" cy="12" r="8.6"/><path d="M8.5 14a4.3 4.3 0 0 0 7 0"/><circle cx="9.4" cy="10.1" r=".95" fill="currentColor" stroke="none"/><circle cx="14.6" cy="10.1" r=".95" fill="currentColor" stroke="none"/>',
  sendUp: '<path d="M12 19V5"/><path d="M6 11l6-6 6 6"/>',
  compass: '<circle cx="12" cy="12" r="8.6"/><path d="m15.2 8.8-2 4.4-4.4 2 2-4.4z"/>',
  image: '<rect x="3.6" y="4.6" width="16.8" height="14.8" rx="3"/><circle cx="8.8" cy="9.8" r="1.5"/><path d="m4.2 16.6 4.4-4.2 3.4 3.2 3.2-3 4.6 4.4"/>'
};

export function icon(name, size = 22, extra = '') {
  const p = PATHS[name] || PATHS.info;
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor"
    stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${p}</svg>`;
}

/* ── 转义 ────────────────────────────────────────────────────────────── */
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
}

/* ── 格式化 ──────────────────────────────────────────────────────────── */
const pad = (n) => String(n).padStart(2, '0');

export function fmtTime(ts) {
  const d = new Date(Number(ts) || 0);
  if (!Number(ts)) return '';
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fmtDay(ts) {
  const d = new Date(Number(ts) || 0);
  if (!Number(ts)) return '';
  const now = new Date();
  const same = d.toDateString() === now.toDateString();
  if (same) return '今天';
  const y = new Date(now.getTime() - 86400000);
  if (d.toDateString() === y.toDateString()) return '昨天';
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

export function fmtStamp(ts) {
  const d = new Date(Number(ts) || 0);
  if (!Number(ts)) return '';
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fmtAgo(ts) {
  const t = Number(ts) || 0;
  if (!t) return '';
  const diff = Date.now() - t;
  if (diff < 60000) return '刚刚';
  if (diff < 3600000) return `${Math.floor(diff / 60000)} 分钟前`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)} 小时前`;
  if (diff < 7 * 86400000) return `${Math.floor(diff / 86400000)} 天前`;
  return fmtDay(t);
}

export function fmtNum(n) {
  const v = Number(n) || 0;
  if (v >= 1e8) return `${(v / 1e8).toFixed(1)}亿`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1)}M`;
  if (v >= 1e4) return `${(v / 1e3).toFixed(v >= 1e5 ? 0 : 1)}k`;
  return String(Math.round(v));
}

export function fmtCost(n) {
  const v = Number(n) || 0;
  if (!v) return '¥0';
  if (v < 0.01) return `¥${v.toFixed(4)}`;
  if (v < 1) return `¥${v.toFixed(3)}`;
  return `¥${v.toFixed(2)}`;
}

export function fmtDur(ms) {
  const v = Math.max(0, Number(ms) || 0);
  if (v < 1000) return `${v}ms`;
  if (v < 60000) return `${(v / 1000).toFixed(1)}s`;
  const m = Math.floor(v / 60000);
  const s = Math.round((v % 60000) / 1000);
  return `${m}分${s}秒`;
}

export function fmtBytes(n) {
  const v = Number(n) || 0;
  if (v < 1024) return `${v}B`;
  if (v < 1048576) return `${(v / 1024).toFixed(1)}KB`;
  return `${(v / 1048576).toFixed(1)}MB`;
}

/** 截断长文本，保留可读的开头。 */
export function clip(s, n = 120) {
  const str = String(s ?? '').replace(/\s+/g, ' ').trim();
  return str.length > n ? `${str.slice(0, n)}…` : str;
}

/* ── Toast ───────────────────────────────────────────────────────────── */
let toastTimer = null;
export function toast(message, type = '') {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = String(message ?? '');
  el.className = `toast show ${type}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = 'toast'; }, type === 'error' ? 3200 : 2000);
}

/* ── 底部弹层 ────────────────────────────────────────────────────────── */
let sheetCloser = null;

/**
 * 打开底部弹层。
 * @param {{title?:string, desc?:string, body?:string, actions?:Array<{label:string,type?:string,value?:any}>}} opts
 * @returns {Promise<any>} 点动作时 resolve 该动作的 value；点遮罩/取消 resolve null
 */
export function sheet(opts = {}) {
  return new Promise((resolve) => {
    const wrap = document.getElementById('sheet');
    if (!wrap) { resolve(null); return; }

    const actions = opts.actions || [];
    const actionsHTML = actions.length
      ? `<div class="btn-row" style="margin-top:4px">
          ${actions.map((a, i) => `<button class="btn ${a.type === 'primary' ? 'btn-primary' : a.type === 'danger' ? 'btn-danger' : 'btn-soft'}" data-act="${i}">${esc(a.label)}</button>`).join('')}
        </div>`
      : '';

    wrap.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">
      <div class="sheet-handle"></div>
      ${opts.title ? `<div class="sheet-title">${esc(opts.title)}</div>` : ''}
      ${opts.desc ? `<div class="sheet-desc">${esc(opts.desc)}</div>` : ''}
      ${opts.body || ''}
      ${actionsHTML}
    </div>`;

    wrap.hidden = false;

    const done = (value) => {
      wrap.hidden = true;
      wrap.innerHTML = '';
      sheetCloser = null;
      document.removeEventListener('keydown', onKey);
      resolve(value);
    };
    const onKey = (e) => { if (e.key === 'Escape') done(null); };
    sheetCloser = done;
    document.addEventListener('keydown', onKey);

    wrap.onclick = (e) => {
      if (e.target === wrap) { done(null); return; }
      const btn = e.target.closest?.('[data-act]');
      if (btn) {
        const idx = Number(btn.dataset.act);
        done(actions[idx]?.value ?? actions[idx]?.label ?? null);
      }
    };

    // 让弹层里的第一个输入框自动聚焦（配对码这类场景少点一次）
    const firstInput = wrap.querySelector('input, textarea');
    if (firstInput && opts.autofocus !== false) setTimeout(() => firstInput.focus(), 120);
  });
}

export function closeSheet() { sheetCloser?.(null); }

/**
 * 带表单的弹层：点动作时**先把输入框的值读出来**再关。
 * （普通 sheet 会清空 DOM，事后再读只能拿到 null —— 这里一次性解决。）
 * @returns {Promise<{action:any, values:Object}|null>}
 */
export function formSheet(opts = {}) {
  return new Promise((resolve) => {
    const wrap = document.getElementById('sheet');
    if (!wrap) { resolve(null); return; }
    const actions = opts.actions || [];
    wrap.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">
      <div class="sheet-handle"></div>
      ${opts.title ? `<div class="sheet-title">${esc(opts.title)}</div>` : ''}
      ${opts.desc ? `<div class="sheet-desc">${esc(opts.desc)}</div>` : ''}
      ${opts.body || ''}
      <div class="btn-row" style="margin-top:4px">
        ${actions.map((a, i) => `<button class="btn ${a.type === 'primary' ? 'btn-primary' : a.type === 'danger' ? 'btn-danger' : 'btn-soft'}" data-act="${i}">${esc(a.label)}</button>`).join('')}
      </div>
    </div>`;
    wrap.hidden = false;

    const collect = () => {
      const out = {};
      wrap.querySelectorAll('input[id], textarea[id], select[id]').forEach((el) => {
        out[el.id] = el.type === 'checkbox' ? el.checked : el.value;
      });
      return out;
    };

    const done = (action) => {
      const values = action === null ? null : collect();
      wrap.hidden = true;
      wrap.innerHTML = '';
      sheetCloser = null;
      document.removeEventListener('keydown', onKey);
      resolve(action === null ? null : { action, values });
    };
    const onKey = (e) => { if (e.key === 'Escape') done(null); };
    sheetCloser = () => done(null);
    document.addEventListener('keydown', onKey);

    wrap.onclick = (e) => {
      if (e.target === wrap) { done(null); return; }
      const btn = e.target.closest?.('[data-act]');
      if (btn) done(actions[Number(btn.dataset.act)]?.value ?? null);
    };

    const first = wrap.querySelector('input, textarea');
    if (first) setTimeout(() => first.focus(), 120);
  });
}

/** 二次确认。 */
export async function confirmSheet(title, desc, okText = '确定', danger = false) {
  const r = await sheet({
    title, desc,
    actions: [
      { label: '取消', value: false },
      { label: okText, type: danger ? 'danger' : 'primary', value: true }
    ]
  });
  return r === true;
}

/* ── 其它 ────────────────────────────────────────────────────────────── */
export function haptic() {
  try { navigator.vibrate?.(8); } catch { /* iOS 不支持，忽略 */ }
}

/** 重新渲染当前页面（视图内部改完数据后刷新用，避免循环 import app.js）。 */
export function reloadView() {
  window.dispatchEvent(new Event('qqa:reload'));
}

/**
 * 防抖版重画：SSE 里同一秒可能连着来好几条 chat-update，
 * 每来一条就整页重画一次会明显卡顿、还会打断正在进行的点击。
 */
let reloadTimer = null;
export function reloadViewSoon(delay = 400) {
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(() => { reloadTimer = null; reloadView(); }, delay);
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(String(text));
    toast('已复制', 'success');
    return true;
  } catch {
    // 非 HTTPS 下 clipboard 不可用：退回到老办法
    try {
      const ta = document.createElement('textarea');
      ta.value = String(text);
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      toast('已复制', 'success');
      return true;
    } catch { toast('复制失败', 'error'); return false; }
  }
}

/** 会话显示名：群用群名，私聊优先认"主人"。 */
export function chatName(key, metaName = '', ownerQQ = '') {
  const k = String(key || '');
  const m = /^(group|private):(\d+)$/.exec(k);
  if (!m) return metaName || k || '—';
  if (m[1] === 'group') return metaName || `群 ${m[2]}`;
  if (ownerQQ && m[2] === String(ownerQQ)) return '主人';
  return metaName || `私聊 ${m[2]}`;
}

/** 状态 → 展示用色/文案。 */
export function sessionStatus(s) {
  const map = {
    running: { cls: 'run', text: '运行中' },
    waiting: { cls: 'run', text: '等待' },
    done: { cls: 'ok', text: '完成' },
    ok: { cls: 'ok', text: '完成' },
    noreply: { cls: '', text: '没说话' },
    discarded: { cls: '', text: '已丢弃' },
    aborted: { cls: '', text: '已中止' },
    error: { cls: 'err', text: '失败' },
    deleted: { cls: '', text: '已删除' }
  };
  return map[String(s || '')] || { cls: '', text: String(s || '—') };
}
