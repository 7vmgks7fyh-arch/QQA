// plugins/group-timeline/share/site.js
// ─────────────────────────────────────────────────────────────────────────────
// 插件**自己的**对外分享服务（隧道指向它，不经过宿主应用的 HTTP 服务）。
//
// 为什么不用宿主服务转发：宿主进程里那份旧服务实现会因为 Node 的 ESM
// 模块缓存停在旧版实现，我改的路由分支永远不会生效 —— 表现为"公网页带出了别的群"。
// 自己起一个只读小服务，路由规则完全由插件掌握，改了就生效，也不必改动宿主代码。
//
// 路由：
//   /                        分享首页（只列被分享的群，每条带自己的密钥链接）
//   /g/<密钥>/               该群的公网版页面（数据里只有它自己）
//   /g/<密钥>/data.json      该群的数据（只含它自己）
//   /g/<密钥>/shots/<文件>   该群的长图
//   /g/<密钥>/<其它>.html    一律 404（含别的群的文件名 —— 防止横向串门）
//
// 安全：只监听回环；密钥即权限；响应带 CSP 与 noindex；不暴露服务器上的任意文件。
// ─────────────────────────────────────────────────────────────────────────────
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { toTokenPaths, isValidToken, escapeHtml } from './util.js';

const KIND_LABEL = { html: 'text/html; charset=utf-8', json: 'application/json; charset=utf-8', png: 'image/png', other: 'application/octet-stream' };

function send(res, code, body, type = KIND_LABEL.html) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'utf8');
  res.writeHead(code, {
    'content-type': type,
    'content-length': buf.length,
    'cache-control': 'no-store',
    'content-security-policy': "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'; form-action 'none'",
    'referrer-policy': 'no-referrer',
    'x-content-type-options': 'nosniff',
    'x-robots-tag': 'noindex, nofollow, noarchive'
  });
  res.end(buf);
}

function notFound(res, why) {
  send(res, 404, `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>链接无效</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#121d2b;color:#eaf1f9;
font:16px/1.7 "Microsoft YaHei","PingFang SC",sans-serif;text-align:center;padding:24px}.box{max-width:440px}
h2{margin:0 0 8px}p{color:#8ea5bd}</style></head>
<body><div class="box"><h2>这个分享链接打不开</h2>
<p>${escapeHtml(why || '密钥不对，或者已经被重置了')}</p>
<p>如果你收到的是别人发来的链接，请让对方在 QQ Agent 的「群时间线」插件里重新生成。</p>
</div></body></html>`);
}

/**
 * 创建对外分享服务。
 * @param {object} o
 * @param {() => object} o.getState  返回 { enabled, title, subtitle, host, groups: { chatKey: {token,file,dir,...} } }
 * @param {() => string} o.siteDir   站点目录（site/，公网版页面在 site/public/ 下）
 * @param {() => string} o.longDir   长图目录（longshots/）
 * @param {(m:string)=>void} [o.log]
 */
