/* Bounded pixel effects on the additive layer. Cosmetic RNG is independent of combat simulation. */
window.createShellcoreEffects = function (api) {
  'use strict';
  const { circle, line, poly, glow, blit, snap, PIX } = api, TAU = Math.PI * 2, P = window.ShellPixel;
  let items = [], ghosts = [], seed = 9041, flash = 0, flashColor = '#ffffff', trailClock = 0;
  let reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const random = (a, b) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return a + seed / 4294967296 * (b - a); };
  const cap = () => reduced ? 120 : 420;
  const add = p => { if (items.length < cap()) items.push({ age: 0, life: .35, vx: 0, vy: 0, r: 3, ...p }); };
  // Tinted silhouettes of the player for dash afterimages.
  const tint = (img, color) => { const c = P.canvasOf(img.width, img.height), g = c.getContext('2d'); g.drawImage(img, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, c.width, c.height); return c; };
  const ghostCache = {};
  const ghostFor = () => { const ch = api.char && api.char(); if (!ch || !window.ShellChibi) return null; return ghostCache[ch.id] || (ghostCache[ch.id] = tint(window.ShellChibi.frames(ch.id).run[1].white, ch.color)); };
  const palettes = { drone: ['#9b8fcb', '#6d5f99', '#ff4f8b', '#ffe0ee'], crawler: ['#59d68a', '#2f8a5c', '#ffb347'], gunner: ['#e0607a', '#a8324c', '#ffd257', '#6a6290'], boss: ['#f4eefc', '#cfc6e6', '#ff5ea8', '#ffd257', '#6ff6ff'] };

  function sparks(x, y, color, count, force = 220, life = .4) {
    for (let i = 0; i < (reduced ? Math.ceil(count * .35) : count); i++) {
      const a = random(0, TAU), s = random(force * .3, force);
      add({ kind: 'spark', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: random(life * .5, life), color });
    }
  }
  function chunks(x, y, colors, count, force = 260) {
    for (let i = 0; i < (reduced ? Math.ceil(count * .4) : count); i++) {
      const a = random(0, TAU), s = random(60, force);
      add({ kind: 'chunk', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 40, life: random(.35, .75), color: colors[i % colors.length], size: random(0, 1) < .35 ? 2 : 1, grav: 380 });
    }
  }
  function ring(x, y, r, color, life = .4, width = 2) { add({ kind: 'ring', x, y, r, color, life, width }); }
  function star(x, y, r, color, life = .14, angle = random(0, TAU)) { add({ kind: 'star', x, y, r, color, life, angle }); }

  const weaponColor = { pulse: '#ffd257', scatter: '#ff9a3c', arc: '#e4dcff', bubble: '#7fe8ff' };
  function shot(p, angle, weapon) {
    const color = weaponColor[weapon] || '#ffffff', light = weapon === 'pulse' || weapon === 'bubble';
    const x = p.x + Math.cos(angle) * 50, y = p.y - 6 + Math.sin(angle) * 50;
    add({ kind: 'muzzle', x, y, angle, r: light ? 30 : 46, color, life: .08 });
    add({ kind: 'flash', x, y, r: light ? 38 : 60, color: color + '99', life: .07 });
    sparks(x, y, color, light ? 3 : 6, 260, .18);
    if (weapon === 'pulse' && !reduced) add({ kind: 'shell', x: p.x, y: p.y - 10, vx: -Math.cos(angle) * 60 + random(-40, 40), vy: -150 + random(-30, 20), life: .45, grav: 700, color: '#ffd257' });
    if (weapon === 'bubble' && !reduced && random(0, 1) < .5) add({ kind: 'chunk', x, y, vx: random(-40, 40), vy: -random(30, 90), life: .4, color: '#9ff6ff', size: 1 });
    if (!light) ring(x, y, 34, color, .18, 2);
  }
  function hit(e, source, crit) {
    if (source === 'field' || source === 'orbit') {
      if (random(0, 1) > (reduced ? .05 : .25)) return;
      sparks(e.x, e.y, source === 'field' ? '#b48cff' : '#f0b0ff', 3, 160); return;
    }
    const color = source === 'chain' ? '#8ff8ff' : source === 'explosion' ? '#ffb347' : crit ? '#ffd257' : '#ffffff';
    sparks(e.x, e.y, color, crit ? 12 : 6, crit ? 420 : 300, .3);
    star(e.x + random(-8, 8), e.y + random(-10, 6), crit ? 46 : 26, color);
    add({ kind: 'flash', x: e.x, y: e.y, r: crit ? 70 : 40, color: crit ? '#ffd25799' : '#ffffff66', life: .09 });
    if (crit) ring(e.x, e.y, 60, '#ffd257', .22, 2);
  }
  function death(e) {
    const colors = palettes[e.boss ? 'boss' : e.type] || palettes.drone, big = e.boss ? 3 : e.elite ? 1.7 : 1;
    chunks(e.x, e.y, colors, Math.round(14 * big), 280 * big);
    sparks(e.x, e.y, '#ffffff', Math.round(8 * big), 380 * big, .35);
    add({ kind: 'flash', x: e.x, y: e.y, r: 85 * big, color: '#ffffffaa', life: .1 });
    add({ kind: 'disc', x: e.x, y: e.y, r: 34 * big, color: colors[2] || '#ffffff', life: .16 });
    ring(e.x, e.y, 70 * big, colors[0], .3, 3);
    if (e.elite || e.boss) { ring(e.x, e.y, 150 * big, '#ffd257', .5, 2); flash = e.boss ? .5 : .18; flashColor = '#fff4d0'; }
  }
  function dash(p, dx, dy) {
    ring(p.x, p.y, 48, '#3df0ff', .22, 2);
    for (let i = 0; i < (reduced ? 2 : 6); i++) add({ kind: 'speed', x: p.x + random(-22, 22), y: p.y + random(-28, 18), angle: Math.atan2(dy, dx), r: random(40, 90), color: '#9ff6ff', life: random(.14, .24) });
    sparks(p.x, p.y + 14, '#cfc6e6', 8, 160, .3);
  }
  // Shared "ultimate" presentation: the world dims, speed lines burst out and the caster glows.
  let dim = 0, burst = 0, burstColor = '#ffffff', aura = 0, auraColor = '#ffffff';
  function ultimate(color, len = 1) { dim = 1.1 * len; burst = .55; burstColor = color; aura = 1.3 * len; auraColor = color; }
  function skill(p, id) {
    const n = k => reduced ? Math.ceil(k * .35) : k;
    if (id === 'qwen') {
      // 千灯符阵: a double golden rune circle, light pillars and a spiral of charms.
      ultimate('#ffd257'); flash = .22; flashColor = '#ffe9a0';
      add({ kind: 'rune', x: p.x, y: p.y, r: 250, color: '#ffd257', life: 1.5 });
      add({ kind: 'rune', x: p.x, y: p.y, r: 150, color: '#3f8cff', life: 1.3, spin: -1 });
      for (let i = 0; i < 8; i++) { const a = i * TAU / 8; add({ kind: 'pillar', x: p.x + Math.cos(a) * 210, y: p.y + Math.sin(a) * 130, r: 34, color: i % 2 ? '#ffd257' : '#9fc4ff', life: .75 + i * .04, delay: i * .04 }); }
      ring(p.x, p.y, 280, '#ffd257', .55, 4); ring(p.x, p.y, 180, '#3f8cff', .6, 3);
      for (let i = 0; i < n(26); i++) { const a = i * TAU / n(26); add({ kind: 'charm', x: p.x, y: p.y, vx: Math.cos(a) * 300 - Math.sin(a) * 260, vy: Math.sin(a) * 300 + Math.cos(a) * 260, angle: a, life: .8, color: i % 2 ? '#ffd257' : '#fff3c4' }); }
      return;
    }
    if (id === 'gpt') {
      // 龙息 wind-up: spectral dragon wings and three roar shockwaves.
      ultimate('#e4dcff', 1.3); flash = .2; flashColor = '#ece6ff';
      add({ kind: 'wings', x: p.x, y: p.y, life: 1.35 });
      for (let i = 0; i < 3; i++) ring(p.x, p.y - 6, 120 + i * 90, i % 2 ? '#b9a6ff' : '#ffffff', .45 + i * .12, 4 - i);
      add({ kind: 'flash', x: p.x, y: p.y, r: 220, color: '#ffffffaa', life: .22 });
      return;
    }
    // 向日花舞 (Claude): a giant sunflower blooms, three shockwaves and a spiral petal storm.
    ultimate('#ff9a3c'); flash = .3; flashColor = '#ffd9a8';
    add({ kind: 'bloom', x: p.x, y: p.y, r: 230, life: 1.25 });
    for (let i = 0; i < 3; i++) { ring(p.x, p.y, 340, i ? '#ffd257' : '#ff9a3c', .5 + i * .22, 5 - i); ring(p.x, p.y, 240, '#fff1d6', .35 + i * .22, 2); }
    add({ kind: 'flash', x: p.x, y: p.y, r: 300, color: '#ff9a3c88', life: .25 });
    for (let i = 0; i < n(54); i++) {
      const a = i * .41, s = random(180, 520), sw = random(.6, 1.1);
      add({ kind: 'petal', x: p.x + Math.cos(a) * 20, y: p.y + Math.sin(a) * 20, vx: Math.cos(a) * s - Math.sin(a) * s * sw, vy: Math.sin(a) * s + Math.cos(a) * s * sw, angle: a, life: random(.6, 1.1), color: i % 3 ? '#ff9a3c' : i % 2 ? '#ffd257' : '#fff1d6', delay: (i % 3) * .2 });
    }
  }
  // Petal shockwave follow-ups for 向日花舞.
  function petalWave(x, y, k) { ring(x, y, 300 + k * 30, k % 2 ? '#ffd257' : '#ff9a3c', .4, 4); for (let i = 0; i < (reduced ? 6 : 18); i++) { const a = i * TAU / 18 + k; add({ kind: 'petal', x, y, vx: Math.cos(a) * 520, vy: Math.sin(a) * 520, angle: a, life: .5, color: '#ffd257' }); } }
  function whaleCall(x, y, delay) {
    ultimate('#46d4f0', .9);
    add({ kind: 'target', x, y, r: 250, color: '#46d4f0', life: delay });
    add({ kind: 'wshadow', x, y, r: 150, life: delay + .05, solid: true });
    add({ kind: 'whale', x, y, life: delay + .08, solid: true });
  }
  function whaleSplash(x, y) {
    flash = .18; flashColor = '#9ff6ff'; burst = Math.max(burst, .4); burstColor = '#9ff6ff';
    add({ kind: 'column', x, y, r: 120, life: .55 });
    for (let i = 0; i < 4; i++) add({ kind: 'wave', x, y, r: 150 + i * 70, color: i % 2 ? '#46d4f0' : '#9ff6ff', life: .7 + i * .15, delay: i * .12 });
    add({ kind: 'puddle', x, y, r: 150, life: 2.2 });
    add({ kind: 'flash', x, y, r: 260, color: '#46d4f077', life: .2 });
    chunks(x, y, ['#9ff6ff', '#46d4f0', '#ffffff', '#2f8cff'], 46, 620);
    for (let i = 0; i < (reduced ? 8 : 34); i++) { const a = random(0, TAU), s = random(160, 520); add({ kind: 'drop', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s * .6 - random(200, 420), grav: 900, life: random(.6, 1), color: i % 3 ? '#9ff6ff' : '#ffffff' }); }
  }
  let cone = null;
  function breath(x, y, angle) {
    cone = { x, y, angle, t: .08 };
    for (let i = 0; i < (reduced ? 1 : 4); i++) { const a = angle + random(-.45, .45), s = random(420, 700); add({ kind: 'flame', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: random(.35, .6), r: random(14, 28), color: i % 2 ? '#e4dcff' : '#ffffff' }); }
    if (!reduced && random(0, 1) < .5) { const a = angle + random(-.5, .5); add({ kind: 'spark', x, y, vx: Math.cos(a) * 640, vy: Math.sin(a) * 640, life: .45, color: '#ffffff' }); }
  }
  function breathEnd(x, y, angle) {
    const tx = x + Math.cos(angle) * 380, ty = y + Math.sin(angle) * 380;
    flash = .25; flashColor = '#ece6ff'; ring(tx, ty, 200, '#ffffff', .4, 4); ring(tx, ty, 140, '#b9a6ff', .5, 3);
    add({ kind: 'flash', x: tx, y: ty, r: 240, color: '#d9c8ffaa', life: .25 }); add({ kind: 'disc', x: tx, y: ty, r: 70, color: '#b9a6ff', life: .22 });
    sparks(tx, ty, '#ffffff', 20, 520, .5);
  }
  function hurt(p) { flash = .16; flashColor = '#ff5e8a'; ring(p.x, p.y, 70, '#ff5e8a', .25, 3); chunks(p.x, p.y, ['#ff5e8a', '#e9e2f2'], 6, 200); }
  function levelUp(p) { add({ kind: 'pillar', x: p.x, y: p.y, r: 40, color: '#d9c8ff', life: .6 }); ring(p.x, p.y, 90, '#d9c8ff', .45, 2); sparks(p.x, p.y, '#ffd257', 10, 240, .5); }
  function pickup(p, type) { const c = type === 'heal' ? '#ff5e8a' : '#9ff6ff'; ring(p.x, p.y, 34, c, .2, 1); if (type === 'heal') { ring(p.x, p.y, 60, c, .35, 2); } }
  function spark(x, y, color) { sparks(x, y, color || '#ffffff', 4, 200, .2); star(x, y, 16, '#ffffff', .08); }

  function update(dt, p) {
    flash = Math.max(0, flash - dt); trailClock -= dt;
    dim = Math.max(0, dim - dt); burst = Math.max(0, burst - dt); aura = Math.max(0, aura - dt);
    if (cone && (cone.t -= dt) <= 0) cone = null;
    if (aura > 0 && !reduced && random(0, 1) < .6) { const a = random(0, TAU); add({ kind: 'spark', x: p.x + Math.cos(a) * 24, y: p.y + 10, vx: Math.cos(a) * 20, vy: -random(140, 260), life: .5, color: auraColor }); }
    for (const q of items) if (q.kind === 'whale' && !reduced && random(0, 1) < .7) { const k = Math.min(1, (q.age / q.life) * 1.15); add({ kind: 'drop', x: q.x + random(-60, 60), y: q.y - 520 * (1 - k) + random(-20, 20), vx: random(-30, 30), vy: -60, grav: 400, life: .35, color: '#9ff6ff' }); }
    if (p.dashTime > 0 && trailClock <= 0) {
      trailClock = reduced ? .05 : .02;
      ghosts.push({ x: p.x, y: p.y, age: 0, life: .28 });
      if (ghosts.length > 12) ghosts.shift();
    }
    for (const q of items) { q.age += dt; q.x += q.vx * dt; q.y += q.vy * dt; if (q.grav) q.vy += q.grav * dt; const drag = Math.exp(-dt * (q.kind === 'chunk' ? 3.2 : 2.5)); q.vx *= drag; if (!q.grav) q.vy *= drag; }
    items = items.filter(q => q.age < q.life);
    ghosts.forEach(q => q.age += dt); ghosts = ghosts.filter(q => q.age < q.life);
  }
  function under(g, fx, clock, menu) {
    const p = api.player;
    // Ground ring that marks the player's footprint.
    fx.save(); fx.translate(snap(p.x), snap(p.y + 22)); fx.scale(1, .45);
    fx.strokeStyle = '#3df0ff55'; fx.lineWidth = PIX * 2; fx.beginPath(); fx.arc(0, 0, 34, clock * 1.4, clock * 1.4 + 2); fx.stroke(); fx.beginPath(); fx.arc(0, 0, 34, clock * 1.4 + 3.1, clock * 1.4 + 5.1); fx.stroke();
    fx.restore();
    glow(fx, p.x, p.y + 10, menu ? 90 : 60, '#3df0ff22');
    if (aura > 0) {
      const a = Math.min(1, aura * 1.5); fx.globalAlpha = a; glow(fx, p.x, p.y - 10, 120, auraColor + '66');
      fx.strokeStyle = auraColor; fx.lineWidth = PIX * 2; fx.save(); fx.translate(snap(p.x), snap(p.y + 22)); fx.scale(1, .45); fx.beginPath(); fx.arc(0, 0, 50 + Math.sin(clock * 20) * 4, 0, TAU); fx.stroke(); fx.restore(); fx.globalAlpha = 1;
    }
    const ghostImg = ghostFor();
    if (ghostImg) for (const q of ghosts) {
      fx.globalAlpha = (1 - q.age / q.life) * .6;
      blit(fx, ghostImg, q.x, q.y + 33);
    }
    fx.globalAlpha = 1;
  }
  function over(g, clock, menu) {
    const c = api.camera(), v = api.viewport(), s = api.scale();
    const rx = v.w / s / 2 + 300, ry = v.h / s / 2 + 300;
    g.save(); g.globalCompositeOperation = 'lighter'; g.lineCap = 'square';
    for (const q of items) {
      if (q.solid || Math.abs(q.x - c.x) > rx || Math.abs(q.y - c.y) > ry) continue;
      const d0 = q.delay || 0, a0 = q.age - d0; if (a0 < 0) continue;
      const t = a0 / (q.life - d0), fade = 1 - t, ease = 1 - Math.pow(1 - t, 3);
      g.globalAlpha = fade;
      if (q.kind === 'spark') {
        line(g, [[q.x - q.vx * .03, q.y - q.vy * .03], [q.x, q.y]], q.color, PIX);
        g.fillStyle = '#ffffff'; g.fillRect(snap(q.x), snap(q.y), PIX, PIX);
      } else if (q.kind === 'chunk' || q.kind === 'shell') {
        g.globalAlpha = Math.min(1, fade * 2); g.fillStyle = q.color; const sz = PIX * (q.size || 1);
        g.fillRect(snap(q.x), snap(q.y), sz, q.kind === 'shell' ? PIX : sz);
      } else if (q.kind === 'ring') {
        const r = Math.max(1, q.r * ease);
        glow(g, q.x, q.y, r * 1.15, q.color + '22');
        g.strokeStyle = q.color; g.lineWidth = PIX * Math.max(1, Math.round(q.width * fade + .4)); g.beginPath(); g.arc(q.x, q.y, r, 0, TAU); g.stroke();
      } else if (q.kind === 'flash') {
        glow(g, q.x, q.y, q.r * (.7 + t * .5), q.color);
      } else if (q.kind === 'disc') {
        g.globalAlpha = fade; circle(g, q.x, q.y, q.r * (1 - t * .6), '#ffffff'); glow(g, q.x, q.y, q.r * 1.8, q.color + '88');
      } else if (q.kind === 'star' || q.kind === 'muzzle') {
        g.save(); g.translate(q.x, q.y); g.rotate(q.angle);
        const r = q.r * (q.kind === 'muzzle' ? 1 : (1 - t * .5)), thin = r * .16;
        poly(g, [[-r * (q.kind === 'muzzle' ? .3 : 1), 0], [-thin, -thin], [0, -r * .55], [thin, -thin], [r, 0], [thin, thin], [0, r * .55], [-thin, thin]], q.color);
        poly(g, [[-r * .45, 0], [0, -thin * .8], [r * .55, 0], [0, thin * .8]], '#ffffff');
        g.restore();
      } else if (q.kind === 'speed') {
        g.save(); g.translate(q.x, q.y); g.rotate(q.angle); line(g, [[-q.r * (.3 + t), 0], [-q.r * t * .2, 0]], q.color, PIX); g.restore();
      } else if (q.kind === 'flame') {
        const r = q.r * (.5 + t * 1.2); glow(g, q.x, q.y, r * 1.3, (t < .4 ? '#c9b8ff' : '#8f7cf0') + (t < .4 ? '55' : '33')); g.globalAlpha = fade * .8; g.fillStyle = t < .3 ? '#ffffff' : q.color; g.fillRect(snap(q.x), snap(q.y), PIX * (t < .3 ? 2 : 1), PIX * (t < .3 ? 2 : 1));
      } else if (q.kind === 'petal' || q.kind === 'charm') {
        g.save(); g.translate(snap(q.x), snap(q.y)); g.rotate(q.angle + q.age * (q.kind === 'petal' ? 12 : 4)); g.fillStyle = q.color;
        if (q.kind === 'petal') { g.fillRect(-PIX, -PIX * 2, PIX * 2, PIX * 4); g.fillStyle = '#fff1d6'; g.fillRect(0, -PIX, PIX, PIX); }
        else { g.fillRect(-PIX * 3, -PIX * 2, PIX * 6, PIX * 4); g.fillStyle = '#3f6dff'; g.fillRect(-PIX, -PIX, PIX * 2, PIX * 2); }
        g.restore(); glow(g, q.x, q.y, 18, q.color + '55');
      } else if (q.kind === 'drop') {
        g.fillStyle = q.color; g.fillRect(snap(q.x), snap(q.y), PIX, PIX * 2); g.fillStyle = '#ffffff'; g.fillRect(snap(q.x), snap(q.y), PIX, PIX);
      } else if (q.kind === 'target') {
        // Whale telegraph: shrinking cyan rings with a shadow growing underneath.
        g.globalAlpha = .9; g.strokeStyle = q.color; g.lineWidth = PIX * 2; g.setLineDash([PIX * 6, PIX * 3]);
        g.beginPath(); g.arc(q.x, q.y, q.r * (1 - ease * .25), clock * 2, clock * 2 + TAU); g.stroke(); g.setLineDash([]);
        g.lineWidth = PIX; g.beginPath(); g.arc(q.x, q.y, q.r * (1 - ease) + 10, 0, TAU); g.stroke();
        glow(g, q.x, q.y, q.r * .8, '#46d4f022');
      } else if (q.kind === 'rune') {
        // Double rune circle: rotating rings, tick marks, two hexagrams and glyph blocks.
        const r = q.r * (.55 + ease * .45), a = Math.min(1, fade * 2.2), dir = q.spin || 1;
        g.globalAlpha = a; glow(g, q.x, q.y, r * 1.1, q.color + '22');
        g.save(); g.translate(q.x, q.y); g.scale(1, .62); g.rotate(clock * .8 * dir);
        g.strokeStyle = q.color; g.lineWidth = PIX * 2; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.stroke();
        g.lineWidth = PIX; g.beginPath(); g.arc(0, 0, r * .86, 0, TAU); g.stroke();
        for (let i = 0; i < 24; i++) { const aa = i * TAU / 24; g.fillStyle = q.color; g.fillRect(Math.cos(aa) * r * .93 - PIX, Math.sin(aa) * r * .93 - PIX, PIX * (i % 3 ? 2 : 4), PIX * 2); }
        for (let j = 0; j < 2; j++) { const pts = [0, 2, 4, 0].map(i => [Math.cos(i * TAU / 6 + j * Math.PI / 3) * r * .82, Math.sin(i * TAU / 6 + j * Math.PI / 3) * r * .82]); line(g, pts, j ? '#fff3c4' : q.color, PIX); }
        g.restore();
      } else if (q.kind === 'wings') {
        // Spectral dragon wings unfold behind the caster and beat twice.
        const p = api.player, open = Math.min(1, a0 * 5), beat = Math.sin(a0 * 9) * .18, a = Math.min(1, fade * 2.5);
        for (const s of [-1, 1]) {
          g.globalAlpha = a * .75; const bx = p.x + s * 12, by = p.y - 26;
          const tip = [bx + s * 210 * open, by - 120 * open - beat * 80], mid = [bx + s * 170 * open, by + 30], low = [bx + s * 80 * open, by + 70];
          poly(g, [[bx, by], tip, mid, low], '#b9a6ff33'); poly(g, [[bx, by], tip, [bx + s * 120 * open, by - 10]], '#ffffff22');
          line(g, [[bx, by], tip], '#ffffff', PIX * 2); line(g, [[bx, by], mid], '#e4dcff', PIX); line(g, [[bx, by], low], '#e4dcff', PIX);
          glow(g, tip[0], tip[1], 36, '#ffffff88');
        }
      } else if (q.kind === 'bloom') {
        // A giant sunflower opens on the floor and spins out.
        const r = q.r * ease, a = Math.min(1, fade * 2);
        g.save(); g.translate(q.x, q.y); g.scale(1, .62); g.rotate(clock * 1.6);
        for (let i = 0; i < 16; i++) { g.rotate(TAU / 16); g.globalAlpha = a * .55; poly(g, [[r * .22, 0], [r * .62, -r * .11], [r, 0], [r * .62, r * .11]], i % 2 ? '#ff9a3c' : '#ffd257'); g.globalAlpha = a * .9; line(g, [[r * .25, 0], [r * .92, 0]], '#fff1d6', PIX); }
        g.globalAlpha = a * .8; circle(g, 0, 0, r * .22, '#c4561a'); g.fillStyle = '#ffd257';
        for (let i = 0; i < 10; i++) { const aa = i * TAU / 10; g.fillRect(Math.cos(aa) * r * .13, Math.sin(aa) * r * .13, PIX * 2, PIX * 2); }
        g.restore(); glow(g, q.x, q.y, r * .8, '#ff9a3c33');
      } else if (q.kind === 'column') {
        // Water column thrown up by the whale.
        const hgt = 360 * Math.sin(Math.min(1, t * 1.6) * Math.PI / 2) * (1 - t * .4), w = q.r * (1 - t * .5);
        g.globalAlpha = fade * .7; g.fillStyle = '#46d4f0'; g.fillRect(q.x - w / 2, q.y - hgt, w, hgt);
        g.globalAlpha = fade; g.fillStyle = '#ffffff'; g.fillRect(q.x - w * .18, q.y - hgt, w * .36, hgt); glow(g, q.x, q.y - hgt, w, '#9ff6ffaa');
      } else if (q.kind === 'wave') {
        g.save(); g.translate(q.x, q.y); g.scale(1, .55); g.strokeStyle = q.color; g.lineWidth = PIX * Math.max(1, Math.round(4 * fade)); g.beginPath(); g.arc(0, 0, q.r * (.3 + ease * .9), 0, TAU); g.stroke(); g.restore();
      } else if (q.kind === 'puddle') {
        // Lingering puddle: ripples and bubbles rising out of it.
        const a = Math.min(1, fade * 2.5) * .8; g.globalAlpha = a;
        g.save(); g.translate(q.x, q.y); g.scale(1, .5); g.fillStyle = '#46d4f022'; g.beginPath(); g.arc(0, 0, q.r, 0, TAU); g.fill();
        g.strokeStyle = '#9ff6ff'; g.lineWidth = PIX; for (let i = 0; i < 3; i++) { const rr = ((a0 * 80 + i * 50) % 150); g.globalAlpha = a * (1 - rr / 150); g.beginPath(); g.arc(0, 0, rr, 0, TAU); g.stroke(); } g.restore();
        for (let i = 0; i < 6; i++) { const bx = q.x + Math.sin(i * 2.3) * q.r * .7, by = q.y - ((a0 * 70 + i * 23) % 90); g.globalAlpha = a; g.strokeStyle = '#9ff6ff'; g.beginPath(); g.arc(bx, by, PIX * 1.5, 0, TAU); g.stroke(); }
      } else if (q.kind === 'pillar') {
        g.globalAlpha = fade * .8; g.fillStyle = q.color; const w = q.r * (1 - t) + PIX; g.fillRect(q.x - w / 2, q.y - 260 * ease, w, 260 * ease + 20); glow(g, q.x, q.y, 90, q.color + '55');
      } else if (q.kind === 'sigil') {
        g.save(); g.translate(q.x, q.y); g.rotate(clock * .5);
        const r = q.r * (.8 + ease * .2); g.strokeStyle = q.color; g.lineWidth = PIX; g.setLineDash([24, 12]); g.beginPath(); g.arc(0, 0, r, 0, TAU); g.stroke(); g.setLineDash([]);
        for (let j = 0; j < 2; j++) { const pts = Array.from({ length: 7 }, (_, i) => [Math.cos(i * TAU / 6 + j * .52) * r * .78, Math.sin(i * TAU / 6 + j * .52) * r * .78]); line(g, pts, j ? '#d9c8ff' : '#9ff6ff', PIX); }
        g.restore();
      }
    }
    if (cone) {
      // Breath cone, drawn once per frame: faint wide flame, flickering edges and a white core beam.
      const len = 400 + Math.sin(clock * 50) * 18, w = .42 + Math.sin(clock * 37) * .04;
      g.save(); g.translate(cone.x, cone.y); g.rotate(cone.angle);
      g.globalAlpha = .12; poly(g, [[0, 0], [len, -len * w], [len * 1.05, 0], [len, len * w]], '#b9a6ff');
      g.globalAlpha = .16; poly(g, [[0, 0], [len * .85, -len * .16], [len * .9, 0], [len * .85, len * .16]], '#ece6ff');
      g.globalAlpha = .55; g.strokeStyle = '#d9c8ff'; g.lineWidth = PIX; g.beginPath(); g.moveTo(0, 0); g.lineTo(len, -len * w); g.moveTo(0, 0); g.lineTo(len, len * w); g.stroke();
      g.globalAlpha = .8; g.fillStyle = '#ffffff'; g.fillRect(0, -PIX, len * .75, PIX * 2);
      g.restore(); glow(g, cone.x, cone.y, 70, '#ffffff66');
    }
    g.restore();
  }
  // Non-additive pass drawn into the world: the whale's growing shadow and the whale itself.
  function solid(g) {
    const img = window.ShellChibi && window.ShellChibi.whale;
    for (const q of items) {
      if (!q.solid) continue;
      const t = q.age / q.life, k = Math.min(1, Math.pow(t, 1.6) * 1.1);
      if (q.kind === 'wshadow') { g.save(); g.globalAlpha = .25 + k * .45; g.fillStyle = '#05030f'; g.translate(q.x, q.y); g.scale(1, .4); g.beginPath(); g.arc(0, 0, q.r * (.3 + k * .7), 0, TAU); g.fill(); g.restore(); }
      else if (q.kind === 'whale' && img) {
        const sc = 1.6 + k * 2.4, wy = q.y - 640 * (1 - k), w = img.width * PIX * sc / 2, h = img.height * PIX * sc / 2;
        g.save(); g.globalAlpha = Math.min(1, t * 5); g.translate(q.x, wy); g.rotate(.9 * (1 - k) - .1); g.drawImage(img, -w / 2, -h / 2, w, h); g.restore();
      }
    }
  }
  function screen(g, w, h, mode, clock) {
    if (burst > 0 && !reduced) {
      // Radial speed lines around the screen edge.
      g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = Math.min(1, burst * 2.2) * .7; g.strokeStyle = burstColor; g.lineWidth = 1;
      const cx = w / 2, cy = h / 2, R = Math.max(w, h) * .75, s0 = Math.floor(clock * 30);
      for (let i = 0; i < 40; i++) { const a = ((i * 7919 + s0 * 104729) % 3600) / 3600 * TAU, r0 = R * (.42 + ((i * 31 + s0) % 10) / 40); g.beginPath(); g.moveTo(Math.round(cx + Math.cos(a) * r0), Math.round(cy + Math.sin(a) * r0)); g.lineTo(Math.round(cx + Math.cos(a) * R), Math.round(cy + Math.sin(a) * R)); g.stroke(); }
      g.restore();
    }
    if (flash > 0 && !reduced) {
      g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = Math.min(.32, flash * 1.4);
      g.fillStyle = flashColor; g.fillRect(0, 0, w, h); g.restore();
    }
    if (mode === 'title' || mode === 'playing') {
      // Slow pixel motes drifting up through the scene.
      g.save(); g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < (reduced ? 10 : mode === 'title' ? 28 : 18); i++) { const x = Math.round((i * 97.13 + Math.sin(i) * 30) % w), y = Math.round((h + i * 53 - clock * (6 + i % 4 * 3)) % h); g.globalAlpha = .25 + Math.sin(clock * 2 + i) * .2; g.fillStyle = i % 3 ? '#9ff6ff' : '#ff5ea8'; g.fillRect(x, (y + h) % h, 1, 1); }
      g.restore();
    }
  }
  return { shot, hit, death, dash, skill, petalWave, whaleCall, whaleSplash, breath, breathEnd, hurt, levelUp, pickup, spark, update, under, over, screen, solid,
    dim: () => reduced ? dim * .5 : dim,
    reset() { items = []; ghosts = []; flash = 0; trailClock = 0; dim = burst = aura = 0; cone = null; },
    setReduced(v) { reduced = !!v; items = items.slice(-cap()); return reduced; },
    isReduced: () => reduced,
    snapshot: () => ({ particles: items.length, ghosts: ghosts.length, reduced })
  };
};
