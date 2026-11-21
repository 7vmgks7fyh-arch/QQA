/* 播放场景（2026-11-11 v3）
   · 开始播放 → 首页左栏（欢迎语 / 角色卡 / 开关）和右栏（会话 / 情绪 / 入口 / 歌词卡）一块一块缓缓淡出，
     原位浮现：左边圆形黑胶播放器，右边滚动歌词。暂停 / 播完 → 反过来，两栏按顺序缓缓回来。
   · 唱片：外圈胶片慢转，中间是一个小舞台 —— 顶部跑道上那个小人（按当前角色选精灵图）在圈里原地跑，
     脚下一圈跑道刻度往后转；外面一道进度环，唱臂落在盘上。
   · 歌词：一行一行错开滑动（上面的先走），当前句从左到右填色，左边一根随响度伸缩的光条，整句随低音轻轻鼓一下。
   · 对话框：播放时换成更通透的深色玻璃，顶边一道随节拍亮起来的光线，边框颜色跟着低音呼吸。
   · 律动读 HomeMusicPulse.bass / level（home-music-pulse.js）；「律动」关掉或系统开了减少动态效果时就是静态的。
   · 不改播放逻辑：点唱片 = 代点原来的播放键；歌词读 HomeMusicLyrics.getRows()，点某一句可以跳过去。
   · 只在首页、窗口够宽、没开侧面板时生效；只有场景开着且页面可见时才跑 rAF，每帧只改三个元素上的 CSS 变量。 */
