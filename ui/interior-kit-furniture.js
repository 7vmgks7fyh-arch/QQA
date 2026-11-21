// 精细版的家 · 家具（2026-11-11）。每件家具的坐标系：原点在占地中心的地面上，x 是宽、z 是进深，背面朝 −z（靠墙那边）。
// 尺寸 w/d 已经按朝向换算好（interior-kit-core.js 的 kit.place），h 是数据里的高度（米）。
(function () {
  'use strict';
  (window.__InteriorKitParts = window.__InteriorKitParts || []).push(function (K, kit) {
    const T = K.T, P = kit.P, F = kit.furniture, noise = K.noise;
    const { rb, rbb, cyl, cylb, cylH, ball, dome, rod, lathe, tube, torus, pillow, cushion, flat, card, frustum, M, clear, pic, leaf, contact, shade, put, bud, artMat } = P;
    const FY = P.FY;
    const home = () => { const D = K.current; return !!(D && D.rooms && D.rooms.length > 1); };
    const brass = () => M('#c9a35a', 'brass'), chrome = () => M('#dfe3e6', 'chrome'), steel = () => M('#cfd3d6', 'metal'), iron = () => M('#34393d', 'iron'), white = () => M('#f8f7f3', 'ceramic');
    const BOOKS = ['#b5544a', '#d9a441', '#5f7f6a', '#4f6d8f', '#c9b79a', '#efe7d6', '#3f4a55', '#a0623f', '#8a6fa0', '#d98c7a', '#7fa8a0', '#e9d9a8'];
    function woodOf(def) { const D = K.current, f = (D.furniture || []).filter(f => f.id === 'desk' || f.id === 'nights')[0]; return (f && f.color) || def || (home() ? '#c9a47c' : K.palette.wood); }
    function accentOf() { const D = K.current, w = (D.wallItems || []).filter(w => w.id === 'win-room')[0]; return (w && w.curtain) || (home() ? '#f2c4c0' : K.palette.accent); }
    const seedOf = f => { let s = 0; const id = String(f.id || f.kind); for (let i = 0; i < id.length; i++) s = s * 31 + id.charCodeAt(i) & 0xffff; return s % 997; };

    // ── 小物件 ─────────────────────────────────────────────────
    function legs4(w, d, top, m, r, inset, splay) { for (const sx of [-1, 1]) for (const sz of [-1, 1]) rod([sx * (w / 2 - inset), top, sz * (d / 2 - inset)], [sx * (w / 2 - inset + (splay || 0)), FY, sz * (d / 2 - inset + (splay || 0))], r, m, r * .68); }
    // 一排立着的书（书脊朝 +z），偶尔歪一本、横摞一小叠
    function bookRow(x0, x1, y, z, depth, maxH, seed) {
      let x = x0, i = 0;
      while (x < x1 - .035 && i < 60) {
        const bw = .022 + noise(seed + i * 3.1) * .03, bh = maxH * (.6 + noise(seed + i * 1.7) * .38), c = BOOKS[Math.floor(noise(seed + i * 5.3) * BOOKS.length)], bd = depth * (.74 + noise(seed + i) * .2);
        if (noise(seed + i * 7.7) > .9 && x + .19 < x1) { for (let k = 0; k < 3; k++) rb(x + .09, y + .016 + k * .031, z + depth * .5 - .1, .16, .029, .19, M(BOOKS[(i + k * 3) % BOOKS.length], 'paper'), 0); x += .19; i++; continue; }
        const lean = noise(seed + i * 9.1) > .93 ? .2 : 0, cx = x + bw / 2 + lean * bh * .5;
        rb(cx, y + bh / 2, z + depth * .5 - bd / 2 - .012, bw, bh, bd, M(c, 'paper'), 0, 1, 0, 0, -lean);
        if (bw > .03) rb(cx + lean * bh * .22, y + bh * .74, z + depth * .5 - .0115, bw * .66, .014, .002, M(i % 3 ? '#f3ead6' : '#d9b860', 'paper'), 0, 1, 0, 0, -lean);
        x += bw + .0035 + lean * bh * .9; i++;
      }
    }
    function book(x, y, z, w, d, c, yaw, t) { rb(x, y + (t || .03) / 2, z, w, t || .03, d, M(c, 'paper'), .004, 1, yaw); rb(x, y + (t || .03) / 2, z, w - .008, (t || .03) - .008, d + .002, M('#fbf7ec', 'paper'), 0, 1, yaw); }
    function mug(x, y, z, c, s) { const k = s || 1; lathe([[.0001, 0], [.03, 0], [.036, .012], [.038, .08], [.036, .082], [.033, .08], [.031, .014], [.0001, .012]], x, y, z, k, k, M(c || '#f6f1e6', 'ceramic'), 18); torus(x + .045 * k, y + .044 * k, z, .022 * k, .006 * k, M(c || '#f6f1e6', 'ceramic')); cylb(x, y + .066 * k, z, .031 * k, .002, M('#6b4a32', 'ceramic'), null, 14); }
    function vase(x, y, z, s, c, flowers, seed) {
      lathe([[.0001, 0], [.045, 0], [.07, .06], [.062, .15], [.03, .21], [.034, .25], [.028, .25], [.022, .21], [.0001, .2]], x, y, z, s, s, M(c || '#e9e2d4', 'ceramic'), 22);
      if (!flowers) return; const stem = M('#6b9a58', 'matte');
      for (let i = 0; i < 7; i++) { const a = i * 2.4 + (seed || 0), l = (.26 + noise(i + (seed || 0)) * .16) * s, tx = x + Math.cos(a) * l * .42, tz = z + Math.sin(a) * l * .42, ty = y + .24 * s + l; rod([x, y + .2 * s, z], [tx, ty, tz], .004 * s, stem); bud(tx, ty, tz, .034 * s, M(flowers[i % flowers.length], 'matte', { roughness: .7 }), .028 * s); if (i % 2) leaf('blade', x, y + .24 * s, z, l * .7, .05 * s, a + 1, 1.1, 0); }
    }
    function potted(x, y, z, s, kind, potC) {
      lathe([[.0001, 0], [.05, 0], [.068, .09], [.072, .1], [.06, .1], [.0001, .092]], x, y, z, s, s, M(potC || '#e9dfd0', 'ceramic'), 20);
      if (kind === 'succulent') for (let i = 0; i < 12; i++) leaf('round', x, y + .095 * s, z, (.05 + (i % 3) * .014) * s, .04 * s, i * 2.4, .25 + (i % 4) * .28, 0, i % 2 ? '#d9f0d2' : '#ffffff');
      else if (kind === 'fern') for (let i = 0; i < 9; i++) leaf('frond', x, y + .09 * s, z, (.2 + noise(i) * .08) * s, .08 * s, i * .7, .5 + noise(i + 3) * .7, 0);
      else for (let i = 0; i < 8; i++) leaf('pothos', x, y + .09 * s, z, (.1 + noise(i) * .05) * s, .08 * s, i * .8, .2 + noise(i + 3) * .9, 0);
    }
    function photoFrame(x, y, z, w, h, yaw, art) { rb(x, y + h / 2, z, w, h, .016, M('#d9c7a8', 'wood'), .006, 1, yaw, -.14); card(x + Math.sin(yaw || 0) * .0095, y + h / 2, z + Math.cos(yaw || 0) * .0095, w * .8, h * .8, artMat(art || 'hills'), yaw, -.14); }
    function basket(x, y, z, r, h, c) { lathe([[.0001, 0], [.8, 0], [1, .5], [1.02, 1], [.94, 1], [.92, .5], [.74, .06], [.0001, .06]], x, y, z, r, h, M(c || '#c9a56f', 'rattan', { u: 6, side: T.DoubleSide }), 20); torus(x, y + h, z, r, r * .05, M('#b98f5a', 'matte'), 0, Math.PI / 2); }
    function candle(x, y, z) { cylb(x, y, z, .03, .06, M('#e9dfd0', 'ceramic'), null, 14); cylb(x, y + .052, z, .025, .01, M('#fff4dc', 'matte'), null, 12); ball(x, y + .075, z, .006, .012, .006, K.glow('flame', { color: '#fff0c0', emissive: '#ffb648' }, .3, 3.2)); }
    function whalePlush(x, y, z, yaw) {
      const blue = M('#7fb2e0', 'velvet'), belly = M('#f6f9fb', 'velvet'), c = Math.cos(yaw || 0), s = Math.sin(yaw || 0), at = (u, v, w2) => [x + u * c + w2 * s, y + v, z - u * s + w2 * c];
      let p = at(0, .1, 0); ball(p[0], p[1], p[2], .17, .11, .12, blue, yaw); p = at(-.01, .075, 0); ball(p[0], p[1], p[2], .15, .085, .105, belly, yaw);
      p = at(.2, .13, 0); ball(p[0], p[1], p[2], .07, .04, .05, blue, yaw, 0, .5); for (const k of [-1, 1]) { p = at(.27, .17, k * .06); ball(p[0], p[1], p[2], .05, .018, .045, blue, (yaw || 0) + k * .6); p = at(-.03, .06, k * .12); ball(p[0], p[1], p[2], .05, .016, .035, blue, (yaw || 0) + k * .5); p = at(-.11, .13, k * .085); ball(p[0], p[1], p[2], .012, .012, .012, M('#1d2733', 'ceramic')); p = at(-.14, .1, k * .07); ball(p[0], p[1], p[2], .016, .01, .012, M('#f6b9c6', 'velvet')); }
    }
    function shadeMat(c) { return K.glow('shade:' + c, { color: c, emissive: '#ffc470', roughness: .92, side: T.DoubleSide }, .2, 1.7); }
    function bulb() { return K.glow('bulb', { color: '#fff6e0', emissive: '#ffdca0' }, .5, 4); }
    // 台灯：陶瓷灯座 + 黄铜灯颈 + 布灯罩
    function tableLamp(x, y, z, s, c) { lathe([[.0001, 0], [.05, 0], [.055, .012], [.03, .03], [.045, .09], [.04, .15], [.014, .19], [.0001, .19]], x, y, z, s, s, M(c || '#e6ddcf', 'ceramic'), 22); cylb(x, y + .19 * s, z, .006 * s, .09 * s, brass(), null, 8); lathe([[.115, 0], [.075, .15]], x, y + .23 * s, z, s, s, shadeMat('#f6ead2'), 24); ball(x, y + .3 * s, z, .028 * s, .034 * s, .028 * s, bulb()); }

    // ══ 卧室 ═══════════════════════════════════════════════════
    F.bed = function (f, w, d) {
      const wood = M(woodOf('#c9a47c'), 'wood'), acc = accentOf(), duvet = M(acc, 'linen'), wh = M('#fffdf8', 'linen'), sheet = M(f.color || '#f6f2ec', 'linen');
      contact(0, 0, w, d, .42);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) cylb(sx * (w / 2 - .07), FY, sz * (d / 2 - .07), .026, .14, wood, .036, 12);
      rb(0, .25, 0, w, .2, d, wood, .022, 2);
      rb(0, .64, -d / 2 + .04, w + .05, 1.0, .075, wood, .035, 2); for (let i = 0; i < 3; i++) pillow((i - 1) * w * .31, .8, -d / 2 + .085, w * .3, .07, .52, M(shade(acc, .4), 'fabric', { u: 4 }), 0, Math.PI / 2);
      rb(0, .31, d / 2 - .03, w + .03, .36, .05, wood, .022, 2);
      rb(0, .46, .02, w - .1, .22, d - .17, sheet, .07, 3);
      const z0 = -d * .13, z1 = d / 2 - .07;
      rb(0, .585, (z0 + z1) / 2, w + .03, .1, z1 - z0, duvet, .05, 3); for (const s of [-1, 1]) rb(s * (w / 2 + .004), .45, (z0 + z1) / 2, .036, .3, z1 - z0 - .05, duvet, .018, 2);
      rb(0, .603, z0 + .12, w + .036, .1, .3, wh, .05, 3);
      for (const s of [-1, 1]) pillow(s * w * .235, .67, -d / 2 + .37, w * .41, .17, .47, wh, s * .05, .2);
      pillow(.02, .72, -d / 2 + .58, .38, .13, .38, M(shade(acc, -.14), 'knit', { u: 4 }), .45, .55);
      const knit = M('#f3e8d4', 'knit', { u: 7 }); rb(0, .648, d / 2 - .43, w + .07, .03, .48, knit, .014, 2); for (const s of [-1, 1]) rb(s * (w / 2 + .026), .49, d / 2 - .43, .03, .32, .48, knit, .014, 2);
      if (home() && (!K.current.variant || K.current.variant === 'deepseek')) whalePlush(w * .27, .64, d * .04, .9);
    };
    F.nightstand = function (f, w, d, h) {
      const c = f.color || woodOf(), wood = M(c, 'wood'), face = M(shade(c, .1), 'wood'); contact(0, 0, w, d, .36);
      legs4(w, d, .14, wood, .02, .05, .012); rb(0, .14 + (h - .14) / 2, 0, w, h - .14, d, wood, .016, 2); rb(0, h + .012, 0, w + .03, .024, d + .03, wood, .01, 2);
      const dh = (h - .2) / 2; for (let i = 0; i < 2; i++) { const y = .17 + dh / 2 + i * dh; rb(0, y, d / 2 + .003, w - .06, dh - .025, .014, face, .006); ball(0, y, d / 2 + .02, .014, .014, .012, brass()); }
      tableLamp(-w * .14, h + .024, -d * .08, 1); K.lamp(-w * .14, h + .34, -d * .08 + .05, '#ffc98a', 11, 5.5);
      book(w * .2, h + .024, d * .12, .15, .2, '#7fa8a0', .2, .022); book(w * .2, h + .046, d * .12, .14, .19, '#d98c7a', -.1, .02);
      cylb(w * .22, h + .024, -d * .22, .03, .05, M('#f2c66a', 'paint'), null, 16); cylH(w * .22, h + .049, -d * .22 + .0305, .024, .002, M('#fffdf6', 'paper'), 'z', 16);
    };
    function screenMat(key, draw) { const t = K.texx('scr:' + key, 512, 300, draw, { clamp: true }); return K.glow('scr:' + key, { map: t, emissiveMap: t, emissive: '#ffffff', color: '#30343a', roughness: .28 }, .8, 1.25); }
    F.desk = function (f, w, d, h) {
      const c = f.color || woodOf(), wood = M(c, 'wood'), face = M(shade(c, .1), 'wood'), H = Math.min(h, .78), blk = M('#24272b', 'plastic'); contact(0, 0, w, d, .36);
      rb(0, H, 0, w, .04, d, wood, .014, 2);
      for (const sz of [-1, 1]) rbb(-w / 2 + .07, FY, sz * (d / 2 - .08), .05, H - .04, .05, wood, .012); rb(-w / 2 + .07, .16, 0, .03, .04, d - .2, wood, .008);
      const pw = Math.min(.5, w * .26), px = w / 2 - pw / 2 - .03; rbb(px, .06, 0, pw, H - .08, d - .08, wood, .012); for (const sz of [-1, 1]) rbb(px, FY, sz * (d / 2 - .1), pw - .06, .05, .05, M(shade(c, -.3), 'wood'), .01);
      const dh = (H - .12) / 3; for (let i = 0; i < 3; i++) { const y = .085 + dh / 2 + i * dh; rb(px, y, d / 2 - .036, pw - .04, dh - .02, .014, face, .006); rb(px, y + dh * .22, d / 2 - .022, .12, .012, .018, brass(), .005); }
      rb(-.02 - pw / 2, H * .66, -d / 2 + .04, w - pw - .2, H * .4, .018, wood, .006);
      // 显示器：屏幕上是她画到一半的云
      const mx = -w * .1, mz = -d * .26, T0 = H + .02;
      rb(mx, T0 + .008, mz, .24, .014, .17, iron(), .006, 2); rb(mx, T0 + .12, mz - .02, .04, .22, .022, iron(), .008); rb(mx, T0 + .34, mz, .64, .38, .024, blk, .014, 2);
      card(mx, T0 + .345, mz + .0125, .61, .345, screenMat('desk', (g, W, H2) => { const s = g.createLinearGradient(0, 0, 0, H2); s.addColorStop(0, '#8fc4ea'); s.addColorStop(1, '#e9f3f8'); g.fillStyle = s; g.fillRect(0, 0, W, H2); g.fillStyle = '#ffffff'; for (const [x, y, r] of [[150, 150, 44], [200, 128, 58], [262, 150, 46], [330, 96, 30], [366, 88, 38], [402, 100, 28]]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); } g.fillRect(118, 150, 180, 40); g.fillStyle = 'rgba(40,48,60,.86)'; g.fillRect(0, 0, W, 22); g.fillRect(0, 22, 40, H2 - 22); g.fillStyle = '#f6c66a'; for (let i = 0; i < 6; i++) g.fillRect(10, 36 + i * 34, 20, 20); g.fillStyle = 'rgba(40,48,60,.7)'; g.fillRect(W - 96, 34, 84, 150); for (let i = 0; i < 5; i++) { g.fillStyle = ['#8fc4ea', '#ffffff', '#f6b9c6', '#f7d98a', '#b9dfb0'][i]; g.fillRect(W - 88, 42 + i * 28, 68, 20); } }));
      rb(mx + .02, T0 + .012, d * .1, .38, .016, .13, M('#f1efe9', 'plastic'), .006, 2); flat(mx + .02, T0 + .0205, d * .1, .36, .11, pic('keys', 256, 80, (g, W, H2) => { g.fillStyle = '#f1efe9'; g.fillRect(0, 0, W, H2); for (let j = 0; j < 4; j++) for (let i = 0; i < 14; i++) { g.fillStyle = (i + j * 3) % 11 === 0 ? '#f6b9c6' : '#fbfaf6'; g.beginPath(); g.roundRect(4 + i * 18 + j * 2, 4 + j * 19, 15, 15, 3); g.fill(); g.strokeStyle = 'rgba(0,0,0,.14)'; g.stroke(); } }, { rough: .5 }));
      rb(mx + .34, T0 + .003, d * .1, .22, .004, .19, M(shade(accentOf(), .3), 'fabric'), .002); ball(mx + .34, T0 + .018, d * .1, .03, .017, .05, M('#f7f6f2', 'plastic'));
      // 台灯
      const lx = -w * .4, lz = -d * .3; cylb(lx, T0, lz, .075, .016, iron(), .068, 20); rod([lx, T0, lz], [lx - .04, T0 + .3, lz], .008, iron()); rod([lx - .04, T0 + .3, lz], [lx + .14, T0 + .46, lz + .08], .008, iron()); lathe([[.02, .07], [.085, 0]], lx + .16, T0 + .4, lz + .1, 1, 1, M('#e7b65a', 'paint', { side: T.DoubleSide }), 20, 0, .5); ball(lx + .165, T0 + .415, lz + .11, .028, .028, .028, bulb()); K.lamp(lx + .2, T0 + .34, lz + .16, '#ffdcae', 8, 4.5);
      // 笔筒、数位板、马克杯、一摞书、小多肉、便利贴
      const cx = w * .08, cz = -d * .34; cylb(cx, T0, cz, .04, .1, M('#e9dfd0', 'ceramic'), null, 16); for (let i = 0; i < 6; i++) rod([cx + (noise(i) - .5) * .04, T0 + .02, cz + (noise(i + 4) - .5) * .04], [cx + (noise(i) - .5) * .09, T0 + .19 + noise(i + 8) * .05, cz + (noise(i + 4) - .5) * .09], .0045, M(['#e8503a', '#3f6fb5', '#f2c14e', '#3b3f44', '#5f9a6a', '#b98a5e'][i], 'paint'));
      rb(w * .16, T0 + .006, d * .16, .28, .01, .19, M('#30343a', 'plastic'), .012, 2); rb(w * .16, T0 + .012, d * .16, .22, .002, .14, M('#474c54', 'matte'), 0); rod([w * .3, T0 + .012, d * .08], [w * .34, T0 + .016, d * .28], .0045, M('#e9e7e2', 'plastic'));
      mug(w * .29, T0, -d * .12, '#f6b9c6');
      const sx = w / 2 - pw / 2 - .03; book(sx, T0, -d * .2, .22, .3, '#4f6d8f', .1); book(sx, T0 + .03, -d * .2, .2, .28, '#d9a441', -.08); book(sx, T0 + .06, -d * .2, .19, .26, '#efe7d6', .16, .024); potted(sx + .02, T0, d * .22, .9, 'succulent');
      for (let i = 0; i < 3; i++) rb(mx - .22 + i * .05, T0 + .5 - i * .01, mz + .014, .05, .05, .002, M(['#ffe27a', '#ffb3c8', '#a9dcff'][i], 'paper'), 0, 1, 0, 0, (i - 1) * .1);
    };
    F.stool = function (f, w, d, h) {
      const isHome = home(), c = f.color || (isHome ? '#f1e8d8' : K.palette.wood), wood = M(isHome ? woodOf('#c9a47c') : K.palette.wood, 'wood'), r = Math.min(w, d) * .44; contact(0, 0, w, d, .3, true);
      for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; rod([Math.cos(a) * r * .62, h - .05, Math.sin(a) * r * .62], [Math.cos(a) * r * .95, FY, Math.sin(a) * r * .95], .019, wood, .013); }
      torus(0, h * .42, 0, r * .74, .009, wood, 0, Math.PI / 2);
      if (isHome) lathe([[.0001, 0], [.9, 0], [1, .3], [1, .7], [.9, 1], [.0001, 1.04]], 0, h - .06, 0, r, .09, M(c, 'fabric', { u: 4 }), 26); else { cylb(0, h - .035, 0, r, .035, wood, null, 26); }
      cylb(0, h - .075, 0, r * .9, .02, wood, null, 22);
    };

    // ══ 柜子 / 书架 ═════════════════════════════════════════════
    function bay(x0, x1, y, hgt, z, dep, seed, goods) {
      const k = noise(seed), mid = (x0 + x1) / 2, wd = x1 - x0;
      if (goods === 'bread') { basket(mid - wd * .22, y, z, .13, .1); for (let i = 0; i < 4; i++) ball(mid - wd * .22 + (noise(seed + i) - .5) * .12, y + .11 + i * .01, z + (noise(seed + i * 3) - .5) * .1, .06, .04, .045, M(['#c98f4a', '#b97a3a', '#d9a55a'][i % 3], 'matte'), i); for (let i = 0; i < 3; i++) { cylb(mid + wd * .1 + i * .1, y, z, .04, .11, clear('#f3e6c9', .55), null, 14); cylb(mid + wd * .1 + i * .1, y + .11, z, .042, .016, M('#b98a5e', 'wood'), null, 14); } return; }
      if (goods === 'books' || k < .52) { bookRow(x0 + .01, x1 - .01, y, z + .012, dep, hgt * .86, seed * 13); return; }
      if (k < .68) { bookRow(x0 + .01, mid - .02, y, z + .012, dep, hgt * .8, seed * 7); if (noise(seed + 2) > .5) vase(mid + wd * .24, y, z, .8, ['#e9e2d4', '#b9d6d0', '#f2c9b0'][seed % 3 | 0], ['#f6e0a8', '#f2b8c6', '#ffffff'], seed); else potted(mid + wd * .24, y, z, 1, 'pothos'); return; }
      if (k < .84) { basket(mid - wd * .2, y, z, Math.min(.14, dep * .4), hgt * .55); rb(mid + wd * .22, y + hgt * .22, z, wd * .36, hgt * .44, dep * .7, M(['#e6d9c4', '#b9c9c4', '#e9c4b8'][seed % 3 | 0], 'linen'), .012, 2); rb(mid + wd * .22, y + hgt * .22, z + dep * .352, .07, .035, .004, brass(), 0); return; }
      photoFrame(mid - wd * .22, y, z - dep * .1, .16, .2, .2, ['hills', 'cloud', 'whale'][seed % 3 | 0]); for (let i = 0; i < 3; i++) book(mid + wd * .2, y + i * .03, z, .15, .2, BOOKS[(seed + i * 5) % BOOKS.length | 0], (i - 1) * .12); potted(mid + wd * .2, y + .09, z, .7, 'succulent');
    }
    function shelving(f, w, d, h, opt) {
      const c = f.color || (home() ? '#b08862' : K.palette.wood), wood = M(c, 'wood'), back = M(shade(c, .22), 'wood'), t = .028, hh = opt.cap ? Math.min(h, opt.cap) : h, seed = seedOf(f);
      contact(0, 0, w, d, .4);
      rb(0, .04, 0, w - .05, .08, d - .05, M(shade(c, -.28), 'wood'), .004); for (const s of [-1, 1]) rb(s * (w / 2 - t / 2), hh / 2 + .04, 0, t, hh - .08, d, wood, .006);
      rb(0, hh - t / 2, 0, w + .02, t, d + .012, wood, .008); rb(0, hh / 2 + .04, -d / 2 + .008, w - .04, hh - .1, .012, back, 0);
      const rows = Math.max(1, Math.round((hh - .1) / (opt.rowH || .37))), rh = (hh - .08 - t) / rows, cols = Math.max(1, Math.round(w / 1.0)), cw = (w - t) / cols;
      for (let j = 1; j < cols; j++) rb(-w / 2 + t / 2 + j * cw, hh / 2 + .04, 0, t * .8, hh - .1, d - .02, wood, .004);
      for (let i = 0; i < rows; i++) {
        const y = .08 + i * rh; rb(0, y + t / 2, 0, w - t, t, d - .01, wood, .004);
        for (let j = 0; j < cols; j++) {
          const x0 = -w / 2 + t / 2 + j * cw + t * .5, x1 = x0 + cw - t;
          if (opt.doors && i === 0) { for (const s of [0, 1]) { const dx = x0 + (x1 - x0) * (s + .5) / 2; rb(dx, y + t + (rh - t) / 2, d / 2 - .008, (x1 - x0) / 2 - .012, rh - t - .012, .016, M(shade(c, .08), 'wood'), .006); ball(dx + (s ? -1 : 1) * ((x1 - x0) / 4 - .05), y + rh * .62, d / 2 + .006, .012, .012, .01, brass()); } continue; }
          const dep = Math.min(.22, d - .06); bay(x0, x1, y + t, rh - t, d / 2 - .035 - dep / 2, dep, seed + i * 7 + j * 13, f.goods);
        }
      }
      return hh;
    }
    F.shelf = function (f, w, d, h) {
      const hh = shelving(f, w, d, h, { cap: 2.3, doors: true });
      // 柜顶：藤筐、收纳盒、一盆垂下来的绿萝
      basket(-w * .3, hh, 0, Math.min(.16, d * .42), .2); rb(w * .02, hh + .09, 0, .3, .18, d * .7, M('#e6d9c4', 'linen'), .014, 2); rb(w * .02, hh + .09, d * .352, .07, .035, .004, brass(), 0);
      const px = w * .34; lathe([[.0001, 0], [.07, 0], [.1, .13], [.105, .14], [.09, .14], [.0001, .13]], px, hh, 0, 1, 1, M('#f3efe6', 'ceramic'), 20);
      for (let i = 0; i < 7; i++) { const a = -.6 + i * .5, l = .35 + noise(i + 3) * .5, ex = px + Math.cos(a) * .16, ez = Math.sin(a) * .1 + d * .5; tube([[px, hh + .13, 0], [px + Math.cos(a) * .1, hh + .2, d * .2], [ex, hh + .08, ez + .03], [ex + .02, hh - l, ez + .05]], .005, M('#5f8f4f', 'matte'), 14, 5); for (let k = 0; k < 5; k++) leaf('pothos', ex + .01, hh - l * k / 5 + .04, ez + .045, .11, .085, a + k * 1.3, -1.1 + noise(k + i) * .4, 0); }
      for (let i = 0; i < 7; i++) leaf('pothos', px, hh + .13, 0, .15, .11, i * .9, .3 + noise(i) * .8, 0);
    };
    F.lowshelf = function (f, w, d, h) {
      const hh = shelving(f, w, d, h, { rowH: .42 });
      potted(-w * .32, hh, 0, 1.3, 'fern', '#f3efe6'); photoFrame(w * .02, hh, -.02, .18, .23, -.15, 'cloud'); book(w * .32, hh, 0, .2, .26, '#5f7f6a', .12); book(w * .32, hh + .03, 0, .18, .24, '#efe7d6', -.1, .024); candle(w * .32, hh + .054, .01);
    };
    F.shelfunit = function (f, w, d, h) { const hh = shelving(f, w, d, h, { cap: 2.6 }); if (hh < 1.6) { potted(-w * .3, hh, 0, 1.2, 'pothos'); vase(w * .25, hh, 0, .9, '#b9d6d0', ['#f6e0a8', '#ffffff', '#f2b8c6'], 3); } };
    F.cabinet = function (f, w, d, h) {
      const c = f.color || '#d6b893', wood = M(c, 'wood'), face = M(shade(c, .1), 'wood'); contact(0, 0, w, d, .4);
      legs4(w, d, .12, M(shade(c, -.25), 'wood'), .02, .06, .008); rb(0, .12 + (h - .12) / 2, 0, w, h - .12, d, wood, .016, 2); rb(0, h + .012, 0, w + .03, .024, d + .03, wood, .01, 2);
      const n = Math.max(2, Math.round(w / .42)), dw = (w - .04) / n;
      for (let i = 0; i < n; i++) { const x = -w / 2 + .02 + (i + .5) * dw; rb(x, .12 + (h - .12) / 2, d / 2 + .004, dw - .014, h - .16, .016, face, .006); for (let k = 0; k < 7; k++) rb(x, .2 + k * (h - .32) / 6, d / 2 + .014, dw - .07, .012, .008, wood, .003, 1, 0, .5); ball(x + (i % 2 ? -1 : 1) * (dw / 2 - .04), h * .62, d / 2 + .02, .013, .013, .011, brass()); }
      // 柜面：钥匙盘、干花、相框；柜前一双拖鞋
      lathe([[.0001, 0], [.07, 0], [.09, .02], [.085, .024], [.068, .01], [.0001, .008]], -w * .28, h + .024, 0, 1, 1, M('#e9dfd0', 'ceramic'), 20); torus(-w * .28, h + .04, .01, .014, .003, brass(), 0, Math.PI / 2); rb(-w * .26, h + .038, -.01, .012, .004, .04, brass(), .002, 1, .6);
      lathe([[.0001, 0], [.045, 0], [.06, .1], [.03, .2], [.036, .23], [.03, .23], [.022, .2], [.0001, .19]], w * .05, h + .024, -d * .12, 1, 1, M('#d9c9b4', 'ceramic'), 20); for (let i = 0; i < 6; i++) leaf('frond', w * .05, h + .24, -d * .12, .36 + noise(i) * .16, .1, i * 1.1, 1.05 + noise(i + 4) * .25, 0, '#e9d3a6');
      photoFrame(w * .32, h + .024, 0, .15, .19, -.2, 'whale');
      for (const s of [-1, 1]) { pillow(s * .07, FY + .03, d / 2 + .2, .1, .05, .24, M(accentOf(), 'velvet'), .12 * s); pillow(s * .07, FY + .055, d / 2 + .14, .105, .05, .12, M(shade(accentOf(), .25), 'velvet'), .12 * s); }
    };

    // ══ 地毯 ═══════════════════════════════════════════════════
    function rugPic(key, c, kind, aspect) {
      const Wp = 512, Hp = Math.max(128, Math.min(1024, Math.round(512 / aspect)));
      return pic('rug:' + key, Wp, Hp, (g, W, H) => {
        const light = shade(c, .55), dark = shade(c, -.28), mid = shade(c, -.1);
        g.fillStyle = c; g.fillRect(0, 0, W, H);
        if (kind === 'door') { g.fillStyle = shade(c, -.12); g.fillRect(0, 0, W, H); for (let i = 0; i < 2600; i++) { g.fillStyle = i % 2 ? 'rgba(255,240,210,.16)' : 'rgba(60,40,20,.16)'; g.fillRect(noise(i) * W, noise(i + 5) * H, 2, 5); } g.strokeStyle = dark; g.lineWidth = 12; g.strokeRect(16, 16, W - 32, H - 32); g.fillStyle = shade(c, -.5); g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 ' + Math.round(H * .34) + 'px "Microsoft YaHei",sans-serif'; g.fillText('欢迎回家', W / 2, H / 2 + 4); return; }
        if (kind === 'bath') { for (let y = 0; y < H; y += 10) { g.fillStyle = y % 20 ? light : c; g.fillRect(0, y, W, 5); } g.strokeStyle = '#ffffff'; g.lineWidth = 10; g.strokeRect(22, 22, W - 44, H - 44); }
        else if (kind === 'cloud') { g.fillStyle = light; for (let i = 0; i < 9; i++) { const x = (i % 3 + .5) * W / 3 + ((i / 3 | 0) % 2 ? W / 6 : 0) - W / 12, y = ((i / 3 | 0) + .5) * H / 3; for (const [dx, r] of [[-26, 20], [0, 28], [28, 20]]) { g.beginPath(); g.arc(x + dx, y - (r - 20), r, 0, 7); g.fill(); } g.fillRect(x - 44, y - 4, 90, 22); } g.strokeStyle = light; g.lineWidth = 8; g.strokeRect(16, 16, W - 32, H - 32); }
        else { g.strokeStyle = light; g.lineWidth = 5; const s = 64; for (let y = -s; y < H + s; y += s) for (let x = -s; x < W + s; x += s) { g.beginPath(); g.moveTo(x, y + s / 2); g.lineTo(x + s / 2, y); g.lineTo(x + s, y + s / 2); g.lineTo(x + s / 2, y + s); g.closePath(); g.stroke(); g.fillStyle = mid; g.beginPath(); g.arc(x + s / 2, y + s / 2, 5, 0, 7); g.fill(); } g.fillStyle = c; g.fillRect(0, 0, W, 30); g.fillRect(0, H - 30, W, 30); g.fillRect(0, 0, 30, H); g.fillRect(W - 30, 0, 30, H); g.strokeStyle = dark; g.lineWidth = 6; g.strokeRect(14, 14, W - 28, H - 28); g.strokeStyle = light; g.lineWidth = 3; g.strokeRect(26, 26, W - 52, H - 52); }
        for (let i = 0; i < 5000; i++) { g.fillStyle = i % 2 ? 'rgba(255,255,255,.07)' : 'rgba(0,0,0,.06)'; g.fillRect(noise(i * 1.3) * W, noise(i * 1.7 + 5) * H, 2, 2); }
      }, { rough: 1, env: .05 });
    }
    F.rug = function (f, w, d) {
      const c = f.color || (home() ? '#d9c9b0' : K.palette.accent), name = (f.name || '') + (f.id || ''), kind = /门口|mat$/.test(name) && !/bmat/.test(name) ? 'door' : (f.room === 'bath' || /浴/.test(name)) ? 'bath' : f.room === 'room' ? 'cloud' : 'trellis', long = w >= d;
      rb(0, FY + .008, 0, w, .016, d, M(shade(c, -.15), 'fabric'), .007, 2); flat(0, FY + .0168, 0, w - .012, d - .012, rugPic(kind + ':' + c + ':' + Math.round(w / d * 10), c, kind, w / d));
      if (kind === 'door' || kind === 'bath') return;
      const fr = M(shade(c, .5), 'linen'); for (const s of [-1, 1]) for (let i = 0; i < Math.round((long ? d : w) / .045); i++) { const t = -(long ? d : w) / 2 + .025 + i * .045; if (long) rb(s * (w / 2 + .03), FY + .004, t, .07, .006, .012, fr, .002); else rb(t, FY + .004, s * (d / 2 + .03), .012, .006, .07, fr, .002); }
    };
    F.roundrug = function (f, w) {
      const c = f.color || '#cfe0d0', r = w / 2;
      cylb(0, FY, 0, r, .016, M(shade(c, -.14), 'fabric', { u: 6 }), null, 48);
      put('disc-up', () => { const g = new T.CircleGeometry(1, 56); g.rotateX(-Math.PI / 2); return g; }, pic('rrug:' + c, 512, 512, (g, W, H) => { for (let i = 16; i >= 0; i--) { g.fillStyle = i % 4 === 0 ? shade(c, .5) : i % 4 === 2 ? shade(c, -.14) : c; g.beginPath(); g.arc(256, 256, 16 * (i + 1) - 1, 0, 7); g.fill(); } g.strokeStyle = 'rgba(0,0,0,.07)'; g.lineWidth = 1.5; for (let i = 0; i < 16; i++) for (let k = 0; k < 40 + i * 6; k++) { const a = k / (40 + i * 6) * 6.283, r0 = 16 * i + 3, r1 = 16 * (i + 1) - 3; g.beginPath(); g.moveTo(256 + Math.cos(a) * r0, 256 + Math.sin(a) * r0); g.lineTo(256 + Math.cos(a + .05) * r1, 256 + Math.sin(a + .05) * r1); g.stroke(); } }, { rough: 1, env: .05 }), 0, FY + .0168, 0, r - .008, 1, r - .008);
    };
    F.cushion = function (f, w, d) {
      const c = f.color || accentOf(); contact(0, 0, w, d, .26, true);
      cushion(0, FY + .075, 0, w * .92, .14, d * .92, M(c, 'fabric', { u: 3 }), .15); ball(0, FY + .152, 0, .022, .008, .022, M(shade(c, -.25), 'fabric'));
      for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4 + .15; ball(Math.cos(a) * w * .6, FY + .06, Math.sin(a) * d * .6, .018, .03, .018, M(shade(c, .4), 'linen')); }
    };
    F.beanbag = function (f, w, d) {
      const c = f.color || accentOf(), r = Math.min(w, d) * .5; contact(0, 0, w, d, .34, true);
      lathe([[.0001, 0], [.7, 0], [.98, .14], [1.04, .34], [.94, .58], [.7, .78], [.42, .88], [.2, .8], [.0001, .72]], 0, FY, 0, r, r * 1.18, M(c, 'fabric', { u: 5 }), 30);
      torus(0, FY + r * .4, 0, r * 1.035, .006, M(shade(c, -.2), 'fabric'), 0, Math.PI / 2); torus(r * .1, FY + r * 1.04, 0, .05, .009, M(shade(c, -.2), 'fabric'), .5);
      if (/吊椅/.test(f.name || '')) { const ir = iron(); rod([-r * 1.2, FY, -r * .6], [-r * .2, 1.95, -r * .2], .018, ir); tube([[-r * .2, 1.95, -r * .2], [0, 2.02, -.1], [.12, 1.92, 0]], .016, ir, 12, 8); rod([.12, 1.92, 0], [.1, FY + r * 1.1, 0], .004, ir); torus(-r * 1.0, FY + .012, -r * .5, r * .9, .016, ir, 0, Math.PI / 2); }
    };

    // ══ 卫生间 ═════════════════════════════════════════════════
    F.sink = function (f, w, d, h) {
      const isHome = home(), c = isHome ? '#b08a66' : K.palette.wood, wood = M(c, 'wood'), face = M(shade(c, .08), 'wood'), H = Math.min(h, .86); contact(0, 0, w, d, .38);
      rb(0, .05, 0, w - .08, .1, d - .1, M('#3a3f44', 'matte'), .004); rb(0, .1 + (H - .14) / 2, 0, w, H - .14, d, wood, .014, 2);
      for (const s of [-1, 1]) { rb(s * w * .24, .1 + (H - .14) / 2, d / 2 + .004, w * .45, H - .2, .016, face, .006); rb(s * .03, H * .55, d / 2 + .02, .012, .14, .016, brass(), .005); }
      rb(0, H - .02, 0, w + .03, .04, d + .03, M('#f3f1ec', 'marble'), .012, 2); rb(0, H + .05, -d / 2 + .012, w + .03, .1, .024, M('#f3f1ec', 'marble'), .008);
      // 台上盆 + 弯嘴龙头
      lathe([[.0001, .02], [.1, .02], [.19, .06], [.215, .13], [.2, .135], [.17, .075], [.09, .035], [.0001, .034]], 0, H, d * .04, 1, 1, white(), 30, 0, 0, 0, .85); cylb(0, H + .034, d * .04, .016, .004, chrome(), null, 12);
      cylb(0, H, -d * .34, .022, .03, chrome(), null, 14); tube([[0, H + .02, -d * .34], [0, H + .26, -d * .34], [0, H + .3, -d * .26], [0, H + .24, -d * .16]], .011, chrome(), 20, 8); rb(.05, H + .1, -d * .34, .06, .012, .016, chrome(), .005);
      cylb(-w * .36, H, -d * .12, .03, .11, M('#e9c9a8', 'ceramic'), null, 16); cylb(-w * .36, H + .11, -d * .12, .008, .04, chrome(), null, 8); rb(-w * .36, H + .15, -d * .1, .012, .01, .05, chrome(), .004);
      if (isHome) mug(w * .36, H, -d * .16, '#b9d6d0'); for (let i = 0; i < (isHome ? 2 : 0); i++) { rod([w * .36 + (i - .5) * .02, H + .03, -d * .16], [w * .36 + (i - .5) * .07, H + .19, -d * .16], .004, M(i ? '#f29ab0' : '#7fb2e0', 'plastic')); }
      rb(w * .34, H + .012, d * .22, .13, .024, .09, M('#f6f1e6', 'linen'), .01, 2); rb(w * .34, H + .034, d * .22, .12, .02, .085, M(shade(accentOf(), .2), 'linen'), .01, 2);
      // 侧面挂一条毛巾
      const tw = M('#fbf8f1', 'linen', { u: 3 }); torus(w / 2 + .012, H * .72, 0, .07, .006, chrome(), Math.PI / 2); rb(w / 2 + .02, H * .5, 0, .016, .34, .15, tw, .007, 2);
    };
    F.toilet = function (f, w, d) {
      const c = white(); contact(0, 0, w, d, .36, true);
      lathe([[.0001, 0], [.62, 0], [.66, .06], [.5, .5], [.74, .82], [1, .98], [1.02, 1], [.0001, 1]], 0, FY, d * .1, w * .29, .38, c, 30, 0, 0, 0, d * .34);
      put('seat', () => new T.TorusGeometry(1, .16, 10, 36), c, 0, .415, d * .1, w * .25, d * .29, .1, 0, Math.PI / 2);
      ball(0, .435, d * .1, w * .29, .026, d * .33, c); rb(0, .43, -d * .2, w * .34, .03, .06, c, .012, 2);
      rb(0, .58, -d * .36, w * .62, .42, d * .22, c, .04, 3); rb(0, .8, -d * .36, w * .66, .035, d * .25, c, .014, 2); cylb(-.03, .818, -d * .36, .02, .008, chrome(), null, 14); cylb(.025, .818, -d * .36, .014, .008, chrome(), null, 14);
      // 纸巾架 + 马桶刷 + 一小盆绿植
      const sx = w * .5 + .06; cylb(sx, FY, -d * .1, .06, .012, chrome(), null, 16); cylb(sx, FY, -d * .1, .008, .62, chrome(), null, 8); cylH(sx - .05, .6, -d * .1, .006, .12, chrome(), 'x', 8); cylH(sx - .07, .6, -d * .1, .05, .1, M('#fdfcf8', 'paper'), 'x', 20); for (let i = 0; i < 2; i++) cylH(sx, .09 + i * .1, -d * .1 + .0, .048, .1, M('#fdfcf8', 'paper'), 'x', 18);
      cylb(-w * .5 - .03, FY, -d * .3, .045, .13, M('#e9eeee', 'ceramic'), .05, 14); cylb(-w * .5 - .03, FY + .13, -d * .3, .006, .26, chrome(), null, 8);
      potted(w * .2, .818, -d * .36, .8, 'fern');
    };
    F.tub = function (f, w, d, h) {
      const c = white(), H = Math.min(h, .62), x0 = -w / 2, x1 = w / 2; contact(0, 0, w, d, .42);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) ball(sx * (w / 2 - .16), FY + .05, sz * (d / 2 - .12), .05, .055, .05, brass());
      rb(0, .1 + (H - .1) / 2, 0, w, H - .1, d, c, Math.min(.2, d * .42), 3);
      // 缸沿一圈 + 水面 + 一头堆着泡泡
      const rx = w / 2 - .07, rz = d / 2 - .07, cr = Math.min(.17, rz * .8), ring = [], k = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
      for (let q = 0; q < 4; q++) for (let i = 0; i <= 3; i++) { const a = q * Math.PI / 2 + i / 3 * Math.PI / 2; ring.push([k[q][0] * (rx - cr) + Math.cos(a) * cr, H + .01, k[q][1] * (rz - cr) + Math.sin(a) * cr]); }
      tube(ring, .042, c, 72, 10, true);
      rb(0, H - .02, 0, w - .16, .02, d - .16, M('#bfe3ea', 'water', { transparent: true, opacity: .82, ud: { noCast: true } }), .012, 2, 0);
      const foam = M('#ffffff', 'matte', { roughness: .6 }); for (let i = 0; i < 18; i++) ball(x0 + .2 + noise(i + 3) * w * .42, H + .005 + noise(i) * .05, (noise(i + 9) - .5) * (d - .3), .05 + noise(i + 5) * .05, .04 + noise(i + 6) * .03, .05 + noise(i + 7) * .05, foam);
      // 小黄鸭
      const dx = w * .16, dy = H + .005, yel = M('#ffd23a', 'plastic'); ball(dx, dy + .025, .04, .05, .035, .04, yel); ball(dx + .035, dy + .07, .04, .028, .028, .028, yel); ball(dx + .066, dy + .066, .04, .016, .007, .012, M('#f28b3c', 'plastic')); ball(dx + .048, dy + .08, .062, .005, .005, .005, M('#1d2733', 'ceramic'));
      // 落地龙头 + 横跨的置物木板
      const fx = x1 - .2; cylb(fx, H, -d / 2 + .07, .02, .03, chrome(), null, 12); tube([[fx, H, -d / 2 + .07], [fx, H + .2, -d / 2 + .07], [fx, H + .24, -d / 2 + .14], [fx, H + .17, -d / 2 + .22]], .013, chrome(), 20, 8); for (const s of [-1, 1]) { cylb(fx + s * .07, H, -d / 2 + .07, .012, .05, chrome(), null, 10); rb(fx + s * .07, H + .055, -d / 2 + .07, .04, .01, .012, chrome(), .004); }
      const tx = -w * .05; rb(tx, H + .06, 0, .2, .022, d + .04, M('#b98a5e', 'wood'), .008, 2); candle(tx, H + .071, d * .22); book(tx, H + .071, -d * .08, .13, .17, '#d98c7a', .2, .02); cylb(tx, H + .071, -d * .3, .025, .1, M('#b9d6d0', 'ceramic'), null, 14); cylb(tx, H + .171, -d * .3, .012, .02, chrome(), null, 10);
      // 缸边搭一条浴巾
      const tw = M(shade(accentOf(), .3), 'linen', { u: 3 }); rb(x0 + .35, H + .058, d / 2 - .03, .34, .012, .12, tw, .005, 2); rb(x0 + .35, H - .14, d / 2 + .028, .34, .38, .014, tw, .006, 2);
    };
    F.washer = function (f, w, d, h) {
      const H = Math.min(h, .9), body = M('#f4f5f3', 'plastic'), dk = M('#3a3f44', 'plastic'); contact(0, 0, w, d, .4);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) cylb(sx * (w / 2 - .07), FY, sz * (d / 2 - .07), .028, .03, dk, null, 10);
      rb(0, .03 + (H - .03) / 2, 0, w, H - .03, d, body, .03, 3); rb(0, H - .085, d / 2 + .002, w - .05, .12, .012, M('#e6e9e8', 'plastic'), .012, 2);
      cylH(w * .28, H - .085, d / 2 + .012, .038, .02, chrome(), 'z', 20); rb(-w * .08, H - .085, d / 2 + .0095, .16, .05, .004, K.glow('washer-lcd', { color: '#0e1a22', emissive: '#7fd6ff' }, .7, 1.6), .006); rb(-w * .33, H - .085, d / 2 + .009, .14, .07, .006, M('#eef0ef', 'plastic'), .008);
      const cy = H * .43, R = Math.min(w, H) * .3; torus(0, cy, d / 2 + .012, R, R * .13, chrome()); cylH(0, cy, d / 2 + .004, R * .9, .02, M('#22303a', 'satin'), 'z', 28);
      for (let i = 0; i < 5; i++) ball((noise(i + 2) - .5) * R * .9, cy - R * .3 + noise(i + 5) * R * .3, d / 2 + .012, R * .3, R * .22, .01, M(['#f6b9c6', '#a9dcff', '#fff1c8', '#b9dfb0', '#ffffff'][i], 'fabric'));
      put('ball', () => new T.SphereGeometry(1, 24, 16), clear('#cfe3ea', .28), 0, cy, d / 2 + .012, R * .86, R * .86, .05); rb(R * 1.08, cy, d / 2 + .02, .03, .12, .03, chrome(), .012, 2);
      // 机顶：脏衣篮 + 洗衣液
      if (!home() && seedOf(f) % 3) return;   // 洗衣房一排机器：只有个别机顶放着东西
      basket(-w * .14, H, 0, Math.min(.2, w * .28), .2, '#d9bd8a'); for (let i = 0; i < 4; i++) ball(-w * .14 + (noise(i) - .5) * .16, H + .2 + noise(i + 2) * .03, (noise(i + 4) - .5) * .16, .1, .05, .09, M(['#f6b9c6', '#fbf8f1', '#a9c8e6', '#f7e3a8'][i], 'linen'), i);
      rb(w * .3, H + .1, -d * .1, .1, .2, .07, M('#6fa8dc', 'plastic'), .025, 2); cylb(w * .3, H + .2, -d * .1, .022, .035, M('#f4f5f3', 'plastic'), null, 12); rb(w * .3, H + .1, -d * .1 + .036, .07, .08, .002, M('#fdfcf8', 'paper'), 0);
    };
    F.basin = function (f, w, d) {
      // 泡脚的木桶：一圈桶板、两道铜箍、水面冒着热气的颜色，旁边搭条毛巾
      const r = Math.min(w, d) * .4, c = f.color && f.color !== '#8fb8d8' ? f.color : '#b98a5e', wood = M(c, 'wood', { u: 2 }); contact(0, 0, w, d, .34, true);
      lathe([[.0001, 0], [.86, 0], [.9, .03], [1, 1], [.93, 1], [.84, .1], [.0001, .1]], 0, FY, 0, r, .3, wood, 30);
      for (let i = 0; i < 16; i++) { const a = i / 16 * 6.283; rod([Math.cos(a) * r * .905, FY + .02, Math.sin(a) * r * .905], [Math.cos(a) * r * 1.003, FY + .3, Math.sin(a) * r * 1.003], .0035, M(shade(c, -.35), 'matte')); }
      torus(0, FY + .08, 0, r * .93, .007, brass(), 0, Math.PI / 2); torus(0, FY + .24, 0, r * .985, .007, brass(), 0, Math.PI / 2);
      cylb(0, FY + .2, 0, r * .92, .01, M('#bfe3ea', 'water', { u: 2, transparent: true, opacity: .85, ud: { noCast: true } }), null, 28);
      for (const s of [-1, 1]) torus(s * r * 1.0, FY + .29, 0, .05, .008, M(shade(c, -.2), 'wood'), Math.PI / 2, 0, 0, Math.PI);
      const tw = M('#fbf8f1', 'linen', { u: 3 }); rb(0, FY + .31, r * .97, .2, .012, .1, tw, .005, 2); rb(0, FY + .2, r * 1.03, .2, .22, .012, tw, .005, 2);
      for (let i = 0; i < 5; i++) leaf('petal', (noise(i) - .5) * r, FY + .212, (noise(i + 3) - .5) * r, .05, .035, i * 1.3, .05, 0, '#f6a9bd');
    };

    // ══ 厨房 ═══════════════════════════════════════════════════
    F.counter = function (f, w, d, h) {
      const c = f.color || '#f0e6d6', H = Math.min(h, .92), cab = M(c, 'paint'), face = M(shade(c, .25), 'paint'), top = M('#f4f2ed', 'marble'), st = steel(), dk = M('#26292d', 'satin'); contact(0, 0, w, d, .42);
      // 柜门分区：抽屉 | 水槽柜 | 烤箱（灶台）| 其余
      const sinkW = .82, hobW = .62, x0 = -w / 2 + .02, sinkX = x0 + .5 + sinkW / 2, hobX = Math.min(w / 2 - hobW / 2 - .5, sinkX + sinkW / 2 + .55 + hobW / 2), fy0 = .12, fh = H - .19, fz = d / 2 - .012;
      // 柜体分三段：水槽底下那段矮一截，台面上的洞才看得到槽底
      rb(0, .05, -.02, w - .04, .1, d - .1, M('#3a3f44', 'matte'), .004);
      { const bl = -w / 2, s0 = sinkX - (sinkW - .22) / 2 - .008, s1 = sinkX + (sinkW - .22) / 2 + .008; rb((bl + s0) / 2, .1 + (H - .14) / 2, -.01, s0 - bl, H - .14, d - .03, cab, .008); rb((s1 + w / 2) / 2, .1 + (H - .14) / 2, -.01, w / 2 - s1, H - .14, d - .03, cab, .008); rb(sinkX, .1 + (H - .34) / 2, -.01, s1 - s0, H - .34, d - .03, cab, .004); }
      const door = (cx, dw, y, hh, bar) => { rb(cx, y, fz, dw - .014, hh - .014, .018, face, .007); rb(cx, y, fz + .0095, dw - .1, hh - .1, .003, cab, .002); if (bar === 'h') rb(cx, y + hh / 2 - .05, fz + .022, Math.min(.16, dw * .5), .012, .016, brass(), .005); else if (bar) rb(cx + bar * (dw / 2 - .045), y + hh * .18, fz + .022, .012, .14, .016, brass(), .005); };
      for (let i = 0; i < 3; i++) door(x0 + .25, .5, fy0 + fh / 6 + i * fh / 3, fh / 3, 'h');
      door(sinkX - sinkW / 4, sinkW / 2, fy0 + fh / 2, fh, 1); door(sinkX + sinkW / 4, sinkW / 2, fy0 + fh / 2, fh, -1);
      let px = sinkX + sinkW / 2; const fill = (a, b) => { const n = Math.max(1, Math.round((b - a) / .5)), dw = (b - a) / n; for (let i = 0; i < n; i++) door(a + (i + .5) * dw, dw, fy0 + fh / 2, fh, i % 2 ? -1 : 1); };
      fill(px, hobX - hobW / 2); fill(hobX + hobW / 2, w / 2 - .02);
      // 烤箱：黑玻璃门 + 拉手 + 一排旋钮
      rb(hobX, fy0 + fh * .42, fz, hobW - .02, fh * .78, .02, dk, .01, 2); rb(hobX, fy0 + fh * .42, fz + .0105, hobW - .16, fh * .5, .002, M('#3d4349', 'satin', { roughness: .08 }), 0); cylH(hobX, fy0 + fh * .76, fz + .035, .011, hobW - .14, st, 'x'); for (const s of [-1, 1]) rb(hobX + s * (hobW / 2 - .09), fy0 + fh * .76, fz + .02, .014, .014, .03, st, .004);
      rb(hobX, fy0 + fh * .91, fz, hobW - .02, fh * .15, .02, st, .008); for (let i = 0; i < 5; i++) cylH(hobX - .2 + i * .1, fy0 + fh * .91, fz + .018, .018, .02, dk, 'z', 14);
      // 台面：水槽那里真的挖了个洞（四块石板围出来）
      const ty = H - .02, th = .04, ow = w + .03, od = d + .02, hw = sinkW - .22, hd = d - .34, hz = .03;
      rb(-ow / 2 + (sinkX - hw / 2 + ow / 2) / 2, ty, 0, sinkX - hw / 2 + ow / 2, th, od, top, .01, 2); rb((sinkX + hw / 2 + ow / 2) / 2, ty, 0, ow / 2 - sinkX - hw / 2, th, od, top, .01, 2);
      rb(sinkX, ty, (hz - hd / 2 - od / 2) / 2, hw, th, hz - hd / 2 + od / 2, top, .004); rb(sinkX, ty, (hz + hd / 2 + od / 2) / 2, hw, th, od / 2 - hz - hd / 2, top, .004);
      rb(0, H + .05, -d / 2 + .012, ow, .1, .022, top, .008);
      const by = H - .2; rb(sinkX, by, hz, hw, .012, hd, st, 0); for (const s of [-1, 1]) { rb(sinkX + s * hw / 2, by + .1, hz, .012, .2, hd, st, 0); rb(sinkX, by + .1, hz + s * hd / 2, hw, .2, .012, st, 0); } cylb(sinkX, by + .006, hz, .03, .004, dk, null, 14);
      cylb(sinkX, H, -d / 2 + .1, .024, .03, chrome(), null, 14); tube([[sinkX, H + .02, -d / 2 + .1], [sinkX, H + .34, -d / 2 + .1], [sinkX, H + .4, -d / 2 + .19], [sinkX, H + .32, -d / 2 + .27]], .012, chrome(), 22, 8); rb(sinkX + .06, H + .1, -d / 2 + .1, .07, .012, .016, chrome(), .005);
      cylb(sinkX + hw / 2 + .08, H, -d / 2 + .12, .028, .13, M('#b9dfb0', 'plastic'), null, 14); cylb(sinkX + hw / 2 + .08, H + .13, -d / 2 + .12, .01, .04, M('#f4f5f3', 'plastic'), null, 8); rb(sinkX + hw / 2 + .16, H + .012, -d / 2 + .13, .09, .024, .06, M('#f6d65a', 'fabric'), .008, 2);
      // 沥水架上的盘子
      const rx = sinkX - hw / 2 - .25; if (rx - .16 > x0) { rb(rx, H + .01, 0, .32, .016, .26, M('#e9ebe8', 'plastic'), .008, 2); for (let i = 0; i < 5; i++) { rod([rx - .13 + i * .065, H + .02, -.1], [rx - .13 + i * .065, H + .11, -.1], .003, st); cylH(rx - .1 + i * .065, H + .11, .0, .095, .008, white(), 'x', 22); } }
      // 灶台：黑玻璃面板、四个灶眼、一口汤锅、一只煎着蛋的平底锅
      rb(hobX, H + .004, .0, hobW - .04, .008, d - .2, M('#1f2226', 'satin', { roughness: .12 }), .006);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) torus(hobX + sx * .14, H + .009, sz * .14, .075, .004, M('#70757b', 'metal'), 0, Math.PI / 2);
      const pot = (x, z) => { lathe([[.0001, 0], [.1, 0], [.108, .012], [.11, .13], [.103, .13], [.1, .016], [.0001, .014]], x, H + .009, z, 1, 1, st, 24); lathe([[.0001, .03], [.04, .026], [.108, .004], [.11, 0], [.0001, 0]], x, H + .14, z, 1, 1, st, 24); ball(x, H + .178, z, .016, .012, .016, dk); for (const s of [-1, 1]) torus(x + s * .12, H + .1, z, .022, .005, dk, 0, Math.PI / 2, 0, Math.PI); };
      pot(hobX - .14, -.14);
      lathe([[.0001, 0], [.1, 0], [.125, .03], [.128, .034], [.12, .034], [.098, .008], [.0001, .008]], hobX + .14, H + .009, .14, 1, 1, dk, 24); rod([hobX + .24, H + .035, .2], [hobX + .4, H + .05, .3], .012, M('#3a3f44', 'plastic'));
      ball(hobX + .13, H + .02, .14, .07, .006, .058, M('#fbf9f2', 'ceramic'), .5); dome(hobX + .14, H + .022, .145, .024, .016, .024, M('#f6b53a', 'ceramic'));
      // 水壶、砧板和番茄、调料罐、餐具筒、电饭煲、厨房纸
      const kx = hobX + hobW / 2 + .22; if (kx + .12 < w / 2) { lathe([[.0001, 0], [.085, 0], [.09, .02], [.075, .13], [.05, .17], [.0001, .18]], kx, H, -.14, 1, 1, M('#e8a0a8', 'paint'), 24); ball(kx, H + .19, -.14, .014, .014, .014, dk); tube([[kx + .07, H + .08, -.14], [kx + .12, H + .13, -.14], [kx + .14, H + .16, -.14]], .012, M('#e8a0a8', 'paint'), 8, 8); tube([[kx - .05, H + .15, -.14], [kx - .1, H + .2, -.14], [kx - .13, H + .12, -.14], [kx - .085, H + .05, -.14]], .008, dk, 14, 6); }
      const bx = (px + hobX - hobW / 2) / 2; if (hobX - hobW / 2 - px > .34) { rb(bx, H + .012, .1, .3, .024, .22, M('#c9a06a', 'wood'), .01, 2); ball(bx - .06, H + .06, .08, .036, .033, .036, M('#e8503a', 'ceramic')); dome(bx + .04, H + .024, .12, .035, .03, .035, M('#e8503a', 'ceramic')); cylb(bx + .04, H + .024, .12, .033, .002, M('#f29a8a', 'ceramic'), null, 14); rb(bx + .08, H + .028, .04, .16, .004, .025, st, .002, 1, .5); rb(bx + .15, H + .03, .0, .07, .014, .02, dk, .005, 1, .5);
        for (let i = 0; i < 4; i++) { cylb(bx - .12 + i * .075, H, -d / 2 + .1, .028, .09, clear(['#f3e6c9', '#e9c9a0', '#f6f1e6', '#d9b58a'][i], .6), null, 14); cylb(bx - .12 + i * .075, H + .09, -d / 2 + .1, .03, .018, M('#b98a5e', 'wood'), null, 14); } }
      const ux = x0 + .22; lathe([[.0001, 0], [.05, 0], [.062, .14], [.066, .15], [.056, .15], [.0001, .14]], ux, H, -d / 2 + .16, 1, 1, M('#f3efe6', 'ceramic'), 20); rod([ux - .02, H + .05, -d / 2 + .16], [ux - .05, H + .3, -d / 2 + .14], .006, M('#b98a5e', 'wood')); ball(ux - .052, H + .32, -d / 2 + .14, .022, .034, .008, M('#b98a5e', 'wood')); rod([ux + .02, H + .05, -d / 2 + .16], [ux + .04, H + .28, -d / 2 + .18], .005, st); rb(ux + .045, H + .31, -d / 2 + .18, .04, .07, .004, st, .008, 2); rod([ux, H + .05, -d / 2 + .18], [ux + .01, H + .27, -d / 2 + .2], .005, M('#b98a5e', 'wood'));
      const tx2 = w / 2 - .16; cylb(tx2, H, -d / 2 + .16, .07, .012, M('#b98a5e', 'wood'), null, 18); cylb(tx2, H, -d / 2 + .16, .008, .3, M('#b98a5e', 'wood'), null, 8); cylb(tx2, H + .02, -d / 2 + .16, .055, .24, M('#fdfcf8', 'paper'), null, 22);
      if (w / 2 - (hobX + hobW / 2) > .9) {   // 右边够宽：电饭煲 + 一盘柠檬橙子
        const rx2 = hobX + hobW / 2 + .5; lathe([[.0001, 0], [.12, 0], [.135, .03], [.135, .16], [.11, .2], [.03, .22], [.0001, .22]], rx2, H, -.02, 1, 1, M('#fbfaf6', 'plastic'), 26); rb(rx2, H + .09, -.02 + .136, .06, .04, .006, K.glow('cooker', { color: '#1a2a22', emissive: '#ffb648' }, .6, 1.5), .006); ball(rx2, H + .225, -.02, .02, .01, .02, dk);
        const fx = w / 2 - .2; lathe([[.0001, 0], [.06, 0], [.13, .06], [.14, .08], [.132, .08], [.058, .014], [.0001, .012]], fx, H, .16, 1, 1, M('#e9dfd0', 'ceramic'), 22); for (let i = 0; i < 4; i++) ball(fx + (noise(i) - .5) * .12, H + .06 + (i > 2 ? .04 : 0), .16 + (noise(i + 3) - .5) * .1, .034, .034, .034, M(['#f6c64a', '#f28b3c', '#f6e27a', '#f6c64a'][i], 'ceramic')); }
    };
    F.fridge = function (f, w, d, h) {
      const H = Math.min(h, 1.92), c = f.color || '#e3eaec', body = M(c, 'paint'), doorM = M(shade(c, .28), 'satin'); contact(0, 0, w, d, .44);
      rb(0, .03 + (H - .03) / 2, -.03, w, H - .03, d - .06, body, .03, 2); rb(0, .03, d / 2 - .1, w - .06, .06, .04, M('#3a3f44', 'matte'), .004);
      const split = H * .36; rb(0, .08 + (split - .09) / 2, d / 2 - .03, w - .012, split - .09, .06, doorM, .022, 2); rb(0, split + (H - split - .012) / 2, d / 2 - .03, w - .012, H - split - .02, .06, doorM, .022, 2);
      for (const [y0, y1] of [[split + .1, split + .62], [split - .34, split - .08]]) { rb(-w / 2 + .09, (y0 + y1) / 2, d / 2 + .028, .022, y1 - y0, .022, steel(), .01, 2); for (const y of [y0 + .03, y1 - .03]) rb(-w / 2 + .09, y, d / 2 + .01, .02, .02, .03, steel(), .006); }
      // 门上：便签、照片、磁贴
      const mz = d / 2 + .0015; card(w * .16, H * .78, mz, .13, .16, artMat('cloud'), 0, 0, .06); card(w * .22, H * .62, mz, .1, .12, artMat('whale'), 0, 0, -.08);
      for (let i = 0; i < 4; i++) rb(w * (.02 + (i % 2) * .22), H * (.56 + i * .075) - .08, mz + .002, .075, .075, .002, M(['#ffe27a', '#ffb3c8', '#a9dcff', '#c9f0b0'][i], 'paper'), 0, 1, 0, 0, (noise(i) - .5) * .25);
      for (let i = 0; i < 5; i++) cylH(w * (-.1 + noise(i + 3) * .4), H * (.52 + noise(i + 7) * .36), mz + .004, .014, .008, M(['#e8503a', '#3f6fb5', '#f2c14e', '#5f9a6a', '#f29ab0'][i], 'plastic'), 'z', 12);
      // 冰箱顶：藤筐、麦片盒、一盆吊兰
      basket(-w * .2, H, -.04, Math.min(.17, w * .2), .16); rb(w * .16, H + .13, -.1, .18, .26, .07, M('#f2a35a', 'paper'), .006); rb(w * .26, H + .11, -.02, .16, .22, .06, M('#7fb2e0', 'paper'), .006, 1, .3);
      for (let i = 0; i < 12; i++) leaf('blade', -w * .2, H + .15, -.04, .26 + noise(i) * .14, .035, i * .55, .9 - noise(i + 3) * 1.3, 0, '#eaf7d9');
    };
    function tableProps(f, w, d, h, low) {
      const T0 = h + (low ? .0175 : .02), name = f.name || '';
      if (/练字/.test(name)) {
        flat(0, T0 + .002, 0, w * .62, d * .7, pic('calli-sheet', 256, 192, (g, W, H) => { g.fillStyle = '#f6efdf'; g.fillRect(0, 0, W, H); g.strokeStyle = 'rgba(190,60,50,.35)'; for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(i * 64, 8); g.lineTo(i * 64, H - 8); g.stroke(); } g.fillStyle = '#1b1b1c'; g.font = '900 52px "KaiTi","STKaiti","楷体",serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; ['静', '水', '流', '深'].forEach((ch, i) => { if (i < 3) g.fillText(ch, 224 - i * 64, 60); }); g.fillText('永', 224, 132); }, { rough: .95 }));
        rb(w * .38, T0 + .012, -d * .2, .1, .024, .14, M('#2b2b2e', 'stone', { u: 1 }), .008, 2); cylb(w * .38, T0 + .024, -d * .2, .032, .003, M('#0e0e10', 'satin'), null, 16); rod([w * .3, T0 + .012, d * .24], [w * .42, T0 + .02, d * .02], .006, M('#8a5a3a', 'wood')); ball(w * .295, T0 + .012, d * .25, .008, .008, .02, M('#1b1b1c', 'matte'), -.5); return;
      }
      if (f.props === 'fruit') {
        // 桌旗、果盘、花瓶、两套餐垫
        rb(0, T0 + .002, 0, w * .96, .004, d * .3, M(shade(accentOf(), .45), 'linen'), .002);
        lathe([[.0001, 0], [.06, 0], [.14, .055], [.16, .085], [.152, .085], [.06, .016], [.0001, .014]], -w * .12, T0 + .004, 0, 1, 1, M('#f3efe6', 'ceramic'), 26);
        const fr = [['#e8503a', -.04, .0], ['#f6a53a', .05, .03], ['#8fbf5a', .0, -.05], ['#e8503a', .03, -.02]]; fr.forEach((q, i) => ball(-w * .12 + q[1], T0 + .07 + (i > 2 ? .045 : 0), q[2], .04, .038, .04, M(q[0], 'ceramic')));
        tube([[-w * .12 - .08, T0 + .085, .04], [-w * .12 - .02, T0 + .12, .07], [-w * .12 + .06, T0 + .1, .06]], .016, M('#f6d84a', 'ceramic'), 10, 8);
        vase(w * .2, T0 + .004, 0, .85, '#b9d6d0', ['#f6e0a8', '#ffffff', '#f2b8c6', '#ffd35a'], 5);
        for (const s of [-1, 1]) { const x = s * w * .3, z = d * .26 * (s > 0 ? -1 : 1); rb(x, T0 + .002, z, .34, .004, .24, M('#e9dcc6', 'linen'), .002); cylb(x, T0 + .004, z, .1, .012, white(), .075, 24); mug(x + .15 * s, T0 + .004, z - .06 * s, '#f6f1e6', .9); }
        return;
      }
      if (f.props === 'tea') {
        const wd = M('#b98a5e', 'wood'), ce = M('#f3efe6', 'ceramic'), tx = low && w > 1.2 ? -w * .18 : 0;
        rb(tx, T0 + .008, 0, Math.min(.46, w * .62), .016, Math.min(.3, d * .62), wd, .012, 2);
        lathe([[.0001, 0], [.05, 0], [.082, .04], [.078, .09], [.045, .112], [.0001, .115]], tx - .09, T0 + .016, 0, 1, 1, ce, 24); ball(tx - .09, T0 + .14, 0, .016, .016, .016, ce); tube([[tx - .02, T0 + .07, 0], [tx + .03, T0 + .09, 0], [tx + .05, T0 + .125, 0]], .01, ce, 8, 8); torus(tx - .175, T0 + .075, 0, .03, .007, ce, 0, 0, 0);
        for (let i = 0; i < 2; i++) { lathe([[.0001, 0], [.022, 0], [.036, .04], [.034, .042], [.02, .008], [.0001, .008]], tx + .1, T0 + .016, -.07 + i * .14, 1, 1, ce, 16); cylb(tx + .1, T0 + .046, -.07 + i * .14, .03, .002, M('#c98f4a', 'ceramic'), null, 12); }
        if (low && w > 1.2) { book(w * .22, T0, .06, .24, .3, '#5f7f6a', .25, .018); book(w * .22, T0 + .018, .06, .22, .28, '#efe7d6', .1, .016); rb(w * .36, T0 + .01, -d * .22, .05, .018, .16, M('#30343a', 'plastic'), .008, 2, -.3); candle(w * .08, T0, -d * .24); K.lamp(w * .08, T0 + .3, -d * .24, '#ffbe72', 9, 5.5); }
        else if (!low) potted(w * .28, T0, d * .2, .9, 'succulent');
        return;
      }
      if (home()) { book(-w * .12, T0, 0, .2, .26, '#7fa8a0', .2); potted(w * .2, T0, 0, 1, 'fern'); }
    }
    F.table = function (f, w, d, h) {
      const c = f.color || woodOf(), wood = M(c, 'wood'), low = h < .5; contact(0, 0, w, d, .34);
      rb(0, h, 0, w, low ? .035 : .04, d, wood, .016, 2); rb(0, h - (low ? .05 : .065), 0, w - .16, low ? .05 : .07, d - .16, M(shade(c, -.08), 'wood'), .008);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) cylb(sx * (w / 2 - .09), FY, sz * (d / 2 - .09), low ? .018 : .022, h - .04 - FY, wood, low ? .026 : .034, 12);
      if (low && h > .28) rb(0, h * .38, 0, w - .2, .02, d - .2, wood, .008);
      tableProps(f, w, d, h, low);
    };
    F.roundtable = function (f, w, d, h) {
      const isHome = home(), c = f.color || (isHome ? '#ece2d0' : K.palette.trim), r = Math.min(w, d) / 2, topM = isHome ? M(c, 'wood', { u: 1 }) : M(c, 'stone', { u: 1 }); contact(0, 0, w, d, .3, true);
      lathe([[.0001, 0], [1, 0], [1.02, .3], [1.02, .7], [1, 1], [.0001, 1]], 0, h - .015, 0, r, .032, topM, 36);
      lathe([[.0001, 0], [.9, 0], [1, .02], [.9, .05], [.2, .09], [.11, .4], [.1, 1]], 0, FY, 0, r * .58, h - .03 - FY, iron(), 24);
      mug(-r * .3, h + .017, r * .1, '#f6f1e6', .9); cylb(-r * .3, h + .017, r * .1, .06, .006, white(), .045, 18);
      if (isHome) { book(r * .3, h + .017, -r * .15, .15, .2, '#d98c7a', .4, .022); vase(r * .1, h + .017, r * .45, .5, '#e9e2d4', ['#ffffff', '#f6e0a8'], 2); }
    };
    F.chair = function (f, w, d, h) {
      const isHome = home(), c = f.color || (isHome ? '#d8b48a' : K.palette.wood), wood = M(c, 'wood'), pad = M(isHome ? shade(accentOf(), .25) : K.palette.accent, 'fabric', { u: 2 }); contact(0, 0, w, d, .28);
      for (const sx of [-1, 1]) { rod([sx * w * .4, h - .02, d * .38], [sx * w * .46, FY, d * .46], .019, wood, .013); rod([sx * w * .4, h - .02, -d * .38], [sx * w * .45, FY, -d * .5], .019, wood, .013); rod([sx * w * .4, h, -d * .4], [sx * w * .42, h + .46, -d * .56], .017, wood, .013); rod([sx * w * .43, h * .4, d * .42], [sx * w * .43, h * .4, -d * .44], .009, wood); }
      rb(0, h, 0, w, .032, d, wood, .014, 2); cushion(0, h + .036, .01, w * .9, .045, d * .88, pad);
      rb(0, h + .43, -d * .545, w * .9, .11, .024, wood, .012, 2, 0, -.28); rb(0, h + .2, -d * .455, w * .84, .035, .018, wood, .008, 1, 0, -.28);
      for (let i = -1; i <= 1; i++) rod([i * w * .22, h + .21, -d * .46], [i * w * .23, h + .39, -d * .53], .008, wood);
    };

    // ══ 客厅 ═══════════════════════════════════════════════════
    F.sofa = function (f, w, d) {
      const isHome = home(), c = f.color || K.palette.accent, fab = M(c, 'fabric'), fab2 = M(shade(c, .09), 'fabric', { u: 4 }), wood = M(isHome ? '#8a6a4a' : K.palette.wood, 'wood'), aw = Math.min(.22, w * .09), acc = accentOf(); contact(0, 0, w, d, .42);
      for (const sx of [-1, 0, 1]) for (const sz of [-1, 1]) cylb(sx * (w / 2 - .09), FY, sz * (d / 2 - .09), .02, .12, wood, .03, 10);
      rb(0, .25, 0, w, .24, d, fab, .05, 2); rb(0, .62, -d / 2 + .12, w - aw * 1.2, .66, .24, fab, .09, 3);
      for (const s of [-1, 1]) rb(s * (w / 2 - aw / 2), .47, 0, aw, .5, d, fab, Math.min(.09, aw * .45), 3);
      const inner = w - aw * 2, n = Math.max(1, Math.round(inner / .95)), sw = inner / n;
      for (let i = 0; i < n; i++) { const x = -inner / 2 + (i + .5) * sw; cushion(x, .46, .1, sw - .012, .2, d - .3, fab2); cushion(x, .74, -d / 2 + .31, sw - .03, .17, .44, fab2, 0, Math.PI / 2 - .22); }
      if (!isHome) return;
      pillow(-inner / 2 + .24, .72, -d / 2 + .46, .42, .15, .42, M(shade(acc, .1), 'knit', { u: 4 }), .25, 1.05); pillow(inner / 2 - .26, .72, -d / 2 + .46, .4, .14, .4, M('#f6ead2', 'linen', { u: 3 }), -.2, 1.05); pillow(inner / 2 - .5, .7, -d / 2 + .52, .32, .12, .32, M(shade(c, -.25), 'velvet'), -.5, .95);
      const knit = M('#f6efe0', 'knit', { u: 6 }), ax = -(w / 2 - aw / 2); rb(ax, .728, .08, aw + .03, .022, d * .46, knit, .01, 2); rb(ax - aw / 2 - .012, .56, .08, .022, .34, d * .46, knit, .01, 2); rb(ax + aw / 2 + .012, .62, .08, .022, .22, d * .46, knit, .01, 2);
    };
    F.armchair = function (f, w, d) {
      // 单人沙发：圆润的靠背和扶手、木腿、一只抱枕、扶手上搭着毯子
      const c = f.color || accentOf(), fab = M(c, 'fabric'), fab2 = M(shade(c, .1), 'fabric', { u: 4 }), wood = M(home() ? '#8a6a4a' : K.palette.wood, 'wood'); contact(0, 0, w, d, .38);
      legs4(w, d, .16, wood, .022, .1, .03); rb(0, .28, .02, w * .9, .22, d * .88, fab, .07, 2);
      rb(0, .62, -d * .33, w * .86, .62, .22, fab, .1, 2); for (const s of [-1, 1]) rb(s * w * .385, .47, .03, .15, .4, d * .8, fab, .07, 2);
      cushion(0, .46, .08, w * .6, .16, d * .62, fab2); cushion(0, .7, -d * .2, w * .58, .14, .4, fab2, 0, Math.PI / 2 - .25);
      pillow(.04, .66, -.02, .34, .12, .34, M(shade(accentOf(), -.05), 'knit', { u: 4 }), .3, 1.0);
      const knit = M('#f6efe0', 'knit', { u: 5 }); rb(w * .385, .68, .1, .17, .02, d * .4, knit, .01, 2); rb(w * .47, .54, .1, .02, .28, d * .4, knit, .01, 2);
    };
    F.pouf = function (f, w, d, h) {
      const c = f.color || accentOf(), r = Math.min(w, d) * .5, H = Math.min(h, .42); contact(0, 0, w, d, .3, true);
      lathe([[.0001, 0], [.78, 0], [.98, .14], [1.04, .5], [.98, .86], [.78, 1], [.0001, 1.03]], 0, FY, 0, r, H, M(c, 'knit', { u: 7 }), 28);
      for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283; tube([[Math.cos(a) * r * .1, FY + H * 1.03, Math.sin(a) * r * .1], [Math.cos(a) * r * .8, FY + H, Math.sin(a) * r * .8], [Math.cos(a) * r * 1.05, FY + H * .5, Math.sin(a) * r * 1.05], [Math.cos(a) * r * .8, FY + .01, Math.sin(a) * r * .8]], .006, M(shade(c, -.16), 'knit', { u: 2 }), 12, 5); }
      ball(0, FY + H * 1.03, 0, .03, .012, .03, M(shade(c, -.2), 'knit', { u: 2 }));
    };
    F.guitar = function (f, w, d) {
      // 立在架子上的木吉他
      const top = M(f.color || '#d9a55a', 'wood', { u: 1 }), side = M('#7a4a2a', 'wood', { u: 1 }), blk = M('#24272b', 'satin'), ir = iron(), tilt = -.16; contact(0, 0, w, d, .22, true);
      for (const s of [-1, 1]) { rod([s * .16, FY, .14], [0, .5, -.04], .009, ir); rod([s * .1, .13, .09], [s * .1, .13, .2], .009, ir); } rod([0, FY, -.16], [0, .5, -.04], .009, ir); rod([0, .5, -.04], [0, 1.0, -.1], .008, ir); torus(0, 1.0, -.085, .035, .007, ir, 0, Math.PI / 2, 0, Math.PI);
      const P2 = (y, z) => [0, y, .06 + (y - .2) * Math.tan(tilt) + z];
      let p = P2(.36, 0); put('gtr', () => { const g = new T.CylinderGeometry(1, 1, 1, 28); g.rotateX(Math.PI / 2); return g; }, side, p[0], p[1], p[2], .19, .2, .085, 0, tilt);
      p = P2(.6, 0); put('gtr', () => { const g = new T.CylinderGeometry(1, 1, 1, 28); g.rotateX(Math.PI / 2); return g; }, side, p[0], p[1], p[2], .145, .15, .085, 0, tilt); put('gtr2', () => { const g = new T.CylinderGeometry(1, 1, 1, 28); g.rotateX(Math.PI / 2); return g; }, top, p[0], p[1], p[2] + .044, .14, .145, .004, 0, tilt);
      p = P2(.36, 0); put('gtr2', () => { const g = new T.CylinderGeometry(1, 1, 1, 28); g.rotateX(Math.PI / 2); return g; }, top, p[0], p[1], p[2] + .044, .185, .195, .004, 0, tilt);
      p = P2(.52, .048); put('gtr2', () => { const g = new T.CylinderGeometry(1, 1, 1, 28); g.rotateX(Math.PI / 2); return g; }, blk, p[0], p[1], p[2], .05, .05, .003, 0, tilt);
      p = P2(.3, .05); rb(p[0], p[1], p[2], .11, .02, .012, blk, .004, 1, 0, tilt);
      p = P2(.98, .03); rb(p[0], p[1], p[2], .048, .64, .022, side, .008, 1, 0, tilt); p = P2(.98, .043); rb(p[0], p[1], p[2], .042, .62, .004, blk, 0, 1, 0, tilt);
      p = P2(1.37, .02); rb(p[0], p[1], p[2], .07, .16, .02, side, .012, 2, 0, tilt); for (let i = 0; i < 6; i++) { const q2 = P2(1.33 + (i % 3) * .04, .02); cylH(q2[0] + (i < 3 ? -.045 : .045), q2[1], q2[2], .008, .016, steel(), 'x', 8); }
      for (let i = 0; i < 6; i++) { const a = P2(.3, .054), b = P2(1.3, .048); rod([a[0] - .03 + i * .012, a[1], a[2]], [b[0] - .016 + i * .0064, b[1], b[2]], .0012, steel()); }
    };
    F.bench = function (f, w, d, h) {
      const c = f.color || (home() ? '#8a6a4a' : K.palette.wood), wood = M(c, 'wood'), n = 4; contact(0, 0, w, d, .3);
      for (let i = 0; i < n; i++) rb(0, h, -d / 2 + (i + .5) * d / n, w, .035, d / n - .012, wood, .01, 2);
      for (const s of [-1, 1]) { const x = s * (w / 2 - .14); rb(x, h - .05, 0, .06, .06, d * .9, wood, .01); rod([x, h - .06, d * .32], [x, FY, d * .42], .028, wood, .022); rod([x, h - .06, -d * .32], [x, FY, -d * .42], .028, wood, .022); rb(x, h * .35, 0, .03, .03, d * .7, wood, .008); }
      rb(0, h * .35, 0, w - .3, .03, .03, wood, .008);
      if (home()) { cushion(-w * .22, h + .07, 0, .42, .1, d * .86, M(shade(accentOf(), .1), 'fabric', { u: 3 })); book(w * .24, h + .0175, 0, .18, .24, '#4f6d8f', .3); }
    };
    F.lamp = function (f, w, d, h) {
      const H = Math.min(h, 1.68), br = home() ? brass() : M('#8b9088', 'metal'), c = f.color || '#f1e3c2'; contact(0, 0, .34, .34, .3, true);
      lathe([[.0001, 0], [.15, 0], [.16, .012], [.15, .026], [.03, .04], [.014, .06]], 0, FY, 0, 1, 1, iron(), 28); cylb(0, FY + .05, 0, .011, H - .34, br, null, 12);
      ball(0, H * .56, 0, .02, .02, .02, br); lathe([[.2, 0], [.15, .3]], 0, H - .3, 0, 1, 1, shadeMat(c), 30); torus(0, H - .3, 0, .2, .004, br, 0, Math.PI / 2); torus(0, H, 0, .15, .004, br, 0, Math.PI / 2);
      ball(0, H - .14, 0, .04, .05, .04, bulb()); rod([.06, H - .28, 0], [.06, H - .44, 0], .0018, br); ball(.06, H - .45, 0, .008, .008, .008, br);
      K.lamp(0, H - .18, 0, '#ffc98a', 20, 7.5);
    };
    F.cat = function (f, w, d) {
      // 一只团着打盹的橘猫
      const c = /橘|orange/.test(f.name || '') || !f.color ? '#e3a15c' : f.color, fur = M(c, 'velvet'), cream = M('#fbf1df', 'velvet'), pink = M('#f2a0ae', 'velvet'), y = FY; contact(0, 0, .5, .4, .24, true);
      ball(0, y + .1, 0, .2, .105, .15, fur, .2); ball(.04, y + .07, .09, .1, .05, .06, cream, .2);
      ball(.17, y + .13, .08, .085, .078, .08, fur); ball(.21, y + .11, .12, .04, .03, .035, cream);
      for (const s of [-1, 1]) { put('cone8', () => new T.ConeGeometry(1, 1, 8), fur, .16 + s * .012, y + .215, .08 + s * .055, .03, .055, .022, 0, 0, s * -.15); put('cone8', () => new T.ConeGeometry(1, 1, 8), pink, .168 + s * .012, y + .208, .083 + s * .055, .016, .035, .01); rb(.225, y + .145, .1 + s * .032, .004, .004, .022, M('#3a2d22', 'matte'), .002, 1, s * .3); }
      ball(.248, y + .115, .125, .008, .006, .008, pink);
      tube([[-.16, y + .06, .02], [-.24, y + .05, .1], [-.16, y + .045, .2], [.0, y + .04, .2], [.1, y + .04, .17]], .024, fur, 20, 8);
      for (let i = 0; i < 4; i++) rb(-.1 + i * .06, y + .2 - Math.abs(i - 1.5) * .012, 0, .018, .006, .16, M(shade(c, -.25), 'velvet'), .003, 2, .2);
      for (const s of [0, 1]) ball(.12 + s * .06, y + .028, .16, .03, .02, .028, cream);
    };

    // ══ 阳台 ═══════════════════════════════════════════════════
    F.rattan = function (f, w, d) {
      // 藤编圆椅：藤条底座 + 斜着的藤碗 + 一只厚坐垫
      const c = f.color || '#c9a66b', cane = M(c, 'matte', { roughness: .6 }), weave = M(c, 'rattan', { u: 9, side: T.DoubleSide }), R = Math.min(w, d) * .5; contact(0, 0, w, d, .36, true);
      torus(0, FY + .02, 0, R * .66, .018, cane, 0, Math.PI / 2); torus(0, .34, 0, R * .5, .018, cane, 0, Math.PI / 2);
      for (let i = 0; i < 10; i++) { const a = i / 10 * 6.283, b = a + .5; rod([Math.cos(a) * R * .66, FY + .02, Math.sin(a) * R * .66], [Math.cos(b) * R * .5, .34, Math.sin(b) * R * .5], .011, cane); }
      const tilt = .3, ax = Math.sin(tilt), ay = Math.cos(tilt), BR = R * 1.02;   // 碗口朝前上方斜着
      lathe([[.0001, 0], [.4, .03], [.72, .16], [.93, .38], [1, .62], [.97, .63], [.9, .4], [.7, .19], [.4, .06], [.0001, .03]], 0, .3, .02, BR, BR, weave, 30, 0, tilt);
      torus(0, .3 + ay * .625 * BR, .02 + ax * .625 * BR, BR, .024, cane, 0, tilt - Math.PI / 2);
      cushion(0, .3 + ay * .3 * BR, .02 + ax * .3 * BR, R * 1.45, .16, R * 1.4, M('#f6efe0', 'linen', { u: 4 }), 0, tilt); pillow(0, .3 + ay * .62 * BR + .08, -R * .5, R * .9, .16, R * .8, M(shade(accentOf(), .15), 'knit', { u: 4 }), 0, .95);
      const knit = M(shade(accentOf(), .45), 'knit', { u: 5 }); rb(R * .62, .56, .2, .05, .3, .4, knit, .02, 2, 0, 0, -.5);
    };
    F.clothesline = function (f, w, d) {
      // 落地晾衣架：两根立柱各带一根横担，中间两根晾杆，挂着她的衣服
      const along = d >= w, L = along ? d : w, st = steel(), X = (u, v) => along ? [v, u] : [u, v], top = 1.72;
      const P3 = (u, y, v) => { const p = X(u, v); return [p[0], y, p[1]]; };
      for (const s of [-1, 1]) { const u = s * (L / 2 - .08); let p = P3(u, 0, 0); cylb(p[0], FY, p[2], .018, top, st, null, 12); rod(P3(u, top - .02, -.26), P3(u, top - .02, .26), .014, st); rod(P3(u, FY + .012, -.3), P3(u, FY + .012, .3), .016, st); rod(P3(u, .5, 0), P3(u, top - .1, -.2), .008, st); rod(P3(u, .5, 0), P3(u, top - .1, .2), .008, st); }
      for (const v of [-.22, .22]) rod(P3(-L / 2 + .08, top - .02, v), P3(L / 2 - .08, top - .02, v), .01, st);
      const clothes = [['dress', '#7fb2e0', .46, .74], ['tee', '#fbf8f1', .44, .5], ['towel', '#f6b9c6', .36, .6], ['tee', '#f7e3a8', .42, .48], ['skirt', '#a9c8e6', .4, .42], ['towel', '#fbf8f1', .34, .56], ['socks', '#f29ab0', .22, .24]];
      const n = Math.min(clothes.length, Math.max(3, Math.floor((L - .5) / .5)));
      for (let i = 0; i < n; i++) {
        const q = clothes[i], u = -L / 2 + .42 + i * (L - .84) / Math.max(1, n - 1), v = i % 2 ? .22 : -.22, p = P3(u, top - .06 - q[3] / 2, v);
        const m = pic('cloth:' + q[0] + q[1], 256, 256, (g, W, H) => {
          g.clearRect(0, 0, W, H); g.fillStyle = q[1]; g.strokeStyle = 'rgba(0,0,0,.14)'; g.lineWidth = 3;
          if (q[0] === 'dress') { g.beginPath(); g.moveTo(96, 8); g.lineTo(160, 8); g.lineTo(186, 40); g.lineTo(164, 60); g.lineTo(160, 104); g.lineTo(232, 244); g.lineTo(24, 244); g.lineTo(96, 104); g.lineTo(92, 60); g.lineTo(70, 40); g.closePath(); g.fill(); g.stroke(); g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(100, 100); g.lineTo(156, 100); g.lineTo(188, 236); g.lineTo(68, 236); g.closePath(); g.fill(); g.fillRect(96, 8, 64, 16); g.fillStyle = q[1]; g.fillRect(92, 96, 72, 12); }
          else if (q[0] === 'tee') { g.beginPath(); g.moveTo(84, 14); g.quadraticCurveTo(128, 44, 172, 14); g.lineTo(244, 54); g.lineTo(214, 106); g.lineTo(186, 92); g.lineTo(186, 244); g.lineTo(70, 244); g.lineTo(70, 92); g.lineTo(42, 106); g.lineTo(12, 54); g.closePath(); g.fill(); g.stroke(); g.fillStyle = 'rgba(127,178,224,.8)'; g.beginPath(); g.ellipse(128, 138, 34, 20, -.15, 0, 7); g.fill(); }
          else if (q[0] === 'skirt') { g.beginPath(); g.moveTo(84, 10); g.lineTo(172, 10); g.lineTo(240, 240); g.lineTo(16, 240); g.closePath(); g.fill(); g.stroke(); g.strokeStyle = 'rgba(255,255,255,.6)'; for (let k = 0; k < 7; k++) { g.beginPath(); g.moveTo(92 + k * 12, 14); g.lineTo(34 + k * 32, 238); g.stroke(); } g.fillStyle = '#ffffff'; g.fillRect(84, 10, 88, 16); }
          else if (q[0] === 'socks') { for (const ox of [30, 140]) { g.beginPath(); g.roundRect(ox, 8, 56, 170, 16); g.fill(); g.beginPath(); g.roundRect(ox, 150, 96, 60, 28); g.fill(); g.fillStyle = '#ffffff'; g.fillRect(ox, 8, 56, 26); g.fillStyle = q[1]; } }
          else { g.beginPath(); g.roundRect(14, 4, 228, 248, 8); g.fill(); g.stroke(); g.fillStyle = 'rgba(255,255,255,.5)'; for (const y of [26, 212]) g.fillRect(14, y, 228, 14); }
          for (let k = 0; k < 2200; k++) { g.fillStyle = k % 2 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.035)'; g.fillRect(noise(k * 1.3) * W, noise(k * 1.7 + 4) * H, 2, 2); }
        }, { alpha: true, cut: true, rough: .95 });
        card(p[0], p[1], p[2], q[2], q[3], m, along ? Math.PI / 2 : 0, 0, (noise(i + 3) - .5) * .06);
        for (const k of [-1, 1]) { const c2 = P3(u + k * q[2] * .28, top - .05, v); rb(c2[0], c2[1], c2[2], along ? .012 : .018, .05, along ? .018 : .012, M(['#f6c64a', '#e8503a', '#7fb2e0'][(i + k + 3) % 3], 'plastic'), .004); }
      }
    };
    function planterPot(r, hgt, c, wicker) { if (wicker) basket(0, FY, 0, r, hgt, c); else { lathe([[.0001, 0], [.72, 0], [.76, .04], [1, .96], [1.03, 1], [.92, 1], [.9, .93], [.0001, .9]], 0, FY, 0, r, hgt, M(c || '#e9dfd0', 'ceramic'), 30); cylb(0, FY, 0, r * .86, .014, M(shade(c || '#e9dfd0', -.15), 'ceramic'), null, 24); } cylb(0, FY + hgt * .9, 0, r * .9, .012, M('#5a4334', 'soil', { u: 2 }), null, 22); }
    F.bigplant = function (f, w, d) {
      const name = f.name || '', s = seedOf(f), kind = /龟背/.test(name) ? 'monstera' : /琴叶|榕/.test(name) ? 'fiddle' : /竹/.test(name) ? 'bamboo' : ['frond', 'fiddle', 'monstera'][s % 3], r = Math.min(.27, Math.min(w, d) * .4), ph = kind === 'fiddle' ? .36 : .32, stem = M('#5f8f4f', 'matte'), top = FY + ph * .9;
      contact(0, 0, w, d, .34, true); planterPot(r, ph, home() ? (f.color || '#e9dfd0') : '#d9d4c8', kind === 'fiddle');
      if (kind === 'monstera') for (let i = 0; i < 11; i++) { const a = i * 2.4 + s, l = .34 + noise(s + i) * .34, hgt = .35 + noise(s + i * 3) * .55, tx = Math.cos(a) * l, tz = Math.sin(a) * l; tube([[Math.cos(a) * .04, top, Math.sin(a) * .04], [tx * .35, top + hgt * .7, tz * .35], [tx, top + hgt, tz]], .009, stem, 10, 6); leaf('monstera', tx * .92, top + hgt - .01, tz * .92, .36 + noise(s + i * 5) * .16, .3 + noise(s + i * 7) * .12, Math.atan2(tx, tz), .05 + noise(s + i * 9) * .5, 0); }
      else if (kind === 'fiddle') { const bark = M('#7a5c46', 'matte'); tube([[0, top, 0], [.04, top + .45, .02], [-.03, top + .9, -.02], [.02, top + 1.3, 0]], .022, bark, 18, 8); for (let i = 0; i < 17; i++) { const t = .32 + i / 17 * .7, a = i * 2.4 + s, px = [.04, -.03, .02][Math.min(2, Math.floor(t * 3 - .9 < 0 ? 0 : t * 3 - .9))] * .6, y = top + t * 1.3; leaf('fiddle', px + Math.cos(a) * .02, y, Math.sin(a) * .02, .3 + noise(s + i) * .12, .2 + noise(s + i * 3) * .06, a, .25 + (i / 17) * .75, 0); } }
      else if (kind === 'bamboo') { for (let i = 0; i < 6; i++) { const x = (noise(s + i) - .5) * r * 1.1, z = (noise(s + i * 3) - .5) * r * 1.1, hgt = 1.2 + noise(s + i * 5) * .6; cylb(x, top, z, .013, hgt, M('#8fb568', 'satin'), .009, 8); for (let k = 1; k < 6; k++) { cylb(x, top + hgt * k / 6, z, .016, .008, M('#6f9550', 'satin'), null, 8); if (k > 2) for (let q = 0; q < 3; q++) leaf('blade', x, top + hgt * k / 6, z, .24, .04, i + k * 1.7 + q * 2.1, .2 - q * .25, 0, '#e6f7d0'); } } }
      else for (let i = 0; i < 13; i++) leaf('frond', 0, top, 0, .62 + noise(s + i) * .4, .26, i * .52 + s, 1.2 - (i % 4) * .22, 0);
    };
    F.planter = F.bigplant;
    F.pothos = function (f, w, d) {
      const wood = M(woodOf('#b98a5e'), 'wood'), stem = M('#5f8f4f', 'matte'), pt = .5; contact(0, 0, w, d, .28, true);
      cylb(0, pt - .025, 0, .17, .025, wood, null, 24); for (let i = 0; i < 3; i++) { const a = i / 3 * 6.283 + .5; rod([Math.cos(a) * .1, pt - .03, Math.sin(a) * .1], [Math.cos(a) * .17, FY, Math.sin(a) * .17], .016, wood, .011); }
      lathe([[.0001, 0], [.085, 0], [.12, .15], [.126, .16], [.11, .16], [.0001, .148]], 0, pt, 0, 1, 1, M(f.color || '#efe4d3', 'ceramic'), 24);
      for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283 + .3, l = .2 + noise(i + 2) * .42, ex = Math.cos(a) * .17, ez = Math.sin(a) * .17; tube([[0, pt + .15, 0], [Math.cos(a) * .1, pt + .22, Math.sin(a) * .1], [ex, pt + .1, ez], [ex * 1.08, pt + .1 - l, ez * 1.08]], .005, stem, 14, 5); for (let k = 0; k < 5; k++) leaf('pothos', ex * 1.06, pt + .1 - l * k / 4.6, ez * 1.06, .11, .085, a + (k % 2 ? .8 : -.8), -1.0 + noise(k + i) * .4, 0); }
      for (let i = 0; i < 9; i++) leaf('pothos', 0, pt + .15, 0, .13 + noise(i) * .05, .1, i * .7, .35 + noise(i + 5) * .8, 0);
    };
    F.succulent = function (f, w, d) {
      contact(0, 0, w, d, .22, true); lathe([[.0001, 0], [.1, 0], [.15, .07], [.155, .1], [.14, .1], [.0001, .09]], 0, FY, 0, 1, 1, M(f.color || '#e1d6c4', 'ceramic'), 24); cylb(0, FY + .09, 0, .138, .006, M('#d9d0c0', 'soil', { u: 2 }), null, 20);
      for (const [px, pz, sc, tint] of [[0, 0, 1, '#ffffff'], [.07, .04, .6, '#e9d9f2'], [-.06, .06, .55, '#d9f0d2'], [-.03, -.07, .5, '#f6dfe6']]) for (let i = 0; i < 14; i++) leaf('round', px, FY + .1, pz, (.045 + (i % 3) * .016) * sc, .04 * sc, i * 2.4, .15 + (i % 5) * .26, 0, tint);
    };
    F.flowers = function (f, w, d) {
      const isHome = home(), terra = M(isHome ? (f.color || '#c97b5a') : '#c9967a', 'matte', { roughness: .8 }), stem = M('#5f8f4f', 'matte'), cols = [['#f29ab0', '#ffd35a'], ['#ffffff', '#ffd35a'], ['#e8503a', '#3a2d22']]; contact(0, 0, w, d, .26, true);
      const spots = [[-w * .16, -d * .08, 1], [w * .2, -d * .14, .78], [w * .06, d * .22, .66]];
      spots.forEach(([x, z, s], pi) => {
        lathe([[.0001, 0], [.07, 0], [.1, .13], [.108, .14], [.108, .17], [.095, .17], [.0001, .15]], x, FY, z, s, s, terra, 22); cylb(x, FY, z, .09 * s, .01, terra, null, 18);
        for (let i = 0; i < 6; i++) { const a = i * 1.05 + pi, l = (.2 + noise(pi * 9 + i) * .16) * s, tx = x + Math.cos(a) * l * .45, tz = z + Math.sin(a) * l * .45, ty = FY + .16 * s + l; rod([x, FY + .15 * s, z], [tx, ty, tz], .0045, stem); for (let k = 0; k < 7; k++) leaf('petal', tx, ty, tz, .05 * s, .032 * s, k / 7 * 6.283, .12, 0, cols[pi][0]); bud(tx, ty + .008, tz, .014 * s, M(cols[pi][1], 'matte')); leaf('pothos', x, FY + .16 * s, z, .1 * s, .07 * s, a + .5, .5, 0); }
      });
    };
    F.flowerbuckets = function (f, w, d) {
      if (/汉服|衣/.test(f.name || '')) {   // 千问阳台上晾着的那件汉服：一副衣架 + 一件袍子
        const ir = iron(); contact(0, 0, w, d, .24); for (const s of [-1, 1]) { rod([s * w * .42, FY, 0], [s * w * .42, 1.7, 0], .014, ir); rod([s * w * .42, FY + .01, -d * .4], [s * w * .42, FY + .01, d * .4], .014, ir); } rod([-w * .46, 1.7, 0], [w * .46, 1.7, 0], .012, ir);
        card(0, 1.08, 0, w * 1.05, 1.2, pic('hanfu', 256, 320, (g, W, H) => { g.clearRect(0, 0, W, H); g.fillStyle = '#e6eefb'; g.beginPath(); g.moveTo(0, 20); g.lineTo(W, 20); g.lineTo(W, 110); g.lineTo(188, 100); g.lineTo(206, 312); g.lineTo(50, 312); g.lineTo(68, 100); g.lineTo(0, 110); g.closePath(); g.fill(); g.fillStyle = '#4f6fae'; g.beginPath(); g.moveTo(104, 20); g.lineTo(152, 20); g.lineTo(132, 150); g.lineTo(120, 150); g.closePath(); g.fill(); g.fillRect(64, 150, 128, 18); g.fillRect(0, 96, 26, 14); g.fillRect(W - 26, 96, 26, 14); g.fillRect(50, 296, 156, 16); }, { alpha: true, cut: true, rough: .95 })); return;
      }
      contact(0, 0, w, d, .28); const zinc = M('#b9c0c2', 'metal', { roughness: .5 }), sets = [['#f29ab0', '#f6c9d4', '#ffffff'], ['#f6c64a', '#ffffff', '#f2a35a'], ['#c9a6f0', '#ffffff', '#f29ab0']];
      for (let b = 0; b < 3; b++) { const x = -w * .32 + b * w * .32, s = .9 + (b % 2) * .15; lathe([[.0001, 0], [.09, 0], [.12, .26], [.125, .27], [.112, .27], [.0001, .02]], x, FY, 0, s, s, zinc, 22); torus(x, FY + .2 * s, 0, .112 * s, .004, zinc, 0, Math.PI / 2); for (let i = 0; i < 9; i++) { const a = i * 2.4 + b, l = .3 + noise(b * 7 + i) * .25, tx = x + Math.cos(a) * l * .3, tz = Math.sin(a) * l * .3, ty = FY + .27 * s + l; rod([x, FY + .1, 0], [tx, ty, tz], .004, M('#5f8f4f', 'matte')); bud(tx, ty, tz, .04, M(sets[b][i % 3], 'matte', { roughness: .7 }), .034); if (i % 2) leaf('blade', x, FY + .3, 0, l * .9, .05, a + 1, 1.15, 0); } }
    };

    // ══ 各人自己的东西 ═══════════════════════════════════════════
    F.easel = function (f, w, d, h) {
      const wood = M('#b98a5e', 'wood'), H = Math.min(h, 1.9); contact(0, 0, w, d, .24);
      rod([-w * .46, FY, d * .35], [-w * .07, H, -d * .1], .02, wood); rod([w * .46, FY, d * .35], [w * .07, H, -d * .1], .02, wood); rod([0, H * .82, -d * .1], [0, FY, -d * .6], .02, wood);
      rb(0, H * .4, d * .16, w * .96, .04, .12, wood, .01, 1, 0, -.16); rb(0, H * .66, d * .08, w * .86, H * .5, .03, M('#fbf8f0', 'paper'), .004, 1, 0, -.16); card(0, H * .66, d * .08 + .017, w * .82, H * .47, artMat(/故事|分镜/.test(f.name || '') ? 'notes' : 'cloud'), 0, -.16);
      for (let i = 0; i < 4; i++) rod([-w * .3 + i * .08, H * .425, d * .2], [-w * .2 + i * .08, H * .44, d * .26], .005, M(['#e8503a', '#3f6fb5', '#f2c14e', '#b98a5e'][i], 'paint'));
    };
    F.bookpile = function (f, w, d) {
      contact(0, 0, w, d, .24); const piles = f.piles || [[.05, .05, 8], [.45, .1, 5]];
      piles.forEach((p, pi) => { const x = -w / 2 + p[0] * w + .12, z = -d / 2 + p[1] * d + .14; for (let i = 0; i < p[2]; i++) book(x + (noise(pi * 9 + i) - .5) * .03, FY + i * .033, z + (noise(pi * 5 + i) - .5) * .03, .2 - noise(i) * .04, .27 - noise(i + 3) * .05, BOOKS[(pi * 5 + i * 3) % BOOKS.length], (noise(pi + i * 7) - .5) * .5, .031); if (pi === 0) mug(x, FY + p[2] * .033, z, '#f6f1e6'); });
    };
    F.crate = function (f, w, d, h) {
      const name = f.name || ''; contact(0, 0, w, d, .3);
      if (/工具/.test(name)) { const red = M('#c8443a', 'paint'); rb(0, FY + .13, 0, w, .26, d, red, .02, 2); rb(0, FY + .29, 0, w + .01, .07, d + .01, M('#b03a32', 'paint'), .02, 2); for (const s of [-1, 1]) rb(s * w * .28, FY + .2, d / 2 + .008, .05, .07, .014, steel(), .006); tube([[-w * .2, FY + .32, 0], [-w * .2, FY + .4, 0], [w * .2, FY + .4, 0], [w * .2, FY + .32, 0]], .012, iron(), 16, 8); return; }
      const c = f.color || '#c9a47c', wood = M(c, 'wood'), H = Math.min(h, .5);
      rb(0, FY + .012, 0, w, .024, d, wood, .006); for (let i = 0; i < 3; i++) { const y = FY + .07 + i * (H - .1) / 2; for (const s of [-1, 1]) { rb(0, y, s * (d / 2 - .012), w, .075, .022, wood, .006); rb(s * (w / 2 - .012), y, 0, .022, .075, d - .03, wood, .006); } } for (const sx of [-1, 1]) for (const sz of [-1, 1]) rbb(sx * (w / 2 - .028), FY, sz * (d / 2 - .028), .03, H, .03, wood, .006);
      if (/玩偶/.test(name) || home()) { const cols = ['#e9c9a0', '#f6b9c6', '#b9d6f0', '#fff1c8']; for (let i = 0; i < 4; i++) { const x = (i % 2 - .5) * w * .42, z = ((i / 2 | 0) - .5) * d * .4, m = M(cols[i], 'velvet'); ball(x, FY + H * .7, z, .1, .1, .09, m); ball(x, FY + H * .7 + .15, z, .08, .078, .075, m); for (const s of [-1, 1]) { ball(x + s * .06, FY + H * .7 + .22, z, .03, .03, .02, m); ball(x + s * .028, FY + H * .7 + .165, z + .068, .008, .008, .008, M('#2c2f33', 'ceramic')); } } whalePlush(0, FY + H * .9, d * .05, .4); }
    };
    F.fishtank = function (f, w, d, h) {
      const c = home() ? woodOf('#6b513d') : K.palette.wood, wood = M(c, 'wood'), H = Math.min(h, 1.4), sh = H * .48, th = H - sh - .04, blk = M('#24272b', 'plastic'); contact(0, 0, w, d, .4);
      rb(0, .04 + (sh - .04) / 2, 0, w, sh - .04, d, wood, .012, 2); rb(0, .03, 0, w - .06, .06, d - .06, M(shade(c, -.3), 'wood'), .004); for (const s of [-1, 1]) { rb(s * w * .24, sh * .52, d / 2 + .004, w * .46, sh - .14, .016, M(shade(c, .1), 'wood'), .006); ball(s * .04, sh * .6, d / 2 + .02, .012, .012, .01, brass()); }
      rb(0, sh + .02, 0, w - .02, .04, d - .02, blk, .008); rb(0, sh + .065, 0, w - .06, .05, d - .06, M('#e6dcc6', 'soil', { u: 3 }), .01, 2);
      rb(0, sh + .04 + th / 2, 0, w - .05, th - .02, d - .05, M('#8fd0de', 'water', { u: 1, transparent: true, opacity: .34, depthWrite: false, ud: { noCast: true } }), .004); rb(0, sh + .04 + th / 2, 0, w - .03, th, d - .03, clear('#e6f6f8', .16), .006);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) rbb(sx * (w / 2 - .022), sh + .04, sz * (d / 2 - .022), .014, th, .014, blk, .004);
      rb(0, H - .012, 0, w - .01, .05, d - .01, blk, .012, 2); rb(0, H - .04, 0, w - .12, .006, d * .3, K.glow('tank', { color: '#eafcff', emissive: '#aee9ff' }, 1.4, 3), .002); K.lamp(0, H - .2, 0, '#bfeaff', 5, 3.5);
      for (let i = 0; i < 9; i++) leaf(i % 3 ? 'blade' : 'frond', (noise(i + 2) - .5) * (w - .2), sh + .09, (noise(i + 6) - .5) * (d - .16), th * (.4 + noise(i) * .45), .05, i * 1.3, 1.35, 0);
      for (let i = 0; i < 3; i++) P.rock((noise(i + 12) - .5) * (w - .3), sh + .1, (noise(i + 16) - .5) * (d - .2), .05, M('#a8a297', 'matte'), i * 5);
      for (let i = 0; i < 6; i++) { const x = (noise(i + 22) - .5) * (w - .26), y = sh + .14 + noise(i + 26) * (th - .22), z = (noise(i + 29) - .5) * (d - .2), yaw = noise(i + 31) * 6.283, col = M(['#f28b3c', '#f6f1ea', '#e8503a', '#f6c64a'][i % 4], 'ceramic'); ball(x, y, z, .045, .028, .02, col, yaw); ball(x - Math.cos(yaw) * .055, y, z + Math.sin(yaw) * .055, .026, .03, .006, col, yaw); }
    };

    // 店铺那一份（interior-kit-shops.js）接着用这些小物件
    Object.assign(P, { bookRow, book, mug, vase, potted, basket, candle, legs4, shelving, photoFrame, tableLamp, bulb, shadeMat, brass, chrome, steel, iron, white, home, woodOf, accentOf, seedOf, BOOKS });
    // 店里也用这一套的通用件（颜色跟着各家店的调色板）
    ['chair', 'stool', 'sofa', 'bench', 'bigplant', 'flowers', 'flowerbuckets', 'lamp', 'cat', 'roundtable', 'rug'].forEach(k => kit.shop.add(k));
  });
})();
