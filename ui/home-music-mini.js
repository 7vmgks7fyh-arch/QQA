/* 毛玻璃迷你播放条（2026-11-03）：照用户喜欢的那种浅色磨砂播放条重排首页播放器。
   · 不改播放逻辑：把 home-music-player.js 里原有的按钮 / 进度条 / 音量条搬进新布局，id 和事件都不变。
   · 右栏只有 342px 宽，排成两行：上面是封面 + 歌名 / 歌手 — 专辑 + PREVIEW 角标 + 收藏，下面是控制键。
   · 图标用 CSS mask 画，按 aria-label / aria-pressed 切换，所以播放器改 textContent 也不会把图标冲掉。 */
(() => {
'use strict';
const panel = document.querySelector('.music-player');
const audio = document.querySelector('#music-audio');
if (!panel || !audio) return;
const $ = (s) => panel.querySelector(s);

const stroke = (d, w = 1.9) => `<path d="${d}" fill="none" stroke="#000" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const fill = (d) => `<path d="${d}" fill="#000"/>`;
const icon = (body) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${body}</svg>`)}")`;
const I = {
  prev: icon(fill('M11.5 6.2v11.6L3.2 12zM21 6.2v11.6L12.7 12z')),
  next: icon(fill('M3 6.2v11.6l8.3-5.8zM12.5 6.2v11.6l8.3-5.8z')),
  play: icon(fill('M7.5 4.6c0-.8.9-1.3 1.6-.9l11 6.9c.6.4.6 1.4 0 1.8l-11 6.9c-.7.4-1.6-.1-1.6-.9z')),
  pause: icon(fill('M6.5 4.5h3.6c.4 0 .7.3.7.7v13.6c0 .4-.3.7-.7.7H6.5a.7.7 0 0 1-.7-.7V5.2c0-.4.3-.7.7-.7zM13.9 4.5h3.6c.4 0 .7.3.7.7v13.6c0 .4-.3.7-.7.7h-3.6a.7.7 0 0 1-.7-.7V5.2c0-.4.3-.7.7-.7z')),
  shuffle: icon(stroke('M3 7h3.2c2 0 3.2 1 4.3 2.7l2.6 4.1c1.1 1.7 2.3 2.7 4.3 2.7H21M3 17h3.2c1.4 0 2.4-.5 3.2-1.4M14.3 8.4c.8-.9 1.8-1.4 3.1-1.4H21M18.6 4.6 21 7l-2.4 2.4M18.6 14.1 21 16.5l-2.4 2.4')),
  repeat: icon(stroke('M4 11.5V10a3.6 3.6 0 0 1 3.6-3.6H19.5M17 3.9l2.5 2.5L17 8.9M20 12.5V14a3.6 3.6 0 0 1-3.6 3.6H4.5M7 20.1l-2.5-2.5L7 15.1')),
  heart: icon(stroke('M12 19.6s-7.2-4.4-7.2-9.7A4.1 4.1 0 0 1 12 7.6a4.1 4.1 0 0 1 7.2 2.3c0 5.3-7.2 9.7-7.2 9.7z', 1.8)),
  heartOn: icon(fill('M12 20.4c-.2 0-.4 0-.5-.1-.3-.2-7.7-4.8-7.7-10.4a5 5 0 0 1 8.2-3.8 5 5 0 0 1 8.2 3.8c0 5.6-7.4 10.2-7.7 10.4-.1.1-.3.1-.5.1z')),
  spark: icon(fill('M11 2.8c.2-.7 1.1-.7 1.3 0l1.3 4.4c.2.6.6 1 1.2 1.2l4.4 1.3c.7.2.7 1.1 0 1.3l-4.4 1.3c-.6.2-1 .6-1.2 1.2l-1.3 4.4c-.2.7-1.1.7-1.3 0l-1.3-4.4c-.2-.6-.6-1-1.2-1.2L3 11c-.7-.2-.7-1.1 0-1.3l4.3-1.3c.6-.2 1-.6 1.2-1.2zM18.6 15.6c.1-.4.6-.4.7 0l.4 1.3c.1.2.2.3.4.4l1.3.4c.4.1.4.6 0 .7l-1.3.4c-.2.1-.3.2-.4.4l-.4 1.3c-.1.4-.6.4-.7 0l-.4-1.3c-.1-.2-.2-.3-.4-.4l-1.3-.4c-.4-.1-.4-.6 0-.7l1.3-.4c.2-.1.3-.2.4-.4z')),
  list: icon(stroke('M9 6.5h11.5M9 12h11.5M9 17.5h11.5') + stroke('M4.2 6.5h.01M4.2 12h.01M4.2 17.5h.01', 2.8)),
  volume: icon(fill('M3.5 9.3c0-.5.4-.9.9-.9h2.9l4.3-3.6c.6-.5 1.4-.1 1.4.7v13c0 .8-.8 1.2-1.4.7l-4.3-3.6H4.4a.9.9 0 0 1-.9-.9z') + stroke('M16 9a4.2 4.2 0 0 1 0 6M18.8 6.4a8 8 0 0 1 0 11.2', 1.8)),
  mute: icon(fill('M3.5 9.3c0-.5.4-.9.9-.9h2.9l4.3-3.6c.6-.5 1.4-.1 1.4.7v13c0 .8-.8 1.2-1.4.7l-4.3-3.6H4.4a.9.9 0 0 1-.9-.9z') + stroke('M16.5 9.5l5 5M21.5 9.5l-5 5', 1.8))
};

