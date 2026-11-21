/* 搜歌面板换装（2026-11-11）：只改 home-music-player.js 里那个 .music-dialog 的样子，搜索 / 收藏 / 本地曲库的逻辑一行不动。
   · 深色玻璃面板、带搜索图标的一体式搜索框、胶囊分段按钮、带悬停高亮的歌曲行、正在播放的那一行高亮。
   · 面板开着时给 body 加 music-dialog-open —— 播放场景右边的歌词（home-music-vinyl.js）据此让开，不再压在面板上。 */
(() => {
'use strict';
const dialog = document.querySelector('#view-lobby>.music-dialog');
const audio = document.querySelector('#music-audio');
if (!dialog || !audio) return;
const results = dialog.querySelector('.music-results');
const D = '#layout #view-lobby>.music-dialog.music-dialog';
const ACC = 'var(--ab-acc,#6cc6ff)';
const EASE = 'cubic-bezier(.16,1,.3,1)';
const SEARCH_ICON = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#9fb4d6" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>')}")`;

const style = document.createElement('style');
style.textContent = `
${D}{top:104px;width:min(480px,90vw);height:min(548px,calc(100vh - 292px));min-height:340px;padding:22px 20px 14px;overflow:hidden;border-radius:24px;
  border:1px solid color-mix(in srgb,${ACC} 24%,rgba(255,255,255,.08));color:#eaf2ff;
  background:linear-gradient(180deg,rgba(14,27,58,.97),rgba(6,12,30,.985) 62%,rgba(4,9,24,.99));
  box-shadow:0 34px 90px rgba(0,3,14,.7),0 0 0 1px rgba(255,255,255,.03),0 0 56px color-mix(in srgb,${ACC} 11%,transparent),inset 0 1px 0 rgba(255,255,255,.12);
  -webkit-backdrop-filter:none;backdrop-filter:none;font-family:var(--hd-head,"Noto Sans SC","PingFang SC","Microsoft YaHei UI",sans-serif);animation:msd-in .5s ${EASE}}
${D}[hidden]{display:none}
${D}::before{content:"";position:absolute;left:0;right:0;top:0;height:150px;pointer-events:none;background:radial-gradient(70% 100% at 50% 0,color-mix(in srgb,${ACC} 20%,transparent),transparent 72%)}
${D}::after{content:"";position:absolute;left:12%;right:12%;top:-1px;height:1px;pointer-events:none;background:linear-gradient(90deg,transparent,color-mix(in srgb,${ACC} 85%,#fff),transparent)}
${D}>*{position:relative}

${D} header{align-items:flex-start;font-size:19px;font-weight:800;letter-spacing:.04em;line-height:1.25}
${D} header>span{display:flex;flex-direction:column;gap:7px}
${D} header>span::before{content:"MUSIC · LIBRARY";font:600 9.5px/1 ui-monospace,"SF Mono",Consolas,monospace;letter-spacing:.34em;color:color-mix(in srgb,${ACC} 78%,#fff)}
${D} #music-close{width:32px;height:32px;min-width:0;padding:0;border-radius:50%;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.06);color:rgba(226,238,255,.8);font-size:12px;line-height:1;
  box-shadow:none;transition:transform .35s ${EASE},background .25s,color .25s,border-color .25s}
${D} #music-close:hover{transform:rotate(90deg);background:rgba(255,255,255,.14);color:#fff;border-color:color-mix(in srgb,${ACC} 60%,transparent)}

${D} .music-search{position:relative;display:block;margin:18px 0 12px}
${D} .music-search input{display:block;width:100%;box-sizing:border-box;height:46px;padding:0 96px 0 44px;border-radius:15px!important;border:1px solid rgba(255,255,255,.11)!important;color:#fff!important;font-size:13.5px;letter-spacing:.02em;
  background:rgba(255,255,255,.055) ${SEARCH_ICON} 15px 50%/17px 17px no-repeat!important;box-shadow:inset 0 1px 0 rgba(255,255,255,.05);outline:none;transition:border-color .25s,box-shadow .25s,background-color .25s}
${D} .music-search input::placeholder{color:rgba(190,208,238,.45)}
${D} .music-search input:focus{border-color:color-mix(in srgb,${ACC} 70%,transparent)!important;background-color:rgba(255,255,255,.08)!important;box-shadow:0 0 0 4px color-mix(in srgb,${ACC} 15%,transparent),inset 0 1px 0 rgba(255,255,255,.06)}
${D} .music-search button{position:absolute;right:6px;top:6px;height:34px;min-width:0;padding:0 18px;border:0!important;border-radius:11px!important;background:linear-gradient(135deg,color-mix(in srgb,${ACC} 78%,#fff),${ACC})!important;color:#04101f!important;
  font-size:12.5px;font-weight:800;letter-spacing:.12em;box-shadow:0 6px 18px color-mix(in srgb,${ACC} 34%,transparent);transition:transform .2s,filter .2s}
${D} .music-search button:hover{filter:brightness(1.08);transform:translateY(-1px)}
${D} .music-search button:active{transform:scale(.96)}

${D} .music-tools{gap:8px;margin-bottom:4px;font-size:10.5px;color:rgba(180,198,228,.5)}
${D} .music-tools button{height:30px;min-width:0;padding:0 14px;border-radius:999px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.05);color:rgba(226,238,255,.82);font-size:12px;font-weight:600;letter-spacing:.04em;
  box-shadow:none;transition:background .25s,border-color .25s,color .25s}
${D} .music-tools button:hover{background:rgba(255,255,255,.1);color:#fff}
${D} .music-tools button[aria-pressed=true]{background:color-mix(in srgb,${ACC} 18%,transparent);border-color:color-mix(in srgb,${ACC} 62%,transparent);color:#fff;box-shadow:0 0 16px color-mix(in srgb,${ACC} 18%,transparent)}
${D} .music-tools>span{margin-left:auto;white-space:nowrap}

${D} .music-status{padding:14px 2px 8px;font-size:11px;letter-spacing:.06em;color:rgba(190,208,238,.62)}
${D} .music-results{margin:0 -8px;padding:0 8px 4px;scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.16) transparent}
${D} .music-results::-webkit-scrollbar{width:6px}
${D} .music-results::-webkit-scrollbar-thumb{border-radius:6px;background:rgba(255,255,255,.14)}
${D} .music-result{gap:12px;padding:8px 10px;border:0;border-radius:14px;transition:background .25s}
${D} .music-result+.music-result{margin-top:2px}
${D} .music-result:hover{background:rgba(255,255,255,.055)}
${D} .music-result.is-playing{background:linear-gradient(90deg,color-mix(in srgb,${ACC} 17%,transparent),color-mix(in srgb,${ACC} 5%,transparent));box-shadow:inset 0 0 0 1px color-mix(in srgb,${ACC} 34%,transparent)}
${D} .music-result .song-art{width:44px;height:44px;border-radius:11px;box-shadow:0 4px 12px rgba(0,4,16,.45),0 0 0 1px rgba(255,255,255,.08)}
${D} .music-result .song-art.blank{font-size:17px;color:#fff;background:linear-gradient(135deg,color-mix(in srgb,${ACC} 70%,#2a3f8f),#3b2f7a)}
${D} .song-copy strong{font-size:13.5px;font-weight:600;letter-spacing:.02em;color:#f2f6ff}
${D} .music-result.is-playing .song-copy strong{color:color-mix(in srgb,${ACC} 55%,#fff)}
${D} .song-copy small{margin-top:5px;font-size:11px;color:rgba(180,198,228,.58)}
${D} .music-result button{flex:none;height:30px;min-width:0;padding:0 12px;border-radius:999px;border:1px solid rgba(255,255,255,.1);background:transparent;color:rgba(214,228,250,.7);font-size:11.5px;font-weight:600;
  box-shadow:none;transition:background .2s,color .2s,border-color .2s,transform .15s}
${D} .music-result button:hover:not(:disabled){background:rgba(255,255,255,.09);color:#fff}
${D} .music-result button:active:not(:disabled){transform:scale(.94)}
${D} .music-result button[data-music-action=play]{padding:0 15px;border:0;background:${ACC};color:#04101f;font-weight:800;letter-spacing:.08em}
${D} .music-result button[data-music-action=play]:hover:not(:disabled){background:${ACC};color:#04101f;filter:brightness(1.1)}
${D} .music-result button[data-music-action=play]:disabled{opacity:.3}
${D} .music-result button.music-fav{width:30px;padding:0;font-size:14px;color:#ffb3cf}
${D} .music-result button.music-fav[aria-pressed=true]{color:#ff5c8a!important;border-color:rgba(255,92,138,.5)!important;background:rgba(255,92,138,.14)!important}
${D} .music-result a{flex:none;font-size:11.5px;color:color-mix(in srgb,${ACC} 75%,#fff);text-decoration:none}
${D} .music-result a:hover{text-decoration:underline}
${D} .music-credit{margin-top:8px;padding-top:10px;border-top:1px solid rgba(255,255,255,.07);font-size:10px;line-height:1.7;color:rgba(170,188,220,.42)}
${D} :is(button,input,a):focus-visible{outline:2px solid ${ACC};outline-offset:2px}
@keyframes msd-in{from{opacity:0;transform:translate3d(0,14px,0) scale(.97)}}
@media (prefers-reduced-motion:reduce){${D}{animation:none}${D} #music-close:hover{transform:none}}
`;
document.head.append(style);

/* theme-vn.css 在一个 @layer 里给所有 input 写了 background !important（分层里的 !important 比这里的样式表优先），
   只有行内 !important 压得过它，所以搜索框的底色写在行内 */
const query = dialog.querySelector('#music-query');
if (query) {
  query.style.setProperty('background', `rgba(255,255,255,.06) ${SEARCH_ICON} 15px 50%/17px 17px no-repeat`, 'important');
  query.style.setProperty('color', '#fff', 'important');
}

/* 面板开 / 关 → body 上留个记号 */
const syncOpen = () => document.body.classList.toggle('music-dialog-open', !dialog.hidden);
new MutationObserver(syncOpen).observe(dialog, { attributes: true, attributeFilter: ['hidden'] });
syncOpen();

/* 正在播放的那一行 */
function mark() {
  const key = audio.dataset.trackKey || '', live = !!audio.getAttribute('src');
  for (const row of results?.children || []) row.classList.toggle('is-playing', live && !!key && row.dataset.trackKey === key);
}
if (results) new MutationObserver(mark).observe(results, { childList: true });
audio.addEventListener('musictrackchange', () => Promise.resolve().then(mark));
audio.addEventListener('emptied', mark);
mark();
})();
