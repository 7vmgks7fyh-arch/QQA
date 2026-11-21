// 精细版的店铺（2026-11-11）· 下半：店里的家具和货 —— 货架（书、颜料、快递、面包、零食、药、瓶罐、盆栽）、
// 收银台、咖啡 / 奶茶 / 煮面的吧台、冷柜、菜摊、木筐、影厅座椅、吊灯、理发椅、阅览长桌、蛋糕柜、爆米花机……
// 坐标系和家里的家具一样：原点在占地中心的地面，背面朝 −z（店员那一侧），顾客在 +z。
(function () {
  'use strict';
  (window.__InteriorKitParts = window.__InteriorKitParts || []).push(function (K, kit) {
    const T = K.T, P = kit.P, F = kit.furniture, noise = K.noise;
    const { rb, rbb, cyl, cylb, cylH, ball, dome, rod, lathe, tube, torus, pillow, cushion, flat, card, frustum, M, clear, pic, leaf, contact, shade, put, bud, bookRow, book, mug, vase, potted, basket, candle, bulb, brass, chrome, steel, iron, white, home, textMat, hash, seedOf } = P;
    const FY = P.FY;
    const lum = c => { const k = new T.Color(c); return .3 * k.r + .59 * k.g + .11 * k.b; };
    const bodyM = c => lum(c) > .55 ? M(c, 'paint') : M(c, 'wood');
    const HUE = t => '#' + new T.Color().setHSL(((t % 1) + 1) % 1, .62, .56).getHexString();
    const flipped = fn => { const keep = K.ownerMatrix.clone(); K.ownerMatrix.multiply(new T.Matrix4().makeRotationY(Math.PI)); try { fn(); } finally { K.ownerMatrix.copy(keep); } };
    const PACK = ['#e8503a', '#f2c14e', '#5f9a6a', '#3f6fb5', '#f29ab0', '#f28b3c', '#8a6fa0', '#7fb2e0'], JAR = ['#b9783a', '#e9c9a0', '#8a5a34', '#c9503a', '#f3e6c9', '#5f7f6a', '#d9b58a', '#7fa8a0'];

    // ── 一格货架上摆什么 ──
    function fill(goods, x0, x1, y, rh, zF, dep, seed) {
      const wd = x1 - x0; if (wd < .08) return;
      if (goods === 'books') { bookRow(x0 + .01, x1 - .01, y, zF - dep * .5 + .012, dep, rh * .86, seed * 13); return; }
      if (goods === 'paint') {   // 颜料：按色相一路排过去的管子和罐子
        const n = Math.floor(wd / .075);
        for (let i = 0; i < n; i++) { const x = x0 + .045 + i * (wd - .09) / Math.max(1, n - 1), c = HUE(i / n + seed * .013);
          if ((seed + i) % 3 === 0) { cylb(x, y, zF - .06, .027, rh * .5, M(c, 'plastic'), null, 8); cylb(x, y + rh * .5, zF - .06, .02, .025, M('#f4f5f3', 'plastic'), null, 8); }
          else { rb(x, y + rh * .26, zF - .05, .05, rh * .52, .035, M(c, 'paint'), 0); rb(x, y + rh * .3, zF - .0315, .05, rh * .14, .002, M('#fbf8f0', 'paper'), 0); rb(x, y + rh * .55, zF - .05, .03, .03, .03, M('#f4f5f3', 'plastic'), 0); } }
        return;
      }
      if (goods === 'parcels') {   // 快递：大小不一的纸箱，贴着胶带和面单
        let x = x0 + .03, i = 0;
        while (x < x1 - .12 && i < 20) { const bw = .16 + noise(seed + i * 3) * .2, bh = Math.min(rh - .06, .12 + noise(seed + i * 5) * .2), bd = Math.min(dep, .2 + noise(seed + i * 7) * .14), c = ['#c9a57a', '#b98f62', '#d6b88c'][(seed + i) % 3]; if (x + bw > x1 - .02) break;
          rb(x + bw / 2, y + bh / 2, zF - bd / 2 - .01, bw, bh, bd, M(c, 'paper'), .004); rb(x + bw / 2, y + bh / 2, zF - .009, .035, bh, .001, M('#e9d9b6', 'paper'), 0); rb(x + bw * .72, y + bh * .6, zF - .0085, .06, .04, .001, M('#fbf8f0', 'paper'), 0); x += bw + .025; i++; }
        return;
      }
      if (goods === 'bread') {     // 面包：木托盘上的法棍、小圆包、吐司、可颂
        rb((x0 + x1) / 2, y + .012, zF - dep / 2, wd - .04, .024, dep - .02, M('#c9a274', 'wood'), .006); const n = Math.floor(wd / .17);
        for (let i = 0; i < n; i++) { const x = x0 + .1 + i * (wd - .2) / Math.max(1, n - 1), k = (seed + i) % 4, cr = M(['#c98f4a', '#b97a3a', '#d9a55a', '#e0b46a'][k], 'matte', { roughness: .7 });
          if (k === 0) ball(x, y + .06, zF - dep * .5, .05, .04, .11, cr, .3); else if (k === 1) { ball(x, y + .065, zF - dep * .32, .058, .045, .058, cr); ball(x, y + .065, zF - dep * .7, .058, .045, .058, cr); } else if (k === 2) rb(x, y + .075, zF - dep * .5, .1, .1, dep * .7, cr, .03, 2); else { ball(x, y + .05, zF - dep * .36, .065, .03, .045, cr, .6); ball(x, y + .05, zF - dep * .72, .065, .03, .045, cr, -.4); } }
        return;
      }
      if (goods === 'flowers') { const n = Math.max(2, Math.floor(wd / .2)); for (let i = 0; i < n; i++) potted(x0 + .1 + i * (wd - .2) / Math.max(1, n - 1), y, zF - dep * .5, 1, ['succulent', 'fern', 'pothos'][(seed + i) % 3], ['#e9dfd0', '#c9805a', '#f3efe6'][(seed + i) % 3]); return; }
      const n = Math.floor(wd / (goods === 'snacks' ? .1 : .085));
      for (let i = 0; i < n; i++) {
        const x = x0 + .05 + i * (wd - .1) / Math.max(1, n - 1), k = (seed * 7 + i * 5) % 8;
        if (goods === 'snacks') { const bh = rh * (.5 + (k % 3) * .1); rb(x, y + bh / 2, zF - .045, .085, bh, .05, M(PACK[k], 'paint'), 0, 1, 0, -.06); rb(x, y + bh * .55, zF - .019, .06, bh * .24, .002, M('#fbf8f0', 'paper'), 0, 1, 0, -.06); }
        else if (goods === 'meds') { const c = ['#ffffff', '#e6f3ee', '#ffffff', '#dfeef6'][k % 4], st = ['#2e9a6a', '#3f6fb5', '#e8503a', '#f2c14e'][k % 4]; for (let q = 0; q < 2; q++) { rb(x, y + .03 + q * .06, zF - .05, .075, .056, .08, M(c, 'paper'), 0); rb(x, y + .03 + q * .06, zF - .009, .075, .016, .001, M(st, 'paint'), 0); } }
        else if (goods === 'bottles') { const bh = rh * (.45 + (k % 3) * .1); cylb(x, y, zF - .055, .028, bh, M(['#6b5b95', '#f2c14e', '#7fa8a0', '#e58aa0', '#f4f5f3', '#3f6fb5', '#5f9a6a', '#f28b3c'][k], 'plastic'), null, 8); cylb(x, y + bh, zF - .055, .011, .035, M('#f4f5f3', 'plastic'), null, 6); }
        else if (k % 3 === 0) { rb(x, y + rh * .3, zF - .05, .07, rh * .6, .07, M(JAR[k], 'paper'), 0); rb(x, y + rh * .34, zF - .014, .05, rh * .2, .002, M('#fbf8f0', 'paper'), 0); }
        else { cylb(x, y, zF - .055, .032, rh * .42, clear(JAR[k], .75), null, 8); cylb(x, y + rh * .42, zF - .055, .034, .02, M(k % 2 ? '#b98a5e' : '#2b2e31', 'paint'), null, 8); }
      }
    }
    function shopShelf(f, w, d, h) {
      const goods = f.goods || 'jars', c = f.color || K.palette.wood, both = !!f.both, rack = goods === 'parcels', hh = Math.min(h, 2.5), t = .026, seed = seedOf(f);
      const m = rack ? M('#8f979d', 'metal', { roughness: .5 }) : bodyM(c), shelfM = rack ? M('#b9c0c4', 'metal', { roughness: .5 }) : m;
      contact(0, 0, w, d, .4);
      if (rack) { for (const sx of [-1, 1]) for (const sz of [-1, 1]) rbb(sx * (w / 2 - .02), FY, sz * (d / 2 - .02), .035, hh, .035, m, .006); }
      else { rb(0, .04, 0, w - .04, .08, d - .04, M(shade(c, -.3), 'paint'), .004); for (const sx of [-1, 1]) rb(sx * (w / 2 - t / 2), hh / 2 + .04, 0, t, hh - .08, d, m, .006); rb(0, hh - t / 2, 0, w + .016, t, d + .01, m, .008); rb(0, hh / 2 + .04, both ? 0 : -d / 2 + .008, w - .04, hh - .1, .012, bodyM(shade(c, lum(c) > .55 ? -.05 : .14)), 0); }
      const rows = Math.max(1, Math.round((hh - .12) / .36)), rh = (hh - .1 - t) / rows, dep = Math.min(.24, (both ? d / 2 : d) - .05), zF = d / 2 - .03, cols = Math.max(1, Math.round(w / 1.15)), cw = (w - 2 * t) / cols;
      for (let j = 1; j < cols && !rack; j++) rb(-w / 2 + t + j * cw, hh / 2 + .04, 0, t * .8, hh - .1, d - .02, m, .004);
      for (let i = 0; i < rows; i++) {
        const y = .08 + i * rh; rb(0, y + t / 2, 0, w - t, t, d - .012, shelfM, .004);
        if (!rack && goods !== 'books' && goods !== 'flowers') { rb(0, y + t / 2, d / 2 - .003, w - t * 2, .03, .004, M('#fbf8f0', 'paper'), 0); if (both) rb(0, y + t / 2, -d / 2 + .003, w - t * 2, .03, .004, M('#fbf8f0', 'paper'), 0); }
        for (let j = 0; j < cols; j++) { const x0 = -w / 2 + t + j * cw + .01, x1 = x0 + cw - .02; fill(goods, x0, x1, y + t, rh - t, zF, dep, seed + i * 7 + j * 13); if (both) flipped(() => fill(goods, x0, x1, y + t, rh - t, zF, dep, seed + i * 11 + j * 17 + 5)); }
      }
      if (f.label) {   // 货架顶上的分区牌
        const lw = Math.min(w * .5, 1.0), acc = K.palette.accent, tm = textMat(f.label, acc, '#ffffff', lw / .2);
        for (const s of [-1, 1]) cylb(s * lw * .36, hh, 0, .01, .1, steel(), null, 6); rb(0, hh + .2, 0, lw + .04, .24, .03, M(acc, 'paint'), .012, 2); card(0, hh + .2, .0155, lw, .2, tm); card(0, hh + .2, -.0155, lw, .2, tm, Math.PI);
      } else if (!both && hh < 1.4) {   // 矮柜（后吧台、工具车）柜面上再摆几样
        potted(-w * .38, hh, 0, 1.1, 'pothos', '#f3efe6'); for (let i = 0; i < Math.min(6, Math.floor(w / .4)); i++) { const x = -w * .2 + i * .3; if (x > w / 2 - .12) break; cylb(x, hh, 0, .05, .13, M(JAR[(seed + i) % 8], 'paint'), null, 12); cylb(x, hh + .13, 0, .052, .02, M('#2b2e31', 'paint'), null, 12); }
      }
    }
    const homeShelf = F.shelfunit; F.shelfunit = function (f, w, d, h, o) { if (home()) homeShelf(f, w, d, h, o); else shopShelf(f, w, d, h); };

    // ── 柜台 ──
    function counter(w, d, H, c, woodTop) {
      const light = lum(c) > .55, fl = light ? M(shade(c, -.07), 'paint') : M(shade(c, .1), 'wood'); contact(0, 0, w, d, .4);
      rb(0, .05, -.01, w - .06, .1, d - .08, M('#3a3f44', 'matte'), .004); rb(0, .1 + (H - .14) / 2, 0, w, H - .14, d, bodyM(c), .012, 2);
      for (let x = -w / 2 + .05; x < w / 2 - .03; x += .075) rb(x, .1 + (H - .14) / 2, d / 2 + .006, .04, H - .22, .014, fl, .007);
      rb(0, H - .02, 0, w + .06, .04, d + .06, woodTop ? M(shade(c, -.22), 'wood') : M('#f3f1ec', 'marble'), .012, 2);
    }
    function pos(x, z, T0) {   // 收银屏、刷卡器、小票机
      const blk = M('#24272b', 'plastic'), t = K.texx('pos-ui', 256, 160, (g, W, H) => { g.fillStyle = '#17323a'; g.fillRect(0, 0, W, H); g.fillStyle = '#bfe9d8'; g.font = '600 28px ' + '"Microsoft YaHei",sans-serif'; g.fillText('欢迎光临', 18, 40); g.fillStyle = '#7fd6b8'; for (let i = 0; i < 3; i++) g.fillRect(18, 62 + i * 26, 120 + i * 30, 12); g.fillStyle = '#f6c66a'; g.fillRect(176, 100, 62, 44); }, { clamp: true });
      rb(x, T0 + .008, z, .17, .016, .14, iron(), .006, 2); rb(x, T0 + .1, z - .03, .03, .18, .02, iron(), .006); rb(x, T0 + .24, z, .32, .21, .022, blk, .012, 2, 0, -.22); card(x, T0 + .241, z + .0125, .29, .18, K.glow('pos-ui', { map: t, emissiveMap: t, emissive: '#ffffff', color: '#30343a', roughness: .3 }, .8, 1.3), 0, -.22);
      rb(x + .27, T0 + .03, z + .04, .08, .05, .13, M('#30343a', 'plastic'), .012, 2); rb(x + .27, T0 + .057, z + .02, .05, .003, .04, K.glow('pos-dot', { color: '#0e1a22', emissive: '#7fd6ff' }, .8, 1.6), 0);
      rb(x - .26, T0 + .05, z - .02, .12, .1, .15, M('#e9ebe8', 'plastic'), .014, 2); rb(x - .26, T0 + .12, z + .02, .08, .05, .002, M('#fdfcf8', 'paper'), 0, 1, 0, -.5);
    }
    F.cashier = function (f, w, d, h) {
      const c = f.color || K.palette.wood, H = Math.min(h, .96), T0 = H, px = w * .2;
      counter(w, d, H, c, lum(c) < .3); pos(px, -d * .05, T0);
      const lx = -w * .26;
      if (f.props === 'books') { for (let i = 0; i < 4; i++) book(lx + (noise(i) - .5) * .02, T0 + i * .032, 0, .22 - i * .012, .3 - i * .014, P.BOOKS[(i * 3 + 1) % P.BOOKS.length], (noise(i + 4) - .5) * .4, .03); mug(lx + .22, T0, d * .2, '#f6f1e6'); cylb(lx - .2, T0, -d * .2, .035, .1, M('#e9dfd0', 'ceramic'), null, 14); for (let i = 0; i < 4; i++) rod([lx - .2 + (noise(i) - .5) * .03, T0 + .02, -d * .2], [lx - .2 + (noise(i) - .5) * .08, T0 + .2, -d * .2 + (noise(i + 3) - .5) * .06], .004, M(['#3f6fb5', '#e8503a', '#2b2e31', '#b98a5e'][i], 'paint')); }
      else if (f.props === 'oden') {   // 关东煮：一格一格的小方锅，插着串
        const st = steel(); rb(lx, T0 + .07, 0, .56, .14, .4, st, .014, 2); rb(lx, T0 + .141, 0, .52, .004, .36, M('#b9783a', 'water', { u: 2 }), 0); rb(lx, T0 + .145, 0, .012, .012, .36, st, 0); for (const s of [-1, 1]) rb(lx + s * .13, T0 + .145, 0, .012, .012, .36, st, 0); rb(lx, T0 + .145, 0, .52, .012, .012, st, 0);
        for (let i = 0; i < 9; i++) { const x = lx - .2 + (i % 4) * .13, z = -.1 + Math.floor(i / 4) * .12; rod([x, T0 + .12, z], [x + .03, T0 + .3, z + .04], .003, M('#d9b98a', 'wood')); ball(x, T0 + .15, z, .03, .022, .03, M(['#f6efdc', '#c98f4a', '#e9c9a0', '#8a5a34'][i % 4], 'ceramic')); } }
      else if (f.props === 'scanner') { rb(lx, T0 + .02, .02, .34, .04, .3, steel(), .01, 2); rb(lx, T0 + .042, .02, .3, .004, .26, M('#2b2e31', 'satin'), 0); rb(lx + .32, T0 + .11, -.1, .06, .22, .06, M('#30343a', 'plastic'), .02, 2, 0, -.3); rb(lx + .32, T0 + .2, -.06, .08, .06, .1, M('#30343a', 'plastic'), .02, 2, 0, -.9); rb(lx + .32, T0 + .2, -.01, .05, .004, .03, K.glow('scan', { color: '#300', emissive: '#ff5a4a' }, 1.2, 2.4), 0); }
      else if (f.props === 'sample') { rb(lx, T0 + .008, .04, .36, .016, .26, M('#f6f1e4', 'paper'), .004); for (let i = 0; i < 8; i++) rb(lx - .13 + i * .037, T0 + .019, .04, .03, .004, .2, M(HUE(i / 8 + .02), 'paint'), 0); cylb(lx + .28, T0, -d * .2, .04, .11, steel(), null, 14); for (let i = 0; i < 5; i++) rod([lx + .28 + (noise(i) - .5) * .03, T0 + .03, -d * .2], [lx + .28 + (noise(i) - .5) * .1, T0 + .28, -d * .2 + (noise(i + 3) - .5) * .08], .0045, M(i % 2 ? '#b98a5e' : '#3b3f44', 'paint')); }
      else { vase(lx, T0, 0, .8, '#e9e2d4', ['#f6e0a8', '#f2b8c6', '#ffffff'], 4); cylb(lx + .26, T0, -d * .1, .05, .13, clear('#f6e3c9', .6), null, 14); cylb(lx + .26, T0 + .13, -d * .1, .052, .02, M('#b98a5e', 'wood'), null, 14); for (let i = 0; i < 6; i++) bud(lx + .26 + (noise(i) - .5) * .05, T0 + .03 + noise(i + 2) * .07, -d * .1 + (noise(i + 4) - .5) * .05, .018, M(PACK[i], 'ceramic')); }
      lathe([[.0001, 0], [.035, 0], [.04, .012], [.012, .03], [.0001, .034]], -w * .44, T0, d * .22, 1, 1, brass(), 14); ball(-w * .44, T0 + .04, d * .22, .008, .008, .008, brass());
    };
    F.cafebar = function (f, w, d, h) {
      const c = f.color || K.palette.wood, H = Math.min(h, 1.02), T0 = H, st = steel(), blk = M('#24272b', 'plastic'), dk = M('#2b2e31', 'iron');
      counter(w, d, H, c, false);
      // 半自动咖啡机：机身、杯架、两个冲煮头和手柄、蒸汽棒、接水盘
      const ex = -w * .24, ez = -d * .1; rb(ex, T0 + .2, ez, .66, .34, .42, st, .03, 2); rb(ex, T0 + .385, ez, .68, .03, .44, dk, .01, 2); rb(ex, T0 + .03, ez + .1, .62, .05, .3, dk, .01, 2); rb(ex, T0 + .058, ez + .12, .56, .006, .2, M('#8f969c', 'metal'), 0);
      for (const s of [-1, 1]) { const gx = ex + s * .16; cylb(gx, T0 + .2, ez + .2, .045, .06, dk, null, 14); cylb(gx, T0 + .17, ez + .2, .05, .03, st, null, 14); rod([gx, T0 + .185, ez + .2], [gx + s * .03, T0 + .17, ez + .36], .012, blk); mug(gx, T0 + .061, ez + .2, '#fbf8f0', .7); }
      tube([[ex + .34, T0 + .34, ez + .1], [ex + .4, T0 + .3, ez + .2], [ex + .4, T0 + .14, ez + .26]], .008, chrome(), 12, 6); for (let i = 0; i < 4; i++) mug(ex - .24 + i * .15, T0 + .4, ez - .04, ['#fbf8f0', '#f6f1e6'][i % 2], .8);
      for (let i = 0; i < 3; i++) cylH(ex - .16 + i * .16, T0 + .29, ez + .212, .022, .008, i === 1 ? K.glow('gauge', { color: '#fff', emissive: '#ffe2a0' }, .6, 1.6) : M('#fbf8f0', 'ceramic'), 'z', 12);
      // 磨豆机
      const gx = ex + .58; rb(gx, T0 + .13, ez, .16, .26, .2, blk, .03, 2); lathe([[.05, 0], [.085, .16], [.088, .17], [.0001, .17]], gx, T0 + .26, ez, 1, 1, clear('#8a5a34', .55), 16); cylb(gx, T0 + .26, ez, .048, .08, M('#4a2f1e', 'matte'), .08, 12);
      // 蛋糕罩、纸杯、糖浆、收银
      const px = w * .16; lathe([[.0001, 0], [.07, 0], [.075, .01], [.02, .03], [.02, .09], [.13, .1], [.135, .112], [.0001, .112]], px, T0, 0, 1, 1, white(), 22); for (let i = 0; i < 4; i++) ball(px + (noise(i) - .5) * .12, T0 + .14 + (i > 2 ? .04 : 0), (noise(i + 3) - .5) * .12, .05, .028, .035, M(['#d9a55a', '#c98f4a', '#e0b46a'][i % 3], 'matte'), i); put('dome', () => new T.SphereGeometry(1, 18, 7, 0, Math.PI * 2, 0, Math.PI / 2), clear('#e9f4f6', .2), px, T0 + .112, 0, .125, .16, .125); ball(px, T0 + .275, 0, .014, .014, .014, brass());
      pos(w * .38, -d * .05, T0);
      for (let s = 0; s < 2; s++) for (let i = 0; i < 5; i++) lathe([[.03, 0], [.04, .09], [.042, .094], [.038, .094]], w * .02 - s * .1, T0 + i * .018, d * .26, 1, 1, M(s ? '#fbf8f0' : '#e9d9b6', 'paper', { side: T.DoubleSide }), 12);
      for (let i = 0; i < 3; i++) { cylb(ex + .82 + i * .0, T0, ez - .14 + i * .08, .03, .2, M(['#b9783a', '#f2c14e', '#8a5a34'][i], 'plastic'), null, 10); cylb(ex + .82, T0 + .2, ez - .14 + i * .08, .008, .05, blk, null, 6); }
    };
    F.teabar = function (f, w, d, h) {
      const c = f.color || '#f2e6d6', H = Math.min(h, 1.02), T0 = H, st = steel(), acc = K.palette.accent;
      counter(w, d, H, c, false);
      for (let i = 0; i < 2; i++) { const x = -w * .36 + i * .3; cylb(x, T0, -d * .12, .11, .32, st, null, 20); cylb(x, T0 + .32, -d * .12, .115, .025, M('#2b2e31', 'iron'), null, 20); ball(x, T0 + .36, -d * .12, .02, .02, .02, M('#2b2e31', 'iron')); cylH(x, T0 + .07, -d * .12 + .13, .012, .06, st, 'z', 8); rb(x, T0 + .1, -d * .12 + .16, .012, .05, .012, M('#2b2e31', 'iron'), 0); card(x, T0 + .2, -d * .12 + .111, .14, .07, textMat(i ? '绿茶' : '红茶', '#fbf8f0', '#5b4636', 2)); }
      const mx = -w * .02; rb(mx, T0 + .16, -d * .1, .3, .32, .34, M('#f4f5f3', 'plastic'), .03, 2); rb(mx, T0 + .26, -d * .1 + .171, .2, .08, .004, K.glow('seal-lcd', { color: '#10221c', emissive: '#ffb8cc' }, .8, 1.6), 0); rb(mx, T0 + .06, -d * .1 + .19, .14, .012, .12, M('#dfe3e6', 'metal'), .004);
      lathe([[.032, 0], [.045, .13], [.047, .135], [.043, .135]], mx, T0 + .072, -d * .1 + .19, 1, 1, clear('#e6c9a0', .7), 14);
      for (let i = 0; i < 5; i++) { const x = w * .14 + i * .1; cylb(x, T0, -d * .22, .032, .2, clear(['#b9783a', '#f2a0b4', '#f6e27a', '#8fbf5a', '#c98f4a'][i], .8), null, 10); cylb(x, T0 + .2, -d * .22, .034, .02, M('#fbf8f0', 'plastic'), null, 10); cylb(x, T0 + .22, -d * .22, .007, .06, M('#2b2e31', 'iron'), null, 6); }
      for (let s = 0; s < 3; s++) for (let i = 0; i < 6; i++) lathe([[.03, 0], [.042, .12], [.044, .124], [.04, .124]], w * .14 + s * .1, T0 + i * .016, d * .2, 1, 1, clear('#ffffff', .45), 12);
      cylb(w * .02, T0, d * .22, .04, .16, clear('#e9f4f6', .35), null, 12); for (let i = 0; i < 8; i++) rod([w * .02 + (noise(i) - .5) * .04, T0 + .01, d * .22 + (noise(i + 3) - .5) * .04], [w * .02 + (noise(i) - .5) * .08, T0 + .24, d * .22 + (noise(i + 3) - .5) * .08], .0035, M(PACK[i], 'plastic'));
      pos(w * .4, -d * .05, T0); rb(-w * .44, T0 + .11, d * .2, .16, .22, .012, M(acc, 'paint'), .01, 2, .3, -.2); card(-w * .44, T0 + .11, d * .2 + .008, .13, .18, textMat('买一\n送一', acc, '#ffffff', .72), .3, -.2);
    };
    F.noodlebar = function (f, w, d, h) {
      const c = f.color || '#8a5a3a', H = Math.min(h, 1.02), T0 = H, st = steel(), dk = M('#2b2e31', 'iron');
      counter(w, d, H, c, true);
      // 三口大汤锅：一口掀着盖冒热气
      for (let i = 0; i < 3; i++) { const x = -w * .34 + i * .46; lathe([[.0001, 0], [.16, 0], [.17, .012], [.172, .22], [.162, .22], [.158, .016], [.0001, .014]], x, T0, -d * .08, 1, 1, st, 24); for (const s of [-1, 1]) torus(x + s * .19, T0 + .17, -d * .08, .028, .007, dk, 0, Math.PI / 2, 0, Math.PI);
        cylb(x, T0 + .18, -d * .08, .158, .006, M(i === 1 ? '#d9b58a' : '#b9783a', 'water', { u: 2 }), null, 20);
        if (i !== 1) { lathe([[.0001, .04], [.06, .034], [.172, .004], [.175, 0], [.0001, 0]], x + (i ? .06 : 0), T0 + .225 + (i ? .05 : 0), -d * .08 - (i ? .1 : 0), 1, 1, st, 24, 0, i ? -.5 : 0); ball(x + (i ? .06 : 0), T0 + .275 + (i ? .08 : 0), -d * .08 - (i ? .13 : 0), .02, .014, .02, dk); }
        else for (let k = 0; k < 5; k++) ball(x + (noise(k) - .5) * .12, T0 + .3 + k * .09, -d * .08 + (noise(k + 3) - .5) * .1, .07 + k * .012, .05, .07 + k * .012, M('#ffffff', 'matte', { transparent: true, opacity: .16 - k * .022, depthWrite: false, ud: { noCast: true } })); }
      // 一摞面碗、筷子筒、调料、漏勺
      const bx = w * .28; for (let i = 0; i < 5; i++) lathe([[.0001, 0], [.045, 0], [.1, .05], [.105, .06], [.098, .06], [.044, .012], [.0001, .01]], bx, T0 + i * .024, d * .12, 1, 1, M(i % 2 ? '#fbf8f0' : '#f6efdc', 'ceramic'), 18);
      cylb(bx + .24, T0, d * .2, .045, .13, M('#8a5a3a', 'wood', { u: 1 }), null, 12); for (let i = 0; i < 9; i++) rod([bx + .24 + (noise(i) - .5) * .05, T0 + .02, d * .2 + (noise(i + 2) - .5) * .05], [bx + .24 + (noise(i) - .5) * .09, T0 + .27, d * .2 + (noise(i + 2) - .5) * .09], .0035, M('#d9b98a', 'wood'));
      for (let i = 0; i < 3; i++) { cylb(bx + .12 + i * .09, T0, -d * .26, .028, .12, clear(['#3a2418', '#c9503a', '#8a5a34'][i], .85), null, 10); cylb(bx + .12 + i * .09, T0 + .12, -d * .26, .014, .04, M(['#c9503a', '#2b2e31', '#f2c14e'][i], 'plastic'), null, 8); }
      rod([-w * .46, T0 + .02, d * .1], [-w * .4, T0 + .34, d * .2], .008, st); dome(-w * .395, T0 + .37, d * .21, .06, -.05, .06, M('#b9c0c4', 'metal', { side: T.DoubleSide }));
      rb(w * .44, T0 + .012, 0, .14, .024, .3, M('#c9a06a', 'wood'), .008, 2); for (let i = 0; i < 4; i++) cylb(w * .44, T0 + .024, -.1 + i * .065, .03, .012, M('#8fbf5a', 'matte'), null, 10);
    };
    F.cooler = function (f, w, d, h) {
      // 立式冷柜：白机身、玻璃门、几层货、顶上发光的灯箱
      const H = Math.min(h, 2.25), body = M('#eef1f2', 'paint'), inner = M('#fbfcfc', 'plastic'), dk = M('#3a3f44', 'iron'), name = f.name || '', milk = /奶/.test(name), frozen = /冻/.test(name), seed = seedOf(f), acc = milk ? '#3f8fd0' : frozen ? '#6fb6d9' : '#d9473a';
      contact(0, 0, w, d, .42);
      rb(0, H / 2, -d / 2 + .03, w, H, .06, body, .01); for (const s of [-1, 1]) rb(s * (w / 2 - .025), H / 2, 0, .05, H, d, body, .012); rb(0, .12, 0, w, .24, d, body, .012); rb(0, .1, d / 2 + .002, w - .1, .1, .004, dk, 0); rb(0, H - .13, 0, w, .26, d, body, .014, 2);
      rb(0, H - .13, d / 2 + .003, w - .08, .17, .006, K.glow('cooler:' + acc, { color: acc, emissive: acc, roughness: .5 }, .55, 1.5), .004); card(0, H - .13, d / 2 + .0075, w * .7, .13, textMat(milk ? '鲜 奶' : frozen ? '冷 冻' : '冷 饮', '', '#ffffff', w * .7 / .13));
      rb(0, (H - .02) / 2, -d / 2 + .07, w - .1, H - .5, .01, inner, 0);
      const n = 4, y0 = .26, yh = (H - .28 - y0) / n;
      for (let i = 0; i < n; i++) { const y = y0 + i * yh; rb(0, y, 0, w - .1, .012, d - .14, M('#dfe3e6', 'metal'), 0);
        const cnt = Math.floor((w - .16) / .09); for (let k = 0; k < cnt; k++) for (let q = 0; q < 2; q++) { const x = -w / 2 + .12 + k * (w - .24) / Math.max(1, cnt - 1), z = d / 2 - .12 - q * .11, kk = (seed + i * 3 + k) % 6;
          if (milk && i % 2) { rb(x, y + .09, z, .06, .17, .06, M('#fbfcfc', 'paper'), 0); rb(x, y + .09, z + .031, .06, .06, .001, M(['#3f8fd0', '#5f9a6a', '#f29ab0'][kk % 3], 'paint'), 0); }
          else if (frozen) { rb(x, y + .05, z, .075, .09, .09, M(PACK[kk], 'paper'), 0); }
          else { const c = ['#c9302a', '#f28b3c', '#5f9a6a', '#3f6fb5', '#f6e27a', '#3a2418'][kk]; cylb(x, y + .006, z, .028, i % 2 ? .12 : .17, i % 2 ? M(c, 'metal', { roughness: .4 }) : clear(c, .8), null, 8); if (!(i % 2)) cylb(x, y + .176, z, .014, .03, M('#fbf8f0', 'plastic'), null, 6); } } }
      rb(0, (y0 + H - .26) / 2 - .01, d / 2 - .012, w - .06, H - .5, .016, clear('#dff0f4', .16), 0); for (const s of [-1, 1]) rb(s * (w / 2 - .05), (y0 + H - .26) / 2 - .01, d / 2 - .008, .04, H - .5, .026, dk, .006); for (const yy of [y0 - .02, H - .28]) rb(0, yy, d / 2 - .008, w - .06, .04, .026, dk, .006);
      rb(w / 2 - .11, H * .5, d / 2 + .03, .02, .4, .03, steel(), .008, 2); for (const s of [-1, 1]) rb(s * (w / 2 - .075), H * .5, d / 2 - .04, .012, H - .56, .012, K.glow('cooler-led', { color: '#ffffff', emissive: '#dff4ff' }, 1.2, 2.2), 0);
    };

    // ── 菜市场 ──
    function produce(g, x, y, z, sx, sz, seed) {
      if (g === 'tofu') { rb(x, y + .03, z, sx * .92, .06, sz * .92, M('#dfe9ec', 'metal'), .006); for (let i = 0; i < 6; i++) rb(x + ((i % 3) - 1) * sx * .29, y + .08, z + (Math.floor(i / 3) - .5) * sz * .42, sx * .24, .05, sz * .32, M('#fbf8ee', 'ceramic'), .012, 2); return; }
      if (g === 'fish') { for (let i = 0; i < 16; i++) bud(x + (noise(seed + i) - .5) * sx * .85, y + .03 + noise(seed + i * 3) * .03, z + (noise(seed + i * 5) - .5) * sz * .85, .05, M(i % 2 ? '#eaf4f8' : '#d9ecf4', 'ceramic'), .035); for (let i = 0; i < 3; i++) { const fx = x + (i - 1) * sx * .28, fz = z + (noise(seed + i) - .5) * sz * .3, m = M(['#b9c6cf', '#9fb0bc', '#c9a8a0'][i], 'metal', { roughness: .35 }); ball(fx, y + .085, fz, .04, .03, .12, m, .2); ball(fx - .02, y + .085, fz + .13, .008, .03, .035, m, .2); ball(fx + .02, y + .1, fz - .08, .008, .008, .008, M('#1d2733', 'ceramic')); } return; }
      if (g === 'meat') { rb(x, y + .012, z, sx * .92, .024, sz * .92, M('#f4f5f3', 'plastic'), .008); for (let i = 0; i < 5; i++) { const px = x + ((i % 3) - 1) * sx * .28, pz = z + (Math.floor(i / 3) - .4) * sz * .42; rb(px, y + .05, pz, sx * .22, .05, sz * .3, M(['#c9504a', '#d9706a', '#b9403c'][i % 3], 'ceramic'), .02, 2, noise(seed + i)); rb(px, y + .077, pz, sx * .2, .004, sz * .06, M('#f6e6e0', 'ceramic'), 0, 1, noise(seed + i)); } return; }
      const n = g === 'cabbage' ? 7 : 13;
      for (let i = 0; i < n; i++) {
        const px = x + (noise(seed + i * 1.7) - .5) * sx * .78, pz = z + (noise(seed + i * 2.9) - .5) * sz * .78, lay = (i % 3) * .035;
        if (g === 'cabbage') bud(px, y + .08 + lay, pz, .085, M(i % 2 ? '#d6ebb0' : '#c2e09a', 'matte'), .075);
        else if (g === 'fruit') bud(px, y + .045 + lay, pz, .048, M(['#f28b3c', '#f6a53a', '#e8503a', '#f6c64a'][(seed + i) % 4], 'ceramic'), .046);
        else if (i % 4 === 0) { put('cone8', () => new T.ConeGeometry(1, 1, 8), M('#f28b3c', 'matte'), px, y + .04 + lay, pz, .022, .16, .022, noise(i) * 6, 1.4); }
        else if (i % 4 === 1) bud(px, y + .045 + lay, pz, .045, M(['#e8503a', '#d9c06a'][i % 2], 'ceramic'), .04);
        else { bud(px, y + .05 + lay, pz, .06, M(['#6fae62', '#8fbf5a', '#5f9a4f'][i % 3], 'matte'), .04); leaf('round', px, y + .07 + lay, pz, .1, .07, i * 1.3, .5, 0, '#cfe8b8'); }
      }
    }
    function crateBox(x, y, z, w, d, hgt, wood) { rb(x, y + .01, z, w, .02, d, wood, .004); for (const s of [-1, 1]) { rb(x, y + hgt / 2, z + s * (d / 2 - .01), w, hgt, .02, wood, .004); rb(x + s * (w / 2 - .01), y + hgt / 2, z, .02, hgt, d - .03, wood, .004); } }
    function stripeMat(c) { return pic('stripe:' + c, 128, 32, (g, W, H) => { g.fillStyle = '#fbf8f0'; g.fillRect(0, 0, W, H); g.fillStyle = c; g.fillRect(0, 0, W / 2, H); }, { repeat: [1 / .44, 1], rough: .9, side: T.DoubleSide }); }
    F.stall = function (f, w, d, h) {
      const wood = M('#b98a5e', 'wood'), dark = M('#8a6440', 'wood'), Ht = Math.min(h, .78), g = f.goods || 'veg', seed = seedOf(f), n = Math.max(2, Math.round(w / .6)), bw = (w - .06) / n;
      contact(0, 0, w, d, .42);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) rbb(sx * (w / 2 - .04), FY, sz * (d / 2 - .04), .06, Ht - .04, .06, dark, .01); for (let x = -w / 2 + .1; x < w / 2 - .04; x += .15) rb(x, Ht * .5, d / 2 - .02, .13, Ht - .12, .02, wood, .006); rb(0, Ht - .02, 0, w + .04, .04, d + .04, dark, .01, 2);
      rb(0, Ht + .07, -d * .24, w - .04, .14, d * .46, dark, .008);   // 后排垫高一阶
      const kinds = g === 'veg' ? ['veg', 'cabbage', 'veg', 'veg'] : g === 'fruit' ? ['fruit', 'fruit', 'fruit', 'fruit'] : [g, g, g, g];
      for (let i = 0; i < n; i++) { const x = -w / 2 + .03 + (i + .5) * bw;
        crateBox(x, Ht, d * .2, bw - .03, d * .44, .08, wood); produce(kinds[i % 4], x, Ht + .02, d * .2, bw - .08, d * .38, seed + i * 9);
        crateBox(x, Ht + .14, -d * .24, bw - .03, d * .42, .08, wood); produce(kinds[(i + 1) % 4], x, Ht + .16, -d * .24, bw - .08, d * .36, seed + i * 9 + 4);
        rod([x - bw * .3, Ht + .02, d * .4], [x - bw * .3, Ht + .2, d * .4], .003, M('#8a6440', 'wood')); card(x - bw * .3, Ht + .22, d * .4, .11, .07, textMat('¥' + (2 + (seed + i * 3) % 9) + '.' + ((seed + i) % 2 ? '5' : '8'), '#fbf8f0', '#d9473a', 1.6)); }
      // 台秤
      const sx2 = w / 2 - .16; rb(sx2, Ht + .16 + .03, -d * .24, .2, .06, .2, M('#e9ebe8', 'plastic'), .014, 2); cylb(sx2, Ht + .22, -d * .24, .1, .014, steel(), null, 16); rb(sx2, Ht + .3, -d * .24 - .08, .1, .1, .02, M('#30343a', 'plastic'), .01, 2); rb(sx2, Ht + .3, -d * .24 - .069, .07, .05, .002, K.glow('scale', { color: '#10221c', emissive: '#7fe6b8' }, .7, 1.6), 0);
      if (f.awning) {   // 条纹遮阳棚
        const pole = M('#8f969c', 'metal'), sm = stripeMat(f.awning); for (const sx of [-1, 1]) { rod([sx * (w / 2 + .05), FY, -d / 2], [sx * (w / 2 + .05), 2.08, -d / 2], .014, pole); rod([sx * (w / 2 + .05), FY, d / 2 + .1], [sx * (w / 2 + .05), 1.9, d / 2 + .1], .014, pole); }
        rb(0, 2.0, .05, w + .3, .016, d + .5, sm, 0, 1, 0, .16); rb(0, 1.83, d / 2 + .3, w + .3, .14, .012, sm, 0);
      }
      if (f.sign) { const lw = Math.min(w * .5, .9), sy = f.awning ? 1.62 : Ht + .62, sz = f.awning ? d / 2 + .29 : -d * .42, tm = textMat(f.sign, '#fbf6e6', '#5b4636', lw / .2); rb(0, sy, sz, lw + .05, .25, .024, dark, .01, 2); card(0, sy, sz + .0125, lw, .2, tm); if (!f.awning) for (const s of [-1, 1]) rod([s * lw * .4, Ht + .14, sz], [s * lw * .4, sy - .1, sz], .01, dark); else for (const s of [-1, 1]) rod([s * lw * .4, sy + .12, sz], [s * lw * .4, 1.8, sz], .004, steel()); }
    };
    const homeCrate = F.crate;
    F.crate = function (f, w, d, h) {
      if (home()) { homeCrate(f, w, d, h); return; }
      const seed = seedOf(f); contact(0, 0, w, d, .3);
      if (f.goods === 'parcel') {   // 一堆还没上架的快递
        const boxes = [[0, 0, 0, w * .9, .26, d * .9], [-w * .12, .26, .02, w * .6, .2, d * .62], [w * .24, .26, -.06, w * .34, .16, d * .4], [-.06, .46, 0, w * .4, .14, d * .4]];
        boxes.forEach((b, i) => { const c = ['#c9a57a', '#b98f62', '#d6b88c', '#c9a57a'][i]; rb(b[0], FY + b[1] + b[4] / 2, b[2], b[3], b[4], b[5], M(c, 'paper'), .006, 1, (noise(seed + i) - .5) * .3); rb(b[0], FY + b[1] + b[4] + .001, b[2], .04, .002, b[5], M('#e9d9b6', 'paper'), 0, 1, (noise(seed + i) - .5) * .3); rb(b[0] + b[3] * .2, FY + b[1] + b[4] + .0015, b[2] + b[5] * .2, .08, .002, .06, M('#fbf8f0', 'paper'), 0, 1, (noise(seed + i) - .5) * .3); });
        return;
      }
      const H = Math.min(h, .42), wood = M('#c9a47c', 'wood');
      rb(0, FY + .012, 0, w, .024, d, wood, .006); for (let i = 0; i < 3; i++) { const y = FY + .06 + i * (H - .08) / 2; for (const s of [-1, 1]) { rb(0, y, s * (d / 2 - .012), w, .07, .022, wood, .006); rb(s * (w / 2 - .012), y, 0, .022, .07, d - .03, wood, .006); } } for (const sx of [-1, 1]) for (const sz of [-1, 1]) rbb(sx * (w / 2 - .028), FY, sz * (d / 2 - .028), .03, H, .03, wood, .006);
      rb(0, FY + H * .5, 0, w - .06, .02, d - .06, M('#8a6440', 'wood'), 0); produce(f.goods || 'veg', 0, FY + H * .52, 0, w - .1, d - .1, seed);
    };

    // ── 影厅 / 理发店 / 图书馆 / 面包房 ──
    F.seatrow = function (f, w, d) {
      // 一排影院座椅：红丝绒坐垫和靠背、带杯托的扶手
      const n = Math.max(2, Math.round(w / .62)), sw = w / n, vel = M(f.color || '#a8343a', 'velvet'), vel2 = M(shade(f.color || '#a8343a', -.12), 'velvet'), dk = M('#26232e', 'plastic');
      contact(0, 0, w, d, .36);
      for (let i = 0; i < n; i++) { const x = -w / 2 + (i + .5) * sw; rb(x, .2, 0, .08, .36, .3, dk, .01); cushion(x, .44, .06, sw - .13, .12, d * .64, vel); rb(x, .84, -d * .3, sw - .11, .66, .13, vel, .06, 2, 0, -.12); rb(x, .98, -d * .26, sw - .2, .26, .05, vel2, .02, 2, 0, -.12); }
      for (let i = 0; i <= n; i++) { const x = -w / 2 + i * sw; rb(x, .34, 0, .06, .64, .1, dk, .012); rb(x, .64, .04, .075, .05, d * .78, dk, .02, 2); cylb(x, .665, d * .28, .032, .012, M('#111', 'plastic'), null, 12); }
    };
    F.pendant = function (f, w, d, h) {
      // 吊灯：面馆是红灯笼，别家是金属灯罩
      const top = Math.min(3.15, (f.top || 116) / 36), y = Math.max(1.75, h * .7), c = f.color || K.palette.accent, lantern = /灯笼/.test(f.name || ''), cord = M('#2b2e31', 'iron');
      cylb(0, y + .1, 0, .005, top - y - .1, cord, null, 6); cylb(0, top - .02, 0, .05, .02, cord, null, 12);
      if (lantern) { lathe([[.05, 0], [.14, .06], [.17, .15], [.14, .24], [.05, .3]], 0, y - .3, 0, 1, 1, K.glow('lantern:' + c, { color: c, emissive: '#ff7a4a', roughness: .7, side: T.DoubleSide }, .5, 2.2), 20); for (const yy of [y - .3, y]) cylb(0, yy - .012, 0, .055, .024, brass(), null, 14); for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283; rod([Math.cos(a) * .052, y, Math.sin(a) * .052], [Math.cos(a) * .052, y - .3, Math.sin(a) * .052], .002, brass()); } cylb(0, y - .44, 0, .012, .13, M('#c9302a', 'fabric', { u: 1 }), .02, 8); K.lamp(0, y - .2, 0, '#ffb07a', 7, 5.5); }
      else { lathe([[.03, .13], [.06, .11], [.19, 0]], 0, y - .13, 0, 1, 1, M(c, lum(c) > .55 ? 'paint' : 'satin', { side: T.DoubleSide }), 22); cylb(0, y, 0, .03, .05, brass(), null, 12); ball(0, y - .09, 0, .04, .05, .04, bulb()); K.lamp(0, y - .2, 0, '#ffd9a8', 7, 6); }
    };
    F.salonchair = function (f, w, d, h) {
      // 理发椅：镀铬底盘和升降柱、皮面坐垫靠背、扶手、脚踏
      const c = f.color || '#3b3f46', lea = M(c, 'paint', { roughness: .42 }), ch = chrome(), sy = Math.min(h * .52, .55);
      contact(0, 0, w + .1, d + .1, .34, true);
      lathe([[.0001, 0], [.3, 0], [.31, .02], [.28, .04], [.07, .06], [.055, .1]], 0, FY, 0, 1, 1, ch, 28); cylb(0, FY + .08, 0, .045, sy - .16, ch, null, 16); cylb(0, sy - .09, 0, .11, .03, M('#2b2e31', 'iron'), null, 16);
      cushion(0, sy, .02, w * .92, .13, d * .92, lea); rb(0, sy + .42, -d * .42, w * .86, .62, .11, lea, .07, 2, 0, -.14); rb(0, sy + .82, -d * .5, w * .44, .16, .1, lea, .05, 2, 0, -.14);
      for (const s of [-1, 1]) { tube([[s * w * .5, sy - .04, d * .3], [s * w * .56, sy + .2, d * .32], [s * w * .56, sy + .22, -d * .3], [s * w * .5, sy + .1, -d * .4]], .016, ch, 16, 8); rb(s * w * .56, sy + .235, 0, .07, .03, d * .56, lea, .014, 2); }
      rod([0, sy - .08, d * .2], [0, .2, d * .72], .018, ch); rb(0, .19, d * .76, w * .7, .03, .16, ch, .012, 2);
    };
    F.longtable = function (f, w, d, h) {
      // 阅览室的长桌：实木台面、两片桌腿、两盏绿罩台灯、摊开的书
      const c = f.color || '#b58b5e', wood = M(c, 'wood'), H = Math.min(h, .78), T0 = H + .02; contact(0, 0, w, d, .36);
      rb(0, H, 0, w, .045, d, wood, .016, 2); for (const s of [-1, 1]) { rb(s * (w / 2 - .3), (H - .02) / 2 + FY / 2, 0, .06, H - .04, d * .78, wood, .012); rb(s * (w / 2 - .3), .03 + FY, 0, .1, .04, d * .9, wood, .012); } rb(0, H * .3, 0, w - .6, .05, .05, wood, .01);
      for (const s of [-1, 1]) { const x = s * w * .22; cylb(x, T0, -d * .22, .06, .016, brass(), .05, 16); cylb(x, T0, -d * .22, .008, .26, brass(), null, 8); put('bank', () => { const g = new T.CylinderGeometry(1, 1, 1, 16, 1, true, 0, Math.PI); g.rotateZ(Math.PI / 2); return g; }, K.glow('banker', { color: '#2f7d55', emissive: '#3fae78', roughness: .3, side: T.DoubleSide }, .25, 1.3), x, T0 + .27, -d * .2, .22, .06, .08, 0, Math.PI / 2); rb(x, T0 + .268, -d * .2, .2, .006, .05, bulb(), 0); }
      flat(-w * .08, T0 + .004, d * .12, .34, .24, pic('openbook', 256, 180, (g, W, Hh) => { g.fillStyle = '#fbf7ec'; g.fillRect(0, 0, W, Hh); g.fillStyle = 'rgba(0,0,0,.14)'; g.fillRect(W / 2 - 3, 0, 6, Hh); g.strokeStyle = 'rgba(60,66,80,.5)'; g.lineWidth = 2; for (let s = 0; s < 2; s++) for (let i = 0; i < 9; i++) { g.beginPath(); g.moveTo(14 + s * 128, 18 + i * 17); g.lineTo(14 + s * 128 + 70 + noise(i + s * 9) * 34, 18 + i * 17); g.stroke(); } }, { rough: .9 })); rb(-w * .08, T0 - .004, d * .12, .35, .012, .25, M('#5f7f6a', 'paper'), .004);
      book(w * .34, T0 - .02, d * .1, .2, .27, '#4f6d8f', .2, .03); book(w * .34, T0 + .01, d * .1, .18, .25, '#d9a441', -.15, .026); book(-w * .38, T0 - .02, -d * .05, .19, .26, '#b5544a', -.3, .028); mug(-w * .26, T0 - .02, d * .26, '#f6f1e6', .9);
    };
    F.cakecase = function (f, w, d, h) {
      // 蛋糕柜：木底座、弧面玻璃、两层蛋糕、灯带
      const wood = M('#c9a274', 'wood'), H = Math.min(h, .95), bh = H * .52, gh = H - bh + .22; contact(0, 0, w, d, .4);
      rb(0, .05, 0, w - .06, .1, d - .08, M('#3a3f44', 'matte'), .004); rb(0, .1 + (bh - .1) / 2, 0, w, bh - .1, d, wood, .012, 2); for (let x = -w / 2 + .05; x < w / 2 - .03; x += .075) rb(x, .1 + (bh - .1) / 2, d / 2 + .006, .04, bh - .18, .014, M('#b98f62', 'wood'), .007);
      rb(0, bh + .012, 0, w, .024, d, M('#f3f1ec', 'marble'), .008, 2); rb(0, bh + gh / 2 + .02, 0, w - .04, gh, d - .06, clear('#e9f6f8', .14), .08, 2); rb(0, bh + gh + .03, -d * .12, w, .03, d * .7, wood, .01, 2);
      rb(0, bh + gh * .52, -.02, w - .1, .01, d - .16, clear('#ffffff', .3), 0); rb(0, bh + gh - .02, 0, w - .14, .012, .03, K.glow('case-led', { color: '#fff6e0', emissive: '#ffe2ae' }, 1.4, 3), 0);
      const cake = (x, y, z, k) => { const cols = [['#f6c9d4', '#fff6f0'], ['#fff6f0', '#e8503a'], ['#6b4a32', '#f6efdc'], ['#f6e27a', '#fff6f0'], ['#cfe6c9', '#fff6f0']][k % 5]; lathe([[.0001, 0], [.1, 0], [.108, .008], [.03, .02], [.03, .03]], x, y, z, .9, 1, white(), 16); cylb(x, y + .03, z, .075, .07, M(cols[0], 'ceramic'), null, 18); cylb(x, y + .1, z, .078, .012, M(cols[1], 'ceramic'), null, 18); for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283; bud(x + Math.cos(a) * .055, y + .12, z + Math.sin(a) * .055, .013, M(k % 2 ? '#e8503a' : '#fff6f0', 'ceramic')); } };
      const n = Math.max(2, Math.floor(w / .34)); for (let i = 0; i < n; i++) { const x = -w / 2 + .2 + i * (w - .4) / Math.max(1, n - 1); cake(x, bh + .026, .02, i); if (i % 2 === 0) cake(x, bh + gh * .52 + .006, -.04, i + 2); else for (let k = 0; k < 4; k++) { cylb(x - .08 + k * .055, bh + gh * .52 + .006, -.04, .022, .024, M(['#f6c9d4', '#cfe6c9', '#f6e27a', '#c9b3e6'][k], 'ceramic'), null, 10); } rb(x, bh + .045, d / 2 - .09, .07, .04, .002, M('#fbf8f0', 'paper'), 0, 1, 0, -.3); }
    };
    F.popcorn = function (f, w, d, h) {
      // 爆米花机：红色小车、玻璃罩里一堆爆米花、条纹顶
      const red = M('#c8343a', 'paint'), H = Math.min(h, 1.0); contact(0, 0, w, d, .34);
      for (const sx of [-1, 1]) { torus(sx * (w / 2 + .01), .13, d * .2, .12, .018, M('#2b2e31', 'rubber'), Math.PI / 2); cylH(sx * (w / 2 + .01), .13, d * .2, .03, .03, brass(), 'x', 10); } rbb(0, FY, -d * .3, .05, .26, .05, red, .01);
      rb(0, .26 + (H - .26) / 2, 0, w, H - .26, d, red, .02, 2); card(0, .26 + (H - .26) / 2, d / 2 + .002, w * .8, .16, textMat('POPCORN', '#c8343a', '#fff1c8', w * .8 / .16, { font: 'Georgia,serif' }));
      rb(0, H + .25, 0, w - .04, .5, d - .04, clear('#f4f8f8', .14), .01); for (const sx of [-1, 1]) for (const sz of [-1, 1]) rbb(sx * (w / 2 - .03), H, sz * (d / 2 - .03), .022, .5, .022, brass(), .004);
      for (let i = 0; i < 46; i++) { const t = noise(i + 3), px = (noise(i) - .5) * (w - .14), pz = (noise(i + 7) - .5) * (d - .14), top = .2 * (1 - Math.hypot(px / (w / 2), pz / (d / 2)) * .7); bud(px, H + .03 + t * top, pz, .03, M(i % 3 ? '#fbeeb8' : '#fff8dc', 'matte'), .026); }
      dome(0, H + .34, 0, .09, -.07, .09, M('#cfd3d6', 'metal', { side: T.DoubleSide })); cylb(0, H + .34, 0, .006, .16, steel(), null, 6);
      frustum(0, H + .58, 0, w + .1, .16, d + .1, stripeMat('#c8343a'), .6); rb(0, H + .51, 0, w + .12, .03, d + .12, red, .01, 2);
    };
    F.paperrolls = function (f, w, d) {
      const r = Math.min(w, d) * .42; contact(0, 0, w, d, .28, true);
      lathe([[.0001, 0], [.86, 0], [.9, .04], [1, 1], [.96, 1], [.86, .06], [.0001, .05]], 0, FY, 0, r, .32, M('#8f969c', 'metal', { roughness: .5 }), 22);
      for (let i = 0; i < 9; i++) { const a = i * 2.4, rr = r * (.15 + (i % 3) * .26), hh = .7 + noise(i) * .35, x = Math.cos(a) * rr, z = Math.sin(a) * rr, tilt = (noise(i + 4) - .5) * .12; rod([x, FY + .06, z], [x + tilt, FY + hh, z + tilt * .6], .034, M(['#f6efdc', '#e6d9bd', '#d9c9a8', '#fbf8f0'][i % 4], 'paper')); cylb(x + tilt, FY + hh - .004, z + tilt * .6, .022, .01, M('#8a7a62', 'matte'), null, 8); }
    };

    // 店里桌子上的东西：面馆的面碗、花店的包花台、洗衣房叠好的衣服
    const baseTable = F.table;
    F.table = function (f, w, d, h) {
      baseTable(f, w, d, h); if (home()) return; const id = K.current.id, T0 = h + .02, name = f.name || '';
      if (id === 'noodle') { for (const s of [-1, 1]) { const x = s * w * .22; lathe([[.0001, 0], [.05, 0], [.11, .055], [.115, .07], [.106, .07], [.05, .014], [.0001, .012]], x, T0, 0, 1, 1, M('#fbf8f0', 'ceramic'), 18); cylb(x, T0 + .052, 0, .095, .006, M('#c9843a', 'water', { u: 2 }), null, 16); for (let i = 0; i < 5; i++) torus(x + (noise(i + s) - .5) * .06, T0 + .058, (noise(i + 4) - .5) * .06, .03, .006, M('#f6e3a8', 'ceramic'), i, Math.PI / 2); for (let i = 0; i < 3; i++) bud(x + (noise(i) - .5) * .1, T0 + .064, (noise(i + 2) - .5) * .1, .012, M('#6fae62', 'matte')); rod([x + .1, T0 + .075, -.05], [x + .2, T0 + .08, .09], .004, M('#3a2418', 'wood')); rod([x + .11, T0 + .075, -.06], [x + .22, T0 + .08, .08], .004, M('#3a2418', 'wood')); }
        cylb(0, T0, -d * .3, .035, .1, M('#8a5a3a', 'wood', { u: 1 }), null, 10); cylb(.08, T0, -d * .3, .022, .11, clear('#3a2418', .85), null, 8); cylb(.08, T0 + .11, -d * .3, .012, .03, M('#c9503a', 'plastic'), null, 6); }
      else if (/包花/.test(name)) { cylH(-w * .3, T0 + .05, -d * .2, .05, .5, M('#c9a57a', 'paper'), 'x', 14); cylH(-w * .3, T0 + .05, -d * .05, .04, .4, M('#f6c9d4', 'paper'), 'x', 14); cylH(w * .36, T0 + .03, -d * .25, .05, .04, M('#e58aa0', 'paint'), 'z', 14); cylH(w * .36, T0 + .03, -d * .12, .05, .04, M('#f6efdc', 'paint'), 'z', 14);
        put('cone8', () => new T.ConeGeometry(1, 1, 8), M('#e6d9bd', 'paper', { side: T.DoubleSide }), w * .05, T0 + .06, d * .14, .09, .36, .06, .5, 1.45); for (let i = 0; i < 6; i++) bud(w * .05 + .12 + noise(i) * .1, T0 + .07 + noise(i + 2) * .04, d * .14 + .07 + noise(i + 4) * .08, .034, M(['#f29ab0', '#f6e0a8', '#ffffff', '#e8503a'][i % 4], 'matte'), .028); for (let i = 0; i < 3; i++) leaf('blade', w * .05 + .06, T0 + .05, d * .14 + .05, .2, .05, .5 + (i - 1) * .5, .1, 0); }
      else if (id === 'laundry') { for (let s = 0; s < 3; s++) for (let i = 0; i < 3 + (s % 2); i++) rb(-w * .3 + s * .3, T0 + .025 + i * .05, -d * .08, .24, .048, .3, M(['#f6b9c6', '#fbf8f1', '#a9c8e6', '#f7e3a8', '#cfe6c9'][(s * 2 + i) % 5], 'linen'), .02, 2, (noise(s + i) - .5) * .12); basket(w * .34, T0, .02, .15, .2, '#d9bd8a'); for (let i = 0; i < 3; i++) ball(w * .34 + (noise(i) - .5) * .12, T0 + .2 + noise(i + 2) * .03, .02 + (noise(i + 4) - .5) * .12, .09, .05, .08, M(['#fbf8f1', '#a9c8e6', '#f6b9c6'][i], 'linen'), i); }
      else if (id === 'cafe' || id === 'bakery') { mug(0, T0, 0, '#f6f1e6'); cylb(0, T0, 0, .065, .006, white(), .05, 16); }
    };

    ['shelfunit', 'cashier', 'cafebar', 'teabar', 'noodlebar', 'cooler', 'stall', 'crate', 'seatrow', 'pendant', 'salonchair', 'longtable', 'table', 'cakecase', 'popcorn', 'paperrolls', 'easel', 'bookpile', 'fishtank', 'sink', 'washer'].forEach(k => kit.shop.add(k));
  });
})();