const style = document.createElement('style');
style.textContent = `
#view-lobby .music-player.mm{box-sizing:border-box;width:100%!important;height:auto!important;min-height:0!important;padding:10px 12px 8px!important;border-radius:18px!important;color:#1d1d1f;
  background:linear-gradient(180deg,rgba(248,249,252,.86),rgba(229,233,241,.8))!important;-webkit-backdrop-filter:blur(22px) saturate(1.8);backdrop-filter:blur(22px) saturate(1.8);
  border:1px solid rgba(255,255,255,.7)!important;box-shadow:0 12px 30px rgba(0,10,30,.34),inset 0 1px 0 #fff,inset 0 -1px 0 rgba(0,0,0,.06)!important;font-family:-apple-system,"SF Pro Text","PingFang SC","Microsoft YaHei UI",sans-serif}
#view-lobby .music-player.mm.pulse-on{border-color:rgba(255,255,255,.85)!important;box-shadow:0 12px 30px rgba(0,10,30,.34),0 0 calc(6px + var(--music-beat,0) * 26px) hsl(195 100% 70% / calc(.15 + var(--music-beat,0) * .45)),inset 0 1px 0 #fff!important}
.music-player.mm>.player-aura,.music-player.mm .music-disc,.music-player.mm .player-mini-spectrum,.music-player.mm .music-head,.music-player.mm .music-transport,.music-player.mm .music-seek{display:none!important}
.music-player.mm .music-message{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.mm-main{display:flex;align-items:center;gap:10px}
.mm-art{position:relative;flex:none;width:44px;height:44px;border-radius:7px;overflow:hidden;display:grid;place-items:center;font-size:18px;color:#fff;
  background:linear-gradient(135deg,#8ec5ff,#b49cff 55%,#ff9ccf);box-shadow:0 2px 8px rgba(0,0,0,.18),0 0 0 .5px rgba(0,0,0,.12)}
.mm-art img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.mm-art.spin i{animation:mm-spin 6s linear infinite}
.mm-now{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.mm-line{display:flex;align-items:center;gap:6px;min-width:0}
.music-player.mm .music-title{flex:0 1 auto;min-width:0;font-size:14px!important;font-weight:600;color:#1d1d1f!important;letter-spacing:0!important;text-shadow:none!important;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.music-player.mm .mm-now .music-sub{margin:0!important;font-size:12px!important;color:#6e6e73!important;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mm-badge{flex:none;margin-left:auto;padding:2px 7px;border-radius:999px;background:#5a5a5e;color:#fff;font:700 9.5px/1.4 -apple-system,"SF Pro Text",system-ui,sans-serif;letter-spacing:.06em}
.mm-badge[hidden]{display:none}
.mm-bar{position:relative;display:flex;align-items:center;gap:8px;margin:8px 2px 2px}
.mm-bar time{flex:none;width:30px;font:500 9.5px/1 -apple-system,"SF Pro Text",system-ui,sans-serif;color:#8e8e93;opacity:0;transition:opacity .2s;font-variant-numeric:tabular-nums}
.mm-bar time:last-child{text-align:right}
.music-player.mm:hover .mm-bar time,.music-player.mm:focus-within .mm-bar time{opacity:1}
.music-player.mm #music-seek{flex:1;width:auto!important;min-width:0;height:14px;margin:0;-webkit-appearance:none;appearance:none;background:transparent;cursor:pointer}
.music-player.mm #music-seek::-webkit-slider-runnable-track{height:3px;border-radius:3px;background:linear-gradient(90deg,#3a3a3c var(--p,0%),rgba(0,0,0,.14) var(--p,0%))}
.music-player.mm #music-seek::-webkit-slider-thumb{-webkit-appearance:none;width:9px;height:9px;margin-top:-3px;border-radius:50%;background:#3a3a3c;opacity:0;transition:opacity .2s}
.music-player.mm #music-seek:hover::-webkit-slider-thumb,.music-player.mm #music-seek:focus-visible::-webkit-slider-thumb{opacity:1}
.music-player.mm #music-seek:disabled{cursor:default}
.mm-ctrl{display:flex;align-items:center;gap:2px;margin-top:2px}
.mm-ctrl .mm-gap{flex:1}
#view-lobby .music-player.mm button.mm-ic{position:relative;display:grid;place-items:center;width:30px;height:30px;min-width:0!important;padding:0!important;border:0!important;border-radius:50%!important;background:transparent!important;box-shadow:none!important;color:#3a3a3c!important;font-size:0!important;line-height:0;transition:background .2s,transform .15s,color .2s}
#view-lobby .music-player.mm button.mm-ic::before{content:"";width:var(--s,18px);height:var(--s,18px);background:currentColor;-webkit-mask:var(--i) center/contain no-repeat;mask:var(--i) center/contain no-repeat}
#view-lobby .music-player.mm button.mm-ic:not(:disabled):hover{background:rgba(0,0,0,.07)!important;transform:none}
#view-lobby .music-player.mm button.mm-ic:not(:disabled):active{transform:scale(.9)}
#view-lobby .music-player.mm button.mm-ic:disabled{opacity:.32}
#view-lobby .music-player.mm button.mm-ic:focus-visible{outline:2px solid #0a84ff;outline-offset:1px}
.music-player.mm #music-play{--s:24px;width:38px!important;height:38px!important;--i:${I.play}}
.music-player.mm #music-play[aria-label="暂停"]{--i:${I.pause}}
.music-player.mm #music-prev{--s:20px;--i:${I.prev}}
.music-player.mm #music-next{--s:20px;--i:${I.next}}
.music-player.mm .mm-shuffle{--s:17px;--i:${I.shuffle}}
.music-player.mm .mm-repeat{--s:17px;--i:${I.repeat}}
#view-lobby .music-player.mm .mm-toggle[aria-pressed=true]{color:#0a84ff!important}
#view-lobby .music-player.mm .mm-toggle[aria-pressed=true]::after{content:"";position:absolute;bottom:2px;left:50%;width:4px;height:4px;margin-left:-2px;border-radius:50%;background:currentColor}
.music-player.mm #music-fav{--s:19px;--i:${I.heart}}
#view-lobby .music-player.mm #music-fav[aria-pressed=true]{--i:${I.heartOn};color:#ff2d55!important}
.music-player.mm .music-pulse-toggle{--s:17px;--i:${I.spark}}
#view-lobby .music-player.mm .music-pulse-toggle[aria-pressed=true]{color:#0a84ff!important}
.music-player.mm #music-open{--s:19px;--i:${I.list}}
.music-player.mm .mm-vol{--s:19px;--i:${I.volume}}
.music-player.mm .mm-vol.muted{--i:${I.mute}}
.mm-volpop{position:absolute;right:6px;bottom:calc(100% + 8px);z-index:30;display:flex;align-items:center;gap:8px;padding:10px 12px;border-radius:14px;
  background:rgba(248,249,252,.94);-webkit-backdrop-filter:blur(20px);backdrop-filter:blur(20px);box-shadow:0 10px 26px rgba(0,10,30,.3),0 0 0 .5px rgba(0,0,0,.1);
  transform-origin:90% 100%;animation:mm-pop .18s cubic-bezier(.2,.8,.2,1)}
.mm-volpop[hidden]{display:none}
.music-player.mm .mm-volpop .music-volume{width:120px!important;margin:0!important;accent-color:#3a3a3c}
@keyframes mm-pop{from{opacity:0;transform:scale(.9) translateY(4px)}}
@keyframes mm-spin{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:reduce){.mm-art.spin i,.mm-volpop{animation:none}}
`;
document.head.append(style);

