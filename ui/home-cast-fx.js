/* 角色切换 · 全屏转场（2026-11-11 v2）
   点首页角色卡换人时，播一段约 2.9 秒的全屏过场，每个角色一个世界：
   · DeepSeek「深海」  水面从屏幕底部涨上来 → 海里：光柱、焦散水纹、声呐环、气泡 → 水面退下去。
   · Claude  「书卷」  一页纸从左往右翻过来 → 羊皮纸、星盘、斜阳、飞页与金粉 → 再翻走。
   · GPT     「白龙」  一圈星芒从中心绽开 → 晨光、极光带、旋转的法阵光环、白羽与星点 → 从中心化开。
   · Qwen    「青花」  青墨在素瓷上洇开 → 远山、朱砂日、一笔圆相、飞鸟与花瓣 → 墨色散去。
   · 其他角色用一套通用的星夜。
   过场里：立绘从右侧切入，最后缩回到首页里她站的位置，和真正的立绘接上；左边是名字、称号和一句题词。
   点一下或按 Esc 可以跳过。

   实现要点
   · 这个应用关了硬件加速（electron/main.js），所以不用 WebGL：背景用 Canvas 2D 矢量画（1x 分辨率），
     进出场的「有机边缘」用一张预先算好的低分辨率生长图（每个像素被盖住的时刻）逐帧取阈值，再放大当遮罩，
     每帧只有 9 万个像素的简单循环，CPU 上跑得动。完全盖住的那一秒多不算遮罩。
   · 真正的换人放在画面盖严之后：先拦下卡片的点击，等盖住了再把点击放行，所以看不到立绘「啪」地跳一下。
   · 系统开了「减少动态效果」、不在首页、开着侧面板或页面在后台时不播，直接换人。 */
