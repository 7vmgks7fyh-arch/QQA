/* AI Protocol chibi kit: the owner's four characters drawn pixel by pixel in code.
   Every frame is generated once at load (idle / run / back views, blink, hurt) and cached. */
window.ShellChibi = (() => {
  'use strict';
  const W = 30, H = 34, CX = 15, LINE = '#1b1230', TAU = Math.PI * 2;
  const roster = {
    deepseek: { id: 'deepseek', name: '小鲸鱼', en: 'DEEPSEEK', title: '深海女仆', weapon: 'bubble', weaponName: '鲸潮泡泡枪', skill: '鲸落', skillDesc: '召唤巨鲸砸向准星，大范围冲击、击退并减速，冲散敌弹。', blurb: '泡泡连射、撞墙弹跳，命中后溅起水花。', hp: 100, speed: 248, power: 3, color: '#46d4f0', cd: 12,
      pal: { hair: '#2b3a8f', hairHi: '#4a63c8', hairDk: '#1c2463', tip: '#46d4f0', tipHi: '#9ff6ff', skin: '#ffe6d8', skinSh: '#f2c3b1', eye: '#3a8bff', eyeLt: '#9fd0ff', top: '#2a3a8a', topDk: '#1c2763', apron: '#f7f5ff', apronSh: '#c9c6e6', accent: '#2f8cff', leg: '#f2f0ff', shoe: '#24307a', sleeve: '#2a3a8a', cuff: '#f7f5ff' } },
    qwen: { id: 'qwen', name: '千问', en: 'QWEN', title: '千灯符师', weapon: 'pulse', weaponName: '灵符折扇', skill: '千灯符阵', skillDesc: '向四周放出一圈追踪灵符，命中引发雷链。', blurb: '灵符齐射、自动追踪，命中连锁雷电。', hp: 90, speed: 252, power: 3, color: '#ffd257', cd: 11,
      pal: { hair: '#4a74e8', hairHi: '#86a6ff', hairDk: '#2f4cb0', skin: '#ffe9dc', skinSh: '#f2c6b4', eye: '#3f6dff', eyeLt: '#a9c2ff', top: '#f4f2fb', topDk: '#cfd2ea', robe: '#24308a', robeDk: '#161e5c', gold: '#e8c26a', accent: '#3f8cff', leg: '#ffe9dc', shoe: '#2f4cc0', sleeve: '#24308a', cuff: '#e8c26a', hat: '#1f2a7a' } },
    gpt: { id: 'gpt', name: 'GPT', en: 'GPT', title: '白龙术士', weapon: 'arc', weaponName: '龙息法杖', skill: '龙息', skillDesc: '朝准星持续吐出白焰，锥形范围内连续灼烧。', blurb: '龙晶法球落地成涡，吸附敌群再引爆。', hp: 120, speed: 228, power: 5, color: '#d9c8ff', cd: 12,
      pal: { hair: '#e4e0f2', hairHi: '#ffffff', hairDk: '#a69ec8', skin: '#ffeee6', skinSh: '#f2cfc2', eye: '#8f7cf0', eyeLt: '#d4caff', top: '#fbfaff', topDk: '#c9c1e4', silver: '#9a93b8', horn: '#f2eef8', hornDk: '#a8a0c4', wing: '#efeaf9', wingDk: '#b3aad6', leg: '#ffeee6', shoe: '#d8d2ea', sleeve: '#fbfaff', cuff: '#9a93b8' } },
    claude: { id: 'claude', name: 'Claude', en: 'CLAUDE', title: '向日花剑', weapon: 'scatter', weaponName: '向日花刃', skill: '向日花舞', skillDesc: '花瓣冲击环横扫四周，清除近处敌弹。', blurb: '花刃飞出再折返，往返切割整条敌线。', hp: 110, speed: 238, power: 4, color: '#ff9a3c', cd: 12,
      pal: { hair: '#f07a2a', hairHi: '#ffa860', hairDk: '#c4561a', skin: '#ffeadf', skinSh: '#f2c8b6', eye: '#d4741c', eyeLt: '#ffc27a', top: '#fbf6ef', topDk: '#e2d6c6', corset: '#2a1e24', sash: '#f07a2a', flower: '#ff8a2a', flowerC: '#ffd257', leg: '#f4ede4', shoe: '#f4ede4', lace: '#e07a2a', sleeve: '#fbf6ef', cuff: '#fbf6ef' } }
  };
  const order = ['deepseek', 'qwen', 'gpt', 'claude'];

  function grid() { return Array.from({ length: H }, () => Array(W).fill(null)); }
  function painter(G) {
    const set = (x, y, c) => { x = Math.round(x); y = Math.round(y); if (c && x >= 0 && x < W && y >= 0 && y < H) G[y][x] = c; };
    const rect = (x, y, w, h, c) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) set(x + i, y + j, c); };
    const ell = (cx, cy, rx, ry, c) => { for (let y = Math.floor(cy - ry); y <= cy + ry; y++) for (let x = Math.floor(cx - rx); x <= cx + rx; x++) { const dx = (x + .5 - cx) / rx, dy = (y + .5 - cy) / ry; if (dx * dx + dy * dy <= 1) set(x, y, typeof c === 'function' ? c(x, y) : c); } };
    const tri = (a, b, c, col) => { const minX = Math.floor(Math.min(a[0], b[0], c[0])), maxX = Math.ceil(Math.max(a[0], b[0], c[0])), minY = Math.floor(Math.min(a[1], b[1], c[1])), maxY = Math.ceil(Math.max(a[1], b[1], c[1])); const s = (p, q, r) => (p[0] - r[0]) * (q[1] - r[1]) - (q[0] - r[0]) * (p[1] - r[1]); for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) { const p = [x + .5, y + .5], d1 = s(p, a, b), d2 = s(p, b, c), d3 = s(p, c, a); if (!((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0))) set(x, y, col); } };
    const lineP = (x0, y0, x1, y1, c) => { const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) || 1; for (let i = 0; i <= n; i++) set(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n, c); };
    return { set, rect, ell, tri, lineP };
  }

  // o: { b: body bob, sway: hair sway, legL/legR: [dx, lift], armL/armR: dy, back, blink, hurt, flap, tail }
  function paint(ch, o) {
    const G = grid(), { set, rect, ell, tri, lineP } = painter(G), p = ch.pal, b = o.b, id = ch.id;
    const cx = CX;
    // --- Wings and tail (GPT) sit behind everything.
    if (id === 'gpt') {
      const f = o.flap;
      for (const s of [-1, 1]) {
        const sh = [cx + s * 3, 17 + b], tip = [cx + s * 13, 6 + b - f], low = [cx + s * 12, 19 + b], inner = [cx + s * 6, 22 + b];
        tri(sh, tip, low, p.wing); tri(sh, low, inner, p.wing);
        lineP(sh[0], sh[1], tip[0], tip[1], p.wingDk); lineP(sh[0], sh[1], cx + s * 11, 13 + b - Math.round(f / 2), p.wingDk);
        lineP(cx + s * 12, 19 + b, cx + s * 10, 20 + b, p.wingDk); lineP(cx + s * 9, 20 + b, cx + s * 7, 21 + b, p.wingDk);
        set(tip[0], tip[1], p.hornDk);
      }
      const t = o.tail;
      for (let i = 0; i <= 10; i++) { const k = i / 10, x = cx + 2 + k * 9 + Math.sin(k * 3 + t) * 1.5, y = 24 + k * 5 - Math.sin(k * 2.4) * 2; rect(x, y, k < .7 ? 2 : 1, 2, i % 3 ? p.wing : p.wingDk); }
      const tx = cx + 11 + Math.sin(3 + t) * 1.5, ty = 29 - Math.sin(2.4) * 2; tri([tx - 1, ty - 1], [tx + 3, ty], [tx, ty + 2], p.wingDk);
    }
    // --- Long back hair with a gentle sway toward its tips.
    const backLen = { deepseek: 28, qwen: 25, gpt: 27, claude: 30 }[id];
    ell(cx, 12 + b, 7.2, 7.4, o.back ? p.hair : p.hairDk);
    for (let y = 16 + b; y <= backLen; y++) {
      const k = (y - 16) / (backLen - 16), off = Math.round(o.sway * k * 1.6), wave = id === 'deepseek' ? Math.round(Math.sin(y * .9 + o.sway) * .8) : 0;
      const hw = (o.back ? 6.6 : 6.2) - (id === 'claude' ? k * .8 : k * 1.8) + wave;
      const tipRow = id === 'deepseek' && y > backLen - 5;
      const x0 = Math.round(cx - hw + off), x1 = Math.round(cx + hw + off);
      for (let x = x0; x <= x1; x++) set(x, y, tipRow ? ((x + y) % 4 === 0 ? p.tipHi : p.tip) : (x === x0 || x === x1) ? p.hair : (o.back ? ((x + y) % 5 === 0 ? p.hairDk : p.hair) : p.hairDk));
    }
    // --- Legs and shoes.
    const leg = (side, ox, lift) => {
      const x = cx + (side < 0 ? -3 : 1) + ox, y = 27 - lift;
      rect(x, y, 2, 3, p.leg);
      if (id === 'claude') { rect(x, y, 2, 3, p.shoe); set(x, y + 1, p.lace); }
      rect(x, y + 3, 3, 1, p.shoe); rect(x, y + 3, 1, 1, id === 'gpt' ? p.silver : p.shoe);
      if (id === 'deepseek') set(x + 1, y, p.shoe);
    };
    leg(-1, o.legL[0], o.legL[1]); leg(1, o.legR[0], o.legR[1]);
    // --- Back arm (drawn under the body).
    const arm = (side, dy) => {
      const x = side < 0 ? cx - 5 : cx + 4, y = 18 + b + dy, wide = id === 'qwen' ? 3 : 2, ax = side < 0 && wide === 3 ? x - 1 : x;
      if (id === 'gpt') { rect(x, y, 2, 2, p.skin); rect(ax, y + 2, 2, 2, p.sleeve); }
      else rect(ax, y, wide, 4, p.sleeve);
      rect(x, y + 3, 2, 1, p.cuff); rect(x, y + 4, 2, 1, p.skin);
    };
    arm(-1, o.armL);
    // --- Body and dress.
    const torso = id === 'claude' ? p.top : id === 'qwen' ? p.top : p.top;
    rect(cx - 3, 17 + b, 7, 4, torso);
    for (let y = 21; y <= 26; y++) {
      const hw = Math.round(3.6 + (y - 21) * .55), yy = y + b;
      for (let x = cx - hw; x <= cx + hw; x++) {
        let c = p.top;
        if (id === 'deepseek') c = Math.abs(x - cx) <= hw - 2 && y < 26 ? p.apron : y === 25 ? p.apron : p.top;
        else if (id === 'qwen') c = Math.abs(x - cx) <= 2 ? p.top : (Math.abs(x - cx) === hw ? p.gold : p.robe);
        else if (id === 'gpt') c = x < cx - 1 ? p.topDk : p.top;
        else if (id === 'claude') c = x >= cx + 1 && x <= cx + 2 ? p.sash : Math.abs(x - cx) === hw ? p.corset : (x < cx && y > 23 ? p.topDk : p.top);
        set(x, yy, c);
      }
      if (y === 26) for (let x = cx - hw; x <= cx + hw; x += 2) set(x, yy, id === 'deepseek' ? p.apron : id === 'qwen' ? p.accent : id === 'gpt' ? p.topDk : p.corset);
    }
    if (id === 'deepseek') { rect(cx - 2, 18 + b, 5, 3, p.apron); rect(cx - 3, 21 + b, 7, 1, p.apron); set(cx - 3, 17 + b, p.topDk); set(cx + 3, 17 + b, p.topDk); rect(cx - 1, 17 + b, 3, 1, p.accent); set(cx, 17 + b, p.topDk); for (let i = 0; i < 2; i++) set(cx, 19 + b + i, p.apronSh); }
    if (id === 'qwen') { rect(cx - 3, 17 + b, 1, 4, p.robe); rect(cx + 3, 17 + b, 1, 4, p.robe); set(cx - 2, 17 + b, p.gold); set(cx + 2, 17 + b, p.gold); for (let i = 0; i < 3; i++) set(cx, 18 + b + i, p.gold); rect(cx - 2, 21 + b, 5, 1, p.accent); set(cx - 5, 27 + b, p.accent); set(cx + 5, 27 + b, p.accent); }
    if (id === 'gpt') { for (let x = cx - 3; x <= cx + 3; x += 2) set(x, 21 + b, p.silver); set(cx, 18 + b, p.silver); set(cx, 22 + b, p.silver); set(cx, 23 + b, p.hornDk); }
    if (id === 'claude') { rect(cx - 3, 20 + b, 7, 1, p.corset); set(cx, 17 + b, p.corset); set(cx, 18 + b, p.corset); set(cx - 1, 18 + b, p.topDk); set(cx + 1, 18 + b, p.topDk); set(cx + 1, 20 + b, p.flowerC); }
    // --- Front braids (Qwen) in front of the body.
    if (id === 'qwen' && !o.back) for (const s of [-1, 1]) for (let y = 14; y <= 22; y++) { const x = cx + s * 5 + (y > 18 ? s * 0 : 0) + (s > 0 ? Math.round(o.sway * .5) : 0); set(x, y + b, y % 2 ? p.hair : p.hairDk); set(x + (s < 0 ? 1 : -1) * 0, y + b, y % 2 ? p.hair : p.hairDk); if (y === 19) { set(x - 1, y + b, p.accent); set(x + 1, y + b, p.accent); } }
    // --- Head.
    ell(cx, 10 + b, 6.6, 6.1, p.hair);
    if (!o.back) {
      ell(cx, 12.6 + b, 5.2, 4.3, (x, y) => (y >= 15 + b && (x <= cx - 4 || x >= cx + 4)) ? p.skinSh : p.skin);
      rect(cx - 6, 11 + b, 2, 6, p.hair); rect(cx + 5, 11 + b, 2, 6, p.hair); set(cx - 6, 16 + b, p.hairDk); set(cx + 6, 16 + b, p.hairDk);
      const bangs = [1, 2, 1, 2, 2, 1, 0, 1, 2, 2, 1];
      for (let i = 0; i < bangs.length; i++) for (let y = 6; y <= 8 + bangs[i]; y++) set(cx - 5 + i, y + b, y === 8 + bangs[i] ? p.hairDk : p.hair);
      // Large chibi eyes: lash, iris with highlight, lighter lower iris.
      const L = cx - 3, R = cx + 2, ey = 11 + b, lash = '#2a1a3a';
      for (const ex of [L, R]) {
        if (o.blink) { rect(ex, ey + 2, 2, 1, lash); set(ex - (ex === L ? 1 : -2), ey + 1, lash); }
        else if (o.hurt) { set(ex, ey + 1, lash); set(ex + 1, ey + 2, lash); set(ex, ey + 3, lash); }
        else { rect(ex, ey, 2, 1, lash); set(ex + (ex === L ? -1 : 2), ey, lash); set(ex, ey + 1, p.eye); set(ex + 1, ey + 1, '#ffffff'); set(ex, ey + 2, p.eye); set(ex + 1, ey + 2, p.eye); set(ex, ey + 3, p.eyeLt); set(ex + 1, ey + 3, p.eyeLt); }
      }
      set(L - 1, ey + 4, '#ffb0b8'); set(R + 2, ey + 4, '#ffb0b8');
      if (o.hurt) rect(cx, ey + 4, 2, 1, '#c0566a'); else set(cx + 1, ey + 4, '#c0566a');
    } else {
      ell(cx, 12 + b, 6, 5, p.hair);
      for (let y = 7; y <= 16; y++) set(cx, y + b, p.hairDk);
    }
    // Cap highlight.
    for (let x = cx - 3; x <= cx + 1; x++) set(x, 5 + b, p.hairHi); set(cx - 4, 6 + b, p.hairHi); set(cx + 2, 6 + b, p.hairHi);
    // --- Character accessories.
    if (id === 'deepseek') {
      for (let x = cx - 5; x <= cx + 5; x++) { set(x, 5 + b, p.apron); if ((x + cx) % 2 === 0) set(x, 4 + b, p.apron); }
      lineP(cx + 1, 4 + b, cx + 2, 2 + b, p.hair); set(cx + 3, 1 + b, p.hair); set(cx + 2, 1 + b, p.hairHi); set(cx + 4, 2 + b, p.hair);
      rect(cx - 8, 8 + b, 2, 2, p.accent); set(cx - 7, 8 + b, '#9fd0ff'); rect(cx + 6, 6 + b, 2, 2, p.accent); set(cx + 6, 6 + b, '#9fd0ff');
      tri([cx + 6, 9 + b], [cx + 9, 6 + b], [cx + 7, 11 + b], p.hairDk); set(cx + 8, 7 + b, p.hair);
    } else if (id === 'qwen') {
      rect(cx - 5, 3 + b, 6, 3, p.hat); rect(cx - 5, 3 + b, 6, 1, '#3a4aa8'); rect(cx - 6, 6 + b, 8, 1, '#f4f2fb'); set(cx - 2, 4 + b, '#ffffff'); set(cx - 3, 4 + b, p.gold);
      set(cx - 7, 7 + b, p.accent); set(cx - 7, 8 + b, p.accent); set(cx - 7, 9 + b, '#86b4ff');
    } else if (id === 'gpt') {
      // Ram-like horns curling up and back from the temples.
      const horn = [[4, 6], [5, 5], [6, 4], [6, 3], [6, 2], [5, 1], [4, 1]];
      for (const s of [-1, 1]) horn.forEach(([dx, dy], i) => { set(cx + s * dx, dy + b, i < 2 ? p.hornDk : p.horn); if (i < 5) set(cx + s * (dx + 1), dy + b, i < 2 ? p.horn : p.hornDk); });
      if (!o.back) { set(cx - 7, 11 + b, p.skin); set(cx - 8, 10 + b, p.skin); set(cx + 7, 11 + b, p.skin); set(cx + 8, 10 + b, p.skin); }
      set(cx - 2, 4 + b, p.hair); set(cx - 1, 3 + b, p.hairDk);
    } else if (id === 'claude') {
      const fx = cx + 6, fy = 6 + b;
      for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1], [-1, -1], [1, 1], [1, -1], [-1, 1]]) set(fx + dx, fy + dy, p.flower);
      set(fx, fy, p.flowerC); set(fx + 1, fy + 2, p.corset); set(fx + 1, fy + 3, p.corset);
    }
    // Front arm after the head so sleeves read clearly.
    arm(1, o.armR);
    return G;
  }
  function toSprite(G, outline = LINE) {
    const c = document.createElement('canvas'); c.width = W + 2; c.height = H + 2;
    const g = c.getContext('2d'), wc = document.createElement('canvas'); wc.width = c.width; wc.height = c.height; const wg = wc.getContext('2d');
    const solid = (x, y) => y >= 0 && y < H && x >= 0 && x < W && G[y][x];
    g.fillStyle = outline;
    for (let y = -1; y <= H; y++) for (let x = -1; x <= W; x++) if (!solid(x, y) && (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1))) g.fillRect(x + 1, y + 1, 1, 1);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (G[y][x]) { g.fillStyle = G[y][x]; g.fillRect(x + 1, y + 1, 1, 1); wg.fillStyle = '#fff'; wg.fillRect(x + 1, y + 1, 1, 1); }
    // Soft rim light on the upper-left edge gives the sprite a rounded, finished look.
    g.globalCompositeOperation = 'source-atop'; g.fillStyle = '#ffffff14'; g.fillRect(0, 0, c.width, 12); g.globalCompositeOperation = 'source-over';
    return { c, white: wc, glow: null, w: c.width, h: c.height };
  }
  const cache = {};
  function build(id) {
    const ch = roster[id], frames = { idle: [], run: [], idleBack: [], runBack: [], blink: null, hurt: null };
    for (const back of [false, true]) {
      for (let f = 0; f < 8; f++) {
        const t = f / 8 * TAU;
        frames[back ? 'idleBack' : 'idle'].push(toSprite(paint(ch, { b: [0, 0, 0, 1, 1, 1, 1, 0][f], sway: Math.round(Math.sin(t)), legL: [0, 0], legR: [0, 0], armL: 0, armR: [0, 0, 0, 1, 1, 1, 1, 0][f] ? 0 : 0, back, flap: Math.round(Math.sin(t) * 1.5 + 1), tail: t })));
      }
      for (let f = 0; f < 6; f++) {
        const t = f / 6 * TAU, s = Math.sin(t);
        frames[back ? 'runBack' : 'run'].push(toSprite(paint(ch, { b: [0, 1, 1, 0, 1, 1][f], sway: -1 - Math.round(Math.abs(s)), legL: [Math.round(s), s > .3 ? 1 : 0], legR: [Math.round(-s), s < -.3 ? 1 : 0], armL: s > 0 ? 1 : 0, armR: s < 0 ? 1 : 0, back, flap: Math.round(Math.sin(t * 2) * 2 + 1), tail: t * 2 })));
      }
    }
    frames.blink = toSprite(paint(ch, { b: 0, sway: 0, legL: [0, 0], legR: [0, 0], armL: 0, armR: 0, blink: true, flap: 1, tail: 0 }));
    frames.hurt = toSprite(paint(ch, { b: 1, sway: 1, legL: [0, 0], legR: [0, 0], armL: -1, armR: -1, hurt: true, flap: 3, tail: 1 }));
    return frames;
  }
  function frames(id) { return cache[id] || (cache[id] = build(id)); }
  // Pick a frame for an actor; aim angle decides the back view, movement the cycle.
  function pick(id, t, moving, aimSin, blinkOn, hurt) {
    const f = frames(id), back = aimSin < -.55;
    if (hurt) return f.hurt;
    if (moving) return (back ? f.runBack : f.run)[Math.floor(t * 12) % 6];
    if (blinkOn && !back) return f.blink;
    return (back ? f.idleBack : f.idle)[Math.floor(t * 6) % 8];
  }
  // Large pixel whale used by the 鲸落 skill.
  function whale() {
    const w = 46, h = 22, c = document.createElement('canvas'); c.width = w + 2; c.height = h + 2; const g = c.getContext('2d');
    const G = Array.from({ length: h }, () => Array(w).fill(null)), set = (x, y, col) => { x = Math.round(x); y = Math.round(y); if (x >= 0 && x < w && y >= 0 && y < h) G[y][x] = col; };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const dx = (x + .5 - 22) / 21, dy = (y + .5 - 11) / (9 - Math.max(0, x - 30) * .25); if (dx * dx + dy * dy <= 1) set(x, y, y > 13 ? '#c9e8ff' : y > 11 ? '#5aa0ff' : '#2b4fb8'); }
    for (let i = 0; i < 6; i++) { set(41 + i * .5, 6 - i, '#2b4fb8'); set(41 + i * .5, 16 + i * .6, '#2b4fb8'); set(42 + i * .5, 6 - i, '#2b4fb8'); set(42 + i * .5, 16 + i * .6, '#2b4fb8'); }
    set(8, 9, '#ffffff'); set(9, 9, '#1b1230'); for (let x = 5; x < 18; x += 3) set(x, 15, '#9fc4ff');
    for (const [x, y] of [[14, 0], [15, 1], [13, 1], [14, 2]]) set(x, y, '#9ff6ff');
    g.fillStyle = LINE; const solid = (x, y) => y >= 0 && y < h && x >= 0 && x < w && G[y][x];
    for (let y = -1; y <= h; y++) for (let x = -1; x <= w; x++) if (!solid(x, y) && (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1))) g.fillRect(x + 1, y + 1, 1, 1);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (G[y][x]) { g.fillStyle = G[y][x]; g.fillRect(x + 1, y + 1, 1, 1); }
    return c;
  }
  return { roster, order, frames, pick, whale: whale(), W, H };
})();
