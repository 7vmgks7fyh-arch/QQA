// plugins/group-timeline/share/util.js
// ─────────────────────────────────────────────────────────────────────────────
// 对外分享的**纯工具与纯渲染**（无副作用、无内部依赖）。
//
// 这个模块刻意不 import 任何同目录模块：share/site.js（服务）与 index.js（插件主体）
// 都依赖它。以前把工具函数和 HTTP 服务塞在一个文件里，结果 site.js ↔ page.js 互相
// import 形成环，改一处要顺着两条路径推理；拆开后依赖是单向的：
//
//     util.js  ←  site.js  ←  index.js
//         ↑          ↑
//         └──  index.js
//
// 内容：
//   · 密钥生成/校验（capability URL 的凭据）
//   · 站内相对链接 → 带密钥的绝对路径
//   · HTML 转义
//   · 公网分享首页渲染（只列被分享的群）
// ─────────────────────────────────────────────────────────────────────────────

/** 密钥：24 位十六进制 = 96 位随机，足够抗在线猜测，又能塞进聊天框。 */
export function newToken() {
  const bytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(bytes);   // Node 18+ 全局 crypto
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function isValidToken(t) {
  return /^[a-f0-9]{16,64}$/.test(String(t || ''));
}

/**
 * 把「站内相对链接」改成带密钥的绝对路径。
 *
 * 幂等：已经是 /g/<token>/ 前缀的不会再叠加（历史上叠加过一次，
 * 变成 /g/tok/g/tok/index.html，页面直接打不开）。
 */
export function toTokenPaths(html, token) {
  return String(html)
    .replace(/\/g\/[a-f0-9]{16,64}\//g, '/')                 // 先去掉已有的密钥前缀
    .replace(/([\w.-]+\.html)/g, (m) => `/g/${token}/${m}`);
}

export function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

const PALETTE = {
  bgTop: '#1b2a3d', bgBottom: '#121d2b', panel: '#22344a', line: '#2c405a',
  ink: '#eaf1f9', ink2: '#c3d2e3', muted: '#8ea5bd', cream: '#f4d58d', accent: '#6fb1ff', orange: '#f08a3c'
};

function p2(n) { return String(n).padStart(2, '0'); }
function fmtTime(ts) {
  const d = new Date(Number(ts) || Date.now());
  return `${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}

/**
 * 公网分享首页：**只列被分享的群**。
 *
 * 为什么不复用站内那份 index.html：它列出所有群，放到公网上等于
 * "拿到 A 群密钥的人能顺着导航看到 B 群"。这里每个群只链到自己的密钥。
 */
export function renderPublicHome({ title = '群聊时间线', subtitle = '', cards = [], host = '' }) {
  const cardHtml = cards.map((c) => `
    <a class="card" href="/g/${escapeHtml(c.token)}/">
      <div class="row">
        <div class="name">${escapeHtml(c.label || c.chatKey)}</div>
        <div class="arrow">打开 →</div>
      </div>
      <div class="meta">${c.periods} 期 · 最后更新 ${escapeHtml(fmtTime(c.updatedAt))}${c.people ? ` · ${c.people} 位群友` : ''}</div>
      ${c.short ? `<div class="short">${escapeHtml(c.short)}</div>` : ''}
      <div class="key">访问密钥 ${escapeHtml(String(c.token).slice(0, 8))}…（分享整个链接即可，密钥不用单独发）</div>
    </a>`).join('');

  return `<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<meta name="robots" content="noindex, nofollow" />
<title>${escapeHtml(title)}</title>
<style>
  :root{--bg-top:${PALETTE.bgTop};--bg-bottom:${PALETTE.bgBottom};--panel:${PALETTE.panel};
    --line:${PALETTE.line};--ink:${PALETTE.ink};--ink2:${PALETTE.ink2};--muted:${PALETTE.muted};
    --cream:${PALETTE.cream};--accent:${PALETTE.accent}}
  *{box-sizing:border-box}
  body{margin:0;min-height:100vh;color:var(--ink);background:
    radial-gradient(760px 380px at 12% 0%, rgba(111,177,255,.16), transparent 66%),
    linear-gradient(180deg,var(--bg-top),var(--bg-bottom));
    font:16px/1.65 "Microsoft YaHei","PingFang SC","Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}
  .wrap{max-width:880px;margin:0 auto;padding:56px 22px 64px}
  .brand{display:flex;align-items:center;gap:10px;font-size:14px;color:var(--muted);letter-spacing:.06em}
  .brand i{width:10px;height:10px;border-radius:50%;background:linear-gradient(140deg,var(--accent),#5fd6a8);
    box-shadow:0 0 0 4px rgba(111,177,255,.14)}
  h1{margin:14px 0 6px;font-size:38px;letter-spacing:-.02em}
  .sub{color:var(--muted);font-size:15px}
  .list{margin-top:28px;display:flex;flex-direction:column;gap:14px}
  .card{display:block;text-decoration:none;color:inherit;background:linear-gradient(180deg, rgba(35,53,75,.95), rgba(29,45,64,.92));
    border:1px solid var(--line);border-radius:18px;padding:18px 20px;transition:border-color .15s, transform .15s}
  .card:hover{border-color:var(--accent);transform:translateY(-1px)}
  .row{display:flex;align-items:baseline;justify-content:space-between;gap:12px}
  .name{font-size:21px;font-weight:750}
  .arrow{color:var(--accent);font-size:14px;white-space:nowrap}
  .meta{margin-top:4px;color:var(--muted);font-size:13.5px}
  .short{margin-top:10px;color:var(--ink2);font-size:15.5px}
  .key{margin-top:10px;color:var(--muted);font-size:12.5px;font-variant-numeric:tabular-nums}
  .empty{margin-top:28px;padding:22px;border:1px dashed var(--line);border-radius:18px;color:var(--muted)}
  .foot{margin-top:34px;color:var(--muted);font-size:12.5px;border-top:1px solid var(--line);padding-top:14px}
  .foot b{color:var(--ink2);font-weight:600}
</style>
</head>
<body><div class="wrap">
  <div class="brand"><i></i>QQ Agent · 群时间线 · 对外分享</div>
  <h1>${escapeHtml(title)}</h1>
  <div class="sub">${escapeHtml(subtitle || '下面每个群一条独立链接，密钥就藏在链接里，谁拿到谁能看。')}</div>
  <div class="list">
    ${cardHtml || '<div class="empty">这台机器还没有对外分享任何群。请在 QQ Agent 的「插件 → 群时间线 → 设置」里打开「对外分享」。</div>'}
  </div>
  <div class="foot">
    由 <b>QQ Agent 插件 group-timeline</b> 生成 · 内容来自群聊总结，只读且不含账号信息
    ${host ? ` · <b>${escapeHtml(host)}</b>` : ''}
  </div>
</div></body></html>`;
}
