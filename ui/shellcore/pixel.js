/* Shellcore pixel kit: original pixel sprites, a bitmap number font and the arena painter.
   One buffer pixel equals PIX world units; every sprite here is authored in buffer pixels. */
window.ShellPixel = (() => {
  'use strict';
  const PIX = 3, INK = '#120e22', TAU = Math.PI * 2;
  const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, w); c.height = Math.max(1, h); return c; };

  // rows: strings of palette keys ('.' = empty). mirror: rows are left halves.
  // Keys listed in `emit` are copied into a separate glow layer that feeds the bloom pass.
  function sprite(rows, pal, opt = {}) {
    if (opt.mirror) rows = rows.map(r => r + [...r].reverse().join(''));
    const h = rows.length, w = Math.max(...rows.map(r => r.length)), o = opt.outline === false ? 0 : 1;
    const emit = new Set(opt.emit || []), edge = opt.outline || INK;
    const c = canvasOf(w + o * 2, h + o * 2), g = c.getContext('2d');
    const glowC = emit.size ? canvasOf(w + o * 2, h + o * 2) : null, gg = glowC && glowC.getContext('2d');
    const white = canvasOf(w + o * 2, h + o * 2), wg = white.getContext('2d');
    const solid = (x, y) => y >= 0 && y < h && x >= 0 && rows[y][x] && rows[y][x] !== '.';
    if (o) {
      g.fillStyle = edge;
      for (let y = -1; y <= h; y++) for (let x = -1; x <= w; x++) {
        if (solid(x, y)) continue;
        if (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1)) g.fillRect(x + o, y + o, 1, 1);
      }
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < rows[y].length; x++) {
      const k = rows[y][x]; if (k === '.' || !pal[k]) continue;
      g.fillStyle = pal[k]; g.fillRect(x + o, y + o, 1, 1);
      wg.fillStyle = '#fff'; wg.fillRect(x + o, y + o, 1, 1);
      if (gg && emit.has(k)) { gg.fillStyle = pal[k]; gg.fillRect(x + o, y + o, 1, 1); }
    }
    // Top rim light and a darker base row give every sprite a little volume.
    if (opt.shade !== false && h > 6) { g.globalCompositeOperation = 'source-atop'; g.fillStyle = '#ffffff1c'; g.fillRect(0, 0, w + 2, Math.ceil(h * .3)); g.fillStyle = '#0a061830'; g.fillRect(0, Math.floor(h * .75) + o, w + 2, h); g.globalCompositeOperation = 'source-over'; }
    return { c, glow: glowC, white, w: c.width, h: c.height };
  }

  /* ---------- Characters (all original) ---------- */
  const playerPal = { w: '#e9e2f2', h: '#ffffff', s: '#b7aed3', d: '#8378a8', v: '#211a3b', c: '#86fbff', p: '#a879ee', q: '#e6ccff', g: '#ffd257' };
  const playerRows = ['....p.q', '....ppp', '....ppg', '....www', '...wwww', '..wwwww', '.wwvvvv', '.wwvvvv', '.wwvvvv', '.wwwwww', 'wwwwwww', 'swwwwww', 'sswwwww', '.ssswww', '..dssss', '...dddd'];
  function playerSprite(look, blink) {
    const rows = playerRows.map(r => [...(r + [...r].reverse().join(''))]);
    rows[4][4] = 'h'; rows[5][3] = 'h'; rows[4][5] = 'h';
    if (!blink) for (const yy of [7, 8]) { rows[yy][4 + look] = 'c'; rows[yy][9 + look] = 'c'; }
    else { rows[8][4 + look] = 'c'; rows[8][9 + look] = 'c'; }
    return sprite(rows.map(r => r.join('')), playerPal, { emit: ['c', 'g'] });
  }
  const player = { look: [-1, 0, 1].map(l => playerSprite(l, false)), blink: [-1, 0, 1].map(l => playerSprite(l, true)) };
  const foot = sprite(['ff', 'ff'], { f: '#3b3266' });

  const dronePal = { b: '#4a4170', k: '#2e2750', m: '#6d5f99', n: '#9b8fcb', e: '#ff4f8b', E: '#ffe0ee', r: '#ffb347' };
  const droneRows = ['bbbb...', '...k...', '..kkmmm', '.kmnnnn', 'kmnkkkk', 'kmnkeee', 'kmnkeeE', 'kmmkeee', '.kmmkkk', '..kmmmm', '...kkkk', '.....r.'];
  const crawlPal = { l: '#3a2e5a', j: '#1d4a3a', g: '#2f8a5c', h: '#59d68a', y: '#ffb347' };
  const crawlA = ['..l.....', '...l....', '....jjjj', '...jgggg', '..jgyygh', 'l.jgyygg', '.ljggggg', 'l.jghhgh', '.ljghhgh', 'l.jjgggg', '....jjjj'];
  const crawlB = ['..l.....', '...l....', '....jjjj', '...jgggg', '..jgyygh', '.ljgyygg', 'l.jggggg', '.ljghhgh', 'l.jghhgh', '.ljjgggg', '....jjjj'];
  const gunPal = { z: '#3a1424', A: '#e0607a', a: '#a8324c', t: '#2a2340', T: '#6a6290', e: '#ffd257' };
  const gunRows = ['....zzzz', '...zAAAA', '..zAaaaa', '..zatttt', '..zateee', '..zatttt', '.TzAaaaa', 'TTzaaAAa', 'TtzaaAAa', 'Ttzaaaaa', '.tzzaaaa', '...zzzzz', '...tt...', '..TTt...'];
  // Second animation frames: spinning rotors, blinking eye and a walking gunner.
  const droneRowsB = ['.bbb...', '...k...', ...droneRows.slice(2, 5), 'kmnkeee', 'kmnkeee', ...droneRows.slice(7, 11), '.....r.'];
  const gunRowsB = [...gunRows.slice(0, 12), '..tt....', '..TTt...'].map((r, i) => i === 13 ? '...TTt..' : r);
  const enemyPal = { drone: dronePal, crawler: crawlPal, gunner: gunPal };
  const enemyRows = { drone: [droneRows, droneRowsB], crawler: [crawlA, crawlB], gunner: [gunRows, gunRowsB] };
  const enemyEmit = { drone: ['e', 'E', 'r'], crawler: ['y'], gunner: ['e'] };
  const enemy = {}, elite = {};
  const eliteSwap = { drone: { m: '#8a6a3f', n: '#e3b85c', k: '#4a3320' }, crawler: { g: '#9a6a2a', h: '#ffd257', j: '#4a2f12' }, gunner: { a: '#a8762f', A: '#ffd257', z: '#4a2f12' } };
  for (const t of ['drone', 'crawler', 'gunner']) {
    enemy[t] = enemyRows[t].map(r => sprite(r, enemyPal[t], { mirror: true, emit: enemyEmit[t] }));
    elite[t] = enemyRows[t].map(r => sprite(r, { ...enemyPal[t], ...eliteSwap[t] }, { mirror: true, emit: [...enemyEmit[t], 'h', 'A'], outline: '#ffe08a' }));
  }
  const crown = sprite(['g.g.g', 'ggggg'], { g: '#ffd257' }, { emit: ['g'] });

  const queenPal = { G: '#ffd257', L: '#cfc6e6', W: '#f4eefc', K: '#3d3560', D: '#8e83b4', P: '#ff5ea8', C: '#6ff6ff' };
  const queenRows = ['.......G.......G', '......GGG.....GG', '.......L......LL', '.......LL....LLL', '........LL..LLLL', '........LLLLLLLL', '........WWWWWWWW', '.........KKKKKKK', '.........GPGGPGG', '.........KKKKKKK', '..........WWWWWW', '..........LWWWWW', '..........LWWCCC', '..........LWWWWW', '...........DLLLL', '............DLLL', '...........KKKKK', '..........KGGGGG', '...........DWWWW', '...........DWWPP', '..........DWWWPP', '..........DWWWWW', '.........DLWWWWW', '.........DLWWWWW', '........DLLWWWWW', '........DLLWWWWW', '.......DLLLWWWWW', '.......DLLLLWWWW', '......KKKKKKKKKK', '.....KGGGGGGGGGG', '.....KKKKKKKKKKK', '....DLLLLLLLLLLL', '....DDDDDDDDDDDD', '...KKKKKKKKKKKKK'];
  const queen = [sprite(queenRows, queenPal, { mirror: true, emit: ['C', 'P', 'G'] }), sprite(queenRows, { ...queenPal, C: '#ff8fc4', P: '#ffd0e6' }, { mirror: true, emit: ['C', 'P', 'G'] })];
  const pawn = sprite(['..KK', '.KWW', '.KWL', '..KL', '.KWW', 'KWWL', 'KKKK'], { K: '#3d3560', W: '#f4eefc', L: '#cfc6e6' }, { mirror: true });

  /* ---------- Weapons, pickups ---------- */
  // One signature weapon per character: Qwen's talisman fan, Claude's sunflower blade,
  // GPT's dragon-crystal staff and 小鲸鱼's bubble cannon.
  const weapons = {
    pulse: sprite(['.....GGGG...', '...GGWBWWG..', '..GWWWWBWWG.', '.GWBWWWWWBWG', '..GWWWBWWWG.', '...GGWWWGG..', '.....GBG....', '.....KK.....', '.....KK.....'], { G: '#e8c26a', W: '#f4f2fb', B: '#3f6dff', K: '#24308a' }, { emit: ['G'] }),
    scatter: sprite(['....OOO....', '..OOYYO....', '.OYYO......', '.OYO.......', 'OYO........', 'OYO...ff...', 'OYO..fCCf..', '.OYO.fCCf..', '.OYYO.ff...', '..OOYYO....', '....OOO....'], { Y: '#ffe2b8', O: '#f07a2a', f: '#ff8a2a', C: '#ffd257' }, { emit: ['Y', 'C'] }),
    arc: sprite(['.............LLL.', '............LVVVL', 'SSSSSSSSSSSSLVWVL', '.HHHHHHHHHHHLVVVL', '.............LLL.'], { L: '#b3aad6', V: '#d9c8ff', W: '#ffffff', S: '#f2eef8', H: '#a8a0c4' }, { emit: ['V', 'W'] }),
    bubble: sprite(['...ccc........', '..cCWCc.......', '..cCCCc.......', '.NNNNNNNNNNbb.', 'NBBBBBBBBBNbWb', '.NNNNNNNNNNbb.', '..NK..........', '..KK..........'], { N: '#24307a', B: '#2f8cff', c: '#46d4f0', C: '#9ff6ff', W: '#ffffff', b: '#46d4f0', K: '#1c2463' }, { emit: ['C', 'W', 'b'] })
  };
  const gem = sprite(['..c..', '.cCc.', 'cCWCc', '.cCc.', '..c..'], { c: '#2fb8ff', C: '#9ff6ff', W: '#ffffff' }, { emit: ['C', 'W', 'c'] });
  const heart = sprite(['.pp.pp.', 'pPPpPPp', 'pPWPPPp', '.pPPPp.', '..pPp..', '...p...'], { p: '#c8326a', P: '#ff5e8a', W: '#ffffff' }, { emit: ['P', 'W'] });

  function ellipse(w, h, color) {
    const c = canvasOf(w, h), g = c.getContext('2d'); g.fillStyle = color;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const dx = (x + .5 - w / 2) / (w / 2), dy = (y + .5 - h / 2) / (h / 2); if (dx * dx + dy * dy <= 1) g.fillRect(x, y, 1, 1); }
    return c;
  }
  const shadows = {};
  function shadow(w) { const k = Math.round(w); return shadows[k] || (shadows[k] = ellipse(k, Math.max(3, Math.round(k * .38)), '#07051399')); }

  /* ---------- Bitmap numbers: 5x7, thickened to read as chunky arcade digits ---------- */
  const glyphs = {
    0: [' ### ', '#   #', '#  ##', '# # #', '##  #', '#   #', ' ### '], 1: ['  #  ', ' ##  ', '  #  ', '  #  ', '  #  ', '  #  ', ' ### '],
    2: [' ### ', '#   #', '    #', '   # ', '  #  ', ' #   ', '#####'], 3: ['#####', '   # ', '  #  ', '   # ', '    #', '#   #', ' ### '],
    4: ['   # ', '  ## ', ' # # ', '#  # ', '#####', '   # ', '   # '], 5: ['#####', '#    ', '#### ', '    #', '    #', '#   #', ' ### '],
    6: ['  ## ', ' #   ', '#    ', '#### ', '#   #', '#   #', ' ### '], 7: ['#####', '    #', '   # ', '  #  ', ' #   ', ' #   ', ' #   '],
    8: [' ### ', '#   #', '#   #', ' ### ', '#   #', '#   #', ' ### '], 9: [' ### ', '#   #', '#   #', ' ####', '    #', '   # ', ' ##  '],
    '+': ['     ', '  #  ', '  #  ', '#####', '  #  ', '  #  ', '     '], '!': ['  #  ', '  #  ', '  #  ', '  #  ', '  #  ', '     ', '  #  '],
    x: ['     ', '     ', '#   #', ' # # ', '  #  ', ' # # ', '#   #'], L: ['#    ', '#    ', '#    ', '#    ', '#    ', '#    ', '#####'], v: ['     ', '     ', '#   #', '#   #', '#   #', ' # # ', '  #  '], '.': ['     ', '     ', '     ', '     ', '     ', '     ', '  #  ']
  };
  const numCache = new Map();
  function number(text, color, size = 1, flat = false) {
    const key = text + '|' + color + '|' + size + (flat ? '|f' : '');
    let c = numCache.get(key); if (c) return c;
    const chars = [...String(text)].filter(ch => glyphs[ch]), gw = 6, w = chars.length * gw + 2, h = 9;
    const base = canvasOf(w, h), g = base.getContext('2d');
    const paint = (fill, dx, dy) => { g.fillStyle = fill; chars.forEach((ch, i) => glyphs[ch].forEach((row, y) => { for (let x = 0; x < 5; x++) if (row[x] === '#') g.fillRect(1 + i * gw + x + dx, 1 + y + dy, 2, 1); })); };
    if (!flat) for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [1, 1]]) paint(INK, dx, dy);
    paint(color, 0, 0);
    if (!flat) { g.globalCompositeOperation = 'source-atop'; g.fillStyle = '#ffffff55'; g.fillRect(0, 0, w, 3); g.globalCompositeOperation = 'source-over'; }
    if (size > 1) { const big = canvasOf(w * size, h * size), bg = big.getContext('2d'); bg.imageSmoothingEnabled = false; bg.drawImage(base, 0, 0, w * size, h * size); c = big; } else c = base;
    if (numCache.size > 260) numCache.delete(numCache.keys().next().value);
    numCache.set(key, c); return c;
  }

  /* ---------- Arena painter (one canvas, W/PIX x H/PIX buffer pixels) ---------- */
  function rng(seed) { return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; }; }
  function paintArena(obstacles, W, H) {
    const w = Math.round(W / PIX), h = Math.round(H / PIX), c = canvasOf(w, h), g = c.getContext('2d'), r = rng(4127);
    const lights = [], fans = [];
    const R = (x, y, ww, hh, col) => { g.fillStyle = col; g.fillRect(Math.round(x), Math.round(y), Math.round(ww), Math.round(hh)); };
    const ring = (cx, cy, r0, r1, col, dash) => { g.fillStyle = col; for (let y = Math.floor(cy - r1); y <= cy + r1; y++) for (let x = Math.floor(cx - r1); x <= cx + r1; x++) { const d = Math.hypot(x + .5 - cx, y + .5 - cy); if (d >= r0 && d <= r1 && (!dash || dash(Math.atan2(y - cy, x - cx)))) g.fillRect(x, y, 1, 1); } };
    const pool = (x, y, rad, col) => { const gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, col); gr.addColorStop(1, 'transparent'); g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2); };
    const stripes = (x, y, ww, hh) => { g.save(); g.beginPath(); g.rect(x, y, ww, hh); g.clip(); R(x, y, ww, hh, '#1a1326'); g.fillStyle = '#e8b93a'; for (let i = -hh; i < ww; i += 6) for (let yy = 0; yy < hh; yy++) g.fillRect(x + i + yy, y + yy, 3, 1); g.restore(); R(x, y, ww, 1, '#00000055'); };
    // Base tiles: three indigo variants with bevels, rivets, vents and hairline cracks.
    const T = 16;
    for (let ty = 0; ty < h; ty += T) for (let tx = 0; tx < w; tx += T) {
      const v = r(), base = v < .33 ? '#211c3b' : v < .66 ? '#1e1936' : '#241f40';
      R(tx, ty, T, T, base); R(tx, ty, T, 1, '#2c2652'); R(tx, ty, 1, T, '#29234c'); R(tx, ty + T - 1, T, 1, '#141026'); R(tx + T - 1, ty, 1, T, '#16122a');
      if (v > .9) { for (let i = 0; i < 4; i++) R(tx + 4, ty + 4 + i * 2, 8, 1, '#120e22'); }
      else if (v > .82) { R(tx + 2, ty + 2, 1, 1, '#3a3366'); R(tx + 13, ty + 13, 1, 1, '#3a3366'); }
      else if (v < .05) { let x = tx + 3, y = ty + 2; for (let i = 0; i < 9; i++) { R(x, y, 1, 1, '#151128'); x += r() > .5 ? 1 : 0; y += 1; } }
    }
    // Lab checkerboard and painted lane lines.
    for (let ty = 384; ty < 480; ty += 8) for (let tx = 304; tx < 464; tx += 8) R(tx, ty, 8, 8, ((tx + ty) / 8) % 2 ? '#2a2449' : '#1b1631');
    R(304, 383, 160, 1, '#3d3670'); R(304, 480, 160, 1, '#120e22');
    for (let x = 95; x < 700; x += 22) R(x, 306, 10, 1, '#c99a3a88');
    for (let y = 120; y < 520; y += 22) R(140, y, 1, 10, '#6c5fd066');
    // Grated walkways with rails.
    for (const y of [70, 490]) { R(25, y, w - 50, 15, '#130f24'); for (let x = 26; x < w - 25; x += 3) R(x, y + 2, 1, 11, '#2b2448'); R(25, y, w - 50, 1, '#4a4170'); R(25, y + 14, w - 50, 1, '#0b0816'); }
    for (const x of [53, 747]) { R(x, 25, 12, h - 50, '#130f24'); for (let y = 26; y < h - 25; y += 3) R(x + 2, y, 8, 1, '#2b2448'); R(x, 25, 1, h - 50, '#4a4170'); }
    // Painted sector number, arrows and stains.
    for (let i = 0; i < 4; i++) for (let y = 0; y < 6; y++) R(500 + i * 12 + y, 344 + y, 5, 1, '#2d2754'), R(500 + i * 12 + y, 356 - y, 5, 1, '#2d2754');
    for (const [ax, ay] of [[250, 300], [560, 300], [415, 180], [415, 420]]) { R(ax - 1, ay - 5, 3, 10, '#3a3366'); R(ax - 3, ay - 5, 7, 2, '#3a3366'); }
    for (let i = 0; i < 26; i++) { const x = 70 + r() * 660, y = 90 + r() * 420; g.globalAlpha = .35; g.drawImage(ellipse(10 + r() * 22 | 0, 4 + r() * 6 | 0, '#0c0919'), x, y); g.globalAlpha = 1; }
    // Central core pad.
    const cx = 413, cy = 273;
    ring(cx, cy, 0, 52, '#17213a'); ring(cx, cy, 49, 53, '#2a3d63'); ring(cx, cy, 44, 46, '#e8b93a', a => Math.floor((a + Math.PI) / (TAU / 24)) % 2 === 0);
    ring(cx, cy, 38, 39, '#3a5a8a'); ring(cx, cy, 24, 26, '#2c4a76');
    for (let i = 0; i < 6; i++) { const a = i * TAU / 6, b = a + TAU / 6; for (let t = 0; t <= 1; t += .04) R(cx + Math.cos(a) * 15 * (1 - t) + Math.cos(b) * 15 * t, cy + Math.sin(a) * 15 * (1 - t) + Math.sin(b) * 15 * t, 1, 1, '#3df0ff'); }
    R(cx - 3, cy - 4, 7, 9, '#cfc6e6'); R(cx - 2, cy - 5, 5, 1, '#cfc6e6'); R(cx - 1, cy - 1, 1, 2, '#211a3b'); R(cx + 1, cy - 1, 1, 2, '#211a3b');
    lights.push({ x: cx * PIX, y: cy * PIX, kind: 'pad' });
    // Perimeter walls: wall face, neon strip, lamps and light pools.
    R(0, 0, w, 25, '#2a2347'); R(0, 0, w, 7, '#16112b'); for (let x = 0; x < w; x += 24) R(x, 7, 1, 16, '#1d1834'); R(0, 22, w, 1, '#3df0ff'); R(0, 23, w, 2, '#0e0a1c');
    R(0, h - 25, w, 25, '#16112b'); R(0, h - 25, w, 1, '#ff5ea8');
    R(0, 0, 25, h, '#16112b'); R(24, 0, 1, h, '#7f6cff'); R(w - 25, 0, 25, h, '#16112b'); R(w - 25, 0, 1, h, '#7f6cff');
    R(0, 0, w, 7, '#16112b');
    for (let x = 60; x < w - 40; x += 96) { pool(x, 30, 34, '#3df0ff22'); R(x - 6, 12, 12, 4, '#3df0ff'); lights.push({ x: x * PIX, y: 14 * PIX, kind: 'lamp', color: '#3df0ff' }); }
    for (let x = 108; x < w - 40; x += 192) { pool(x, h - 28, 30, '#ff5ea81c'); lights.push({ x: x * PIX, y: (h - 25) * PIX, kind: 'lamp', color: '#ff5ea8' }); }
    for (let y = 60; y < h - 40; y += 80) { pool(26, y, 22, '#7f6cff18'); pool(w - 26, y, 22, '#7f6cff18'); }
    // String lights along the lower walkway.
    for (let x = 30; x < w - 30; x += 7) { const yy = 486 + Math.round(Math.sin(x * .09) * 2); R(x, yy, 1, 1, '#4a4170'); if (x % 21 === 2) lights.push({ x: x * PIX, y: (yy + 1) * PIX, kind: 'bulb', color: ['#ffd257', '#ff5ea8', '#3df0ff'][(x / 21 | 0) % 3] }); }
    // Props: drop shadows, faces and emissive parts.
    stripes(18 * 1 + 50, 30, 40, 6); stripes(w - 110, h - 40, 60, 6);
    for (const o of obstacles) {
      const x = Math.round(o.x / PIX), y = Math.round(o.y / PIX), ww = Math.round(o.w / PIX), hh = Math.round(o.h / PIX);
      g.globalAlpha = .55; R(x + 4, y + 5, ww, hh, '#06040f'); g.globalAlpha = 1;
      if (o.kind === 'crate') {
        const split = Math.round(ww * .54);
        [[x, y, split - 1, hh], [x + split, y + 3, ww - split, hh - 3]].forEach(([bx, by, bw, bh], i) => {
          const top = i ? '#9a5b30' : '#b8743c', face = i ? '#5e3420' : '#70402a';
          R(bx, by, bw, bh - 5, top); R(bx, by + bh - 5, bw, 5, face); R(bx, by, bw, 1, '#f0ad60'); R(bx, by, 1, bh - 5, '#d48a48');
          R(bx + 2, by + 2, bw - 4, 1, '#7a4626'); R(bx + 2, by + bh - 8, bw - 4, 1, '#7a4626');
          for (let t = 0; t < bw - 6; t++) { R(bx + 3 + t, by + 3 + t * (bh - 12) / (bw - 6), 1, 1, '#6a3c22'); R(bx + bw - 4 - t, by + 3 + t * (bh - 12) / (bw - 6), 1, 1, '#6a3c22'); }
          R(bx + bw / 2 - 4, by + (bh - 5) / 2 - 2, 8, 4, '#2a1a12'); R(bx + bw / 2 - 3, by + (bh - 5) / 2 - 1, 6, 2, '#e8b93a');
        });
      } else if (o.kind === 'reactor') {
        R(x, y, ww, hh - 6, '#2c2648'); R(x, y + hh - 6, ww, 6, '#1b1630'); R(x, y, ww, 1, '#4f4680');
        for (let i = 0; i < 3; i++) {
          const tx = x + 8 + i * 25, tw = 14;
          R(tx - 1, y + 5, tw + 2, hh - 14, '#120e22'); R(tx, y + 6, tw, hh - 16, '#1c3a3a'); R(tx + 2, y + 6 + (hh - 16) * .35, tw - 4, (hh - 16) * .65, '#3fe39a');
          R(tx + 3, y + 8, 1, hh - 22, '#c8ffe6'); R(tx - 2, y + 4, tw + 4, 3, '#5a5180'); R(tx - 2, y + hh - 10, tw + 4, 3, '#5a5180');
          lights.push({ x: (tx + tw / 2) * PIX, y: (y + hh * .55) * PIX, kind: 'tank', color: '#3fe39a' });
        }
        stripes(x - 2, y + hh + 1, ww + 4, 5);
      } else if (o.kind === 'fan') {
        R(x, y, ww, hh - 5, '#2f2a4a'); R(x, y + hh - 5, ww, 5, '#1b1630'); R(x, y, ww, 1, '#5a5180');
        [x + ww * .27, x + ww * .73].forEach(fx => { ring(fx, y + (hh - 5) / 2, 0, 16, '#0d0a19'); ring(fx, y + (hh - 5) / 2, 15, 17, '#5a5180'); fans.push({ x: fx * PIX, y: (y + (hh - 5) / 2) * PIX, r: 14 * PIX }); });
        stripes(x, y - 6, ww, 4);
      } else if (o.kind === 'console') {
        R(x, y, ww, hh - 5, '#3a3360'); R(x, y + hh - 5, ww, 5, '#211b3c'); R(x, y, ww, 1, '#6a5fa0');
        R(x + 4, y + 3, ww - 8, hh - 15, '#0a1a28'); R(x + 5, y + 4, ww - 10, hh - 17, '#0f2a3a');
        for (let i = 0; i < 4; i++) R(x + 8, y + 7 + i * 3, 6 + r() * (ww - 26), 1, '#3df0ff');
        for (let i = 0; i < 8; i++) R(x + 5 + i * (ww - 10) / 8, y + hh - 10, 4, 2, i % 3 ? '#6a6290' : '#ffd257');
        lights.push({ x: (x + ww / 2) * PIX, y: (y + (hh - 12) / 2) * PIX, kind: 'screen', w: (ww - 10) * PIX, h: (hh - 17) * PIX });
      } else if (o.kind === 'server') {
        R(x, y, ww, hh - 5, '#252040'); R(x, y + hh - 5, ww, 5, '#15112a'); R(x, y, ww, 1, '#4f4680');
        for (let j = 0; j < 7; j++) { R(x + 3, y + 3 + j * 10, ww - 6, 8, '#1a1630'); R(x + 3, y + 3 + j * 10, ww - 6, 1, '#3a3366'); for (let k = 0; k < 5; k++) R(x + 6 + k * 3, y + 6 + j * 10, 1, 3, '#0c0918'); lights.push({ x: (x + ww - 8) * PIX, y: (y + 7 + j * 10) * PIX, kind: 'led', color: j % 3 ? '#7dffb2' : '#ff5ea8', phase: r() * TAU }); }
      }
    }
    return { canvas: c, lights, fans };
  }

  return { PIX, INK, sprite, player, foot, enemy, elite, crown, queen, pawn, weapons, gem, heart, shadow, number, paintArena, canvasOf };
})();
