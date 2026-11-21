// plugins/group-timeline/template.js
// ─────────────────────────────────────────────────────────────────────────────
// 时间线网站的「渲染层」：CSS（SITE_CSS）+ 浏览器端脚本（SITE_CLIENT）+ 页面壳。
//
// 为什么单独拆一个文件出来：
//   · 站点产物（site/*.html）是**自包含**的（CSS/JS/数据全部内联），所以模板
//     必须与 index.js 的调度逻辑分开，否则没法离线渲染、没法单测；
//   · 拆开后 index.js 只负责“什么时候生成”，本文件负责“生成成什么样”。
//
// v3 变更（2026-09）：
//   · 回到顶部按钮（滚动进度环 + 键盘 T）
//   · 顶部阅读进度条
//   · 美术重做：双主题色、统计卡、卡片信息层级、曲线渐变与入场动画
//   · 三态空状态：没数据 / 有存档没总结 / 没可读存档 —— 都给出下一步怎么做
//   · 无障碍：焦点可见、aria 标签、prefers-reduced-motion、打印样式
//
// 硬约束：本文件不 import 任何东西（纯字符串与纯函数），可被独立加载与测试。
// ─────────────────────────────────────────────────────────────────────────────

export const PLUGIN_ID = 'group-timeline';
export const SITE_VERSION = '1.0.4';
export const DATA_SCHEMA = 'qq-agent.group-timeline/3';

