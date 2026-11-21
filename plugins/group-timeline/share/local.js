// plugins/group-timeline/share/local.js
// ─────────────────────────────────────────────────────────────────────────────
// 插件自带的**本地**网站服务（只读、只监听回环）。
//
// 为什么需要它：控制台里点链接时，Electron 会把 `http://…` 交给系统默认浏览器打开
// （main.js 的 setWindowOpenHandler），而 `file://` 会被导航守卫拦掉。
// 所以要让用户"点一下就打开时间线网站"，就必须有一个 http 地址 —— 就是这个服务。
//
// 提供什么：
//   /                 时间线网站首页（列表 + 每个群 + 对外分享链接）
//   /site/...         site 目录下的静态文件（index/home/子页/data.json）
//   /longshots/...    长图（在网页里直接预览）
//   /open/site        302 → /site/home.html（给"打开网站"按钮用）
//
// 安全：只绑 127.0.0.1、只读、只放行允许的后缀、路径规范化后必须仍在允许目录内。
// ─────────────────────────────────────────────────────────────────────────────
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8'
};
const ALLOW_EXT = new Set(Object.keys(MIME));

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/**
 * 创建本地网站服务。
 * @param {object} o
 * @param {() => string} o.siteDir
 * @param {() => string} o.longDir
 * @param {() => object} o.getInfo  返回 { title, groups:[{label,chatKey,shareUrl,periods}], publicUrl, updatedAt }
 * @param {(m:string)=>void} [o.log]
 */