/* ── 重排 ── */
const make = (tag, cls, html) => { const el = document.createElement(tag); if (cls) el.className = cls; if (html) el.innerHTML = html; return el; };
const iconBtn = (el, label) => { el.classList.add('mm-ic'); if (label) { el.title = label; } return el; };

const title = $('.music-title'), sub = $('.music-head .music-sub') || $('.music-sub');
const art = make('span', 'mm-art', '<i aria-hidden="true">♪</i>');
const artImg = make('img'); artImg.alt = ''; artImg.hidden = true; art.prepend(artImg);
const badge = make('b', 'mm-badge'); badge.textContent = 'PREVIEW'; badge.hidden = true; badge.title = '商店 30 秒试听片段';
const line = make('div', 'mm-line'); line.append(title, badge);
const now = make('div', 'mm-now'); now.append(line, sub);
const main = make('div', 'mm-main'); main.append(art, now, iconBtn($('#music-fav'), '收藏'));

const seek = $('#music-seek'), cur = $('#music-current'), dur = $('#music-duration');
const tCur = make('time'), tDur = make('time');
tCur.append(cur); tDur.append(dur);
const bar = make('div', 'mm-bar'); bar.append(tCur, seek, tDur);

const shuffleBtn = iconBtn(make('button', 'mm-shuffle mm-toggle'), '随机播放'); shuffleBtn.type = 'button'; shuffleBtn.setAttribute('aria-label', '随机播放'); shuffleBtn.setAttribute('aria-pressed', 'false');
const repeatBtn = iconBtn(make('button', 'mm-repeat mm-toggle'), '单曲循环'); repeatBtn.type = 'button'; repeatBtn.setAttribute('aria-label', '单曲循环'); repeatBtn.setAttribute('aria-pressed', 'false');
const volBtn = iconBtn(make('button', 'mm-vol'), '音量'); volBtn.type = 'button'; volBtn.setAttribute('aria-label', '音量'); volBtn.setAttribute('aria-expanded', 'false');
const volPop = make('div', 'mm-volpop'); volPop.hidden = true; volPop.append($('.music-volume'));
const pulseBtn = $('.music-pulse-toggle');
const ctrl = make('div', 'mm-ctrl');
ctrl.append(shuffleBtn, iconBtn($('#music-prev')), iconBtn($('#music-play')), iconBtn($('#music-next')), repeatBtn, make('span', 'mm-gap'));
if (pulseBtn) ctrl.append(iconBtn(pulseBtn, '音乐律动'));
ctrl.append(iconBtn($('#music-open'), '搜歌 · 收藏'), volBtn);

