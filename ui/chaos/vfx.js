/* Entropy Corridor — painted parallax scenes and anime-style combat effects. Original procedural artwork. */
(() => {
  'use strict';
  const TAU = Math.PI * 2;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = t => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
  const random = (a, b) => a + Math.random() * (b - a);
  const colors = { deepseek: '#63e5ff', claude: '#ffaf76', gpt: '#d7b9ff', qwen: '#ffe58e' };
  const glowCache = new Map(), backgroundCache = new Map();

  function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function glow(color) {
    if (glowCache.has(color)) return glowCache.get(color);
    const c = canvas(96, 96), g = c.getContext('2d');
    const gradient = g.createRadialGradient(48, 48, 0, 48, 48, 48);
    gradient.addColorStop(0, '#ffffff'); gradient.addColorStop(.12, color); gradient.addColorStop(.36, color + 'aa'); gradient.addColorStop(1, color + '00');
    g.fillStyle = gradient; g.fillRect(0, 0, 96, 96);
    if (glowCache.size > 24) glowCache.delete(glowCache.keys().next().value);
    glowCache.set(color, c); return c;
  }
  function normalizeColor(color) { return /^#[0-9a-f]{6}$/i.test(String(color)) ? String(color) : '#86dfff'; }
  function ellipse(g, x, y, rx, ry, fill) { g.beginPath(); g.ellipse(x, y, Math.max(.1, rx), Math.max(.1, ry), 0, 0, TAU); g.fillStyle = fill; g.fill(); }
  function path(g, points, color, width) {
    if (!points.length) return;
    g.beginPath(); g.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i++) g.lineTo(points[i][0], points[i][1]);
    g.strokeStyle = color; g.lineWidth = width; g.lineJoin = 'round'; g.lineCap = 'round'; g.stroke();
  }
  function seeded(seed) { return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; }; }
  function soft(g, x, y, r, color) { const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, color); gr.addColorStop(1, color.slice(0, 7) + '00'); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }
  function vfade(g, x, y, w, h, top, bottom) { const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, top); gr.addColorStop(1, bottom); g.fillStyle = gr; g.fillRect(x, y, w, h); }

  /* ---------- Scene painting ---------- */
  // Curved-eave roof used by pagodas, halls and gates.
  function roof(g, cx, y, w, h, fill, rim) {
    g.beginPath(); g.moveTo(cx - w / 2 - w * .08, y + h);
    g.quadraticCurveTo(cx - w * .3, y + h * .55, cx - w * .14, y); g.lineTo(cx + w * .14, y);
    g.quadraticCurveTo(cx + w * .3, y + h * .55, cx + w / 2 + w * .08, y + h); g.closePath(); g.fillStyle = fill; g.fill();
    if (rim) { g.strokeStyle = rim; g.lineWidth = 1.2; g.beginPath(); g.moveTo(cx - w / 2 - w * .08, y + h); g.quadraticCurveTo(cx - w * .3, y + h * .55, cx - w * .14, y); g.stroke(); }
  }
  function pagoda(g, cx, base, w, tiers, fill, rim, lit, r) {
    let y = base, tw = w;
    for (let i = 0; i < tiers; i++) {
      const bodyH = 26 - i * 2, roofH = 16;
      g.fillStyle = fill; g.fillRect(cx - tw * .36, y - bodyH, tw * .72, bodyH);
      if (lit) for (let k = -1; k <= 1; k++) if (r() > .35) { g.fillStyle = lit; g.fillRect(cx + k * tw * .2 - 3, y - bodyH + 7, 6, 9); soft(g, cx + k * tw * .2, y - bodyH + 11, 16, lit.slice(0, 7) + '30'); }
      y -= bodyH; roof(g, cx, y - roofH, tw * 1.25, roofH, fill, rim); y -= roofH; tw *= .82;
    }
    g.fillStyle = fill; g.fillRect(cx - 1.5, y - 30, 3, 30); for (let i = 0; i < 4; i++) ellipse(g, cx, y - 8 - i * 6, 4 - i * .6, 2, fill);
  }
  function ridge(g, w, y0, amp, freq, fill, seed) {
    const r = seeded(seed); g.beginPath(); g.moveTo(0, y0 + 300);
    for (let x = 0; x <= w; x += 24) g.lineTo(x, y0 - (Math.sin(x * freq + seed) * .5 + Math.sin(x * freq * 2.7 + seed * 3) * .25 + r() * .15) * amp);
    g.lineTo(w, y0 + 300); g.closePath(); g.fillStyle = fill; g.fill();
  }
  // Wisteria raceme cluster: tapering strands of tiny florets, pale at the stem and deep violet at the tip.
  function wisteria(g, x, top, len, r, hues) {
    const strands = 5 + Math.floor(r() * 4);
    for (let s = 0; s < strands; s++) {
      const sx = x + (s - strands / 2) * 6 + (r() - .5) * 8, sl = len * (.45 + r() * .6), bend = (r() - .5) * 10;
      for (let k = 0; k < sl; k += 2.6) {
        const t = k / sl, spread = (1 - t) * 5 + 1, size = (1 - t) * 2.4 + 1;
        const cx = sx + bend * t * t + (r() - .5) * spread * 2, cy = top + k + (r() - .5) * 2;
        const c = t < .3 ? '#e6d6ff' : t < .65 ? hues[Math.floor(r() * hues.length)] : '#7a5ad0';
        g.globalAlpha = .55 + (1 - t) * .4; ellipse(g, cx, cy, size, size * .8, c);
        if (r() > .7) { g.globalAlpha = .5; ellipse(g, cx - .5, cy - .6, size * .45, size * .35, '#ffffff'); }
      }
    }
    g.globalAlpha = 1;
  }
  function lantern(g, x, ground, fill, light) {
    g.fillStyle = fill; g.fillRect(x - 10, ground - 14, 20, 14); g.fillRect(x - 4, ground - 44, 8, 30);
    g.fillRect(x - 14, ground - 62, 28, 18); roof(g, x, ground - 78, 34, 16, fill);
    g.fillStyle = light; g.fillRect(x - 8, ground - 58, 16, 10); soft(g, x, ground - 53, 46, light.slice(0, 7) + '55');
  }
  function crystal(g, x, base, w, h, fill, edge, lean = 0) {
    g.beginPath(); g.moveTo(x - w / 2, base); g.lineTo(x - w * .35 + lean * .5, base - h * .7); g.lineTo(x + lean, base - h); g.lineTo(x + w * .38 + lean * .5, base - h * .72); g.lineTo(x + w / 2, base); g.closePath(); g.fillStyle = fill; g.fill();
    g.strokeStyle = edge; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x + lean, base - h); g.lineTo(x + w * .05, base); g.stroke();
    g.beginPath(); g.moveTo(x - w * .35 + lean * .5, base - h * .7); g.lineTo(x + lean, base - h); g.lineTo(x + w * .38 + lean * .5, base - h * .72); g.stroke();
  }
  function buildBackground(width, height, ground, floor) {
    const total = width * 2, r = seeded(911 + floor * 77);
    const base = canvas(width, height), b = base.getContext('2d');
    const far = canvas(total, height), f = far.getContext('2d');
    const mid = canvas(total, height), m = mid.getContext('2d');
    const near = canvas(total, height), n = near.getContext('2d');
    const fore = canvas(total, height), o = fore.getContext('2d');
    let color, lights = [];
    if (floor === 1) {
      // Moonlit temple town in light rain: violet sky, great moon, pagodas, wisteria and stone lanterns.
      color = '#8fb8ff';
      vfade(b, 0, 0, width, height, '#060a1e', '#1d2650'); vfade(b, 0, height * .45, width, height * .55, '#1d265000', '#2b2f5e');
      for (let i = 0; i < 120; i++) { b.fillStyle = '#ffffff' + (r() > .8 ? 'aa' : '44'); b.fillRect(r() * width, r() * height * .55, r() > .9 ? 2 : 1, 1); }
      soft(b, width * .63, height * .3, 300, '#9db7ff40'); soft(b, width * .63, height * .3, 150, '#d8e4ff55');
      ellipse(b, width * .63, height * .3, 92, 92, '#e9efff'); ellipse(b, width * .63 + 14, height * .3 + 10, 84, 84, '#dbe4ff');
      for (let i = 0; i < 9; i++) ellipse(b, width * .63 + (r() - .5) * 120, height * .3 + (r() - .5) * 120, 6 + r() * 14, 5 + r() * 10, '#c4d0f4' + '88');
      for (let i = 0; i < 5; i++) { b.globalAlpha = .35; ellipse(b, width * (.3 + r() * .6), height * (.22 + r() * .25), 160 + r() * 140, 12 + r() * 10, '#3a4680'); } b.globalAlpha = 1;
      ridge(f, total, ground - 170, 120, .004, '#1e2752', 3); ridge(f, total, ground - 110, 80, .007, '#18204a', 7);
      vfade(f, 0, ground - 200, total, 230, '#2a336800', '#2a3368aa');
      for (let i = 0; i < 9; i++) pagoda(m, 80 + i * 230 + r() * 60, ground - 40, 70 + r() * 30, 3 + Math.floor(r() * 3), '#111735', '#4a5a9a55', '#ffb35a', r);
      for (let i = 0; i < 14; i++) { const x = r() * total, h = 60 + r() * 60; ellipse(m, x, ground - 40 - h * .6, 40 + r() * 30, h * .6, '#0e1430'); }
      vfade(m, 0, ground - 120, total, 140, '#1a204600', '#1a2046dd');
      // Near: temple halls, railings and lanterns.
      for (let i = 0; i < 5; i++) {
        const x = 140 + i * 420 + r() * 80;
        n.fillStyle = '#0b0f26'; n.fillRect(x - 110, ground - 150, 220, 150); roof(n, x, ground - 205, 300, 58, '#0a0d22', '#6f80c255');
        for (let k = -2; k <= 2; k++) { n.fillStyle = '#090c1e'; n.fillRect(x + k * 44 - 5, ground - 150, 10, 150); }
        n.fillStyle = '#ffae5a'; n.fillRect(x - 30, ground - 120, 60, 40); soft(n, x, ground - 100, 90, '#ffae5a40');
        n.fillStyle = '#0b0f26'; for (let k = -1; k <= 1; k++) n.fillRect(x + k * 20 - 1, ground - 120, 2, 40);
      }
      n.fillStyle = '#0d1230'; n.fillRect(0, ground - 46, total, 6); n.fillRect(0, ground - 24, total, 4);
      for (let x = 0; x < total; x += 38) { n.fillStyle = '#0d1230'; n.fillRect(x, ground - 52, 7, 52); n.fillStyle = '#5c6cb055'; n.fillRect(x, ground - 52, 7, 2); }
      n.fillStyle = '#5c6cb044'; n.fillRect(0, ground - 46, total, 1);
      for (let i = 0; i < 6; i++) { const x = 60 + i * 330 + r() * 60; lantern(n, x, ground, '#141936', '#ffc070'); lights.push({ x, y: ground - 53, c: '#ffb35a', layer: .62 }); }
      // Wisteria trees.
      for (let i = 0; i < 4; i++) { const x = 250 + i * 480 + r() * 100; n.strokeStyle = '#0a0d20'; n.lineWidth = 16; n.beginPath(); n.moveTo(x, ground); n.bezierCurveTo(x - 30, ground - 140, x + 40, ground - 220, x - 10, ground - 300); n.stroke(); for (let k = 0; k < 6; k++) wisteria(n, x - 90 + k * 34 + r() * 20, ground - 300 - r() * 30, 70 + r() * 60, r, ['#b48cff', '#9d7aef', '#d8b8ff', '#8a6ad8']); }
      // Foreground: hanging wisteria and dark leaves along the top edge.
      // A gnarled branch runs along the top edge; wisteria hangs from it.
      for (let k = 0; k < 2; k++) {
        o.strokeStyle = k ? '#2a2246' : '#0b0918'; o.lineWidth = k ? 1.5 : 7; o.beginPath(); o.moveTo(0, 8);
        for (let x = 0; x <= total; x += 40) o.lineTo(x, 8 + Math.sin(x * .011) * 7 + Math.sin(x * .037) * 3 - (k ? 3 : 0));
        o.stroke();
      }
      for (let i = 0; i < 22; i++) { const x = i * 90 + r() * 50; wisteria(o, x, 8 + Math.sin(x * .011) * 7, 50 + r() * 90, r, ['#9d7aef', '#c7a6ff', '#7a5ad0']); }
    } else if (floor === 2) {
      // Mirror abyss: violet nebula, a shattered prism moon and crystal spires.
      color = '#c79bff';
      vfade(b, 0, 0, width, height, '#0a0618', '#2a1450');
      for (let i = 0; i < 6; i++) soft(b, r() * width, r() * height * .6, 140 + r() * 160, ['#7d3dd033', '#3d5bd033', '#d04da033'][i % 3]);
      for (let i = 0; i < 160; i++) { b.fillStyle = '#ffffff' + (r() > .85 ? 'cc' : '55'); b.fillRect(r() * width, r() * height * .7, r() > .92 ? 2 : 1, r() > .92 ? 2 : 1); }
      const cx = width * .58, cy = height * .3; soft(b, cx, cy, 220, '#c79bff55');
      for (let i = 0; i < 7; i++) { const a = i * TAU / 7, rr = 70; b.beginPath(); b.moveTo(cx, cy); b.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); b.lineTo(cx + Math.cos(a + .8) * rr * .9, cy + Math.sin(a + .8) * rr * .9); b.closePath(); b.fillStyle = i % 2 ? '#e6d6ff' : '#b896ff'; b.fill(); }
      ellipse(b, cx, cy, 22, 22, '#ffffff');
      for (let i = 0; i < 26; i++) crystal(f, r() * total, ground - 60, 40 + r() * 50, 140 + r() * 180, '#1d1240', '#7a5ac055', (r() - .5) * 30);
      vfade(f, 0, ground - 180, total, 200, '#2a145000', '#2a1450cc');
      for (let i = 0; i < 12; i++) { const x = r() * total, y = ground - 200 - r() * 120; crystal(m, x, y + 30, 70 + r() * 40, 50, '#251650', '#b48cff66'); m.save(); m.translate(x, y + 30); m.scale(1, -1); crystal(m, 0, 0, 70, 90 + r() * 60, '#1a1040', '#b48cff44'); m.restore(); }
      for (let i = 0; i < 18; i++) { const x = r() * total, h = 150 + r() * 220; crystal(n, x, ground, 50 + r() * 60, h, '#170c34', '#d6b8ff88', (r() - .5) * 40); lights.push({ x, y: ground - h * .55, c: '#c79bff', layer: .62 }); }
      for (let i = 0; i < 20; i++) { o.save(); o.translate(r() * total, 0); o.scale(1, -1); crystal(o, 0, 0, 30 + r() * 40, 60 + r() * 90, '#0a0620', '#9a7ad855'); o.restore(); }
    } else {
      // Entropy core: blood-red sky, an eclipsed core sun, ruined towers lit by magma.
      color = '#ff7857';
      vfade(b, 0, 0, width, height, '#12040a', '#4a0f1a'); vfade(b, 0, height * .5, width, height * .5, '#4a0f1a00', '#7a1e1e');
      const cx = width * .6, cy = height * .32; soft(b, cx, cy, 300, '#ff5a3a44'); soft(b, cx, cy, 140, '#ffb36a66');
      ellipse(b, cx, cy, 90, 90, '#ffcf8a'); ellipse(b, cx, cy, 80, 80, '#140408');
      for (let i = 0; i < 40; i++) { const a = r() * TAU; b.strokeStyle = '#ffb36a55'; b.lineWidth = 1 + r() * 2; b.beginPath(); b.moveTo(cx + Math.cos(a) * 92, cy + Math.sin(a) * 92); b.lineTo(cx + Math.cos(a) * (110 + r() * 70), cy + Math.sin(a) * (110 + r() * 70)); b.stroke(); }
      ridge(f, total, ground - 140, 90, .006, '#2a0a12', 5);
      for (let i = 0; i < 16; i++) { const x = r() * total, w = 30 + r() * 40, h = 120 + r() * 200; f.fillStyle = '#220810'; f.fillRect(x, ground - 60 - h, w, h + 60); for (let k = 0; k < 4; k++) if (r() > .5) { f.fillStyle = '#ff6a3a88'; f.fillRect(x + 6 + r() * (w - 12), ground - 60 - h + 20 + r() * h * .6, 3, 6); } }
      vfade(f, 0, ground - 160, total, 180, '#4a0f1a00', '#5a141add');
      for (let i = 0; i < 6; i++) { const x = 120 + i * 330; m.strokeStyle = '#1a0609'; m.lineWidth = 34; m.beginPath(); m.arc(x, ground - 170, 120, Math.PI * 1.05, TAU - .05); m.stroke(); m.strokeStyle = '#ff6a3a66'; m.lineWidth = 2; m.beginPath(); m.arc(x, ground - 170, 102, Math.PI * 1.1, TAU - .1); m.stroke(); m.fillStyle = '#16050a'; m.fillRect(x - 140, ground - 170, 36, 170); m.fillRect(x + 104, ground - 170, 36, 170); }
      for (let i = 0; i < 9; i++) { const x = r() * total; n.fillStyle = '#0e0306'; n.fillRect(x, 0, 6, 130 + r() * 120); for (let k = 0; k < 14; k++) ellipse(n, x + 3, 10 + k * 14, 6, 8, k % 2 ? '#1e070c' : '#140408'); }
      for (let i = 0; i < 12; i++) { const x = r() * total; n.fillStyle = '#ff5a2a'; n.fillRect(x, ground - 4, 40 + r() * 120, 3); lights.push({ x, y: ground - 4, c: '#ff6a3a', layer: .62 }); }
    }
    return { base, far, mid, near, fore, color, lights, floor };
  }
  function scene(state) {
    const width = state.width || 960, height = state.height || 540, ground = state.ground || 470, floor = clamp(Math.floor(state.floor || 1), 1, 3);
    const key = width + ':' + height + ':' + ground + ':' + floor;
    if (!backgroundCache.has(key)) {
      if (backgroundCache.size >= 3) backgroundCache.delete(backgroundCache.keys().next().value);
      const sc = buildBackground(width, height, ground, floor);
      // Pre-scale the parallax layers to buffer resolution once, so every frame is a plain copy.
      for (const name of ['base', 'far', 'mid', 'near']) { const src = sc[name], c = canvas(Math.round(src.width * BUF), Math.round(src.height * BUF)), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, c.width, c.height); sc[name + 'S'] = c; }
      backgroundCache.set(key, sc);
    }
    return backgroundCache.get(key);
  }
  // The painted layers are composited into a reduced-resolution buffer and scaled up once:
  // under software rasterization a few large blits dominate the frame, and the scene is soft anyway.
  const BUF = .6; let buffer = null, vignette = null;
  function drawBackground(out, state = {}) {
    const width = state.width || 960, height = state.height || 540, ground = state.ground || 470;
    const camera = Number(state.camera) || 0, time = Number(state.time) || 0, sc = scene(state), color = sc.color, floor = sc.floor;
    const vy = Number(state.cameraY) || 0;
    const bw = Math.round(width * BUF), bh = Math.round(height * BUF);
    if (!buffer || buffer.width !== bw || buffer.height !== bh) {
      buffer = canvas(bw, bh); vignette = canvas(bw, bh);
      const vg = vignette.getContext('2d'), v = vg.createRadialGradient(bw / 2, bh * .55, bh * .35, bw / 2, bh * .55, bw * .72);
      v.addColorStop(0, '#00000000'); v.addColorStop(1, '#00000099'); vg.fillStyle = v; vg.fillRect(0, 0, bw, bh);
    }
    // Reuse last frame's composite unless the camera moved a buffer pixel; lights refresh every other frame.
    const sig = R2(camera * BUF) + ':' + R2(vy * BUF) + ':' + floor, tick = (drawBackground.tick = (drawBackground.tick || 0) + 1);
    if (sig === drawBackground.sig && tick % 2) { out.save(); out.imageSmoothingEnabled = true; out.imageSmoothingQuality = 'low'; out.drawImage(buffer, 0, 0, width, height); out.restore(); weather(out, width, height, camera, time, floor); return; }
    drawBackground.sig = sig;
    let ctx = buffer.getContext('2d'); const R = Math.round;
    // Layers are copied 1:1 at integer buffer-pixel offsets; everything after is drawn in scene units.
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(sc.baseS, 0, 0);
    ctx.drawImage(sc.farS, R(-camera * .12 * BUF), R(-vy * .1 * BUF));
    ctx.setTransform(BUF, 0, 0, BUF, 0, 0);
    ctx.save(); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'low';
    // Drifting cloud / mist bands between layers.
    ctx.globalAlpha = .18;
    for (let i = 0; i < 3; i++) { const x = ((time * (8 + i * 5) - camera * .2 + i * 400) % (width + 600)) - 300; ctx.drawImage(glow(floor === 3 ? '#ff6a3a' : floor === 2 ? '#9a6ad8' : '#6a7ac0'), x, ground - 220 + i * 40 - vy * .2, 600, 90); }
    ctx.globalAlpha = 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(sc.midS, R(-camera * .3 * BUF), R(-vy * .25 * BUF));
    ctx.drawImage(sc.nearS, R(-camera * .62 * BUF), R(-vy * .55 * BUF));
    ctx.setTransform(BUF, 0, 0, BUF, 0, 0);
    // Flickering lights on the near layer.
    ctx.globalCompositeOperation = 'lighter';
    for (const l of sc.lights) { const x = l.x - camera * l.layer; if (x < -60 || x > width + 60) continue; const k = .55 + Math.sin(time * 3.1 + l.x) * .15 + Math.sin(time * 11 + l.x * 3) * .05; ctx.globalAlpha = k; const s = 70; ctx.drawImage(glow(l.c), x - s / 2, l.y - s / 2 - vy * .55, s, s); }
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    // Ground: polished stone with reflected sky light.
    const gy = ground - vy;
    const floorShade = ctx.createLinearGradient(0, gy, 0, height);
    floorShade.addColorStop(0, floor === 3 ? '#3a1218' : floor === 2 ? '#24163e' : '#1b2246'); floorShade.addColorStop(.12, floor === 3 ? '#16060a' : '#0c0f22'); floorShade.addColorStop(1, '#04050c');
    ctx.fillStyle = floorShade; ctx.fillRect(0, gy, width, height - gy + 40);
    const refl = ctx.createLinearGradient(0, gy, 0, height); refl.addColorStop(0, color + '30'); refl.addColorStop(1, color + '00'); ctx.fillStyle = refl; ctx.fillRect(width * .45, gy, width * .3, height - gy + 40);
    ctx.strokeStyle = color + '66'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(0, gy + .5); ctx.lineTo(width, gy + .5); ctx.stroke();
    ctx.strokeStyle = '#ffffff10'; ctx.lineWidth = 1;
    for (let i = -2; i < 10; i++) { const x = i * 120 - (camera * 1 % 120); ctx.beginPath(); ctx.moveTo(x, gy + 3); ctx.lineTo(width * .5 + (x - width * .5) * 1.6, height + 40); ctx.stroke(); }
    ctx.restore();
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(vignette, 0, 0);
    out.save(); out.imageSmoothingEnabled = true; out.imageSmoothingQuality = 'low'; out.drawImage(buffer, 0, 0, width, height); out.restore();
    weather(out, width, height, camera, time, floor);
  }
  const R2 = v => Math.round(v);
  // Weather at full resolution: rain + petals (1), rising motes (2), embers (3).
  function weather(ctx, width, height, camera, time, floor) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 40; i++) {
      const sp = floor === 1 ? 260 : floor === 2 ? -24 : -60;
      const x = ((i * 137.3 - camera * .5 + time * (floor === 1 ? -40 : 6)) % (width + 80) + width + 80) % (width + 80) - 40;
      const y = ((i * 71.7 + time * sp) % (height + 40) + height + 40) % (height + 40) - 20;
      if (floor === 1) { ctx.globalAlpha = .22; ctx.strokeStyle = '#9fb4ff'; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 5, y + 16); ctx.stroke(); }
      else { ctx.globalAlpha = .35 + Math.sin(time * 3 + i) * .25; ctx.fillStyle = floor === 2 ? '#d6b8ff' : '#ff8a4a'; ctx.fillRect(x, y, i % 4 ? 2 : 3, i % 4 ? 2 : 3); }
    }
    ctx.restore();
  }
  // Foreground overlay drawn after the actors: hanging blossoms, stalactites or flame walls, plus drifting petals.
  function drawForeground(ctx, state = {}) {
    const width = state.width || 960, height = state.height || 540, camera = Number(state.camera) || 0, time = Number(state.time) || 0;
    const sc = scene(state), floor = sc.floor, vy = Number(state.cameraY) || 0;
    ctx.save();
    // Only the top band of the foreground layer carries artwork; copy just that strip at an integer offset.
    const fx = Math.round(clamp(camera * 1.15, 0, sc.fore.width - width)), band = 150;
    ctx.drawImage(sc.fore, fx, 0, width, band, 0, Math.round(-vy * 1.1), width, band);
    if (floor === 3) {
      // Flame walls on both screen edges.
      ctx.globalCompositeOperation = 'lighter';
      for (const side of [0, 1]) for (let i = 0; i < 7; i++) {
        const x = side ? width - 10 - i * 9 : 10 + i * 9, h = 260 + Math.sin(time * 6 + i * 1.7 + side) * 60 + i * 20;
        const g = ctx.createLinearGradient(0, height, 0, height - h); g.addColorStop(0, '#ff3a1acc'); g.addColorStop(.5, '#ff7a2a66'); g.addColorStop(1, '#ffb36a00');
        ctx.fillStyle = g; ctx.globalAlpha = .5; ctx.beginPath(); ctx.moveTo(x - 30, height); ctx.quadraticCurveTo(x + Math.sin(time * 4 + i) * 20, height - h * .6, x + Math.sin(time * 5 + i) * 10, height - h); ctx.quadraticCurveTo(x + 20, height - h * .4, x + 30, height); ctx.fill();
      }
    }
    if (floor === 1) {
      // Falling wisteria petals in the foreground.
      for (let i = 0; i < 22; i++) {
        const x = ((i * 97.3 - camera * 1.2 + time * (20 + i % 5 * 8)) % (width + 60) + width + 60) % (width + 60) - 30;
        const y = ((i * 53.1 + time * (40 + i % 4 * 12)) % (height + 30) + height + 30) % (height + 30) - 15;
        ctx.save(); ctx.translate(x, y); ctx.rotate(time * 2 + i); ctx.scale(1, .45 + Math.abs(Math.sin(time * 3 + i)) * .55);
        ctx.globalAlpha = .75; ctx.fillStyle = i % 3 ? '#c7a6ff' : '#e6d6ff'; ctx.beginPath(); ctx.ellipse(0, 0, 4, 2.5, 0, 0, TAU); ctx.fill(); ctx.restore();
      }
    }
    ctx.restore();
  }

  /* ---------- Weapon trail ---------- */
  function crescent(ctx, x, y, radius, direction, phase, color, heavy) {
    const angle = lerp(-1.55, 1.55, ease(phase));
    const tail = clamp(phase * 2.5, .08, 1) * 1.75;
    ctx.save(); ctx.translate(x, y); ctx.scale(direction, 1); ctx.rotate(-.15);
    ctx.globalCompositeOperation = 'lighter';
    // Tapered blade arc: thickest just behind the leading edge, thinning to a hairline tail.
    const band = (r0, thick, start, col) => {
      const n = 18; ctx.beginPath();
      for (let i = 0; i <= n; i++) { const t = i / n, a = angle - tail * start * (1 - t), w = thick * Math.sin(Math.PI * Math.pow(t, .7)) ; ctx.lineTo(Math.cos(a) * (r0 + w), Math.sin(a) * (r0 + w)); }
      for (let i = n; i >= 0; i--) { const t = i / n, a = angle - tail * start * (1 - t), w = thick * .35 * Math.sin(Math.PI * Math.pow(t, .7)); ctx.lineTo(Math.cos(a) * (r0 - w), Math.sin(a) * (r0 - w)); }
      ctx.closePath(); ctx.fillStyle = col; ctx.fill();
    };
    const T = heavy ? 1.35 : 1;
    band(radius * .96, radius * .28 * T, 1, color + '30');
    band(radius, radius * .16 * T, .9, color + '90');
    band(radius * 1.02, radius * .07 * T, .7, '#ffffff');
    // Inner speed lines following the swing.
    ctx.strokeStyle = color + '70'; ctx.lineWidth = 1.2;
    for (let k = 1; k <= 3; k++) { ctx.beginPath(); ctx.arc(0, 0, radius * (1 - k * .09), angle - tail * (.5 - k * .1), angle - tail * .05); ctx.stroke(); }
    const tx = Math.cos(angle) * radius, ty = Math.sin(angle) * radius;
    ctx.drawImage(glow(color), tx - 26, ty - 26, 52, 52); ctx.drawImage(glow('#ffffff'), tx - 9, ty - 9, 18, 18);
    ctx.restore();
  }
  function drawWeaponTrail(ctx, state = {}) {
    const action = String(state.action || 'idle'), phase = clamp(Number(state.phase) || 0, 0, 1);
    if (!/light|heavy|launcher|dive|skill|ultimate/.test(action) || phase < .06 || phase > .91) return;
    const height = state.height || 124, x = state.x || 0, y = (state.y || 0) - height * .55;
    const color = normalizeColor(state.color || colors[state.id] || '#86dfff'), face = state.face < 0 ? -1 : 1;
    const heavy = /heavy|light4|launcher|dive|ultimate/.test(action);
    const radius = height * (heavy ? .82 : .68);
    ctx.save(); ctx.lineCap = 'round';
    const reverse = /light2|dive/.test(action);
    if (reverse) { ctx.translate(x, y); ctx.scale(1, -1); crescent(ctx, 0, 0, radius, face, phase, color, heavy); }
    else crescent(ctx, x, y, radius, face, phase, color, heavy);
    ctx.restore();
  }

  /* ---------- Effects ---------- */
  const DURATION = { slash: .25, wave: .46, petals: .7, thunder: .3, dragon: .64, burst: .48, impact: .25, dash: .25, ultimate: .95, launch: .45, flare: .2, crystal: 1.05, storm: .95, inferno: 1.1, blossom: 1.2 };
  function create(options = {}) {
    const width = options.width || 960, height = options.height || 540;
    const particles = [], effects = [];
    const MAX_PARTICLES = 260, MAX_EFFECTS = 72, SIGNATURE = new Set(['crystal', 'storm', 'inferno', 'blossom', 'ultimate']);
    let emitted = 0;
    function particle(x, y, color, speed, angle, life, size, type) {
      if (particles.length >= MAX_PARTICLES) return;
      particles.push({ x, y, px: x, py: y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, color, life, max: life, size, type: type || 'spark', phase: random(0, TAU), spin: random(-9, 9) });
    }
    function spray(x, y, color, count, force, bias = 0, spread = TAU) {
      for (let i = 0; i < count; i++) particle(x, y, color, random(force * .2, force), bias + random(-spread / 2, spread / 2), random(.18, .46), random(1.1, 3), 'spark');
    }
    // When full, evict the oldest ordinary effect so a signature move is never cut short.
    // Glowing crystal shards: spinning diamonds thrown along the hit direction.
    function shards(x, y, color, count, force, dir = 1) { for (let i = 0; i < count; i++) particle(x, y, i % 2 ? color : '#ffffff', random(force * .4, force), (dir > 0 ? 0 : Math.PI) + random(-1.1, 1.1) - .3 * dir, random(.3, .6), random(3, 5.5), 'shard'); }
    function dust(x, y, color, count) { for (let i = 0; i < count; i++) { const side = i % 2 ? 1 : -1; particle(x + side * random(4, 20), y, color, random(80, 260), side > 0 ? random(-.5, -.05) : Math.PI + random(.05, .5), random(.35, .7), random(4, 8), 'dust'); } }
    function add(effect) { if (effects.length >= MAX_EFFECTS) { const i = effects.findIndex(e => !SIGNATURE.has(e.kind)); effects.splice(i < 0 ? 0 : i, 1); } effects.push(effect); }
    function emit(kind, opts = {}) {
      if (!DURATION[kind]) kind = 'impact';
      const x = Number(opts.x) || 0, y = Number(opts.y) || 0, dir = opts.dir < 0 ? -1 : 1;
      const color = normalizeColor(opts.color || colors[opts.hero] || '#86dfff');
      const radius = clamp(Number(opts.radius) || (opts.heavy ? 125 : 80), 20, 850), power = clamp(Number(opts.power) || 1, .2, 8);
      const duration = DURATION[kind];
      const effect = { kind, x, y, dir, color, radius, power, heavy: !!opts.heavy, life: duration, max: duration, ground: Number(opts.ground) || y + 60, tx: Number.isFinite(Number(opts.targetX)) ? Number(opts.targetX) : x + dir * radius * 2, ty: Number.isFinite(Number(opts.targetY)) ? Number(opts.targetY) : y - radius * .7, seed: random(0, 100) };
      if (kind === 'thunder') {
        effect.bolts = [];
        for (let n = 0; n < 3; n++) { const points = [], segments = 9; for (let i = 0; i <= segments; i++) { const t = i / segments, amount = i === 0 || i === segments ? 0 : random(-16, 16); points.push([lerp(x, effect.tx, t) + amount, lerp(y, effect.ty, t) + amount * .5]); } effect.bolts.push(points); }
      }
      if (kind === 'crystal') {
        // A wave of ice crystals erupting along the ground in the facing direction.
        effect.spikes = []; const count = Math.round(radius / 18);
        for (let i = 0; i < count; i++) effect.spikes.push({ dx: dir * (i * radius * 1.6 / count + random(-8, 8)), h: radius * random(.35, 1) * (1 - Math.abs(i / count - .45) * .7), w: random(18, 34), lean: random(-.35, .35), delay: i / count * .35 });
      }
      if (kind === 'storm') {
        effect.strikes = [];
        for (let i = 0; i < 7; i++) { const sx = x + dir * (i * radius / 6 + random(-30, 30)) - dir * 60, pts = []; for (let k = 0; k <= 10; k++) pts.push([sx + random(-26, 26) * (k > 0 && k < 10), lerp(y - 520, effect.ground, k / 10)]); effect.strikes.push({ pts, delay: i * .07, x: sx }); }
      }
      if (kind === 'blossom') { for (let i = 0; i < 60; i++) particle(x, y, i % 3 ? color : '#ffd257', random(160, 620), random(0, TAU), random(.6, 1.2), random(5, 11), 'petal'); }
      add(effect); emitted++;
      if (kind === 'impact') { spray(x, y, color, opts.heavy ? 18 : 8, opts.heavy ? 340 : 210, dir > 0 ? -.2 : Math.PI + .2, 2.8); shards(x, y, color, opts.heavy ? 6 : 3, 260, dir); }
      else if (kind === 'burst' || kind === 'ultimate') spray(x, y, color, kind === 'ultimate' ? 60 : 26, kind === 'ultimate' ? 620 : 330);
      else if (kind === 'petals') { for (let i = 0; i < 26; i++) particle(x, y, color, random(100, 340), random(0, TAU), random(.38, .82), random(3, 7), 'petal'); }
      else if (kind === 'dragon' || kind === 'inferno') spray(x, y, color, kind === 'inferno' ? 40 : 20, kind === 'inferno' ? 520 : 310, dir > 0 ? 0 : Math.PI, 1.1);
      else if (kind === 'launch') spray(x, y, color, 18, 330, -Math.PI / 2, 1.5);
      else if (kind === 'dash') spray(x, y, color, 10, 200, dir > 0 ? Math.PI : 0, .7);
      else if (kind === 'slash') spray(x + dir * radius * .6, y, color, opts.heavy ? 9 : 4, 140, dir > 0 ? 0 : Math.PI, 2);
      else if (kind === 'crystal') { spray(x, effect.ground, '#bff8ff', 30, 420, -Math.PI / 2, 1.8); dust(x + dir * radius * .5, effect.ground, '#9ff6ff', 10); }
      else if (kind === 'storm') { for (let i = 0; i < 4; i++) dust(x + dir * i * radius / 4, effect.ground, '#fff3b0', 3); }
      else if (kind === 'blossom') dust(x, effect.ground, '#ffd257', 10);
      if (opts.heavy && (kind === 'slash' || kind === 'burst')) dust(x, Number(opts.ground) || y + 70, color, 6);
      else if (kind === 'flare') spray(x, y, '#ffffff', 6, 380);
      return effect;
    }
    function update(dt) {
      dt = clamp(Number(dt) || 0, 0, .1);
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i]; p.life -= dt;
        if (p.life <= 0) { particles.splice(i, 1); continue; }
        p.px = p.x; p.py = p.y; p.x += p.vx * dt; p.y += p.vy * dt;
        p.vx *= Math.exp(-dt * (p.type === 'dust' ? 4 : 2.3)); p.vy += (p.type === 'petal' ? 70 : p.type === 'dust' ? -30 : p.type === 'shard' ? 300 : 460) * dt;
        if (p.type === 'dust') p.vy *= Math.exp(-dt * 3);
        p.phase += p.spin * dt;
      }
      for (let i = effects.length - 1; i >= 0; i--) {
        const e = effects[i]; e.life -= dt;
        // Signature finishing layers that spawn particles over time.
        if (e.kind === 'crystal' && !e.shattered && e.life < e.max * .22) { e.shattered = true; for (const s of e.spikes) if (Math.random() < .5) shards(e.x + s.dx, e.ground - s.h * .5, e.color, 2, 320, e.dir); }
        if (e.kind === 'inferno' && Math.random() < .7) { const reach = e.radius * 1.9 * Math.min(1, (1 - e.life / e.max) * 1.6); particle(e.x + e.dir * reach * Math.random(), e.y + random(-30, 30), Math.random() < .5 ? '#ffffff' : e.color, random(60, 200), -Math.PI / 2 + random(-.8, .8), random(.4, .8), random(1.5, 3), 'spark'); }
        if (e.life <= 0) effects.splice(i, 1);
      }
    }
    function drawEffect(ctx, e) {
      const t = 1 - e.life / e.max, a = Math.sin(Math.PI * Math.min(1, t * 1.15)), age = e.max - e.life;
      ctx.save(); ctx.translate(e.x, e.y); ctx.globalAlpha = clamp(a, 0, 1); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.globalCompositeOperation = 'lighter';
      if (e.kind === 'slash') {
        crescent(ctx, 0, 0, e.radius * lerp(.78, 1.06, ease(t)), e.dir, t, e.color, e.heavy);
      } else if (e.kind === 'impact' || e.kind === 'flare') {
        // Anime hit flare: crossed needle rays, a hot core and a thin shock ring.
        const big = e.kind === 'flare' ? 1.6 : 1, extent = e.radius * .62 * big * (.4 + ease(t) * .6), slim = e.radius * .045 * (1 - t);
        ctx.globalAlpha = 1 - t;
        for (const rot of [e.dir * -.25, e.dir * -.25 + Math.PI / 2, .6]) {
          ctx.save(); ctx.rotate(rot); const len = rot === .6 ? extent * .55 : extent;
          const fl = ctx.createLinearGradient(-len, 0, len, 0); fl.addColorStop(0, e.color + '00'); fl.addColorStop(.42, e.color); fl.addColorStop(.5, '#fff'); fl.addColorStop(.58, e.color); fl.addColorStop(1, e.color + '00');
          ctx.fillStyle = fl; ctx.beginPath(); ctx.moveTo(-len, 0); ctx.lineTo(0, -slim * 2.2); ctx.lineTo(len, 0); ctx.lineTo(0, slim * 2.2); ctx.closePath(); ctx.fill(); ctx.restore();
        }
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2 * (1 - t); ctx.beginPath(); ctx.arc(0, 0, extent * .55 * ease(t), 0, TAU); ctx.stroke();
        ctx.strokeStyle = e.color; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(0, 0, extent * .8 * ease(t), 0, TAU); ctx.stroke();
        // Radial burst lines, seeded per hit so they do not flicker.
        ctx.strokeStyle = e.color + 'cc'; ctx.lineWidth = 1.3;
        for (let i = 0; i < 10; i++) { const a = e.seed * 7 + i * TAU / 10 + Math.sin(e.seed + i) * .3, r0 = extent * (.25 + ease(t) * .4), r1 = r0 + extent * (.25 + (i % 3) * .12) * (1 - t); ctx.beginPath(); ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0); ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1); ctx.stroke(); }
        const g = 46 * big * (1 - t * .6); ctx.drawImage(glow(e.color), -g, -g, g * 2, g * 2);
      } else if (e.kind === 'wave') {
        ctx.scale(e.dir, 1); const dx = e.radius * 2.1 * ease(t);
        // Short tapered wake riding just behind the front; it never reaches back to the caster,
        // otherwise it reads as a light cone projected from the character.
        const len = Math.min(dx, e.radius * .55), back = dx - len, h = e.radius * .5;
        if (len > 4) {
          const wake = ctx.createLinearGradient(back, 0, dx, 0); wake.addColorStop(0, e.color + '00'); wake.addColorStop(1, e.color + '4a');
          ctx.fillStyle = wake; ctx.beginPath(); ctx.moveTo(back, 0);
          ctx.quadraticCurveTo(back + len * .55, -h * .9, dx, -h * 1.2); ctx.quadraticCurveTo(dx - e.radius * .2, 0, dx, h * 1.2);
          ctx.quadraticCurveTo(back + len * .55, h * .9, back, 0); ctx.fill();
        }
        // Fading echoes of the front, then the front itself.
        for (const [off, al] of [[e.radius * .32, .22], [e.radius * .16, .45]]) { ctx.strokeStyle = e.color + Math.round(al * 255).toString(16).padStart(2, '0'); ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(dx - off, 0, e.radius * .22, e.radius * .55, -.2, -1.3, 1.3); ctx.stroke(); }
        for (let i = 0; i < 3; i++) { ctx.strokeStyle = i === 0 ? '#f4ffff' : e.color + (i === 1 ? 'aa' : '30'); ctx.lineWidth = [2.5, 8, 24][i] * (1 - t * .5); ctx.beginPath(); ctx.ellipse(dx, 0, e.radius * .26, e.radius * .65, -.2, -1.35, 1.35); ctx.stroke(); }
      } else if (e.kind === 'petals') {
        ctx.rotate(t * 2.4 * e.dir);
        for (let n = 0; n < 5; n++) { ctx.rotate(TAU / 5); ctx.strokeStyle = e.color + '8c'; ctx.lineWidth = 2.6; ctx.beginPath(); ctx.ellipse(e.radius * ease(t) * .5, 0, e.radius * .58 * ease(t), e.radius * .19 * (1 - t * .6), .5, -.9, 2.6); ctx.stroke(); }
      } else if (e.kind === 'thunder') {
        ctx.translate(-e.x, -e.y); const bolt = e.bolts[Math.min(2, Math.floor(t * 6) % 3)];
        path(ctx, bolt, e.color + '22', 21); path(ctx, bolt, e.color + '99', 7); path(ctx, bolt, '#fffceb', 2.1);
        ctx.drawImage(glow(e.color), e.tx - 29, e.ty - 29, 58, 58);
      } else if (e.kind === 'dragon') {
        ctx.scale(e.dir, 1); const reach = e.radius * 2.6 * ease(t), wave = Math.sin(t * 8) * e.radius * .12;
        for (let i = 3; i >= 0; i--) { const spread = (i - 1.5) * .23, tail = e.radius * (i === 0 ? .025 : .05 + i * .03); ctx.strokeStyle = i === 0 ? '#ffffffcc' : e.color + (i === 3 ? '22' : '66'); ctx.lineWidth = tail * (1 - t * .6); ctx.beginPath(); ctx.moveTo(-e.radius * .15, 0); ctx.bezierCurveTo(reach * .3, -e.radius * .45 + wave, reach * .65, e.radius * spread - wave, reach, e.radius * spread * .8); ctx.stroke(); }
      } else if (e.kind === 'dash') {
        ctx.scale(e.dir, 1);
        for (let i = 0; i < 5; i++) { const len = e.radius * (1.1 + i * .17) * (1 - t), yy = (i - 2) * 8; ctx.strokeStyle = e.color + (i === 2 ? 'c0' : '4a'); ctx.lineWidth = i === 2 ? 2.8 : 1; ctx.beginPath(); ctx.moveTo(-len - t * e.radius * .5, yy); ctx.lineTo(-t * e.radius * .5, yy); ctx.stroke(); }
      } else if (e.kind === 'launch') {
        const rise = e.radius * ease(t), spread = e.radius * .5 * Math.sin(t * Math.PI);
        for (let i = -1; i <= 1; i++) { ctx.strokeStyle = i === 0 ? '#ffffff' : e.color + 'aa'; ctx.lineWidth = i === 0 ? 2.4 : 6; ctx.beginPath(); ctx.moveTo(i * spread * .4, 12); ctx.bezierCurveTo(i * spread, -rise * .3, i * spread * .7, -rise * .8, i * spread * .4, -rise); ctx.stroke(); }
      } else if (e.kind === 'burst' || e.kind === 'ultimate') {
        const ultimate = e.kind === 'ultimate', rr = e.radius * ease(t);
        ctx.strokeStyle = e.color + '5a'; ctx.lineWidth = 14 * (1 - t) + 1; ctx.beginPath(); ctx.ellipse(0, 0, rr, rr * .72, -.12, 0, TAU); ctx.stroke();
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(0, 0, rr * .82, rr * .58, .12, 0, TAU); ctx.stroke();
        if (ultimate) {
          ctx.rotate(t * .18); const spokes = 16;
          for (let i = 0; i < spokes; i++) { const aa = i / spokes * TAU + e.seed, inner = rr * .2, outer = rr * (1.1 + Math.sin(i * 4) * .25); ctx.strokeStyle = e.color + '88'; ctx.lineWidth = i % 3 ? 1.5 : 4; ctx.beginPath(); ctx.moveTo(Math.cos(aa) * inner, Math.sin(aa) * inner * .72); ctx.lineTo(Math.cos(aa) * outer, Math.sin(aa) * outer * .72); ctx.stroke(); }
          ctx.globalAlpha *= Math.max(0, 1 - t * 2.2); ctx.drawImage(glow(e.color), -e.radius * .45, -e.radius * .45, e.radius * .9, e.radius * .9);
        }
      } else if (e.kind === 'crystal') {
        // Ice-tide crystal field: faceted spikes burst up in sequence, flash, then shatter.
        ctx.translate(0, e.ground - e.y);
        const fade = t > .75 ? 1 - (t - .75) / .25 : 1;
        for (const s of e.spikes) {
          const k = clamp((age - s.delay) / .12, 0, 1); if (k <= 0) continue;
          const h = s.h * ease(k) * (t > .8 ? 1 - (t - .8) * 2 : 1), w = s.w, x = s.dx;
          ctx.globalAlpha = fade * .9;
          const g = ctx.createLinearGradient(0, 0, 0, -h); g.addColorStop(0, e.color + 'aa'); g.addColorStop(.6, '#bff8ff'); g.addColorStop(1, '#ffffff');
          ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(x - w / 2, 0); ctx.lineTo(x + s.lean * h * .5 - w * .2, -h * .75); ctx.lineTo(x + s.lean * h, -h); ctx.lineTo(x + s.lean * h * .5 + w * .25, -h * .7); ctx.lineTo(x + w / 2, 0); ctx.closePath(); ctx.fill();
          ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + s.lean * h, -h); ctx.stroke();
          if (k < 1) ctx.drawImage(glow(e.color), x - 40, -h - 40, 80, 80);
        }
        ctx.globalAlpha = fade * .6; ctx.drawImage(glow(e.color), e.dir > 0 ? -40 : -e.radius * 1.6 - 40, -60, e.radius * 1.6 + 80, 120);
        // Frost mist curling off the crystal field.
        ctx.globalAlpha = fade * .35; for (let i = 0; i < 5; i++) { const mx = e.dir * (i * e.radius * .35 + Math.sin(age * 2 + i) * 12), my = -20 - age * 40 - i * 6; ctx.drawImage(glow('#dffcff'), mx - 50, my - 20, 100, 40); }
      } else if (e.kind === 'storm') {
        // Lightning storm: forked bolts slam down from the sky in sequence, each flashing the ground.
        ctx.translate(-e.x, -e.y);
        for (const s of e.strikes) {
          const k = age - s.delay; if (k < 0 || k > .35) continue;
          const flick = Math.floor(k * 40) % 2 ? .75 : 1; ctx.globalAlpha = (1 - k / .35) * flick;
          path(ctx, s.pts, e.color + '40', 44); path(ctx, s.pts, e.color + 'dd', 14); path(ctx, s.pts, '#fffbe6', 5);
          const mid = s.pts[5], mid2 = s.pts[3]; path(ctx, [mid, [mid[0] + 40, mid[1] + 50], [mid[0] + 30, mid[1] + 100]], e.color, 4); path(ctx, [mid2, [mid2[0] - 50, mid2[1] + 40], [mid2[0] - 70, mid2[1] + 90]], '#fffbe6', 3);
          ctx.drawImage(glow(e.color), s.x - 140, e.ground - 80, 280, 120); ctx.drawImage(glow('#ffffff'), s.x - 45, e.ground - 40, 90, 60);
          // Electricity crawling along the ground from the strike point.
          for (const side of [-1, 1]) { const pts = []; for (let q = 0; q <= 6; q++) pts.push([s.x + side * q * 14 * (1 + k * 4), e.ground - 2 - Math.abs(Math.sin(q * 3.1 + s.x + age * 60)) * 9]); path(ctx, pts, e.color + 'cc', 2); path(ctx, pts, '#ffffff', .8); }
          if (k < .06) { ctx.globalAlpha = .25; ctx.fillStyle = e.color; ctx.fillRect(s.x - 1200, e.ground - 900, 2400, 1000); }
        }
      } else if (e.kind === 'inferno') {
        // Dragon fire: a roaring cone of white-violet flame with a dragon head silhouette at its tip.
        ctx.scale(e.dir, 1); const reach = e.radius * 1.9 * ease(Math.min(1, t * 1.6)), fade = t > .7 ? 1 - (t - .7) / .3 : 1;
        for (let i = 4; i >= 0; i--) {
          const spread = e.radius * (.08 + i * .07) * (.6 + Math.sin(age * 20 + i) * .1), col = ['#ffffff', '#d9c8ff', '#a98bf0', '#7a5ad0', '#4a2fa0'][i];
          ctx.globalAlpha = fade * [.55, .32, .26, .22, .2][i]; ctx.fillStyle = col;
          ctx.beginPath(); ctx.moveTo(0, -8); ctx.quadraticCurveTo(reach * .5, -spread, reach, -spread * .4 + Math.sin(age * 14 + i) * 10); ctx.quadraticCurveTo(reach * 1.08, 0, reach, spread * .4 + Math.cos(age * 13 + i) * 10); ctx.quadraticCurveTo(reach * .5, spread, 0, 8); ctx.closePath(); ctx.fill();
        }
        const hx = reach * .92, hy = -e.radius * .1; ctx.globalAlpha = fade;
        ctx.globalAlpha = fade * .7; ctx.fillStyle = '#d9c8ff'; ctx.beginPath(); ctx.moveTo(hx - 60, hy - 18); ctx.lineTo(hx - 20, hy - 42); ctx.lineTo(hx + 10, hy - 30); ctx.lineTo(hx + 50, hy - 12); ctx.lineTo(hx + 20, hy); ctx.lineTo(hx + 46, hy + 14); ctx.lineTo(hx - 10, hy + 22); ctx.lineTo(hx - 60, hy + 10); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = e.color; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(hx - 20, hy - 42); ctx.lineTo(hx - 50, hy - 76); ctx.moveTo(hx - 4, hy - 36); ctx.lineTo(hx - 20, hy - 70); ctx.stroke();
        ctx.drawImage(glow(e.color), reach - e.radius * .5, -e.radius * .5, e.radius, e.radius);
      } else if (e.kind === 'blossom') {
        // Giant sunflower opening, spinning out petals, with a hot golden core.
        const r = e.radius * ease(Math.min(1, t * 1.5)), fade = t > .6 ? 1 - (t - .6) / .4 : 1; ctx.rotate(age * 2.2 * e.dir); ctx.scale(1, .78);
        for (let i = 0; i < 18; i++) {
          ctx.rotate(TAU / 18); ctx.globalAlpha = fade * .7; const g = ctx.createLinearGradient(r * .2, 0, r, 0); g.addColorStop(0, '#ffd257'); g.addColorStop(1, e.color + '00');
          ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(r * .18, 0); ctx.quadraticCurveTo(r * .6, -r * .16, r, 0); ctx.quadraticCurveTo(r * .6, r * .16, r * .18, 0); ctx.fill();
        }
        ctx.globalAlpha = fade; ctx.drawImage(glow('#ffd257'), -r * .35, -r * .35, r * .7, r * .7);
        // God rays from the flower's heart.
        ctx.globalAlpha = fade * .5; ctx.fillStyle = '#fff1d0';
        for (let i = 0; i < 12; i++) { const a = i * TAU / 12 + e.seed; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a - .04) * r * 1.5, Math.sin(a - .04) * r * 1.5); ctx.lineTo(Math.cos(a + .04) * r * 1.5, Math.sin(a + .04) * r * 1.5); ctx.closePath(); ctx.fill(); }
      }
      ctx.restore();
    }
    // Effects are additive, so they are drawn into a reduced-resolution buffer and blended onto the
    // frame once: large 'lighter' fills are the most expensive operation under software rendering.
    const FX_SCALE = .75; let fxBuf = null;
    function draw(out) {
      if (!effects.length && !particles.length) return;
      const cw = Math.round(out.canvas.width * FX_SCALE), ch = Math.round(out.canvas.height * FX_SCALE);
      if (!fxBuf || fxBuf.width !== cw || fxBuf.height !== ch) fxBuf = canvas(cw, ch);
      const ctx = fxBuf.getContext('2d'), m = out.getTransform();
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.clearRect(0, 0, cw, ch);
      ctx.setTransform(m.a * FX_SCALE, m.b * FX_SCALE, m.c * FX_SCALE, m.d * FX_SCALE, m.e * FX_SCALE, m.f * FX_SCALE);
      paint(ctx);
      out.save(); out.setTransform(1, 0, 0, 1, 0, 0); out.globalAlpha = 1; out.globalCompositeOperation = 'lighter'; out.imageSmoothingEnabled = true; out.imageSmoothingQuality = 'low';
      out.drawImage(fxBuf, 0, 0, out.canvas.width, out.canvas.height); out.restore();
    }
    function paint(ctx) {
      ctx.save(); ctx.imageSmoothingEnabled = true;
      for (let i = 0; i < effects.length; i++) drawEffect(ctx, effects[i]);
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i], t = p.life / p.max;
        ctx.globalAlpha = Math.min(1, t * 2);
        if (p.type === 'shard') {
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.phase); const s = p.size * (.5 + t * .5);
          ctx.fillStyle = p.color; ctx.beginPath(); ctx.moveTo(0, -s * 1.6); ctx.lineTo(s * .5, 0); ctx.lineTo(0, s * 1.6); ctx.lineTo(-s * .5, 0); ctx.closePath(); ctx.fill(); ctx.restore();
          ctx.globalAlpha *= .4; ctx.drawImage(glow(p.color), p.x - s * 3, p.y - s * 3, s * 6, s * 6);
        } else if (p.type === 'dust') {
          const r = p.size * (1.6 - t); ctx.globalAlpha = t * .35; ctx.drawImage(glow(p.color), p.x - r * 2, p.y - r * 2, r * 4, r * 4);
        } else if (p.type === 'petal') {
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.phase); ctx.scale(1, .35 + Math.abs(Math.sin(p.phase)) * .65);
          ctx.fillStyle = p.color; ctx.beginPath(); ctx.moveTo(-p.size, 0); ctx.quadraticCurveTo(0, -p.size * 1.6, p.size * 1.5, 0); ctx.quadraticCurveTo(0, p.size * .9, -p.size, 0); ctx.fill(); ctx.restore();
        } else {
          const streak = Math.min(.032, .016 + p.size * .003); ctx.strokeStyle = p.color; ctx.lineWidth = Math.max(.7, p.size * t); ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * streak, p.y - p.vy * streak); ctx.stroke();
          if (p.size > 2.2) { const r = p.size * 3.8 * t; ctx.globalAlpha *= .35; ctx.drawImage(glow(p.color), p.x - r, p.y - r, r * 2, r * 2); }
        }
      }
      ctx.restore();
    }
    return Object.freeze({ emit, update, draw, clear() { particles.length = 0; effects.length = 0; }, stats: () => ({ particles: particles.length, effects: effects.length, emitted, maxParticles: MAX_PARTICLES, maxEffects: MAX_EFFECTS, width, height }) });
  }
  window.ChaosVFX = Object.freeze({ create, drawBackground, drawForeground, drawWeaponTrail });
})();
