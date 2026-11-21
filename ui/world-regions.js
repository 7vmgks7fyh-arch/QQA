/* 城外再往外一圈（2026-11-04）：八个各有特色的地区，用环城快速路、地铁环线、高铁连成一片。只给 3D 街景用，2D 地图不画。
   坐标和街区地图同一套格子（1 格 ≈ 2 米）。原地图、城外一圈（world-outskirts.js）的坐标一概不动。
     西北 森林公园（山、湖、宝塔）   北 中央商务区（摩天楼、电视塔、广场）   东北 高铁新区（高铁站、站前广场、写字楼）
     西   老城（四合院、鼓楼、石拱桥）+ 江南岸的田园（油菜花、稻田、大棚、农家）   东 港口（集装箱码头、龙门吊、仓库、灯塔）
     西南 机场（跑道、航站楼、塔台）     南 大学城（主楼钟塔、图书馆、田径场、湖）      东南 海滨（沙滩、别墅、栈桥）
   东边是海；江从西边山里流下来，穿过整座城，在港口入海。 */
(function () {
  'use strict';
  var WD = window.__WORLD;
  if (!WD || !WD.outer) return;
  var E = { x0: -125, y0: -125, x1: 171, y1: 165 }, RIVER = [21, 25], SEA = 150, RAIL = -117;
  var G = [], B = [], P = [], HILLS = [], LAKES = [], FIELDS = [];
  var seed = 29;
  function rnd() { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; }
  function pick(a) { return a[Math.floor(rnd() * a.length)]; }
  function r1(v) { return Math.round(v * 10) / 10; }
  var taken = [];
  function hit(x, y, w, d, p) { p = p || 0; return taken.some(function (t) { return x - p < t[2] && x + w + p > t[0] && y - p < t[3] && y + d + p > t[1]; }); }
  function take(x, y, w, d) { taken.push([x, y, x + w, y + d]); }
  function inLake(x, y, pad) { return LAKES.some(function (l) { var dx = (x - l.cx) / (l.rx + pad), dy = (y - l.cy) / (l.ry + pad); return dx * dx + dy * dy < 1; }); }
  function hillH(x, y) { var h = 0; HILLS.forEach(function (k) { var r = Math.hypot(x - k.cx, y - k.cy) / k.r; if (r < 1) h = Math.max(h, k.h * Math.sqrt(1 - r * r)); }); return h; }
  var nB = 0;
  function bld(o) { nB++; var b = Object.assign({ id: 'rg' + nB, enter: false }, o); b.x = r1(b.x); b.y = r1(b.y); b.w = r1(b.w); b.d = r1(b.d); b.h = Math.round(b.h); B.push(b); take(b.x - 0.3, b.y - 0.3, b.w + 0.6, b.d + 0.6); return b; }
  function prop(p) { P.push(p); return p; }
  function tree(x, y, s, sp) { if (hit(x - 0.4, y - 0.4, 0.8, 0.8) || inLake(x, y, 0.6)) return; prop({ kind: 'rtree', x: x, y: y, s: s || 0.85 + rnd() * 0.5, sp: sp || pick(['round', 'round', 'tall', 'pine']), z: hillH(x, y) }); }

  // ── 水：江往西接到山里，往东接到海；东边整片是海 ──
  G.push({ x: E.x0, y: RIVER[0], w: WD.outer.x0 - E.x0, d: RIVER[1] - RIVER[0], kind: 'water' });
  G.push({ x: WD.outer.x1, y: RIVER[0], w: SEA - WD.outer.x1, d: RIVER[1] - RIVER[0], kind: 'water' });
  G.push({ x: SEA, y: -31.5, w: E.x1 - SEA, d: E.y1 + 31.5, kind: 'sea' });
  take(E.x0, RIVER[0] - 0.4, SEA - E.x0, RIVER[1] - RIVER[0] + 0.8); take(SEA - 0.5, -31.5, E.x1 - SEA + 0.5, E.y1 + 31.5);
  take(E.x0, RAIL - 4, E.x1 - E.x0, 8);   // 高铁走廊

  // ── 路：环城快速路（3 格宽）+ 原来的大路接出去 + 各地区自己的街 ──
  var R = [];
  function road(x, y, w, d, lane, kind) { R.push({ x: x, y: y, w: w, d: d, kind: kind || 'road', lane: lane }); take(x - 0.9, y - 0.9, w + 1.8, d + 1.8); }
  function hroad(y, x0, x1, wd) { x1 = Math.min(x1, SEA - 1); if (x1 - x0 > 0.5) road(x0, y, x1 - x0, wd || 2, 'x'); }
  function vroad(x, y0, y1, wd) {
    wd = wd || 2;
    if (y0 < RIVER[0] && y1 > RIVER[1]) { vroad(x, y0, RIVER[0], wd); vroad(x, RIVER[1], y1, wd); G.push({ x: x - 0.4, y: RIVER[0], w: wd + 0.8, d: RIVER[1] - RIVER[0], kind: 'bridge' }); return; }
    if (y1 - y0 > 0.5) road(x, y0, wd, y1 - y0, 'y');
  }
  var RING = { n: -34.5, s: 71.5, w: -34.5, e: 77.5 };
  hroad(RING.n, E.x0, E.x1, 3); hroad(RING.s, E.x0, E.x1, 3); vroad(RING.w, RAIL + 3, E.y1, 3); vroad(RING.e, RAIL + 3, E.y1, 3);
  // 地面铁路环线（视频里那种在地面跑的电车，过马路的地方是道口）：绕在环城快速路外面一圈，先把路基占住
  var RR = { n: -38, s: 78, w: -38, e: 84 }, RSTA = [{ x: 23, y: RR.n, name: '中央商务区' }, { x: RR.e, y: -20, name: '高铁新区' }, { x: RR.e, y: 36, name: '港口' }, { x: 40, y: RR.s, name: '大学城' }, { x: RR.w, y: 65, name: '机场' }, { x: RR.w, y: 2, name: '老城' }, { x: RR.w, y: -24, name: '森林公园' }];
  take(RR.w - 1.5, RR.n - 1.5, RR.e - RR.w + 3, 3); take(RR.w - 1.5, RR.s - 1.5, RR.e - RR.w + 3, 3); take(RR.w - 1.5, RR.n - 1.5, 3, RR.s - RR.n + 3); take(RR.e - 1.5, RR.n - 1.5, 3, RR.s - RR.n + 3);
  RSTA.forEach(function (st) { var ax = st.y === RR.n || st.y === RR.s; take(st.x - (ax ? 7.5 : 5.5), st.y - (ax ? 5.5 : 7.5), ax ? 15 : 11, ax ? 11 : 15); });
  hroad(-15, E.x0 + 4, WD.outer.x0, 2); hroad(-15, WD.outer.x1, RR.e + 2.4, 2); hroad(55, E.x0 + 4, WD.outer.x0, 2); hroad(55, WD.outer.x1, SEA - 2, 2);
  [-16, 14, 38, 63].forEach(function (x) { vroad(x, RAIL + 3, WD.outer.y0, 2); if (x === -16 || x === 63) vroad(x, WD.outer.y1, E.y1 - 3, 2); });

  var REG = [];
  function region(id, name, x0, y0, x1, y1, ly) { REG.push({ id: id, name: name, x0: x0, y0: y0, x1: x1, y1: y1, cx: (x0 + x1) / 2, cy: ly != null ? ly : (y0 + y1) / 2 }); }

  // ═════ 北：中央商务区 ═════
  region('cbd', '中央商务区', -31.5, RAIL + 4, 77.5, RING.n);
  [-60, -86].forEach(function (y) { hroad(y, -31.5, 77.5); });
  hroad(RAIL + 5, -31.5, 77.5);
  var TINTS = ['#86aecf', '#a6c8d8', '#7896b8', '#bdc9d3', '#93b9b3', '#cdb98f', '#9fb0c8'];
  var cbdX = [-31.5, -16, 14, 38, 63, 77.5], cbdY = [RAIL + 7, -86, -60, RR.n - 1.5];
  for (var i = 0; i < cbdX.length - 1; i++) for (var j = 0; j < cbdY.length - 1; j++) {
    var bx = cbdX[i] + 2.8, by = cbdY[j] + 2.8, bw = cbdX[i + 1] - cbdX[i] - 3.6, bd = cbdY[j + 1] - cbdY[j] - 3.6;
    if (bw < 6 || bd < 6) continue;
    if (i === 2 && j === 1) {   // 中央广场 + 电视塔
      G.push({ x: bx, y: by, w: bw, d: bd, kind: 'plaza' });
      bld({ name: '星河电视塔', style: 'tvtower', x: bx + bw / 2 - 2, y: by + bd / 2 - 2, w: 4, d: 4, h: 165 * 16 });
      prop({ kind: 'fountain', x: bx + bw / 2 - 1.2, y: by + bd - 5, w: 2.4, d: 2.4 });
      for (var t = 0; t < 8; t++) { tree(bx + 1.5 + t * (bw - 3) / 7, by + 1.2, 0.8, 'round'); tree(bx + 1.5 + t * (bw - 3) / 7, by + bd - 1.2, 0.8, 'round'); }
      continue;
    }
    // 一个街区 2~4 栋：裙楼 + 塔楼，高低错落
    var n = bw > 18 ? 3 : 2;
    for (var k = 0; k < n; k++) {
      var tw = (bw - (n - 1) * 2.5) / n, tx = bx + k * (tw + 2.5), td = Math.min(bd - 2, 8 + rnd() * 6), ty = by + (rnd() < 0.5 ? 0 : bd - td);
      var hh = 28 + rnd() * 50 + (i === 2 || i === 1 ? 18 : 0);
      bld({ name: pick(['星河', '环球', '国贸', '金融', '时代', '云端', '中心']) + pick(['大厦', '中心', '广场', '金融中心', '国际']) + (k ? ' ' + (k + 1) + ' 座' : ''), style: 'tower',
        x: tx, y: ty, w: tw, d: td, h: hh * 16, tint: pick(TINTS), top: pick(['flat', 'crown', 'step', 'spire', 'flat']), podium: rnd() < 0.6 });
    }
    for (var q = 0; q < 4; q++) tree(bx + rnd() * bw, by + rnd() * bd, 0.75, 'round');
  }

  // ═════ 东北：高铁新区 ═════
  region('hsr', '高铁新区', RING.e + 3, RAIL + 4, E.x1, RING.n, -90);
  bld({ name: '星河高铁站', style: 'hsr', x: 98, y: RAIL - 6.5, w: 44, d: 13, h: 18 * 16 });
  G.push({ x: 98, y: RAIL + 6.5, w: 44, d: 12, kind: 'plaza' });
  prop({ kind: 'bigsign', x: 120, y: RAIL + 7, text: '星河站', w: 12 });
  for (var t2 = 0; t2 < 10; t2++) { tree(99.5 + t2 * 4.6, RAIL + 17.5, 0.8, 'round'); }
  hroad(RAIL + 20, RING.e + 3, E.x1 - 2); vroad(96, RAIL + 20, RING.n); vroad(122, RAIL + 20, RING.n); vroad(148, RAIL + 20, RING.n); hroad(-64, RING.e + 3, E.x1 - 2);
  [[RING.e + 3.5, 96], [98.8, 122], [124.8, 148], [150.8, E.x1 - 2]].forEach(function (cx) {
    [[RAIL + 22.8, -64], [-61.2, RR.n - 1.5]].forEach(function (cy) {
      var bw2 = cx[1] - cx[0] - 1.6, bd2 = cy[1] - cy[0] - 1.6;
      if (bw2 < 6 || bd2 < 6) return;
      if (rnd() < 0.25) { G.push({ x: cx[0] + 0.8, y: cy[0] + 0.8, w: bw2, d: bd2, kind: 'lot' }); for (var c = 0; c < bw2 - 1.5; c += 1.8) if (rnd() < 0.7) prop({ kind: 'pcar', x: cx[0] + 1.4 + c, y: cy[0] + 1.6, color: pick(['#f6c344', '#e94b3c', '#ffffff', '#5b8fd6', '#4a4f57']) }); return; }
      var m = bw2 > 16 ? 2 : 1;
      for (var k2 = 0; k2 < m; k2++) {
        var ww = (bw2 - (m - 1) * 2) / m;
        bld({ name: pick(['高铁商务', '新区', '星河', '云廊']) + pick(['酒店', '写字楼', '大厦', '公寓']), style: rnd() < 0.5 ? 'office' : 'tower', tint: pick(TINTS), top: 'flat',
          x: cx[0] + 0.8 + k2 * (ww + 2), y: cy[0] + 0.8 + rnd() * 2, w: ww, d: Math.min(bd2 - 2, 9), h: (22 + rnd() * 40) * 16, color: pick(['#e9e4da', '#dfe3e6', '#ece2d2']) });
      }
      tree(cx[0] + 1, cy[1] - 1.2, 0.8); tree(cx[1] - 1.2, cy[1] - 1.2, 0.8);
    });
  });

  // ═════ 弯弯的小河：老城的运河（从森林公园的湖里流出来，弯着穿过老城汇进大江）+ 田园里的小溪 ═════
  var STREAMS = [
    { kind: 'canal', w: 2.4, pts: [[-76, -55], [-79, -47], [-87, -40], [-93, -31], [-96, -22], [-91, -13], [-97, -4], [-106, 5], [-104, 14], [-100, 22]] },
    { kind: 'stream', w: 1.6, pts: [[-62, 25], [-68, 33], [-63, 42], [-60, 50], [-70, 58], [-84, 63], [-100, 67], [-122, 69]] }];
  STREAMS.forEach(function (st) {
    var P = st.pts;
    for (var i = 0; i + 1 < P.length; i++) { var a = P[i], b = P[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); for (var u = 0; u <= L; u += 0.8) { var x = a[0] + (b[0] - a[0]) * u / L, y = a[1] + (b[1] - a[1]) * u / L, h = (st.w + 1.4) / 2; take(x - h, y - h, h * 2, h * 2); } }
  });
  // 运河两岸的柳树、河里的乌篷船、两座拱桥
  (function () { var P = STREAMS[0].pts; for (var i = 0; i + 1 < P.length; i++) { var a = P[i], b = P[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L; for (var u = 1.5; u < L; u += 3.4) { var x = a[0] + (b[0] - a[0]) * u / L, y = a[1] + (b[1] - a[1]) * u / L; tree(x + nx * 3.3, y + ny * 3.3, 0.8, 'willow'); tree(x - nx * 3.3, y - ny * 3.3, 0.8, 'willow'); }
      if (i % 2 === 1) prop({ kind: 'wboat', x: (a[0] + b[0]) / 2 + nx * 0.4, y: (a[1] + b[1]) / 2 + ny * 0.4, ang: Math.atan2(b[1] - a[1], b[0] - a[0]) });
      if (i === 5 || i === 7) prop({ kind: 'abridge', x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, ang: Math.atan2(b[1] - a[1], b[0] - a[0]), w: STREAMS[0].w }); } })();
  // ═════ 西北：森林公园 ═════
  region('forest', '森林公园', E.x0, RAIL + 4, RING.w, RING.n);
  HILLS.push({ cx: -98, cy: -80, r: 24, h: 34 }, { cx: -66, cy: -94, r: 15, h: 20 }, { cx: -112, cy: -48, r: 16, h: 22 }, { cx: -55, cy: -55, r: 10, h: 11 });
  LAKES.push({ cx: -76, cy: -62, rx: 12, ry: 7.5 });
  bld({ name: '揽月塔', style: 'pagoda', x: -100, y: -82, w: 4, d: 4, h: 30 * 16, z: hillH(-98, -80) - 0.5 });
  prop({ kind: 'pavilion', x: -64, y: -70.5, w: 2.4, d: 2.4 });
  for (var f = 0; f < 760; f++) { var fx = E.x0 + 2 + rnd() * (RING.w - E.x0 - 4), fy = RAIL + 6 + rnd() * (RING.n - RAIL - 8); tree(fx, fy, 0.8 + rnd() * 0.7, hillH(fx, fy) > 6 ? pick(['pine', 'pine', 'tall']) : pick(['round', 'tall', 'pine'])); }

  // ═════ 西：老城（江北）+ 田园（江南） ═════
  region('oldtown', '老城', E.x0, RING.n + 3, RING.w, RIVER[0], -5);
  region('farm', '田园', E.x0, RIVER[1], RING.w, RING.s, 48);
  G.push({ x: -84, y: -9, w: 10, d: 10, kind: 'plaza' }); take(-84, -9, 10, 10);
  bld({ name: '鼓楼', style: 'drumtower', x: -82, y: -7, w: 6, d: 6, h: 16 * 16 });
  G.push({ x: -79.4, y: RIVER[0], w: 2.8, d: RIVER[1] - RIVER[0], kind: 'bridge', arch: true }); take(-80, RIVER[0] - 2, 4, 1);
  G.push({ x: -79.4, y: -15 + 2, w: 2.8, d: RIVER[0] - (-15 + 2), kind: 'paver' }); take(-79.4, -13, 2.8, RIVER[0] + 13);
  for (var ox = E.x0 + 2; ox < RING.w - 9; ox += 9.4) for (var oy = RING.n + 4; oy < RIVER[0] - 9; oy += 9.4) {
    if (hit(ox, oy, 8.4, 8.4, 0.3)) continue;
    // 四合院：北房（正房）、南房、东西厢房围着一个小院子，院里一棵树
    G.push({ x: ox, y: oy, w: 8.4, d: 8.4, kind: 'paver', fill: '#cfc6b4' });
    var wallC = pick(['#d8d2c6', '#cfc8ba', '#e0d8c8']);
    bld({ name: '老城人家', style: 'oldhouse', x: ox + 0.4, y: oy + 0.4, w: 7.6, d: 2.4, h: 4.4 * 16, ridge: 'x', color: wallC });
    bld({ name: '老城人家', style: 'oldhouse', x: ox + 0.4, y: oy + 5.8, w: 7.6, d: 2.2, h: 3.8 * 16, ridge: 'x', color: wallC });
    bld({ name: '老城人家', style: 'oldhouse', x: ox + 0.4, y: oy + 3.2, w: 1.9, d: 2.2, h: 3.4 * 16, ridge: 'y', color: wallC });
    bld({ name: '老城人家', style: 'oldhouse', x: ox + 6.1, y: oy + 3.2, w: 1.9, d: 2.2, h: 3.4 * 16, ridge: 'y', color: wallC });
    prop({ kind: 'rtree', x: ox + 4.2, y: oy + 4.3, s: 0.8, sp: pick(['round', 'tall']), z: 0 });
    [[ox, oy, 8.4, 0.3], [ox, oy + 8.1, 3.6, 0.3], [ox + 4.8, oy + 8.1, 3.6, 0.3], [ox, oy + 0.3, 0.3, 7.8], [ox + 8.1, oy + 0.3, 0.3, 7.8]].forEach(function (w) { prop({ kind: 'cwall', x: w[0], y: w[1], w: w[2], d: w[3] }); });
    if (rnd() < 0.3) prop({ kind: 'lantern', x: ox + 4.2, y: oy + 8.3 });
  }
  // 田园：一块块不同的田 + 农家小院 + 大棚
  LAKES.push({ cx: -60, cy: 50, rx: 4, ry: 3 });
  var CROPS = [['rape', '#f2d340'], ['rice', '#9ccc5c'], ['flower', '#eaa8bd'], ['wheat', '#dcbc62'], ['veg', '#6ea852'], ['soil', '#a7845a'], ['tea', '#5a9a4e'], ['cotton', '#f1eee4'], ['lavender', '#9d95d6']];
  for (var fx2 = E.x0 + 2; fx2 < RING.w - 6; fx2 += 9) for (var fy2 = RIVER[1] + 3; fy2 < RING.s - 4; fy2 += 7) {
    if (hit(fx2, fy2, 8.4, 6.4, 0.2) || inLake(fx2 + 4.2, fy2 + 3.2, 5)) continue;
    if (rnd() < 0.62) { for (var qx = 0; qx < 2; qx++) for (var qy = 0; qy < 2; qy++) { var c4 = CROPS[Math.floor(rnd() * CROPS.length)]; FIELDS.push({ x: fx2 + qx * 4.25, y: fy2 + qy * 3.25, w: 4.1, d: 3.1, crop: c4[0], color: c4[1], dir: rnd() < 0.5 ? 'x' : 'y' }); } take(fx2, fy2, 8.4, 6.4); continue; }
    var r0 = rnd();
    if (r0 < 0.12) {   // 农家小院
      bld({ name: '农家', style: 'farmhouse', x: fx2 + 1, y: fy2 + 1, w: 4.4, d: 3.2, h: 6.4 * 16, color: '#f1ede4', roof: pick(['#b0503d', '#4f6f9a', '#7a4a3a']) });
      tree(fx2 + 6.4, fy2 + 1.5, 0.9, 'round'); tree(fx2 + 7.2, fy2 + 4.5, 0.8, 'round');
    } else if (r0 < 0.24) {
      for (var gh = 0; gh < 3; gh++) bld({ name: '蔬菜大棚', style: 'greenhouse', x: fx2 + 0.3, y: fy2 + 0.3 + gh * 2.1, w: 7.8, d: 1.8, h: 2.6 * 16 });
    } else { var c2 = CROPS[Math.floor(rnd() * CROPS.length)]; FIELDS.push({ x: fx2, y: fy2, w: 8.4, d: 6.4, crop: c2[0], color: c2[1], dir: rnd() < 0.5 ? 'x' : 'y' }); take(fx2, fy2, 8.4, 6.4); }
  }
  for (var tl = E.x0 + 3; tl < RING.w - 2; tl += 3.2) tree(tl, RIVER[1] + 1.4, 0.75, 'tall');   // 江边一排柳树一样的树

  // ═════ 东：港口 ═════
  region('port', '港口', RING.e + 3, RING.n + 3, SEA, RING.s, 0);
  G.push({ x: RING.e + 3, y: RING.n + 3, w: SEA - RING.e - 3, d: RIVER[0] - RING.n - 3.4, kind: 'apron' });
  for (var cy3 = -28; cy3 < 14; cy3 += 3.2) for (var cx3 = 99; cx3 < 142; cx3 += 4.6) if (rnd() < 0.85 && !hit(cx3, cy3, 4, 2.4)) prop({ kind: 'containers', x: cx3, y: cy3, w: 4, d: 2.4, n: 1 + Math.floor(rnd() * 4), seed: cx3 * 7 + cy3 });
  [-25, -14, -3, 8].forEach(function (y) { prop({ kind: 'crane', x: SEA - 3.6, y: y, w: 3, d: 4.4 }); });
  for (var wh = 0; wh < 4; wh++) bld({ name: '港务仓库 ' + (wh + 1) + ' 号', style: 'warehouse', x: 87, y: -29 + wh * 11, w: 9, d: 8, h: 9 * 16, color: pick(['#c9d2d6', '#d8cfc0', '#b8c6cc']) });
  prop({ kind: 'ship', x: SEA + 4, y: -18, len: 36, dir: 'y', color: '#2c4a6e', cargo: true, dock: true });
  prop({ kind: 'ship', x: SEA + 4, y: 6, len: 26, dir: 'y', color: '#8a2f2f', cargo: true, dock: true });
  // 江南岸：渔港、海鲜市场、灯塔
  G.push({ x: RING.e + 3, y: RIVER[1], w: SEA - RING.e - 3, d: 6, kind: 'deck' });
  for (var fb = 0; fb < 6; fb++) prop({ kind: 'boat', x: 88 + fb * 7, y: RIVER[1] - 0.8 - (fb % 2) * 1.6, color: pick(['#e8e4da', '#3f7fb5', '#d9534f']) });
  bld({ name: '海鲜市场', style: 'warehouse', x: 88, y: 33, w: 16, d: 8, h: 7 * 16, color: '#e5dccb' });
  bld({ name: '港务大楼', style: 'office', x: 108, y: 33, w: 10, d: 8, h: 26 * 16, color: '#e6e9ec', tint: '#86aecf' });
  bld({ name: '灯塔', style: 'lighthouse', x: SEA - 4, y: 64, w: 2.4, d: 2.4, h: 26 * 16 });
  G.push({ x: SEA - 9, y: 62, w: 9, d: 5, kind: 'apron' });
  for (var pt = 0; pt < 10; pt++) tree(86 + pt * 4, 46, 0.8, 'palm');
  hroad(48, RING.e + 3, SEA - 2);

  // ═════ 西南：机场 ═════
  region('airport', '机场', E.x0, RING.s + 3, RING.w, E.y1, 120);
  var AP = { runway: { x0: -119, x1: -40, y: 140, d: 4 }, taxiY: 132.6, apron: { x: -106, y: 108, w: 56, d: 20 }, gates: [] };
  G.push({ x: AP.runway.x0, y: AP.runway.y, w: AP.runway.x1 - AP.runway.x0, d: AP.runway.d, kind: 'runway' });
  G.push({ x: -114, y: AP.taxiY, w: 70, d: 1.6, kind: 'taxi' });
  [-113, -47, -80].forEach(function (x) { G.push({ x: x, y: AP.taxiY, w: 1.6, d: AP.runway.y - AP.taxiY, kind: 'taxi' }); });
  G.push({ x: -80, y: 128, w: 1.6, d: AP.taxiY - 128, kind: 'taxi' });
  G.push({ x: AP.apron.x, y: AP.apron.y, w: AP.apron.w, d: AP.apron.d, kind: 'apron' });
  take(E.x0, 106, RING.w - E.x0, 60);
  bld({ name: '星河国际机场 航站楼', style: 'terminal', x: -102, y: 96, w: 48, d: 10, h: 14 * 16 });
  bld({ name: '塔台', style: 'ctower', x: -114, y: 98, w: 4, d: 4, h: 34 * 16 });
  prop({ kind: 'bigsign', x: -78, y: 94.6, text: '星河国际机场', w: 18 });
  for (var g2 = 0; g2 < 5; g2++) { var gx2 = -97 + g2 * 9.5; AP.gates.push({ x: gx2, y: 115 }); prop({ kind: 'jetbridge', x: gx2, y: 106 }); prop({ kind: 'plane', x: gx2, y: 115, ang: Math.PI / 2, livery: g2 }); }
  G.push({ x: -100, y: 80, w: 44, d: 12, kind: 'lot' });
  for (var pc = 0; pc < 22; pc++) if (rnd() < 0.7) prop({ kind: 'pcar', x: -99 + pc * 2, y: 81.5 + (pc % 2) * 6.5, color: pick(['#f6c344', '#e94b3c', '#ffffff', '#5b8fd6', '#4a4f57', '#8fc477']) });
  vroad(-78, RING.s + 3, 80); hroad(93, -104, -52);
  for (var at = E.x0 + 3; at < RING.w - 2; at += 4) { tree(at, RING.s + 4.6, 0.8, 'tall'); }

  // ═════ 南：大学城 ═════
  region('campus', '大学城', RING.w + 3, RING.s + 3, RING.e, E.y1, 112);
  G.push({ x: 21, y: RR.s + 2, w: 4, d: 34, kind: 'paver', fill: '#d9cfbd' }); take(21, RR.s + 2, 4, 34);
  prop({ kind: 'gate', x: 23, y: RR.s + 3, text: '星河大学' });
  bld({ name: '星河大学 主楼', style: 'campus', x: 13, y: 112, w: 20, d: 9, h: 22 * 16, clock: true });
  bld({ name: '图书馆', style: 'library', x: 30, y: 84, w: 12, d: 10, h: 18 * 16 });
  bld({ name: '教学楼 A', style: 'campus', x: 2, y: 84, w: 14, d: 6, h: 16 * 16 });
  bld({ name: '教学楼 B', style: 'campus', x: 2, y: 96, w: 14, d: 6, h: 16 * 16 });
  bld({ name: '实验楼', style: 'campus', x: 30, y: 98, w: 12, d: 6, h: 18 * 16 });
  for (var dm = 0; dm < 5; dm++) bld({ name: '学生宿舍 ' + (dm + 1) + ' 号楼', style: 'midrise', x: 67.5, y: 81 + dm * 12, w: 7.5, d: 4.2, h: 20 * 16, color: pick(['#efd9c4', '#e4ddcf', '#dce4e8']) });
  for (var dn = 0; dn < 3; dn++) bld({ name: '研究生公寓 ' + (dn + 1) + ' 号楼', style: 'midrise', x: 46, y: 81.5 + dn * 11, w: 12, d: 4.2, h: 24 * 16, color: pick(['#efd9c4', '#e4ddcf', '#dce4e8']) });
  G.push({ x: 35, y: 124, w: 25, d: 16, kind: 'track' }); take(35, 124, 25, 16);
  bld({ name: '体育馆', style: 'office', x: 38, y: 146, w: 18, d: 10, h: 12 * 16, color: '#e7ecef', tint: '#9fb6c8' });
  LAKES.push({ cx: 0, cy: 135, rx: 11, ry: 7 });
  prop({ kind: 'pavilion', x: -2, y: 126, w: 2.2, d: 2.2 });
  for (var cy4 = RING.s + 6; cy4 < 120; cy4 += 3.4) { tree(19.6, cy4, 0.85, 'round'); tree(26.4, cy4, 0.85, 'round'); }
  for (var ct = 0; ct < 140; ct++) tree(RING.w + 4 + rnd() * (RING.e - RING.w - 8), RING.s + 5 + rnd() * (E.y1 - RING.s - 8), 0.8 + rnd() * 0.4);

  // ═════ 东南：海滨 ═════
  region('beach', '海滨', RING.e + 3, RING.s + 3, SEA, E.y1, 118);
  // 圆形海湾：一圈沙滩、沙滩上的遮阳伞和椰子树、伸进海湾的防波堤，海湾口连着外海
  var BAY = { cx: 128, cy: 118, rx: 24, ry: 24, sea: true };
  LAKES.push(BAY);
  for (var ba = 0; ba < 40; ba++) { var aa = ba / 40 * Math.PI * 2; if (Math.cos(aa) > 0.75) continue; var rr = BAY.rx + 3.6; tree(BAY.cx + Math.cos(aa) * rr, BAY.cy + Math.sin(aa) * rr, 0.95, 'palm'); if (ba % 2) prop({ kind: 'umbrella', x: BAY.cx + Math.cos(aa) * (BAY.rx + 1.4), y: BAY.cy + Math.sin(aa) * (BAY.rx + 1.4), w: 0.4, d: 0.4, color: pick(['#e74c3c', '#f1c40f', '#3498db', '#ffffff', '#e67e22']) }); }
  for (var bw3 = 0; bw3 < 10; bw3++) G.push({ x: BAY.cx + 15 - bw3 * 1.5, y: BAY.cy + 18.5 - bw3 * 1.5, w: 2.4, d: 2.4, kind: 'deck' });   // 防波堤
  bld({ name: '海景酒店', style: 'tower', x: 88, y: 150, w: 14, d: 8, h: 40 * 16, tint: '#a6c8d8', top: 'crown' });
  var VC = ['#f4e8d6', '#e9f0f2', '#f6dcd0', '#e4efe2', '#f3ecd2'];
  for (var vx = RING.e + 5; vx < 104; vx += 9) for (var vy = RING.s + 6; vy < E.y1 - 8; vy += 10) {
    if (hit(vx, vy, 7, 6, 0.3) || inLake(vx + 3, vy + 3, 6)) continue;
    bld({ name: '海景别墅', style: 'villa', x: vx, y: vy, w: 6, d: 5, h: (7 + rnd() * 3) * 16, color: pick(VC), roof: pick(['#c9643f', '#3f6f9a', '#e9e4da', '#7a8f6a']) });
    G.push({ x: vx + 0.6, y: vy + 5.4, w: 2.6, d: 1.4, kind: 'pool' });
    tree(vx + 7, vy + 1, 0.8, 'palm');
  }

  // 高铁两头也种树、田园和森林之间不留空
  for (var e2 = 0; e2 < 260; e2++) { var ex = RING.e + 4 + rnd() * (E.x1 - RING.e - 6), ey = RAIL + 22 + rnd() * (RING.n - RAIL - 24); tree(ex, ey, 0.8 + rnd() * 0.4); }

  // ── 补满：每个地区剩下的空地按地区的样子铺满，整片连着（像视频里那颗星球一样，几乎看不到大块空地）──
  var HC = ['#f4efe6', '#e9edf2', '#f2e6dc', '#e6efe6', '#efe9f4', '#f6f1e2', '#e4e8ee'], RF = ['#c9643f', '#4f6f9a', '#8a9096', '#6e8f5a', '#b5544a', '#5f7fa8', '#d9d2c4'];
  var SHOPN = ['便利店', '咖啡', '面包房', '花店', '书店', '药房', '烧烤', '奶茶', '水果店', '面馆', '五金', '理发'], SHOPTOWN = ['cbd', 'hsr', 'port', 'beach', 'campus'];
  function roadSouth(x, y, w) { return R.some(function (r) { return r.lane === 'x' && r.x < x + w && r.x + r.w > x && r.y > y && r.y < y + 5.5; }); }
  function fill(rg, theme, skip) {
    var st = { house: [3.8, 3.4, 1.5], apt: [7.5, 4.4, 2.4], office: [9, 7.5, 2.8], villa: [6.2, 5.2, 2.2], campus: [10, 6, 3.2], ware: [9, 7, 2.2], field: [5.6, 4.2, 0.6] }[theme];
    for (var y = rg.y0 + 1.4; y + st[1] < rg.y1 - 0.8; y += st[1] + st[2]) for (var x = rg.x0 + 1.4; x + st[0] < rg.x1 - 0.8; x += st[0] + st[2]) {
      var w = theme === 'field' ? st[0] : st[0] * (0.82 + rnd() * 0.18), d = theme === 'field' ? st[1] : st[1] * (0.82 + rnd() * 0.18);
      if (hit(x, y, w, d, theme === 'field' ? 0.1 : 0.5) || inLake(x + w / 2, y + d / 2, Math.max(w, d) / 2 + 2) || hillH(x + w / 2, y + d / 2) > 0.3) continue;
      if (rnd() < (skip || 0.1)) { tree(x + w / 2, y + d / 2, 0.9); continue; }
      if (theme === 'field') { var c3 = CROPS[Math.floor(rnd() * CROPS.length)]; FIELDS.push({ x: x, y: y, w: w, d: d, crop: c3[0], color: c3[1], dir: rnd() < 0.5 ? 'x' : 'y' }); take(x, y, w, d); continue; }
      if (theme === 'house') { bld({ name: '住家', style: 'farmhouse', x: x, y: y, w: w, d: d, h: (5.6 + rnd() * 2.4) * 16, color: pick(HC), roof: pick(RF) }); if (rnd() < 0.45) tree(x + w + 0.75, y + d * 0.5, 0.7, 'round'); }
      else if (theme === 'apt') bld({ name: pick(['新城', '和园', '星湾', '绿洲', '晴川']) + '小区', style: 'midrise', x: x, y: y, w: w, d: d, h: (12 + rnd() * 14) * 16, color: pick(HC), shop: SHOPTOWN.indexOf(rg.id) >= 0 && rnd() < 0.85 && roadSouth(x, y + d, w) ? pick(SHOPN) : undefined });
      else if (theme === 'office') bld({ name: pick(['星河', '云廊', '时代']) + '写字楼', style: rnd() < 0.5 ? 'office' : 'tower', tint: pick(TINTS), top: 'flat', x: x, y: y, w: w, d: d, h: (16 + rnd() * 24) * 16, color: pick(HC) });
      else if (theme === 'villa') { bld({ name: '海景别墅', style: 'villa', x: x, y: y, w: w, d: d, h: (6.5 + rnd() * 3) * 16, color: pick(HC), roof: pick(RF) }); if (rnd() < 0.6) tree(x + w + 0.9, y + 0.9, 0.8, 'palm'); }
      else if (theme === 'campus') bld({ name: rnd() < 0.5 ? '教学楼' : '学生公寓', style: rnd() < 0.55 ? 'campus' : 'midrise', x: x, y: y, w: w, d: d, h: (12 + rnd() * 8) * 16, color: pick(HC) });
      else if (theme === 'ware') bld({ name: '仓库', style: 'warehouse', x: x, y: y, w: w, d: d, h: (7 + rnd() * 3) * 16, color: pick(['#c9d2d6', '#d8cfc0', '#b8c6cc']) });
    }
  }
  REG.forEach(function (rg) {
    if (rg.id === 'cbd') { fill(rg, 'office', 0.2); fill(rg, 'apt', 0.5); }
    else if (rg.id === 'hsr') { fill(rg, 'apt', 0.15); fill(rg, 'house', 0.25); }
    else if (rg.id === 'oldtown') fill(rg, 'house', 1);
    else if (rg.id === 'farm') { fill(rg, 'field', 0.04); fill(rg, 'house', 0.6); }
    else if (rg.id === 'port') { fill(rg, 'ware', 0.2); fill(rg, 'house', 0.3); }
    else if (rg.id === 'campus') { fill(rg, 'campus', 0.35); fill(rg, 'house', 0.4); }
    else if (rg.id === 'beach') { fill(rg, 'villa', 0.15); }
    else if (rg.id === 'airport') { for (var k3 = 0; k3 < 220; k3++) tree(rg.x0 + 2 + rnd() * (rg.x1 - rg.x0 - 4), rg.y0 + 2 + rnd() * (rg.y1 - rg.y0 - 4), 0.9); }
  });
  // 空草地上一丛丛深绿的小树（视频里草地上到处是这种）
  REG.forEach(function (rg) { if (!rg.x1) return; for (var by2 = rg.y0 + 1; by2 < rg.y1 - 1; by2 += 3.1) for (var bx2 = rg.x0 + 1; bx2 < rg.x1 - 1; bx2 += 3.1) { if (rnd() > (rg.id === 'forest' ? 0.5 : rg.id === 'farm' ? 0.12 : 0.36)) continue; var jx = bx2 + rnd() * 2, jy = by2 + rnd() * 2; if (hit(jx - 0.6, jy - 0.6, 1.2, 1.2)) continue; tree(jx, jy, 0.55 + rnd() * 0.45, 'bush'); } });

  // ── 人行道：每条路两边，路口处断开 ──
  var walks = [];
  R.forEach(function (r) {
    var along = r.lane === 'x';
    [along ? [r.x, r.y - 0.8, r.w, 0.8] : [r.x - 0.8, r.y, 0.8, r.d], along ? [r.x, r.y + r.d, r.w, 0.8] : [r.x + r.w, r.y, 0.8, r.d]].forEach(function (w) {
      var parts = [w];
      R.forEach(function (c) {
        if (c === r || c.lane === r.lane) return;
        var next = [];
        parts.forEach(function (p) {
          if (!(c.x < p[0] + p[2] && c.x + c.w > p[0] && c.y < p[1] + p[3] && c.y + c.d > p[1])) { next.push(p); return; }
          if (along) { if (c.x - 0.8 > p[0]) next.push([p[0], p[1], c.x - 0.8 - p[0], p[3]]); if (c.x + c.w + 0.8 < p[0] + p[2]) next.push([c.x + c.w + 0.8, p[1], p[0] + p[2] - c.x - c.w - 0.8, p[3]]); }
          else { if (c.y - 0.8 > p[1]) next.push([p[0], p[1], p[2], c.y - 0.8 - p[1]]); if (c.y + c.d + 0.8 < p[1] + p[3]) next.push([p[0], c.y + c.d + 0.8, p[2], p[1] + p[3] - c.y - c.d - 0.8]); }
        });
        parts = next;
      });
      parts.forEach(function (p) { if (p[2] > 0.5 && p[3] > 0.5) walks.push({ x: p[0], y: p[1], w: p[2], d: p[3], kind: 'walk' }); });
    });
  });

  // ── 交通：地铁环线（高架）、高铁、机场、船、环路上的车 ──
  var M = { path: [[RR.w, RR.n], [RR.e, RR.n], [RR.e, RR.s], [RR.w, RR.s]], h: 0, ground: true, river: RIVER, stations: RSTA, _old: [
    { x: 23, y: -33, name: '中央商务区' }, { x: 79, y: -12, name: '高铁新区' }, { x: 79, y: 46, name: '港口' },
    { x: 46, y: 73, name: '大学城' }, { x: -33, y: 64, name: '机场' }, { x: -33, y: 2, name: '老城' }, { x: -33, y: -28, name: '森林公园' }] };
  WD.transit = {
    metro: M,
    rail: { y: RAIL, x0: E.x0 - 10, x1: E.x1 + 10, h: 9, station: { x0: 98, x1: 142 } },
    airport: AP,
    ships: [{ loop: [[160, -26], [166, 40], [162, 150], [156, 60]], len: 30, color: '#3a5f7e', cargo: true, speed: 2.2 }, { loop: [[163, 128], [138, 124], [122, 110], [140, 102], [162, 104]], len: 16, color: '#ffffff', cargo: false, speed: 3.2 }],
    ring: [[RING.w + 0.75, RING.n + 0.75], [RING.e + 2.25, RING.n + 0.75], [RING.e + 2.25, RING.s + 2.25], [RING.w + 0.75, RING.s + 2.25]]
  };
  WD.extent = E; WD.sea = SEA;
  WD.regions = REG.concat([{ id: 'home', name: '河畔街区', cx: 23, cy: 20 }]);
  WD.regionGround = walks.concat(G.filter(function (g) { return g.kind !== 'bridge'; }), R, G.filter(function (g) { return g.kind === 'bridge'; }));
  WD.streams = STREAMS;
  WD.regionBuildings = B; WD.regionProps = P; WD.hills = HILLS; WD.lakes = LAKES; WD.fields = FIELDS;
})();