// ── 工具（构建期用，与浏览器端同名函数各一份，逻辑保持一致）──────────────
export function escHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// ── 站点样式 ────────────────────────────────────────────────────────────────
export const SITE_CSS = String.raw`
/* group-timeline 站点样式 v3 · 双主题 · 自包含 */
:root{
  color-scheme:light dark;
  --bg:#f3f5f9;
  --bg-grad:radial-gradient(1200px 520px at 12% -8%,rgba(47,111,235,.10),transparent 62%),
            radial-gradient(900px 420px at 100% 0%,rgba(16,185,129,.08),transparent 58%);
  --panel:#fff;
  --panel-2:#fbfcfe;
  --ink:#131720;
  --ink-2:#3d4657;
  --muted:#6b7688;
  --line:#e4e8f0;
  --line-2:#eef1f7;
  --accent:#2f6feb;
  --accent-2:#5b8dff;
  --accent-ink:#fff;
  --accent-soft:rgba(47,111,235,.10);
  --accent-line:rgba(47,111,235,.32);
  --good:#0f9b6c;
  --good-soft:rgba(15,155,108,.14);
  --warn:#d97706;
  --shadow-1:0 1px 2px rgba(16,24,40,.05);
  --shadow-2:0 1px 2px rgba(16,24,40,.05),0 10px 28px -12px rgba(16,24,40,.18);
  --shadow-3:0 2px 6px rgba(16,24,40,.07),0 22px 48px -20px rgba(16,24,40,.30);
  --r-lg:16px; --r-md:12px; --r-sm:9px;
  --topbar-h:60px;
}
@media (prefers-color-scheme:dark){
  :root{
    --bg:#0b0d12;
    --bg-grad:radial-gradient(1200px 520px at 12% -8%,rgba(110,160,255,.14),transparent 62%),
              radial-gradient(900px 420px at 100% 0%,rgba(95,224,176,.08),transparent 58%);
    --panel:#141922; --panel-2:#171d27;
    --ink:#e8ecf4; --ink-2:#c2cad9; --muted:#8e9aad;
    --line:#252c38; --line-2:#1e242f;
    --accent:#6ea0ff; --accent-2:#8fb8ff; --accent-ink:#0b0d12;
    --accent-soft:rgba(110,160,255,.15);
    --accent-line:rgba(110,160,255,.36);
    --good:#4fd7a5; --good-soft:rgba(79,215,165,.16);
    --warn:#f0b357;
    --shadow-1:0 1px 2px rgba(0,0,0,.4);
    --shadow-2:0 1px 2px rgba(0,0,0,.45),0 12px 30px -14px rgba(0,0,0,.7);
    --shadow-3:0 2px 8px rgba(0,0,0,.5),0 24px 52px -22px rgba(0,0,0,.85);
  }
}

*,*::before,*::after{box-sizing:border-box}
html{scroll-behavior:smooth}
body{
  margin:0;background:var(--bg);background-image:var(--bg-grad);background-attachment:fixed;
  color:var(--ink);font:15px/1.62 -apple-system,BlinkMacSystemFont,"Segoe UI Variable Text","Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;
  -webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility;
}
body.locked{overflow:hidden}
a{color:var(--accent);text-decoration:none;text-underline-offset:3px}
a:hover{text-decoration:underline}
h1,h2,h3,h4{line-height:1.3;letter-spacing:-.01em}
::selection{background:var(--accent-soft);color:var(--ink)}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px;border-radius:6px}
.num{font-variant-numeric:tabular-nums}

/* ── 对外分享提示条（只在公网页出现）── */
.sharebar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:8px 18px;font-size:12.5px;color:var(--muted);
  background:color-mix(in srgb,var(--accent-soft) 70%,var(--panel));border-bottom:1px solid var(--line)}
.sharebar .sharebar-tag{font-size:11.5px;font-weight:700;color:var(--accent-ink);background:var(--accent);
  border-radius:999px;padding:2px 10px;white-space:nowrap}
.sharebar a{margin-left:auto;white-space:nowrap}

/* ── 阅读进度条 ── */
.progress{position:fixed;top:0;left:0;right:0;height:2px;z-index:60;background:transparent;pointer-events:none}
.progress i{display:block;height:100%;width:0;
  background:linear-gradient(90deg,var(--accent),var(--good));
  box-shadow:0 0 10px var(--accent-line);transition:width .08s linear}

/* ── 顶栏 ── */
.topbar{position:sticky;top:0;z-index:40;display:flex;flex-wrap:wrap;gap:9px 16px;align-items:center;
  padding:9px 18px;background:color-mix(in srgb,var(--panel) 84%,transparent);
  -webkit-backdrop-filter:saturate(1.6) blur(14px);backdrop-filter:saturate(1.6) blur(14px);
  border-bottom:1px solid var(--line)}
.brand{display:inline-flex;align-items:center;gap:8px;font-weight:750;font-size:15.5px;white-space:nowrap;color:var(--ink)}
.brand:hover{text-decoration:none;color:var(--accent)}
.brand .logo{width:22px;height:22px;flex:none;border-radius:7px;
  background:linear-gradient(140deg,var(--accent),var(--good));
  box-shadow:0 2px 8px -2px var(--accent-line);
  display:grid;place-items:center;color:#fff;font-size:12px;font-weight:800}
.groupnav{display:flex;gap:6px;flex-wrap:wrap;min-width:0;flex:1 1 240px}
.groupnav .lab{font-size:12px;color:var(--muted);align-self:center;white-space:nowrap}
.groupnav a{font-size:12.5px;padding:5px 11px;border:1px solid var(--line);border-radius:999px;
  color:var(--ink-2);background:var(--panel);white-space:nowrap;transition:all .15s}
.groupnav a:hover{border-color:var(--accent);color:var(--accent);text-decoration:none;transform:translateY(-1px)}
.groupnav a.on{background:var(--accent);border-color:var(--accent);color:var(--accent-ink);font-weight:600}
.tools{display:flex;gap:8px;align-items:center;margin-left:auto;flex-wrap:wrap}
.tools .lab{font-size:12px;color:var(--muted);white-space:nowrap}
.tools input{font:inherit;font-size:13px;padding:6px 10px;border:1px solid var(--line);border-radius:9px;
  background:var(--panel);color:var(--ink);transition:border-color .15s,box-shadow .15s}
.tools input:focus{outline:none;border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-soft)}
.tools input[type=search]{width:min(260px,42vw)}
#qInfo{font-size:12px;color:var(--muted);min-width:56px}
.btn-ghost{font:inherit;font-size:12.5px;padding:6px 11px;border:1px solid var(--line);border-radius:9px;
  background:var(--panel);color:var(--ink-2);cursor:pointer;transition:all .15s}
.btn-ghost:hover{border-color:var(--accent);color:var(--accent)}
.kbd{display:inline-block;padding:1px 6px;border:1px solid var(--line);border-bottom-width:2px;border-radius:5px;
  font:600 11px/1.6 ui-monospace,SFMono-Regular,Consolas,monospace;color:var(--muted);background:var(--panel-2)}

/* ── 日期条 ── */
.datechips{display:flex;gap:6px;overflow-x:auto;padding:10px 18px 0;scrollbar-width:thin;
  -webkit-mask-image:linear-gradient(90deg,transparent 0,#000 14px,#000 calc(100% - 14px),transparent 100%);
  mask-image:linear-gradient(90deg,transparent 0,#000 14px,#000 calc(100% - 14px),transparent 100%)}
.datechips::-webkit-scrollbar{height:6px}
.datechips::-webkit-scrollbar-thumb{background:var(--line);border-radius:3px}
.datechips button{font:inherit;font-size:12px;padding:4px 11px;border:1px solid var(--line);border-radius:999px;
  background:var(--panel);color:var(--muted);cursor:pointer;white-space:nowrap;transition:all .15s}
.datechips button:hover{border-color:var(--accent);color:var(--accent);transform:translateY(-1px)}
.datechips button.on{background:var(--accent);border-color:var(--accent);color:var(--accent-ink);font-weight:600}

/* ── 布局 ── */
main{max-width:1200px;margin:0 auto;padding:16px 18px 84px}
.hero{padding:12px 2px 2px}
.hero h1{margin:0 0 6px;font-size:clamp(21px,2.4vw,27px);font-weight:760}
.hero .sub{margin:0;color:var(--muted);font-size:13px}
.hero .sub b{color:var(--ink-2);font-weight:650}
.stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:16px 0 4px}
@media (max-width:820px){.stats{grid-template-columns:repeat(2,minmax(0,1fr))}}
.stat{position:relative;overflow:hidden;background:var(--panel);border:1px solid var(--line);
  border-radius:var(--r-md);padding:11px 13px;box-shadow:var(--shadow-1)}
.stat::after{content:"";position:absolute;inset:0 auto 0 0;width:3px;
  background:linear-gradient(180deg,var(--accent),var(--good));opacity:.85}
.stat .k{font-size:11.5px;color:var(--muted);letter-spacing:.03em}
.stat .v{font-size:20px;font-weight:750;letter-spacing:-.02em}
.stat .x{font-size:11.5px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}

/* ── 曲线卡 ── */
.curve-wrap{position:relative;margin:16px 0 6px;background:var(--panel);border:1px solid var(--line);
  border-radius:var(--r-lg);padding:8px 6px 2px;box-shadow:var(--shadow-2)}
/* 横轴可左右滑动：数据变多时曲线宽度会长出去，超出就滑。
   滚动交给 .curve-wrap 自己（overflow-x:auto），内部 svg 用 min-width 撑开。
   滑动时把说明文字钉在左边（sticky），否则它跟着一起飘走。 */
.curve-wrap.scrollable{overflow-x:auto;overflow-y:hidden;
  -webkit-overflow-scrolling:touch;scrollbar-width:thin}
.curve-wrap.scrollable::-webkit-scrollbar{height:9px}
.curve-wrap.scrollable::-webkit-scrollbar-thumb{background:var(--line-2);border-radius:5px}
.curve-wrap.scrollable::-webkit-scrollbar-track{background:transparent}
.curve-wrap.scrollable .cap{position:sticky;left:16px;right:auto;max-width:calc(100vw - 90px);z-index:2}
.curve-wrap .cap{position:absolute;top:11px;left:16px;right:16px;font-size:12px;color:var(--muted)}
#curve{display:block;width:100%;height:auto;touch-action:pan-y}
.curve-wrap.scrollable #curve{width:auto;touch-action:pan-x pan-y}
#curve .grid{stroke:var(--line);stroke-width:1;stroke-dasharray:3 4}
#curve .axis{fill:var(--muted);font-size:11px}
#curve .line{fill:none;stroke:var(--accent);stroke-width:2.4;stroke-linejoin:round;stroke-linecap:round;
  filter:drop-shadow(0 4px 8px var(--accent-soft));transition:opacity .18s}
#curve .area{fill:url(#tlArea);opacity:1;transition:opacity .18s}
#curve .pt{fill:var(--panel);stroke:var(--accent);stroke-width:2.2;transition:r .15s,opacity .18s}
#curve .pt.newest{fill:var(--accent)}
/* 话题节点：更小的空心点，和"整期一个点"区分开 */
#curve .pt.topic{fill:var(--panel);stroke-width:1.8;r:3.6}
#curve .hit:hover+.pt.topic,#curve .hit:focus-visible+.pt.topic{r:6}
#curve .pt.dim,#curve .line.dim,#curve .area.dim{opacity:.16}
#curve .hit{fill:transparent;cursor:pointer;outline:none}
#curve .hit:hover+.pt,#curve .hit:focus-visible+.pt{r:7}
#curve .lbl{fill:var(--ink);font-size:11px;pointer-events:none}
#curve .band{fill:var(--good);opacity:.26}
#curve .dim{opacity:.15}
#curve .enter{animation:tlIn .5s ease-out both}
@keyframes tlIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){
  html{scroll-behavior:auto}
  #curve .enter{animation:none}
  .progress i{transition:none}
  *{animation-duration:.001ms !important;transition-duration:.001ms !important}
}

.tip{position:absolute;z-index:25;pointer-events:none;max-width:330px;padding:9px 11px;border-radius:10px;
  background:color-mix(in srgb,var(--ink) 94%,transparent);color:var(--bg);font-size:12px;line-height:1.55;
  opacity:0;transform:translateY(-4px);transition:opacity .12s,transform .12s;box-shadow:var(--shadow-3);
  white-space:pre-wrap;word-break:break-word}
.tip.on{opacity:1;transform:none}
.tip b{display:block;font-size:12px;opacity:.9;font-weight:650;margin-bottom:2px}

/* ── 主体网格 ── */
.grid-main{display:grid;grid-template-columns:minmax(0,1fr) 306px;gap:16px;margin-top:16px}
@media (max-width:960px){.grid-main{grid-template-columns:minmax(0,1fr)}.side{order:-1}}
.col{display:flex;flex-direction:column;gap:12px;min-width:0}
.side{display:flex;flex-direction:column;gap:14px}

/* ── 卡片 ── */
.period,.gcard{position:relative;background:var(--panel);border:1px solid var(--line);
  border-radius:var(--r-lg);padding:14px 16px 13px;box-shadow:var(--shadow-1);transition:box-shadow .18s,border-color .18s,transform .18s}
.period:hover,.gcard:hover{box-shadow:var(--shadow-2);border-color:var(--line-2);transform:translateY(-1px)}
.period{scroll-margin-top:calc(var(--topbar-h) + 14px);overflow:hidden}
/* ── 一期 = 一次多卡 ──
   期头（时间范围 + 统计）在最上面，下面平铺若干张同级卡片：
   本期总结 / 话题 1 / 话题 2 / … / 其余记录；最后是「展开聊天记录」。
   之所以把话题做成同级卡片而不是一张大卡里的子块：一眼就能看出这一期聊了几件事。 */
.period-block{display:flex;flex-direction:column;gap:10px;scroll-margin-top:calc(var(--topbar-h) + 14px)}
.pb-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap;
  padding:2px 2px 0}
.pb-head .range{font-size:13.5px;color:var(--ink-2);font-weight:650;display:flex;align-items:center;gap:8px}
.pb-cards{display:flex;flex-direction:column;gap:10px}
.pb-note{margin:0;padding:10px 14px;font-size:12.5px;color:var(--muted);background:var(--panel);border:1px dashed var(--line);border-radius:var(--r-md)}
/* 同类卡片共用一套外观；话题卡比总结卡轻一点，形成层次 */
.p-card{background:var(--panel);border:1px solid var(--line);border-radius:var(--r-md);padding:14px 16px}
.p-card-title{font-size:12px;color:var(--muted);letter-spacing:.06em;margin-bottom:6px}
.topic-card{background:var(--panel-2);border-color:var(--line-2)}
.topic-card--misc{background:transparent;border-style:dashed}
.topic-card .topic-msgs{margin-top:9px;border-top:1px solid var(--line-2);padding-top:8px}
.topic-card .topic-msgs > summary{cursor:pointer;font-size:12.5px;color:var(--muted);list-style:none}
.topic-card .topic-msgs > summary::-webkit-details-marker{display:none}
.topic-card .topic-msgs > summary::before{content:'▾ ';color:var(--accent)}
.topic-card .topic-msgs:not([open]) > summary::before{content:'▸ '}
.topic-card .topic-msgs > summary:hover{color:var(--ink-2)}
.topic-card .topic-msgs .row{grid-template-columns:92px 110px 1fr;gap:10px;padding:5px 0;border-top:1px solid var(--line-2)}
.topic-card .topic-msgs .row:first-of-type{border-top:0}
/* 本期全部原话（一条时间线）：跨所有话题，独立一块 */
.pb-prev{margin-top:2px;padding:10px 14px;background:var(--panel);border:1px solid var(--line);border-radius:var(--r-md)}
.pb-prev > summary{cursor:pointer;font-size:12.5px;color:var(--muted);list-style:none}
.pb-prev > summary::-webkit-details-marker{display:none}
.pb-prev > summary::before{content:'▸ ';color:var(--accent)}
.pb-prev[open] > summary::before{content:'▾ '}
.pb-prev > summary:hover{color:var(--ink-2)}
@media (max-width:640px){
  .topic-card .topic-msgs .row{grid-template-columns:72px 1fr}
  .p-card{padding:12px 13px}
}
.period::before{content:"";position:absolute;left:0;top:0;bottom:0;width:3px;
  background:linear-gradient(180deg,var(--accent),var(--accent-2));opacity:.55}
.period.flash{border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-soft),var(--shadow-2)}
.period.flash::before{opacity:1}
.p-head{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between}
.range{display:inline-flex;align-items:center;gap:8px;font-weight:700;font-size:14.5px}
.range .dot{width:7px;height:7px;border-radius:50%;background:var(--accent);flex:none;
  box-shadow:0 0 0 3px var(--accent-soft)}
.period.is-newest .range .dot{background:var(--good);box-shadow:0 0 0 3px var(--good-soft)}
.chips{display:flex;flex-wrap:wrap;gap:6px}
.chip{font-size:11.5px;color:var(--muted);background:var(--panel-2);border:1px solid var(--line);
  border-radius:999px;padding:2px 9px;white-space:nowrap}
.chip.ok{color:var(--good);border-color:color-mix(in srgb,var(--good) 42%,transparent);background:var(--good-soft)}
.chip.new{color:var(--accent);border-color:var(--accent-line);background:var(--accent-soft);font-weight:600}
/* token 用量胶囊：中性偏冷色，跟"已总结"的绿色区分开（它只是个计量，不是状态） */
.chip.tok{color:var(--ink-2);border-color:var(--line-2);background:var(--panel-2);cursor:help}
/* 降级切分的话题上的时间范围（标题已经是内容摘要了，时间放这里当副标题） */
.topic-range{font-size:11.5px;color:var(--muted);margin-left:auto;white-space:nowrap}
.short{margin:10px 0 6px;font-size:15.5px;font-weight:640;line-height:1.62;color:var(--ink)}
.long{white-space:pre-wrap;margin:8px 0 8px;color:var(--ink-2);font-size:14.5px}
.long.clamped{position:relative;max-height:7.6em;overflow:hidden}
.long.clamped::after{content:"";position:absolute;left:0;right:0;bottom:0;height:2.6em;
  background:linear-gradient(180deg,transparent,var(--panel))}
.expand{align-self:flex-start;margin:-2px 0 8px;font:inherit;font-size:12.5px;padding:4px 11px;
  border:1px solid var(--line);border-radius:999px;background:var(--panel);color:var(--accent);cursor:pointer}
.expand:hover{border-color:var(--accent);background:var(--accent-soft)}
.p-foot{display:flex;flex-wrap:wrap;gap:10px 14px;align-items:center;font-size:12.5px;color:var(--muted);
  padding-top:9px;border-top:1px solid var(--line-2)}
.p-foot .act{font:inherit;font-size:12.5px;padding:3px 10px;border:1px solid var(--line);border-radius:999px;
  background:var(--panel);color:var(--ink-2);cursor:pointer;transition:all .15s}
.p-foot .act:hover{border-color:var(--accent);color:var(--accent)}
.p-foot a{font-size:12.5px}
/* 本期全部原话：一条时间线（与话题视图互补）。
   注意类名是 .pb-prev —— 原来叫 .prev，改成"一次多卡"后换了名字，
   这里的行样式必须跟着改，否则那块的排版会散掉。 */
details.pb-prev{margin-top:2px;font-size:13px}
details.pb-prev summary{cursor:pointer;color:var(--muted);font-size:12.5px}
details.pb-prev summary:hover{color:var(--accent)}
.pb-prev .row{display:grid;grid-template-columns:84px 106px 1fr;gap:9px;padding:5px 0;border-top:1px solid var(--line-2)}
.pb-prev .row:first-of-type{border-top:0}
.pb-prev .row .t,.pb-prev .row .w{color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12.5px}
.pb-prev .row .x{word-break:break-word;font-size:13px}
.pb-prev .row.self .w{color:var(--accent);font-weight:600}
.pb-prev mark{background:var(--accent-soft);color:var(--ink);border-radius:3px;padding:0 2px}
@media (max-width:640px){.pb-prev .row{grid-template-columns:70px 1fr}.pb-prev .row .w{display:none}}

.gcard h3{margin:0 0 5px;font-size:17px;font-weight:700}
.gcard h3 a{color:var(--ink)}
.gcard h3 a:hover{color:var(--accent);text-decoration:none}
.gcard .meta{font-size:12.5px;color:var(--muted);margin-bottom:6px}
.gcard .short{font-size:14.5px;font-weight:550;margin:4px 0 8px}
.gcard .spark{display:block;width:100%;height:36px;margin:8px 0 2px;overflow:visible}
.gcard .spark path{fill:none;stroke:var(--accent);stroke-width:1.8;stroke-linejoin:round;stroke-linecap:round;opacity:.9;
  /* preserveAspectRatio=none 会把描边按横纵比拉变形，用 non-scaling-stroke 钉住线宽 */
  vector-effect:non-scaling-stroke}
.gcard .spark .fill{fill:var(--accent);opacity:.10;stroke:none}
.gcard .spark .spark-dot{color:var(--good)}
/* 对外分享条（只有打开「对外分享」时才出现） */
.gcard .share{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:10px;padding-top:10px;border-top:1px dashed var(--line)}
.gcard .share .share-lab{font-size:12px;color:var(--good);border:1px solid color-mix(in srgb,var(--good) 42%,transparent);
  background:var(--good-soft);border-radius:999px;padding:2px 9px;white-space:nowrap}
.gcard .share code{font:12px/1.6 ui-monospace,SFMono-Regular,Consolas,monospace;color:var(--ink-2);
  background:var(--panel-2);border:1px solid var(--line);border-radius:8px;padding:3px 8px;
  max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.gcard .share .act{font:inherit;font-size:12px;padding:3px 10px;border:1px solid var(--line);border-radius:999px;
  background:var(--panel);color:var(--accent);cursor:pointer}
.gcard .share .act:hover{border-color:var(--accent);background:var(--accent-soft)}

/* ── 侧栏 ── */
.panel{background:var(--panel);border:1px solid var(--line);border-radius:var(--r-lg);padding:12px 14px;box-shadow:var(--shadow-1)}
.panel h4{margin:0 0 9px;font-size:12.5px;letter-spacing:.04em;color:var(--muted);font-weight:650}
.lb-row{display:grid;grid-template-columns:24px 1fr auto;gap:8px;align-items:center;padding:5px 0;font-size:13px;
  border-top:1px solid var(--line-2)}
.lb-row:first-of-type{border-top:0}
.lb-row .rk{color:var(--muted);font-variant-numeric:tabular-nums;text-align:right;font-size:12px}
.lb-row:nth-of-type(1) .rk,.lb-row:nth-of-type(2) .rk,.lb-row:nth-of-type(3) .rk{color:var(--accent);font-weight:700}
.lb-row .nm{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lb-row .ct{font-variant-numeric:tabular-nums;color:var(--muted);font-size:12.5px}
.lb-row .bar{grid-column:1/-1;height:5px;border-radius:4px;background:var(--accent-soft);overflow:hidden}
.lb-row .bar i{display:block;height:100%;background:linear-gradient(90deg,var(--accent),var(--good));border-radius:4px}
.cov-row{display:flex;justify-content:space-between;gap:8px;font-size:12.5px;padding:5px 0;
  border-top:1px solid var(--line-2);color:var(--muted)}
.cov-row:first-of-type{border-top:0}
.cov-row.clickable{cursor:pointer;border-radius:6px;padding-left:6px;padding-right:6px;margin:0 -6px}
.cov-row.clickable:hover{background:var(--accent-soft)}
.cov-row b{color:var(--ink);font-weight:600;font-variant-numeric:tabular-nums}
.empty{color:var(--muted);font-size:13.5px;padding:6px 2px}
.hidden{display:none !important}

/* ── 话题分段（模型按话题切出来的部分）──
   话题现在是**独立的卡片**（.topic-card，见上面的 .period-block 一节），
   这里只留卡片内部的排版：编号胶囊、标题、时间、要点。 */
.topic-head{display:flex;align-items:center;gap:9px;flex-wrap:wrap}
.topic-idx{font-size:11.5px;color:var(--accent);background:var(--accent-soft);
  border:1px solid var(--accent-line);border-radius:999px;padding:1px 9px;white-space:nowrap}
.topic-title{font-size:15px;font-weight:700;color:var(--ink)}
.topic-meta{margin-left:auto;font-size:12px;color:var(--muted);font-variant-numeric:tabular-nums;white-space:nowrap}
.topic-summary{margin:7px 0 0;font-size:14px;color:var(--ink-2)}
.topic-points{margin:6px 0 0;padding-left:18px;font-size:13px;color:var(--muted)}
.topic-points li{margin:3px 0}
@media (max-width:640px){.topic-meta{margin-left:0;width:100%}}

/* ── 大号空状态（第一次用的人会看到这个）── */
.setup{background:var(--panel);border:1px solid var(--line);border-radius:var(--r-lg);padding:20px 22px;
  box-shadow:var(--shadow-2)}
.setup h3{margin:0 0 6px;font-size:17px}
.setup p{margin:0 0 12px;color:var(--muted);font-size:13.5px}
.setup ol{margin:0 0 12px;padding-left:20px;font-size:13.5px;color:var(--ink-2)}
.setup li{margin:4px 0}
.setup code{background:var(--panel-2);border:1px solid var(--line);border-radius:6px;padding:1px 6px;
  font:12.5px ui-monospace,SFMono-Regular,Consolas,monospace}
.setup .hint{font-size:12.5px;color:var(--muted);border-left:3px solid var(--accent-line);padding-left:10px;margin:0}

.foot{margin-top:26px;color:var(--muted);font-size:12px;text-align:center;line-height:1.9}
.foot .sep{opacity:.5;margin:0 6px}

/* ── 回到顶部 ── */
.totop{position:fixed;right:20px;bottom:22px;z-index:50;width:46px;height:46px;padding:0;border:0;
  background:transparent;cursor:pointer;opacity:0;visibility:hidden;transform:translateY(10px) scale(.94);
  transition:opacity .2s,transform .2s,visibility .2s}
.totop.on{opacity:1;visibility:visible;transform:none}
.totop:hover{transform:translateY(-2px)}
.totop:active{transform:translateY(0) scale(.96)}
.totop .ring{position:absolute;inset:0;width:46px;height:46px;transform:rotate(-90deg)}
.totop .ring circle{fill:none;stroke-width:2.5}
.totop .ring .trk{stroke:var(--line)}
.totop .ring .bar{stroke:var(--accent);stroke-linecap:round;stroke-dasharray:0 999}
.totop .core{position:absolute;inset:3px;border-radius:50%;display:grid;place-items:center;
  background:var(--panel);border:1px solid var(--line);box-shadow:var(--shadow-2);color:var(--accent);
  transition:background .18s,color .18s,border-color .18s}
.totop:hover .core{background:var(--accent);color:var(--accent-ink);border-color:var(--accent)}
.totop .core svg{width:19px;height:19px}
.totop .txt{position:absolute;right:56px;top:50%;transform:translateY(-50%);white-space:nowrap;
  font-size:12px;color:var(--muted);background:var(--panel);border:1px solid var(--line);
  border-radius:8px;padding:3px 8px;box-shadow:var(--shadow-1);opacity:0;pointer-events:none;transition:opacity .15s}
.totop:hover .txt{opacity:1}
@media (max-width:640px){
  .totop{right:14px;bottom:16px;width:42px;height:42px}
  .totop .ring{width:42px;height:42px}
  .totop .txt{display:none}
}

/* ── toast ── */
.toast{position:fixed;left:50%;bottom:26px;transform:translate(-50%,14px);z-index:70;
  background:color-mix(in srgb,var(--ink) 94%,transparent);color:var(--bg);font-size:13px;
  padding:9px 15px;border-radius:999px;box-shadow:var(--shadow-3);opacity:0;pointer-events:none;
  transition:opacity .2s,transform .2s;max-width:82vw}
.toast.on{opacity:1;transform:translate(-50%,0)}

/* ── 打印 ── */
@media print{
  .topbar,.totop,.progress,.datechips,.side,details.pb-prev,.expand{display:none !important}
  body{background:#fff;background-image:none}
  .grid-main{grid-template-columns:1fr}
  .period,.gcard,.curve-wrap,.panel{box-shadow:none;break-inside:avoid;border-color:#ddd}
  .long.clamped{max-height:none;overflow:visible}
  .long.clamped::after{display:none}
}
`;

