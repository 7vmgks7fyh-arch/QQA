// 精细版的店铺（2026-11-11）· 上半：店的外壳 —— 地板、墙面装修、轨道灯、墙上的招牌 / 菜单板 / 公告栏 / 橱窗……，以及店门外的人行道。
// 颜色都照 places-data.js 里每家店自己的（墙色、地板、招牌底色、家具颜色），不再统一压成一套灰绿。
// 工具在 interior-kit-core.js（kit.P），店里的家具在 interior-kit-shopgoods.js。
(function () {
  'use strict';
  (window.__InteriorKitParts = window.__InteriorKitParts || []).push(function (K, kit) {
    const T = K.T, P = kit.P, F = kit.furniture, noise = K.noise;
    const { rb, rbb, cyl, cylb, cylH, ball, dome, rod, lathe, tube, torus, flat, card, frustum, M, clear, pic, leaf, contact, wallShade, shade, put, bud, blob, artMat, drape, tree, bush, cloudPuff, bicycle, S, G, SEASON, seasonOf, mug, potted, book, brass, chrome, iron } = P;
    const FY = P.FY, WH = P.WH, TRIM = P.TRIM, SW = kit.shopWall = {};
    const hash = s => { let h = 7; s = String(s); for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) & 0xffff; return h; };
    const FONT = '"Microsoft YaHei","PingFang SC","Noto Sans SC",sans-serif';

    // 一行或几行字做成的牌面（招牌、标签、价目）
    function textMat(text, bg, ink, aspect, opt) {
      const o = opt || {}, W = 768, H = Math.max(96, Math.min(768, Math.round(W / (aspect || 4))));
      return pic('txt:' + text + '|' + bg + '|' + ink + '|' + H + '|' + (o.font || ''), W, H, (g) => {
        if (bg) { g.fillStyle = bg; g.fillRect(0, 0, W, H); } else g.clearRect(0, 0, W, H);
        const lines = String(text).split('\n'), longest = Math.max.apply(null, lines.map(s => s.length)), fs = Math.min(H / (lines.length * 1.35), W / (longest * (o.wide || 1.06) + .6));
        g.fillStyle = ink || '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = (o.weight || '700') + ' ' + fs + 'px ' + (o.font || FONT);
        lines.forEach((s, i) => g.fillText(s, W / 2, H / 2 + (i - (lines.length - 1) / 2) * fs * 1.25 + fs * .04, W * .96));
      }, { rough: o.rough == null ? .6 : o.rough, alpha: !bg, cut: !bg });
    }
    P.textMat = textMat; P.hash = hash;
    function checkMat(c1, c2) {
      return pic('check:' + c1 + c2, 256, 256, (g, W, H) => {
        g.fillStyle = shade(c1, -.3); g.fillRect(0, 0, W, H);
        for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { g.fillStyle = (i + j) % 2 ? c2 : c1; g.beginPath(); g.roundRect(i * 128 + 1.5, j * 128 + 1.5, 125, 125, 2); g.fill(); const gr = g.createLinearGradient(i * 128, j * 128, i * 128 + 128, j * 128 + 128); gr.addColorStop(0, 'rgba(255,255,255,.1)'); gr.addColorStop(1, 'rgba(0,0,0,.06)'); g.fillStyle = gr; g.fillRect(i * 128 + 2, j * 128 + 2, 124, 124); }
      }, { repeat: [1 / .9, 1 / .9], rough: .26, env: .45 });
    }
    // 把一件家具当作店外的摆设放到人行道上
    function prop(kind, x, z, yaw, f, gy) {
      const fn = F[kind]; if (!fn) return; const ff = Object.assign({ id: 'out-' + kind, kind: kind, w: .6, d: .6, h: 20 }, f);
      K.ownerMatrix.makeRotationY(yaw || 0); K.ownerMatrix.setPosition(x, gy - FY, z);
      try { fn(ff, ff.w, ff.d, Math.max(.035, ff.h / 32), {}); } catch (e) { console.warn('[店外摆设]', kind, e); }
      K.ownerMatrix.identity();
    }

    kit.shopPalette = function (D, base) {
      const sign = (D.wallItems || []).filter(w => w.kind === 'sign')[0], wf = (D.furniture || []).filter(f => f.color && /cashier|cafebar|table|bench/.test(f.kind))[0];
      return Object.assign({}, base, { wall: D.wallColor || base.wall, floor: D.floor || base.floor, accent: (sign && sign.bg) || base.accent, wood: (wf && wf.color) || base.wood, trim: D.id === 'cinema' ? '#24212f' : TRIM });
    };

    // ══ 店门外 ═════════════════════════════════════════════════
    function outside(D, street, cinema) {
      const W = D.W, H = D.H, gy = -.07, se = SEASON[seasonOf()], x0 = street ? -1.3 : -.8, x1 = W + (street ? 1.6 : .9), z0 = street ? -1.35 : -.8, z1 = H + (street ? 1.9 : .9), cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, iw = x1 - x0, idp = z1 - z0, sd = hash(D.id);
      G.crowns = []; G.lawnBase = se.lawn; G.lawn = S(se.lawn, 'grass');
      if (cinema) { rb(cx, gy - .25, cz, iw, .5, idp, S('#3b3944', 'matte'), .14, 3); rb(W / 2, gy + .04, H / 2, W + .3, .08, H + .3, S('#24212f', 'matte'), .01); return gy; }
      rb(cx, gy - .15, cz, iw, .3, idp, S(street ? '#d8d2c6' : '#dcd9d2', 'tile', { roughness: .88, envMapIntensity: .08 }), .14, 3);
      rb(cx, gy - .62, cz, iw - .24, .7, idp - .24, S(street ? '#a39c90' : '#b6b2a8', 'soil'), .28, 3); rb(cx, gy - 1.2, cz, iw - 1.3, .6, idp - 1.3, S('#8b8478', 'soil'), .3, 3);
      rb(W / 2, gy + .035, H / 2, W + .3, .07, H + .3, S('#bdb6a8', 'matte', { roughness: .8 }), .01); flat(W / 2, gy + .012, H / 2, W + 1.4, H + 1.4, P.shadowMat('box', .3));
      cloudPuff(x0 - 1.1, -1.3, z1 - 1, .8, 5 + sd % 7); cloudPuff(x1 + .5, -1.7, z0 + 1.6, .95, 23 + sd % 5);
      if (!street) return gy;
      const door = (D.spots && D.spots.door) || { x: W - .6, y: H - .5 }, dx = Math.max(.7, Math.min(W - .6, door.x)), ir = S('#3a3f44', 'iron'), cr = se.crowns;
      // 门口：地垫、两盆修成球的灌木、一块立牌
      rb(dx, gy + .012, H + .5, .95, .02, .52, S('#6b5a48', 'fabric'), .006);
      for (const s of [-1, 1]) { const px = dx + s * .82; if (px > W + 1.6) continue; rbb(px, gy, H + .46, .36, .4, .36, ir, .02, 2); rb(px, gy + .4, H + .46, .3, .02, .3, S('#5a4334', 'soil'), 0); const col = se.bush[(sd + (s > 0 ? 1 : 0)) % se.bush.length], m = S(col, 'matte', { roughness: .9 }); G.crowns.push({ m: m, base: col }); blob(px, gy + .68, H + .46, .27, .27, .27, m, s); }
      const ax = Math.max(.9, dx - 1.75), az = H + 1.12, short = String(D.name || '').replace(/^.*的/, '').slice(0, 5), board = textMat('OPEN\n' + short, '#2f3a34', '#f6efdc', .62, { weight: '600' });
      for (const s of [-1, 1]) { rb(ax, gy + .42, az + s * .13, .5, .86, .022, S('#b98a5e', 'wood'), .008, 1, 0, s * -.3); card(ax, gy + .46, az + s * .145, .42, .62, board, s > 0 ? 0 : Math.PI, s * -.3); }
      // 行道树（带树池）、路灯、屋后的树
      const tx = -.62, tz = H + 1.0; rb(tx, gy + .008, tz, .95, .016, .95, S('#4a4f54', 'iron'), .006); flat(tx, gy + .018, tz, .7, .7, S('#5a4334', 'soil')); tree(tx, tz, 3.9, 1.0, cr[sd % cr.length], sd % 11 + 3, gy);
      tree(W * .28, -1.04, 4.4, .8, cr[(sd + 1) % cr.length], sd % 13 + 9, gy); tree(W * .8, -1.06, 4.2, .78, cr[(sd + 2) % cr.length], sd % 7 + 17, gy); tree(-1.0, H * .42, 4.3, .78, cr[sd % cr.length], sd % 5 + 29, gy);   // 屋后的树离墙远一点，树冠不压到墙上的招牌
      const lx = W + 1.1, lz = -.75; cylb(lx, gy, lz, .09, .06, ir, .06, 12); cylb(lx, gy + .06, lz, .03, 2.3, ir, .022, 10); tube([[lx, gy + 2.34, lz], [lx, gy + 2.5, lz + .05], [lx - .2, gy + 2.56, lz + .3], [lx - .3, gy + 2.5, lz + .5]], .018, ir, 14, 6);
      lathe([[.13, 0], [.05, .09]], lx - .3, gy + 2.4, lz + .5, 1, 1, ir, 16); ball(lx - .3, gy + 2.4, lz + .5, .07, .05, .07, K.glow('lantern', { color: '#fff3d6', emissive: '#ffcf80', roughness: .4 }, .18, 2.6)); K.lamp(lx - .3, gy + 2.2, lz + .5, '#ffcf8a', 14, 6.5);
      // 每家店门外不一样的一两样
      const id = D.id, fx = Math.min(ax - 1.5, W * .34);
      if (/cafe|bakery|milktea|noodle/.test(id) && fx > .5) { prop('roundtable', fx, H + 1.02, 0, { w: .62, d: .62, h: 23, color: '#f3ede2' }, gy); prop('chair', fx - .62, H + 1.02, 0, { w: .42, d: .42, h: 15, color: '#3f4447', back: 'x0' }, gy); prop('chair', fx + .62, H + 1.02, 0, { w: .42, d: .42, h: 15, color: '#3f4447', back: 'x1' }, gy); }
      else if (id === 'florist' && fx > .5) { prop('flowerbuckets', fx, H + .95, 0, { w: 1.5, d: .5, h: 16, name: '门口的花' }, gy); prop('flowers', fx + 1.2, H + 1.2, 0, { w: .5, d: .5, color: '#c9805a' }, gy); }
      else if (/station|market|supermarket/.test(id) && fx > .5) { prop('crate', fx, H + 1.1, .2, { w: .7, d: .6, h: 22, goods: id === 'station' ? 'parcel' : 'veg' }, gy); prop('crate', fx + .85, H + 1.12, -.15, { w: .6, d: .5, h: 16, goods: id === 'station' ? 'parcel' : 'fruit' }, gy); }
      else if (fx > .5) prop('bench', fx, H + 1.05, 0, { w: 1.5, d: .45, h: 15, color: '#9a7654' }, gy);
      bicycle(W + 1.0, H * .62, Math.PI / 2 + .1, gy);
      return gy;
    }

    // ══ 外壳 ═══════════════════════════════════════════════════
    kit.shopShell = function (D) {
      const W = D.W, H = D.H, id = D.id, cinema = id === 'cinema', street = !cinema && id !== 'library', pal = K.palette, wc = D.wallColor || pal.wall, r0 = (D.rooms || [])[0] || {}, th = .16;
      K.setView(street ? { x0: -1.4, x1: W + 1.7, z0: -1.4, z1: H + 2.0, y0: -.8, y1: 3.4 } : { x0: -.9, x1: W + 1.0, z0: -.9, z1: H + 1.0, y0: -.8, y1: 3.4 }); K.home = null;
      const gy = outside(D, street, cinema);
      // 地板
      const fc = D.floor || pal.floor, fm = cinema ? M(fc, 'fabric') : r0.tile === 'check' ? checkMat(fc, D.floor2 || shade(fc, -.12)) : r0.tile === 'tile' ? M(fc, 'tile', { roughness: .3 }) : M(fc, 'planks');
      rb(W / 2, FY / 2, H / 2, W, FY, H, fm, 0);
      // 两面后墙 + 压顶
      const plaster = M(wc, 'plaster'), trim = M(cinema ? '#24212f' : TRIM, 'paint'), skirt = M(D.skirting || (cinema ? '#24212f' : TRIM), 'paint');
      rb(W / 2 - th / 2, WH / 2, -th / 2, W + th, WH, th, plaster, .004); rb(-th / 2, WH / 2, H / 2, th, WH, H, plaster, .004);
      rb(W / 2 - th / 2, WH + .018, -th / 2, W + th + .05, .036, th + .05, trim, .01); rb(-th / 2, WH + .018, H / 2, th + .05, .036, H + .03, trim, .01);
      const on = (wall, a, b, y0, y1, t, m, r) => { const len = b - a, mid = (a + b) / 2, y = (y0 + y1) / 2, h = y1 - y0; if (len < .02 || h < .005) return; if (wall === 'x0') rb(t / 2, y, mid, len, h, t, m, r, 1, Math.PI / 2); else rb(mid, y, t / 2, len, h, t, m, r); };
      // 墙面装修：砖墙、白瓷砖、小方砖、护墙板、腰线（照 places-data.js 里写的范围）
      for (const f of D.finish || []) { const fill = String(f.fill || ''), m = /brick/.test(fill) ? M('#ffffff', 'brick') : /subway/.test(fill) ? M('#fbfaf6', 'subway') : /tile/.test(fill) ? M('#e6f1f2', 'tile', { roughness: .24 }) : /^#/.test(fill) ? M(fill, 'plaster') : null; if (m) on(f.wall, f.from, f.to, (f.z1 || 0) / 36 + FY, f.z2 ? f.z2 / 36 : WH - .1, .012, m, .002); }
      for (const t of D.trims || []) on(t.wall, t.from, t.to, t.z / 36 - .03, t.z / 36 + .03, .03, M(t.color || TRIM, 'paint'), .012);
      for (const w of D.wainscot || []) { on(w.wall, w.from, w.to, .1, 1.02, .012, trim, .003); on(w.wall, w.from, w.to, 1.02, 1.075, .034, trim, .014); const n = Math.max(1, Math.round((w.to - w.from) / .66)), pw = (w.to - w.from) / n; for (let i = 0; i < n; i++) { const c = w.from + (i + .5) * pw; if (w.wall === 'x0') rb(.015, .58, c, pw - .14, .7, .01, trim, .004, 1, Math.PI / 2); else rb(c, .58, .015, pw - .14, .7, .01, trim, .004); } }
      on('y0', 0, W, FY, FY + .12, .02, skirt, .006); on('x0', 0, H, FY, FY + .12, .02, skirt, .006); on('y0', 0, W, WH - .095, WH - .005, .03, trim, .012); on('x0', 0, H, WH - .095, WH - .005, .03, trim, .012);
      wallShade(W / 2, .22, W, .44, 0, .32); wallShade(.22, H / 2, H, .44, Math.PI / 2, .32); flat(.3, .0255, .3, .6, .6, P.shadowMat('blob', .2));
      if (cinema) {   // 放映厅：侧墙一排吸音软包 + 壁灯，过道两条脚灯
        for (let z = .35; z < H - .6; z += 1.02) { on('x0', z, z + .86, .35, 2.85, .06, M('#4a4468', 'fabric'), .03); if (Math.round(z) % 2) { rb(.1, 2.2, z + .43, .07, .2, .1, M('#c9a24a', 'brass'), .02, 2); K.lamp(.5, 2.1, z + .43, '#ffc98a', 5, 4); } }
        for (const x of [.75, W - .75]) for (let z = 1.9; z < H - .3; z += .6) rb(x, FY + .006, z, .05, .012, .2, K.glow('aisle', { color: '#fff1cf', emissive: '#ffcf80' }, 1.6, 3), .004);
      } else {        // 细轨道 + 射灯头：朝后墙打，夜里是店里的主光
        const blk = M('#2b2e31', 'iron'), spot = K.glow('spot', { color: '#fff3da', emissive: '#ffdca0' }, 1.3, 3.4);
        for (const z of [Math.max(1.05, H * .3), H * .7]) {
          rb(W / 2, 3.04, z, W - 1, .03, .04, blk, .006);
          for (let x = .9; x < W - .55; x += 1.45) { cylb(x, 2.93, z, .012, .11, blk, null, 8); put('cy:14:1', () => new T.CylinderGeometry(1, 1, 1, 14), blk, x, 2.86, z + .03, .05, .14, .05, 0, .5); put('cy:14:1', () => new T.CylinderGeometry(1, 1, 1, 14), spot, x, 2.796, z - .005, .043, .008, .043, 0, .5); }
          for (const fx of [.27, .73]) K.lamp(W * fx, 2.7, z, '#ffe0b4', 11, 8.5);
        }
      }
      // 朝镜头的两条边：矮收边，门口留空立门套（俯视时压矮，走进去才是整扇门）
      const door = (D.spots && D.spots.door) || { x: W - .6, y: H - .5 }, dx = Math.max(.7, Math.min(W - .6, door.x)), curb = M(shade(wc, -.05), 'plaster'), cap = M(cinema ? '#24212f' : TRIM, 'paint');
      const run = (a, b, X) => { if (b - a < .04) return; const l = b - a, m0 = (a + b) / 2; if (X) { rb(W, .07, m0, .1, .14, l, curb, .01); rb(W, .15, m0, .13, .024, l + .02, cap, .008); } else { rb(m0, .07, H, l, .14, .1, curb, .01); rb(m0, .15, H, l + .02, .024, .13, cap, .008); } };
      run(0, dx - .55, false); run(dx + .55, W, false); run(0, H, true);
      const post = M(cinema ? '#24212f' : '#3f4447', 'iron', { name: 'cut' }), head = M(cinema ? '#24212f' : '#3f4447', 'iron', { name: 'cuthide' });
      for (const s of [-.52, .52]) rbb(dx + s, 0, H, .06, 2.15, .12, post, .012); rb(dx, 2.18, H, 1.1, .07, .12, head, .012); rb(dx, FY + .004, H, 1.0, .02, .16, M('#8f8a80', 'metal'), .006);
      // 墙上的东西：先找店铺版，没有就用家里那一套（挂钟、串灯、画）
      for (const item of D.wallItems || []) {
        const fn = SW[item.kind] || kit.wall[item.kind]; if (!fn) continue;
        const mid = (item.a + item.b) / 2, w = item.b - item.a, z1 = item.z1 || 40, z2 = item.z2 || (z1 + 28), y = (z1 + z2) / 72, h = Math.max(.18, (z2 - z1) / 36), x0 = item.wall === 'x0';
        K.owner = '@wall:' + item.id; K.ownerMatrix.makeRotationY(x0 ? Math.PI / 2 : 0); K.ownerMatrix.setPosition(x0 ? 0 : mid, 0, x0 ? mid : 0);
        try { fn(item, w, Math.min(y, WH - h / 2 - .12), h, D); } catch (e) { console.warn('[店里墙上的东西]', item.kind, e); }
      }
      K.owner = null; K.ownerMatrix.identity();
    };

    // ══ 墙上的东西（店铺版）═════════════════════════════════════
    SW.sign = function (it, w, y, h) {
      // 招牌：照数据里的底色、字色、边框色；上面两盏弯臂射灯
      const bg = it.bg || K.palette.accent, bd = it.border || shade(bg, -.3), kb = new T.Color(bg), ki = new T.Color(it.color || '#ffffff'), lb = .3 * kb.r + .59 * kb.g + .11 * kb.b, li = .3 * ki.r + .59 * ki.g + .11 * ki.b;
      const ink = Math.abs(lb - li) < .32 ? shade(bg, lb > .35 ? -.6 : .8) : (it.color || '#ffffff');   // 浅底白字看不清的（奶茶店的粉招牌）换成同色系的深字
      rb(0, y, .03, w + .09, h + .09, .05, M(bd, 'paint'), .024, 2); rb(0, y, .052, w, h, .028, M(bg, 'paint'), .014, 2); card(0, y, .0675, w * .95, h * .82, textMat(it.text || '', bg, ink, w * .95 / (h * .82)));
      const sp = K.glow('sign-spot', { color: '#fff3da', emissive: '#ffdca0' }, 1, 3.2);
      for (const s of [-1, 1]) { const x = s * w * .3, ty = y + h / 2; tube([[x, ty + .06, .02], [x, ty + .2, .08], [x, ty + .21, .2], [x, ty + .14, .27]], .007, brass(), 14, 6); lathe([[.02, .05], [.055, 0]], x, ty + .09, .27, 1, 1, M('#2b2e31', 'iron', { side: T.DoubleSide }), 14, 0, -.5); ball(x, ty + .11, .265, .02, .02, .02, sp); }
    };
    SW.menuboard = function (it, w, y, h) {
      // 粉笔菜单板：木框、黑板、手写的品名和价钱、粉笔槽
      const wood = M('#8a6440', 'wood'), key = (it.title || '') + '|' + (it.lines || []).join('|');
      rb(0, y, .02, w, h, .04, wood, .012, 2);
      card(0, y, .0408, w - .09, h - .09, pic('menu:' + key, 512, Math.round(512 * (h - .09) / (w - .09)), (g, W, H) => {
        g.fillStyle = '#2c3832'; g.fillRect(0, 0, W, H); for (let i = 0; i < 900; i++) { g.fillStyle = 'rgba(255,255,255,' + (.012 + noise(i) * .03) + ')'; g.fillRect(noise(i + 3) * W, noise(i + 9) * H, 14 + noise(i + 5) * 60, 1 + noise(i + 7) * 2); }
        g.textBaseline = 'middle'; g.textAlign = 'center'; g.fillStyle = '#f6d98a'; const ts = Math.min(H * .2, W * .13); g.font = '700 ' + ts + 'px "KaiTi","STKaiti","楷体",' + FONT; g.fillText(it.title || '今日', W / 2, H * .15);
        g.strokeStyle = 'rgba(246,239,220,.7)'; g.lineWidth = 2; g.beginPath(); g.moveTo(W * .16, H * .27); g.lineTo(W * .84, H * .27); g.stroke();
        const ls = it.lines || [], fs = Math.min((H * .66) / Math.max(1, ls.length) * .62, W * .085); g.font = '500 ' + fs + 'px "KaiTi","STKaiti","楷体",' + FONT;
        ls.forEach((s, i) => { const yy = H * .36 + (i + .5) * (H * .6) / ls.length, m = String(s).match(/^(.*?)(\s*[+]?\d+)$/); g.fillStyle = ['#f6efdc', '#f6c9d4', '#cfe6c9', '#f6efdc'][i % 4]; if (m) { g.textAlign = 'left'; g.fillText(m[1], W * .09, yy); g.textAlign = 'right'; g.fillStyle = '#f6d98a'; g.fillText(m[2].trim(), W * .92, yy); } else { g.textAlign = 'center'; g.fillText(s, W / 2, yy); } });
      }, { rough: .95 }));
      rb(0, y - h / 2 - .012, .06, w * .5, .02, .06, wood, .006); for (let i = 0; i < 3; i++) cylH(-.08 + i * .07, y - h / 2 + .004, .065, .007, .05, M(['#fbf8f0', '#f6c9d4', '#f6e27a'][i], 'matte'), 'x', 6);
    };
    SW.noticeboard = function (it, w, y, h) {
      // 软木公告栏：钉着几张便签和通知
      rb(0, y, .016, w, h, .032, M('#a87c52', 'wood'), .01, 2);
      card(0, y, .0328, w - .07, h - .07, pic('cork:' + (it.name || '') + Math.round(w / h * 10), 512, Math.round(512 * (h - .07) / (w - .07)), (g, W, H) => {
        g.fillStyle = '#c9a57a'; g.fillRect(0, 0, W, H); for (let i = 0; i < 2600; i++) { g.fillStyle = ['rgba(120,84,50,.28)', 'rgba(240,220,180,.3)', 'rgba(90,60,36,.22)'][i % 3]; g.fillRect(noise(i + 2) * W, noise(i + 8) * H, 2 + noise(i) * 3, 2 + noise(i + 4) * 2); }
        const notes = [[.06, .1, .4, .5, '#fbf8f0'], [.52, .08, .2, .3, '#ffe27a'], [.76, .12, .2, .36, '#f6c9d4'], [.5, .46, .3, .44, '#fbf8f0'], [.08, .66, .32, .26, '#cfe6f6'], [.83, .56, .14, .3, '#cfe6c9']];
        notes.forEach((n, i) => { g.save(); g.translate(n[0] * W + n[2] * W / 2, n[1] * H + n[3] * H / 2); g.rotate((noise(i + 31) - .5) * .12); const nw = n[2] * W, nh = n[3] * H; g.shadowColor = 'rgba(0,0,0,.25)'; g.shadowBlur = 6; g.shadowOffsetY = 2; g.fillStyle = n[4]; g.fillRect(-nw / 2, -nh / 2, nw, nh); g.shadowColor = 'transparent';
          if (i === 0) { g.fillStyle = '#b3261e'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 ' + Math.min(nh * .24, nw / ((it.name || '公告').length + 1)) + 'px ' + FONT; g.fillText(it.name || '公告', 0, -nh * .28); }
          g.strokeStyle = 'rgba(70,80,96,.55)'; g.lineWidth = 2; for (let k = (i === 0 ? 2 : 0); k < 5; k++) { const yy = -nh * .34 + k * nh * .17; g.beginPath(); g.moveTo(-nw * .38, yy); g.lineTo(-nw * .38 + nw * (.4 + noise(i * 7 + k) * .36), yy); g.stroke(); }
          g.fillStyle = ['#d9473a', '#3f6fb5', '#f2c14e'][i % 3]; g.beginPath(); g.arc(0, -nh / 2 + 8, 6, 0, 7); g.fill(); g.restore(); });
      }, { rough: .95 }));
    };
    SW.shelfwall = function (it, w, y) {
      // 墙上的搁板：咖啡店是一墙的杯子，面馆是一排调料
      const wood = M('#8a6440', 'wood'), rows = it.rows || 1, cups = /杯/.test(it.name || '');
      for (let j = 0; j < rows; j++) {
        const yy = y - .12 + j * .34; rb(0, yy, .12, w, .03, .24, wood, .008, 2); for (const s of [-1, 0, 1]) { rb(s * (w / 2 - .12), yy - .08, .02, .03, .16, .03, M('#3a3f44', 'iron'), .006); rod([s * (w / 2 - .12), yy - .15, .03], [s * (w / 2 - .12), yy - .02, .2], .008, M('#3a3f44', 'iron')); }
        const n = Math.floor((w - .1) / .135);
        for (let i = 0; i < n; i++) { const x = -w / 2 + .11 + i * (w - .2) / Math.max(1, n - 1), k = hash(it.id + j + i) % 7, ty = yy + .015;
          if (cups && k < 4) mug(x, ty, .12, ['#f6f1e6', '#d98c7a', '#7fa8a0', '#e9d9a8'][k], .95);
          else if (k === 6) potted(x, ty, .12, .7, 'succulent');
          else { cylb(x, ty, .12, .036, .1 + (k % 3) * .02, clear(['#e9c9a0', '#b9783a', '#f3e6c9', '#8a5a34', '#d9b58a', '#c9503a'][k % 6], .7), null, 10); cylb(x, ty + .1 + (k % 3) * .02, .12, .038, .018, M(cups ? '#b98a5e' : '#c9503a', 'paint'), null, 10); } }
      }
    };
    SW.lockers = function (it, w, y, h) {
      // 快递柜：一格一格的柜门，中间一块取件屏
      const cols = Math.max(3, Math.round(w / .42)), rows = Math.max(4, Math.round(h / .42)), cw = w / cols, ch = (h - .22) / rows, y0 = y - h / 2 + .06, body = M('#e3e7ea', 'paint'), doorM = M('#f4f6f7', 'satin'), mid = Math.floor(cols / 2);
      rb(0, y, .2, w, h, .4, body, .012, 2); rb(0, y + h / 2 - .08, .402, w - .02, .13, .006, M(K.palette.accent, 'paint'), 0); card(0, y + h / 2 - .08, .4055, w * .6, .1, textMat('智能快递柜  24h', K.palette.accent, '#ffffff', w * .6 / .1));
      for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) { const x = -w / 2 + (i + .5) * cw, yy = y0 + (j + .5) * ch;
        if (i === mid && (j === rows - 2 || j === rows - 3)) { if (j === rows - 2) { rb(x, yy - ch / 2, .402, cw - .03, ch * 2 - .03, .006, M('#2b2e31', 'satin'), .004); rb(x, yy + ch * .05, .406, cw - .09, ch * .7, .003, K.glow('locker-lcd', { color: '#10221c', emissive: '#7fd6ff' }, .9, 1.8), 0); for (let k = 0; k < 9; k++) rb(x - .05 + (k % 3) * .05, yy - ch * .62 - Math.floor(k / 3) * .045, .406, .034, .03, .004, M('#d9dde0', 'plastic'), 0); } continue; }
        rb(x, yy, .402, cw - .022, ch - .022, .008, doorM, .006); rb(x + cw / 2 - .05, yy, .408, .012, .05, .006, M('#8f969c', 'metal'), 0); rb(x - cw / 2 + .06, yy + ch / 2 - .045, .4065, .05, .028, .001, M(K.palette.accent, 'paint'), 0); }
    };
    function smallArt(kind, i) {
      return pic('sart:' + kind + i, 256, 320, (g, W, H) => {
        if (kind === 'flower') { g.fillStyle = '#f6f1e4'; g.fillRect(0, 0, W, H); const cx = W / 2; g.strokeStyle = '#7a9a62'; g.lineWidth = 4; g.beginPath(); g.moveTo(cx, H * .9); g.quadraticCurveTo(cx + (i - 1) * 20, H * .6, cx, H * .34); g.stroke(); for (const s of [-1, 1]) { g.fillStyle = '#8fb074'; g.beginPath(); g.ellipse(cx + s * 26, H * .64, 26, 10, s * .6, 0, 7); g.fill(); } g.fillStyle = ['#e58aa0', '#f2c14e', '#b99ae0'][i % 3]; for (let k = 0; k < 7; k++) { const a = k / 7 * 6.283; g.beginPath(); g.ellipse(cx + Math.cos(a) * 30, H * .3 + Math.sin(a) * 30, 22, 12, a, 0, 7); g.fill(); } g.fillStyle = '#f6e27a'; g.beginPath(); g.arc(cx, H * .3, 14, 0, 7); g.fill(); }
        else if (kind === 'hair') { g.fillStyle = ['#e9dff2', '#f2e3d9', '#dfe9f2'][i % 3]; g.fillRect(0, 0, W, H); g.fillStyle = '#f2d2bd'; g.beginPath(); g.ellipse(W / 2, H * .46, 56, 70, 0, 0, 7); g.fill(); g.fillRect(W / 2 - 22, H * .62, 44, 60); g.fillStyle = ['#3b2a20', '#c98242', '#6b5b95'][i % 3]; g.beginPath(); if (i % 3 === 0) { g.ellipse(W / 2, H * .36, 70, 62, 0, Math.PI, 0); g.rect(W / 2 - 70, H * .36, 30, 130); g.rect(W / 2 + 40, H * .36, 30, 130); } else if (i % 3 === 1) { g.ellipse(W / 2, H * .34, 66, 50, 0, Math.PI, 0); g.ellipse(W / 2 + 40, H * .2, 34, 30, 0, 0, 7); } else { g.ellipse(W / 2, H * .36, 72, 64, 0, Math.PI * .9, Math.PI * .1); } g.fill(); g.fillStyle = '#5b4636'; g.fillRect(0, H - 52, W, 52); g.fillStyle = '#f6efdc'; g.font = '600 24px Georgia,serif'; g.textAlign = 'center'; g.fillText(['BOB', 'CURL', 'SHORT'][i % 3], W / 2, H - 20); }
        else { const s = g.createLinearGradient(0, 0, 0, H); s.addColorStop(0, ['#f1dfc2', '#cfe3ee', '#f6d9cf'][i % 3]); s.addColorStop(1, '#fbf6ea'); g.fillStyle = s; g.fillRect(0, 0, W, H); ['#b9c4b0', '#8fa598', '#6d8a80'].forEach((c, q) => { g.fillStyle = c; g.beginPath(); g.moveTo(0, H * (.5 + q * .14)); for (let j = 0; j <= 8; j++) g.lineTo(j * W / 8, H * (.52 + q * .14) + Math.sin(j * .9 + q * 2 + i) * 30); g.lineTo(W, H); g.lineTo(0, H); g.fill(); }); g.fillStyle = '#f6c98a'; g.beginPath(); g.arc(W * (.3 + i * .2), H * .26, 28, 0, 7); g.fill(); }
      }, { rough: .85 });
    }
    SW.frames = function (it, w, y, h) {
      const name = it.name || '', kind = /花/.test(name) ? 'flower' : /发型/.test(name) ? 'hair' : 'scene', n = w > 1.3 ? 3 : 2, fw = Math.min(h * .78, (w - .08 * (n - 1)) / n);
      for (let i = 0; i < n; i++) { const x = -(n - 1) / 2 * (fw + .08) + i * (fw + .08), yy = y + (i % 2 ? -.03 : .03), fh = fw * 1.25; rb(x, yy, .016, fw, fh, .032, M(i % 2 ? '#2b2e31' : '#b98a5e', i % 2 ? 'paint' : 'wood'), .008, 2); rb(x, yy, .03, fw - .04, fh - .04, .008, M('#fbf8f0', 'paper'), 0); card(x, yy, .0345, fw * .76, fh * .78, smallArt(kind, i)); }
    };
    SW.bigwindow = function (it, w, y, h) {
      // 落地大窗：深色窗框、分格、窗外的街景（核心会按天色换），窗下一条木窗台
      const fr = M('#3f4447', 'iron'), glassM = K.mat('#f2f4f2', 'glass'), wood = M(K.palette.wood || '#8a6440', 'wood'), n = Math.max(2, Math.round(w / 1.0));
      rb(0, y, .016, w + .12, h + .12, .04, fr, .012); rb(0, y, .03, w, h, .012, M('#59636a', 'matte'), 0); K.box(0, y, .04, w - .03, h - .03, .006, glassM);
      for (let i = 0; i <= n; i++) rb(-w / 2 + i * w / n, y, .052, .04, h, .03, fr, .008); for (const s of [-1, 1]) rb(0, y + s * (h / 2 - .02), .052, w, .04, .03, fr, .008); rb(0, y + h * .22, .05, w, .028, .024, fr, .006);
      rb(0, y - h / 2 - .04, .17, w + .2, .05, .34, wood, .016, 2); for (let i = 0; i <= n; i++) rb(-w / 2 + .1 + i * (w - .2) / n, y - h / 2 - .14, .09, .03, .16, .16, fr, .008);
      const sy = y - h / 2 - .015; potted(-w * .38, sy, .2, 1, 'succulent'); book(w * .12, sy, .2, .16, .2, '#7fa8a0', .3, .022); potted(w * .4, sy, .2, 1.1, 'fern', '#f3efe6');
    };
    SW.mirrorrow = function (it, w, y, h) {
      // 理发店的一排镜子：木框、镜面、两侧的化妆灯泡、镜下一条台面和瓶瓶罐罐
      const n = it.n || 2, mw = Math.min(1.3, (w - .3 * (n - 1)) / n), wood = M('#8a6440', 'wood'), bulbM = K.glow('mirror-bulb', { color: '#fff6e0', emissive: '#ffdca0' }, 1.1, 3.4);
      for (let i = 0; i < n; i++) {
        const x = -w / 2 + mw / 2 + i * (w - mw) / Math.max(1, n - 1);
        rb(x, y, .02, mw, h, .04, wood, .03, 2); rb(x, y, .042, mw - .1, h - .1, .012, M('#e6f1f6', 'satin', { roughness: .04, metalness: .55, envMapIntensity: 1.7 }), .02, 2);
        for (const s of [-1, 1]) for (let k = 0; k < 5; k++) ball(x + s * (mw / 2 - .025), y - h / 2 + .12 + k * (h - .24) / 4, .046, .022, .022, .022, bulbM);
        rb(x, y - h / 2 - .09, .16, mw + .1, .04, .32, M('#f1eee6', 'marble'), .012, 2); rb(x, y - h / 2 - .2, .1, mw - .1, .18, .2, wood, .01);
        const cols = ['#6b5b95', '#f2c14e', '#7fa8a0', '#e58aa0']; for (let k = 0; k < 4; k++) { const bx = x - mw * .32 + k * .1; cylb(bx, y - h / 2 - .07, .14, .026, .11 + (k % 2) * .03, M(cols[k], 'plastic'), null, 10); cylb(bx, y - h / 2 + .04 + (k % 2) * .03, .14, .01, .03, M('#f4f5f3', 'plastic'), null, 8); }
        cylH(x + mw * .25, y - h / 2 - .04, .2, .03, .16, M('#2b2e31', 'plastic'), 'x', 12); rb(x + mw * .2, y - h / 2 - .1 + .03, .22, .03, .1, .03, M('#2b2e31', 'plastic'), .01, 2, 0, 0, .3);
        K.lamp(x, y + .1, .5, '#ffe2bc', 6, 4);
      }
    };
    SW.screen = function (it, w, y, h) {
      // 银幕：黑边框、发光的画面、两边红丝绒幕布和一道幕头
      const t = K.texx('cinema-screen', 768, 384, (g, W, H) => { const s = g.createLinearGradient(0, 0, W, H); s.addColorStop(0, '#1b2a55'); s.addColorStop(.5, '#3f5fa8'); s.addColorStop(1, '#f2a98a'); g.fillStyle = s; g.fillRect(0, 0, W, H); for (let i = 0; i < 160; i++) { g.fillStyle = 'rgba(255,255,255,' + (.2 + noise(i) * .7) + ')'; g.beginPath(); g.arc(noise(i + 2) * W, noise(i + 9) * H * .6, .8 + noise(i + 5) * 2, 0, 7); g.fill(); } g.fillStyle = 'rgba(20,24,44,.75)'; g.beginPath(); g.moveTo(0, H); for (let j = 0; j <= 12; j++) g.lineTo(j * W / 12, H * .72 + Math.sin(j * 1.3) * 26 + noise(j) * 30); g.lineTo(W, H); g.fill(); g.fillStyle = '#fff6dc'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 64px ' + FONT; g.fillText('星 光 影 城', W / 2, H * .4); g.font = '400 30px ' + FONT; g.fillText('— 即 将 开 场 —', W / 2, H * .58); }, { clamp: true });
      rb(0, y, .05, w + .16, h + .16, .1, M('#17171c', 'matte'), .02, 2); card(0, y, .102, w, h, K.glow('cinema-screen', { map: t, emissiveMap: t, emissive: '#ffffff', color: '#20242c', roughness: .5 }, 1.0, 1.25));
      for (const s of [-1, 1]) drape(s * (w / 2 + .32), y + h / 2 + .22, .12, .62, .11, '#8f2a2e', .2); drape(0, y + h / 2 + .3, y + h / 2 - .04, w + 1.2, .08, '#7a2226', .26); rb(0, y + h / 2 + .33, .2, w + 1.3, .07, .16, M('#c9a24a', 'brass'), .02, 2);
      K.lamp(0, y, 1.6, '#9fb6ff', 14, 9);
    };
  });
})();
