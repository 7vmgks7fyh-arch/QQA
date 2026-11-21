/* 舞台歌词（2026-11-03）：深海皮肤（body.abyss）下，在对话框上方浮一组大号歌词，跟着歌律动。
   · 歌词数据来自 home-music-lyrics.js（HomeMusicLyrics.getRows()），导入 / 删除 / 保存仍在右栏歌词卡里。
   · 当前句卡拉 OK 式填色（按到下一句的时间算进度）；换句时字距收拢、从下往上浮入。
   · 律动读 HomeMusicPulse.bass / level：光晕、轻微放大、句子下面那道光条随低音和响度变化。
   · 没有歌词就把歌名和歌手放大显示；前奏 / 间奏显示三个跟着节拍跳的 ♪。
   · 只在首页可见且正在播放时跑 rAF。这个应用是 CPU 光栅，所以每帧只改这一小块文字区域。 */
(() => {
'use strict';
const audio = document.querySelector('#music-audio');
const lobby = document.getElementById('view-lobby');
const composer = document.querySelector('.companion-composer');
if (!audio || !lobby || !composer) return;
const reduce = matchMedia('(prefers-reduced-motion: reduce)');

const style = document.createElement('style');
style.textContent = `
.lyr-stage{position:fixed;z-index:3;pointer-events:none;display:none;flex-direction:column;align-items:center;gap:6px;text-align:center;
  opacity:0;transition:opacity .6s cubic-bezier(.2,.8,.2,1);font-family:var(--hd-head,'Noto Sans SC','Microsoft YaHei',sans-serif);
  --beat:0;--lvl:0;--k:0%;--acc:var(--ab-acc,#6cc6ff)}
body.abyss.workspace-lobby .lyr-stage{display:flex}
/* 歌词常压在立绘的白围裙上：背后垫一层柔和的暗光，保证读得清（静态，不随帧重画） */
.lyr-stage::before{content:'';position:absolute;z-index:-1;left:12%;right:12%;top:-18px;bottom:-14px;border-radius:50%;
  background:radial-gradient(closest-side,rgba(3,8,22,.62),rgba(3,8,22,.35) 60%,transparent)}
body.abyss.workspace-panel-open .lyr-stage{display:none}
.lyr-stage.on{opacity:1}
.lyr-prev,.lyr-next{max-width:100%;font-weight:500;letter-spacing:.06em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-shadow:0 2px 8px rgba(0,0,0,.75)}
.lyr-prev{font-size:13px;color:rgba(225,236,255,.42)}
.lyr-next{font-size:15px;color:rgba(225,236,255,.66)}
.lyr-cur{position:relative;max-width:100%;padding:2px 10px 10px;transform:scale(calc(1 + var(--beat) * .035));transform-origin:50% 60%}
.lyr-text{display:block;font-size:30px;font-weight:800;line-height:1.25;letter-spacing:.05em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
  color:transparent;-webkit-background-clip:text;background-clip:text;
  background-image:linear-gradient(90deg,#fff 0%,color-mix(in srgb,var(--acc) 55%,#fff) var(--k),rgba(255,255,255,.4) calc(var(--k) + .01%),rgba(255,255,255,.4) 100%);
  filter:drop-shadow(0 2px 6px rgba(0,0,0,.7)) drop-shadow(0 0 calc(4px + var(--beat) * 16px) color-mix(in srgb,var(--acc) calc(35% + var(--beat) * 55%),transparent))}
.lyr-cur::after{content:'';position:absolute;left:50%;bottom:0;height:2px;width:calc(30% + var(--lvl) * 60%);transform:translateX(-50%);border-radius:2px;
  background:linear-gradient(90deg,transparent,var(--acc),#fff,var(--acc),transparent);opacity:calc(.25 + var(--beat) * .75);
  box-shadow:0 0 calc(6px + var(--beat) * 14px) var(--acc)}
.lyr-stage.enter .lyr-text{animation:lyr-in .55s cubic-bezier(.2,.8,.2,1)}
.lyr-stage.enter .lyr-prev,.lyr-stage.enter .lyr-next{animation:lyr-fade .55s ease-out}
@keyframes lyr-in{from{opacity:0;transform:translateY(14px);letter-spacing:.4em}}
@keyframes lyr-fade{from{opacity:0;transform:translateY(10px)}}
.lyr-notes{display:none;gap:14px;font-size:24px;color:color-mix(in srgb,var(--acc) 70%,#fff);text-shadow:0 0 12px var(--acc)}
.lyr-notes i{font-style:normal;display:inline-block;transform:translateY(calc(var(--hop,0) * -10px)) scale(calc(1 + var(--hop,0) * .25))}
.lyr-stage.interlude .lyr-notes{display:flex}
.lyr-stage.interlude .lyr-text{display:none}
.lyr-stage.title-only .lyr-text{font-size:26px;letter-spacing:.08em;--k:100%}
.lyr-stage.title-only .lyr-prev{display:none}
@media (max-width:1200px){.lyr-text{font-size:24px}.lyr-next{font-size:13.5px}}
@media (prefers-reduced-motion:reduce){.lyr-cur{transform:none}.lyr-stage.enter :is(.lyr-text,.lyr-prev,.lyr-next){animation:none}}
`;
document.head.append(style);

const stage = document.createElement('div');
stage.className = 'lyr-stage';
stage.setAttribute('aria-hidden', 'true'); // 屏幕阅读器读右栏原来的歌词卡，这里只是装饰
stage.innerHTML = '<div class="lyr-prev"></div><div class="lyr-cur"><span class="lyr-text"></span><span class="lyr-notes"><i>♪</i><i>♫</i><i>♪</i></span></div><div class="lyr-next"></div>';
document.body.append(stage);
const elPrev = stage.querySelector('.lyr-prev'), elText = stage.querySelector('.lyr-text'), elNext = stage.querySelector('.lyr-next');
const notes = [...stage.querySelectorAll('.lyr-notes i')];

let track = { title: '', artist: '' }, shownKey = '', running = false, placeAge = 999;
audio.addEventListener('musictrackchange', (e) => {
  const d = e.detail || {};
  track = { title: d.title || audio.dataset.trackTitle || '', artist: d.artist || '' };
  shownKey = '';
});

/* 放在对话框正上方，让开输入框上面那排律动柱 */
function place() {
  const c = composer.getBoundingClientRect();
  if (!c.width) return;
  const bars = document.querySelector('.chat-music-rhythm');
  const top = bars ? Math.min(c.top, bars.getBoundingClientRect().top) : c.top;
  stage.style.left = c.left + 'px';
  stage.style.width = c.width + 'px';
  stage.style.bottom = Math.round(innerHeight - top + 8) + 'px';
  placeAge = 0;
}
addEventListener('resize', () => { placeAge = 999; });

function rowsNow() { return window.HomeMusicLyrics?.getRows?.() || []; }
function indexAt(rows, t) {
  let lo = 0, hi = rows.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (rows[mid].time <= t) lo = mid + 1; else hi = mid; }
  return lo - 1;
}
function show(prev, cur, next, mode) {
  const key = mode + '|' + prev + '|' + cur + '|' + next;
  if (key === shownKey) return;
  shownKey = key;
  elPrev.textContent = prev; elText.textContent = cur; elNext.textContent = next;
  stage.classList.toggle('interlude', mode === 'interlude');
  stage.classList.toggle('title-only', mode === 'title');
  if (!reduce.matches) { stage.classList.remove('enter'); void stage.offsetWidth; stage.classList.add('enter'); }
}

function draw() {
  const rows = rowsNow(), t = audio.currentTime || 0;
  let k = 1;
  if (rows.length) {
    const i = indexAt(rows, t);
    const text = (j) => (rows[j]?.text || '').trim();
    if (i < 0 || !text(i)) {
      // 前奏 / 间奏
      show(i < 0 ? '' : text(i - 1), '', text(i + 1) || '', 'interlude');
    } else {
      show(text(i - 1), text(i), text(i + 1), 'line');
      const end = rows[i + 1]?.time ?? rows[i].time + 5;
      k = Math.min(1, Math.max(0, (t - rows[i].time) / Math.max(0.4, end - rows[i].time)));
    }
  } else {
    show('', track.title || audio.dataset.trackTitle || '', track.artist ? track.artist + (audio.dataset.trackKey?.startsWith('itunes:') ? ' · 试听片段' : '') : '', 'title');
  }
  const pulse = window.HomeMusicPulse;
  const beat = Math.min(1, pulse?.bass || 0), lvl = Math.min(1, pulse?.level || 0);
  stage.style.setProperty('--k', (k * 100).toFixed(2) + '%');
  stage.style.setProperty('--beat', reduce.matches ? 0 : beat.toFixed(3));
  stage.style.setProperty('--lvl', lvl.toFixed(3));
  if (!reduce.matches) {
    const now = performance.now();
    notes.forEach((n, j) => n.style.setProperty('--hop', (beat * (0.6 + 0.4 * Math.sin(now / 160 + j * 2.1))).toFixed(3)));
  }
}

const visible = () => document.body.classList.contains('abyss') && lobby.classList.contains('active') && !document.hidden;
const hasSong = () => !!audio.getAttribute('src') && !audio.ended;
function frame() {
  if (!visible() || audio.paused) { running = false; if (visible() && hasSong()) draw(); return; }
  if (++placeAge > 60) place();
  draw();
  requestAnimationFrame(frame);
}
function start() {
  const shown = visible() && hasSong();
  stage.classList.toggle('on', shown);
  if (!shown) return;
  place(); draw();
  if (!running && !audio.paused) { running = true; requestAnimationFrame(frame); }
}
for (const ev of ['play', 'playing', 'pause', 'seeked', 'loadedmetadata', 'emptied', 'ended']) audio.addEventListener(ev, start);
document.addEventListener('musiclyricsupdated', () => { shownKey = ''; start(); });
document.addEventListener('visibilitychange', start);
document.addEventListener('workspace-tabchange', () => setTimeout(start, 50));
new MutationObserver(start).observe(document.body, { attributes: true, attributeFilter: ['class'] });
start();

window.HomeLyricsStage = { refresh: () => { shownKey = ''; start(); } };
})();