export function createShareSite({ getState, siteDir, longDir, log = () => {} }) {
  const tokenMap = () => {
    const st = getState() || {};
    const map = new Map();
    for (const [chatKey, info] of Object.entries(st.groups || {})) {
      if (info && isValidToken(info.token)) map.set(info.token, { chatKey, ...info });
    }
    return map;
  };

  const server = http.createServer((req, res) => {
    let pathname = '/';
    try {
      pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    } catch {
      return notFound(res, '地址格式不对');
    }
    const st = getState() || {};
    if (st.enabled === false) return notFound(res, '这台机器上的对外分享已经关闭');

    // ── 分享首页 ─────────────────────────────────────────────────────────
    if (pathname === '/' || pathname === '/index.html') {
      const file = path.join(siteDir(), 'public', 'index.html');
      let html = '';
      try { html = fs.readFileSync(file, 'utf8'); } catch { /* 还没生成 */ }
      if (!html) return notFound(res, '分享页还没生成出来，稍后再试');
      return send(res, 200, html);
    }

    // ── /g/<密钥>/... ────────────────────────────────────────────────────
    const m = /^\/g\/([a-f0-9]{16,64})\/?(.*)$/.exec(pathname);
    if (!m) return notFound(res, '地址里没有带分享密钥');
    const token = m[1];
    const rest = m[2] || '';
    const info = tokenMap().get(token);
    if (!info) return notFound(res);

    const pubDir = path.join(siteDir(), 'public');
    if (rest === '' || rest === 'index.html') {
      const f = path.join(pubDir, `${token}.html`);
      let html = '';
      try { html = fs.readFileSync(f, 'utf8'); } catch { /* 回落 */ }
      if (!html) {
        try { html = fs.readFileSync(path.join(siteDir(), 'index.html'), 'utf8'); } catch { /* 也没有 */ }
      }
      if (!html) return notFound(res, '这个群的分享页还没生成');
      return send(res, 200, toTokenPaths(html, token));
    }
    if (rest === 'data.json') {
      const f = path.join(pubDir, `${token}.json`);
      let body = '';
      try { body = fs.readFileSync(f, 'utf8'); } catch { /* 回落 */ }
      if (!body) {
        // 兜底：从全量数据里只挑这一个群（绝不下发别的群）
        try {
          const all = JSON.parse(fs.readFileSync(path.join(siteDir(), 'data.json'), 'utf8'));
          const one = (all.groups || []).find((g) => g.chatKey === info.chatKey);
          body = JSON.stringify({ title: all.title, updatedAt: all.updatedAt, groups: one ? [one] : [] });
        } catch { return notFound(res, '数据还没生成'); }
      }
      return send(res, 200, body, KIND_LABEL.json);
    }
    // 只有本群自己的子页才放行（旧密钥文件已由新版页面替代，但仍兼容）
    const groupFile = String(info.file || '').replace(/^.*[\\/]/, '');
    if (rest === groupFile) {
      let html = '';
      try { html = fs.readFileSync(path.join(siteDir(), groupFile), 'utf8'); } catch { /* 忽略 */ }
      if (!html) return notFound(res, '这个群的页面还没生成');
      return send(res, 200, toTokenPaths(html, token));
    }
    if (/^[\w.-]+\.html$/i.test(rest)) {
      return notFound(res, '这个链接只对当前群开放；换群请回到分享首页');
    }
    if (rest.startsWith('shots/')) {
      const name = rest.slice('shots/'.length);
      if (!/^[\w.-]+\.png$/i.test(name)) return notFound(res, '只允许访问长图文件');
      if (!info.dir) return notFound(res, '这个群还没有长图');
      const root = path.resolve(longDir(), String(info.dir));
      const abs = path.resolve(root, name);
      if (!abs.startsWith(root + path.sep)) return notFound(res, '路径非法');
      let buf = null;
      try { buf = fs.readFileSync(abs); } catch { /* 忽略 */ }
      if (!buf) return notFound(res, '长图不存在');
      return send(res, 200, buf, KIND_LABEL.png);
    }
    return notFound(res, '这个地址不在分享范围内');
  });

  let port = 0;
  const sockets = new Set();
  server.on('connection', (s) => {
    sockets.add(s);
    s.on('close', () => sockets.delete(s));
  });

  return {
    get port() { return port; },
    listen() {
      if (port) return Promise.resolve(port);
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        // 只监听回环：公网入口只能走隧道
        server.listen(0, '127.0.0.1', () => {
          port = server.address().port;
          log(`对外分享服务（插件自带）已启动：http://127.0.0.1:${port}`);
          resolve(port);
        });
      });
    },
    close() {
      for (const s of sockets) { try { s.destroy(); } catch { /* 忽略 */ } }
      sockets.clear();
      try { server.close(); } catch { /* 忽略 */ }
      port = 0;
    }
  };
}