(() => {
'use strict';
const audio = document.querySelector('#music-audio');
const panel = document.querySelector('.music-player');
const lobby = document.getElementById('view-lobby');
const colL = document.querySelector('.wl-intro');
const colR = document.querySelector('#hd-right');
const composer = document.querySelector('.companion-composer');
if (!audio || !panel || !lobby || !colL || !colR) return;
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const wide = matchMedia('(min-width: 1100px) and (min-height: 600px)');
const EASE = 'cubic-bezier(.16,1,.3,1)';
const SPRITES = { deepseek: 'blue_maid', claude: 'orange_victorian', gpt: 'white_dragon', qwen: 'blue_hanfu' };

const style = document.createElement('style');
style.textContent = `
/* ── 两栏：一块一块地退场 / 回场（只在切换那一两秒里接管它们的 transition） ── */
body.vy-anim .wl-intro>*,body.vy-anim #hd-right>*{transition:opacity .8s ${EASE} calc(var(--vy-i,0) * 70ms),transform 1s ${EASE} calc(var(--vy-i,0) * 70ms),visibility 0s linear 0s!important}
body.vy-on .wl-intro>*,body.vy-on #hd-right>*{opacity:0!important;visibility:hidden;pointer-events:none!important;transition:opacity .7s ease calc(var(--vy-i,0) * 60ms),transform .9s ${EASE} calc(var(--vy-i,0) * 60ms),visibility 0s linear 1.2s!important}
body.vy-on .wl-intro>*{transform:translate3d(-18px,0,0)}
body.vy-on #hd-right>*{transform:translate3d(18px,0,0)}
body.vy-on .wl-intro,body.vy-on #hd-right{pointer-events:none!important}
body.vy-on #hd-right{overflow:visible}
body.vy-on .lyr-stage{opacity:0!important}

/* ── 浮现的两块 ── */
.vy-side{position:fixed;z-index:3;box-sizing:border-box;pointer-events:none;opacity:0;visibility:hidden;color:#fff;user-select:none;
  font-family:var(--hd-head,"Noto Sans SC","PingFang SC","Microsoft YaHei UI",sans-serif);--acc:var(--ab-acc,#6cc6ff);--vy-beat:0;--vy-lvl:0;
  transition:opacity .6s ease,visibility 0s linear .6s}
body.vy-on .vy-side{opacity:1;visibility:visible;pointer-events:auto;transition:opacity 1.3s ${EASE} .5s,visibility 0s}
/* 搜歌面板开着时（home-music-search.js 给 body 加的记号），右边歌词让开，不压在面板上 */
body.music-dialog-open .vy-right{opacity:0!important;visibility:hidden!important;pointer-events:none!important;transition:opacity .35s ease,visibility 0s linear .35s!important}

/* ── 左：圆形播放器 ── */
.vy-left{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:26px;--d:min(276px,80%)}
.vy-deck{position:relative;width:var(--d);aspect-ratio:1;transform:translate3d(0,22px,0) scale(.86);transition:transform .7s ease}
body.vy-on .vy-deck{transform:none;transition:transform 1.6s ${EASE} .5s}
/* 身后的光晕：随低音亮一下、涨一点 */
.vy-halo{position:absolute;inset:-22%;border-radius:50%;pointer-events:none;opacity:calc(.5 + var(--vy-beat) * .5);transform:scale(calc(1 + var(--vy-beat) * .07));
  background:radial-gradient(circle closest-side,color-mix(in srgb,var(--acc) 30%,transparent),color-mix(in srgb,var(--acc) 9%,transparent) 55%,transparent 74%)}
/* 进度环 + 一圈细刻度 */
.vy-ring{position:absolute;inset:-7%;width:114%;height:114%;transform:rotate(-90deg);overflow:visible;pointer-events:none}
.vy-ring circle{fill:none}
.vy-ring .k{stroke:rgba(255,255,255,.2);stroke-width:1.5;stroke-dasharray:.12 1.5467}
.vy-ring .t{stroke:rgba(255,255,255,.1);stroke-width:.55}
.vy-ring .p{stroke:var(--acc);stroke-width:1.05;stroke-linecap:round;stroke-dasharray:100;stroke-dashoffset:calc(100 - var(--p,0));transition:stroke-dashoffset .35s linear;
  filter:drop-shadow(0 0 calc(2px + var(--vy-beat) * 5px) var(--acc))}
.vy-left .vy-disc{position:absolute;inset:0;width:100%;height:100%;min-width:0!important;padding:0!important;border:0!important;border-radius:50%!important;cursor:pointer;overflow:hidden;background:#05060a!important;
  -webkit-backdrop-filter:none!important;backdrop-filter:none!important;transform:scale(calc(1 + var(--vy-beat) * .014));
  box-shadow:0 26px 60px rgba(0,6,20,.62),0 0 0 1px rgba(255,255,255,.1),0 0 0 6px rgba(4,8,18,.5),0 0 0 7px rgba(255,255,255,.07)!important}
.vy-disc:focus-visible{outline:2px solid var(--acc);outline-offset:10px}
/* 胶片：细密纹路 + 两道不对称的拉丝，转起来才看得出在转 */
.vy-plate{position:absolute;inset:0;border-radius:50%;animation:vy-spin 18s linear infinite;animation-play-state:paused;
  background:
    conic-gradient(from 0deg,transparent 0 4%,rgba(255,255,255,.07) 9%,transparent 15% 46%,rgba(255,255,255,.045) 52%,transparent 59% 78%,rgba(255,255,255,.03) 82%,transparent 86%),
    repeating-radial-gradient(circle closest-side,#0a0b10 0,#0a0b10 .9%,#15171e 1.25%,#0a0b10 1.6%),
    #0a0b10}
.vy-left.spin .vy-plate{animation-play-state:running}
/* 固定不动的高光（光源不跟着转） */
.vy-gloss{position:absolute;inset:0;border-radius:50%;pointer-events:none;
  background:conic-gradient(from 300deg,transparent 0 5%,rgba(255,255,255,.2) 11%,rgba(190,225,255,.07) 16%,transparent 23% 52%,rgba(255,255,255,.13) 59%,transparent 67%),radial-gradient(circle closest-side,transparent 96.5%,rgba(255,255,255,.2) 98.5%,transparent 100%);
  -webkit-mask:radial-gradient(circle closest-side,transparent 63%,#000 64.5%);mask:radial-gradient(circle closest-side,transparent 63%,#000 64.5%)}
/* 中间的小舞台 */
.vy-hub{position:absolute;inset:18.5%;border-radius:50%;overflow:hidden;
  background:radial-gradient(120% 90% at 50% 8%,color-mix(in srgb,var(--acc) 46%,#16306a) 0,#0c1c44 46%,#050b1e 100%);
  box-shadow:0 0 0 1.5px color-mix(in srgb,var(--acc) 55%,#fff),0 0 0 5px rgba(3,6,14,.85),0 0 0 6px rgba(255,255,255,.1),inset 0 10px 26px rgba(255,255,255,.1),inset 0 -18px 30px rgba(0,4,18,.7)}
/* 脚下往后转的跑道刻度 */
.vy-track{position:absolute;inset:5%;border-radius:50%;animation:vy-spin 3.4s linear infinite;animation-play-state:paused;
  background:repeating-conic-gradient(color-mix(in srgb,var(--acc) 80%,#fff) 0 2.2deg,transparent 2.2deg 12deg);opacity:.55;
  -webkit-mask:radial-gradient(circle closest-side,transparent 92.5%,#000 93.5% 97.5%,transparent 98.5%);mask:radial-gradient(circle closest-side,transparent 92.5%,#000 93.5% 97.5%,transparent 98.5%)}
.vy-left.spin .vy-track{animation-play-state:running}
.vy-floor{position:absolute;left:26%;right:22%;bottom:14%;height:7%;border-radius:50%;background:radial-gradient(closest-side,rgba(0,4,16,.75),transparent);transform:scaleX(calc(1 - var(--vy-beat) * .18))}
.vy-speed{position:absolute;left:5%;width:22%;top:40%;height:32%;pointer-events:none}
.vy-speed i{position:absolute;right:0;height:1.5px;border-radius:2px;background:linear-gradient(90deg,transparent,rgba(255,255,255,.75));animation:vy-streak 1s linear infinite;animation-play-state:paused;opacity:0}
.vy-speed i:nth-child(1){top:8%;width:62%}.vy-speed i:nth-child(2){top:48%;width:88%;animation-delay:-.38s}.vy-speed i:nth-child(3){top:86%;width:50%;animation-delay:-.7s}
.vy-left.spin .vy-speed i{animation-play-state:running}
.vy-run{position:absolute;left:50%;bottom:7%;width:92%;aspect-ratio:1;margin-left:-44%;overflow:hidden;transform:translate3d(0,calc(var(--vy-beat) * -4%),0);filter:drop-shadow(0 3px 5px rgba(0,4,18,.55))}
.vy-run::before{content:"";display:block;width:800%;height:100%;background:var(--sprite) 0 0/100% 100% no-repeat;animation:vy-steps .62s steps(8,end) infinite;animation-play-state:paused}
.vy-left.spin .vy-run::before{animation-play-state:running}
.vy-shine{position:absolute;inset:0;border-radius:50%;pointer-events:none;background:linear-gradient(155deg,rgba(255,255,255,.2),transparent 34%)}
.vy-arm{position:absolute;right:-15%;top:-17%;width:30%;height:66%;transform-origin:62% 9%;transform:rotate(-30deg);transition:transform 1s ${EASE};filter:drop-shadow(5px 9px 7px rgba(0,0,0,.5));pointer-events:none}
.vy-left.spin .vy-arm{transform:rotate(2deg);transition:transform 1.5s ${EASE}}
.vy-meta{width:100%;text-align:center;transform:translate3d(0,12px,0);opacity:0;transition:opacity .4s ease,transform .4s ease}
body.vy-on .vy-meta{transform:none;opacity:1;transition:opacity 1.2s ${EASE} .85s,transform 1.4s ${EASE} .85s}
.vy-tag{display:inline-flex;align-items:center;gap:7px;margin-bottom:10px;font:600 9.5px/1 ui-monospace,"SF Mono",Consolas,monospace;letter-spacing:.32em;color:color-mix(in srgb,var(--acc) 75%,#fff);text-shadow:0 1px 8px rgba(0,8,24,.8)}
.vy-tag i{display:flex;align-items:flex-end;gap:2px;height:9px}
.vy-tag i b{width:2px;border-radius:1px;background:currentColor;height:calc(25% + var(--vy-lvl) * 75%)}
.vy-tag i b:nth-child(2){height:calc(40% + var(--vy-beat) * 60%)}.vy-tag i b:nth-child(3){height:calc(20% + var(--vy-lvl) * 55% + var(--vy-beat) * 25%)}
.vy-title{font-size:22px;font-weight:800;line-height:1.3;letter-spacing:.05em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-shadow:0 2px 14px rgba(0,8,24,.85)}
.vy-artist{margin-top:6px;font-size:12px;font-weight:500;letter-spacing:.24em;color:rgba(226,238,255,.68);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-shadow:0 1px 8px rgba(0,8,24,.8)}
.vy-time{margin-top:13px;display:inline-flex;align-items:center;gap:10px;font:500 11px/1 ui-monospace,"SF Mono",Consolas,monospace;font-variant-numeric:tabular-nums;color:rgba(226,238,255,.55)}
.vy-time::before,.vy-time::after{content:"";width:26px;height:1px;background:linear-gradient(90deg,transparent,rgba(226,238,255,.45))}
.vy-time::after{transform:scaleX(-1)}

/* ── 右：歌词 ── */
.vy-right{overflow:hidden;-webkit-mask:linear-gradient(to bottom,transparent,#000 17%,#000 72%,transparent);mask:linear-gradient(to bottom,transparent,#000 17%,#000 72%,transparent)}
.vy-lines{position:absolute;left:0;right:0;top:0;padding:0 6px 0 22px;--y:0px}
.vy-line{position:relative;padding:10px 0;font-size:21px;font-weight:800;line-height:1.4;letter-spacing:.035em;color:#fff;opacity:var(--o,.16);cursor:pointer;
  transform:translate3d(0,var(--y),0) scale(.88);transform-origin:0 50%;
  transition:transform 1s ${EASE} calc(var(--dl,0) * 45ms),opacity .8s ease calc(var(--dl,0) * 30ms)}
.vy-line.cur{opacity:1;transform:translate3d(0,var(--y),0) scale(1)}
.vy-tx{display:inline-block;transform-origin:0 60%;text-shadow:0 2px 10px rgba(0,8,24,.8)}
.vy-line.cur .vy-tx{color:transparent;text-shadow:none;-webkit-background-clip:text;background-clip:text;
  background-image:linear-gradient(90deg,#fff 0,color-mix(in srgb,var(--acc) 38%,#fff) var(--k,0%),rgba(255,255,255,.42) calc(var(--k,0%) + .01%),rgba(255,255,255,.42) 100%);
  transform:scale(calc(1 + var(--vy-beat) * .03));
  filter:drop-shadow(0 2px 6px rgba(0,8,24,.75)) drop-shadow(0 0 calc(5px + var(--vy-beat) * 16px) color-mix(in srgb,var(--acc) calc(34% + var(--vy-beat) * 50%),transparent))}
/* 当前句左边那根光条：高度跟响度，亮度跟低音 */
.vy-line::before{content:"";position:absolute;left:-16px;top:50%;width:3px;height:calc(26% + var(--vy-lvl) * 56%);border-radius:3px;transform:translate3d(0,-50%,0) scaleY(0);
  background:linear-gradient(180deg,#fff,var(--acc));box-shadow:0 0 calc(4px + var(--vy-beat) * 12px) var(--acc);opacity:calc(.55 + var(--vy-beat) * .45);transition:transform .6s ${EASE}}
.vy-line.cur::before{transform:translate3d(0,-50%,0) scaleY(1)}
.vy-line:not(.cur):hover{opacity:.8}
.vy-lines.static .vy-line{cursor:default;--o:.55;font-size:17px;font-weight:600}
.vy-lines.static .vy-line.cur{font-size:25px;font-weight:800}
.vy-lines.static .vy-line.cur .vy-tx{--k:100%}
.vy-right .vy-import{margin-top:14px;padding:8px 16px!important;border:1px solid rgba(255,255,255,.28);border-radius:999px!important;background:rgba(255,255,255,.08);color:#fff;font:600 12px/1 inherit;letter-spacing:.08em;cursor:pointer;transition:background .25s,border-color .25s}
.vy-import:hover{background:rgba(255,255,255,.16);border-color:var(--acc)}
.vy-import:focus-visible{outline:2px solid var(--acc);outline-offset:2px}

/* ── 对话框：播放时更通透，顶边一道随节拍亮的光线 ── */
#layout #view-lobby .companion-composer.companion-composer{--vy-beat:0;--vy-lvl:0}
#layout #view-lobby .companion-composer.companion-composer::after{content:"";position:absolute;left:7%;right:7%;top:-1px;height:2px;border-radius:2px;pointer-events:none;opacity:0;
  background:linear-gradient(90deg,transparent,color-mix(in srgb,var(--ab-acc,#6cc6ff) 80%,transparent) 22%,#fff 50%,color-mix(in srgb,var(--ab-acc,#6cc6ff) 80%,transparent) 78%,transparent);
  transform:scaleX(.3);transition:opacity .8s ease,transform 1s ${EASE}}
body.vy-on #layout #view-lobby .companion-composer.companion-composer{
  background:linear-gradient(180deg,rgba(14,28,60,.74),rgba(6,13,32,.9) 58%,rgba(3,8,22,.94))!important;
  border-color:color-mix(in srgb,var(--ab-acc,#6cc6ff) calc(26% + var(--vy-beat) * 46%),transparent)!important;
  box-shadow:0 24px 60px rgba(0,4,16,.55),0 0 0 1px rgba(255,255,255,.04),0 0 34px color-mix(in srgb,var(--ab-acc,#6cc6ff) 13%,transparent),inset 0 1px 0 rgba(255,255,255,.12),inset 0 -1px 0 rgba(0,0,0,.4)!important;
  transition:background 1.2s ease,box-shadow 1.2s ease!important}
body.vy-on #layout #view-lobby .companion-composer.companion-composer::after{opacity:calc(.35 + var(--vy-beat) * .65);transform:scaleX(calc(.55 + var(--vy-lvl) * .45));
  box-shadow:0 0 calc(6px + var(--vy-beat) * 16px) color-mix(in srgb,var(--ab-acc,#6cc6ff) calc(40% + var(--vy-beat) * 50%),transparent);transition:opacity .8s ease}
body.vy-on #view-lobby .companion-composer .companion-composer-head strong{border-color:color-mix(in srgb,var(--ab-acc,#6cc6ff) calc(40% + var(--vy-beat) * 45%),transparent)!important}
body.vy-on #view-lobby .companion-composer .mm.dock #music-play{box-shadow:0 0 calc(10px + var(--vy-beat) * 16px) color-mix(in srgb,var(--ab-acc,#6cc6ff) calc(45% + var(--vy-beat) * 40%),transparent)!important}

@keyframes vy-spin{to{transform:rotate(360deg)}}
@keyframes vy-steps{to{transform:translate3d(-100%,0,0)}}
@keyframes vy-streak{0%{transform:translate3d(40%,0,0);opacity:0}25%{opacity:.8}100%{transform:translate3d(-90%,0,0);opacity:0}}
@media (prefers-reduced-motion:reduce){
  .vy-plate,.vy-track,.vy-run::before,.vy-speed i{animation:none}
  body.vy-anim .wl-intro>*,body.vy-anim #hd-right>*,body.vy-on .wl-intro>*,body.vy-on #hd-right>*{transition:opacity .3s linear,visibility 0s linear .3s!important;transform:none!important}
  .vy-deck,.vy-meta,.vy-arm,.vy-line{transition-duration:.01s!important;transition-delay:0s!important}
}
`;
document.head.append(style);

const ARM = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 220" aria-hidden="true">
<defs><linearGradient id="vy-metal" x1="0" x2="1"><stop offset="0" stop-color="#8f98aa"/><stop offset=".45" stop-color="#f4f7fc"/><stop offset="1" stop-color="#7c8598"/></linearGradient></defs>
<circle cx="62" cy="18" r="15" fill="#10131b" stroke="rgba(255,255,255,.45)" stroke-width="1.2"/><circle cx="62" cy="18" r="9.5" fill="url(#vy-metal)"/><circle cx="62" cy="18" r="3.4" fill="#10131b"/>
<path d="M62 18 L52 150 L30 196" fill="none" stroke="#090b11" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M62 18 L52 150 L30 196" fill="none" stroke="url(#vy-metal)" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"/>
<rect x="14" y="183" width="24" height="35" rx="6" fill="#0e1118" stroke="url(#vy-metal)" stroke-width="1.6" transform="rotate(24 26 201)"/>
<rect x="19" y="206" width="14" height="4" rx="2" fill="var(--acc,#6cc6ff)" transform="rotate(24 26 201)"/></svg>`;

const left = document.createElement('section');
left.className = 'vy-side vy-left';
left.setAttribute('aria-label', '正在播放');
left.innerHTML = `
<div class="vy-deck">
  <div class="vy-halo"></div>
  <svg class="vy-ring" viewBox="0 0 100 100" aria-hidden="true"><circle class="k" cx="50" cy="50" r="49.4" pathLength="100"/><circle class="t" cx="50" cy="50" r="47" pathLength="100"/><circle class="p" cx="50" cy="50" r="47" pathLength="100"/></svg>
  <button type="button" class="vy-disc" aria-label="暂停" title="点唱片暂停">
    <span class="vy-plate"></span><span class="vy-gloss"></span>
    <span class="vy-hub"><span class="vy-track"></span><span class="vy-speed"><i></i><i></i><i></i></span><span class="vy-floor"></span><span class="vy-run"></span><span class="vy-shine"></span></span>
  </button>
  <div class="vy-arm">${ARM}</div>
</div>
<div class="vy-meta"><div class="vy-tag"><i><b></b><b></b><b></b></i>NOW PLAYING</div><div class="vy-title"></div><div class="vy-artist"></div><div><span class="vy-time"><span class="vy-cur">0:00</span><span>/</span><span class="vy-dur">0:00</span></span></div></div>`;
const right = document.createElement('section');
right.className = 'vy-side vy-right';
right.setAttribute('aria-label', '歌词');
right.innerHTML = '<div class="vy-lines"></div>';
document.body.append(left, right);

const disc = left.querySelector('.vy-disc'), ring = left.querySelector('.vy-ring .p'), runner = left.querySelector('.vy-run');
const elTitle = left.querySelector('.vy-title'), elArtist = left.querySelector('.vy-artist'), elCur = left.querySelector('.vy-cur'), elDur = left.querySelector('.vy-dur');
const lines = right.querySelector('.vy-lines');
[...colL.children].forEach((el, i) => el.style.setProperty('--vy-i', i));
[...colR.children].forEach((el, i) => el.style.setProperty('--vy-i', i));

/* ── 跑步小人：跟首页当前选中的角色走 ── */
function syncRunner() {
  const name = SPRITES[document.body.dataset.companion] || 'blue_maid';
  runner.style.setProperty('--sprite', `url('/assets/runners/${name}.png')`);
}
syncRunner();

/* ── 曲目信息 ── */
let track = { title: '', artist: '', local: false };
function syncMeta() {
  elTitle.textContent = track.title || audio.dataset.trackTitle || '正在播放';
  elArtist.textContent = track.local ? '本地音乐' : (track.artist || '');
}
audio.addEventListener('musictrackchange', (e) => {
  const d = e.detail || {};
  track = { title: d.title || '', artist: d.artist || '', local: !!d.local };
  rowsRef = null;
  syncMeta(); syncTime();
});
disc.addEventListener('click', () => panel.querySelector('#music-play')?.click());

/* ── 歌词 ── */
let rowsRef = null, rowsLen = -1, curIdx = -2, curEl = null;
const time = (v) => Number.isFinite(v) ? Math.floor(v / 60) + ':' + String(Math.floor(v % 60)).padStart(2, '0') : '0:00';
function buildLines() {
  const rows = window.HomeMusicLyrics?.getRows?.() || [];
  if (rows === rowsRef && rows.length === rowsLen) return rows;
  rowsRef = rows; rowsLen = rows.length; curIdx = -2; curEl = null;
  lines.replaceChildren();
  const add = (text, i) => {
    const el = document.createElement('div'); el.className = 'vy-line';
    const tx = document.createElement('span'); tx.className = 'vy-tx'; tx.textContent = text;
    el.append(tx); if (i != null) el.dataset.i = i; lines.append(el); return el;
  };
  if (rows.length) { lines.classList.remove('static'); rows.forEach((r, i) => add((r.text || '').trim() || '· · ·', i)); }
  else {
    lines.classList.add('static');
    add(track.title || audio.dataset.trackTitle || '正在播放');
    if (track.artist && !track.local) add(track.artist);
    const tip = add('这首歌还没有歌词');
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'vy-import'; btn.textContent = '导入 LRC 歌词';
    btn.onclick = () => window.HomeMusicLyrics?.requestImport?.({ key: audio.dataset.trackKey || '', title: audio.dataset.trackTitle || '' });
    tip.append(document.createElement('br'), btn);
  }
  return rows;
}
const FADE = [1, 0.5, 0.3, 0.2];
function syncLyrics(force) {
  const rows = buildLines(), t = audio.currentTime || 0;
  let i = 0;
  if (rows.length) { let lo = 0, hi = rows.length; while (lo < hi) { const m = (lo + hi) >> 1; if (rows[m].time <= t) lo = m + 1; else hi = m; } i = lo - 1; }
  if (i === curIdx && !force) return;
  curIdx = i;
  const kids = lines.children, at = Math.max(i, 0);
  for (let j = 0; j < kids.length; j++) {
    const el = kids[j], dist = Math.abs(j - at), isCur = rows.length ? j === i : j === 0;
    el.classList.toggle('cur', isCur);
    if (rows.length) {
      if (dist <= 9) { el.style.setProperty('--o', FADE[Math.min(dist, 3)]); el.style.setProperty('--dl', Math.min(9, Math.max(0, j - at + 3))); }
      else { el.style.removeProperty('--o'); el.style.setProperty('--dl', 0); }
    }
    if (!isCur && el === curEl) { el.style.removeProperty('--k'); el.style.removeProperty('--vy-beat'); el.style.removeProperty('--vy-lvl'); }
  }
  curEl = rows.length ? (kids[i] || null) : (kids[0] || null);
  const anchor = kids[at];
  if (anchor) lines.style.setProperty('--y', Math.round(right.clientHeight * 0.4 - (anchor.offsetTop + anchor.offsetHeight / 2)) + 'px');
}
lines.addEventListener('click', (e) => {
  const i = e.target.closest('.vy-line')?.dataset.i, rows = rowsRef || [];
  if (i == null || !rows[i] || !Number.isFinite(audio.duration)) return;
  audio.currentTime = Math.min(audio.duration - 0.1, rows[i].time + 0.01);
});
function syncTime() {
  const d = audio.duration, ok = Number.isFinite(d) && d > 0;
  ring.style.setProperty('--p', (ok ? audio.currentTime / d * 100 : 0).toFixed(2));
  elCur.textContent = time(audio.currentTime); elDur.textContent = time(ok ? d : 0);
  if (on) syncLyrics();
}

/* ── 律动：每帧只往唱片、当前歌词行、对话框上写变量 ── */
let raf = 0, lastBeat = -1, lastLvl = -1, lastK = -1;
function tick() {
  raf = 0;
  if (!on || document.hidden) return;
  const pulse = window.HomeMusicPulse, still = reduce.matches;
  const beat = still ? 0 : Math.min(1, pulse?.bass || 0), lvl = still ? 0 : Math.min(1, pulse?.level || 0);
  if (Math.abs(beat - lastBeat) > 0.012 || Math.abs(lvl - lastLvl) > 0.012) {
    lastBeat = beat; lastLvl = lvl;
    const b = beat.toFixed(3), l = lvl.toFixed(3);
    left.style.setProperty('--vy-beat', b); left.style.setProperty('--vy-lvl', l);
    if (curEl) { curEl.style.setProperty('--vy-beat', b); curEl.style.setProperty('--vy-lvl', l); }
    if (composer) { composer.style.setProperty('--vy-beat', b); composer.style.setProperty('--vy-lvl', l); }
  }
  const rows = rowsRef || [];
  if (curEl && rows.length && curIdx >= 0 && rows[curIdx]) {
    const start = rows[curIdx].time, end = rows[curIdx + 1]?.time ?? start + 5;
    const k = Math.min(1, Math.max(0, ((audio.currentTime || 0) - start) / Math.max(0.4, Math.min(end - start, 12))));
    if (Math.abs(k - lastK) > 0.004) { lastK = k; curEl.style.setProperty('--k', (k * 100).toFixed(1) + '%'); }
  }
  raf = requestAnimationFrame(tick);
}
function clearPulse() {
  cancelAnimationFrame(raf); raf = 0; lastBeat = lastLvl = lastK = -1;
  for (const el of [left, composer, curEl]) { el?.style.removeProperty('--vy-beat'); el?.style.removeProperty('--vy-lvl'); }
}

/* ── 场景切换 ── */
let on = false, timer = 0, animTimer = 0, spinTimer = 0;
function place() {
  const a = colL.getBoundingClientRect(), b = colR.getBoundingClientRect();
  if (!a.width || !b.width) return false;
  const bottom = Math.min(innerHeight - 16, b.bottom);
  Object.assign(left.style, { left: a.left + 'px', top: a.top + 'px', width: a.width + 'px', height: Math.max(360, a.height) + 'px' });
  Object.assign(right.style, { left: b.left + 'px', top: b.top + 'px', width: b.width + 'px', height: Math.max(240, bottom - b.top) + 'px' });
  return true;
}
function apply(next) {
  if (next === on) return;
  if (next && !place()) return;
  on = next;
  document.body.classList.add('vy-anim');
  clearTimeout(animTimer);
  animTimer = setTimeout(() => document.body.classList.remove('vy-anim'), 2000);
  document.body.classList.toggle('vy-on', on);
  clearTimeout(spinTimer);
  if (on) {
    syncRunner(); syncMeta(); rowsRef = null; syncTime(); syncLyrics(true);
    spinTimer = setTimeout(() => left.classList.add('spin'), reduce.matches ? 0 : 900);
    if (!raf) raf = requestAnimationFrame(tick);
  } else { left.classList.remove('spin'); clearPulse(); }
}
const wanted = () => !audio.paused && !audio.ended && !!audio.getAttribute('src') && lobby.classList.contains('active')
  && wide.matches && !document.body.classList.contains('workspace-panel-open');
/* 进场稍等一下（确认真的在播），退场多等一会儿（切歌时中间会暂停一下，不该闪回去） */
function schedule() {
  const next = wanted();
  clearTimeout(timer);
  if (next === on) return;
  timer = setTimeout(() => apply(wanted()), next ? 260 : 750);
}
for (const ev of ['play', 'playing', 'pause', 'ended', 'emptied']) audio.addEventListener(ev, schedule);
for (const ev of ['timeupdate', 'seeked', 'durationchange', 'loadedmetadata']) audio.addEventListener(ev, syncTime);
document.addEventListener('musiclyricsupdated', () => { rowsRef = null; if (on) syncLyrics(true); });
document.addEventListener('musiclyricsready', () => { rowsRef = null; });
document.addEventListener('workspace-tabchange', () => setTimeout(schedule, 50));
document.addEventListener('visibilitychange', () => { if (on && !document.hidden && !raf) raf = requestAnimationFrame(tick); });
new MutationObserver(schedule).observe(lobby, { attributes: true, attributeFilter: ['class'] });
new MutationObserver(() => { syncRunner(); schedule(); }).observe(document.body, { attributes: true, attributeFilter: ['class', 'data-companion'] });
wide.addEventListener('change', schedule);
addEventListener('resize', () => { if (on) { place(); syncLyrics(true); } });
schedule();

window.HomeMusicVinyl = { get active() { return on; }, refresh: schedule };
})();