// ── 站点脚本（浏览器端）──────────────────────────────────────────────────────
export const SITE_CLIENT = String.raw`// group-timeline 浏览器端脚本（构建时由 index.js 注入到每个页面）
// 数据来自页面里的 <script id="tl-data" type="application/json">
// 约定：所有动态文本一律走 textContent，绝不拼 HTML —— 聊天内容里可能有 < > &。
(function () {
  'use strict';

  var raw = document.getElementById('tl-data');
  var data = {};
  try { data = JSON.parse(raw ? raw.textContent : '{}') || {}; } catch (e) { data = {}; }

  var mode = document.body.getAttribute('data-mode') === 'group' ? 'group' : 'home';
  var groups = data.groups || (data.group ? [data.group] : []);
  var home = mode === 'home';
  var reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  // ── 工具 ──────────────────────────────────────────────────────────────
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }
  function ns(tag) { return document.createElementNS('http://www.w3.org/2000/svg', tag); }
  function p2(n) { return String(n).padStart(2, '0'); }
  /** token 数缩写：12345 → 12.3k；1234567 → 1.23M（卡片上放不下长数字）。 */
  function fmtTok(n) {
    var v = Number(n) || 0;
    if (v >= 1e6) return (v / 1e6).toFixed(2) + 'M';
    if (v >= 1e3) return (v / 1e3).toFixed(1) + 'k';
    return String(v);
  }
  function fmt(ts) {
    var d = new Date(ts);
    return p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes());
  }
  function fmtFull(ts) {
    var d = new Date(ts);
    return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes());
  }
  function dayKey(ts) {
    var d = new Date(ts);
    return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
  }
  function dayLabel(ts) {
    var d = new Date(ts);
    return p2(d.getMonth() + 1) + '-' + p2(d.getDate());
  }
  function trunc(s, n) {
    s = String(s || '').replace(/\s+/g, ' ').trim();
    return s.length > n ? s.slice(0, n) + '…' : s;
  }
  /** 与服务端同款清洗：去掉“短：/【短】”前缀与列表符号（历史数据也统一美化）。 */
  function cleanShort(s, n) {
    var t = String(s || '').replace(/\s+/g, ' ').trim();
    t = t.replace(/^【短】\s*/i, '').replace(/^短\s*[:：]\s*/i, '').replace(/^[-*·•–—]+\s*/, '');
    return trunc(t.trim(), n || 120);
  }
  function debounce(fn, ms) {
    var t = null;
    return function () { clearTimeout(t); t = setTimeout(fn, ms); };
  }
  function nf(n) {
    var v = Number(n) || 0;
    return v >= 10000 ? (v / 10000).toFixed(v >= 100000 ? 0 : 1) + ' 万' : String(v);
  }
  function placeholder(text) {
    var s = String(text || '').trim();
    if (!s) return '(空消息)';
    return /^\[[^\]]{0,20}\]$/.test(s) ? s : s;
  }

  // ── 汇总 ──────────────────────────────────────────────────────────────
  var allPeriods = [];
  groups.forEach(function (g) {
    (g.periods || []).forEach(function (p) { p._g = g; allPeriods.push(p); });
  });
  allPeriods.sort(function (a, b) { return a.from - b.from; });
  var curvePeriods = home ? allPeriods
    : (groups[0] && groups[0].periods ? groups[0].periods.slice().sort(function (a, b) { return a.from - b.from; }) : []);

  // ── 顶栏导航 ──────────────────────────────────────────────────────────
  var nav = document.getElementById('groupNav');
  if (home) {
    nav.appendChild(el('span', 'lab', '总览'));
    groups.forEach(function (g) {
      var a = el('a', null, g.label || g.chatKey);
      a.href = g.file || '#';
      nav.appendChild(a);
    });
  } else {
    var back = el('a', null, '← 首页 / 全部群');
    back.href = 'home.html';
    nav.appendChild(back);
    groups.forEach(function (g) {
      var a = el('a', g === groups[0] ? 'on' : null, g.label || g.chatKey);
      a.href = g.file || '#';
      nav.appendChild(a);
    });
  }

  // ── 标题区 ────────────────────────────────────────────────────────────
  var title = data.title || '群聊时间线';
  document.title = home ? title : ((groups[0] && groups[0].label) || '') + ' · ' + title;
  document.getElementById('pageTitle').textContent = home ? title : ((groups[0] && groups[0].label) || '会话');

  var coveredFrom = allPeriods.length ? Math.min.apply(null, allPeriods.map(function (p) { return p.scannedFrom || p.from; })) : 0;
  var coveredTo = allPeriods.length ? Math.max.apply(null, allPeriods.map(function (p) { return p.scannedTo || p.to; })) : 0;
  var totalMsgs = allPeriods.reduce(function (s, p) { return s + ((p.stats && p.stats.messages) || 0); }, 0);
  var updatedAt = Date.parse(data.updatedAt || '') || Date.now();
  var sub = document.getElementById('pageSub');

  if (!allPeriods.length) {
    sub.textContent = '还没有生成过任何一期';
  } else {
    sub.appendChild(document.createTextNode(home
      ? groups.length + ' 个群 · ' + allPeriods.length + ' 期 · 累计 '
      : (groups[0].periods || []).length + ' 期 · 累计 '));
    sub.appendChild(el('b', null, nf(totalMsgs) + ' 条消息'));
    sub.appendChild(document.createTextNode(' · 覆盖 ' + fmtFull(coveredFrom) + ' → ' + fmtFull(coveredTo) + ' · 更新于 ' + fmtFull(updatedAt)));
  }

  // ── 统计卡 ────────────────────────────────────────────────────────────
  (function renderStats() {
    var box = document.getElementById('stats');
    if (!box || !allPeriods.length) return;
    var people = 0;
    var seenPeople = {};
    groups.forEach(function (g) {
      (g.leaderboard || []).forEach(function (r) { seenPeople[r.name] = 1; });
      (g.periods || []).forEach(function (p) {
        ((p.stats && p.stats.topSenders) || []).forEach(function (s) { seenPeople[s.name] = 1; });
      });
    });
    people = Object.keys(seenPeople).length;
    var newest = allPeriods[allPeriods.length - 1];
    // 这一段一共消耗了多少 token（只在有记账时显示，没有就不占位）
    var tokSum = 0;
    allPeriods.forEach(function (p) {
      if (p.usage) tokSum += (p.usage.totalTokens || ((p.usage.promptTokens || 0) + (p.usage.completionTokens || 0)));
    });
    var cards = [
      { k: '会话数', v: String(groups.filter(function (g) { return (g.periods || []).length; }).length || groups.length), x: home ? '有数据的群' : '当前群' },
      { k: '已总结期数', v: String(allPeriods.length), x: '共 ' + Object.keys(seenPeople).length + ' 位群友出现过' },
      { k: '累计消息', v: nf(totalMsgs), x: people ? '覆盖 ' + people + ' 人发言' : '—' },
      { k: '最近一期', v: newest ? fmt(newest.from) : '—', x: newest ? (newest.reason || '') + ' · ' + ((newest.stats && newest.stats.messages) || 0) + ' 条' : '—' }
    ];
    if (tokSum > 0) {
      cards.push({ k: '总结成本', v: fmtTok(tokSum) + ' token', x: '已记录的期合计（每期胶囊里能看单期用量）' });
    } else if (data.usage && data.usage.totalTokens) {
      // 历史期没记单期用量时，至少把全局合计显示出来（来自插件的累计账本）
      var gu = data.usage;
      var gx = gu.calls + ' 次调用' + (gu.cost === null || gu.cost === undefined ? '' : ' · 约 ¥' + (gu.cost < 0.01 ? gu.cost.toFixed(4) : gu.cost.toFixed(2)))
        + (gu.apiModel ? ' · ' + gu.apiModel : '');
      cards.push({ k: '总结成本', v: fmtTok(gu.totalTokens) + ' token', x: gx });
    }
    cards.forEach(function (c) {
      var d = el('div', 'stat');
      d.appendChild(el('div', 'k', c.k));
      d.appendChild(el('div', 'v num', c.v));
      d.appendChild(el('div', 'x', c.x));
      box.appendChild(d);
    });
  })();

  document.getElementById('cap').textContent = allPeriods.length
    ? '每期消息量，越往右越新 · 悬停圆点看短总结、点击看长总结 · 绿带 = 已总结覆盖'
    : '等第一份总结生成后，这里会出现消息量曲线';

  // ── 日期跳转 ──────────────────────────────────────────────────────────
  var dateInput = document.getElementById('dateJump');
  var chipBox = document.getElementById('dateChips');
  var days = [];
  (function () {
    var seen = {};
    allPeriods.forEach(function (p) {
      var a = new Date(p.scannedFrom || p.from); a.setHours(0, 0, 0, 0);
      var b = new Date(p.scannedTo || p.to); b.setHours(0, 0, 0, 0);
      var guard = 0;
      while (a.getTime() <= b.getTime() && guard < 400) {
        var k = dayKey(a.getTime());
        if (!seen[k]) { seen[k] = true; days.push(k); }
        a = new Date(a.getTime() + 86400000);
        guard += 1;
      }
    });
    days.sort();
  })();
  if (days.length) {
    dateInput.min = days[0];
    dateInput.max = days[days.length - 1];
    days.slice(-90).forEach(function (k) {
      var b = el('button', null, k.slice(5));
      b.type = 'button';
      b.addEventListener('click', function () { dateInput.value = k; jumpToDate(k); markChip(k); });
      b.setAttribute('data-day', k);
      chipBox.appendChild(b);
    });
  } else {
    chipBox.classList.add('hidden');
    dateInput.disabled = true;
  }
  function markChip(k) {
    Array.prototype.forEach.call(chipBox.children, function (c) {
      c.classList.toggle('on', c.getAttribute('data-day') === k);
    });
  }
  function periodsOnDay(k) {
    var start = Date.parse(k + 'T00:00:00');
    var end = start + 86400000;
    return allPeriods.filter(function (p) {
      var a = p.scannedFrom || p.from, b = p.scannedTo || p.to;
      return a < end && b >= start;
    });
  }
  function jumpToDate(k) {
    var hit = periodsOnDay(k);
    if (!hit.length) { setQInfo('该日期还没有总结'); return; }
    hit.sort(function (x, y) { return y.from - x.from; });
    goTo(hit[0]);
  }
  dateInput.addEventListener('change', function () {
    if (dateInput.value) { markChip(dateInput.value); jumpToDate(dateInput.value); }
  });

  // ── 曲线 ──────────────────────────────────────────────────────────────
  var tip = document.getElementById('tip');
  var pointEls = {};

  /** 单调三次插值（Fritsch–Carlson）：不会像 Catmull-Rom 那样打结、回绕。
   *  输入点必须 x 严格递增（用 nudgeX 保证）。 */
  function nudgeX(list) {
    for (var i = 1; i < list.length; i++) {
      if (list[i].x <= list[i - 1].x) list[i].x = list[i - 1].x + 1.5;
    }
  }
  function smoothPath(pts) {
    if (!pts.length) return '';
    if (pts.length === 1) return 'M' + (pts[0].x - 30) + ',' + pts[0].y + ' L' + (pts[0].x + 30) + ',' + pts[0].y;
    var n = pts.length;
    var dx = [], slope = [], tan = [];
    for (var i = 0; i < n - 1; i++) {
      dx[i] = Math.max(1e-6, pts[i + 1].x - pts[i].x);
      slope[i] = (pts[i + 1].y - pts[i].y) / dx[i];
    }
    tan[0] = slope[0];
    tan[n - 1] = slope[n - 2];
    for (var j = 1; j < n - 1; j++) {
      if (slope[j - 1] * slope[j] <= 0) { tan[j] = 0; continue; }
      var w1 = 2 * dx[j] + dx[j - 1];
      var w2 = dx[j] + 2 * dx[j - 1];
      tan[j] = (w1 + w2) / (w1 / slope[j - 1] + w2 / slope[j]);
    }
    var d = 'M' + pts[0].x.toFixed(1) + ',' + pts[0].y.toFixed(1);
    for (var k = 0; k < n - 1; k++) {
      var h = dx[k];
      var c1x = pts[k].x + h / 3, c1y = pts[k].y + tan[k] * h / 3;
      var c2x = pts[k + 1].x - h / 3, c2y = pts[k + 1].y - tan[k + 1] * h / 3;
      d += ' C' + c1x.toFixed(1) + ',' + c1y.toFixed(1) + ' ' + c2x.toFixed(1) + ',' + c2y.toFixed(1)
        + ' ' + pts[k + 1].x.toFixed(1) + ',' + pts[k + 1].y.toFixed(1);
    }
    return d;
  }

  function ensureDefs(svg) {
    var defs = ns('defs');
    var lg = ns('linearGradient');
    lg.setAttribute('id', 'tlArea');
    lg.setAttribute('x1', '0'); lg.setAttribute('y1', '0');
    lg.setAttribute('x2', '0'); lg.setAttribute('y2', '1');
    var s1 = ns('stop'); s1.setAttribute('offset', '0%'); s1.setAttribute('stop-color', 'var(--accent)'); s1.setAttribute('stop-opacity', '0.34');
    var s2 = ns('stop'); s2.setAttribute('offset', '100%'); s2.setAttribute('stop-color', 'var(--accent)'); s2.setAttribute('stop-opacity', '0.02');
    lg.appendChild(s1); lg.appendChild(s2);
    defs.appendChild(lg);
    svg.appendChild(defs);
  }

  function buildCurve() {
    var svg = document.getElementById('curve');
    var wrap = svg.parentElement;
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    pointEls = {};
    var H = 254;

    // ── 横轴在数据变多时**变宽并可左右滑动** ──────────────────────────────
    // 以前横轴固定等于容器宽度：期数/话题一多，点就越挤越密，最后挤成一团。
    // 现在：统一时间轴 + 最小像素间隔 → 算出需要多宽；超宽就横向滚动。
    //
    // 关键点是**用"最小时间间隔"决定比例尺**，而不是"平均每点多少像素"：
    // 真实数据里话题往往集中在一小段时间（那 5 个话题节点只差几分钟），
    // 按平均算会给它们挤出几个像素，还是看不清；按最小间隔算才能让它们拉开。
    var baseW = Math.max(320, Math.floor(wrap.clientWidth - 12));
    var H = 254;
    var MIN_SPAN_PX = 64;      // 相邻两个点之间至少这么多像素
    var MAX_W = 4000;          // 上限：别撑到几万像素
    var W = baseW;
    if (curvePeriods.length) {
      var spanFrom = Number(curvePeriods[0].scannedFrom || curvePeriods[0].from) || 0;
      var spanTo = Number(curvePeriods[curvePeriods.length - 1].scannedTo || curvePeriods[curvePeriods.length - 1].to) || 0;
      if (spanTo > spanFrom) {
        // 把每期内部的话题端点也当采样点，才能量出"最小的那个间隔"
        var samples = [];
        curvePeriods.forEach(function (p) {
          var a = Number(p.from) || 0;
          var b = Number(p.to) || a;
          var ts = Array.isArray(p.topics) ? p.topics : [];
          if (ts.length > 1) {
            ts.forEach(function (t) {
              var f = Math.max(1, Number(t.from) || 1);
              var tt = Math.max(f, Number(t.to) || f);
              samples.push(a + ((f + tt) / 2) / Math.max(1, Number(p.messageCount) || 1) * (b - a));
            });
          } else {
            samples.push((a + b) / 2);
          }
        });
        samples.sort(function (x, y) { return x - y; });
        var minGap = Infinity;
        for (var si = 1; si < samples.length; si += 1) {
          var d = samples[si] - samples[si - 1];
          if (d > 0) minGap = Math.min(minGap, d);
        }
        if (!isFinite(minGap) || minGap <= 0) minGap = spanTo - spanFrom;
        var padTotal = 54 + 30;                       // 与后面 padL/padR 一致
        var need = padTotal + ((spanTo - spanFrom) / minGap) * MIN_SPAN_PX;
        W = Math.max(baseW, Math.min(MAX_W, Math.round(need)));
      }
    }

    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('height', H);
    svg.setAttribute('width', W);
    svg.style.minWidth = W + 'px';
    if (W > baseW + 40) {
      wrap.classList.add('scrollable');
      // 默认滚到最右（最新一期）：时间线最常看的是最近
      requestAnimationFrame(function () { wrap.scrollLeft = wrap.scrollWidth; });
    } else {
      wrap.classList.remove('scrollable');
    }
    ensureDefs(svg);

    if (!curvePeriods.length) {
      var t = ns('text');
      t.setAttribute('x', W / 2); t.setAttribute('y', H / 2);
      t.setAttribute('text-anchor', 'middle'); t.setAttribute('class', 'axis');
      t.textContent = '还没有数据';
      svg.appendChild(t);
      return;
    }

    var padL = 54, padR = 30, padT = 46, padB = 58;
    var t0 = curvePeriods[0].scannedFrom || curvePeriods[0].from;
    var t1 = curvePeriods[curvePeriods.length - 1].scannedTo || curvePeriods[curvePeriods.length - 1].to;
    if (t1 <= t0) t1 = t0 + 3600000;
    var maxM = 1;
    curvePeriods.forEach(function (p) { maxM = Math.max(maxM, (p.stats && p.stats.messages) || 0); });
    function X(ts) { return padL + (ts - t0) / (t1 - t0) * (W - padL - padR); }
    function Y(m) { return H - padB - (m / maxM) * (H - padT - padB); }

    // 横向网格 + y 轴刻度
    [0, 0.5, 1].forEach(function (r) {
      var y = Y(maxM * r);
      var ln = ns('line');
      ln.setAttribute('x1', padL); ln.setAttribute('x2', W - padR);
      ln.setAttribute('y1', y); ln.setAttribute('y2', y);
      ln.setAttribute('class', 'grid');
      svg.appendChild(ln);
      var lb = ns('text');
      lb.setAttribute('x', padL - 9); lb.setAttribute('y', y + 4);
      lb.setAttribute('text-anchor', 'end'); lb.setAttribute('class', 'axis');
      lb.textContent = Math.round(maxM * r);
      svg.appendChild(lb);
    });

    // x 轴日期刻度
    var span = t1 - t0;
    // 刻度数量**不随画布宽度增加**：横轴可以滑动了，再多刻度只会密密麻麻。
    // 固定 7 段在 1200px 和 3000px 上都读得清（滑动时看相对位置，不靠密集刻度）。
    var tickCount = 7;
    for (var i = 0; i <= tickCount; i++) {
      var ts = t0 + span * (i / tickCount);
      var x = X(ts);
      var ax = ns('text');
      ax.setAttribute('x', x); ax.setAttribute('y', H - padB + 34);
      ax.setAttribute('text-anchor', i === 0 ? 'start' : (i === tickCount ? 'end' : 'middle'));
      ax.setAttribute('class', 'axis');
      ax.textContent = span > 3 * 86400000 ? dayLabel(ts) : fmt(ts);
      svg.appendChild(ax);
    }

    // 已总结覆盖底带
    curvePeriods.forEach(function (p) {
      var a = X(p.scannedFrom || p.from), b = X(p.scannedTo || p.to);
      var r = ns('rect');
      r.setAttribute('x', Math.min(a, b));
      r.setAttribute('y', H - padB + 10);
      r.setAttribute('width', Math.max(3, Math.abs(b - a)));
      r.setAttribute('height', 6);
      r.setAttribute('rx', 3);
      r.setAttribute('class', 'band');
      svg.appendChild(r);
    });

    // 曲线上的点：**有话题就按话题拆成多个节点，没有话题才用整期一个点**。
    //
    // 为什么这么画：一期常常聊了五件事，只画一个点等于把五件事压成一个数，
    // 看不出"什么时候聊了什么"。话题自带消息编号区间（from/to），
    // 把它按时间比例映射到期的时间轴上，就得到这一期内部的话题节点。
    function periodPoints(p) {
      var g = p._g;
      var t0 = Number(p.from) || 0;
      var t1 = Number(p.to) || 0;
      if (t1 <= t0) t1 = t0 + 1;
      var total = Number(p.messageCount) || (p.stats && p.stats.messages) || 0;
      var prev = p.messagesPreview || [];
      var ts = Array.isArray(p.topics) ? p.topics : [];
      if (ts.length) {
        return ts.map(function (t, i) {
          var from = Math.max(1, Number(t.from) || 1);
          var to = Math.max(from, Number(t.to) || from);
          var x = t0 + ((from + to) / 2) * (t1 - t0);
          // 这个话题里的消息量：优先数预览里归到本话题的条数
          var cnt = prev.filter(function (m) { return Number(m.topic) === i + 1; }).length;
          if (!cnt) cnt = to - from + 1;                 // 预览被裁剪时退回区间长度
          return {
            // x 用的是消息序号，调用方再按时间轴换算，保持与"每期一个点"一致的取值方式
            x: t0 + (((from + to) / 2) / Math.max(1, total)) * (t1 - t0),
            _topicIndex: i,
            _topic: t,
            _g: g,
            p: p,
            y: cnt,
            _xRaw: x
          };
        }).sort(function (a, b) { return a.x - b.x; });
      }
      return [{
        x: (t0 + t1) / 2,
        p: p,
        g: g,
        y: (p.stats && p.stats.messages) || 0
      }];
    }

    var pts = [];
    curvePeriods.forEach(function (p) {
      var sub = periodPoints(p);
      sub.forEach(function (pt) {
        // 统一在这里把"时间"换成像素坐标，两种来源共用一条路径
        pts.push({
          xRaw: pt.x,
          yVal: pt.y,
          p: pt.p,
          g: pt.g || pt.p._g,
          _topic: pt._topic || null,
          _topicIndex: pt._topicIndex
        });
      });
    });
    pts.forEach(function (pt) { pt.x = X(pt.xRaw); pt.y = Y(pt.yVal); });
    pts.sort(function (a, b) { return a.x - b.x; });
    nudgeX(pts);
    var hasTopicPts = pts.some(function (pt) { return pt._topic; });

    // 曲线：首页多群各一条线（分色 + 图例），子页单条。单调三次插值，不打结。
    var multi = home && groups.length > 1;
    var dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    var palette = dark
      ? ['#6ea0ff', '#5fe0b0', '#ffd479', '#ff9ecd', '#b39dff']
      : ['#2f6feb', '#0e9f6e', '#d97706', '#db2777', '#7c3aed'];
    function colorOf(i) { return palette[(i < 0 ? 0 : i) % palette.length]; }


    if (multi) {
      groups.forEach(function (g, gi) {
        var series = pts.filter(function (pt) { return pt.g === g; });
        if (!series.length) return;
        var path = ns('path');
        path.setAttribute('d', smoothPath(series));
        path.setAttribute('class', 'line' + (reduced ? '' : ' enter'));
        path.setAttribute('stroke', colorOf(gi));
        svg.appendChild(path);
      });
      var capM = document.getElementById('cap');
      while (capM.firstChild) capM.removeChild(capM.firstChild);
      capM.appendChild(document.createTextNode('每个点 = 一个话题（没有话题的期算一个点）· 越往右越新 · 悬停看话题、点击看那一期 · 绿带 = 已总结覆盖　'));
      groups.forEach(function (g, gi) {
        var sp = document.createElement('span');
        sp.style.color = colorOf(gi);
        sp.style.marginRight = '10px';
        sp.textContent = '● ' + (g.label || g.chatKey);
        capM.appendChild(sp);
      });
    } else if (pts.length) {
      var area = ns('path');
      area.setAttribute('d', smoothPath(pts) + ' L' + pts[pts.length - 1].x.toFixed(1) + ',' + (H - padB)
        + ' L' + pts[0].x.toFixed(1) + ',' + (H - padB) + ' Z');
      area.setAttribute('class', 'area' + (reduced ? '' : ' enter'));
      svg.appendChild(area);
      var line = ns('path');
      line.setAttribute('d', smoothPath(pts));
      line.setAttribute('class', 'line' + (reduced ? '' : ' enter'));
      svg.appendChild(line);
      // 单群视图：一句话说清"点在数什么"，否则看图的人会以为还是"每期一个点"
      var capS = document.getElementById('cap');
      if (capS && hasTopicPts) {
        var nTopic = pts.filter(function (pt) { return pt._topic; }).length;
        capS.textContent = '横轴时间 · 纵轴该话题的消息量 · 每个点 = 一个话题（共 ' + nTopic
          + ' 个话题节点）· 悬停看话题、点击跳到那一期 · 绿带 = 已总结覆盖';
      }
    }

    // 圆点 + 命中区（键盘也能用：Tab 到命中区、回车打开）
    // 话题节点画成"空心小点"（.pt.topic），与"整期一个点"区分开：
    // 一眼能看出曲线上哪些点是话题、哪些点是一整期。
    pts.forEach(function (pt, idx) {
      var isTopic = Boolean(pt._topic);
      var newest = idx === pts.length - 1;
      var c = ns('circle');
      c.setAttribute('cx', pt.x); c.setAttribute('cy', pt.y);
      c.setAttribute('r', isTopic ? 3.6 : (newest ? 6.5 : 5));
      c.setAttribute('class', 'pt' + (isTopic ? ' topic' : '') + (!isTopic && newest ? ' newest' : ''));
      if (multi) c.setAttribute('stroke', colorOf(groups.indexOf(pt.g)));
      c.setAttribute('data-pid', pt.p.id);
      svg.appendChild(c);
      // 命中区按"期"登记：同一期有多个点，取最后一个（点击行为都是跳到那一期）
      pointEls[pt.p.id] = c;

      var hit = ns('circle');
      hit.setAttribute('cx', pt.x); hit.setAttribute('cy', pt.y);
      hit.setAttribute('r', 14);
      hit.setAttribute('class', 'hit');
      hit.setAttribute('data-pid', pt.p.id);
      hit.setAttribute('tabindex', '0');
      hit.setAttribute('role', 'link');
      var tipLabel = isTopic
        ? ('话题「' + String(pt._topic.title || '').slice(0, 20) + '」' + pt.yVal + ' 条，'
          + fmtFull(pt.p.from) + ' 这一期，回车查看')
        : (fmtFull(pt.p.from) + ' 到 ' + fmtFull(pt.p.to) + '，'
          + ((pt.p.stats && pt.p.stats.messages) || 0) + ' 条消息，回车查看长总结');
      hit.setAttribute('aria-label', tipLabel);
      hit.addEventListener('mouseenter', function (ev) { showTip(pt, ev); });
      hit.addEventListener('mousemove', function (ev) { moveTip(ev); });
      hit.addEventListener('mouseleave', hideTip);
      hit.addEventListener('focus', function () { showTip(pt, null); });
      hit.addEventListener('blur', hideTip);
      hit.addEventListener('click', function () { hideTip(); goTo(pt.p); });
      hit.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); hideTip(); goTo(pt.p); }
      });
      svg.appendChild(hit);
    });
  }

  /**
   * 悬停提示。
   * 传进来的可能是"期点"也可能是"话题点"（带 _topic），两者的提示内容不同：
   * 话题点要说清"这个话题是什么、多少条"，期点才说整期统计。
   */
  function showTip(pt, ev) {
    var p = pt && pt.p ? pt.p : pt;
    var topic = pt && pt._topic ? pt._topic : null;
    var g = p._g;
    tip.innerHTML = '';
    if (topic) {
      tip.appendChild(el('b', null, (home && g ? (g.label || g.chatKey) + ' · ' : '')
        + '话题：' + String(topic.title || '')));
      var meta = [];
      if (pt.yVal) meta.push(pt.yVal + ' 条');
      if (topic.fromTime) meta.push(topic.fromTime + (topic.toTime && topic.toTime !== topic.fromTime ? ' ~ ' + topic.toTime : ''));
      tip.appendChild(document.createTextNode(meta.join(' · ')));
      if (topic.summary) tip.appendChild(document.createTextNode('\n' + String(topic.summary)));
      tip.appendChild(document.createTextNode('\n（点击跳到这一期）'));
    } else {
      tip.appendChild(el('b', null, (home && g ? (g.label || g.chatKey) + ' · ' : '') + fmt(p.from) + ' ~ ' + fmt(p.to)));
      tip.appendChild(document.createTextNode(
        ((p.stats && p.stats.messages) || 0) + ' 条 · ' + ((p.stats && p.stats.people) || 0) + ' 人 · ' + (p.summarySource || '') +
        '\n' + cleanShort(p.summaryShort || p.summary, 80)
      ));
    }
    tip.classList.add('on');
    if (ev) moveTip(ev); else {
      var hit = null;
      Object.keys(pointEls).forEach(function (id) { if (id === p.id) hit = pointEls[id]; });
      var wrap = tip.parentElement.getBoundingClientRect();
      var r = hit ? hit.getBoundingClientRect() : null;
      var x = r ? r.left - wrap.left + r.width / 2 : wrap.width / 2;
      var y = r ? r.top - wrap.top : 40;
      if (x + 340 > wrap.width) x = wrap.width - 340;
      tip.style.left = Math.max(4, x) + 'px';
      tip.style.top = Math.max(4, y) + 'px';
    }
  }
  function moveTip(ev) {
    var wrap = tip.parentElement.getBoundingClientRect();
    var x = ev.clientX - wrap.left + 14;
    var y = ev.clientY - wrap.top - 10;
    if (x + 330 > wrap.width) x = ev.clientX - wrap.left - 330;
    tip.style.left = Math.max(4, x) + 'px';
    tip.style.top = Math.max(4, y) + 'px';
  }
  function hideTip() { tip.classList.remove('on'); }

  // ── toast ─────────────────────────────────────────────────────────────
  var toastEl = document.getElementById('toast');
  var toastTimer = null;
  function toast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('on'); }, 1800);
  }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast('链接已复制'); }, fallbackCopy);
    } else fallbackCopy();
    function fallbackCopy() {
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        toast('链接已复制');
      } catch (e) { toast('复制失败，请手动复制地址栏'); }
    }
  }

  // ── 卡片 ──────────────────────────────────────────────────────────────
  /**
   * 一期 = **一次多卡**（和以前"一期一张卡"的层级一样，只是现在每期下面有多张卡）：
   *
   *   ┌ 🔹 09-28 15:58 ~ 16:03   最新 · 12 条 · 2 人 · 高峰 16 点 · 已总结    ← 期头
   *   │
   *   ├ 卡片：本期总结        （短总结 + 长总结 + 展开全文 + 导出 + 复制链接）
   *   ├ 卡片：话题 1《…》     （标题 + 时间 + 要点 + 该话题的聊天记录，默认展开）
   *   ├ 卡片：话题 2《…》
   *   ├ 卡片：其余未归入话题的记录（有才出现）
   *   └ 折叠：展开聊天记录（本期全部原话，一条时间线）
   *
   * 为什么把"期"拎成期头、卡片平铺在下面：模型切出来的每个话题本来就该是
   * 一张独立卡片（一眼看出这一期聊了几件事），而不是塞进一张大卡里当子块。
   */
  function periodBlock(p, newestId) {
    var wrap = el('section', 'period-block');
    wrap.id = 'p-' + p.id;
    wrap.setAttribute('data-id', p.id);

    // 期头：期标签 + 时间范围 + 统计胶囊
    var head = el('div', 'pb-head');
    var range = el('span', 'range');
    range.appendChild(el('span', 'dot'));
    range.appendChild(document.createTextNode(fmt(p.from) + ' ~ ' + fmt(p.to)));
    head.appendChild(range);
    var chips = el('span', 'chips');
    if (p.id === newestId) chips.appendChild(el('span', 'chip new', '最新'));
    chips.appendChild(el('span', 'chip', ((p.stats && p.stats.messages) || 0) + ' 条'));
    chips.appendChild(el('span', 'chip', ((p.stats && p.stats.people) || 0) + ' 人'));
    if (p.stats && p.stats.busiestHour !== null && p.stats.busiestHour !== undefined) {
      chips.appendChild(el('span', 'chip', '高峰 ' + p.stats.busiestHour + ' 点'));
    }
    chips.appendChild(el('span', 'chip', p.summarySource || ''));
    // 这一期花了多少 token（模型没成功时没有用量，就不显示这个胶囊）
    if (p.usage && (p.usage.totalTokens || p.usage.promptTokens || p.usage.completionTokens)) {
      var tot = p.usage.totalTokens || ((p.usage.promptTokens || 0) + (p.usage.completionTokens || 0));
      var tokTip = '输入 ' + fmtTok(p.usage.promptTokens || 0) + ' / 输出 ' + fmtTok(p.usage.completionTokens || 0)
        + (p.usageModel ? ('\n模型：' + p.usageModel) : '');
      var tokChip = el('span', 'chip tok', '🔤 ' + fmtTok(tot) + ' token');
      tokChip.setAttribute('title', tokTip);
      chips.appendChild(tokChip);
    }
    chips.appendChild(el('span', 'chip', p.reason || ''));
    chips.appendChild(el('span', 'chip ok', '已总结'));
    head.appendChild(chips);
    wrap.appendChild(head);

    // 卡片区：总结卡 + 各话题卡 + 其余记录（纵向排，话题卡不横滑）
    var cards = el('div', 'pb-cards');
    cards.appendChild(summaryCard(p));
    var topics = Array.isArray(p.topics) ? p.topics : [];
    var prev = p.messagesPreview || [];
    if (topics.length) {
      topics.forEach(function (t, ti) { cards.appendChild(topicCard(t, ti, prev)); });
      var left = prev.filter(function (m) { return !m.topic; });
      if (left.length) cards.appendChild(miscCard(left, p.messageCount || prev.length));
    }
    wrap.appendChild(cards);

    // 本期全部原话（一条时间线）：**永远保留这个入口**。
    // 话题视图是"按主题分组"，这个才是"按时间看记录"，两者互补。
    if (prev.length) {
      var d = document.createElement('details');
      d.className = 'pb-prev';
      d.appendChild(el('summary', null, '展开聊天记录（共 ' + (p.messageCount || prev.length) + ' 条，显示前 ' + prev.length + ' 条；搜索也覆盖这些内容）'));
      var box3 = el('div');
      prev.forEach(function (m) { box3.appendChild(msgRow(m)); });
      d.appendChild(box3);
      wrap.appendChild(d);
    } else if (!topics.length) {
      // 既没有话题也没有可看的原话（消息太少，切不出话题）：说清楚，别让人以为漏了
      wrap.appendChild(el('p', 'pb-note', '这一期消息太少（' + (p.messageCount || 0) + ' 条），没有切成话题卡。'));
    }
    return wrap;
  }

  /** 本期总结卡（第一张卡）。 */
  function summaryCard(p) {
    var card = el('article', 'period p-card');
    card.appendChild(el('div', 'p-card-title', '本期总结'));
    var shortText = cleanShort(p.summaryShort || trunc(p.summary, 60));
    var body = String(p.summary || '').trim();
    // 短总结如果就是长总结的开头（历史数据），长总结里去掉那一段，避免读起来重复
    var headNoEll = shortText.replace(/…$/, '');
    if (headNoEll && body.indexOf(headNoEll) === 0) {
      body = body.slice(headNoEll.length).replace(/^[\s，,。.、；;:：]+/, '').trim();
    }
    card.appendChild(el('p', 'short', shortText));

    var longBox = el('div', 'long');
    longBox.textContent = body || p.summary || '（本期无总结）';
    var expanded = false;
    var needClamp = (body || '').split('\n').length > 6 || (body || '').length > 380;
    if (needClamp) {
      longBox.classList.add('clamped');
      var btn = el('button', 'expand', '展开全文');
      btn.type = 'button';
      btn.setAttribute('aria-expanded', 'false');
      btn.addEventListener('click', function () {
        expanded = !expanded;
        longBox.classList.toggle('clamped', !expanded);
        btn.textContent = expanded ? '收起' : '展开全文';
        btn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
      });
      card.appendChild(longBox);
      card.appendChild(btn);
    } else {
      card.appendChild(longBox);
    }

    var foot = el('div', 'p-foot');
    if (p.exportFile) {
      var a = el('a', null, '导出 JSON（' + (p.messageCount || 0) + ' 条）');
      a.href = '../' + p.exportFile;
      a.target = '_blank';
      a.rel = 'noopener';
      foot.appendChild(a);
    }
    var linkBtn = el('button', 'act', '复制本卡链接');
    linkBtn.type = 'button';
    linkBtn.addEventListener('click', function () {
      var base = location.href.split('#')[0];
      copyText(base + '#p-' + p.id);
    });
    foot.appendChild(linkBtn);
    foot.appendChild(el('span', null, '已总结范围：' + fmtFull(p.scannedFrom || p.from) + ' → ' + fmtFull(p.scannedTo || p.to)));
    card.appendChild(foot);
    return card;
  }

  /** 单个话题 = 一张独立卡片。 */
  function topicCard(t, ti, prev) {
    var sec = el('article', 'period p-card topic-card');

    var head = el('div', 'topic-head');
    head.appendChild(el('span', 'topic-idx', '话题 ' + (ti + 1)));
    head.appendChild(el('span', 'topic-title', String(t.title || '')));
    var meta = [];
    if (t.count) meta.push(t.count + ' 条');
    if (t.fromTime) meta.push(t.fromTime + (t.toTime && t.toTime !== t.fromTime ? ' ~ ' + t.toTime : ''));
    if (meta.length) head.appendChild(el('span', 'topic-meta', meta.join(' · ')));
    // 降级切分的话题：标题是从该段原话起的，时间范围放到副标题上（别把日期当标题）
    if (t.timeOnly && t.timeRange) {
      head.appendChild(el('span', 'topic-range', String(t.timeRange)));
    }
    sec.appendChild(head);

    if (t.summary) sec.appendChild(el('p', 'topic-summary', String(t.summary)));
    if (Array.isArray(t.points) && t.points.length) {
      var ul = el('ul', 'topic-points');
      t.points.forEach(function (x) { ul.appendChild(el('li', null, String(x))); });
      sec.appendChild(ul);
    }

    var mine = prev.filter(function (m) { return Number(m.topic) === ti + 1; });
    if (mine.length) {
      // **默认收起**：一屏先看见所有话题标题，想看哪段的原话再点开。
      // （之前默认展开，5 个话题 × 十几条原话会把页面撑得很长。）
      var d = document.createElement('details');
      d.className = 'topic-msgs';
      d.appendChild(el('summary', null, '这一个话题的聊天记录（' + mine.length + ' 条）'));
      var box = el('div');
      mine.forEach(function (m) { box.appendChild(msgRow(m)); });
      d.appendChild(box);
      sec.appendChild(d);
    }
    return sec;
  }

  /** 没归到话题里的消息（模型分段有遗漏时兜住，不让内容凭空消失）。 */
  function miscCard(rows, total) {
    var sec = el('article', 'period p-card topic-card topic-card--misc');
    sec.appendChild(el('div', 'topic-head', '其余聊天记录'));
    var d = document.createElement('details');
    d.className = 'topic-msgs';
    d.appendChild(el('summary', null, rows.length + ' 条没有归到任何话题（共 ' + total + ' 条，搜索也覆盖这些内容）'));
    var box = el('div');
    rows.forEach(function (m) { box.appendChild(msgRow(m)); });
    d.appendChild(box);
    sec.appendChild(d);
    return sec;
  }

  /** 兼容旧调用点：只返回总结卡（话题已改成平级卡片，由 periodBlock 负责）。 */
  function periodCard(p, newestId) {
    var card = summaryCard(p);
    if (p.id === newestId) card.classList.add('is-newest');
    return card;
  }

  /** 一行聊天记录（话题分段与折叠列表共用）。 */
  function msgRow(m) {
    var row = el('div', 'row' + (m.self ? ' self' : ''));
    row.appendChild(el('span', 't', m.time));
    row.appendChild(el('span', 'w', m.who));
    row.appendChild(el('span', 'x', placeholder(m.text)));
    return row;
  }

  /** 群卡里的迷你走势（近 12 期消息量），让首页一眼看出哪个群最近热闹。 */
  function sparkline(ps) {
    var recent = ps.slice().sort(function (a, b) { return a.from - b.from; }).slice(-12);
    if (recent.length < 2) return null;
    var W = 260, H = 36;
    var svg = ns('svg');
    svg.setAttribute('class', 'spark');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');
    var max = 1;
    recent.forEach(function (p) { max = Math.max(max, (p.stats && p.stats.messages) || 0); });
    var step = W / (recent.length - 1);
    var pts = recent.map(function (p, i) {
      return { x: i * step, y: H - 5 - (((p.stats && p.stats.messages) || 0) / max) * (H - 12) };
    });
    var d = 'M' + pts[0].x.toFixed(1) + ',' + pts[0].y.toFixed(1);
    for (var i = 1; i < pts.length; i++) {
      var mx = (pts[i - 1].x + pts[i].x) / 2;
      d += ' C' + mx.toFixed(1) + ',' + pts[i - 1].y.toFixed(1) + ' ' + mx.toFixed(1) + ',' + pts[i].y.toFixed(1)
        + ' ' + pts[i].x.toFixed(1) + ',' + pts[i].y.toFixed(1);
    }
    var fill = ns('path');
    fill.setAttribute('d', d + ' L' + W + ',' + H + ' L0,' + H + ' Z');
    fill.setAttribute('class', 'fill');
    svg.appendChild(fill);
    var line = ns('path');
    line.setAttribute('d', d);
    line.setAttribute('vector-effect', 'non-scaling-stroke');
    svg.appendChild(line);
    // 末端点标出“最新一期”，配合 preserveAspectRatio=none 会被压扁，所以画成小方块
    var dot = ns('rect');
    dot.setAttribute('x', (pts[pts.length - 1].x - 2).toFixed(1));
    dot.setAttribute('y', (pts[pts.length - 1].y - 2).toFixed(1));
    dot.setAttribute('width', 4);
    dot.setAttribute('height', 4);
    dot.setAttribute('rx', 1);
    dot.setAttribute('fill', 'currentColor');
    dot.setAttribute('class', 'spark-dot');
    svg.appendChild(dot);
    return svg;
  }

  function groupCard(g) {
    var ps = (g.periods || []).slice().sort(function (a, b) { return b.from - a.from; });
    var card = el('article', 'gcard');
    card.setAttribute('data-ck', g.chatKey);
    var h = el('h3');
    var a = el('a', null, g.label || g.chatKey);
    a.href = g.file || '#';
    h.appendChild(a);
    card.appendChild(h);
    var total = (g.leaderboard || []).reduce(function (s, x) { return s + x.count; }, 0);
    card.appendChild(el('div', 'meta',
      ps.length + ' 期 · 最新 ' + (ps[0] ? fmt(ps[0].from) + ' ~ ' + fmt(ps[0].to) : '—') +
      ' · 累计 ' + nf(total) + ' 条发言'));
    var spark = sparkline(ps);
    if (spark) card.appendChild(spark);
    if (ps[0]) card.appendChild(el('p', 'short', cleanShort(ps[0].summaryShort || trunc(ps[0].summary, 80), 90)));
    if (ps[0]) card.appendChild(el('div', 'meta', '（' + fmtFull(ps[0].from) + ' 起这一期 · 点群名进子页看曲线与长总结）'));
    // 对外分享链接（只有插件里打开了「对外分享」才会带这个字段）
    if (g.shareUrl) {
      var bar = el('div', 'share');
      bar.appendChild(el('span', 'share-lab', '对外分享'));
      bar.appendChild(el('code', null, String(g.shareUrl)));
      var copy = el('button', 'act', '复制链接');
      copy.type = 'button';
      copy.addEventListener('click', function () { copyText(String(g.shareUrl)); });
      bar.appendChild(copy);
      card.appendChild(bar);
    }
    return card;
  }

  /** 第一次用的人看到的大号指引（比一行“还没有数据”有用）。 */
  function setupCard() {
    var box = el('div', 'setup');
    box.appendChild(el('h3', null, '还没有时间线数据，三步就能出图'));
    box.appendChild(el('p', null, '这个网站是「群时间线」插件生成的静态快照。现在还没有任何一期被总结过。'));
    var ol = document.createElement('ol');
    [
      '在 QQ Agent 控制台打开「插件」页，把「群时间线」的开关打开',
      '点它的设置齿轮 → 打开「立即生成一次」并保存（15 秒内会跑一期）',
      '回到这个页面刷新，就能看到曲线、总结与排行榜了'
    ].forEach(function (t) { ol.appendChild(el('li', null, t)); });
    box.appendChild(ol);
    box.appendChild(el('p', 'hint', '看不到内容时先确认：机器人有群聊存档（群里说过话）、该群在发送白名单里、设置里选了模型。'
      + '生成过程与结果都会写在 data/group-timeline/state.json。'));
    return box;
  }

  var listBox = document.getElementById('list');
  function renderCards() {
    listBox.innerHTML = '';
    var newestId = home ? null : (allPeriods.length ? allPeriods[allPeriods.length - 1].id : null);
    if (allPeriods.length) {
      if (home) {
        function latestTo(g) {
          return (g.periods || []).reduce(function (m, p) { return Math.max(m, p.to || 0); }, 0);
        }
        groups.slice().sort(function (a, b) { return latestTo(b) - latestTo(a); })
          .forEach(function (g) { listBox.appendChild(groupCard(g)); });
      } else {
        var ps = (groups[0] && groups[0].periods ? groups[0].periods : []).slice().sort(function (a, b) { return b.from - a.from; });
        ps.forEach(function (p) { listBox.appendChild(periodBlock(p, newestId)); });
      }
    } else {
      listBox.appendChild(setupCard());
    }
  }

  // ── 侧栏：排行榜 + 已总结记录 ─────────────────────────────────────────
  function renderLeaderboard() {
    var box = document.getElementById('leaderboard');
    box.innerHTML = '';
    box.appendChild(el('h4', null, home ? '群友发言数（全部群合并 · 按存档累计）' : '群友发言数（按存档累计）'));
    var map = {}, anonymous = 0;
    groups.forEach(function (g) {
      (g.leaderboard || []).forEach(function (r) {
        var name = String(r.name || '').trim();
        if (!name || name === '未知') { anonymous += (r.count || 0); return; }
        map[name] = (map[name] || 0) + r.count;
      });
    });
    var rows = Object.keys(map).map(function (k) { return { name: k, count: map[k] }; })
      .sort(function (a, b) { return b.count - a.count; }).slice(0, 20);
    if (!rows.length) { box.appendChild(el('p', 'empty', '暂无数据')); return; }
    var max = rows[0].count || 1;
    rows.forEach(function (r, i) {
      var row = el('div', 'lb-row');
      row.appendChild(el('span', 'rk', String(i + 1)));
      row.appendChild(el('span', 'nm', r.name));
      row.appendChild(el('span', 'ct', nf(r.count)));
      var bar = el('span', 'bar');
      var fill = el('i');
      fill.style.width = Math.max(3, Math.round(r.count / max * 100)) + '%';
      bar.appendChild(fill);
      row.appendChild(bar);
      box.appendChild(row);
    });
    if (anonymous) box.appendChild(el('p', 'empty', '另有 ' + nf(anonymous) + ' 条发言没能识别出发言人（未上榜）'));
  }

  function renderCoverage() {
    var box = document.getElementById('coverage');
    box.innerHTML = '';
    box.appendChild(el('h4', null, '已总结记录（哪些时间段被生成过）'));
    if (!allPeriods.length) { box.appendChild(el('p', 'empty', '暂无记录')); return; }
    var sorted = allPeriods.slice().sort(function (a, b) { return b.from - a.from; });
    var sum = el('div', 'cov-row');
    sum.appendChild(el('span', null, '共 ' + sorted.length + ' 期'));
    sum.appendChild(el('b', null, fmt(coveredFrom) + ' → ' + fmt(coveredTo)));
    box.appendChild(sum);
    sorted.slice(0, 30).forEach(function (p) {
      var row = el('div', 'cov-row clickable');
      var l = el('span', null, (home && p._g ? (p._g.label || '') + ' · ' : '') + (p.reason || ''));
      var b = el('b', null, fmt(p.scannedFrom || p.from) + ' ~ ' + fmt(p.scannedTo || p.to));
      row.appendChild(l);
      row.appendChild(b);
      row.addEventListener('click', function () { goTo(p); });
      box.appendChild(row);
    });
    if (sorted.length > 30) box.appendChild(el('p', 'empty', '仅显示最近 30 期'));
  }

  // ── 跳转 ──────────────────────────────────────────────────────────────
  function goTo(p) {
    if (home) {
      var g = p._g;
      if (g && g.file) location.href = g.file + '#p-' + p.id;
      return;
    }
    if (q.value) { q.value = ''; applySearch(); }
    var node = document.getElementById('p-' + p.id);
    if (!node) return;
    node.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    node.classList.add('flash');
    setTimeout(function () { node.classList.remove('flash'); }, 1600);
  }

  // ── 搜索 ──────────────────────────────────────────────────────────────
  var q = document.getElementById('q');
  var qInfo = document.getElementById('qInfo');
  function setQInfo(t) { qInfo.textContent = t || ''; }
  function haystack(p, g) {
    if (!p._hay) {
      var parts = [p.summaryShort || '', p.summary || '', fmtFull(p.from), p.reason || ''];
      if (g) parts.push(g.label || '');
      (p.messagesPreview || []).forEach(function (m) { parts.push(m.who || '', m.text || ''); });
      p._hay = parts.join('\n').toLowerCase();
    }
    return p._hay;
  }
  function applySearch() {
    var term = q.value.trim().toLowerCase();
    var shown = 0;
    if (home) {
      Array.prototype.forEach.call(listBox.querySelectorAll('.gcard'), function (card) {
        var ck = card.getAttribute('data-ck');
        var g = null;
        groups.forEach(function (x) { if (x.chatKey === ck) g = x; });
        var ok = !term || (g && (g.label || '').toLowerCase().indexOf(term) >= 0) ||
          (g && (g.periods || []).some(function (p) { return haystack(p, g).indexOf(term) >= 0; }));
        card.classList.toggle('hidden', !ok);
        if (ok) shown += 1;
      });
    } else {
      Array.prototype.forEach.call(listBox.querySelectorAll('.period'), function (card) {
        var id = card.getAttribute('data-id');
        var p = null;
        (groups[0].periods || []).forEach(function (x) { if (x.id === id) p = x; });
        var ok = !term || (p && haystack(p, groups[0]).indexOf(term) >= 0);
        card.classList.toggle('hidden', !ok);
        if (ok) shown += 1;
      });
    }
    // 曲线上不匹配的点变暗
    Object.keys(pointEls).forEach(function (id) {
      var p = null;
      allPeriods.forEach(function (x) { if (x.id === id) p = x; });
      var ok = !term || (p && haystack(p, p._g).indexOf(term) >= 0);
      pointEls[id].classList.toggle('dim', !ok);
      var lbl = document.querySelector('#curve .lbl[data-pid="' + id + '"]');
      if (lbl) lbl.classList.toggle('dim', !ok);
    });
    setQInfo(term ? shown + ' 条结果' : '');
  }
  q.addEventListener('input', debounce(applySearch, 130));

  // ── 回到顶部 + 阅读进度 ───────────────────────────────────────────────
  var toTop = document.getElementById('toTop');
  var bar = toTop ? toTop.querySelector('.bar') : null;
  var progressFill = document.getElementById('progressFill');
  var RING_LEN = 2 * Math.PI * 21.5;      // 与模板里的 r=21.5 对应
  if (bar) bar.setAttribute('stroke-dasharray', '0 ' + RING_LEN.toFixed(2));

  function scrollProgress() {
    var doc = document.documentElement;
    var max = (doc.scrollHeight || 0) - (window.innerHeight || 0);
    var y = window.scrollY || doc.scrollTop || 0;
    return max > 8 ? Math.min(1, Math.max(0, y / max)) : 0;
  }
  var lastShown = null;
  function onScroll() {
    var y = window.scrollY || document.documentElement.scrollTop || 0;
    var pct = scrollProgress();
    if (progressFill) progressFill.style.width = (pct * 100).toFixed(2) + '%';
    if (bar) bar.setAttribute('stroke-dasharray', (RING_LEN * pct).toFixed(2) + ' ' + RING_LEN.toFixed(2));
    var show = y > 420;
    if (show !== lastShown) {
      lastShown = show;
      if (toTop) toTop.classList.toggle('on', show);
    }
  }
  function toTopNow() {
    var y = window.scrollY || document.documentElement.scrollTop || 0;
    try {
      window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
    } catch (e) { window.scrollTo(0, 0); }
    if (!reduced && y > 2600) toast('正在回到顶部…');
  }
  if (toTop) {
    toTop.addEventListener('click', toTopNow);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', debounce(onScroll, 120));
  } else if (progressFill) {
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  // ── 导出 PDF（浏览器打印对话框）─────────────────────────────────────
  var printBtn = document.getElementById('printBtn');
  if (printBtn) printBtn.addEventListener('click', function () { window.print(); });

  // ── 键盘：/ 搜索、t 回顶、Esc 失焦 ────────────────────────────────────
  document.addEventListener('keydown', function (ev) {
    var tag = (ev.target && ev.target.tagName) || '';
    var typing = tag === 'INPUT' || tag === 'TEXTAREA' || (ev.target && ev.target.isContentEditable);
    if (ev.key === 'Escape') { if (typing && ev.target.blur) ev.target.blur(); hideTip(); return; }
    if (typing || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (ev.key === '/') { ev.preventDefault(); q.focus(); q.select(); return; }
    if (ev.key === 't' || ev.key === 'T' || ev.key === 'Home') {
      if (ev.key === 'Home') { ev.preventDefault(); toTopNow(); return; }
      if (toTop && toTop.classList.contains('on')) { ev.preventDefault(); toTopNow(); }
    }
  });

  // ── 启动 ──────────────────────────────────────────────────────────────
  renderCards();
  renderLeaderboard();
  renderCoverage();
  buildCurve();
  window.addEventListener('resize', debounce(buildCurve, 160));
  applySearch();

  // 带 #p-xxx 打开（从首页跳过来）：滚到位并高亮
  if (location.hash && location.hash.indexOf('#p-') === 0) {
    setTimeout(function () {
      var node = document.getElementById(location.hash.slice(1));
      if (node) {
        node.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
        node.classList.add('flash');
        setTimeout(function () { node.classList.remove('flash'); }, 1800);
      }
    }, 60);
  }
})();
`;