export function createLocalSite({ siteDir, longDir, getInfo, log = () => {} }) {
  const server = http.createServer((req, res) => {
    let pathname = '/';
    try {
      pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    } catch {
      res.writeHead(400).end('bad url');
      return;
    }

    // 静态文件：/site/** 与 /longshots/**
    const staticMatch = /^\/(site|longshots)\/(.+)$/.exec(pathname);
    if (staticMatch) {
      const roots = { site: siteDir(), longshots: longDir() };
      const root = path.resolve(roots[staticMatch[1]]);
      const abs = path.resolve(root, staticMatch[2]);
      if (!abs.startsWith(root + path.sep)) { res.writeHead(404).end('not found'); return; }
      const ext = path.extname(abs).toLowerCase();
      if (!ALLOW_EXT.has(ext)) { res.writeHead(403).end('forbidden'); return; }
      let buf = null;
      try { buf = fs.readFileSync(abs); } catch { /* 下面 404 */ }
      if (!buf) { res.writeHead(404).end('not found'); return; }
      res.writeHead(200, {
        'content-type': MIME[ext] || 'application/octet-stream',
        'content-length': buf.length,
        // 本地开发用，永远取最新
        'cache-control': 'no-store'
      });
      res.end(buf);
      return;
    }

    // 便捷跳转
    if (pathname === '/open/site' || pathname === '/site' || pathname === '/site/') {
      res.writeHead(302, { location: '/site/home.html' });
      res.end();
      return;
    }
    // 机器可读的分享状态：面板/脚本想知道"当前公网地址是多少"
    if (pathname === '/api/share') {
      const info = getInfo() || {};
      const body = JSON.stringify({
        publicUrl: String(info.publicUrl || ''),
        groups: (info.groups || []).map((g) => ({ label: g.label, chatKey: g.chatKey, shareUrl: g.shareUrl || '' }))
      }, null, 2);
      res.writeHead(200, { 'content-type': MIME['.json'], 'cache-control': 'no-store' });
      res.end(body);
      return;
    }
    if (pathname === '/site/home.html') {
      const f = path.join(siteDir(), 'home.html');
      let buf = null;
      try { buf = fs.readFileSync(f); } catch { /* 404 */ }
      if (!buf) { res.writeHead(404).end('网站还没生成'); return; }
      res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-store' });
      res.end(buf);
      return;
    }

    // 首页：入口面板（网站 / 长图 / 对外分享）
    if (pathname === '/' || pathname === '/index.html') {      const info = getInfo() || {};
      const groups = Array.isArray(info.groups) ? info.groups : [];
      const shots = (() => {
        try {
          const base = longDir();
          const out = [];
          for (const dir of fs.readdirSync(base)) {
            const full = path.join(base, dir);
            let st = null;
            try { st = fs.statSync(full); } catch { continue; }
            if (!st.isDirectory()) continue;
            for (const f of fs.readdirSync(full)) {
              if (!f.endsWith('.png')) continue;
              const s = fs.statSync(path.join(full, f));
              out.push({ dir, file: f, at: s.mtimeMs, kb: Math.round(s.size / 1024) });
            }
          }
          return out.sort((a, b) => b.at - a.at).slice(0, 24);
        } catch { return []; }
      })();

      const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(info.title || '群聊时间线')} · 本地</title>
<style>
 :root{color-scheme:light dark}
 body{margin:0;background:#121d2b;color:#eaf1f9;font:15px/1.7 "Microsoft YaHei","PingFang SC","Segoe UI",sans-serif}
 .wrap{max-width:900px;margin:0 auto;padding:40px 22px 60px}
 h1{margin:0 0 6px;font-size:28px}
 .sub{color:#8ea5bd;font-size:14px}
 .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:14px;margin-top:24px}
 .card{background:linear-gradient(180deg,#23354b,#1d2d40);border:1px solid #2c405a;border-radius:16px;padding:16px 18px}
 .card h3{margin:0 0 8px;font-size:16px}
 .card p{margin:0 0 12px;color:#8ea5bd;font-size:13px}
 a.btn{display:inline-block;background:#6fb1ff;color:#0b0d12;font-weight:700;text-decoration:none;
   border-radius:999px;padding:7px 16px;font-size:14px;border:0;cursor:pointer}
 a.btn.ghost{background:transparent;color:#6fb1ff;border:1px solid #3a5273}
 button.btn{font:inherit;cursor:pointer}
 /* 公网地址条：临时域名每次重启都会换，所以放在最显眼的位置 + 一键复制 */
 .sharebar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:22px;padding:14px 16px;
   background:linear-gradient(90deg,rgba(111,177,255,.16),rgba(111,177,255,.03));
   border:1px solid #2c405a;border-left:3px solid #6fb1ff;border-radius:14px}
 .sharebar .lab{font-size:13px;font-weight:700;color:#cfe4ff;white-space:nowrap}
 .sharebar .url{font:13px/1.6 ui-monospace,Consolas,monospace;color:#eaf1f9;background:#182635;
   border:1px solid #2c405a;border-radius:8px;padding:5px 10px;max-width:100%;overflow:hidden;
   text-overflow:ellipsis;white-space:nowrap;flex:1 1 320px;min-width:0}
 .sharebar .hint2{font-size:12.5px;color:#8ea5bd;width:100%}
 .key{font:12px/1.6 ui-monospace,Consolas,monospace;color:#c3d2e3;background:#182635;border:1px solid #2c405a;
   border-radius:8px;padding:4px 8px;display:inline-block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
 .shots{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;margin-top:12px}
 .shot{display:block;border:1px solid #2c405a;border-radius:10px;overflow:hidden;background:#182635}
 .shot img{display:block;width:100%;height:110px;object-fit:cover}
 .shot span{display:block;padding:6px 8px;font-size:12px;color:#8ea5bd}
 .foot{margin-top:30px;color:#8ea5bd;font-size:12.5px;border-top:1px solid #2c405a;padding-top:14px}
</style></head><body><div class="wrap">
 <h1>${esc(info.title || '群聊时间线')}</h1>
 <div class="sub">这是插件在这台电脑上开的本地只读页面（只有本机能访问）</div>

 ${info.publicUrl ? `
 <div class="sharebar">
   <span class="lab">公网地址</span>
   <code class="url" id="pubUrl">${esc(info.publicUrl)}</code>
   <button class="btn" data-copy="${esc(info.publicUrl)}">复制</button>
   <a class="btn ghost" href="${esc(info.publicUrl)}" target="_blank" rel="noopener">打开</a>
   <span class="hint2">每个群的独立链接在下面各群卡片里。临时域名每次重启会换，所以页面上的这一份永远是最新的。</span>
 </div>` : `
 <div class="sharebar">
   <span class="lab">公网地址</span>
   <span class="hint2" style="width:auto">未开启对外分享（在插件设置 →「更多设置」里打开「对外分享」并点「立即启动/刷新」）</span>
 </div>`}

 <div class="grid">
   <div class="card">
     <h3>时间线网站</h3>
     <p>首页总览 + 每个群一个子页（曲线、总结、话题分段、搜索、回到顶部）</p>
     <a class="btn" href="/site/home.html">打开网站</a>
   </div>
   ${groups.map((g) => `
   <div class="card">
     <h3>${esc(g.label || g.chatKey)}</h3>
     <p>${g.periods || 0} 期${g.shareUrl ? ' · 已对外分享' : ' · 未对外分享'}</p>
     <a class="btn ghost" href="/site/${esc(g.file || 'index.html')}">看这个群</a>
     ${g.shareUrl ? `<div style="margin-top:10px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">
       <code class="key" style="flex:1 1 200px;min-width:0">${esc(g.shareUrl)}</code>
       <button class="btn ghost" data-copy="${esc(g.shareUrl)}" style="padding:4px 12px;font-size:13px">复制</button>
       <a class="btn ghost" href="${esc(g.shareUrl)}" target="_blank" rel="noopener" style="padding:4px 12px;font-size:13px">打开</a>
     </div>` : ''}
   </div>`).join('')}
 </div>

 ${shots.length ? `<h3 style="margin:28px 0 0">最近长图</h3>
 <div class="shots">${shots.map((s) => `<a class="shot" href="/longshots/${esc(s.dir)}/${esc(s.file)}" target="_blank" rel="noopener">
   <img src="/longshots/${esc(s.dir)}/${esc(s.file)}" alt="" loading="lazy"><span>${esc(s.file)} · ${s.kb}KB</span></a>`).join('')}</div>` : ''}

 <div class="foot">
   对外分享入口：${info.publicUrl ? `<a href="${esc(info.publicUrl)}" target="_blank" rel="noopener">${esc(info.publicUrl)}</a>` : '未开启'}
   <br>生成时间：${esc(new Date(Number(info.updatedAt) || Date.now()).toLocaleString('zh-CN'))}
 </div>
</div>
<script>
// 复制按钮：http 页面里 navigator.clipboard 可能不可用，退回 execCommand
document.addEventListener('click', function (ev) {
  var btn = ev.target.closest ? ev.target.closest('[data-copy]') : null;
  if (!btn) return;
  var text = btn.getAttribute('data-copy') || '';
  if (!text) return;
  var done = function (ok) {
    var old = btn.textContent;
    btn.textContent = ok ? '已复制' : '复制失败';
    setTimeout(function () { btn.textContent = old; }, 1200);
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(function () { done(true); }, function () { fallback(); });
  } else fallback();
  function fallback() {
    try {
      var ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); document.execCommand('copy');
      document.body.removeChild(ta); done(true);
    } catch (e) { done(false); }
  }
});
</script>
</body></html>`;
      res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-store' });
      res.end(html);
      return;
    }

    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('not found');
  });

  let port = 0;
  const sockets = new Set();
  server.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });

  return {
    get port() { return port; },
    /** 打开网站用的地址（本地入口面板）。 */
    get url() { return port ? `http://127.0.0.1:${port}/` : ''; },
    get siteUrl() { return port ? `http://127.0.0.1:${port}/site/home.html` : ''; },
    listen() {
      if (port) return Promise.resolve(port);
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => {
          port = server.address().port;
          log(`本地网站已就绪：http://127.0.0.1:${port}/`);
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