(() => {
'use strict';
const hero = document.getElementById('workspace-character');
const lobby = document.getElementById('view-lobby');
const picker = document.getElementById('workspace-character-select');
if (!hero || !lobby || !picker) return;
const reduce = matchMedia('(prefers-reduced-motion: reduce)');

/* ── 小工具 ── */
const TAU = Math.PI * 2;
const rnd = (a, b) => a + Math.random() * (b - a);
const c01 = (v) => v < 0 ? 0 : v > 1 ? 1 : v;
const mix = (a, b, t) => a + (b - a) * t;
const easeOut = (t) => 1 - Math.pow(1 - c01(t), 3);
const easeIO = (t) => { t = c01(t); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const PERM = new Uint8Array(512);
{ const p = Array.from({ length: 256 }, (_, i) => i); let s = 20261111;
  for (let i = 255; i > 0; i--) { s = (s * 1664525 + 1013904223) >>> 0; const j = s % (i + 1); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) PERM[i] = p[i & 255]; }
function vnoise(x, y, per) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const w = (n) => ((n % per) + per) % per;
  const x0 = w(xi), x1 = w(xi + 1), y0 = w(yi), y1 = w(yi + 1);
  const a = PERM[PERM[x0] + y0], b = PERM[PERM[x1] + y0], c = PERM[PERM[x0] + y1], d = PERM[PERM[x1] + y1];
  return (a + (b - a) * u + (c + (d - c) * u - a - (b - a) * u) * v) / 255;
}
function fbm(x, y, oct = 4, per = 256) {
  let amp = 0.5, f = 1, sum = 0, norm = 0;
  for (let i = 0; i < oct; i++) { sum += amp * vnoise(x * f, y * f, Math.min(256, per * f)); norm += amp; amp *= 0.5; f *= 2; }
  return sum / norm;
}
function texture(size, fn) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const x = c.getContext('2d'), img = x.createImageData(size, size), d = img.data;
  for (let j = 0, k = 0; j < size; j++) for (let i = 0; i < size; i++, k += 4) { const [r, g, b, a] = fn(i / size, j / size); d[k] = r; d[k + 1] = g; d[k + 2] = b; d[k + 3] = a; }
  x.putImageData(img, 0, 0);
  return c;
}
function tile(g, tex, W, H, scale, ox, oy) {
  const S = tex.width * scale, pat = g.createPattern(tex, 'repeat');
  g.save(); g.translate(-(((ox % S) + S) % S), -(((oy % S) + S) % S)); g.scale(scale, scale);
  g.fillStyle = pat; g.fillRect(0, 0, (W + S * 2) / scale, (H + S * 2) / scale); g.restore();
}
const lin = (g, x0, y0, x1, y1, stops) => { const gr = g.createLinearGradient(x0, y0, x1, y1); for (const [o, c] of stops) gr.addColorStop(o, c); return gr; };
const rad = (g, x, y, r0, r1, stops) => { const gr = g.createRadialGradient(x, y, r0, x, y, r1); for (const [o, c] of stops) gr.addColorStop(o, c); return gr; };
function ring(g, r, n, len, every, lw) {
  for (let i = 0; i < n; i++) { const a = i / n * TAU, l = i % every === 0 ? len * 2.2 : len; g.lineWidth = i % every === 0 ? lw * 1.6 : lw;
    g.beginPath(); g.moveTo(Math.cos(a) * r, Math.sin(a) * r); g.lineTo(Math.cos(a) * (r - l), Math.sin(a) * (r - l)); g.stroke(); }
}
function poly(g, r, n, rot = 0) { g.beginPath(); for (let i = 0; i <= n; i++) { const a = rot + i / n * TAU; g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } g.stroke(); }
function star4(g, x, y, r, a) {
  g.globalAlpha = a; g.beginPath();
  g.moveTo(x, y - r); g.quadraticCurveTo(x, y, x + r, y); g.quadraticCurveTo(x, y, x, y + r); g.quadraticCurveTo(x, y, x - r, y); g.quadraticCurveTo(x, y, x, y - r); g.fill();
}

/* ── 四个世界 ── 每个 scene(W,H,cx,cy,R) 返回 draw(g,t)；cx cy R 是立绘身后那圈装饰的位置和半径 */
const SCENES = {
  deepseek(W, H, cx, cy, R) {
    const caust = texture(256, (u, v) => {
      const a = 1 - Math.abs(2 * fbm(u * 4, v * 4, 3, 4) - 1), b = 1 - Math.abs(2 * fbm(u * 4 + 1.7, v * 4 + 3.1, 2, 4) - 1);
      return [190, 240, 255, Math.pow(a * b, 5) * 255];
    });
    const shafts = Array.from({ length: 8 }, (_, i) => ({ x: (i + rnd(0.1, 0.9)) / 8, w: rnd(30, 110), ph: rnd(0, TAU), a: rnd(0.08, 0.2) }));
    const bubbles = Array.from({ length: 74 }, () => { const z = Math.random(); return { x: Math.random(), y: Math.random(), r: mix(1.5, 13, z * z), v: mix(40, 190, z), ph: rnd(0, TAU), z }; });
    const specks = Array.from({ length: 110 }, () => ({ x: Math.random(), y: Math.random(), r: rnd(0.5, 1.6), ph: rnd(0, TAU), v: rnd(4, 16) }));
    return (g, t) => {
      g.fillStyle = lin(g, 0, 0, 0, H, [[0, '#1583d6'], [0.28, '#0b4d9c'], [0.62, '#062a66'], [1, '#020a24']]); g.fillRect(0, 0, W, H);
      g.globalCompositeOperation = 'lighter';
      g.fillStyle = rad(g, W * 0.56, -H * 0.25, 0, H * 1.15, [[0, 'rgba(150,232,255,.62)'], [0.5, 'rgba(60,160,255,.16)'], [1, 'rgba(40,120,255,0)']]); g.fillRect(0, 0, W, H);
      for (const s of shafts) {                                   // 光柱
        const x = s.x * W + Math.sin(t * 0.45 + s.ph) * 36, skew = H * 0.3, a = s.a * (0.7 + 0.3 * Math.sin(t * 0.9 + s.ph * 2));
        g.fillStyle = lin(g, 0, 0, 0, H * 0.95, [[0, `rgba(170,236,255,${a})`], [1, 'rgba(170,236,255,0)']]);
        g.beginPath(); g.moveTo(x - s.w * 0.4, 0); g.lineTo(x + s.w * 0.4, 0); g.lineTo(x - skew + s.w * 1.5, H); g.lineTo(x - skew - s.w * 1.5, H); g.closePath(); g.fill();
      }
      g.globalAlpha = 0.34; tile(g, caust, W, H, 2.6, t * 26, t * 11);  // 焦散
      g.globalAlpha = 0.2; tile(g, caust, W, H, 4.1, -t * 17, t * 7);
      g.globalAlpha = 1;
      g.save(); g.translate(cx, cy);                              // 声呐
      if (g.createConicGradient) {
        const sweep = g.createConicGradient(t * 1.3, 0, 0);
        sweep.addColorStop(0, 'rgba(120,230,255,0)'); sweep.addColorStop(0.82, 'rgba(120,230,255,0)'); sweep.addColorStop(1, 'rgba(150,240,255,.3)');
        g.fillStyle = sweep; g.beginPath(); g.arc(0, 0, R, 0, TAU); g.fill();
      }
      g.strokeStyle = 'rgba(150,236,255,.42)';
      for (const k of [1, 0.74, 0.48]) { g.lineWidth = k === 1 ? 1.6 : 1; g.beginPath(); g.arc(0, 0, R * k, 0, TAU); g.stroke(); }
      g.strokeStyle = 'rgba(150,236,255,.5)'; g.save(); g.rotate(t * 0.1); ring(g, R * 1.07, 96, R * 0.022, 8, 1); g.restore();
      g.strokeStyle = 'rgba(150,236,255,.2)'; g.lineWidth = 1; g.beginPath(); g.moveTo(-R * 1.16, 0); g.lineTo(R * 1.16, 0); g.moveTo(0, -R * 1.16); g.lineTo(0, R * 1.16); g.stroke();
      for (let i = 0; i < 3; i++) { const p = ((t * 0.45 + i / 3) % 1); g.strokeStyle = `rgba(190,246,255,${0.55 * (1 - p)})`; g.lineWidth = 2; g.beginPath(); g.arc(0, 0, R * (0.3 + p * 1.15), 0, TAU); g.stroke(); }
      g.restore();
      for (const s of specks) {                                   // 浮游的微粒
        const y = ((s.y - t * s.v / H) % 1 + 1) % 1;
        g.fillStyle = `rgba(200,244,255,${0.3 + 0.3 * Math.sin(s.ph + t * 2)})`; g.beginPath(); g.arc(s.x * W + Math.sin(s.ph + t * 0.6) * 14, y * H, s.r, 0, TAU); g.fill();
      }
      g.globalCompositeOperation = 'source-over';
      for (const b of bubbles) {                                  // 气泡
        const y = (((b.y - t * b.v / H) % 1.15) + 1.15) % 1.15 * H - 20, x = b.x * W + Math.sin(b.ph + t * (1.5 + b.z * 2)) * (6 + b.z * 12), a = 0.3 + b.z * 0.55;
        g.fillStyle = `rgba(140,216,255,${0.1 * a})`; g.strokeStyle = `rgba(214,248,255,${0.85 * a})`; g.lineWidth = 1 + b.z * 0.8;
        g.beginPath(); g.arc(x, y, b.r, 0, TAU); g.fill(); g.stroke();
        g.fillStyle = `rgba(255,255,255,${0.85 * a})`; g.beginPath(); g.arc(x - b.r * 0.36, y - b.r * 0.36, Math.max(0.7, b.r * 0.2), 0, TAU); g.fill();
      }
      g.fillStyle = lin(g, 0, H * 0.55, 0, H, [[0, 'rgba(1,6,22,0)'], [1, 'rgba(1,6,22,.62)']]); g.fillRect(0, H * 0.55, W, H * 0.45);
    };
  },

  claude(W, H, cx, cy, R) {
    const grain = texture(128, () => { const v = Math.random(); return [120, 84, 40, v * v * 46]; });
    const pages = Array.from({ length: 16 }, () => { const z = Math.random(); return { x: Math.random(), y: Math.random(), w: mix(26, 70, z), vx: mix(18, 70, z), vy: mix(-10, -46, z), rot: rnd(0, TAU), vr: rnd(-0.6, 0.6), fl: rnd(0, TAU), fr: rnd(0.8, 2.2), z, tone: pick(['#fffaf0', '#fff3dc', '#fbe8c6']) }; });
    const dust = Array.from({ length: 80 }, () => ({ x: Math.random(), y: Math.random(), r: rnd(1, 4.5), v: rnd(6, 26), ph: rnd(0, TAU) }));
    const sx = W * 0.9, sy = -H * 0.06, ROMAN = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
    return (g, t) => {
      g.fillStyle = lin(g, 0, 0, W, H, [[0, '#f7e7c3'], [0.5, '#f1d9a6'], [1, '#dcb679']]); g.fillRect(0, 0, W, H);
      g.fillStyle = rad(g, sx, sy, 0, H * 1.35, [[0, 'rgba(255,248,224,.98)'], [0.3, 'rgba(255,226,160,.6)'], [1, 'rgba(255,214,140,0)']]); g.fillRect(0, 0, W, H);
      g.save(); g.translate(sx, sy); g.rotate(t * 0.035);         // 斜阳的光束
      for (let i = 0; i < 26; i++) { const a = i / 26 * TAU, w = 0.035 + 0.02 * Math.sin(i * 2.3);
        g.fillStyle = `rgba(255,252,236,${0.13 + 0.07 * Math.sin(t * 0.8 + i)})`;
        g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a - w) * W * 1.7, Math.sin(a - w) * W * 1.7); g.lineTo(Math.cos(a + w) * W * 1.7, Math.sin(a + w) * W * 1.7); g.closePath(); g.fill(); }
      g.restore();
      tile(g, grain, W, H, 1.6, 0, 0);
      g.strokeStyle = 'rgba(122,82,34,.1)'; g.lineWidth = 1;      // 手稿横线
      for (let y = H * 0.16; y < H * 0.9; y += 34) { g.beginPath(); g.moveTo(W * 0.06, y); g.lineTo(W * 0.5, y); g.stroke(); }
      const ink = 'rgba(132,86,32,';                              // 星盘
      g.save(); g.translate(cx, cy);
      g.fillStyle = rad(g, 0, 0, 0, R * 1.05, [[0, 'rgba(255,250,232,.9)'], [0.7, 'rgba(255,238,198,.5)'], [1, 'rgba(255,232,180,0)']]); g.beginPath(); g.arc(0, 0, R * 1.05, 0, TAU); g.fill();
      g.strokeStyle = ink + '.62)'; g.lineWidth = 2; g.beginPath(); g.arc(0, 0, R, 0, TAU); g.stroke();
      g.lineWidth = 1; g.beginPath(); g.arc(0, 0, R * 0.965, 0, TAU); g.stroke(); g.beginPath(); g.arc(0, 0, R * 0.76, 0, TAU); g.stroke();
      g.save(); g.rotate(t * 0.06); g.strokeStyle = ink + '.6)'; ring(g, R * 0.955, 120, R * 0.022, 10, 1);
      g.fillStyle = ink + '.78)'; g.font = `${Math.round(R * 0.085)}px Georgia,"Times New Roman",serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      for (let i = 0; i < 12; i++) { g.save(); g.rotate(i / 12 * TAU); g.fillText(ROMAN[i], 0, -R * 0.85); g.restore(); }
      g.restore();
      g.save(); g.rotate(-t * 0.1); g.strokeStyle = ink + '.4)'; g.lineWidth = 1; poly(g, R * 0.76, 3, -Math.PI / 2); poly(g, R * 0.76, 3, Math.PI / 2);
      g.setLineDash([3, 7]); g.beginPath(); g.arc(0, 0, R * 0.44, 0, TAU); g.stroke(); g.setLineDash([]);
      for (let i = 0; i < 6; i++) { const a = i / 6 * TAU - Math.PI / 2; g.fillStyle = 'rgba(196,112,42,.85)'; g.beginPath(); g.arc(Math.cos(a) * R * 0.76, Math.sin(a) * R * 0.76, R * 0.02, 0, TAU); g.fill(); }
      g.restore(); g.restore();
      const m = 26; g.strokeStyle = ink + '.55)'; g.lineWidth = 1.5; g.strokeRect(m, m, W - m * 2, H - m * 2);   // 画框
      g.lineWidth = 0.8; g.strokeRect(m + 7, m + 7, W - m * 2 - 14, H - m * 2 - 14);
      for (const [x, y] of [[m, m], [W - m, m], [m, H - m], [W - m, H - m]]) { g.save(); g.translate(x, y); g.rotate(Math.PI / 4); g.fillStyle = '#f1d9a6'; g.fillRect(-9, -9, 18, 18); g.strokeRect(-9, -9, 18, 18); g.fillStyle = 'rgba(196,112,42,.9)'; g.fillRect(-3.5, -3.5, 7, 7); g.restore(); }
      for (const p of pages) {                                    // 飞页
        const x = (((p.x * W + p.vx * t) % (W + 200)) + W + 200) % (W + 200) - 100, y = (((p.y * H + p.vy * t) % (H + 200)) + H + 200) % (H + 200) - 100;
        const sy2 = Math.cos(p.fl + p.fr * t), w = p.w, h = p.w * 1.36;
        g.save(); g.translate(x, y); g.rotate(p.rot + p.vr * t); g.globalAlpha = 0.5 + p.z * 0.45;
        g.fillStyle = 'rgba(90,56,18,.16)'; g.fillRect(-w / 2 + 5, -h / 2 * Math.abs(sy2) + 7, w, h * Math.abs(sy2));
        g.scale(1, sy2 || 0.02); g.fillStyle = sy2 > 0 ? p.tone : '#ecd3a0'; g.fillRect(-w / 2, -h / 2, w, h);
        g.fillStyle = 'rgba(120,80,34,.3)'; for (let i = 0; i < 5; i++) g.fillRect(-w * 0.34, -h * 0.32 + i * h * 0.15, w * (i === 4 ? 0.36 : 0.68), Math.max(1, w * 0.022));
        g.restore();
      }
      g.globalAlpha = 1;
      for (const d of dust) {                                     // 金粉
        const y = (((d.y - t * d.v / H) % 1) + 1) % 1 * H, x = d.x * W + Math.sin(d.ph + t * 0.7) * 18, a = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(d.ph + t * 2.6));
        g.fillStyle = rad(g, x, y, 0, d.r * 2.6, [[0, `rgba(255,252,236,${a})`], [0.4, `rgba(255,214,128,${a * 0.7})`], [1, 'rgba(255,200,110,0)']]); g.fillRect(x - d.r * 2.6, y - d.r * 2.6, d.r * 5.2, d.r * 5.2);
      }
    };
  },

  gpt(W, H, cx, cy, R) {
    const bands = Array.from({ length: 5 }, (_, i) => ({ y: mix(0.16, 0.86, i / 4), amp: rnd(40, 110), k: rnd(0.0016, 0.004), sp: rnd(0.25, 0.6) * (i % 2 ? -1 : 1), ph: rnd(0, TAU), th: rnd(90, 190), violet: i % 2 === 1 }));
    const stars = Array.from({ length: 64 }, () => ({ x: Math.random(), y: Math.random(), r: rnd(3, 13), ph: rnd(0, TAU), sp: rnd(1.4, 3.6), violet: Math.random() < 0.4 }));
    const feathers = Array.from({ length: 18 }, () => { const z = Math.random(); return { x: Math.random(), y: Math.random(), s: mix(16, 46, z), v: mix(20, 64, z), ph: rnd(0, TAU), sway: rnd(18, 60), rot: rnd(-0.7, 0.7), z }; });
    const rays = Array.from({ length: 40 }, (_, i) => ({ a: i / 40 * TAU + rnd(-0.03, 0.03), l: rnd(1.12, 1.75), ph: rnd(0, TAU), w: rnd(0.6, 2.2) }));
    return (g, t) => {
      g.fillStyle = rad(g, cx, cy, 0, Math.hypot(W, H) * 0.78, [[0, '#ffffff'], [0.28, '#f1ecff'], [0.6, '#cdbfff'], [1, '#7a63dc']]); g.fillRect(0, 0, W, H);
      for (const b of bands) {                                    // 极光带
        const col = b.violet ? '146,118,255' : '255,255,255', a = b.violet ? 0.2 : 0.42;
        g.beginPath();
        for (let x = -20; x <= W + 20; x += 20) { const y = b.y * H + Math.sin(x * b.k + t * b.sp + b.ph) * b.amp + Math.sin(x * b.k * 2.3 - t * b.sp * 1.6) * b.amp * 0.3; g[x === -20 ? 'moveTo' : 'lineTo'](x, y - b.th / 2); }
        for (let x = W + 20; x >= -20; x -= 20) { const y = b.y * H + Math.sin(x * b.k + t * b.sp + b.ph) * b.amp + Math.sin(x * b.k * 2.3 - t * b.sp * 1.6) * b.amp * 0.3; g.lineTo(x, y + b.th / 2 + Math.sin(x * 0.006 + t) * 24); }
        g.closePath(); g.fillStyle = lin(g, 0, b.y * H - b.amp - b.th, 0, b.y * H + b.amp + b.th, [[0, `rgba(${col},0)`], [0.5, `rgba(${col},${a})`], [1, `rgba(${col},0)`]]); g.fill();
      }
      g.save(); g.translate(cx, cy);                              // 法阵光环
      g.fillStyle = rad(g, 0, 0, 0, R * 1.25, [[0, 'rgba(255,255,255,.98)'], [0.55, 'rgba(255,255,255,.55)'], [1, 'rgba(255,255,255,0)']]); g.beginPath(); g.arc(0, 0, R * 1.25, 0, TAU); g.fill();
      g.lineCap = 'round';
      for (const r of rays) { const a = 0.2 + 0.45 * (0.5 + 0.5 * Math.sin(r.ph + t * 2.2)); g.strokeStyle = `rgba(150,124,240,${a})`; g.lineWidth = r.w;
        g.beginPath(); g.moveTo(Math.cos(r.a) * R * 1.07, Math.sin(r.a) * R * 1.07); g.lineTo(Math.cos(r.a) * R * r.l, Math.sin(r.a) * R * r.l); g.stroke(); }
      const v = 'rgba(112,88,214,';
      g.strokeStyle = v + '.72)'; g.lineWidth = 2; g.beginPath(); g.arc(0, 0, R, 0, TAU); g.stroke();
      g.lineWidth = 1; g.beginPath(); g.arc(0, 0, R * 0.955, 0, TAU); g.stroke();
      g.save(); g.rotate(t * 0.14); g.strokeStyle = v + '.6)'; ring(g, R * 0.945, 72, R * 0.024, 6, 1); g.restore();
      g.save(); g.rotate(-t * 0.2); g.strokeStyle = v + '.55)'; g.lineWidth = 1.3; poly(g, R * 0.86, 3, -Math.PI / 2); poly(g, R * 0.86, 3, Math.PI / 2);
      for (let i = 0; i < 6; i++) { const a = i / 6 * TAU - Math.PI / 2, x = Math.cos(a) * R * 0.86, y = Math.sin(a) * R * 0.86; g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y, R * 0.034, 0, TAU); g.fill(); g.stroke(); }
      g.restore();
      g.save(); g.rotate(t * 0.3); g.strokeStyle = v + '.42)'; g.lineWidth = 1; poly(g, R * 0.5, 4, 0); poly(g, R * 0.5, 4, Math.PI / 4); g.setLineDash([2, 8]); g.beginPath(); g.arc(0, 0, R * 0.66, 0, TAU); g.stroke(); g.setLineDash([]); g.restore();
      g.restore();
      for (const s of stars) {                                    // 星点
        const a = Math.max(0, Math.sin(s.ph + t * s.sp)); if (a < 0.05) continue;
        g.fillStyle = s.violet ? '#8f74f4' : '#ffffff'; star4(g, s.x * W, s.y * H, s.r * (0.6 + 0.4 * a), a * (s.violet ? 0.8 : 0.95));
      }
      g.globalAlpha = 1;
      for (const f of feathers) {                                 // 白羽
        const y = (((f.y * H + f.v * t) % (H + 160)) + H + 160) % (H + 160) - 80, x = f.x * W + Math.sin(f.ph + t * 0.9) * f.sway, s = f.s;
        g.save(); g.translate(x, y); g.rotate(f.rot + Math.sin(f.ph + t * 0.9) * 0.45); g.globalAlpha = 0.55 + f.z * 0.4;
        g.fillStyle = 'rgba(92,70,190,.14)'; g.beginPath(); g.moveTo(4, -s + 6); g.bezierCurveTo(s * 0.5 + 4, -s * 0.5 + 6, s * 0.42 + 4, s * 0.55 + 6, 4, s + 6); g.bezierCurveTo(-s * 0.42 + 4, s * 0.55 + 6, -s * 0.5 + 4, -s * 0.5 + 6, 4, -s + 6); g.fill();
        g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(0, -s); g.bezierCurveTo(s * 0.5, -s * 0.5, s * 0.42, s * 0.55, 0, s); g.bezierCurveTo(-s * 0.42, s * 0.55, -s * 0.5, -s * 0.5, 0, -s); g.fill();
        g.strokeStyle = 'rgba(150,130,226,.75)'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, -s * 0.94); g.lineTo(0, s * 1.34);
        for (let i = -3; i <= 3; i++) { const yy = i * s * 0.22; g.moveTo(0, yy); g.lineTo(s * 0.26, yy - s * 0.14); g.moveTo(0, yy); g.lineTo(-s * 0.26, yy - s * 0.14); }
        g.stroke(); g.restore();
      }
      g.globalAlpha = 1;
    };
  },

  qwen(W, H, cx, cy, R) {
    const fiber = texture(128, () => { const v = Math.random(); return [70, 90, 130, v * v * v * 40]; });
    const ridge = (x, seed, oct) => fbm(x, seed, oct, 256);
    const layers = [
      { base: 0.6, amp: 0.2, f: 2.1, seed: 3.7, drift: 0.012, col: '150,170,208', a: 0.5 },
      { base: 0.7, amp: 0.24, f: 2.8, seed: 9.2, drift: 0.022, col: '66,98,168', a: 0.72 },
      { base: 0.82, amp: 0.26, f: 3.6, seed: 15.4, drift: 0.038, col: '22,48,120', a: 0.92 }
    ];
    const petals = Array.from({ length: 30 }, () => { const z = Math.random(); return { x: Math.random(), y: Math.random(), s: mix(5, 13, z), vx: mix(24, 80, z), vy: mix(20, 64, z), rot: rnd(0, TAU), spin: rnd(-1.6, 1.6), ph: rnd(0, TAU), tone: pick(['#f4b9cf', '#fbdde8', '#ffffff', '#c9dcff']), z }; });
    const birds = Array.from({ length: 6 }, (_, i) => ({ x: 0.08 + i * 0.045 + rnd(-0.01, 0.01), y: 0.2 + Math.abs(i - 2.5) * 0.022 + rnd(-0.008, 0.008), s: rnd(7, 12), ph: rnd(0, TAU) }));
    return (g, t) => {
      g.fillStyle = lin(g, 0, 0, 0, H, [[0, '#f8f5ee'], [0.6, '#f1eee6'], [1, '#e6e8ee']]); g.fillRect(0, 0, W, H);
      tile(g, fiber, W, H, 1.8, 0, 0);
      const sunX = cx + R * 0.72, sunY = cy - R * 0.62, sr = R * 0.3;                  // 朱砂日
      g.fillStyle = rad(g, sunX, sunY, 0, sr * 2.4, [[0, 'rgba(206,70,50,.22)'], [1, 'rgba(206,70,50,0)']]); g.fillRect(sunX - sr * 2.4, sunY - sr * 2.4, sr * 4.8, sr * 4.8);
      g.fillStyle = rad(g, sunX, sunY, sr * 0.55, sr, [[0, 'rgba(202,62,44,.92)'], [0.88, 'rgba(202,62,44,.88)'], [1, 'rgba(202,62,44,0)']]); g.beginPath(); g.arc(sunX, sunY, sr, 0, TAU); g.fill();
      for (const L of layers) {                                   // 远山，三层，各自慢慢平移
        g.beginPath(); g.moveTo(0, H);
        for (let x = 0; x <= W + 12; x += 12) { const n = ridge(x / W * L.f + t * L.drift, L.seed, 5); g.lineTo(x, H * (L.base - (n - 0.38) * L.amp * 1.9)); }
        g.lineTo(W, H); g.closePath();
        g.fillStyle = lin(g, 0, H * (L.base - L.amp), 0, H * 1.02, [[0, `rgba(${L.col},${L.a})`], [0.55, `rgba(${L.col},${L.a * 0.38})`], [1, `rgba(${L.col},0.04)`]]); g.fill();
      }
      for (let i = 0; i < 3; i++) {                               // 山间的雾
        const y = H * (0.66 + i * 0.1), x = ((t * (14 + i * 9) + i * 400) % (W * 1.6)) - W * 0.3;
        g.fillStyle = rad(g, x, y, 0, W * 0.42, [[0, 'rgba(250,250,252,.8)'], [1, 'rgba(250,250,252,0)']]); g.save(); g.translate(0, y); g.scale(1, 0.16); g.translate(0, -y); g.fillRect(x - W * 0.42, y - W * 0.42, W * 0.84, W * 0.84); g.restore();
      }
      const N = 260, prog = easeIO((t - 0.35) / 1.25), n = Math.floor(N * prog);        // 一笔圆相：起笔重、收笔枯
      g.lineCap = 'butt';
      const A0 = -2.2, SPAN = 5.75, seg = SPAN / N;
      if (n > 1) { g.strokeStyle = 'rgba(40,74,160,.09)'; g.lineWidth = R * 0.15; g.beginPath(); g.arc(cx, cy, R, A0, A0 + n * seg); g.stroke(); }   // 墨晕
      g.strokeStyle = '#17307a';                                  // 主笔：不透明小段首尾相接，宽度沿笔画变化
      for (let i = 0; i < n; i++) {
        const u = i / N, a0 = A0 + i * seg, a1 = a0 + seg * 1.25;
        const body = Math.pow(Math.sin(Math.PI * Math.min(1, u * 0.9 + 0.1)), 0.6), dry = c01((u - 0.74) / 0.26), w = R * 0.082 * (0.25 + 0.75 * body), wob = 1 + 0.01 * Math.sin(u * 8);
        if (dry <= 0) { g.lineWidth = w; g.beginPath(); g.arc(cx, cy, R * wob, a0, a1); g.stroke(); continue; }
        for (let s = 0; s < 4; s++) {                             // 收笔：笔毛散开成几股，越往后越细
          const off = (s - 1.5) / 3 * w * (1 + dry * 0.5), sw = w * 0.2 * (1 - dry * (0.35 + s * 0.16));
          if (sw <= 0.4) continue;
          g.lineWidth = sw; g.beginPath(); g.arc(cx, cy, R * wob + off, a0, a1); g.stroke();
        }
      }
      g.lineCap = 'round';
      g.strokeStyle = 'rgba(24,36,64,.78)'; g.lineWidth = 1.6; g.lineCap = 'round';    // 飞鸟
      for (const b of birds) { const x = ((b.x * W + t * 26) % (W * 1.1)), y = b.y * H + Math.sin(t * 0.8 + b.ph) * 6, flap = Math.sin(t * 7 + b.ph) * b.s * 0.35;
        g.beginPath(); g.moveTo(x - b.s, y - flap); g.quadraticCurveTo(x - b.s * 0.4, y - b.s * 0.5, x, y); g.quadraticCurveTo(x + b.s * 0.4, y - b.s * 0.5, x + b.s, y - flap); g.stroke(); }
      for (const p of petals) {                                   // 花瓣
        const x = (((p.x * W + p.vx * t) % (W + 80)) + W + 80) % (W + 80) - 40 + Math.sin(p.ph + t * 1.3) * 16, y = (((p.y * H + p.vy * t) % (H + 80)) + H + 80) % (H + 80) - 40, s = p.s;
        g.save(); g.translate(x, y); g.rotate(p.rot + p.spin * t); g.scale(1, 0.5 + 0.5 * Math.sin(p.ph + t * 2.4)); g.globalAlpha = 0.6 + p.z * 0.38;
        g.fillStyle = p.tone; g.beginPath(); g.moveTo(0, -s); g.bezierCurveTo(s * 0.9, -s * 0.6, s * 0.7, s * 0.6, 0, s); g.bezierCurveTo(-s * 0.7, s * 0.6, -s * 0.9, -s * 0.6, 0, -s); g.fill();
        g.strokeStyle = 'rgba(200,110,140,.35)'; g.lineWidth = 0.8; g.stroke(); g.restore();
      }
      g.globalAlpha = 1;
    };
  },

  generic(W, H, cx, cy, R) {
    const stars = Array.from({ length: 90 }, () => ({ x: Math.random(), y: Math.random(), r: rnd(2, 9), ph: rnd(0, TAU), sp: rnd(1, 3) }));
    return (g, t) => {
      g.fillStyle = rad(g, cx, cy, 0, Math.hypot(W, H) * 0.8, [[0, '#2a3a78'], [0.5, '#121a44'], [1, '#050818']]); g.fillRect(0, 0, W, H);
      g.save(); g.translate(cx, cy); g.strokeStyle = 'rgba(180,200,255,.5)'; g.lineWidth = 1.4; g.beginPath(); g.arc(0, 0, R, 0, TAU); g.stroke();
      g.rotate(t * 0.12); ring(g, R * 0.95, 72, R * 0.024, 6, 1); g.restore();
      g.fillStyle = '#fff'; for (const s of stars) { const a = Math.max(0, Math.sin(s.ph + t * s.sp)); if (a > 0.05) star4(g, s.x * W, s.y * H, s.r * (0.6 + 0.4 * a), a * 0.9); }
      g.globalAlpha = 1;
    };
  }
};

/* ── 主题：文字、颜色、进出场的生长方式 ──
   grow(u,v,ar) 返回这个像素「被盖住的时刻」（越小越早），out 同理是「被揭开的时刻」。 */
const SEEDS = [[0.18, 0.3], [0.78, 0.22], [0.5, 0.62], [0.12, 0.86], [0.9, 0.78], [0.42, 0.08]];
const THEMES = {
  deepseek: { name: 'DeepSeek', en: 'LITTLE WHALE', cn: '小鲸鱼', glyph: '鲸', verse: '潮声渐近，她从深海回来。', ink: '#ffffff', sub: 'rgba(214,240,255,.76)', acc: '#7fe6ff', shadow: 'rgba(0,16,60,.6)',
    font: '"Segoe UI","Noto Sans SC",sans-serif', weight: 800, track: '.06em', soft: 0.03, edge: [226, 250, 255], edgeMode: 'lighter',
    grow: (u, v) => (1 - v) + (fbm(u * 3, v * 3, 3) - 0.5) * 0.12 + Math.sin(u * 11) * 0.018,
    out: (u, v) => v + (fbm(u * 3 + 5, v * 3, 3) - 0.5) * 0.12 + Math.sin(u * 9 + 1) * 0.018 },
  claude: { name: 'Claude', en: 'THE SCHOLAR', cn: '学者', glyph: '卷', verse: '翻开下一页，故事继续。', ink: '#4a2c12', sub: 'rgba(96,60,24,.78)', acc: '#c4702a', shadow: 'rgba(110,64,16,.42)',
    font: 'Georgia,"Times New Roman","Noto Serif SC",serif', weight: 400, track: '.02em', italic: true, soft: 0.022, edge: [255, 236, 186], edgeMode: 'lighter',
    grow: (u, v) => u * 0.84 + (1 - v) * 0.26 + (fbm(u * 4, v * 4, 2) - 0.5) * 0.03,
    out: (u, v) => u * 0.84 + (1 - v) * 0.26 + (fbm(u * 4 + 3, v * 4, 2) - 0.5) * 0.03 },
  gpt: { name: 'GPT', en: 'WHITE DRAGON', cn: '白龙', glyph: '龙', verse: '晨光落在龙翼上。', ink: '#33247e', sub: 'rgba(64,46,150,.78)', acc: '#8468f0', shadow: 'rgba(70,48,170,.4)',
    font: '"Segoe UI Light","Segoe UI","Noto Sans SC",sans-serif', weight: 300, track: '.22em', soft: 0.045, edge: [255, 255, 255], edgeMode: 'lighter',
    grow: (u, v, ar) => { const x = (u - 0.5) * ar, y = v - 0.5, d = Math.hypot(x, y) / Math.hypot(0.5 * ar, 0.5), a = Math.atan2(y, x); return d * (1 - 0.13 * Math.cos(a * 12)) + (fbm(u * 5, v * 5, 2) - 0.5) * 0.05; },
    out: (u, v, ar) => { const x = (u - 0.62) * ar, y = v - 0.48, d = Math.hypot(x, y) / Math.hypot(0.62 * ar, 0.52), a = Math.atan2(y, x); return d * (1 - 0.1 * Math.cos(a * 12 + 0.26)) + (fbm(u * 5 + 2, v * 5, 2) - 0.5) * 0.05; } },
  qwen: { name: 'Qwen', en: 'BLUE PORCELAIN', cn: '青花', glyph: '青', verse: '一笔青花，落在素瓷。', ink: '#17264a', sub: 'rgba(34,52,98,.78)', acc: '#c8402f', shadow: 'rgba(20,40,100,.36)', seal: '青花',
    font: 'Georgia,"KaiTi","STKaiti","Noto Serif SC",serif', weight: 400, track: '.08em', cnFont: '"KaiTi","STKaiti","Noto Serif SC","SimSun",serif', soft: 0.06, edge: [28, 58, 140], edgeMode: 'source-over',
    grow: (u, v, ar) => { let d = 9; for (const [sx, sy] of SEEDS) d = Math.min(d, Math.hypot((u - sx) * ar, v - sy)); return d * 0.9 + (fbm(u * 5 * ar, v * 5, 4) - 0.5) * 0.62; },
    out: (u, v, ar) => fbm(u * 4 * ar + 7.3, v * 4 + 3.1, 4) * 0.8 + (1 - u) * 0.3 },
  generic: { name: '', en: 'COMPANION', cn: '', glyph: '', verse: '', ink: '#ffffff', sub: 'rgba(214,226,255,.76)', acc: '#9fb6ff', shadow: 'rgba(0,6,30,.6)',
    font: '"Segoe UI","Noto Sans SC",sans-serif', weight: 700, track: '.08em', soft: 0.05, edge: [220, 230, 255], edgeMode: 'lighter',
    grow: (u, v, ar) => Math.hypot((u - 0.5) * ar, v - 0.5) + (fbm(u * 4, v * 4, 3) - 0.5) * 0.2,
    out: (u, v, ar) => Math.hypot((u - 0.5) * ar, v - 0.5) + (fbm(u * 4 + 9, v * 4, 3) - 0.5) * 0.2 }
};

/* ── 舞台 DOM ── */
const EASE = 'cubic-bezier(.16,1,.3,1)';
const style = document.createElement('style');
style.textContent = `
.cfx{position:fixed;inset:0;z-index:9600;display:none;overflow:hidden;cursor:pointer;user-select:none;contain:strict;--ink:#fff;--sub:rgba(255,255,255,.7);--acc:#7fe6ff;--shadow:rgba(0,0,0,.5)}
.cfx.live{display:block}
.cfx-cv{position:absolute;inset:0;width:100%;height:100%}
.cfx-fig{position:absolute;left:0;top:0;transform-origin:0 0;opacity:0;transform:translate3d(7%,2%,0) scale(1.07);pointer-events:none;-webkit-user-drag:none;
  filter:drop-shadow(0 26px 44px var(--shadow));transition:opacity .25s ease,transform .3s ease;will-change:transform,opacity}
.cfx.s-in .cfx-fig{opacity:1;transform:none;transition:opacity .7s ease,transform 1.9s ${EASE}}
.cfx.s-out .cfx-fig{opacity:1;transform:var(--land,none);transition:transform .82s cubic-bezier(.6,0,.2,1)}
.cfx.s-gone .cfx-fig{opacity:0;transition:opacity .26s ease,transform .82s cubic-bezier(.6,0,.2,1)}
.cfx-glyph{position:absolute;left:3.5vw;top:50%;font:400 min(58vh,34vw)/1 "KaiTi","STKaiti","Noto Serif SC","SimSun",serif;color:var(--ink);opacity:0;transform:translate3d(-3%,-52%,0) scale(1.06);pointer-events:none;transition:opacity .35s ease,transform .5s ease}
.cfx.s-in .cfx-glyph{opacity:.075;transform:translate3d(0,-52%,0);transition:opacity 1.2s ease .1s,transform 2.4s ${EASE}}
.cfx.s-out .cfx-glyph{opacity:0;transition:opacity .3s ease}
.cfx-copy{position:absolute;left:8vw;top:50%;width:min(46vw,640px);transform:translate3d(0,-50%,0);color:var(--ink);pointer-events:none}
.cfx-copy>*{opacity:0;transform:translate3d(0,22px,0);transition:opacity .3s ease,transform .35s ease}
.cfx.s-in .cfx-copy>*{opacity:1;transform:none;transition:opacity .8s ease calc(var(--i) * 90ms),transform 1.1s ${EASE} calc(var(--i) * 90ms)}
.cfx.s-out .cfx-copy>*{opacity:0;transform:translate3d(-26px,0,0);transition:opacity .32s ease calc(var(--i) * 30ms),transform .45s ease calc(var(--i) * 30ms)}
.cfx-eyebrow{display:flex;align-items:center;gap:14px;font:600 11.5px/1 ui-monospace,"SF Mono",Consolas,monospace;letter-spacing:.42em;color:var(--sub)}
.cfx-eyebrow i{width:38px;height:1px;background:var(--acc)}
.cfx-eyebrow b{font-weight:700;color:var(--acc)}
.cfx .cfx-name{margin:20px 0 0;padding:0;display:flex;font-size:min(13.5vh,8.6vw);line-height:1.02;white-space:nowrap;color:var(--ink)!important;text-shadow:none;background:none}
.cfx .cfx-title strong{color:var(--ink)!important}
.cfx-name span{display:block;overflow:hidden;padding:.06em 0 .12em}
.cfx-name b{display:block;font-weight:inherit;transform:translate3d(0,112%,0);transition:transform .3s ease}
.cfx.s-in .cfx-name b{transform:none;transition:transform 1.05s ${EASE} calc(140ms + var(--n) * 55ms)}
.cfx-rule{margin:20px 0 0;height:1px;width:100%;background:linear-gradient(90deg,var(--acc),color-mix(in srgb,var(--acc) 20%,transparent) 70%,transparent);transform-origin:0 50%}
.cfx .cfx-rule{transform:scaleX(0)}
.cfx.s-in .cfx-rule{transform:scaleX(1);transition:opacity .4s ease,transform 1.3s ${EASE} .32s}
.cfx-title{margin-top:20px;display:flex;align-items:baseline;gap:16px}
.cfx-title strong{font-size:min(4.4vh,30px);font-weight:600;letter-spacing:.3em}
.cfx-title em{font:600 12px/1 ui-monospace,"SF Mono",Consolas,monospace;letter-spacing:.34em;color:var(--sub);font-style:normal}
.cfx-verse{margin-top:14px;font-size:min(2.3vh,16px);letter-spacing:.22em;color:var(--sub)}
.cfx-seal{position:absolute;right:5.5vw;bottom:9vh;width:54px;padding:9px 0;border-radius:5px;background:#c8402f;color:#fff5ee;font:700 22px/1.16 "KaiTi","STKaiti","SimSun",serif;text-align:center;writing-mode:vertical-rl;letter-spacing:.1em;
  box-shadow:inset 0 0 0 2px #c8402f,inset 0 0 0 3.5px rgba(255,245,238,.85);opacity:0;transform:scale(1.5) rotate(-8deg);transition:opacity .25s ease,transform .3s ease;pointer-events:none}
.cfx.s-in .cfx-seal{opacity:.94;transform:rotate(-4deg);transition:opacity .28s ease .95s,transform .5s cubic-bezier(.3,1.5,.5,1) .95s}
.cfx.s-out .cfx-seal{opacity:0;transition:opacity .25s ease}
.cfx-skip{position:absolute;right:28px;bottom:22px;font:500 10.5px/1 ui-monospace,"SF Mono",Consolas,monospace;letter-spacing:.28em;color:var(--sub);opacity:0;transition:opacity .4s ease;pointer-events:none}
.cfx.s-in .cfx-skip{opacity:.6;transition:opacity .8s ease .8s}
.cfx.s-out .cfx-skip{opacity:0}
@media (max-width:900px){.cfx-copy{left:6vw;width:60vw}.cfx-verse{display:none}}
`;
document.head.append(style);

const root = document.createElement('div');
root.className = 'cfx';
root.setAttribute('aria-hidden', 'true');
root.innerHTML = `<canvas class="cfx-cv"></canvas><div class="cfx-glyph"></div><img class="cfx-fig" alt="" draggable="false">
<div class="cfx-copy"><div class="cfx-eyebrow" style="--i:0"><i></i><span></span></div><h2 class="cfx-name" style="--i:1"></h2><div class="cfx-rule" style="--i:2"></div>
<div class="cfx-title" style="--i:3"><strong></strong><em></em></div><div class="cfx-verse" style="--i:4"></div></div>
<div class="cfx-seal"></div><div class="cfx-skip">CLICK · ESC TO SKIP</div>`;
document.body.append(root);
const cv = root.querySelector('.cfx-cv'), g = cv.getContext('2d');
const fig = root.querySelector('.cfx-fig'), glyph = root.querySelector('.cfx-glyph'), seal = root.querySelector('.cfx-seal');
const elEyebrow = root.querySelector('.cfx-eyebrow span'), elName = root.querySelector('.cfx-name'), elTitle = root.querySelector('.cfx-title strong'), elEn = root.querySelector('.cfx-title em'), elVerse = root.querySelector('.cfx-verse');
const maskCv = document.createElement('canvas'), maskG = maskCv.getContext('2d');
const edgeCv = document.createElement('canvas'), edgeG = edgeCv.getContext('2d');

/* ── 生长图：按主题和窗口比例缓存 ── */
const growCache = new Map();
function growth(key, theme, W, H) {
  const MW = 384, MH = Math.max(120, Math.round(MW * H / W)), id = key + ':' + MW + 'x' + MH;
  if (growCache.has(id)) return growCache.get(id);
  const ar = W / H, build = (fn) => {
    const a = new Float32Array(MW * MH); let lo = Infinity, hi = -Infinity;
    for (let j = 0, k = 0; j < MH; j++) for (let i = 0; i < MW; i++, k++) { const v = fn((i + 0.5) / MW, (j + 0.5) / MH, ar); a[k] = v; if (v < lo) lo = v; if (v > hi) hi = v; }
    const s = 1 / (hi - lo || 1); for (let k = 0; k < a.length; k++) a[k] = (a[k] - lo) * s;
    return a;
  };
  const out = { MW, MH, gin: build(theme.grow), gout: build(theme.out) };
  if (growCache.size > 6) growCache.delete(growCache.keys().next().value);
  growCache.set(id, out);
  return out;
}

/* ── 时间线（秒） ── */
const T_COVER = 0.68, T_TEXT = 0.52, T_LEAVE = 2.0, T_OPEN = 2.08, T_OPENLEN = 0.8, T_END = 2.95;
let run = null, bypass = false;
const canPlay = () => !reduce.matches && !document.hidden && lobby.classList.contains('active') && !document.body.classList.contains('workspace-panel-open');

function landing(base) {
  // 立绘最后要落到的位置：首页里正在显示的那个骨骼舞台；量不到就用整块立绘区域
  let r = null;
  for (const w of hero.querySelectorAll('.actor .world')) { const b = w.getBoundingClientRect(); if (b.width > 40 && b.height > 40) r = b; }
  if (!r) { const b = hero.getBoundingClientRect(); const h = Math.min(b.height, b.width * 1.5); r = { left: b.left + (b.width - h / 1.5) / 2, top: b.bottom - h, width: h / 1.5, height: h }; }
  const s = r.height / base.h;
  return `translate3d(${(r.left + r.width / 2 - base.w * s / 2 - base.x).toFixed(1)}px,${(r.top - base.y).toFixed(1)}px,0) scale(${s.toFixed(4)})`;
}

function start(id, commit) {
  const key = THEMES[id] ? id : 'generic', th = THEMES[key];
  const W = innerWidth, H = innerHeight;
  const card = picker.querySelector(`[data-character-id="${CSS.escape(id)}"]`);
  const cards = [...picker.querySelectorAll('[data-character-id]')];
  const label = th.name || card?.querySelector('b,strong,.name')?.textContent?.trim() || id;

  // 文字
  for (const [k, v] of [['--ink', th.ink], ['--sub', th.sub], ['--acc', th.acc], ['--shadow', th.shadow]]) root.style.setProperty(k, v);
  elEyebrow.innerHTML = `CHARACTER&nbsp;&nbsp;<b>${String(Math.max(1, cards.indexOf(card) + 1)).padStart(2, '0')}</b>&nbsp;/&nbsp;${String(cards.length || 1).padStart(2, '0')}`;
  elName.replaceChildren(...[...label].map((ch, n) => { const s = document.createElement('span'), b = document.createElement('b'); b.textContent = ch === ' ' ? ' ' : ch; b.style.setProperty('--n', n); s.append(b); return s; }));
  Object.assign(elName.style, { fontFamily: th.font, fontWeight: th.weight, letterSpacing: th.track, fontStyle: th.italic ? 'italic' : 'normal' });
  elTitle.textContent = th.cn; elTitle.style.fontFamily = th.cnFont || '"Noto Serif SC","Source Han Serif SC","STZhongsong","SimSun",serif';
  elEn.textContent = th.en; elVerse.textContent = th.verse; elVerse.style.fontFamily = elTitle.style.fontFamily;
  glyph.textContent = th.glyph; seal.textContent = th.seal || ''; seal.style.display = th.seal ? '' : 'none';

  // 立绘：占屏幕右侧，比窗口略高
  const ph = H * 1.08, pw = ph / 1.5, base = { x: W * 0.665 - pw / 2, y: H * 0.035, w: pw, h: ph };
  Object.assign(fig.style, { left: base.x + 'px', top: base.y + 'px', width: pw + 'px', height: ph + 'px' });
  fig.style.removeProperty('--land');
  fig.src = `/story/assets/sprites/${encodeURIComponent(id)}-normal.webp?v=20261019-sleeve-approved1`;
  fig.style.visibility = 'visible';
  fig.onerror = () => { fig.style.visibility = 'hidden'; };

  cv.width = W; cv.height = H;
  const gm = growth(key, th, W, H);
  maskCv.width = edgeCv.width = gm.MW; maskCv.height = edgeCv.height = gm.MH;
  const mImg = maskG.createImageData(gm.MW, gm.MH), eImg = edgeG.createImageData(gm.MW, gm.MH);
  const md = mImg.data, ed = eImg.data;
  for (let k = 0; k < md.length; k += 4) { md[k] = md[k + 1] = md[k + 2] = 255; ed[k] = th.edge[0]; ed[k + 1] = th.edge[1]; ed[k + 2] = th.edge[2]; }
  const draw = SCENES[key](W, H, W * 0.665, H * 0.47, Math.min(H * 0.37, W * 0.24));

  root.className = 'cfx live';
  const me = run = { t0: performance.now(), skip: 0, swapped: false, stage: 0, raf: 0, commit, q: 1, frames: 0 };
  me.bench = (n = 20) => {                        // 调试用：一帧背景、一帧遮罩各要多少毫秒
    let a = performance.now(); for (let i = 0; i < n; i++) draw(g, 1 + i * 0.016); const scene = (performance.now() - a) / n;
    a = performance.now(); for (let i = 0; i < n; i++) { masks(0.5, 0); g.globalCompositeOperation = 'destination-in'; g.drawImage(maskCv, 0, 0, W, H); g.globalCompositeOperation = th.edgeMode; g.drawImage(edgeCv, 0, 0, W, H); g.globalCompositeOperation = 'source-over'; }
    return { scene: +scene.toFixed(1), mask: +((performance.now() - a) / n).toFixed(1) };
  };
  const soft = th.soft, ew = soft * 2.2;
  function masks(pin, pout) {
    const tin = -soft + pin * (1 + soft * 2), tout = -soft + pout * (1 + soft * 2), { gin, gout } = gm, useOut = pout > 0, useIn = pin < 1;
    for (let k = 0, p = 3; k < gin.length; k++, p += 4) {
      let cov = 1, e = 0;
      if (useIn) { const d = (tin - gin[k]) / soft; cov = d <= -0.5 ? 0 : d >= 0.5 ? 1 : d + 0.5; const q = (tin - gin[k]) / ew; if (q > -2 && q < 2) e = Math.exp(-q * q * 2.2); }
      if (useOut) { const d = (tout - gout[k]) / soft; cov *= d <= -0.5 ? 1 : d >= 0.5 ? 0 : 0.5 - d; const q = (tout - gout[k]) / ew; if (q > -2 && q < 2) e = Math.max(e, Math.exp(-q * q * 2.2)); }
      md[p] = cov * 255; ed[p] = e * 235;
    }
    maskG.putImageData(mImg, 0, 0); edgeG.putImageData(eImg, 0, 0);
  }
  const frame = (now) => {
    if (run !== me) return;
    let t = (now - me.t0) / 1000 + me.skip;
    if (me.freeze != null && t > me.freeze) { me.skip -= t - me.freeze; t = me.freeze; }   // 调试用：停在某一刻
    if (!me.swapped && t >= T_COVER) { me.swapped = true; try { me.commit(); } catch {} }
    if (me.stage === 0 && t >= T_TEXT) { me.stage = 1; root.classList.add('s-in'); }
    if (me.stage === 1 && t >= T_LEAVE) { me.stage = 2; fig.style.setProperty('--land', landing(base)); root.classList.add('s-out'); }
    if (me.stage === 2 && t >= T_END - 0.3) { me.stage = 3; root.classList.add('s-gone'); }
    if (t >= T_END) { finish(); return; }
    // 自适应：开头半秒里如果平均一帧超过 36ms（机器吃力），把画布降到 0.62 倍分辨率再放大，文字和立绘是 DOM，不受影响
    me.frames++;
    if (me.q === 1 && me.frames === 14) { if ((now - me.t0) / 14 > 36) { me.q = 0.62; cv.width = Math.round(W * me.q); cv.height = Math.round(H * me.q); } }
    const pin = c01(t / T_COVER), pout = c01((t - T_OPEN) / T_OPENLEN);
    g.setTransform(me.q, 0, 0, me.q, 0, 0);
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    draw(g, t);
    if (pin < 1 || pout > 0) {
      masks(easeOut(pin), easeIO(pout));
      g.globalAlpha = 1; g.globalCompositeOperation = 'destination-in'; g.imageSmoothingEnabled = true;
      g.drawImage(maskCv, 0, 0, W, H);
      g.globalCompositeOperation = th.edgeMode; g.drawImage(edgeCv, 0, 0, W, H);
      g.globalCompositeOperation = 'source-over';
    }
    me.raf = requestAnimationFrame(frame);
  };
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H);
  me.raf = requestAnimationFrame(frame);
}
function finish() {
  const me = run; run = null;
  if (me) { cancelAnimationFrame(me.raf); if (!me.swapped) { me.swapped = true; try { me.commit(); } catch {} } }
  root.className = 'cfx';
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height);
  fig.removeAttribute('src');
}
function skip() {
  if (!run) return;
  const t = (performance.now() - run.t0) / 1000 + run.skip;
  if (t < T_COVER) return;                       // 还没盖严，先等它盖上
  if (t < T_LEAVE) run.skip += T_LEAVE - t;
}
root.addEventListener('click', skip);
addEventListener('keydown', (e) => { if (run && e.key === 'Escape') { e.stopPropagation(); skip(); } }, true);
document.addEventListener('visibilitychange', () => { if (run && document.hidden) finish(); });
addEventListener('resize', () => { if (run) finish(); });

/* ── 拦下角色卡的点击：先盖住，再放行 ── */
picker.addEventListener('click', (e) => {
  if (bypass) return;
  const btn = e.target.closest?.('[data-character-id]');
  if (!btn || !picker.contains(btn)) return;
  if (run) { e.stopPropagation(); e.preventDefault(); return; }
  const id = btn.dataset.characterId;
  if (!id || id === document.body.dataset.companion || !canPlay()) return;
  e.stopPropagation(); e.preventDefault();
  start(id, () => { bypass = true; try { btn.click(); } finally { bypass = false; } });
}, true);

/* preview(id) 不换人只看过场；preview(id, 1.4) 停在第 1.4 秒（调样式用），release() 继续播 */
window.HomeCastFx = { preview: (id, freezeAt) => { if (run) finish(); start(id, () => {}); if (freezeAt != null && run) run.freeze = freezeAt; }, release: () => { if (run) run.freeze = null; }, bench: (n) => run?.bench(n), skip, get playing() { return !!run; }, names: Object.keys(THEMES) };
})();
