// 精细版的家（2026-11-11）：地板、墙和护墙板、带门套的隔墙、阳台栏杆、墙上的东西，以及屋外的一圈院子。
// 工具都在 interior-kit-core.js（kit.P），家具在 interior-kit-furniture.js。
(function () {
  'use strict';
  (window.__InteriorKitParts = window.__InteriorKitParts || []).push(function (K, kit) {
    const T = K.T, P = kit.P, noise = K.noise;
    const { rb, rbb, cyl, cylb, cylH, ball, dome, rod, lathe, tube, torus, pillow, flat, card, M, clear, pic, leaf, contact, wallShade, shade, put, rnd } = P;
    const FY = .022, WH = 3.2, TRIM = '#fbf8f1';
    P.FY = FY;
    // 屋外的东西：不参与点选（点到草地等于点空白）
    const S = (c, t, o) => M(c, t, Object.assign({}, o || {}, { ud: Object.assign({ noPick: true }, (o && o.ud) || {}) }));
    const roomAt = (D, x, z) => (D.rooms || []).filter(r => x >= r.x && x < r.x + r.w && z >= r.y && z < r.y + r.d)[0];

    // ── 低面数的小东西：树冠的一团、花苞、石头 ──
    function foliageGeo(detail) {
      const g = new T.IcosahedronGeometry(1, detail === 3 ? 3 : 2), p = g.attributes.position, n = g.attributes.normal;
      for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + (noise(Math.round(x * 31) * 1.3 + Math.round(y * 37) * 2.1 + Math.round(z * 41) * 3.7) - .5) * .34; p.setXYZ(i, x * k, y * k * .92, z * k); n.setXYZ(i, x, y, z); }
      return g;
    }
    function blob(x, y, z, rx, ry, rz, m, yaw) { put('foliage', foliageGeo, m, x, y, z, rx, ry, rz, yaw || 0); }
    function bud(x, y, z, r, m, ry, yaw) { put('bud', () => new T.IcosahedronGeometry(1, 1), m, x, y, z, r, ry == null ? r : ry, r, yaw || 0); }
    function rock(x, y, z, r, m, seed) { put('rock', () => { const g = new T.IcosahedronGeometry(1, 0), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const k = .8 + noise(Math.round(p.getX(i) * 9) + Math.round(p.getY(i) * 7) * 3 + Math.round(p.getZ(i) * 5) * 7) * .4; p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k); } g.computeVertexNormals(); return g; }, m, x, y, z, r * (1 + noise(seed) * .5), r * (.5 + noise(seed + 1) * .35), r * (1 + noise(seed + 2) * .4), noise(seed + 3) * 6); }
    P.blob = blob; P.bud = bud; P.rock = rock;

    function seasonOf() { const d = (K.env && K.env.date instanceof Date) ? K.env.date : new Date(), m = d.getMonth() + 1; return m >= 3 && m <= 5 ? 'spring' : m >= 6 && m <= 8 ? 'summer' : m >= 9 && m <= 11 ? 'autumn' : 'winter'; }
    const SEASON = {
      spring: { lawn: '#9ccf7a', crowns: [['#f6c1d0', '#f9d5de', '#eea9bd'], ['#9fcf7c', '#b6dc8c', '#86bd6c']], bush: ['#7fb866', '#93c675', '#6da65a'], flowers: ['#ff9db5', '#fff1a8', '#ffffff', '#c9a6f0'] },
      summer: { lawn: '#86c06a', crowns: [['#5fa052', '#74b25e', '#4f8f49'], ['#6aa95a', '#84bd68', '#58984f']], bush: ['#5c9c50', '#6fad5c', '#4f8c48'], flowers: ['#ff8f7a', '#ffd35a', '#ffffff', '#8fb8ff'] },
      autumn: { lawn: '#a9c275', crowns: [['#f0a03c', '#f6bd4a', '#e2792e'], ['#d9542e', '#ea7a38', '#c2402a'], ['#f3cf5a', '#f8e07c', '#e6b040']], bush: ['#8fae5a', '#b6b85a', '#7a9c50'], flowers: ['#ffb14a', '#f6e27a', '#ffffff', '#e2708a'] },
      winter: { lawn: '#b9c9a2', crowns: [['#5b7f5c', '#6d9068', '#4c704f'], ['#8f9c84', '#a5b096', '#7d8b74']], bush: ['#6f8f68', '#83a078', '#5f7f5a'], flowers: ['#ffffff', '#e8f0ff', '#f6c9d0', '#fff4c9'] }
    };
    const G = {};   // 院子里会跟着天气变色的材质
    K.envHooks.push(function (env, s) {
      if (!G.lawn) return; const snow = env.weather && env.weather.kind === 'snow' ? .82 : 0, wet = s.wet ? .25 : 0;
      G.lawn.color.set(G.lawnBase).lerp(new T.Color('#f4f7fa'), snow).lerp(new T.Color('#5d8a55'), wet); G.lawn.roughness = wet ? .55 : 1;
      (G.crowns || []).forEach(c => c.m.color.set(c.base).lerp(new T.Color('#f6f8fb'), snow * .7));
    });

    // ══ 屋外：一座浮在天色里的小院子 ══════════════════════════════
    function tree(x, z, h, cr, pal, seed, ground) {
      const gy = ground, bark = S('#7a5c46', 'matte', { roughness: .95 });
      cylb(x, gy, z, .17 * h / 5, h * .62, bark, .09 * h / 5, 10);
      for (let i = 0; i < 3; i++) { const a = seed + i * 2.2, by = gy + h * (.38 + i * .08); rod([x, by, z], [x + Math.cos(a) * cr * .55, by + h * .2, z + Math.sin(a) * cr * .55], .05 * h / 5, bark, .025 * h / 5); }
      const n = 9;
      for (let i = 0; i < n; i++) {
        const a = i / n * 6.283 + noise(seed + i) * .8, rr = i < 6 ? cr * (.42 + noise(seed + i * 3) * .22) : cr * .18, yy = gy + h * (.62 + (i < 6 ? noise(seed + i * 5) * .16 : .22 + (i - 6) * .06)), r = cr * (.5 + noise(seed + i * 7) * .22), col = pal[i % pal.length];
        const m = S(col, 'matte', { roughness: .9 }); if (!G.crowns.some(c => c.m === m)) G.crowns.push({ m: m, base: col });
        put('foliage3', () => foliageGeo(3), m, x + Math.cos(a) * rr, yy, z + Math.sin(a) * rr, r, r * .82, r, a);   // 树冠用细一档的球，轮廓更圆润
      }
      flat(x, gy + .012, z, cr * 2.6, cr * 2.6, P.shadowMat('blob', .26));
    }
    function bush(x, z, r, pal, seed, gy) { for (let i = 0; i < 3; i++) { const a = seed + i * 2.1; const col = pal[(i + Math.floor(seed)) % pal.length], m = S(col, 'matte', { roughness: .9 }); if (!G.crowns.some(c => c.m === m)) G.crowns.push({ m: m, base: col }); blob(x + Math.cos(a) * r * .45, gy + r * .62, z + Math.sin(a) * r * .45, r * (.7 + noise(seed + i) * .25), r * .62, r * (.7 + noise(seed + i + 4) * .25), m, a); } }
    function flowerPatch(x, z, n, spread, cols, seed, gy, tall) {
      const stem = S('#5f8f4f', 'matte');
      for (let i = 0; i < n; i++) { const a = noise(seed + i * 3.1) * 6.283, rr = Math.sqrt(noise(seed + i * 1.7)) * spread, fx = x + Math.cos(a) * rr, fz = z + Math.sin(a) * rr, hh = (tall || .22) * (.6 + noise(seed + i) * .6); rod([fx, gy, fz], [fx + (noise(seed + i * 2) - .5) * .05, gy + hh, fz], .006, stem); bud(fx, gy + hh + .02, fz, .035 + noise(seed + i * 5) * .02, S(cols[i % cols.length], 'matte', { roughness: .7 }), .028); if (i % 2) leaf('blade', fx, gy + .02, fz, .16, .05, a, .7, 0); }
    }
    function tuft(x, z, seed, gy) { for (let i = 0; i < 4; i++) leaf('blade', x, gy, z, .16 + noise(seed + i) * .12, .035, seed + i * 1.6, 1.0 + noise(seed + i * 3) * .3, 0); }
    function fence(x0, z0, x1, z1, gy, skip) {
      const len = Math.hypot(x1 - x0, z1 - z0), ux = (x1 - x0) / len, uz = (z1 - z0) / len, yaw = Math.atan2(-uz, ux), wh = S('#f6f1e6', 'paint'), n = Math.round(len / .17);
      for (let i = 0; i <= n; i++) { const t = i / n * len, x = x0 + ux * t, z = z0 + uz * t; if (skip && skip(x, z)) continue; const post = i % 8 === 0; rbb(x, gy, z, post ? .08 : .055, post ? .82 : .62, post ? .08 : .02, wh, post ? .012 : 0, 1, yaw); if (post) ball(x, gy + .86, z, .05, .05, .05, wh); }
      for (const yy of [.2, .48]) for (let i = 0; i < n; i += 8) { const a = i / n * len, b = Math.min(len, (i + 8) / n * len), mx = x0 + ux * (a + b) / 2, mz = z0 + uz * (a + b) / 2; if (skip && (skip(x0 + ux * a, z0 + uz * a) || skip(x0 + ux * b, z0 + uz * b))) continue; rb(mx, gy + yy, mz, b - a, .05, .025, wh, .006, 1, yaw); }
    }
    function bicycle(x, z, yaw, gy) {
      K.ownerMatrix.makeRotationY(yaw); K.ownerMatrix.setPosition(x, gy, z);
      const fr = S('#6fb1a6', 'paint'), blk = S('#2c2f33', 'rubber'), steel = S('#c9cdd0', 'chrome'), tan = S('#b98455', 'matte');
      for (const wx of [-.52, .52]) { torus(wx, .33, 0, .31, .022, blk); torus(wx, .33, 0, .28, .008, steel); for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI; rod([wx + Math.cos(a) * .28, .33 + Math.sin(a) * .28, 0], [wx - Math.cos(a) * .28, .33 - Math.sin(a) * .28, 0], .003, steel); } cylH(wx, .33, 0, .03, .06, steel, 'z'); }
      rod([-.52, .33, 0], [-.12, .36, 0], .016, fr); rod([-.12, .36, 0], [-.3, .82, 0], .018, fr); rod([-.3, .82, 0], [.36, .8, 0], .018, fr); rod([-.12, .36, 0], [.38, .78, 0], .02, fr); rod([-.52, .33, 0], [-.3, .82, 0], .012, fr); rod([.52, .33, 0], [.36, .92, 0], .016, fr);
      rod([.36, .92, -.24], [.36, .92, .24], .012, steel); ball(.36, .92, -.24, .022, .022, .03, blk); ball(.36, .92, .24, .022, .022, .03, blk);
      rb(-.33, .9, 0, .24, .05, .13, tan, .02, 2); cylH(-.12, .36, 0, .07, .02, steel, 'z'); rod([-.12, .36, .06], [-.05, .2, .1], .008, steel); rb(-.03, .19, .12, .09, .02, .05, blk, .006);
      lathe([[.13, 0], [.17, .2], [.175, .21], [.165, .21], [.125, .012], [0.001, .012]], .58, .74, 0, 1, 1, S('#c9a56f', 'rattan', { u: 5, side: T.DoubleSide }), 14);
      for (let i = 0; i < 5; i++) bud(.58 + (noise(i + 2) - .5) * .16, .98 + noise(i + 6) * .06, (noise(i + 9) - .5) * .16, .05, S(['#ffd35a', '#ff9db5', '#ffffff'][i % 3], 'matte'));
      rod([.0, .0, .12], [-.06, .3, .03], .008, steel);
      K.ownerMatrix.identity();
    }
    function cloudPuff(x, y, z, s, seed) { const m = S('#ffffff', 'matte', { roughness: 1, emissive: '#8f9bb5', emissiveIntensity: .25, ud: { noPick: true, noCast: true } }); for (let i = 0; i < 6; i++) blob(x + (i - 2.5) * s * .55 + (noise(seed + i) - .5) * s * .3, y + (noise(seed + i * 3) - .3) * s * .3 + (i === 2 || i === 3 ? s * .22 : 0), z + (noise(seed + i * 5) - .5) * s * .6, s * (.55 + noise(seed + i * 7) * .3), s * .42, s * (.5 + noise(seed + i * 9) * .25), m, seed + i); }

    function scenery(D) {
      const W = D.W, H = D.H, L = 2.7, B = 2.5, R = 3.0, F = 3.5, gy = -.3, se = SEASON[seasonOf()];
      const ix0 = -L, ix1 = W + R, iz0 = -B, iz1 = H + F, icx = (ix0 + ix1) / 2, icz = (iz0 + iz1) / 2, iw = ix1 - ix0, id = iz1 - iz0;
      G.crowns = []; G.lawnBase = se.lawn; G.lawn = S(se.lawn, 'grass');
      // 草皮 + 土层 + 底下几块石头：一座小岛
      rb(icx, gy - .2, icz, iw, .4, id, G.lawn, .2, 3);
      rb(icx, gy - .82, icz, iw - .3, .95, id - .3, S('#a9805c', 'soil'), .34, 3);
      rb(icx, gy - 1.55, icz, iw - 1.6, .8, id - 1.6, S('#8a6648', 'soil'), .38, 3);
      for (let i = 0; i < 16; i++) { const t = noise(i + 70) * 2 * (iw + id), front = t < iw, x = front ? ix0 + t : ix1 - .22, z = front ? iz1 - .22 : iz0 + (t - iw) % id; rock(x, gy - .8 - noise(i + 3) * .5, z, .22 + noise(i + 11) * .26, S(['#9a9388', '#b3aca0', '#857f76'][i % 3], 'matte', { roughness: .95 }), i * 7); }
      // 房子的地基：一圈砖 + 一道混凝土收口
      rb(W / 2, gy + .14, H / 2, W + .34, .3, H + .34, S('#c9b39c', 'brick'), .012);
      rb(W / 2, -.008, H / 2, W + .4, .03, H + .4, S('#d9d4ca', 'matte', { roughness: .8 }), .01);
      flat(W / 2, gy + .012, H / 2, W + 1.9, H + 1.9, P.shadowMat('box', .3));

      // 门：最靠近的那条边上开一道口，外面两级台阶 + 一条踏脚石小路通到院门
      const door = (D.spots && D.spots.door) || { x: W - 1, y: H - .5 }, onFront = H - door.y <= W - door.x;
      const stone = i => S(['#cfcabd', '#bfb9ac', '#d8d3c8', '#b1ab9f'][i % 4], 'stone', { u: 1.2 });
      let px = onFront ? door.x : W + .2, pz = onFront ? H + .2 : door.y;
      if (onFront) { rb(door.x, gy + .1, H + .42, 1.5, .2, .5, stone(0), .03, 2); rb(door.x, gy + .04, H + .86, 1.8, .1, .46, stone(2), .03, 2); pz = H + 1.2; }
      else { rb(W + .42, gy + .1, door.y, .5, .2, 1.5, stone(0), .03, 2); rb(W + .86, gy + .04, door.y, .46, .1, 1.8, stone(2), .03, 2); px = W + 1.2; }
      const gate = { x: onFront ? Math.min(ix1 - 1.6, Math.max(ix0 + 1.6, door.x - 1.6)) : ix1 - .55, z: onFront ? iz1 - .55 : Math.min(iz1 - 1.6, Math.max(iz0 + 1.6, door.y + 1.6)) };
      const steps = 6;
      for (let i = 0; i < steps; i++) { const t = (i + .5) / steps, bend = Math.sin(t * Math.PI) * .5, x = px + (gate.x - px) * t + (onFront ? bend : 0), z = pz + (gate.z - pz) * t + (onFront ? 0 : bend); put('cy:9:1', () => new T.CylinderGeometry(1, 1, 1, 9), stone(i), x, gy + .025, z, .3 + noise(i + 4) * .08, .05, .24 + noise(i + 8) * .07, noise(i) * 3); }

      // 篱笆：沿着岛的前沿和右沿，院门留空，门边一只信箱一盏灯
      const nearGate = (x, z) => Math.hypot(x - gate.x, z - gate.z) < .62;
      fence(ix0 + .55, iz1 - .55, ix1 - .55, iz1 - .55, gy, nearGate); fence(ix1 - .55, iz1 - .55, ix1 - .55, iz0 + 1.2, gy, nearGate); fence(ix0 + .55, iz1 - .55, ix0 + .55, H + .9, gy, nearGate);
      const iron = S('#3a3f44', 'iron'), gx = gate.x + (onFront ? .95 : -.5), gz = gate.z + (onFront ? -.45 : .95);
      cylb(gx, gy, gz, .028, 1.05, iron, null, 10); rb(gx, gy + 1.17, gz, .24, .2, .34, S('#d9594a', 'paint'), .06, 2, onFront ? 0 : Math.PI / 2); rb(gx + (onFront ? 0 : .125), gy + 1.17, gz + (onFront ? .175 : 0), onFront ? .16 : .01, .02, onFront ? .01 : .16, S('#2c2f33', 'matte'));
      const lx = gate.x + (onFront ? -1.0 : -.5), lz = gate.z + (onFront ? -.5 : -1.0);
      cylb(lx, gy, lz, .09, .06, iron, .06, 12); cylb(lx, gy + .06, lz, .028, 1.75, iron, .022, 10); cylb(lx, gy + 1.81, lz, .11, .03, iron, null, 8);
      cylb(lx, gy + 1.84, lz, .085, .24, K.glow('lantern', { color: '#fff3d6', emissive: '#ffcf80', roughness: .4 }, .18, 2.6), .1, 8); put('cone8', () => new T.ConeGeometry(1, 1, 8), iron, lx, gy + 2.16, lz, .15, .14, .15); ball(lx, gy + 2.25, lz, .022, .022, .022, iron);
      K.lamp(lx, gy + 1.95, lz, '#ffcf8a', 16, 7);

      // 屋后一排树（越过墙头能看到树冠）、左前角一棵大树、右后角一棵
      const cr = se.crowns;
      for (let i = 0; i < 5; i++) tree(1.4 + i * (W - 2.2) / 4 + (noise(i + 5) - .5) * .8, -1.45 - noise(i + 9) * .4, 4.5 + noise(i + 2) * 1.1, 1.3 + noise(i + 7) * .35, cr[i % cr.length], i * 3.1 + 1, gy);
      for (let i = 0; i < 3; i++) tree(-1.5 - noise(i + 15) * .4, 1.5 + i * (H * .5) / 2.2, 4.3 + noise(i + 12) * 1.0, 1.25 + noise(i + 17) * .3, cr[(i + 1) % cr.length], i * 4.3 + 20, gy);
      tree(-1.35, H + 1.8, 4.6, 1.5, cr[0], 41, gy);
      tree(W + 1.65, -1.1, 4.4, 1.35, cr[cr.length - 1], 53, gy);
      for (let i = 0; i < 9; i++) bush(.4 + i * (W - .4) / 8.5, -.75, .48, se.bush, i * 2.3 + 3, gy);
      for (let i = 0; i < 6; i++) bush(-.8, .5 + i * H / 5.6, .46, se.bush, i * 1.9 + 40, gy);

      // 左前角大树底下：一张长椅、落叶
      K.ownerMatrix.makeRotationY(.5); K.ownerMatrix.setPosition(-.9, gy, H + 2.9);
      const bw = S('#b98a5e', 'wood'), bi = S('#3a3f44', 'iron');
      for (let i = 0; i < 4; i++) rb(0, .44, -.15 + i * .1, 1.4, .025, .085, bw, .008); for (let i = 0; i < 3; i++) rb(0, .62 + i * .11, -.24 - i * .012, 1.4, .085, .022, bw, .008, 1, 0, -.12);
      for (const sx of [-.6, .6]) { rb(sx, .22, 0, .04, .44, .4, bi, .01); rb(sx, .64, -.24, .04, .46, .04, bi, .01, 1, 0, -.12); rb(sx, .58, .02, .04, .03, .42, bi, .01); }
      K.ownerMatrix.identity();
      if (seasonOf() === 'autumn') for (let i = 0; i < 46; i++) { const a = noise(i + 200) * 6.283, rr = Math.sqrt(noise(i + 230)) * 2.2; put('flat', () => { const g = new T.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2); return g; }, P.leafMat('blade', ['#f0a03c', '#e2792e', '#f6c64a', '#d9542e'][i % 4]), -1.35 + Math.cos(a) * rr, gy + .014 + (i % 5) * .001, H + 1.8 + Math.sin(a) * rr, .1, 1, .2, a); }

      // 前院（离镜头最近，全是矮的，不挡屋里）：水池、花境、草丛
      const pcx = Math.max(2.2, Math.min(W - 6, (onFront ? door.x - 6.5 : W * .45))), pcz = H + 2.0;
      put('cy:28:1', () => new T.CylinderGeometry(1, 1, 1, 28), S('#3f6f78', 'matte'), pcx, gy - .02, pcz, 1.28, .08, .8);
      put('cy:28:1', () => new T.CylinderGeometry(1, 1, 1, 28), S('#8fc7d2', 'water', { u: 2, transparent: true, opacity: .8, ud: { noPick: true, noCast: true } }), pcx, gy + .03, pcz, 1.25, .012, .78);
      for (let i = 0; i < 22; i++) { const a = i / 22 * 6.283; rock(pcx + Math.cos(a) * 1.36, gy + .04, pcz + Math.sin(a) * .88, .11 + noise(i + 60) * .08, S(['#bdb7ab', '#a8a297', '#cfc9bd'][i % 3], 'matte', { roughness: .9 }), i * 3 + 9); }
      for (let i = 0; i < 6; i++) { const a = noise(i + 33) * 6.283, rr = .25 + noise(i + 37) * .6, x = pcx + Math.cos(a) * rr * 1.1, z = pcz + Math.sin(a) * rr * .62; put('cy:14:1', () => new T.CylinderGeometry(1, 1, 1, 14), S(i % 2 ? '#6fae62' : '#7fba6c', 'matte'), x, gy + .04, z, .1 + noise(i + 39) * .06, .008, .1 + noise(i + 39) * .06); if (i % 3 === 0) { for (let k = 0; k < 8; k++) leaf('petal', x, gy + .05, z, .09, .05, k / 8 * 6.283, .55 + (k % 2) * .3, 0, '#f7b6c9'); bud(x, gy + .09, z, .018, S('#ffd35a', 'matte')); } }
      for (let i = 0; i < 2; i++) { const fx = pcx + (i ? .45 : -.3), fz = pcz + (i ? -.18 : .2); ball(fx, gy + .035, fz, .09, .02, .03, S(i ? '#f28b3c' : '#f4f1ea', 'ceramic'), i * 1.3 + .4); ball(fx - .07, gy + .035, fz + .03, .035, .016, .03, S('#f28b3c', 'ceramic'), i + .9); }
      for (let i = 0; i < 5; i++) leaf('blade', pcx - 1.25 + noise(i + 3) * .2, gy + .02, pcz - .3 + i * .08, .55 + noise(i) * .3, .05, 1.2 + i * .3, 1.25, 0);
      // 花境：贴着地基一条，矮灌木和花交替
      const skipDoor = x => onFront && Math.abs(x - door.x) < 1.1;
      for (let x = .5; x < W; x += .92) { if (skipDoor(x)) continue; const k = Math.round(x * 3); if (k % 3 === 0) bush(x, H + .5, .26, se.bush, k * 1.3, gy); else flowerPatch(x, H + .5, 9, .3, se.flowers, k * 2.7, gy, .26); }
      for (let z = .6; z < H; z += .95) { if (!onFront && Math.abs(z - door.y) < 1.1) continue; const k = Math.round(z * 3) + 50; if (k % 3 === 0) bush(W + .5, z, .26, se.bush, k * 1.3, gy); else flowerPatch(W + .5, z, 9, .3, se.flowers, k * 2.7, gy, .26); }
      for (let i = 0; i < 70; i++) { const x = ix0 + .7 + noise(i + 300) * (iw - 1.4), z = iz0 + .7 + noise(i + 340) * (id - 1.4); if (x > -.6 && x < W + .6 && z > -.6 && z < H + .6) continue; if (Math.hypot(x - pcx, (z - pcz) * 1.5) < 1.7) continue; if (i % 4 === 0) flowerPatch(x, z, 4, .16, se.flowers, i * 5.1, gy, .16); else tuft(x, z, i * 2.3, gy); }
      // 右边：两只菜箱、一把洒水壶、靠着篱笆的自行车
      const bx = W + 1.75, wood = S('#b08a62', 'wood');
      for (let j = 0; j < 2; j++) { const bz = (onFront ? H * .3 : H * .2) + j * 2.3; rb(bx, gy + .14, bz, 1.2, .28, 1.7, wood, .015); rb(bx, gy + .27, bz, 1.08, .03, 1.58, S('#6b4f3a', 'soil')); for (let i = 0; i < 4; i++) for (let k = 0; k < 6; k++) { const vx = bx - .39 + i * .26, vz = bz - .62 + k * .25; if (j === 0) { for (let q = 0; q < 3; q++) leaf('round', vx, gy + .29, vz, .14, .1, q * 2.1 + i + k, .65, 0, '#bfe6a0'); } else if ((i + k) % 2) { rod([vx, gy + .28, vz], [vx, gy + .62, vz], .006, S('#5f8f4f', 'matte')); bud(vx + .03, gy + .48, vz, .035, S(k % 3 ? '#e8503a' : '#8fbf5a', 'ceramic')); leaf('blade', vx, gy + .4, vz, .16, .07, i + k, .3, 0); } } }
      const can = S('#7fb0c9', 'paint'); cylb(bx - .95, gy, H * .3 + 1.1, .11, .2, can, .1, 14); rod([bx - .86, gy + .1, H * .3 + 1.1], [bx - .66, gy + .24, H * .3 + 1.1], .016, can); torus(bx - .95, gy + .2, H * .3 + 1.1, .09, .012, can, Math.PI / 2, 0, 0, Math.PI);
      bicycle(ix1 - .92, onFront ? H * .72 : H * .86, Math.PI / 2 + .12, gy);
      // 岛外飘着两三朵云
      cloudPuff(ix0 - 1.4, -1.5, iz1 - 1.2, 1.1, 5); cloudPuff(ix1 + .6, -2.0, iz0 + 2.5, 1.3, 23); cloudPuff(icx - 2, -2.4, iz1 + 2.2, .9, 47);
      return { gy: gy, door: door, onFront: onFront };
    }

    // ══ 地板 ═══════════════════════════════════════════════════
    function floors(D) {
      for (const r of D.rooms) {
        const type = r.tile === 'wood' ? 'planks' : r.tile === 'deck' ? 'deck' : r.tile === 'check' ? 'check' : 'tile';
        rb(r.x + r.w / 2, FY / 2, r.y + r.d / 2, r.w, FY, r.d, M(r.floor || '#d9b68c', type), 0);
      }
    }

    // ══ 墙 ═════════════════════════════════════════════════════
    // 墙纸：很淡的小碎花，颜色跟着墙色走
    function wallpaper(base) {
      return pic('wallpaper:' + base, 256, 256, (g, W, H) => {
        g.fillStyle = base; g.fillRect(0, 0, W, H);
        const a = shade(base, -.1), b = shade(base, .5), c = shade(base, -.2);
        for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const x = i * 64 + (j % 2) * 32 + 16, y = j * 64 + 20; g.strokeStyle = a; g.lineWidth = 1.6; g.beginPath(); g.moveTo(x, y + 18); g.quadraticCurveTo(x - 4, y + 8, x, y); g.stroke(); g.fillStyle = b; for (let k = 0; k < 5; k++) { const an = k / 5 * 6.283; g.beginPath(); g.ellipse(x + Math.cos(an) * 5, y + Math.sin(an) * 5, 4, 2.6, an, 0, 7); g.fill(); } g.fillStyle = c; g.beginPath(); g.arc(x, y, 2, 0, 7); g.fill(); g.fillStyle = a; g.beginPath(); g.ellipse(x + 6, y + 12, 5, 2.2, .6, 0, 7); g.fill(); }
      }, { repeat: [1.6, 1.6], rough: .96 });
    }
    // 一段后墙朝屋里那一面的装修。wall：'y0'（沿 x）或 'x0'（沿 z）；a..b 是沿墙的范围；room 决定做法
    function finish(wall, a, b, room, D, cutName) {
      const len = b - a, mid = (a + b) / 2, yaw = wall === 'x0' ? Math.PI / 2 : 0, o = cutName ? { name: cutName } : {};
      const at = (off, y, w, h, t, m, r) => wall === 'x0' ? rb(off + t / 2, y, mid, w, h, t, m, r, 1, yaw) : rb(mid, y, off + t / 2, w, h, t, m, r);
      const id = room && room.id, wc = D.wallColor || '#f4eee5', trim = M(TRIM, 'paint', o);
      if (id === 'bath') {
        at(0, 1.16 + FY, len, 2.3, .012, M('#e9f3f4', 'subway', o), .002); at(0, 2.33 + FY, len, .05, .026, M('#cfe2e6', 'ceramic', o), .01);
      } else if (id === 'kitchen') {
        at(0, 1.34, len, .9, .012, M('#fbfaf6', 'subway', o), .002); at(0, .055 + FY, len, .11, .018, trim, .006);
      } else if (id === 'room') {
        at(0, 2.1, len, WH - 1.08, .004, Object.assign(wallpaper(shade(wc, .12)), {}), 0);
        at(0, .56, len, .92, .012, trim, .003); at(0, 1.04, len, .055, .034, trim, .014); at(0, .07 + FY, len, .14, .022, trim, .008);
        const n = Math.max(1, Math.round(len / .66)), pw = len / n;
        for (let i = 0; i < n; i++) { const c = a + (i + .5) * pw; if (wall === 'x0') rb(.015, .58, c, pw - .14, .7, .01, trim, .004, 1, yaw); else rb(c, .58, .015, pw - .14, .7, .01, trim, .004); }
      } else {
        at(0, .06 + FY, len, .12, .018, trim, .006);
      }
      if (!cutName) at(0, WH - .05, len, .09, .03, trim, .012);
    }
    function walls(D) {
      const W = D.W, H = D.H, wc = D.wallColor || '#f4eee5', plaster = M(wc, 'plaster'), trim = M(TRIM, 'paint'), th = .16;
      // 右后墙（沿 x）
      rb(W / 2 - th / 2, WH / 2, -th / 2, W + th, WH, th, plaster, .004); rb(W / 2 - th / 2, WH + .018, -th / 2, W + th + .05, .036, th + .05, trim, .01);
      for (const r of D.rooms) if (r.y < .01) { finish('y0', r.x, r.x + r.w, r, D); wallShade(r.x + r.w / 2, .22, r.w, .44, 0, .34); }
      // 左后墙（沿 z）：后排那间一定有；前排靠左的如果是阳台就换成栏杆
      const leftRooms = D.rooms.filter(r => r.x < .01).sort((p, q) => p.y - q.y);
      let z1 = 0; for (const r of leftRooms) if (r.id !== 'balcony') z1 = Math.max(z1, r.y + r.d);
      if (z1 > 0) { rb(-th / 2, WH / 2, z1 / 2, th, WH, z1, plaster, .004); rb(-th / 2, WH + .018, z1 / 2, th + .05, .036, z1 + .03, trim, .01); }
      for (const r of leftRooms) if (r.id !== 'balcony') { finish('x0', r.y, r.y + r.d, r, D); wallShade(.22, r.y + r.d / 2, r.d, .44, Math.PI / 2, .34); }
      // 墙角的一条暗
      flat(.3, .0255, .3, .6, .6, P.shadowMat('blob', .22));
    }

    // 隔墙：俯视时压到 42% 高（材质名 cut），门楣只在走进去 / 拍照时出现（cuthide）
    function partitions(D) {
      const wc = D.wallColor || '#f4eee5', th = .12, cut = M(wc, 'plaster', { name: 'cut' }), hide = M(wc, 'plaster', { name: 'cuthide' }), trim = M(TRIM, 'paint', { name: 'cut' }), trimHide = M(TRIM, 'paint', { name: 'cuthide' });
      const iron = M('#34393d', 'iron', { name: 'cut' }), glass = M('#cfe6ea', 'ceramic', { name: 'cut', transparent: true, opacity: .26, roughness: .05, depthWrite: false, ud: { noCast: true } }), sill = M('#b79a78', 'wood');
      for (const p of D.partitions || []) {
        const X = p.ax === 'x';
        const seg = (a, b, y0, h, m, t, r) => { const len = b - a; if (len <= .01) return; if (X) rb(p.at, y0 + h / 2, (a + b) / 2, t || th, h, len, m, r == null ? .004 : r); else rb((a + b) / 2, y0 + h / 2, p.at, len, h, t || th, m, r == null ? .004 : r); };
        const sideRoom = s => { const m0 = (p.from + p.to) / 2; return X ? roomAt(D, p.at + s * .3, m0) : roomAt(D, m0, p.at + s * .3); };
        const segs = p.gap ? [[p.from, p.gap[0]], [p.gap[1], p.to]] : [[p.from, p.to]];
        for (const [a, b] of segs) {
          if (b - a <= .01) continue;
          if (p.glass) {
            seg(a, b, 0, .1, iron, .07); seg(a, b, WH - .08, .08, iron, .07); seg(a, b, .1, WH - .18, glass, .014, 0);
            const n = Math.max(1, Math.round((b - a) / .95)); for (let i = 0; i <= n; i++) { const u = a + (b - a) * i / n; seg(u - .022, u + .022, 0, WH, iron, .06); } seg(a, b, 1.05, .035, iron, .05);
          } else {
            seg(a, b, 0, WH, cut); seg(a, b, WH, .03, trim, th + .04, .008);
            for (const s of [-1, 1]) { const rm = sideRoom(s), off = s * (th / 2 + .006), mid = (a + b) / 2, len = b - a;
              if (rm && rm.id === 'bath') { const tm = M('#e9f3f4', 'subway', { name: 'cut' }); if (X) rb(p.at + off, 1.16, mid, .012, 2.3, len, tm, .002); else rb(mid, 1.16, p.at + off, len, 2.3, .012, tm, .002); }
              else if (rm && rm.id !== 'balcony') { if (X) rb(p.at + s * (th / 2 + .008), .07 + FY, mid, .016, .12, len, trim, .006); else rb(mid, .07 + FY, p.at + s * (th / 2 + .008), len, .12, .016, trim, .006); }
              if (X) wallShade(p.at + s * (th / 2 + .2), mid, len, .4, s > 0 ? Math.PI / 2 : -Math.PI / 2, .26); else wallShade(mid, p.at + s * (th / 2 + .2), len, .4, s > 0 ? 0 : Math.PI, .26);
            }
          }
        }
        if (p.gap) {
          const [g0, g1] = p.gap;
          if (p.glass) { for (const u of [g0, g1]) seg(u - .03, u + .03, 0, WH, iron, .08); seg(g0, g1, 2.12, .06, M('#34393d', 'iron', { name: 'cuthide' }), .08); }
          else { for (const u of [g0, g1]) seg(u - .035, u + .035, 0, 2.1, trim, th + .05, .012); seg(g0, g1, 2.1, WH - 2.1, hide); seg(g0 - .035, g1 + .035, 2.06, .08, trimHide, th + .05, .012); }
          seg(g0, g1, FY - .004, .012, sill, th + .03, .004);
        }
      }
    }

    // 屋子朝镜头的两条边：一道矮收边，门口留空立门套；阳台靠外的边装玻璃栏杆 + 花箱 + 串灯
    function perimeter(D, sc) {
      const W = D.W, H = D.H, wc = D.wallColor || '#f4eee5', curb = M(shade(wc, -.04), 'plaster'), cap = M(TRIM, 'paint'), iron = M('#34393d', 'iron'), wood = M('#b98a5e', 'wood'), glass = clear('#d8ecef', .22);
      const se = SEASON[seasonOf()], door = sc.door;
      const edge = (x0, z0, x1, z1) => {
        // 这条边按房间切开：阳台段做栏杆，其余做矮边
        const X = Math.abs(x1 - x0) < .01, len = X ? z1 - z0 : x1 - x0, cuts = [0, len];
        for (const r of D.rooms) { const lo = (X ? r.y : r.x) - (X ? z0 : x0), hi = lo + (X ? r.d : r.w); if (lo > .01 && lo < len - .01) cuts.push(lo); if (hi > .01 && hi < len - .01) cuts.push(hi); }
        cuts.sort((p, q) => p - q);
        for (let i = 0; i < cuts.length - 1; i++) {
          const a = cuts[i], b = cuts[i + 1]; if (b - a < .05) continue; const m0 = (a + b) / 2, wx = X ? x0 : x0 + m0, wz = X ? z0 + m0 : z0, inx = X ? (x0 > W / 2 ? -.3 : .3) : 0, inz = X ? 0 : (z0 > H / 2 ? -.3 : .3), rm = roomAt(D, wx + inx, wz + inz);
          const P1 = t => X ? [x0, z0 + t] : [x0 + t, z0];
          if (rm && rm.id === 'balcony') {
            const n = Math.max(1, Math.round((b - a) / 1.15));
            for (let k = 0; k <= n; k++) { const [px, pz] = P1(a + (b - a) * k / n); rbb(px, 0, pz, .045, 1.08, .045, iron, .008); }
            const [mx, mz] = P1(m0), l = b - a;
            rb(mx, 1.1, mz, X ? .09 : l + .05, .04, X ? l + .05 : .09, wood, .014); rb(mx, .1, mz, X ? .03 : l, .03, X ? l : .03, iron, .006); rb(mx, .58, mz, X ? .012 : l - .05, .88, X ? l - .05 : .012, glass, 0);
            // 挂在栏杆外侧的花箱
            for (let k = 0; k < n; k++) { if (k % 2) continue; const [bx, bz] = P1(a + (b - a) * (k + .5) / n), ox = X ? (x0 > W / 2 ? .14 : -.14) : 0, oz = X ? 0 : (z0 > H / 2 ? .14 : -.14);
              rb(bx + ox, .92, bz + oz, X ? .2 : .82, .18, X ? .82 : .2, M('#c98f6a', 'paint'), .02, 2); rb(bx + ox, 1.0, bz + oz, X ? .16 : .78, .03, X ? .78 : .16, M('#5f4636', 'soil'));
              for (let q = 0; q < 9; q++) { const t = (q + .5) / 9 - .5, fx = bx + ox + (X ? 0 : t * .72), fz = bz + oz + (X ? t * .72 : 0); P.bud(fx + (noise(q + k) - .5) * .06, 1.1 + noise(q * 3 + k) * .07, fz + (noise(q + 5) - .5) * .06, .04, M(se.flowers[(q + k) % se.flowers.length], 'matte', { roughness: .7 })); leaf('pothos', fx, 1.02, fz, .16, .1, q * 1.7 + k, -.4 + noise(q) * .9, 0); } }
            // 扶手下一串暖色小灯
            const bulb = K.glow('rail-bulb', { color: '#fff1cf', emissive: '#ffc874', roughness: .4 }, .3, 3.2);
            for (let t = a + .15; t < b - .1; t += .26) { const [bx, bz] = P1(t), sag = Math.abs(Math.sin((t - a) * 2.6)) * .06; ball(bx, 1.02 - sag, bz, .022, .028, .022, bulb); }
            const [qx, qz] = P1(m0); K.lamp(qx + inx * 2, 1.0, qz + inz * 2, '#ffc87a', 5, 4.5);
          } else {
            const isDoorEdge = sc.onFront ? !X : X, dpos = sc.onFront ? door.x - x0 : door.y - z0;
            const run = (s0, s1) => { if (s1 - s0 < .04) return; const [mx, mz] = P1((s0 + s1) / 2), l = s1 - s0; rb(mx, .08, mz, X ? .1 : l, .16, X ? l : .1, curb, .01); rb(mx, .17, mz, X ? .13 : l + .02, .024, X ? l + .02 : .13, cap, .008); };
            if (isDoorEdge && dpos > a + .3 && dpos < b - .3) {
              run(a, dpos - .52); run(dpos + .52, b);
              const post = M(TRIM, 'paint', { name: 'cut' }), head = M(TRIM, 'paint', { name: 'cuthide' });
              for (const s of [-.5, .5]) { const [px, pz] = P1(dpos + s); rbb(px, 0, pz, X ? .13 : .06, 2.1, X ? .06 : .13, post, .012); }
              const [hx, hz] = P1(dpos); rb(hx, 2.13, hz, X ? .13 : 1.1, .07, X ? 1.1 : .13, head, .012); rb(hx, FY + .004, hz, X ? .16 : .98, .02, X ? .98 : .16, M('#9a7a5a', 'wood'), .006);
            } else run(a, b);
          }
        }
      };
      edge(0, H, W, H); edge(W, 0, W, H);
      const lb = D.rooms.filter(r => r.id === 'balcony' && r.x < .01)[0]; if (lb) edge(0, lb.y, 0, lb.y + lb.d);
    }

    // 店铺的店外环境（interior-kit-shops.js）也用这几样
    Object.assign(P, { tree, bush, flowerPatch, tuft, fence, bicycle, cloudPuff, S, G, SEASON, seasonOf, wallpaper, TRIM, WH });

    kit.shell = function (D) {
      const W = D.W, H = D.H;
      K.setView({ x0: -2.5, x1: W + 2.8, z0: -2.3, z1: H + 3.3, y0: -1.2, y1: 3.5 });
      K.home = { leftWall: D.rooms.filter(r => r.x < .01 && r.id !== 'balcony').reduce((m, r) => Math.max(m, r.y + r.d), 0) };
      const sc = scenery(D);
      floors(D); walls(D); partitions(D); perimeter(D, sc);
      for (const item of D.wallItems || []) {
        const fn = kit.wall[item.kind]; if (!fn) continue;
        const mid = (item.a + item.b) / 2, w = item.b - item.a, z1 = item.z1 || 40, z2 = item.z2 || (z1 + 28), y = (z1 + z2) / 72, h = Math.max(.18, (z2 - z1) / 36), x0 = item.wall === 'x0';
        K.owner = '@wall:' + item.id; K.ownerMatrix.makeRotationY(x0 ? Math.PI / 2 : 0); K.ownerMatrix.setPosition(x0 ? 0 : mid, 0, x0 ? mid : 0);
        try { fn(item, w, y, h, D); } catch (e) { console.warn('[墙上的东西]', item.kind, e); }
      }
      K.owner = null; K.ownerMatrix.identity();
    };
  });
})();
