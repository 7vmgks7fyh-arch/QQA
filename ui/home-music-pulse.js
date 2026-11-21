/* 音乐律动（2026-11-03）：放歌时首页跟着音乐动。
   · Web Audio 读真实频谱（商店试听带 CORS，本地音乐是 blob:，都能读）；读不到时退回按 BPM 模拟的节拍。
   · 角色身后（#workspace-scene 里一层 canvas）：频谱光环、低音光晕、鼓点冲击波、闪光粒子；角色随低音轻轻弹一下。
   · 输入框上方原有的 48 根装饰柱改成跟真实频谱走；播放器边框随低音发光。
   · 自带「律动」开关（不跟首页「特效」开关走，那个默认可能是关的）；系统开了减少动态效果就不启用。
   · 只在首页可见、正在播放时跑 rAF；停了就淡出、清空画布、停循环。 */
(() => {
'use strict';
const audio = document.querySelector('#music-audio');
const scene = document.getElementById('workspace-scene');
const lobby = document.getElementById('view-lobby');
const panel = document.querySelector('.music-player');
if (!audio || !scene || !lobby || !panel) return;

const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const PREF = 'qqa-music-pulse';
let enabled = true;
try { enabled = localStorage.getItem(PREF) !== 'false'; } catch {}

const style = document.createElement('style');
style.textContent = `
.music-pulse-canvas{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;mix-blend-mode:screen;opacity:0;transition:opacity .6s}
.music-pulse-canvas.on{opacity:1}
#view-lobby .chat-music-rhythm.pulse-live i{animation:none!important;transition:none!important;transform:scaleY(var(--v,.05))!important;opacity:.95!important}
#view-lobby .music-player.pulse-on{border-color:hsl(185 90% 75% / calc(.35 + var(--music-beat,0) * .5))!important;box-shadow:inset 0 1px 0 #ffffff55,0 0 calc(8px + var(--music-beat,0) * 30px) hsl(190 100% 70% / calc(.12 + var(--music-beat,0) * .4)),0 12px 32px #031b2c2b!important}
#view-lobby .music-player button.music-pulse-toggle{min-width:0;padding:5px 8px;font-size:10px}
#view-lobby .music-player button.music-pulse-toggle[aria-pressed=true]{color:#fff;border-color:#9ff3ffaa;background:linear-gradient(135deg,#7fe9ff40,#b59bff33)}
#workspace-character.pulse-bounce{scale:var(--music-bounce,1)}
`;
document.head.append(style);

/* 开关按钮：放在播放器头部「搜歌」前面 */
const toggle = document.createElement('button');
toggle.type = 'button';
toggle.className = 'music-pulse-toggle';
toggle.title = '播放时首页跟着音乐律动';
const syncToggle = () => {
  const on = enabled && !reduce.matches;
  toggle.textContent = on ? '✦ 律动' : '律动 · 关';
  toggle.setAttribute('aria-pressed', String(on));
  toggle.disabled = reduce.matches;
  if (reduce.matches) toggle.title = '系统开了「减少动态效果」，律动不启用';
};
syncToggle();
panel.querySelector('#music-open')?.before(toggle);
toggle.addEventListener('click', () => {
  enabled = !enabled;
  try { localStorage.setItem(PREF, String(enabled)); } catch {}
  syncToggle();
  enabled ? start() : stop();
});

const canvas = document.createElement('canvas');
canvas.className = 'music-pulse-canvas';
canvas.setAttribute('aria-hidden', 'true');
scene.append(canvas);
const g = canvas.getContext('2d');
const rhythm = document.querySelector('.chat-music-rhythm');
const rhythmBars = rhythm ? [...rhythm.children] : [];
const hero = document.getElementById('workspace-character');

/* ── 音频图：只建一次。createMediaElementSource 之后声音必须经过 analyser 接回扬声器 ── */
let ac = null, analyser = null, bins = null, synthetic = false, silentFrames = 0;
function ensureGraph() {
  if (ac || synthetic) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) { synthetic = true; return; }
  try {
    ac = new AC();
    const src = ac.createMediaElementSource(audio);
    analyser = ac.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.72;
    src.connect(analyser);
    analyser.connect(ac.destination);
    bins = new Uint8Array(analyser.frequencyBinCount);
  } catch { ac = null; analyser = null; synthetic = true; }
}

/* 频段：按对数切成 N 段，低频不至于挤成一根 */
function bands(n, lo, hi) {
  const out = [];
  for (let i = 0; i <= n; i++) out.push(Math.round(lo * Math.pow(hi / lo, i / n)));
  return out;
}
const RING_N = 64, BAR_N = rhythmBars.length || 48;
const ringEdges = bands(RING_N, 2, 320), barEdges = bands(BAR_N, 2, 360);
const ringV = new Float32Array(RING_N), barV = new Float32Array(BAR_N);
const avg = (a, b) => { let s = 0; const e = Math.max(a + 1, b); for (let i = a; i < e; i++) s += bins[i]; return s / (e - a) / 255; };

let bass = 0, level = 0, bassSlow = 0.2, lastBeat = 0, spin = 0, fade = 0;
const waves = [], sparks = [];
let rect = null, rectAge = 0, W = 0, H = 0, dpr = 1, heroShown = true;

function measure() {
  const r = canvas.getBoundingClientRect();
  dpr = Math.min(1.25, window.devicePixelRatio || 1);
  const w = Math.round(r.width * dpr), h = Math.round(r.height * dpr);
  if (w !== canvas.width || h !== canvas.height) { canvas.width = w; canvas.height = h; }
  W = r.width; H = r.height;
  const c = hero?.getBoundingClientRect();
  rect = c && c.width > 40 ? { x: c.left - r.left, y: c.top - r.top, w: c.width, h: c.height } : { x: W * 0.3, y: 0, w: W * 0.4, h: H };
  // 光环是围着站立立绘画的；雨夜房间里她在视频场景里坐着，立绘被藏起来（opacity:0），这时光环会悬在房间正中，所以不画
  heroShown = !!hero && c.width > 40 && !document.body.classList.contains('scene-rainy') && Number(getComputedStyle(hero).opacity) > 0.1;
  rectAge = 0;
}

function sample(now) {
  if (analyser && !synthetic) {
    analyser.getByteFrequencyData(bins);
    let sum = 0; for (let i = 2; i < 200; i++) sum += bins[i];
    // 连续 3 秒全零：多半是音频跨域读不到，退回模拟节拍
    if (sum === 0 && !audio.paused) { if (++silentFrames > 180) synthetic = true; } else silentFrames = 0;
    for (let i = 0; i < RING_N; i++) { const v = avg(ringEdges[i], ringEdges[i + 1]); ringV[i] = Math.max(v * (0.75 + i / RING_N * 0.6), ringV[i] * 0.86); }
    for (let i = 0; i < BAR_N; i++) { const v = avg(barEdges[i], barEdges[i + 1]); barV[i] = Math.max(v * (0.7 + i / BAR_N * 0.7), barV[i] * 0.8); }
    const b = avg(1, 7);
    bass += (b - bass) * 0.5;
    level += (avg(2, 200) - level) * 0.3;
  } else {
    // 模拟：112 BPM，四拍一组，强拍更重
    const beat = now / 1000 * 112 / 60, frac = beat % 1, strong = Math.floor(beat) % 4 === 0 ? 1 : 0.7;
    const kick = Math.pow(Math.max(0, 1 - frac * 3.2), 2) * strong;
    bass += (kick * 0.85 + 0.12 - bass) * 0.5;
    level += (0.35 + kick * 0.3 - level) * 0.2;
    for (let i = 0; i < RING_N; i++) ringV[i] = Math.max((0.25 + 0.5 * Math.abs(Math.sin(now / 420 + i * 0.7))) * (0.4 + kick * 0.6) * (1 - i / RING_N * 0.4), ringV[i] * 0.86);
    for (let i = 0; i < BAR_N; i++) barV[i] = Math.max((0.2 + 0.6 * Math.abs(Math.sin(now / 300 + i * 0.9))) * (0.5 + kick * 0.5), barV[i] * 0.8);
  }
  bassSlow += (bass - bassSlow) * 0.04;
  if (bass > 0.32 && bass > bassSlow * 1.25 && now - lastBeat > 240) { lastBeat = now; onBeat(); }
}

function onBeat() {
  if (!rect || !heroShown) return;
  waves.push({ r: 0, a: 0.75 });
  if (waves.length > 6) waves.shift();
  const n = 6 + Math.round(level * 10);
  for (let i = 0; i < n && sparks.length < 140; i++) {
    const ang = Math.random() * Math.PI * 2, sp = 1.4 + Math.random() * 2.6;
    sparks.push({ ang, d: 0, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 0.6, life: 1, size: 1.2 + Math.random() * 2.4, hue: 180 + Math.random() * 140 });
  }
}

function draw() {
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  if (!rect || fade <= 0.01 || !heroShown) return;
  const cx = rect.x + rect.w * 0.5, cy = rect.y + rect.h * 0.34;
  const R = Math.max(90, Math.min(rect.w * 0.36, 240)) * (1 + bass * 0.06);
  g.globalCompositeOperation = 'lighter';
  g.globalAlpha = fade;

  // 低音光晕
  const glow = g.createRadialGradient(cx, cy, R * 0.2, cx, cy, R * 2.3);
  glow.addColorStop(0, `hsla(195,100%,65%,${0.1 + bass * 0.32})`);
  glow.addColorStop(0.45, `hsla(255,100%,70%,${0.05 + bass * 0.14})`);
  glow.addColorStop(1, 'hsla(255,100%,70%,0)');
  g.fillStyle = glow;
  g.fillRect(cx - R * 2.4, cy - R * 2.4, R * 4.8, R * 4.8);

  // 频谱光环：左右对称，慢慢转
  spin += 0.0016 + level * 0.008;
  g.lineCap = 'round';
  g.lineWidth = 3;
  const N = RING_N * 2;
  for (let i = 0; i < N; i++) {
    const k = i < RING_N ? i : N - 1 - i, v = ringV[k];
    const a = spin + (i / N) * Math.PI * 2 - Math.PI / 2;
    const r0 = R + 4, r1 = r0 + 4 + v * R * 0.62;
    const cos = Math.cos(a), sin = Math.sin(a);
    g.strokeStyle = `hsla(${185 + k / RING_N * 150},100%,${62 + v * 18}%,${0.35 + v * 0.6})`;
    g.beginPath(); g.moveTo(cx + cos * r0, cy + sin * r0); g.lineTo(cx + cos * r1, cy + sin * r1); g.stroke();
  }
  g.lineWidth = 1.2;
  g.strokeStyle = `hsla(190,100%,80%,${0.18 + level * 0.4})`;
  g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.stroke();

  // 鼓点冲击波
  for (let i = waves.length - 1; i >= 0; i--) {
    const w = waves[i];
    w.r += 5 + level * 7; w.a *= 0.94;
    if (w.a < 0.02) { waves.splice(i, 1); continue; }
    g.lineWidth = 2;
    g.strokeStyle = `hsla(185,100%,85%,${w.a})`;
    g.beginPath(); g.arc(cx, cy, R + w.r, 0, Math.PI * 2); g.stroke();
  }

  // 闪光粒子：从光环外沿飞出，往上飘
  for (let i = sparks.length - 1; i >= 0; i--) {
    const s = sparks[i];
    s.d += 1; s.vy -= 0.02; s.life -= 0.012;
    if (s.life <= 0) { sparks.splice(i, 1); continue; }
    const x = cx + Math.cos(s.ang) * (R + 10) + s.vx * s.d, y = cy + Math.sin(s.ang) * (R + 10) + s.vy * s.d;
    const r = s.size * (0.6 + s.life);
    const dot = g.createRadialGradient(x, y, 0, x, y, r * 3);
    dot.addColorStop(0, `hsla(${s.hue},100%,88%,${s.life})`);
    dot.addColorStop(1, `hsla(${s.hue},100%,70%,0)`);
    g.fillStyle = dot;
    g.fillRect(x - r * 3, y - r * 3, r * 6, r * 6);
  }
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
}

function front() {
  if (rhythm) {
    rhythm.classList.add('pulse-live');
    for (let i = 0; i < rhythmBars.length; i++) rhythmBars[i].style.setProperty('--v', (0.05 + Math.min(1, barV[i] * 1.15) * 0.95 * fade).toFixed(3));
  }
  panel.classList.add('pulse-on');
  panel.style.setProperty('--music-beat', (bass * fade).toFixed(3));
  if (hero) { hero.classList.add('pulse-bounce'); hero.style.setProperty('--music-bounce', (1 + bass * bass * 0.018 * fade).toFixed(4)); }
}
function clearFront() {
  rhythm?.classList.remove('pulse-live');
  panel.classList.remove('pulse-on');
  panel.style.removeProperty('--music-beat');
  hero?.classList.remove('pulse-bounce');
  hero?.style.removeProperty('--music-bounce');
}

let running = false;
const playing = () => !audio.paused && !audio.ended;
const visible = () => !document.hidden && lobby.classList.contains('active');
function frame(now) {
  if (!enabled || reduce.matches || !visible()) { running = false; finish(); return; }
  const target = playing() ? 1 : 0;
  fade += (target - fade) * 0.08;
  if (!rect || ++rectAge > 45) measure();
  sample(now);
  draw();
  front();
  if (target === 0 && fade < 0.01) { running = false; finish(); return; }
  requestAnimationFrame(frame);
}
function finish() {
  fade = 0; waves.length = 0; sparks.length = 0; ringV.fill(0); barV.fill(0);
  canvas.classList.remove('on');
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height);
  clearFront();
}
function start() {
  if (running || !enabled || reduce.matches || !visible() || !playing()) return;
  ensureGraph();
  ac?.resume?.().catch(() => {});
  canvas.classList.add('on');
  rect = null;
  running = true;
  requestAnimationFrame(frame);
}
function stop() { if (!running) finish(); }

audio.addEventListener('play', () => { ensureGraph(); ac?.resume?.().catch(() => {}); });
audio.addEventListener('playing', start);
document.addEventListener('visibilitychange', start);
document.addEventListener('workspace-tabchange', () => setTimeout(start, 50));
window.addEventListener('resize', () => { rect = null; });
// 换场景（咖啡厅 / 深海回廊 / 雨夜房间）后立刻重新判断要不要画光环
document.addEventListener('workspace-scenechange', () => { rect = null; setTimeout(() => { rect = null; }, 600); });
reduce.addEventListener?.('change', () => { syncToggle(); start(); });
// 切歌时音频元素会换 src；Web Audio 的连接不受影响，这里只把可能退回模拟的状态复位一次
audio.addEventListener('musictrackchange', () => { if (analyser) { synthetic = false; silentFrames = 0; } });

// 歌词律动（home-lyrics-stage.js）读这里的低音和整体响度；律动关掉或没在跑时都是 0
window.HomeMusicPulse = { get enabled() { return enabled; }, get mode() { return synthetic ? 'synthetic' : analyser ? 'spectrum' : 'idle'; }, get bass() { return running ? bass * fade : 0; }, get level() { return running ? level * fade : 0; } };
})();