// ── 页面壳 ──────────────────────────────────────────────────────────────────
/**
 * 渲染一张完整页面。
 * @param {object} o
 * @param {'home'|'group'} o.mode
 * @param {object} o.data   页面数据（会内联进 <script id="tl-data">）
 * @param {string} [o.css]  覆盖样式（默认 SITE_CSS）
 * @param {string} [o.client] 覆盖脚本（默认 SITE_CLIENT）
 */
export function renderPage({ mode, data, css, client }) {
  const payload = JSON.stringify(data)
    .replace(/&/g, '\\u0026').replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
  const title = escHtml(data.title || '群聊时间线');
  return `<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<meta name="color-scheme" content="light dark" />
<meta name="generator" content="qq-agent plugin ${PLUGIN_ID} v${SITE_VERSION}" />
<title>${title}</title>
<style>
${css || SITE_CSS}
</style>
</head>
<body data-mode="${mode}">
${data.publicShare ? `<div class="sharebar"><span class="sharebar-tag">对外分享</span><span>${escHtml(data.publicShare.banner || '只读页面')}</span><a href="${escHtml(data.publicShare.backUrl || '/')}">← 分享首页</a></div>` : ''}
<div class="progress" aria-hidden="true"><i id="progressFill"></i></div>
<header class="topbar">
  <a class="brand" href="home.html"><span class="logo">◈</span><span>${title}</span></a>
  <nav class="groupnav" id="groupNav" aria-label="群导航"></nav>
  <div class="tools">
    <span class="lab">跳转日期</span>
    <input type="date" id="dateJump" aria-label="跳转到指定日期" />
    <input type="search" id="q" placeholder="搜索总结 / 群友 / 消息…  (/)" aria-label="搜索" autocomplete="off" />
    <span id="qInfo" class="num" role="status" aria-live="polite"></span>
    <button type="button" class="btn-ghost" id="printBtn" title="打印或另存为 PDF">导出 PDF</button>
  </div>
</header>
<div class="datechips" id="dateChips"></div>
<main>
  <section class="hero">
    <h1 id="pageTitle"></h1>
    <p class="sub" id="pageSub"></p>
    <div class="stats" id="stats"></div>
  </section>
  <section class="curve-wrap">
    <div class="cap" id="cap"></div>
    <svg id="curve" role="img" aria-label="每期消息量曲线"></svg>
    <div class="tip" id="tip" role="tooltip"></div>
  </section>
  <div class="grid-main">
    <div class="col" id="list"></div>
    <aside class="side">
      <div class="panel" id="leaderboard"></div>
      <div class="panel" id="coverage"></div>
      <div class="panel">
        <h4>快捷键</h4>
        <div class="cov-row"><span>聚焦搜索</span><b><span class="kbd">/</span></b></div>
        <div class="cov-row"><span>回到顶部</span><b><span class="kbd">T</span> / <span class="kbd">Home</span></b></div>
        <div class="cov-row"><span>关闭搜索 / 浮层</span><b><span class="kbd">Esc</span></b></div>
      </div>
    </aside>
  </div>
  <p class="foot">
    静态页面 · 数据源 site/data.json · 每期原始记录见各期「导出 JSON」
    <span class="sep">·</span>由插件 ${PLUGIN_ID} v${SITE_VERSION} 生成
  </p>
</main>
<button type="button" class="totop" id="toTop" title="回到顶部（快捷键 T）" aria-label="回到顶部">
  <svg class="ring" viewBox="0 0 46 46" aria-hidden="true">
    <circle class="trk" cx="23" cy="23" r="21.5"></circle>
    <circle class="bar" cx="23" cy="23" r="21.5"></circle>
  </svg>
  <span class="core" aria-hidden="true">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M12 19V5"></path><path d="M5 12l7-7 7 7"></path>
    </svg>
  </span>
  <span class="txt">回到顶部</span>
</button>
<div class="toast" id="toast" role="status" aria-live="polite"></div>
<script id="tl-data" type="application/json">${payload}</script>
<script>
${client || SITE_CLIENT}
</script>
</body></html>
`;
}

// 说明：样式组装（基础样式 + site.css 补丁层）在 index.js 里，不在这里。
// 原因是热重载的模块缓存 —— 详见 index.js 文件头的 ⚠️ 说明。
// 本文件只负责「页面长什么样」：SITE_CSS / SITE_CLIENT / renderPage / escHtml。
