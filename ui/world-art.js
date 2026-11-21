// 街区的画法：地面（草地、马路、人行道、江）、楼（墙面材质、店面、招牌、窗户、屋顶）、街上的小东西（树、路灯、长椅……）、
// 来往的车和路人。复用 house-art.js 的等距工具；返回 { depth, node } 交给 house.js 排遮挡。
window.__WorldArt = (function () {
  'use strict';
  var A = window.__HouseArt;
  var P = A.P, el = A.el, poly = A.poly, seg = A.seg, box = A.box, cyl = A.cyl, blob = A.blob, shade = A.shade, edge = A.edge;
  var rectZ = A.rectZ, quadX = A.quadX, quadY = A.quadY, ellZ = A.ellZ;
  var BASE = 26;
  var WZ = -6;   // 江面比岸低一截，看得见石砌的堤岸

  // 固定的伪随机：同一个编号每次画出来一样（窗帘、灯亮不亮、草丛位置）
  function rnd(i) { var x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }

  // ── 材质：按颜色现做 SVG pattern，斜切贴到两面立面上 ─────────────
  var MADE = {};
  var TILE = { brick: [12, 6], tile: [6, 6], siding: [10, 5], stone: [20, 10], plaster: [9, 9], gravel: [7, 7], asphalt: [9, 9] };
  function mat(kind, color, face) {
    var id = 'm-' + kind + '-' + color.slice(1) + '-' + (face || 't');
    if (MADE[id] && document.getElementById(id)) return 'url(#' + id + ')';
    MADE[id] = 1;
    var T = TILE[kind] || [8, 8];
    var tf = face === 'y' ? 'matrix(1,0.5,0,1,0,0)' : face === 'x' ? 'matrix(1,-0.5,0,1,0,0)' : null;
    var pt = el('pattern', { id: id, width: T[0], height: T[1], patternUnits: 'userSpaceOnUse', patternTransform: tf }, document.querySelector('#scene defs'));
    el('rect', { width: T[0], height: T[1], fill: color }, pt);
    function line(d, c, w) { el('path', { d: d, stroke: c, 'stroke-width': w, fill: 'none' }, pt); }
    function dot(x, y, r, c) { el('circle', { cx: x, cy: y, r: r, fill: c }, pt); }
    if (kind === 'brick') {
      el('rect', { x: 6.6, y: 0.6, width: 5, height: 2.2, fill: shade(color, 0.92) }, pt);
      el('rect', { x: 0.6, y: 3.6, width: 5, height: 2.2, fill: shade(color, 1.06) }, pt);
      line('M0 .25H12M0 3.25H12M.25 0V3M6.25 3V6', shade(color, 1.28), 0.6);
    } else if (kind === 'tile') {
      line('M0 .25H6M.25 0V6', shade(color, 0.9), 0.5);
    } else if (kind === 'siding') {
      line('M0 4.6H10', shade(color, 0.8), 0.9);
      line('M0 .5H10', shade(color, 1.12), 0.5);
    } else if (kind === 'stone') {
      line('M0 .3H20M0 5.3H20M.3 0V5M10.3 5V10', shade(color, 0.86), 0.7);
    } else if (kind === 'plaster') {
      dot(2, 3, 0.5, shade(color, 0.95)); dot(6.5, 7, 0.4, shade(color, 1.05));
    } else if (kind === 'gravel') {
      dot(1.5, 2, 0.7, shade(color, 0.88)); dot(5, 5, 0.6, shade(color, 1.1)); dot(4, 1, 0.4, shade(color, 0.92));
    } else if (kind === 'asphalt') {
      dot(2, 2, 0.6, shade(color, 1.14)); dot(6.5, 5, 0.5, shade(color, 0.88)); dot(4, 8, 0.4, shade(color, 1.1));
    }
    return 'url(#' + id + ')';
  }

  // ── 地面 ───────────────────────────────────────────────────
  var GROUND = { grass: '#a5cf8a', road: '#5f636a', walk: '#e2dbcd', paver: '#d8cfbf', path: '#e6d9bb', deck: '#c9ad85', water: '#69acd1' };
  var CURB = 2.2;   // 人行道比马路高一点

  function waterBand(WD) {
    var w = WD.ground.filter(function (g0) { return g0.kind === 'water'; })[0];
    return w ? [w.y, w.y + w.d] : null;
  }
  // 地基侧面：草皮 → 表土 → 底土；右侧面上江那一段露出水
  function baseSides(layer, WD) {
    var W = WD.W, H = WD.H, wb = waterBand(WD), i;
    var segs = wb ? [[0, wb[0], 1], [wb[0], wb[1], 0], [wb[1], H, 1]] : [[0, H, 1]];
    segs.forEach(function (s) {
      if (s[2]) {
        poly(layer, quadX(W, s[0], s[1], -BASE, 0), '#5a463a');
        poly(layer, quadX(W, s[0], s[1], -11, -4), '#6e5442');
        poly(layer, quadX(W, s[0], s[1], -4, 0), '#7da463');
      } else {
        poly(layer, quadX(W, s[0], s[1], -BASE, WZ), '#4b3c32');
        poly(layer, quadX(W, s[0], s[1], -16, WZ), '#4f93b8');
        poly(layer, quadX(W, s[0], s[1], -16, -13), 'rgba(30,60,90,.25)');
      }
    });
    poly(layer, quadY(H, 0, W, -BASE, 0), '#5a463a');
    poly(layer, quadY(H, 0, W, -11, -4), '#6e5442');
    poly(layer, quadY(H, 0, W, -4, 0), '#7da463');
    poly(layer, quadX(W, 0, H, -BASE, 0), 'url(#fshade)');
    poly(layer, quadY(H, 0, W, -BASE, 0), 'url(#fshade)');
    for (i = 0; i < 70; i++) {
      var t = rnd(i) * H, z = -14 - rnd(i + 50) * 10;
      if (wb && t > wb[0] && t < wb[1]) continue;
      blob(layer, P(W, t, z), 0.8 + rnd(i + 7), rnd(i + 3) < 0.5 ? '#6b5646' : '#4a3b31');
    }
    for (i = 0; i < 60; i++) blob(layer, P(rnd(i + 70) * W, H, -14 - rnd(i + 120) * 10), 0.8 + rnd(i + 9), rnd(i + 5) < 0.5 ? '#6b5646' : '#4a3b31');
    seg(layer, P(W, 0, 0), P(W, H, 0), 'rgba(255,255,255,.25)', 1);
    seg(layer, P(0, H, 0), P(W, H, 0), 'rgba(255,255,255,.3)', 1);
  }

  function skipAt(g0, v) { return (g0.skip || []).some(function (r) { return v > r[0] && v < r[1]; }); }

  function drawPatch(layer, g0, idx) {
    var fill = g0.fill || GROUND[g0.kind], i, t;
    var x = g0.x, y = g0.y, w = g0.w, d = g0.d;
    if (g0.kind === 'walk') {
      // 抬高的人行道：路沿石的两个侧面 + 方砖
      poly(layer, quadY(y + d, x, x + w, 0, CURB), '#b9b1a3');
      poly(layer, quadX(x + w, y, y + d, 0, CURB), '#a79f92');
      poly(layer, rectZ(x, y, w, d, CURB), fill);
      for (t = 0.5; t < w; t += 0.5) seg(layer, P(x + t, y, CURB), P(x + t, y + d, CURB), shade(fill, 0.9), 0.6);
      for (t = 0.4; t < d; t += 0.4) seg(layer, P(x, y + t, CURB), P(x + w, y + t, CURB), shade(fill, 0.9), 0.6);
      var along = w >= d;
      poly(layer, along ? rectZ(x, y + d - 0.12, w, 0.12, CURB) : rectZ(x + w - 0.12, y, 0.12, d, CURB), '#cfc7b8');
      return;
    }
    if (g0.kind === 'water') {
      // 北岸的石砌堤岸（朝 +y 那面看得见）；水面比岸低 WZ，南岸那条边贴着岸（岸在前面，挡住水）
      poly(layer, quadY(y, x, x + w, WZ, 0), mat('stone', '#a39c8e', 'y'));
      poly(layer, quadY(y, x, x + w, WZ, WZ + 1.5), 'rgba(40,60,70,.35)');
      poly(layer, [P(x, y, WZ), P(x + w, y, WZ), P(x + w, y + d, 0), P(x, y + d, 0)], fill);
      poly(layer, [P(x, y, WZ), P(x + w, y, WZ), P(x + w, y + d * 0.45, WZ), P(x, y + d * 0.45, WZ)], 'rgba(255,255,255,.07)');
      poly(layer, rectZ(x, y, w, 0.18, WZ), 'rgba(220,240,250,.5)');
      var shw = el('g', { 'class': 'shimmer' }, layer);
      for (i = 0; i < Math.round(w * 1.4); i++) {
        var wx = x + rnd(i + 4000) * w, wy = y + 0.3 + rnd(i + 4100) * (d - 1.0);
        seg(shw, P(wx, wy, WZ + 0.5), P(wx + 0.5, wy, WZ + 0.5), 'rgba(255,255,255,.55)', 1.2).style.animationDelay = (i * 0.17 % 3).toFixed(2) + 's';
      }
      return;
    }
    if (g0.kind === 'bridge') {
      // 桥：桥面（马路 + 两边窄人行道）+ 侧面的石拱
      poly(layer, quadX(x + w, y, y + d, WZ, 0), mat('stone', '#b9b1a3', 'x'));
      [0.25, 0.5, 0.75].forEach(function (f0) {
        var c0 = y + d * f0, pts0 = [];
        for (var k = 0; k <= 10; k++) { var a = Math.PI * k / 10; pts0.push(P(x + w + 0.004, c0 - Math.cos(a) * d * 0.11, WZ + Math.sin(a) * 4)); }
        poly(layer, pts0, '#5b5e63');
      });
      poly(layer, rectZ(x, y, w, d, 0), mat('asphalt', GROUND.road));
      poly(layer, rectZ(x, y, 0.35, d, 0.6), '#d9d2c4'); poly(layer, rectZ(x + w - 0.35, y, 0.35, d, 0.6), '#d9d2c4');
      for (var bt = 0.3; bt < d - 0.4; bt += 1.2) seg(layer, P(x + w / 2, y + bt, 0), P(x + w / 2, y + bt + 0.6, 0), '#f1dc8a', 1.6);
      return;
    }
    poly(layer, rectZ(x, y, w, d, 0), g0.kind === 'road' || g0.kind === 'lot' ? mat('asphalt', g0.kind === 'lot' ? '#7d828a' : fill) : g0.kind === 'court' ? '#c8674a' : fill);
    if (g0.kind === 'lot') {
      for (t = 0; t <= w + 0.01; t += 1.8) seg(layer, P(x + t, y + 0.15, 0), P(x + t, y + 2.0, 0), 'rgba(255,255,255,.8)', 1.2);
      seg(layer, P(x, y + 0.15, 0), P(x + w, y + 0.15, 0), 'rgba(255,255,255,.8)', 1.2);
      poly(layer, quadY(y + d, x, x + w, 0, 1.2), '#cfc7b8');
    } else if (g0.kind === 'court') {
      var ln = function (a, b) { return seg(layer, P(a[0], a[1], 0.2), P(b[0], b[1], 0.2), '#ffffff', 1.4); };
      var m0 = 0.25;
      poly(layer, rectZ(x + m0, y + m0, w - 2 * m0, d - 2 * m0, 0.2), 'none', { stroke: '#ffffff', 'stroke-width': 1.4 });
      ln([x + w / 2, y + m0], [x + w / 2, y + d - m0]);
      poly(layer, ellZ(x + w / 2, y + d / 2, 0.6, 0.6, 0.2), 'none', { stroke: '#ffffff', 'stroke-width': 1.4 });
      [[x + m0, 1], [x + w - m0, -1]].forEach(function (e) {
        poly(layer, rectZ(Math.min(e[0], e[0] + e[1] * 1.3), y + d / 2 - 0.5, 1.3, 1.0, 0.2), '#b55a3f', { stroke: '#ffffff', 'stroke-width': 1.2 });
        var arc = [];
        for (var k = 0; k <= 12; k++) { var a = -Math.PI / 2 + Math.PI * k / 12; arc.push(P(e[0] + e[1] * Math.cos(a) * 2.0, y + d / 2 + Math.sin(a) * 1.7, 0.2)); }
        el('polyline', { points: arc.map(function (q) { return q[0].toFixed(1) + ',' + q[1].toFixed(1); }).join(' '), fill: 'none', stroke: '#ffffff', 'stroke-width': 1.3 }, layer);
      });
    } else if (g0.kind === 'grass') {
      for (i = 0; i < 46; i++) {
        var r = 0.5 + rnd(i + 900) * 1.3;
        var px = x + r + rnd(idx * 100 + i) * (w - 2 * r), py = y + r * 0.7 + rnd(idx * 100 + i + 500) * (d - 1.4 * r);
        poly(layer, ellZ(px, py, r, r * 0.7, 0), shade(fill, rnd(i + 77) < 0.5 ? 1.08 : 0.94), { opacity: 0.7 });
      }
      for (i = 0; i < 170; i++) {
        var p0 = P(x + rnd(i + 1300) * w, y + rnd(i + 1700) * d, 0);
        el('path', { d: 'M' + (p0[0] - 1.5).toFixed(1) + ',' + p0[1].toFixed(1) + ' l1.5,-3.2 l1.5,3.2', stroke: shade(fill, 0.78), 'stroke-width': 0.8, fill: 'none' }, layer);
      }
      for (i = 0; i < 60; i++) {
        blob(layer, P(x + rnd(i + 2100) * w, y + rnd(i + 2500) * d, 0), 1.3, ['#ffffff', '#fff1a8', '#f7bfd0', '#ffffff'][i % 4]);
      }
    } else if (g0.kind === 'road') {
      var lx = g0.lane === 'x', len = lx ? w : d;
      for (t = 0; t < len; t += 0.25) {
        if (skipAt(g0, (lx ? x : y) + t + 0.12)) continue;
        // 两边的白实线
        if (lx) { seg(layer, P(x + t, y + 0.12, 0), P(x + t + 0.25, y + 0.12, 0), 'rgba(255,255,255,.75)', 1.1); seg(layer, P(x + t, y + d - 0.12, 0), P(x + t + 0.25, y + d - 0.12, 0), 'rgba(255,255,255,.75)', 1.1); }
        else { seg(layer, P(x + 0.12, y + t, 0), P(x + 0.12, y + t + 0.25, 0), 'rgba(255,255,255,.75)', 1.1); seg(layer, P(x + w - 0.12, y + t, 0), P(x + w - 0.12, y + t + 0.25, 0), 'rgba(255,255,255,.75)', 1.1); }
      }
      for (t = 0.3; t < len - 0.4; t += 1.2) {
        if (skipAt(g0, (lx ? x : y) + t + 0.3)) continue;
        var a = lx ? P(x + t, y + d / 2, 0) : P(x + w / 2, y + t, 0);
        var b = lx ? P(x + t + 0.6, y + d / 2, 0) : P(x + w / 2, y + t + 0.6, 0);
        seg(layer, a, b, '#f1dc8a', 1.6);
      }
      // 几道补过的路面
      for (i = 0; i < 4; i++) {
        var pw = lx ? 0.5 + rnd(i) * 0.6 : 0.3, pd = lx ? 0.3 : 0.5 + rnd(i) * 0.6;
        var cx0 = x + 0.2 + rnd(idx * 10 + i) * (w - pw - 0.4), cy0 = y + 0.2 + rnd(idx * 10 + i + 40) * (d - pd - 0.4);
        poly(layer, rectZ(cx0, cy0, pw, pd, 0), shade(fill, 0.92), { opacity: 0.6 });
      }
    } else if (g0.kind === 'paver') {
      var k = 0;
      for (var a0 = 0; a0 < w - 0.01; a0 += 0.5) {
        for (var b0 = 0; b0 < d - 0.01; b0 += 0.5) {
          k++;
          var cw = Math.min(0.5, w - a0), cd = Math.min(0.5, d - b0);
          poly(layer, rectZ(x + a0 + 0.03, y + b0 + 0.03, cw - 0.06, cd - 0.06, 0), shade(fill, (k + (a0 * 2 | 0)) % 2 ? 1.03 : 0.95));
        }
      }
    } else if (g0.kind === 'path') {
      for (i = 0; i < 40; i++) blob(layer, P(x + rnd(i + idx * 33) * w, y + rnd(i + idx * 33 + 9) * d, 0), 0.9, shade(fill, rnd(i) < 0.5 ? 0.86 : 1.06));
      seg(layer, P(x, y + d, 0), P(x + w, y + d, 0), shade(fill, 0.85), 1);
      seg(layer, P(x + w, y, 0), P(x + w, y + d, 0), shade(fill, 0.85), 1);
    } else if (g0.kind === 'deck') {
      for (t = 0.25; t < d; t += 0.25) seg(layer, P(x, y + t, 0), P(x + w, y + t, 0), shade(fill, 0.84), 0.7);
      for (i = 0; i < 60; i++) {
        var jx = x + rnd(i + 3000) * w, jy = y + Math.floor(rnd(i + 3100) * (d / 0.25)) * 0.25;
        seg(layer, P(jx, jy, 0), P(jx, jy + 0.25, 0), shade(fill, 0.82), 0.6);
      }
      poly(layer, quadY(y + d, x, x + w, -4, 0), shade(fill, 0.7));
    }
  }

  var FERRIS_R = 3.0;   // 摩天轮半径（格）；轮子竖向半径 R*36 像素，轮心高 R*36+18
  var NO_SHADOW = { railing: 1, railingY: 1, blanket: 1, fence: 1, players: 1, boat: 1, fisher: 1 };
  // 投影：太阳在左后方，影子落向右前（+x）
  function shadows(layer, WD, light) {
    var a = light.key === 'day' ? 0.26 : light.key === 'night' ? 0.1 : 0.18;
    var g = el('g', { filter: 'url(#soft)', opacity: a, 'pointer-events': 'none' }, layer);
    var c = '#1d2b1e';
    WD.buildings.forEach(function (b) {
      var lx = b.h / 90, ly = b.h / 260;
      poly(g, [P(b.x, b.y, 0), P(b.x + b.w, b.y, 0), P(b.x + b.w + lx, b.y + ly, 0), P(b.x + b.w + lx, b.y + b.d + ly, 0), P(b.x + lx, b.y + b.d + ly, 0), P(b.x, b.y + b.d, 0)], c);
    });
    WD.props.forEach(function (p) {
      var s = p.s || 1;
      if (p.kind === 'tree') poly(g, ellZ(p.x + 0.4 * s, p.y + 0.12 * s, 0.75 * s, 0.5 * s, 0), c);
      else if (p.kind === 'lamp') poly(g, [P(p.x, p.y - 0.04, 0), P(p.x + 0.85, p.y + 0.25, 0), P(p.x + 0.85, p.y + 0.35, 0), P(p.x, p.y + 0.04, 0)], c);
      else if (p.kind === 'ferris') poly(g, ellZ(p.x + 2.0, p.y + 0.6, FERRIS_R + 0.2, 0.7, 0), c);
      else if (p.w && p.d && !NO_SHADOW[p.kind]) poly(g, rectZ(p.x, p.y, p.w + 0.25, p.d + 0.08, 0), c);
    });
  }

  function onWalk(WD, x, y) {
    return WD.ground.some(function (g0) { return g0.kind === 'walk' && x > g0.x && x < g0.x + g0.w && y > g0.y && y < g0.y + g0.d; });
  }

  function drawGround(layer, WD, light) {
    layer.textContent = '';
    var W = WD.W, H = WD.H;
    if (WD.outer) {
      // 城外（world-outskirts.js）：一整片草地垫底，接出去的马路、人行道、江画在上面；不再是悬空的一块地
      var o = WD.outer;
      poly(layer, rectZ(o.x0, o.y0, o.x1 - o.x0, o.y1 - o.y0, 0), GROUND.grass);
      for (var gi = 0; gi < 220; gi++) {
        var gx = o.x0 + rnd(gi + 7000) * (o.x1 - o.x0), gy = o.y0 + rnd(gi + 7300) * (o.y1 - o.y0);
        if (gx > 0 && gx < W && gy > 0 && gy < H) continue;
        poly(layer, ellZ(gx, gy, 0.6 + rnd(gi + 7600) * 1.2, 0.5 + rnd(gi + 7900) * 0.8, 0), shade(GROUND.grass, rnd(gi) < 0.5 ? 1.07 : 0.94), { opacity: 0.6 });
      }
      // 城外的路、江、小区地面不在这里画：house.js 用 drawOuterGround 画进那两张「城外」图里，
      // 「后面」那张就插在这个空组里（草地上面、地图地面下面）
      el('g', { 'class': 'far-slot' }, layer);
    } else {
      var c = P(W / 2, H / 2, -BASE);
      el('ellipse', { cx: c[0], cy: c[1] + 40, rx: 1050, ry: 420, fill: 'rgba(0,0,0,.4)', filter: 'url(#softer)' }, layer);
      baseSides(layer, WD);
    }
    WD.ground.forEach(function (g0, i) { drawPatch(layer, g0, i); });
    (WD.zebras || []).forEach(function (z) {
      for (var t = 0.15; t < (z.dir === 'x' ? z.w : z.d) - 0.1; t += 0.3) {
        poly(layer, z.dir === 'x' ? rectZ(z.x + t, z.y + 0.15, 0.16, z.d - 0.3, 0.3) : rectZ(z.x + 0.15, z.y + t, z.w - 0.3, 0.16, 0.3), '#f1f1ec');
      }
    });
    (WD.manholes || []).forEach(function (m) {
      poly(layer, ellZ(m[0], m[1], 0.24, 0.24, 0.2), '#43464c');
      poly(layer, ellZ(m[0], m[1], 0.17, 0.17, 0.25), 'none', { stroke: '#6d7178', 'stroke-width': 0.8 });
    });
    (WD.ponds || []).forEach(function (p0) {
      poly(layer, ellZ(p0.cx, p0.cy, p0.rx + 0.2, p0.ry + 0.2, 0.2), '#cfc4ab');
      for (var i = 0; i < 18; i++) {
        var t = i / 18 * Math.PI * 2;
        blob(layer, P(p0.cx + (p0.rx + 0.12) * Math.cos(t), p0.cy + (p0.ry + 0.12) * Math.sin(t), 1), 2.6, shade('#b9ae96', 0.9 + rnd(i) * 0.2));
      }
      poly(layer, ellZ(p0.cx, p0.cy, p0.rx, p0.ry, 0.3), '#6fb6d8');
      poly(layer, ellZ(p0.cx - 0.2, p0.cy - 0.15, p0.rx * 0.6, p0.ry * 0.5, 0.35), 'rgba(255,255,255,.18)');
      [[-0.4, -0.25, 3.2], [0.45, 0.15, 2.6], [0.1, 0.45, 2.2]].forEach(function (l) {
        var q = P(p0.cx + l[0], p0.cy + l[1], 0.5);
        el('ellipse', { cx: q[0].toFixed(1), cy: q[1].toFixed(1), rx: l[2] * 1.6, ry: l[2] * 0.8, fill: '#7cc46a', stroke: '#5a9a4a', 'stroke-width': 0.5 }, layer);
      });
      blob(layer, P(p0.cx + 0.45, p0.cy + 0.15, 2), 1.6, '#f7bfd0');
    });
    // 人行道上的树坑
    WD.props.forEach(function (p) {
      if (p.kind !== 'tree' || !onWalk(WD, p.x, p.y)) return;
      poly(layer, rectZ(p.x - 0.28, p.y - 0.28, 0.56, 0.56, CURB + 0.1), '#7a6450');
      poly(layer, rectZ(p.x - 0.28, p.y - 0.28, 0.56, 0.56, CURB + 0.1), 'none', { stroke: '#5c5f63', 'stroke-width': 1.4 });
    });
    shadows(layer, WD, light);
  }

  /* 城外的地面（world-outskirts.js 的 outerGround）：按在原地图「后面」还是「前面」分两层画。
     前面 = 在地图南边（y > H）或东边（x > W）——这些地方的楼会挡住地图边上的东西，所以那张图要盖在地图上面。 */
  function drawOuterGround(backLayer, frontLayer, WD) {
    (WD.outerGround || []).forEach(function (g0, i) {
      var front = g0.y + g0.d / 2 > WD.H || g0.x + g0.w / 2 > WD.W;
      drawPatch(front ? frontLayer : backLayer, g0, 500 + i);
    });
  }

  // ── 楼 ─────────────────────────────────────────────────────
  // 立面局部坐标：u 沿立面从左往右（屏幕上），z 是高度，off/o 是往外凸多少
  function faceOf(b, face) {
    if (face === 'y') return {
      face: 'y', len: b.w,
      q: function (u1, u2, z1, z2, off) { return quadY(b.y + b.d + (off || 0.003), b.x + u1, b.x + u2, z1, z2); },
      p: function (u, z, off) { return P(b.x + u, b.y + b.d + (off || 0), z); },
      m: '1,0.5,0,1,',
      bx: function (g, u1, u2, z, h, o, color) { box(g, b.x + u1, b.y + b.d, u2 - u1, o, h, color, z); },
      plate: function (u, o1, o2, z1, z2) { return quadX(b.x + u, b.y + b.d + o1, b.y + b.d + o2, z1, z2); },
      pm: '1,-0.5,0,1,'
    };
    return {
      face: 'x', len: b.d,
      q: function (u1, u2, z1, z2, off) { var x = b.x + b.w + (off || 0.003); return [P(x, b.y + b.d - u1, z1), P(x, b.y + b.d - u2, z1), P(x, b.y + b.d - u2, z2), P(x, b.y + b.d - u1, z2)]; },
      p: function (u, z, off) { return P(b.x + b.w + (off || 0), b.y + b.d - u, z); },
      m: '1,-0.5,0,1,',
      bx: function (g, u1, u2, z, h, o, color) { box(g, b.x + b.w, b.y + b.d - u2, o, u2 - u1, h, color, z); },
      plate: function (u, o1, o2, z1, z2) { return quadY(b.y + b.d - u, b.x + b.w + o1, b.x + b.w + o2, z1, z2); },
      pm: '1,0.5,0,1,'
    };
  }
  function textAt(g, at, m, text, size, fill, anchor, weight) {
    var t = el('text', { transform: 'matrix(' + m + at[0].toFixed(1) + ',' + at[1].toFixed(1) + ')', 'font-size': size, fill: fill, 'font-weight': weight || 700, 'text-anchor': anchor || 'middle' }, g);
    t.textContent = text;
    return t;
  }
  function faceText(g, F, u, z, text, size, fill, anchor, off) { return textAt(g, F.p(u, z, off || 0.01), F.m, text, size, fill, anchor); }

  // 一扇窗：窗套、玻璃（白天反光，夜里有的亮灯）、窗帘、十字窗框、窗台；有的窗台上摆盆花，旁边挂空调外机
  var CURT = ['#f2c4c0', '#f6e3a8', '#cfe3ea', '#efe6d8', '#c8b6e6', '#bfe0c8'];
  function win(g, F, u, z, w, h, light, k, o) {
    o = o || {};
    var frame = o.frame || '#f7f3ec', day = light.key === 'day';
    var lit = !day && (o.lit != null ? o.lit : rnd(k) < 0.45);
    poly(g, F.q(u - 0.05, u + w + 0.05, z - 2, z + h + 2), frame, { stroke: shade(frame, 0.78), 'stroke-width': 0.5 });
    poly(g, F.q(u, u + w, z, z + h), day ? '#9fc0d3' : lit ? ['#ffd98a', '#ffe6b5', '#ffc98a'][k % 3] : '#2a3350');
    if (day) {
      poly(g, F.q(u, u + w, z + h * 0.55, z + h), 'rgba(235,246,255,.4)');
      poly(g, [F.p(u + w * 0.12, z, 0.004), F.p(u + w * 0.3, z, 0.004), F.p(u + w * 0.7, z + h, 0.004), F.p(u + w * 0.52, z + h, 0.004)], 'rgba(255,255,255,.32)');
    }
    var ct = o.curtain != null ? o.curtain : Math.floor(rnd(k + 9) * 5);
    var cc = o.curtainColor || CURT[k % CURT.length];
    if (!day) cc = lit ? shade(cc, 0.9) : shade(cc, 0.42);
    if (ct === 1) { poly(g, F.q(u, u + w * 0.22, z, z + h), cc); poly(g, F.q(u + w * 0.78, u + w, z, z + h), cc); }
    else if (ct === 2) { for (var bz = z + h - 1.5; bz > z + h * 0.4; bz -= 2.4) seg(g, F.p(u, bz, 0.004), F.p(u + w, bz, 0.004), shade(cc, 0.88), 1.2); }
    else if (ct === 3) poly(g, F.q(u + w * 0.58, u + w, z, z + h), cc);
    else if (ct === 4) poly(g, F.q(u, u + w, z + h * 0.5, z + h), cc);
    seg(g, F.p(u + w / 2, z, 0.006), F.p(u + w / 2, z + h, 0.006), frame, 1.1);
    seg(g, F.p(u, z + h * 0.7, 0.006), F.p(u + w, z + h * 0.7, 0.006), frame, 0.9);
    F.bx(g, u - 0.08, u + w + 0.08, z - 3.4, 1.6, 0.08, shade(frame, 0.96));
    if (o.pots && rnd(k + 3) < 0.3) {
      for (var i = 0; i < 3; i++) {
        var pp = F.p(u + w * (0.2 + i * 0.3), z - 1.8, 0.05);
        el('rect', { x: (pp[0] - 1.8).toFixed(1), y: (pp[1] - 2.6).toFixed(1), width: 3.6, height: 3, fill: '#c9805a' }, g);
        blob(g, [pp[0], pp[1] - 4.2], 2.6, ['#6cae5a', '#f28aa0', '#5f9e52'][(k + i) % 3]);
      }
    }
    if (o.ac && rnd(k + 5) < 0.32) acUnit(g, F, u + w + 0.14, z + 1);
  }
  function acUnit(g, F, u, z) {
    F.bx(g, u, u + 0.32, z, 10, 0.16, '#eceeed');
    var c = F.p(u + 0.17, z + 5, 0.165);
    el('ellipse', { cx: c[0].toFixed(1), cy: c[1].toFixed(1), rx: 3.4, ry: 3.6, fill: 'none', stroke: '#b3b8b8', 'stroke-width': 0.8 }, g);
    seg(g, F.p(u + 0.17, z, 0.08), F.p(u + 0.17, z - 6, 0.08), '#b3b8b8', 0.7);
  }
  function windowsGrid(g, F, z0, z1, light, seed, o) {
    o = o || {};
    var floorH = o.floorH || 34, h = o.h || 18, w = o.w || 0.5, step = o.step || 0.85, k = seed || 0;
    for (var z = z0; z + h + 4 < z1; z += floorH) {
      for (var u = o.u0 || 0.35; u + w < F.len - 0.2; u += step) {
        k++;
        if (o.skip && o.skip(u, z)) continue;
        win(g, F, u, z, w, h, light, k, o);
      }
    }
  }
  // 往外凸一圈的腰线 / 檐口（两面都绕）
  function ledge(g, b, z, h, color, out) {
    out = out || 0.06;
    box(g, b.x + b.w, b.y, out, b.d, h, color, z);
    box(g, b.x, b.y + b.d, b.w + out, out, h, color, z);
  }

  function awning(g, F, u1, u2, z, color, light) {
    var n = Math.max(3, Math.round((u2 - u1) / 0.3)), drop = 13, out = 0.6;
    if (light.key === 'day') poly(g, F.q(u1, u2, z - 24, z), 'rgba(0,0,0,.13)');
    for (var i = 0; i < n; i++) {
      var a = u1 + (u2 - u1) * i / n, b = u1 + (u2 - u1) * (i + 1) / n, c = i % 2 ? '#fbf8f2' : color;
      poly(g, [F.p(a, z, 0), F.p(b, z, 0), F.p(b, z - drop, out), F.p(a, z - drop, out)], c, { stroke: shade(c, 0.85), 'stroke-width': 0.4 });
      poly(g, [F.p(a, z, 0), F.p(b, z, 0), F.p(b, z - drop, out), F.p(a, z - drop, out)], 'url(#fshade)');
    }
    // 下沿一排小圆弧
    for (var j = 0; j < n; j++) {
      var l = F.p(u1 + (u2 - u1) * j / n, z - drop, out), r = F.p(u1 + (u2 - u1) * (j + 1) / n, z - drop, out), cc = j % 2 ? '#fbf8f2' : color;
      el('path', { d: 'M' + l[0].toFixed(1) + ',' + l[1].toFixed(1) + ' Q' + ((l[0] + r[0]) / 2).toFixed(1) + ',' + ((l[1] + r[1]) / 2 + 8).toFixed(1) + ' ' + r[0].toFixed(1) + ',' + r[1].toFixed(1) + ' Z', fill: cc, stroke: shade(cc, 0.82), 'stroke-width': 0.4 }, g);
    }
    var su = F.face === 'y' ? u2 : u1;
    poly(g, [F.p(su, z, 0), F.p(su, z - drop, out), F.p(su, z - drop + 3, 0)], shade(color, 0.7));
    seg(g, F.p(u1, z + 0.5, 0.02), F.p(u2, z + 0.5, 0.02), shade(color, 0.6), 1.6);
  }
  // 立体招牌：往外凸一块板，字贴在板面上；上面三盏小射灯
  function signBoard(g, F, u1, u2, z1, z2, color, text, light) {
    var o = 0.1;
    F.bx(g, u1, u2, z1, z2 - z1, o, color);
    poly(g, F.q(u1 + 0.06, u2 - 0.06, z1 + 2, z2 - 2, o + 0.005), 'none', { stroke: 'rgba(255,255,255,.45)', 'stroke-width': 0.8 });
    var night = light.key !== 'day';
    faceText(g, F, (u1 + u2) / 2, z1 + (z2 - z1) * 0.28, text, Math.min(12, (z2 - z1) * 0.62), night ? '#fff6d8' : '#ffffff', 'middle', o + 0.01);
    for (var i = 1; i <= 3; i++) {
      var u = u1 + (u2 - u1) * i / 4;
      seg(g, F.p(u, z2 + 1, 0.02), F.p(u, z2 + 5, 0.3), '#3b3f46', 1);
      blob(g, F.p(u, z2 + 5, 0.32), 1.8, night ? '#fff1c0' : '#3b3f46');
    }
  }
  // 竖着挂出来的小招牌（字一个个往下排）
  function bladeSign(g, b, F, text, color) {
    var u = F.face === 'y' ? F.len - 0.2 : 0.2, z2 = b.h - 12, z1 = z2 - 12 * text.length - 10;
    seg(g, F.p(u, z2 - 2, 0), F.p(u, z2 - 2, 0.55), '#3b3f46', 1.2);
    seg(g, F.p(u, z1 + 2, 0), F.p(u, z1 + 2, 0.55), '#3b3f46', 1.2);
    poly(g, F.plate(u, 0.08, 0.55, z1, z2), color, edge(color));
    poly(g, F.plate(u, 0.12, 0.51, z1 + 2, z2 - 2), 'none', { stroke: 'rgba(255,255,255,.5)', 'stroke-width': 0.7 });
    for (var i = 0; i < text.length; i++) {
      var zc = z2 - 13 - i * 12;
      var at = F.face === 'y' ? P(b.x + u + 0.004, b.y + b.d + 0.315, zc) : P(b.x + b.w + 0.315, b.y + b.d - u + 0.004, zc);
      textAt(g, at, F.pm, text[i], 9.5, '#ffffff');
    }
  }
  // 影城正面的大海报：夜空、月亮、一个回头的人影，下面一行场次
  function billboard(g, b, F, light) {
    var u1 = 0.6, u2 = F.len - 0.9, z1 = 80, z2 = b.h - 16, night = light.key !== 'day';
    F.bx(g, u1 - 0.08, u2 + 0.08, z1 - 4, z2 - z1 + 8, 0.08, '#23252f');
    var q = function (a, c, za, zc, fill) { poly(g, F.q(u1 + (u2 - u1) * a, u1 + (u2 - u1) * c, z1 + (z2 - z1) * za, z1 + (z2 - z1) * zc, 0.09), fill); };
    q(0, 1, 0, 1, '#1f2a55'); q(0, 1, 0, 0.45, '#3b3f7a'); q(0, 1, 0, 0.18, '#e07a5f');
    var m = F.p(u1 + (u2 - u1) * 0.7, z1 + (z2 - z1) * 0.72, 0.1);
    blob(g, m, 9, '#f6e3a8'); blob(g, [m[0] + 3, m[1] - 2], 8, '#1f2a55');
    [[0.2, 0.8], [0.35, 0.62], [0.5, 0.86], [0.88, 0.55], [0.12, 0.6]].forEach(function (s) { blob(g, F.p(u1 + (u2 - u1) * s[0], z1 + (z2 - z1) * s[1], 0.1), 1, '#ffffff'); });
    var h = F.p(u1 + (u2 - u1) * 0.32, z1 + (z2 - z1) * 0.2, 0.1);
    el('path', { d: 'M' + h[0].toFixed(1) + ',' + h[1].toFixed(1) + ' q-4,-14 0,-22 q6,-6 8,2 q2,10 -2,20 z', fill: '#141a33' }, g);
    blob(g, [h[0] + 3, h[1] - 26], 4.2, '#141a33');
    faceText(g, F, (u1 + u2) / 2, z1 + 4, '今晚 19:30 · 新片上映', 6.5, '#fff6d8', 'middle', 0.1);
    faceText(g, F, u1 + (u2 - u1) * 0.3, z1 + (z2 - z1) * 0.55, '回 头', 13, night ? '#fff1c0' : '#f3efe6', 'middle', 0.1);
    for (var i = 0; i < 8; i++) blob(g, F.p(u1 + (u2 - u1) * i / 7, z2 + 2, 0.12), 1.6, night ? ['#fff1c0', '#ffc4d0'][i % 2] : '#d9d4c8');
  }
  function lantern(g, at, color) {
    seg(g, [at[0], at[1] - 14], [at[0], at[1] - 7], '#3b3f46', 0.8);
    el('ellipse', { cx: at[0].toFixed(1), cy: at[1].toFixed(1), rx: 5.2, ry: 6.6, fill: color, stroke: shade(color, 0.7), 'stroke-width': 0.6 }, g);
    el('ellipse', { cx: (at[0] - 1.6).toFixed(1), cy: (at[1] - 1.5).toFixed(1), rx: 1.6, ry: 3.6, fill: 'rgba(255,255,255,.25)' }, g);
    el('rect', { x: (at[0] - 2.6).toFixed(1), y: (at[1] - 7.6).toFixed(1), width: 5.2, height: 1.8, fill: '#e3b04b' }, g);
    el('rect', { x: (at[0] - 2.6).toFixed(1), y: (at[1] + 5.8).toFixed(1), width: 5.2, height: 1.8, fill: '#e3b04b' }, g);
    seg(g, [at[0], at[1] + 7.6], [at[0], at[1] + 12], '#e3b04b', 1);
  }

  // 一楼店面：柱子、橱窗（看得见店里的货架）、玻璃门、台阶
  function shopfront(g, b, F, light) {
    var L = F.len, du = L / 2, GF = 48, day = light.key === 'day';
    var fr = b.base || '#3d3a36';
    poly(g, F.q(0, 0.2, 0, GF), fr); poly(g, F.q(L - 0.2, L, 0, GF), fr);
    poly(g, F.q(0.2, L - 0.2, 38, GF), shade(fr, 1.08));
    poly(g, F.q(0.2, L - 0.2, 0, 8), shade(fr, 0.9));
    var goods = b.goods || ['#e94b3c', '#f6c344', '#4f9ad8', '#6cc07a'];
    [[0.28, du - 0.44], [du + 0.44, L - 0.28]].forEach(function (r, ri) {
      var u1 = r[0], u2 = r[1];
      if (u2 - u1 < 0.2) return;
      poly(g, F.q(u1 - 0.04, u2 + 0.04, 8, 38), fr);
      poly(g, F.q(u1, u2, 10, 36), day ? '#7f9fb0' : '#ffe2a6');
      // 店里：两层货架 + 货
      [17, 26].forEach(function (z) {
        seg(g, F.p(u1, z, 0.004), F.p(u2, z, 0.004), day ? '#5f7886' : '#d9a868', 1.2);
        for (var u = u1 + 0.06; u < u2 - 0.06; u += 0.11) {
          var k = Math.floor(u * 37 + z + ri * 5);
          var gp = F.p(u, z + 1, 0.004);
          el('rect', { x: (gp[0] - 1.6).toFixed(1), y: (gp[1] - 5).toFixed(1), width: 3, height: 5, fill: goods[k % goods.length], opacity: day ? 0.75 : 0.95 }, g);
        }
      });
      if (day) {
        poly(g, F.q(u1, u2, 27, 36), 'rgba(230,244,255,.32)');
        for (var s = u1 + 0.1; s < u2 - 0.2; s += 0.55) poly(g, [F.p(s, 10, 0.005), F.p(s + 0.12, 10, 0.005), F.p(s + 0.32, 36, 0.005), F.p(s + 0.2, 36, 0.005)], 'rgba(255,255,255,.28)');
      }
      for (var m = u1 + 0.55; m < u2 - 0.2; m += 0.55) seg(g, F.p(m, 10, 0.006), F.p(m, 36, 0.006), fr, 1.1);
    });
    // 门
    poly(g, F.q(du - 0.36, du + 0.36, 0, 36), fr);
    poly(g, F.q(du - 0.29, du + 0.29, 2, 33), day ? '#93b2c2' : '#ffe9b8');
    seg(g, F.p(du, 2, 0.006), F.p(du, 33, 0.006), fr, 1.2);
    seg(g, F.p(du - 0.07, 14, 0.008), F.p(du - 0.07, 21, 0.008), '#d9d4c8', 1.3);
    seg(g, F.p(du + 0.07, 14, 0.008), F.p(du + 0.07, 21, 0.008), '#d9d4c8', 1.3);
    if (day) poly(g, F.q(du - 0.29, du, 20, 33), 'rgba(255,255,255,.2)');
    var op = F.p(du + 0.16, 26, 0.01);
    el('rect', { x: (op[0] - 4).toFixed(1), y: (op[1] - 3).toFixed(1), width: 8, height: 4.4, rx: 1, fill: '#fff6d8', stroke: '#c9a46a', 'stroke-width': 0.4 }, g);
    F.bx(g, du - 0.5, du + 0.5, 0, 2.4, 0.24, '#cfc8bc');
  }

  // 屋顶：后两面女儿墙 → 碎石屋面 → 屋顶上的东西 → 前两面女儿墙（盖住东西的脚）
  function roofTop(g, b, light) {
    var e = 0.12, pc0 = shade(b.color, 0.9), cap = shade(b.trim || '#f7f3ec', 0.97);
    box(g, b.x, b.y, b.w, e, 6, pc0, b.h); box(g, b.x, b.y, e, b.d, 6, pc0, b.h);
    poly(g, rectZ(b.x - 0.02, b.y - 0.02, b.w + 0.04, 0.16, b.h + 6), cap);
    poly(g, rectZ(b.x - 0.02, b.y - 0.02, 0.16, b.d + 0.04, b.h + 6), cap);
    poly(g, rectZ(b.x + e, b.y + e, b.w - 2 * e, b.d - 2 * e, b.h + 0.5), mat('gravel', b.roofColor || '#bdb6aa'));
    poly(g, rectZ(b.x + e, b.y + e, b.w - 2 * e, 0.3, b.h + 0.6), 'rgba(0,0,0,.08)');
    poly(g, rectZ(b.x + e, b.y + e, 0.3, b.d - 2 * e, b.h + 0.6), 'rgba(0,0,0,.08)');
    roofItems(g, b, light);
    box(g, b.x + b.w - e, b.y, e, b.d, 6, pc0, b.h); box(g, b.x, b.y + b.d - e, b.w, e, 6, pc0, b.h);
    poly(g, rectZ(b.x + b.w - 0.14, b.y - 0.02, 0.16, b.d + 0.04, b.h + 6), cap);
    poly(g, rectZ(b.x - 0.02, b.y + b.d - 0.14, b.w + 0.04, 0.16, b.h + 6), cap);
  }
  function roofItems(g, b, light) {
    (b.roof || [['ac', 0.4, 0.5]]).slice().sort(function (a, c) { return a[1] + a[2] - c[1] - c[2]; }).forEach(function (r) {
      var x = b.x + r[1], y = b.y + r[2], z = b.h + 0.5, kind = r[0];
      if (kind === 'ac') {
        box(g, x, y, 0.62, 0.42, 11, '#e6e9ea', z);
        var c = P(x + 0.31, y + 0.42 + 0.004, z + 5.5);
        el('ellipse', { cx: c[0].toFixed(1), cy: c[1].toFixed(1), rx: 4.2, ry: 4.2, fill: '#cfd4d6', stroke: '#a3a9ac', 'stroke-width': 0.8 }, g);
        seg(g, [c[0] - 3, c[1]], [c[0] + 3, c[1]], '#a3a9ac', 0.7); seg(g, [c[0], c[1] - 3], [c[0], c[1] + 3], '#a3a9ac', 0.7);
      } else if (kind === 'tank') {
        [[-0.3, -0.3], [0.24, -0.3], [-0.3, 0.24], [0.24, 0.24]].forEach(function (l) { box(g, x + l[0], y + l[1], 0.06, 0.06, 8, '#7d858b', z); });
        cyl(g, x, y, 0.42, z + 8, 20, '#a7b0b6');
        cyl(g, x, y, 0.44, z + 28, 2, '#8b9399');
        seg(g, P(x + 0.42, y, z + 10), P(x + 0.42, y, z + 26), 'rgba(255,255,255,.35)', 1.4);
      } else if (kind === 'hut') {
        box(g, x, y, 1.4, 1.2, 26, shade(b.color, 0.95), z);
        box(g, x - 0.06, y - 0.06, 1.52, 1.32, 2.5, shade(b.color, 0.85), z + 26);
        poly(g, quadY(y + 1.2 + 0.004, x + 0.45, x + 0.95, z, z + 20), '#7a6450');
        blob(g, P(x + 0.88, y + 1.2 + 0.01, z + 10), 0.9, '#d9c38a');
      } else if (kind === 'solar') {
        // 太阳能热水器：斜着的集热管 + 顶上一根白水箱
        [[0, 0], [0.9, 0], [0, 0.75], [0.9, 0.75]].forEach(function (l) { box(g, x + l[0], y + l[1], 0.05, 0.05, l[1] ? 4 : 16, '#8b9399', z); });
        poly(g, [P(x, y, z + 18), P(x + 0.95, y, z + 18), P(x + 0.95, y + 0.8, z + 4), P(x, y + 0.8, z + 4)], '#3f5c8a', { stroke: '#2b3f66', 'stroke-width': 0.6 });
        for (var t = 0.08; t < 0.95; t += 0.09) seg(g, P(x + t, y, z + 18), P(x + t, y + 0.8, z + 4), 'rgba(170,200,240,.55)', 0.9);
        box(g, x - 0.05, y - 0.16, 1.05, 0.24, 6, '#eef1f2', z + 16);
      } else if (kind === 'laundry') {
        box(g, x, y, 0.05, 0.05, 22, '#8b9399', z); box(g, x + 2.4, y, 0.05, 0.05, 22, '#8b9399', z);
        seg(g, P(x, y, z + 21), P(x + 2.4, y, z + 21), '#c9c9c9', 0.7);
        ['#f2c4c0', '#ffffff', '#9cc7de', '#f6e3a8', '#ffffff'].forEach(function (cc, i) {
          var u = x + 0.25 + i * 0.44, hh = i % 2 ? 9 : 12;
          poly(g, quadY(y + 0.003, u, u + 0.32, z + 21 - hh, z + 21), cc, { stroke: shade(cc, 0.8), 'stroke-width': 0.4 });
        });
      } else if (kind === 'garden') {
        // 屋顶小花园：几个种菜的木箱 + 一把小伞
        [[0, 0, 1.6, 0.4], [0, 0.6, 0.4, 1.6]].forEach(function (pb) {
          box(g, x + pb[0], y + pb[1], pb[2], pb[3], 6, '#9a7b5a', z);
          for (var i = 0; i < 6; i++) blob(g, P(x + pb[0] + (i + 0.5) / 6 * pb[2], y + pb[1] + (i + 0.5) / 6 * pb[3], z + 9), 3.4, i % 3 ? '#6cae5a' : '#8fc477');
        });
        cyl(g, x + 1.4, y + 1.4, 0.25, z, 8, '#f3efe6');
        box(g, x + 1.38, y + 1.38, 0.04, 0.04, 26, '#8a8070', z);
        var top = P(x + 1.4, y + 1.4, z + 34);
        el('path', { d: 'M' + (top[0] - 22) + ',' + (top[1] + 10) + ' Q' + top[0] + ',' + (top[1] - 10) + ' ' + (top[0] + 22) + ',' + (top[1] + 10) + ' Z', fill: '#f2c4c0', stroke: '#d79a95', 'stroke-width': 0.6 }, g);
      } else if (kind === 'skylight') {
        box(g, x, y, 1.0, 0.8, 4, '#d9d2c4', z);
        poly(g, [P(x + 0.08, y + 0.08, z + 4), P(x + 0.92, y + 0.08, z + 4), P(x + 0.92, y + 0.72, z + 10), P(x + 0.08, y + 0.72, z + 10)], light.key === 'day' ? 'rgba(170,210,235,.85)' : '#ffd98a', { stroke: '#8b9399', 'stroke-width': 0.6 });
      } else if (kind === 'vent') {
        cyl(g, x, y, 0.1, z, 12, '#9aa2a8');
        cyl(g, x, y, 0.16, z + 12, 2, '#7d858b');
        cyl(g, x + 0.4, y + 0.1, 0.08, z, 8, '#9aa2a8');
      }
    });
  }

  function drawBuilding(b, light, o) {
    o = o || {};
    var g = el('g', { 'class': 'bld', 'data-place': b.id });
    var day = light.key === 'day';
    var Y = faceOf(b, 'y'), X = faceOf(b, 'x');
    var front = b.front === 'y' ? Y : X, side = b.front === 'y' ? X : Y;
    var trim = b.trim || '#f7f3ec';
    box(g, b.x, b.y, b.w, b.d, b.h, b.color);
    // 墙面材质 + 上亮下暗 + 墙脚
    [[Y, 0.88], [X, 0.76]].forEach(function (fk) {
      var F = fk[0];
      poly(g, F.q(0, F.len, 0, b.h), mat(b.mat || 'plaster', shade(b.color, fk[1]), F.face));
      poly(g, F.q(0, F.len, 0, b.h), 'url(#fshade)');
      poly(g, F.q(0, F.len, 0, 4), shade('#a39b8e', fk[1] + 0.08));
    });
    seg(g, P(b.x + b.w, b.y + b.d, 0), P(b.x + b.w, b.y + b.d, b.h), shade(b.color, 1.18), 1);
    var GF = 48;
    if (b.style === 'midrise' || b.style === 'far') {
      // 城外的住宅楼（world-outskirts.js）：每层一道楼板线，一扇扇带窗框的窗（夜里随机亮几扇），
      // 正面每隔一层一排小阳台，单元门 + 雨棚 + 门牌，屋顶上的水箱 / 太阳能。比主街上的公寓省一半笔画，几十栋也不卡
      var sx = (b.x * 13 + b.y * 7) | 0, du2 = front.len / 2;
      var glass = function (k) { return day ? (rnd(k) < 0.25 ? '#b9d3e0' : '#9fc0d3') : rnd(k) < 0.38 ? '#ffd98a' : '#2a3350'; };
      for (var fz2 = 34; fz2 < b.h - 8; fz2 += 30) {
        seg(g, Y.p(0, fz2 - 4, 0.004), Y.p(Y.len, fz2 - 4, 0.004), shade(b.color, 0.82), 0.9);
        seg(g, X.p(0, fz2 - 4, 0.004), X.p(X.len, fz2 - 4, 0.004), shade(b.color, 0.72), 0.9);
        [front, side].forEach(function (F, fi) {
          for (var u2 = 0.35; u2 + 0.5 < F.len - 0.2; u2 += 0.9) {
            var k2 = sx + fz2 * 3 + u2 * 11 + fi * 97;
            poly(g, F.q(u2 - 0.04, u2 + 0.54, fz2 - 1, fz2 + 17), trim);
            poly(g, F.q(u2, u2 + 0.5, fz2, fz2 + 16), glass(k2));
            if (day) poly(g, F.q(u2, u2 + 0.5, fz2 + 10, fz2 + 16), 'rgba(235,246,255,.35)');
          }
        });
        if (((fz2 - 34) / 30) % 2 === 1) {   // 小阳台：一条楼板 + 玻璃栏板
          var by2 = b.y + b.d;
          box(g, b.x + 0.25, by2, b.w - 0.5, 0.3, 2, shade(b.color, 0.86), fz2 - 6);
          poly(g, quadY(by2 + 0.3, b.x + 0.25, b.x + b.w - 0.25, fz2 - 4, fz2 + 5), 'rgba(170,195,210,.42)');
          seg(g, P(b.x + 0.25, by2 + 0.3, fz2 + 5), P(b.x + b.w - 0.25, by2 + 0.3, fz2 + 5), '#7d858b', 1.2);
        }
      }
      // 一楼：单元门、雨棚、门牌、两边的小窗
      poly(g, front.q(du2 - 0.62, du2 + 0.62, 0, 30), shade(trim, 0.9));
      poly(g, front.q(du2 - 0.42, du2 + 0.42, 0, 26), '#6b5442');
      poly(g, front.q(du2 - 0.35, du2 + 0.35, 2, 24), day ? '#93b2c2' : '#ffd98a');
      box(g, b.x + du2 - 0.7, b.y + b.d, 1.4, 0.5, 2.6, '#c9bfae', 28);
      faceText(g, front, du2, 32, b.unit || '1 单元', 6, '#6b5442');
      [0.6, front.len - 1.1].forEach(function (u3) { poly(g, front.q(u3, u3 + 0.5, 10, 22), trim); poly(g, front.q(u3 + 0.04, u3 + 0.46, 11, 21), glass(sx + u3)); });
      roofTop(g, b, light);
      el('title', null, g).textContent = b.name;
      return { depth: b.x + b.w / 2 + b.y + b.d / 2, node: g };
    }
    if (b.style === 'apartment') {
      // 公寓：每层的窗、阳台、空调外机；她家那栋（home）三楼左数第二扇窗挂粉窗帘，她在家夜里亮着
      var mine = b.id === 'home', herU = 1.2, herZ = 10 + 34 * 2, du = b.doorU || front.len / 2;
      for (var fz = 40; fz < b.h - 10; fz += 34) { seg(g, Y.p(0, fz, 0.004), Y.p(Y.len, fz, 0.004), shade(b.color, 0.8), 0.9); seg(g, X.p(0, fz, 0.004), X.p(X.len, fz, 0.004), shade(b.color, 0.7), 0.9); }
      windowsGrid(g, side, 10, b.h - 10, light, (b.x | 0) + 3, { frame: trim, ac: true, pots: true });
      windowsGrid(g, front, 10, b.h - 10, light, (b.y | 0) + 11, { frame: trim, pots: true, skip: function (u, z) { return (z < 40 && u > du - 0.6 && u < du + 0.8) || (mine && Math.abs(u - herU) < 0.4 && z === herZ); } });
      for (var z = 44; z < b.h - 20; z += 34) {
        for (var u = 0.3; u + 0.6 < front.len; u += 1.7) {
          var bx = b.x + u, by = b.y + b.d, k = (z * 7 + u * 13) | 0;
          box(g, bx - 0.04, by, 0.83, 0.36, 2.4, shade(b.color, 0.86), z - 7);
          // 栏杆：玻璃 + 竖杆 + 扶手
          poly(g, quadY(by + 0.36, bx - 0.04, bx + 0.79, z - 4.6, z + 6), 'rgba(170,195,210,.45)');
          poly(g, quadX(bx + 0.79, by, by + 0.36, z - 4.6, z + 6), 'rgba(150,175,190,.45)');
          for (var t = 0.06; t < 0.8; t += 0.16) seg(g, P(bx + t, by + 0.36, z - 4.6), P(bx + t, by + 0.36, z + 6), '#8f969c', 0.6);
          seg(g, P(bx - 0.04, by + 0.36, z + 6), P(bx + 0.79, by + 0.36, z + 6), '#7d858b', 1.4);
          seg(g, P(bx + 0.79, by, z + 6), P(bx + 0.79, by + 0.36, z + 6), '#7d858b', 1.4);
          if (rnd(k) < 0.4) {   // 晾着的衣服
            seg(g, P(bx + 0.05, by + 0.1, z + 18), P(bx + 0.75, by + 0.1, z + 18), '#9aa2a8', 0.5);
            ['#ffffff', CURT[k % 6], '#9cc7de'].forEach(function (cc, i) { poly(g, quadY(by + 0.1, bx + 0.12 + i * 0.22, bx + 0.3 + i * 0.22, z + 9, z + 18), cc, { stroke: shade(cc, 0.8), 'stroke-width': 0.3 }); });
          } else if (rnd(k + 1) < 0.5) {
            blob(g, P(bx + 0.2, by + 0.2, z + 2), 4, '#6cae5a'); blob(g, P(bx + 0.62, by + 0.2, z + 1), 3.2, '#5f9e52');
          }
        }
      }
      if (mine) {
        var hl = o.herHome && !day;
        poly(g, front.q(herU - 0.05, herU + 0.55, herZ - 2, herZ + 20), trim);
        poly(g, front.q(herU, herU + 0.5, herZ, herZ + 18), hl ? '#ffd2a0' : day ? '#9fc0d3' : '#2a3350');
        if (day) poly(g, front.q(herU, herU + 0.5, herZ + 10, herZ + 18), 'rgba(235,246,255,.4)');
        poly(g, front.q(herU, herU + 0.12, herZ, herZ + 18), '#f2c4c0');
        poly(g, front.q(herU + 0.38, herU + 0.5, herZ, herZ + 18), '#f2c4c0');
        front.bx(g, herU - 0.08, herU + 0.58, herZ - 3.4, 1.6, 0.08, trim);
        blob(g, front.p(herU + 0.25, herZ - 1, 0.05), 2.6, '#6cae5a');   // 窗台上那盆绿萝
      }
      // 单元门 + 雨棚 + 门牌
      poly(g, front.q(du - 0.62, du + 0.62, 0, 36), shade(trim, 0.9));
      poly(g, front.q(du - 0.42, du + 0.42, 0, 31), '#6b5442');
      poly(g, front.q(du - 0.35, du + 0.35, 2, 29), day ? '#93b2c2' : '#ffd98a');
      seg(g, front.p(du, 2, 0.006), front.p(du, 29, 0.006), '#6b5442', 1.2);
      box(g, b.x + du - 0.7, b.y + b.d, 1.4, 0.55, 3, '#c9bfae', 34);
      front.bx(g, du - 0.6, du + 0.6, 0, 2.4, 0.4, '#cfc8bc');
      faceText(g, front, du, 39, b.unit || '3 单元', 7, '#6b5442');
      roofTop(g, b, light);
    } else if (b.style === 'library') {
      // 图书馆：石墙、柱廊、高窗、檐口上的馆名、门前台阶、山花
      var L = front.len;
      for (var cu = 0.3; cu < L - 0.2; cu += 0.7) {
        box(g, b.x + cu - 0.03, b.y + b.d + 0.02, 0.2, 0.2, 4, '#e9e3d6', 2);
        box(g, b.x + cu, b.y + b.d + 0.05, 0.14, 0.14, b.h - 40, '#f6f2ea', 6);
        box(g, b.x + cu - 0.03, b.y + b.d + 0.02, 0.2, 0.2, 4, '#e9e3d6', b.h - 34);
        if (cu + 0.45 < L - 0.2) {
          poly(g, front.q(cu + 0.2, cu + 0.62, 14, b.h - 46), '#5d5548');
          poly(g, front.q(cu + 0.24, cu + 0.58, 16, b.h - 48), day ? '#9fc0d3' : '#ffd98a');
          for (var wz = 34; wz < b.h - 48; wz += 22) seg(g, front.p(cu + 0.24, wz, 0.005), front.p(cu + 0.58, wz, 0.005), '#5d5548', 0.9);
          seg(g, front.p(cu + 0.41, 16, 0.005), front.p(cu + 0.41, b.h - 48, 0.005), '#5d5548', 0.9);
          if (day) poly(g, front.q(cu + 0.24, cu + 0.58, b.h - 70, b.h - 48), 'rgba(235,246,255,.35)');
        }
      }
      box(g, b.x - 0.08, b.y + b.d, b.w + 0.16, 0.5, 3, '#d9d2c4', 0);
      box(g, b.x + 0.05, b.y + b.d + 0.45, b.w - 0.1, 0.4, 3, '#d9d2c4', 0);
      box(g, b.x + 0.2, b.y + b.d + 0.8, b.w - 0.4, 0.3, 2.4, '#e2dccf', 0);
      ledge(g, b, b.h - 32, 4, '#efe9dc', 0.1);
      poly(g, front.q(0.1, L - 0.1, b.h - 28, b.h - 6, 0.06), shade(b.color, 1.05), edge(b.color));
      faceText(g, front, L / 2, b.h - 22, b.sign, 13, b.signColor, 'middle', 0.07);
      ledge(g, b, b.h - 6, 3, '#efe9dc', 0.1);
      windowsGrid(g, side, 16, b.h - 40, light, 5, { frame: '#5d5548', h: 30, floorH: 40, curtain: 2, w: 0.4, step: 0.75 });
      roofTop(g, b, light);
      var pa = front.p(0.25, b.h, 0.04), pb = front.p(L - 0.25, b.h, 0.04), pc = front.p(L / 2, b.h + 22, 0.04);
      poly(g, [pa, pb, pc], '#efe9dc', edge('#d9d2c4'));
      var qa = front.p(0.7, b.h + 3, 0.05), qb = front.p(L - 0.7, b.h + 3, 0.05), qc = front.p(L / 2, b.h + 15, 0.05);
      poly(g, [qa, qb, qc], 'none', { stroke: '#cfc6b4', 'stroke-width': 0.8 });
    } else {
      var L2 = front.len;
      if (b.style === 'market') {
        // 菜市场：三个敞开的摊口，卷帘拉到一半，里面挂着灯泡、摆着菜
        poly(g, front.q(0, L2, 0, GF), shade(b.color, 0.86));
        for (var s = 0.3; s < L2 - 0.5; s += 1.3) {
          poly(g, front.q(s, s + 1.1, 0, 40), '#3b3631');
          for (var rz = 33; rz < 40; rz += 1.6) seg(g, front.p(s, rz, 0.004), front.p(s + 1.1, rz, 0.004), '#b9b4aa', 1.1);
          seg(g, front.p(s + 0.55, 33, 0.004), front.p(s + 0.55, 26, 0.004), '#d9d4c8', 0.6);
          blob(g, front.p(s + 0.55, 25, 0.004), 1.8, day ? '#f3efe6' : '#ffe9a8');
          front.bx(g, s + 0.08, s + 1.02, 0, 10, 0.3, '#b98f62');
          ['#5aa05a', '#e94b3c', '#f6c344', '#8fc477', '#f28a3c'].forEach(function (cc, i) {
            blob(g, front.p(s + 0.18 + i * 0.18, 12, 0.18), 3.2, cc, { stroke: shade(cc, 0.75), 'stroke-width': 0.4 });
          });
        }
      } else {
        shopfront(g, b, front, light);
      }
      ledge(g, b, GF, 3, shade(trim, 0.95), 0.08);
      if (b.awning) awning(g, front, 0.2, L2 - 0.2, GF - 5, b.awning, light);
      signBoard(g, front, 0.35, L2 - 0.35, GF + 4, GF + 20, b.signColor || '#5b4636', b.sign || b.name, light);
      if (b.lanterns) [0.55, L2 - 0.55].forEach(function (lu) { lantern(g, front.p(lu, 30, 0.45), b.lanterns); });
      var wz = GF + 25, wh = Math.min(18, b.h - wz - 12);
      if (wh >= 10) {
        if (!b.billboard) windowsGrid(g, front, wz, b.h - 6, light, b.x | 0, { frame: trim, h: wh, step: 0.95, u0: 0.4, pots: true });
        windowsGrid(g, side, wz, b.h - 6, light, b.y | 0, { frame: trim, h: wh, step: 0.95, u0: 0.4, ac: true });
      }
      // 侧面一楼：一扇小窗 + 落水管
      win(g, side, 0.5, 12, 0.5, 18, light, (b.x | 0) + 3, { frame: trim, curtain: 2 });
      var dpU = side.face === 'y' ? side.len - 0.12 : 0.12;
      seg(g, side.p(dpU, 0, 0.03), side.p(dpU, b.h, 0.03), '#8b9399', 1.8);
      if (b.billboard) billboard(g, b, front, light);
      if (b.blade) bladeSign(g, b, front, b.blade, b.signColor || '#5b4636');
      ledge(g, b, b.h - 4, 4, shade(trim, 0.92), 0.06);
      roofTop(g, b, light);
    }
    el('title', null, g).textContent = b.name + (b.enter === false ? '' : ' · 点一下进去看看');
    return { depth: b.x + b.w / 2 + b.y + b.d / 2, node: g };
  }

  // ── 街上的东西 ─────────────────────────────────────────────
  function tree(g, x, y, s, c) {
    s = s || 1; c = c || '#5fae62';
    box(g, x - 0.05, y - 0.05, 0.1, 0.1, 24 * s, '#7a5c40');
    var top = P(x, y, 24 * s), dark = shade(c, 0.8), lite = shade(c, 1.16);
    [[-12, 0, 13], [12, 0, 13], [0, 5, 14]].forEach(function (b0) { blob(g, [top[0] + b0[0] * s, top[1] + b0[1] * s], b0[2] * s, dark, { stroke: shade(c, 0.66), 'stroke-width': 0.6 }); });
    [[0, -12, 17], [-11, -5, 13], [11, -5, 13], [-6, -22, 12], [7, -21, 12]].forEach(function (b0) { blob(g, [top[0] + b0[0] * s, top[1] + b0[1] * s], b0[2] * s, c); });
    [[-4, -20, 8], [5, -14, 6], [-9, -9, 5]].forEach(function (b0) { blob(g, [top[0] + b0[0] * s, top[1] + b0[1] * s], b0[2] * s, lite, { opacity: 0.85 }); });
    blob(g, [top[0] - 6 * s, top[1] - 25 * s], 4 * s, shade(c, 1.4), { opacity: 0.6 });
  }
  function planter(g, x, y, w, d, flowers) {
    box(g, x, y, w, d, 9, '#9a7b5a');
    poly(g, rectZ(x + 0.05, y + 0.05, w - 0.1, d - 0.1, 9.2), '#5c4636');
    var n = Math.max(3, Math.round((w + d) * 5));
    for (var i = 0; i < n; i++) {
      var px = x + 0.08 + rnd(i + x * 7) * (w - 0.16), py = y + 0.08 + rnd(i + y * 7) * (d - 0.16);
      blob(g, P(px, py, 13), 3.4, i % 2 ? '#6cae5a' : '#5a9e4e');
      if (flowers && i % 3 === 0) blob(g, P(px, py, 16), 1.6, flowers[i % flowers.length]);
    }
  }
  var PROP = {
    tree: function (g, p) { tree(g, p.x, p.y, p.s, p.c); },
    lamp: function (g, p, light) {
      var on = light.key !== 'day';
      cyl(g, p.x, p.y, 0.09, 0, 4, '#2f343b');
      box(g, p.x - 0.025, p.y - 0.025, 0.05, 0.05, 64, '#3b4048', 4);
      box(g, p.x - 0.1, p.y - 0.1, 0.2, 0.2, 2, '#2f343b', 66);
      var gl = on ? '#ffe9a8' : '#eef1f2';
      poly(g, quadY(p.y + 0.08, p.x - 0.08, p.x + 0.08, 68, 78), gl, { stroke: '#2f343b', 'stroke-width': 0.8 });
      poly(g, quadX(p.x + 0.08, p.y - 0.08, p.y + 0.08, 68, 78), shade(gl, 0.92), { stroke: '#2f343b', 'stroke-width': 0.8 });
      var a = P(p.x - 0.13, p.y + 0.13, 78), b = P(p.x + 0.13, p.y + 0.13, 78), c = P(p.x + 0.13, p.y - 0.13, 78), t = P(p.x, p.y, 86);
      poly(g, [a, b, t], '#3b4048'); poly(g, [b, c, t], '#2b3036');
    },
    bench: function (g, p) {
      A.KIND.bench(g, { x: p.x, y: p.y, w: p.w, d: p.d, h: 14, color: '#b98f62', back: true }, A.frame({ x: p.x, y: p.y, w: p.w, d: p.d, h: 14 }));
    },
    lockers: function (g, p) {
      box(g, p.x, p.y, p.w, p.d, p.h, '#4f9a5a');
      box(g, p.x - 0.04, p.y - 0.04, p.w + 0.08, p.d + 0.08, 3, '#3b7a46', p.h);
      for (var t = 0.3; t < p.d; t += 0.3) seg(g, P(p.x + p.w + 0.003, p.y + t, 2), P(p.x + p.w + 0.003, p.y + t, p.h - 2), '#3b7a46', 0.8);
      for (var z = 12; z < p.h; z += 10) seg(g, P(p.x + p.w + 0.003, p.y, z), P(p.x + p.w + 0.003, p.y + p.d, z), '#3b7a46', 0.8);
      poly(g, quadX(p.x + p.w + 0.006, p.y + 0.6, p.y + 1.0, 22, 32), '#cfe8d2', { stroke: '#3b7a46', 'stroke-width': 0.6 });
    },
    bikes: function (g, p) {
      for (var i = 0; i < 3; i++) {
        var c = P(p.x + 0.25, p.y + 0.2 + i * 0.45, 8), col = ['#f6c344', '#4f9ad8', '#f6c344'][i];
        el('circle', { cx: c[0] - 5, cy: c[1] + 3, r: 4.2, fill: 'none', stroke: '#2b2f36', 'stroke-width': 1.2 }, g);
        el('circle', { cx: c[0] + 5, cy: c[1] - 2, r: 4.2, fill: 'none', stroke: '#2b2f36', 'stroke-width': 1.2 }, g);
        seg(g, [c[0] - 5, c[1] + 3], [c[0] + 1, c[1] - 4], col, 1.8);
        seg(g, [c[0] + 1, c[1] - 4], [c[0] + 5, c[1] - 2], col, 1.8);
        seg(g, [c[0] + 3, c[1] - 9], [c[0] + 5, c[1] - 2], '#2b2f36', 1);
        seg(g, [c[0] + 1.5, c[1] - 10], [c[0] + 4.5, c[1] - 8.5], '#2b2f36', 1.4);
        el('rect', { x: c[0] - 3, y: c[1] - 7, width: 4, height: 1.6, rx: 0.8, fill: '#2b2f36' }, g);
      }
    },
    cart: function (g, p) {
      box(g, p.x, p.y, p.w, p.d, 26, p.color);
      poly(g, quadY(p.y + p.d + 0.003, p.x + 0.1, p.x + p.w - 0.1, 8, 20), '#fff8e8');
      cyl(g, p.x + 0.3, p.y + 0.3, 0.17, 26, 3, '#2b2f36');
      el('ellipse', { cx: P(p.x + 0.3, p.y + 0.3, 29.5)[0], cy: P(p.x + 0.3, p.y + 0.3, 29.5)[1], rx: 6, ry: 3, fill: '#f6dfa0' }, g);
      box(g, p.x + 0.65, p.y + 0.15, 0.3, 0.35, 4, '#f3efe6', 26);
      box(g, p.x + p.w / 2 - 0.02, p.y + p.d / 2 - 0.02, 0.04, 0.04, 40, '#8a8070', 26);
      blob(g, P(p.x + 0.2, p.y + p.d + 0.1, 4), 3.5, '#2b2f36');
      blob(g, P(p.x + p.w - 0.2, p.y + p.d + 0.1, 4), 3.5, '#2b2f36');
      var top = P(p.x + p.w / 2, p.y + p.d / 2, 70);
      el('path', { d: 'M' + (top[0] - 30) + ',' + (top[1] + 12) + ' Q' + top[0] + ',' + (top[1] - 14) + ' ' + (top[0] + 30) + ',' + (top[1] + 12) + ' Z', fill: '#f6c344', stroke: '#d9a52a', 'stroke-width': 0.8 }, g);
      for (var i = -2; i <= 2; i++) seg(g, [top[0], top[1] - 1], [top[0] + i * 14, top[1] + 11], '#e8b53a', 0.6);
      var lp = P(p.x + 0.12, p.y + p.d + 0.01, 10);
      el('text', { transform: 'matrix(1,0.5,0,1,' + lp[0].toFixed(1) + ',' + lp[1].toFixed(1) + ')', 'font-size': 6.5, fill: '#c0504d', 'font-weight': 700 }, g).textContent = p.label || '';
    },
    flowerbed: function (g, p) {
      box(g, p.x, p.y, p.w, p.d, 6, '#b9a68a');
      poly(g, rectZ(p.x + 0.08, p.y + 0.08, p.w - 0.16, p.d - 0.16, 6.2), '#6aa25a');
      for (var i = 0; i < 22; i++) {
        var at = P(p.x + 0.2 + rnd(i + p.x * 3) * (p.w - 0.4), p.y + 0.2 + rnd(i + p.y * 3) * (p.d - 0.4), 9);
        blob(g, [at[0], at[1] + 1.5], 2.6, '#5a9e4e');
        blob(g, at, 2.2, ['#f7a7b8', '#ffffff', '#f6d38b', '#b9a2e6', '#f28a8a'][i % 5]);
      }
    },
    slide: function (g, p) {
      box(g, p.x, p.y, 0.4, p.d, 30, '#f6c344');
      for (var z = 6; z < 30; z += 6) seg(g, P(p.x - 0.01, p.y + p.d, z), P(p.x + 0.4, p.y + p.d, z), '#d9a52a', 1);
      poly(g, [P(p.x + 0.4, p.y + 0.1, 30), P(p.x + 0.4, p.y + p.d - 0.1, 30), P(p.x + p.w + 0.6, p.y + p.d - 0.1, 0), P(p.x + p.w + 0.6, p.y + 0.1, 0)], '#e94b3c', edge('#e94b3c'));
      poly(g, [P(p.x + 0.4, p.y + p.d - 0.1, 30), P(p.x + p.w + 0.6, p.y + p.d - 0.1, 0), P(p.x + p.w + 0.6, p.y + p.d - 0.1, 4), P(p.x + 0.4, p.y + p.d - 0.1, 34)], '#c0392b');
    },
    boat: function (g, p) {
      var z = WZ;
      poly(g, ellZ(p.x + p.w / 2, p.y + p.d / 2, p.w * 0.75, p.d * 0.9, z + 0.5), 'rgba(255,255,255,.18)');
      poly(g, [P(p.x, p.y, z + 2), P(p.x + p.w, p.y, z + 2), P(p.x + p.w + 0.3, p.y + p.d / 2, z + 8), P(p.x + p.w, p.y + p.d, z + 2), P(p.x, p.y + p.d, z + 2)], '#e9e2d6', edge('#c9bfae'));
      poly(g, quadY(p.y + p.d, p.x, p.x + p.w, z, z + 2), '#c0504d');
      poly(g, rectZ(p.x + 0.1, p.y + 0.1, p.w - 0.2, p.d - 0.2, z + 4), '#8a6440');
      box(g, p.x + 0.5, p.y + 0.15, 0.25, p.d - 0.3, 2, '#b98f62', z + 4);
    },
    flowerstand: function (g, p) {
      box(g, p.x, p.y, p.w, p.d, 6, '#9a7b5a');
      box(g, p.x, p.y, p.w, p.d * 0.45, 8, '#a8865f', 6);
      var cols = ['#f7a7b8', '#ffffff', '#f6d38b', '#b9a2e6', '#f28a8a', '#e94b3c'];
      [[p.d * 0.22, 14], [p.d * 0.72, 6]].forEach(function (row, ri) {
        for (var u = 0.12; u < p.w - 0.05; u += 0.22) {
          var k = Math.round(u * 10) + ri * 3;
          cyl(g, p.x + u, p.y + row[0], 0.08, row[1], 6, '#cfd5d8');
          var c = P(p.x + u, p.y + row[0], row[1] + 9);
          blob(g, [c[0] - 2, c[1] + 2], 2.4, '#5a9e4e');
          [[-1.5, -1], [1.8, 0], [0, -2.8]].forEach(function (o) { blob(g, [c[0] + o[0], c[1] + o[1]], 2, cols[(k + Math.round(o[0]) + 6) % cols.length]); });
        }
      });
    },
    barberpole: function (g, p) {
      cyl(g, p.x, p.y, 0.1, 0, 4, '#c9c9c9');
      cyl(g, p.x, p.y, 0.07, 4, 26, '#ffffff');
      for (var z = 6; z < 28; z += 5) {
        seg(g, P(p.x - 0.06, p.y + 0.06, z), P(p.x + 0.06, p.y - 0.06, z + 3.5), '#e94b3c', 1.8);
        seg(g, P(p.x - 0.06, p.y + 0.06, z + 2.5), P(p.x + 0.06, p.y - 0.06, z + 6), '#2f6fb8', 1.4);
      }
      cyl(g, p.x, p.y, 0.1, 30, 3, '#c9c9c9');
      blob(g, P(p.x, p.y, 35), 2.4, '#c9c9c9');
    },
    subway: function (g, p, light) {
      var x = p.x, y = p.y, w = p.w, d = p.d, night = light.key !== 'day';
      // 往下的楼梯口：三面矮墙，朝 +y 那面敞开；上面一个玻璃顶棚，旁边一根站牌柱
      poly(g, rectZ(x + 0.15, y + 0.15, w - 0.3, d - 0.3, 0.3), '#3a3f47');
      for (var t = 0.35; t < d - 0.2; t += 0.18) seg(g, P(x + 0.15, y + t, 0.4), P(x + w - 0.15, y + t, 0.4), 'rgba(140,150,160,' + (0.25 + t / d * 0.6).toFixed(2) + ')', 1.4);
      box(g, x, y, w, 0.15, 14, '#cfd5d8'); box(g, x, y, 0.15, d, 14, '#cfd5d8'); box(g, x + w - 0.15, y, 0.15, d, 14, '#cfd5d8');
      [[x + 0.04, y + 0.04], [x + w - 0.11, y + 0.04], [x + 0.04, y + d - 0.11], [x + w - 0.11, y + d - 0.11]].forEach(function (c) { box(g, c[0], c[1], 0.07, 0.07, 46, '#5b6168', 14); });
      var gg = el('g', { opacity: 0.55 }, g);
      box(gg, x - 0.12, y - 0.12, w + 0.24, d + 0.24, 2.5, night ? '#ffe9b8' : '#a9d6ea', 60);
      seg(g, P(x - 0.12, y + d + 0.12, 62.5), P(x + w + 0.12, y + d + 0.12, 62.5), '#5b6168', 1.2);
      seg(g, P(x + w + 0.12, y - 0.12, 62.5), P(x + w + 0.12, y + d + 0.12, 62.5), '#5b6168', 1.2);
      var lp = P(x + 0.2, y + d + 0.13, 57.5);
      el('text', { transform: 'matrix(1,0.5,0,1,' + lp[0].toFixed(1) + ',' + lp[1].toFixed(1) + ')', 'font-size': 7, fill: '#2f5fa8', 'font-weight': 700 }, g).textContent = p.label || '地铁';
      var sx = x + w + 0.2, sy = y + d - 0.25;
      box(g, sx, sy, 0.24, 0.24, 70, '#2f5fa8');
      var m = P(sx + 0.12, sy + 0.245, 58);
      el('rect', { x: (m[0] - 5).toFixed(1), y: (m[1] - 6).toFixed(1), width: 10, height: 10, rx: 2, fill: '#ffffff' }, g);
      el('text', { x: m[0].toFixed(1), y: (m[1] + 2).toFixed(1), 'text-anchor': 'middle', 'font-size': 8, 'font-weight': 800, fill: '#2f5fa8' }, g).textContent = 'M';
      var lt = P(sx + 0.02, sy + 0.245, 44);
      el('text', { transform: 'matrix(1,0.5,0,1,' + lt[0].toFixed(1) + ',' + lt[1].toFixed(1) + ')', 'font-size': 5.5, fill: '#ffffff', 'font-weight': 700 }, g).textContent = '地铁';
    },
    fountain: function (g, p) {
      var cx = p.x + p.w / 2, cy = p.y + p.d / 2, r = p.w / 2;
      cyl(g, cx, cy, r, 0, 7, '#d9d2c4');
      poly(g, ellZ(cx, cy, r - 0.12, r - 0.12, 7.2), '#6fb6d8');
      poly(g, ellZ(cx - 0.15, cy - 0.15, r * 0.5, r * 0.4, 7.4), 'rgba(255,255,255,.2)');
      cyl(g, cx, cy, 0.22, 7, 12, '#e2dccf'); cyl(g, cx, cy, 0.45, 19, 3, '#d9d2c4');
      poly(g, ellZ(cx, cy, 0.38, 0.38, 22.2), '#7fc0de');
      cyl(g, cx, cy, 0.08, 22, 10, '#e2dccf');
      var top = P(cx, cy, 36), sh = el('g', { 'class': 'shimmer' }, g);
      for (var i = 0; i < 8; i++) {
        var a = i / 8 * Math.PI * 2, e = P(cx + Math.cos(a) * 0.55, cy + Math.sin(a) * 0.55, 8);
        el('path', { d: 'M' + top[0].toFixed(1) + ',' + top[1].toFixed(1) + ' Q' + ((top[0] + e[0]) / 2 + (e[0] - top[0]) * 0.4).toFixed(1) + ',' + (top[1] - 8).toFixed(1) + ' ' + e[0].toFixed(1) + ',' + e[1].toFixed(1), stroke: 'rgba(225,244,255,.85)', 'stroke-width': 1.1, fill: 'none' }, g);
        seg(sh, P(cx + Math.cos(a) * 0.62, cy + Math.sin(a) * 0.62, 7.5), P(cx + Math.cos(a + 0.4) * 0.62, cy + Math.sin(a + 0.4) * 0.62, 7.5), 'rgba(255,255,255,.8)', 1).style.animationDelay = (i * 0.35).toFixed(2) + 's';
      }
    },
    // 摩天轮：轮子在 x-z 平面里，前后两组 A 字架；辐条和吊舱由 __tick 慢慢转
    ferris: function (g, p, light) {
      var cx = p.x + p.w / 2, cy = p.y + p.d / 2, R = FERRIS_R, RZ = R * 36, HC = RZ + 18, night = light.key !== 'day';
      box(g, cx - 1.1, cy - 0.75, 2.2, 1.5, 4, '#cfc8bc');
      box(g, cx + 0.7, cy + 0.25, 0.55, 0.45, 20, '#e94b3c', 4);
      poly(g, quadY(cy + 0.7 + 0.004, cx + 0.78, cx + 1.17, 12, 20), '#fff8e8');
      function legs(dy) { seg(g, P(cx - 1.0, cy + dy, 4), P(cx, cy + dy * 0.25, HC), '#9aa2a8', 3.2); seg(g, P(cx + 1.0, cy + dy, 4), P(cx, cy + dy * 0.25, HC), '#9aa2a8', 3.2); }
      legs(-0.6);
      function rim(r, z0, n) { var o = []; for (var i = 0; i <= n; i++) { var t = i / n * Math.PI * 2; o.push(P(cx + r * Math.cos(t), cy, HC + r * 36 * Math.sin(t))); } return o; }
      el('polyline', { points: rim(R, HC, 60).map(function (q) { return q[0].toFixed(1) + ',' + q[1].toFixed(1); }).join(' '), fill: 'none', stroke: '#e6e9ea', 'stroke-width': 3 }, g);
      el('polyline', { points: rim(R * 0.9, HC, 60).map(function (q) { return q[0].toFixed(1) + ',' + q[1].toFixed(1); }).join(' '), fill: 'none', stroke: '#cfd5d8', 'stroke-width': 1.2 }, g);
      var spokes = el('g', null, g), cabins = el('g', null, g), N = 12, sp = [], cb = [];
      var C = P(cx, cy, HC);
      var cols = ['#e94b3c', '#f6c344', '#4f9ad8', '#6cc07a', '#f2b8c6', '#b9a2e6'];
      for (var i = 0; i < N; i++) {
        sp.push(el('line', { x1: C[0].toFixed(1), y1: C[1].toFixed(1), stroke: '#cfd5d8', 'stroke-width': 1 }, spokes));
        var c = el('g', null, cabins), col = cols[i % cols.length];
        seg(c, [0, -2], [0, 4], '#8f969c', 1);
        el('rect', { x: -5, y: 4, width: 10, height: 9, rx: 2.5, fill: col, stroke: shade(col, 0.7), 'stroke-width': 0.6 }, c);
        el('rect', { x: -3.2, y: 6, width: 6.4, height: 3.6, rx: 1, fill: night ? '#fff1c0' : '#dff3ff' }, c);
        cb.push(c);
      }
      cyl(g, cx, cy + 0.02, 0.18, HC - 4, 8, '#8f969c');
      legs(0.6);
      g.__tick = function (t) {
        var a0 = t * 0.08;
        for (var i = 0; i < N; i++) {
          var a = a0 + i / N * Math.PI * 2, q = P(cx + R * Math.cos(a), cy, HC + RZ * Math.sin(a));
          sp[i].setAttribute('x2', q[0].toFixed(1)); sp[i].setAttribute('y2', q[1].toFixed(1));
          cb[i].setAttribute('transform', 'translate(' + q[0].toFixed(1) + ',' + q[1].toFixed(1) + ')');
        }
      };
      g.__tick(0);
      if (night) for (var k = 0; k < 24; k++) { var t0 = k / 24 * Math.PI * 2; blob(g, P(cx + R * Math.cos(t0), cy, HC + RZ * Math.sin(t0)), 1.6, ['#fff1c0', '#ffc4d0', '#c8ecff'][k % 3]); }
    },
    blanket: function (g, p) {
      poly(g, rectZ(p.x, p.y, p.w, p.d, 0.4), p.color);
      for (var i = 1; i < 4; i++) {
        seg(g, P(p.x + p.w * i / 4, p.y, 0.5), P(p.x + p.w * i / 4, p.y + p.d, 0.5), 'rgba(255,255,255,.55)', 2);
        seg(g, P(p.x, p.y + p.d * i / 4, 0.5), P(p.x + p.w, p.y + p.d * i / 4, 0.5), 'rgba(255,255,255,.55)', 2);
      }
      box(g, p.x + p.w - 0.42, p.y + 0.1, 0.32, 0.22, 7, '#b98f62', 0.4);
      seg(g, P(p.x + p.w - 0.42, p.y + 0.21, 7.4), P(p.x + p.w - 0.1, p.y + 0.21, 7.4), '#8a6440', 1.4);
      cyl(g, p.x + 0.3, p.y + 0.3, 0.06, 0.4, 6, '#f6c344');
      blob(g, P(p.x + 0.55, p.y + 0.5, 1.5), 2.6, '#e94b3c');
    },
    nmstall: function (g, p, light) {
      var x = p.x, y = p.y, w = p.w, d = p.d, c = p.color, night = light.key !== 'day';
      box(g, x, y, w, d, 16, '#8a6440');
      poly(g, quadY(y + d + 0.004, x + 0.08, x + w - 0.08, 2, 14), c);
      poly(g, quadY(y + d + 0.006, x + 0.08, x + w - 0.08, 2, 5), shade(c, 0.8));
      var top = 16;
      if (p.goods === 'skewer') { for (var i = 0; i < 9; i++) { var a = P(x + 0.2 + i * 0.13, y + 0.4, top); seg(g, a, [a[0] + 6, a[1] - 3], '#c98242', 1.6); blob(g, [a[0] + 2, a[1] - 1], 1.5, '#8a3a2a'); } box(g, x + 0.1, y + 0.1, w - 0.2, 0.15, 3, '#3b3f46', top); }
      else if (p.goods === 'candy') { for (var j = 0; j < 7; j++) { var b = P(x + 0.25 + j * 0.18, y + 0.4, top); seg(g, b, [b[0], b[1] - 14], '#e2c79a', 1); [0, 4, 8].forEach(function (o) { blob(g, [b[0], b[1] - 6 - o], 2.2, '#d9342b'); }); } }
      else if (p.goods === 'noodle') { cyl(g, x + 0.5, y + 0.4, 0.28, top, 4, '#3b3f46'); poly(g, ellZ(x + 0.5, y + 0.4, 0.24, 0.24, top + 4.2), '#e8b56f'); for (var s = 0; s < 3; s++) cyl(g, x + 1.0 + s * 0.18, y + 0.4, 0.07, top, 5, '#ffffff'); }
      else if (p.goods === 'trinket') { for (var t = 0; t < 14; t++) blob(g, P(x + 0.15 + (t % 7) * 0.2, y + 0.25 + Math.floor(t / 7) * 0.3, top + 1), 1.6, ['#f2b8c6', '#9cc7de', '#f6e3a8', '#b9a2e6', '#ffffff'][t % 5]); }
      else { for (var u = 0; u < 5; u++) cyl(g, x + 0.25 + u * 0.25, y + 0.4, 0.08, top, 7, ['#f2b8c6', '#ffffff', '#f6e3a8'][u % 3]); }
      [[0.04, 0.04], [w - 0.1, 0.04], [0.04, d - 0.1], [w - 0.1, d - 0.1]].forEach(function (o) { box(g, x + o[0], y + o[1], 0.06, 0.06, 48, '#5b6168'); });
      var A0 = P(x - 0.12, y - 0.12, 52), B0 = P(x + w + 0.12, y - 0.12, 52), C0 = P(x + w + 0.12, y + d + 0.28, 44), D0 = P(x - 0.12, y + d + 0.28, 44);
      poly(g, [A0, B0, C0, D0], c, edge(c));
      for (var k = 1; k < 4; k++) { var f = k / 4; poly(g, [P(x - 0.12 + (w + 0.24) * f, y - 0.12, 52.2), P(x - 0.12 + (w + 0.24) * (f + 0.12), y - 0.12, 52.2), P(x - 0.12 + (w + 0.24) * (f + 0.12), y + d + 0.28, 44.2), P(x - 0.12 + (w + 0.24) * f, y + d + 0.28, 44.2)], 'rgba(255,255,255,.35)'); }
      poly(g, quadY(y + d + 0.28, x - 0.12, x + w + 0.12, 37, 44), shade(c, 0.85), edge(c));
      var lp = P(x + w / 2, y + d + 0.29, 38.5);
      el('text', { transform: 'matrix(1,0.5,0,1,' + lp[0].toFixed(1) + ',' + lp[1].toFixed(1) + ')', 'font-size': 6.5, fill: '#ffffff', 'font-weight': 700, 'text-anchor': 'middle' }, g).textContent = p.label || '';
      for (var q = 0; q <= 7; q++) { var bq = P(x - 0.1 + (w + 0.2) * q / 7, y + d + 0.3, 36 - Math.sin(q / 7 * Math.PI) * 3); blob(g, bq, 1.5, night ? ['#fff1c0', '#ffc4d0', '#c8ecff'][q % 3] : '#e9e2d6', { stroke: 'rgba(0,0,0,.2)', 'stroke-width': 0.3 }); }
    },
    hoop: function (g, p) {
      var s = p.face === '-x' ? -1 : 1, x0 = p.x + 0.32 * s;
      function rim() {
        poly(g, ellZ(x0 + 0.2 * s, p.y, 0.17, 0.17, 46), 'none', { stroke: '#e8642c', 'stroke-width': 1.5 });
        for (var i = 0; i < 6; i++) { var a = i / 6 * Math.PI * 2; seg(g, P(x0 + 0.2 * s + Math.cos(a) * 0.17, p.y + Math.sin(a) * 0.17, 46), P(x0 + 0.2 * s + Math.cos(a) * 0.09, p.y + Math.sin(a) * 0.09, 38), 'rgba(255,255,255,.8)', 0.6); }
      }
      box(g, p.x - 0.05, p.y - 0.05, 0.1, 0.1, 54, '#5b6168');
      seg(g, P(p.x, p.y, 52), P(x0, p.y, 52), '#5b6168', 2.2);
      if (s < 0) rim();
      poly(g, quadX(x0, p.y - 0.45, p.y + 0.45, 44, 64), 'rgba(255,255,255,.92)', { stroke: '#c0392b', 'stroke-width': 1 });
      poly(g, quadX(x0 + 0.004, p.y - 0.15, p.y + 0.15, 46, 54), 'none', { stroke: '#c0392b', 'stroke-width': 0.8 });
      if (s > 0) rim();
    },
    players: function (g, p, light) {
      if (light.key === 'night') return;
      [[0.2, 0.2, { hair: '#2b2b33', style: 'short', top: '#e94b3c', bottom: '#2f3a4a' }], [1.7, 0.9, { hair: '#3b2a20', style: 'short', top: '#4f81bd', bottom: '#2f3a4a' }]].forEach(function (pl) {
        var body = A.drawPerson(pl[2], 0.62), at = P(p.x + pl[0], p.y + pl[1], 0);
        body.setAttribute('transform', 'translate(' + at[0].toFixed(1) + ',' + at[1].toFixed(1) + ')');
        g.appendChild(body);
      });
      var ball = P(p.x + 0.9, p.y + 0.5, 34);
      blob(g, ball, 3.4, '#e8642c', { stroke: '#8a3a1a', 'stroke-width': 0.6 });
      seg(g, [ball[0] - 3.4, ball[1]], [ball[0] + 3.4, ball[1]], '#8a3a1a', 0.5);
    },
    carts: function (g, p) {
      for (var i = 0; i < 3; i++) {
        var x = p.x, y = p.y + i * 0.2, w = p.w, d = 0.45;
        poly(g, quadY(y + d, x, x + w, 6, 16), 'rgba(200,210,215,.35)', { stroke: '#8f969c', 'stroke-width': 0.8 });
        poly(g, quadX(x + w, y, y + d, 6, 16), 'rgba(180,190,195,.35)', { stroke: '#8f969c', 'stroke-width': 0.8 });
        poly(g, rectZ(x, y, w, d, 16), 'none', { stroke: '#9aa2a8', 'stroke-width': 0.9 });
        seg(g, P(x, y, 19), P(x + w, y, 19), '#d9473a', 1.8);
        blob(g, P(x + 0.1, y + d, 1.5), 1.6, '#2b2f36'); blob(g, P(x + w - 0.1, y + d, 1.5), 1.6, '#2b2f36');
      }
    },
    pavilion: function (g, p) {
      var x = p.x, y = p.y, w = p.w, d = p.d, cx = x + w / 2, cy = y + d / 2;
      box(g, x - 0.12, y - 0.12, w + 0.24, d + 0.24, 4, '#d9d2c4');
      box(g, x + 0.3, y + 0.25, w - 0.6, 0.3, 10, '#a8744a', 4);
      [[0, 0], [w - 0.14, 0], [0, d - 0.14], [w - 0.14, d - 0.14]].forEach(function (o) { box(g, x + o[0], y + o[1], 0.14, 0.14, 44, '#b93a2f', 4); });
      seg(g, P(x, y + d, 42), P(x + w, y + d, 42), '#b93a2f', 2); seg(g, P(x + w, y, 42), P(x + w, y + d, 42), '#b93a2f', 2);
      var e = 0.4, A0 = P(x + w + e, y - e, 48), B0 = P(x + w + e, y + d + e, 48), C0 = P(x - e, y + d + e, 48), T = P(cx, cy, 82);
      box(g, x - e, y - e, w + 2 * e, d + 2 * e, 3, '#2f5a46', 46);
      poly(g, [B0, C0, T], '#3e7a5a', edge('#3e7a5a'));
      poly(g, [A0, B0, T], '#2f6a4c', edge('#3e7a5a'));
      for (var i = 1; i < 6; i++) { var f = i / 6; seg(g, [B0[0] + (C0[0] - B0[0]) * f, B0[1] + (C0[1] - B0[1]) * f], T, 'rgba(0,0,0,.15)', 0.8); seg(g, [A0[0] + (B0[0] - A0[0]) * f, A0[1] + (B0[1] - A0[1]) * f], T, 'rgba(0,0,0,.15)', 0.8); }
      blob(g, [T[0], T[1] - 3], 3, '#e3b04b');
    },
    busstop: function (g, p) {
      box(g, p.x, p.y, 0.06, 0.06, 50, '#5e6670'); box(g, p.x + p.w - 0.06, p.y, 0.06, 0.06, 50, '#5e6670');
      var gg = el('g', { opacity: 0.5 }, g); box(gg, p.x, p.y, p.w, 0.05, 44, '#cfe3ea', 2);
      poly(g, quadY(p.y + 0.06, p.x + 0.2, p.x + 0.9, 18, 42), '#f6e3a8', { stroke: '#c9a46a', 'stroke-width': 0.6 });
      box(g, p.x - 0.1, p.y - 0.1, p.w + 0.2, p.d + 0.2, 3, '#4f81bd', 50);
      box(g, p.x + 0.2, p.y + 0.1, p.w - 0.4, 0.3, 10, '#b98f62', 0);
      var lp = P(p.x + 0.1, p.y + p.d + 0.1, 42);
      el('text', { transform: 'matrix(1,0.5,0,1,' + lp[0].toFixed(1) + ',' + lp[1].toFixed(1) + ')', 'font-size': 6.5, fill: '#2a4058', 'font-weight': 700 }, g).textContent = p.label || '公交站';
    },
    car: function (g, p) { drawCar(g, p.x + p.w / 2, p.y + p.d / 2, p.w > p.d ? '+x' : '+y', p.color, true); },
    aframe: function (g, p) {
      poly(g, [P(p.x, p.y + 0.3, 0), P(p.x + 0.5, p.y + 0.3, 0), P(p.x + 0.5, p.y + 0.1, 24), P(p.x, p.y + 0.1, 24)], '#2f3a35', { stroke: '#8a6440', 'stroke-width': 1.8 });
      var t = P(p.x + 0.07, p.y + 0.15, 17);
      el('text', { transform: 'matrix(1,0.5,0,1,' + t[0].toFixed(1) + ',' + t[1].toFixed(1) + ')', 'font-size': 5.5, fill: '#f6e3a8', 'font-weight': 700 }, g).textContent = p.label || '今日';
      for (var i = 0; i < 2; i++) seg(g, P(p.x + 0.08, p.y + 0.2 + i * 0.04, 11 - i * 5), P(p.x + 0.4, p.y + 0.2 + i * 0.04, 11 - i * 5), '#f3efe6', 0.8);
    },
    planter: function (g, p) { planter(g, p.x, p.y, p.w, p.d, p.flowers || ['#f7a7b8', '#ffffff', '#f6d38b']); },
    umbrella: function (g, p) {
      [[-0.45, 0], [0.45, 0]].forEach(function (o) { cyl(g, p.x + o[0], p.y + o[1], 0.13, 0, 9, '#8a6440'); });
      cyl(g, p.x, p.y, 0.04, 0, 14, '#5b4636');
      cyl(g, p.x, p.y, 0.32, 14, 1.5, '#f3efe6');
      blob(g, P(p.x + 0.08, p.y, 17), 2, '#ffffff'); blob(g, P(p.x - 0.1, p.y + 0.05, 17), 1.8, '#c98242');
      box(g, p.x - 0.02, p.y - 0.02, 0.04, 0.04, 38, '#8a8070', 15);
      var top = P(p.x, p.y, 58), c = p.color || '#7a4a2a';
      el('path', { d: 'M' + (top[0] - 34) + ',' + (top[1] + 14) + ' Q' + top[0] + ',' + (top[1] - 12) + ' ' + (top[0] + 34) + ',' + (top[1] + 14) + ' Z', fill: c, stroke: shade(c, 0.7), 'stroke-width': 0.8 }, g);
      el('path', { d: 'M' + (top[0] - 34) + ',' + (top[1] + 14) + ' Q' + (top[0] - 17) + ',' + (top[1] + 20) + ' ' + top[0] + ',' + (top[1] + 14) + ' Q' + (top[0] + 17) + ',' + (top[1] + 20) + ' ' + (top[0] + 34) + ',' + (top[1] + 14), fill: shade(c, 0.85), stroke: shade(c, 0.7), 'stroke-width': 0.6 }, g);
    },
    vending: function (g, p, light) {
      var day = light.key === 'day';
      box(g, p.x, p.y, p.w, p.d, 34, p.color || '#d94a3c');
      poly(g, quadX(p.x + p.w + 0.004, p.y + 0.06, p.y + p.d - 0.06, 14, 31), day ? '#e9f2f6' : '#fff2c8');
      for (var r = 0; r < 3; r++) for (var i = 0; i < 4; i++) {
        var c = P(p.x + p.w + 0.006, p.y + 0.1 + i * 0.09, 16 + r * 5.5);
        el('rect', { x: (c[0] - 1).toFixed(1), y: (c[1] - 4).toFixed(1), width: 2.2, height: 4, fill: ['#e94b3c', '#4f9ad8', '#f6c344', '#6cc07a'][(i + r) % 4] }, g);
      }
      poly(g, quadX(p.x + p.w + 0.004, p.y + 0.1, p.y + p.d - 0.1, 3, 8), '#2b2f36');
    },
    bins: function (g, p) {
      box(g, p.x, p.y, 0.24, p.d, 14, '#4f9a5a'); box(g, p.x + 0.26, p.y, 0.24, p.d, 14, '#7d858b');
      box(g, p.x - 0.01, p.y - 0.01, 0.26, p.d + 0.02, 1.6, '#3b7a46', 14); box(g, p.x + 0.25, p.y - 0.01, 0.26, p.d + 0.02, 1.6, '#5e6670', 14);
    },
    hydrant: function (g, p) {
      cyl(g, p.x, p.y, 0.08, 0, 12, '#d9473a');
      cyl(g, p.x, p.y, 0.1, 12, 2.5, '#b93a2f');
      blob(g, P(p.x + 0.08, p.y, 8), 1.8, '#b93a2f');
    },
    stand: function (g, p) {
      box(g, p.x, p.y, p.w, p.d, 14, '#b98f62');
      for (var i = 0; i < 3; i++) {
        var cx = p.x + (i + 0.5) / 3 * p.w, c = (p.goods || ['#5aa05a', '#e94b3c', '#f6c344'])[i % 3];
        for (var j = 0; j < 5; j++) blob(g, P(cx - 0.12 + rnd(j + i * 9) * 0.24, p.y + 0.1 + rnd(j + i * 9 + 4) * (p.d - 0.2), 16), 2.6, c, { stroke: shade(c, 0.75), 'stroke-width': 0.4 });
      }
      poly(g, quadY(p.y + p.d + 0.004, p.x + 0.1, p.x + 0.6, 3, 10), '#fff8e8');
      var lp = P(p.x + 0.13, p.y + p.d + 0.01, 5);
      el('text', { transform: 'matrix(1,0.5,0,1,' + lp[0].toFixed(1) + ',' + lp[1].toFixed(1) + ')', 'font-size': 5, fill: '#c0504d', 'font-weight': 700 }, g).textContent = p.label || '';
    },
    bookcart: function (g, p) {
      box(g, p.x, p.y, p.w, p.d, 16, '#7a5a3e');
      for (var u = 0.04; u < p.w - 0.06; u += 0.07) {
        var c = ['#c0504d', '#4f81bd', '#e2b84a', '#6b8f5a', '#efe6d8'][(u * 100 | 0) % 5];
        poly(g, quadY(p.y + p.d * 0.6, p.x + u, p.x + u + 0.06, 16, 23 + (u * 70 % 3)), c, { stroke: shade(c, 0.7), 'stroke-width': 0.3 });
      }
      blob(g, P(p.x + 0.12, p.y + p.d + 0.02, 2), 2.4, '#2b2f36'); blob(g, P(p.x + p.w - 0.12, p.y + p.d + 0.02, 2), 2.4, '#2b2f36');
    },
    stools: function (g, p) {
      [[0, 0], [0.45, 0.1], [0.2, 0.45]].forEach(function (o) {
        cyl(g, p.x + o[0], p.y + o[1], 0.13, 0, 10, '#d9473a');
      });
    },
    fisher: function (g, p, light) {
      if (light.key !== 'day') return;
      cyl(g, p.x - 0.35, p.y, 0.12, 0, 7, '#4f81bd');
      var body = A.drawPerson({ hair: '#8a8a8a', style: 'bald', top: '#7a8a6a', bottom: '#4f5d75' }, 0.62);
      var at = P(p.x, p.y, 0);
      body.setAttribute('transform', 'translate(' + at[0].toFixed(1) + ',' + at[1].toFixed(1) + ')');
      g.appendChild(body);
      var hand = P(p.x + 0.1, p.y + 0.1, 22), tip = P(p.x + 0.9, p.y + 1.6, 46), fl = P(p.x + 1.0, p.y + 1.9, WZ);
      seg(g, hand, tip, '#5b4636', 1.2);
      el('path', { d: 'M' + tip[0].toFixed(1) + ',' + tip[1].toFixed(1) + ' Q' + (tip[0] + 6) + ',' + ((tip[1] + fl[1]) / 2) + ' ' + fl[0].toFixed(1) + ',' + fl[1].toFixed(1), stroke: 'rgba(255,255,255,.7)', 'stroke-width': 0.5, fill: 'none' }, g);
      blob(g, fl, 1.6, '#e94b3c');
    }
  };
  // 长条的东西（栏杆、球场围网）切成一格一格，各自按深度排，人走过去前后关系才对
  function chunks(x1, y1, x2, y2, draw) {
    var out = [], n = Math.max(1, Math.ceil(Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1))));
    for (var i = 0; i < n; i++) {
      var a = i / n, b = (i + 1) / n, g = el('g', { 'class': 'prop', 'pointer-events': 'none' });
      var ax = x1 + (x2 - x1) * a, ay = y1 + (y2 - y1) * a, bx = x1 + (x2 - x1) * b, by = y1 + (y2 - y1) * b;
      draw(g, ax, ay, bx, by, i === 0);
      out.push({ depth: (ax + bx) / 2 + (ay + by) / 2, node: g });
    }
    return out;
  }
  function railSeg(g, ax, ay, bx, by, first) {
    var len = Math.hypot(bx - ax, by - ay);
    for (var t = 0.25; t < len; t += 0.5) { var f = t / len; seg(g, P(ax + (bx - ax) * f, ay + (by - ay) * f, 0), P(ax + (bx - ax) * f, ay + (by - ay) * f, 18), '#6b7178', 1.1); }
    if (first) box(g, ax - 0.05, ay - 0.05, 0.1, 0.1, 22, '#5b6168');
    seg(g, P(ax, ay, 20), P(bx, by, 20), '#5b6168', 2.2);
    seg(g, P(ax, ay, 8), P(bx, by, 8), '#8f969c', 1);
  }
  function fenceSeg(g, ax, ay, bx, by) {
    poly(g, [P(ax, ay, 0), P(bx, by, 0), P(bx, by, 30), P(ax, ay, 30)], 'rgba(120,135,145,.16)');
    var len = Math.hypot(bx - ax, by - ay);
    for (var t = 0; t <= len + 0.01; t += 0.25) {
      var f = t / len;
      seg(g, P(ax + (bx - ax) * f, ay + (by - ay) * f, 0), P(ax + (bx - ax) * Math.min(1, f + 0.25 / len), ay + (by - ay) * Math.min(1, f + 0.25 / len), 30), 'rgba(110,120,130,.45)', 0.5);
    }
    box(g, ax - 0.04, ay - 0.04, 0.08, 0.08, 32, '#4f9a5a');
    seg(g, P(ax, ay, 31), P(bx, by, 31), '#4f9a5a', 1.6);
  }
  function drawProp(p, light) {
    if (p.kind === 'railing') return chunks(p.x, p.y, p.x + p.w, p.y, railSeg);
    if (p.kind === 'railingY') return chunks(p.x, p.y, p.x, p.y + p.d, railSeg);
    if (p.kind === 'fence') {
      var x2 = p.x + p.w, y2 = p.y + p.d;
      return [].concat(chunks(p.x, p.y, x2, p.y, fenceSeg), chunks(p.x, p.y, p.x, y2, fenceSeg), chunks(p.x, y2, x2, y2, fenceSeg), chunks(x2, p.y, x2, y2, fenceSeg));
    }
    var g = el('g', { 'class': 'prop', 'pointer-events': 'none' });
    if (PROP[p.kind]) PROP[p.kind](g, p, light);
    var w = p.w || 0, d = p.d || 0;
    return { depth: p.x + w / 2 + p.y + d / 2, node: g };
  }

  // ── 车：车身、车厢、四面车窗、车灯；dir 是车头朝向 ─────────────
  function drawCar(g, cx, cy, dir, color, parked) {
    var ax = dir[1] === 'x', w = ax ? 1.5 : 0.72, d = ax ? 0.72 : 1.5, x = cx - w / 2, y = cy - d / 2;
    poly(g, rectZ(x - 0.05, y - 0.02, w + 0.22, d + 0.1, 0), 'rgba(20,24,30,.28)');
    var wheels = ax ? [[x + 0.3, y + d], [x + w - 0.32, y + d]] : [[x + w, y + 0.3], [x + w, y + d - 0.32]];
    box(g, x, y, w, d, 10, color, 3);
    wheels.forEach(function (wp) {
      var c = P(wp[0], wp[1], 4.5);
      el('ellipse', { cx: c[0].toFixed(1), cy: c[1].toFixed(1), rx: 4.4, ry: 4.6, fill: '#24262b' }, g);
      el('ellipse', { cx: c[0].toFixed(1), cy: c[1].toFixed(1), rx: 2, ry: 2.2, fill: '#9aa2a8' }, g);
    });
    var cx0 = ax ? x + 0.3 : x + 0.06, cy0 = ax ? y + 0.06 : y + 0.3, cw = ax ? w - 0.62 : w - 0.12, cd = ax ? d - 0.12 : d - 0.62;
    box(g, cx0, cy0, cw, cd, 9, shade(color, 1.06), 13);
    var gl = '#a9cde0';
    if (ax) {
      poly(g, quadY(cy0 + cd + 0.004, cx0 + 0.05, cx0 + cw - 0.05, 14.5, 21), gl);
      seg(g, P(cx0 + cw / 2, cy0 + cd + 0.006, 14.5), P(cx0 + cw / 2, cy0 + cd + 0.006, 21), shade(color, 0.8), 1.2);
      poly(g, quadX(cx0 + cw + 0.004, cy0 + 0.05, cy0 + cd - 0.05, 14.5, 21), shade(gl, 0.92));
    } else {
      poly(g, quadX(cx0 + cw + 0.004, cy0 + 0.05, cy0 + cd - 0.05, 14.5, 21), gl);
      seg(g, P(cx0 + cw + 0.006, cy0 + cd / 2, 14.5), P(cx0 + cw + 0.006, cy0 + cd / 2, 21), shade(color, 0.8), 1.2);
      poly(g, quadY(cy0 + cd + 0.004, cx0 + 0.05, cx0 + cw - 0.05, 14.5, 21), shade(gl, 0.92));
    }
    // 看得见的那一头：车头亮白灯，车尾红灯
    var head = dir === '+x' || dir === '+y', lc = parked ? '#d9d4c8' : head ? '#fff6d0' : '#e0473a';
    if (ax) {
      poly(g, quadX(x + w + 0.004, y + 0.06, y + 0.2, 8, 11), lc);
      poly(g, quadX(x + w + 0.004, y + d - 0.2, y + d - 0.06, 8, 11), lc);
      poly(g, quadX(x + w + 0.004, y + 0.28, y + d - 0.28, 5, 8), shade(color, 0.7));
    } else {
      poly(g, quadY(y + d + 0.004, x + 0.06, x + 0.2, 8, 11), lc);
      poly(g, quadY(y + d + 0.004, x + w - 0.2, x + w - 0.06, 8, 11), lc);
      poly(g, quadY(y + d + 0.004, x + 0.28, x + w - 0.28, 5, 8), shade(color, 0.7));
    }
    seg(g, P(cx0, cy0 + cd, 22), P(cx0 + cw, cy0 + cd, 22), 'rgba(255,255,255,.45)', 0.8);
  }
  // 红绿灯：灯杆 + 灯箱，三盏灯的颜色由 house.js 每帧切换
  function drawSignal(s) {
    var g = el('g', { 'class': 'prop', 'pointer-events': 'none' });
    cyl(g, s.x, s.y, 0.07, 0, 3, '#2f343b');
    box(g, s.x - 0.025, s.y - 0.025, 0.05, 0.05, 50, '#3b4048', 3);
    box(g, s.x - 0.09, s.y - 0.06, 0.18, 0.12, 27, '#2b2f36', 50);
    var lamps = [0, 1, 2].map(function (i) {
      var c = P(s.x, s.y + 0.064, 71 - i * 8);
      el('path', { d: 'M' + (c[0] - 3.6).toFixed(1) + ',' + (c[1] - 2.2).toFixed(1) + ' q3.6,-3 7.2,0', stroke: '#1d2024', 'stroke-width': 1.2, fill: 'none' }, g);
      return el('ellipse', { cx: c[0].toFixed(1), cy: c[1].toFixed(1), rx: 2.7, ry: 2.9, fill: '#3a3d42' }, g);
    });
    return { depth: s.x + s.y, node: g, lamps: lamps };
  }
  // 街上逛的人：一张立绘（和她同一套姿势），脚底在原点，走起来上下轻轻一颠；姿势由 house.js 换
  function drawWalker(h) {
    var g = el('g', { 'class': 'walker npc-hit' });
    el('ellipse', { cx: 0, cy: 0, rx: 14, ry: 5, fill: 'rgba(40,30,20,.24)', filter: 'url(#soft)' }, g);
    var bob = el('g', null, g);
    g.__img = el('image', { x: (-h * 0.375).toFixed(1), y: -h, width: (h * 0.75).toFixed(1), height: h, preserveAspectRatio: 'xMidYMax meet' }, bob);
    g.__bob = bob;
    return g;
  }

  // ── 夜色：只罩在街区本身上（地基 + 楼的轮廓 + 每样东西的外框），不把旁边的背景也压暗 ──
  function silhouette(b, top) {
    return [P(b.x, b.y, top), P(b.x + b.w, b.y, top), P(b.x + b.w, b.y, 0), P(b.x + b.w, b.y + b.d, 0), P(b.x, b.y + b.d, 0), P(b.x, b.y + b.d, top)];
  }
  // 每样东西大概多高、往外伸多少（夜色罩子按这个轮廓盖）
  var ROOF_EXT = { ac: [0, 0, 0.62, 0.42, 12], tank: [-0.45, -0.45, 0.9, 0.9, 31], hut: [-0.06, -0.06, 1.52, 1.32, 29], solar: [-0.05, -0.16, 1.05, 0.96, 23],
    laundry: [0, 0, 2.45, 0.1, 23], garden: [0, 0, 2.2, 2.2, 46], skylight: [0, 0, 1, 0.8, 11], vent: [-0.16, -0.16, 0.7, 0.4, 15] };
  var PROP_H = { lamp: 87, bench: 20, bikes: 18, cart: 76, flowerbed: 14, slide: 36, railing: 24, boat: 10, busstop: 56, car: 25, aframe: 26, planter: 18,
    umbrella: 62, vending: 36, bins: 18, hydrant: 16, stand: 20, bookcart: 26, stools: 12, fisher: 62,
    railingY: 24, flowerstand: 24, barberpole: 38, subway: 72, fountain: 40, blanket: 10, nmstall: 56, hoop: 68, fence: 34, players: 62, carts: 22, pavilion: 86 };
  function nightMask(m, WD) {
    function hex(x, y, w, d, top) { poly(m, silhouette({ x: x, y: y, w: w, d: d }, top), '#fff'); }
    WD.buildings.forEach(function (b) {
      hex(b.x, b.y, b.w + 0.1, b.d + 0.1, b.h + 7);
      (b.roof || [['ac', 0.4, 0.5]]).forEach(function (r) {
        var e = ROOF_EXT[r[0]]; if (!e) return;
        if (r[0] === 'garden') { var u = P(b.x + r[1] + 1.4, b.y + r[2] + 1.4, b.h + 30); blob(m, u, 24, '#fff'); e = [0, 0, 1.7, 1.7, 14]; }
        hex(b.x + r[1] + e[0], b.y + r[2] + e[1], e[2], e[3], b.h + e[4]);
      });
      if (b.style === 'library') {
        hex(b.x - 0.1, b.y, b.w + 0.2, b.d + 1.15, 8);
        var F = faceOf(b, 'y');
        poly(m, [F.p(0.2, b.h, 0.04), F.p(F.len - 0.2, b.h, 0.04), F.p(F.len / 2, b.h + 23, 0.04)], '#fff');
      } else if (b.style !== 'apartment') {
        if (b.front === 'y') hex(b.x, b.y, b.w, b.d + 0.7, 76); else hex(b.x, b.y, b.w + 0.7, b.d, 76);
        if (b.blade) hex(b.x + b.w - 0.25, b.y + b.d, 0.12, 0.6, b.h - 10);
      } else {
        hex(b.x + (b.doorU || b.w / 2) - 0.75, b.y + b.d, 1.5, 0.6, 38);
      }
    });
    WD.props.forEach(function (p) {
      if (p.kind === 'tree') { var s = p.s || 1, c = P(p.x, p.y, 24 * s); blob(m, [c[0], c[1] - 8 * s], 27 * s, '#fff'); hex(p.x - 0.06, p.y - 0.06, 0.12, 0.12, 24 * s); return; }
      if (p.kind === 'ferris') { var fc = P(p.x + p.w / 2, p.y + p.d / 2, FERRIS_R * 36 + 18); el('ellipse', { cx: fc[0], cy: fc[1], rx: FERRIS_R * 32 + 12, ry: FERRIS_R * 36 + 28, fill: '#fff' }, m); hex(p.x - 0.5, p.y - 0.8, p.w + 1.6, p.d + 1.6, 22); return; }
      if (p.kind === 'subway') { hex(p.x - 0.15, p.y - 0.15, p.w + 0.6, p.d + 0.3, 64); hex(p.x + p.w + 0.2, p.y + p.d - 0.25, 0.24, 0.24, 72); return; }
      var h = PROP_H[p.kind]; if (!h) return;
      var w = p.w || 0.26, d = p.d || 0.26, x = p.w ? p.x : p.x - 0.13, y = p.d ? p.y : p.y - 0.13, pad = p.kind === 'umbrella' ? 0.75 : p.kind === 'cart' ? 0.45 : 0.05;
      hex(x - pad, y - pad, w + 2 * pad, d + 2 * pad, h);
    });
    (WD.signals || []).forEach(function (s) { hex(s.x - 0.1, s.y - 0.08, 0.2, 0.16, 78); });
  }
  function drawLights(nightLayer, glowLayer, WD, light, o) {
    nightLayer.textContent = ''; glowLayer.textContent = '';
    if (!light.tint) return;
    o = o || {};
    var W = WD.W, H = WD.H;
    var m = el('mask', { id: 'night-mask', maskUnits: 'userSpaceOnUse', x: -8000, y: -8000, width: 16000, height: 16000 }, nightLayer);
    poly(m, [P(0, 0, 0), P(W, 0, 0), P(W, 0, -BASE), P(W, H, -BASE), P(0, H, -BASE), P(0, H, 0)], '#fff');
    nightMask(m, WD);
    var x0 = P(0, H, 0)[0] - 200, x1 = P(W, 0, 0)[0] + 200, y0 = P(0, 0, 500)[1], y1 = P(W, H, -BASE)[1] + 100;
    el('rect', { x: x0, y: y0, width: x1 - x0, height: y1 - y0, fill: light.tint, opacity: light.a, style: 'mix-blend-mode:multiply', mask: 'url(#night-mask)', 'pointer-events': 'none' }, nightLayer);
    var g = el('g', { style: 'mix-blend-mode:screen', 'pointer-events': 'none' }, glowLayer);
    function glow(at, rx, ry, fill) { el('ellipse', { cx: at[0].toFixed(1), cy: at[1].toFixed(1), rx: rx, ry: ry, fill: fill || 'url(#glow)' }, g); }
    WD.props.forEach(function (p) {
      if (p.kind === 'lamp') { glow(P(p.x, p.y, 0), 64, 32); glow(P(p.x, p.y, 73), 16, 16, 'url(#bulb-glow)'); }
      if (p.kind === 'vending') glow(P(p.x + p.w, p.y + p.d / 2, 20), 18, 22, 'url(#bulb-glow)');
      if (p.kind === 'nmstall') { glow(P(p.x + p.w / 2, p.y + p.d + 0.3, 0), 60, 30); glow(P(p.x + p.w / 2, p.y + p.d + 0.3, 36), 34, 10, 'url(#bulb-glow)'); }
      if (p.kind === 'subway') glow(P(p.x + p.w / 2, p.y + p.d / 2, 40), 70, 40);
      if (p.kind === 'fountain') glow(P(p.x + p.w / 2, p.y + p.d / 2, 10), 34, 18, 'url(#screen-glow)');
      if (p.kind === 'ferris') { var fcx = p.x + p.w / 2, fcy = p.y + p.d / 2; for (var k = 0; k < 12; k++) { var t0 = k / 12 * Math.PI * 2; glow(P(fcx + FERRIS_R * Math.cos(t0), fcy, FERRIS_R * 36 + 18 + FERRIS_R * 36 * Math.sin(t0)), 12, 12, 'url(#bulb-glow)'); } }
    });
    WD.buildings.forEach(function (b) {
      if (b.style === 'apartment') {
        if (o.herHome && b.id === 'home') { var hc = faceOf(b, 'y').p(1.45, 87, 0.1); glow(hc, 30, 22); }
        var du = b.doorU || b.w / 2; glow(faceOf(b, 'y').p(du, 18, 0.3), 30, 22);
        return;
      }
      var F = faceOf(b, b.front), c2 = F.p(F.len / 2, 20, 0.3);
      glow([c2[0], c2[1] + 16], 30 + F.len * 14, 28);
      if (b.style !== 'library') glow(F.p(F.len / 2, 60, 0.2), F.len * 13, 12, 'url(#bulb-glow)');
      if (b.lanterns) [0.55, F.len - 0.55].forEach(function (lu) { glow(F.p(lu, 30, 0.45), 16, 16, 'url(#bulb-glow)'); });
    });
  }

  return { drawGround: drawGround, drawOuterGround: drawOuterGround, drawBuilding: drawBuilding, drawProp: drawProp, drawLights: drawLights, drawCar: drawCar, drawWalker: drawWalker, drawSignal: drawSignal, BASE: BASE, faceOf: faceOf };
})();