$('.music-transport .music-sub')?.remove(); // 原来的「音量」文字标签
panel.append(main, bar, ctrl, volPop);
panel.classList.add('mm');

/* ── 状态 ── */
let prefs = {};
try { prefs = JSON.parse(localStorage.getItem('qqa-music-mini') || '{}') || {}; } catch {}
const savePrefs = () => { try { localStorage.setItem('qqa-music-mini', JSON.stringify(prefs)); } catch {} };
function setShuffle(on) { prefs.shuffle = on; window.HomeMusicPlayer?.setShuffle?.(on); shuffleBtn.setAttribute('aria-pressed', String(on)); savePrefs(); }
function setRepeat(on) { prefs.repeat = on; audio.loop = on; repeatBtn.setAttribute('aria-pressed', String(on)); savePrefs(); }
setShuffle(!!prefs.shuffle); setRepeat(!!prefs.repeat);
shuffleBtn.addEventListener('click', () => setShuffle(!prefs.shuffle));
repeatBtn.addEventListener('click', () => setRepeat(!prefs.repeat));

const vol = volPop.querySelector('.music-volume');
const syncVol = () => volBtn.classList.toggle('muted', audio.muted || audio.volume === 0);
volBtn.addEventListener('click', (e) => { e.stopPropagation(); volPop.hidden = !volPop.hidden; volBtn.setAttribute('aria-expanded', String(!volPop.hidden)); if (!volPop.hidden) vol?.focus(); });
document.addEventListener('pointerdown', (e) => { if (!volPop.hidden && !volPop.contains(e.target) && e.target !== volBtn) { volPop.hidden = true; volBtn.setAttribute('aria-expanded', 'false'); } });
volPop.addEventListener('keydown', (e) => { if (e.key === 'Escape') { volPop.hidden = true; volBtn.setAttribute('aria-expanded', 'false'); volBtn.focus(); } });
audio.addEventListener('volumechange', syncVol); syncVol();

const syncSeek = () => seek.style.setProperty('--p', (Number(seek.value) || 0) + '%');
audio.addEventListener('timeupdate', syncSeek); seek.addEventListener('input', syncSeek); audio.addEventListener('emptied', syncSeek);

audio.addEventListener('musictrackchange', (e) => {
  const d = e.detail || {};
  // 只有 iTunes 30 秒试听才挂 PREVIEW；网易云整首版、本地音乐都不挂（2026-11-12）
  badge.hidden = d.preview === undefined ? !!d.local : !d.preview;
  if (d.art) {
    // 列表里是 100px 缩略图，换成 300px 的更清楚（iTunes 写在路径里，网易云写在 ?param= 里）
    artImg.src = d.art.replace(/\/\d+x\d+bb\./, '/300x300bb.').replace(/([?&]param=)\d+y\d+/, '$1300y300');
    artImg.hidden = false;
  } else { artImg.hidden = true; artImg.removeAttribute('src'); }
  // 播放器派发完这个事件后会马上写 .music-sub（「歌手 · 商店试听」），等它写完再换成「歌手 — 专辑」
  Promise.resolve().then(() => { if (!d.local && d.artist) sub.textContent = d.artist + (d.album ? ' — ' + d.album : ''); });
});
artImg.addEventListener('error', () => { artImg.hidden = true; });
const spin = () => art.classList.toggle('spin', !audio.paused && artImg.hidden);
audio.addEventListener('play', spin); audio.addEventListener('pause', spin); audio.addEventListener('ended', spin);
})();
