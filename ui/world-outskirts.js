/* 街区外面那一圈城区（2026-10-31）：在 world-data.js 之后运行，给 window.__WORLD 补上「城外」。
   · 路网：原来的两条东西向大马路、江、南北向的路一直延伸出去，再加几条新的大路，把城外切成一个个街区；
     南北向的新路过江的地方架桥
   · 每个街区都有用处，不留空地：住宅小区（楼 + 中间的小花园）、商业街（一排带招牌雨棚的店 + 后面的住宅）、
     街心公园（十字小路、喷泉 / 凉亭、长椅、路灯、花坛、树）、球场、停车场
   · 楼用 style:'midrise'（world-art.js 里画：一格格的窗、阳台、单元门、屋顶设备），店用原来的商铺画法
   · 原来那块地图的坐标、地点、她走的路一概不动；城外的楼只能点开看名字，不能进 */
(function () {
  'use strict';
  var WD = window.__WORLD;
  if (!WD) return;
  var W = WD.W, H = WD.H, M = 30;
  var X0 = -M, X1 = W + M, Y0 = -M, Y1 = H + M;
  var RIVER = [21, 25];
  WD.outer = { x0: X0, y0: Y0, x1: X1, y1: Y1 };
  // 城外的楼和街景单独放：house.js 把它们一次性画成两张图（地图后面一张、前面一张），拖动时不用重画几万个元素
  WD.farBuildings = []; WD.farProps = [];
  var walks = [], roads = [], waters = [], bridges = [];
  var seed = 11;
  function rnd() { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; }
  function pick(a) { return a[Math.floor(rnd() * a.length)]; }
  var inMap = function (x, y, w, d) { return x < W && x + w > 0 && y < H && y + d > 0; };

  // ── 路网 ──
  // 东西向：y=11、y=31 是原来的（只在地图外补出去），y=-15、y=55 是新的（整条）
  var XL = [{ y: -15, full: true }, { y: 11 }, { y: 31 }, { y: 55, full: true }];
  // 南北向：x=14、x=38 往北往南接出去；x=-16、x=63 是新的（整条，过江架桥）
  var YL = [{ x: -16, full: true }, { x: 14 }, { x: 38 }, { x: 63, full: true }];
  function seg(list, a, b, f) { if (b - a > 0.2) list.push(f(a, b)); }
  XL.forEach(function (l) {
    var spans = l.full ? [[X0, X1]] : [[X0, 0], [W, X1]];
    spans.forEach(function (s) {
      seg(roads, s[0], s[1], function (a, b) { return { x: a, y: l.y, w: b - a, d: 2, kind: 'road', lane: 'x' }; });
      seg(walks, s[0], s[1], function (a, b) { return { x: a, y: l.y - 0.8, w: b - a, d: 0.8, kind: 'walk' }; });
      seg(walks, s[0], s[1], function (a, b) { return { x: a, y: l.y + 2, w: b - a, d: 0.8, kind: 'walk' }; });
    });
  });
  YL.forEach(function (l) {
    var spans = l.full ? [[Y0, RIVER[0]], [RIVER[1], Y1]] : [[Y0, 0], [H, Y1]];
    spans.forEach(function (s) {
      seg(roads, s[0], s[1], function (a, b) { return { x: l.x, y: a, w: 2, d: b - a, kind: 'road', lane: 'y' }; });
      seg(walks, s[0], s[1], function (a, b) { return { x: l.x - 0.8, y: a, w: 0.8, d: b - a, kind: 'walk' }; });
      seg(walks, s[0], s[1], function (a, b) { return { x: l.x + 2, y: a, w: 0.8, d: b - a, kind: 'walk' }; });
    });
    if (l.full) bridges.push({ x: l.x - 0.4, y: RIVER[0], w: 2.8, d: RIVER[1] - RIVER[0], kind: 'bridge' });
  });
  [[X0, 0], [W, X1]].forEach(function (s) { waters.push({ x: s[0], y: RIVER[0], w: s[1] - s[0], d: RIVER[1] - RIVER[0], kind: 'water' }); });
  // 江边：岸上一条木栈道
  var decks = [[X0, 0], [W, X1]].map(function (s) { return { x: s[0], y: RIVER[0] - 1.2, w: s[1] - s[0], d: 1.2, kind: 'deck' }; });
  WD.outerGround = [].concat(walks, roads, waters, bridges, decks);   // 人行道先画，马路盖在路口上

  // ── 街区：路网之间的空地 ──
  var xs = [X0], ys = [Y0];
  YL.forEach(function (l) { xs.push(l.x - 0.8, l.x + 2.8); });
  XL.forEach(function (l) { ys.push(l.y - 0.8, l.y + 2.8); });
  ys.push(RIVER[0] - 1.2, RIVER[1]);
  xs.push(X1); ys.push(Y1);
  xs.sort(function (a, b) { return a - b; }); ys.sort(function (a, b) { return a - b; });
  var blocks = [];
  for (var i = 0; i < xs.length - 1; i++) {
    for (var j = 0; j < ys.length - 1; j++) {
      var bx = xs[i], by = ys[j], bw = xs[i + 1] - bx, bd = ys[j + 1] - by;
      if (bw < 3 || bd < 3) continue;   // 路和路之间、江本身
      if (by >= RIVER[0] - 1.2 && by < RIVER[1]) continue;
      // 和原地图重叠的：只留地图外面那一截
      if (inMap(bx, by, bw, bd)) {
        var parts = [];
        if (by < 0) parts.push([bx, by, bw, Math.min(bd, -by)]);
        if (by + bd > H) parts.push([bx, Math.max(by, H), bw, by + bd - Math.max(by, H)]);
        if (bx < 0) parts.push([bx, Math.max(by, 0), Math.min(bw, -bx), Math.min(by + bd, H) - Math.max(by, 0)]);
        if (bx + bw > W) parts.push([Math.max(bx, W), Math.max(by, 0), bx + bw - Math.max(bx, W), Math.min(by + bd, H) - Math.max(by, 0)]);
        parts.forEach(function (p) { if (p[2] >= 3 && p[3] >= 3) blocks.push({ x: p[0], y: p[1], w: p[2], d: p[3] }); });
      } else blocks.push({ x: bx, y: by, w: bw, d: bd });
    }
  }

  // ── 往街区里放东西 ──
  var taken = [];
  function free(x, y, w, d, pad) { pad = pad || 0; return !taken.some(function (t) { return x - pad < t[2] && x + w + pad > t[0] && y - pad < t[3] && y + d + pad > t[1]; }); }
  function take(x, y, w, d) { taken.push([x, y, x + w, y + d]); }
  function prop(p) { WD.farProps.push(Object.assign({ far: true }, p)); }
  function tree(x, y, s) { if (free(x - 0.4, y - 0.4, 0.8, 0.8)) { prop({ kind: 'tree', x: x, y: y, s: s || 0.9 + rnd() * 0.4 }); take(x - 0.4, y - 0.4, 0.8, 0.8); } }
  var COLORS = ['#efe4d6', '#e3d9cc', '#d9dee4', '#f1e6dc', '#e6e0f0', '#dfe8df', '#f3e2d6', '#e8e4dc', '#f4ece0', '#dde4ea'];
  var TRIMS = ['#fbf8f2', '#ffffff', '#f3efe8'];
  var nApt = 0, nShop = 0;
  var SHOPS = [['五金店', '#5b6b7a'], ['小吃店', '#c0392b'], ['花店', '#d6457a'], ['文具店', '#2f6fd6'], ['水果店', '#e67e22'], ['眼镜店', '#34495e'],
    ['蛋糕房', '#e98aa6'], ['茶叶铺', '#3d7a4f'], ['理发店', '#8e44ad'], ['宠物店', '#d68a2a'], ['包子铺', '#b5651d'], ['数码店', '#2c7fb8'],
    ['干洗店', '#4a90a4'], ['书报亭', '#7a5c40'], ['奶茶铺', '#c86b98'], ['烧烤', '#a33a2a'], ['药店', '#2e8b57'], ['麻辣烫', '#d35400']];
  function apt(x, y, w, d) {
    nApt++;
    WD.farBuildings.push({ id: 'far' + nApt, name: pick(['江北', '城东', '城西', '南湖', '新村', '和平']) + '小区 · ' + (nApt % 12 + 1) + ' 号楼', style: 'midrise', enter: false,
      x: r1(x), y: r1(y), w: r1(w), d: r1(d), h: Math.round(130 + rnd() * 140), color: pick(COLORS), mat: 'tile', trim: pick(TRIMS), front: 'y', unit: (nApt % 6 + 1) + ' 单元',
      roof: pick([
        [['hut', 0.4, 0.4], ['tank', w - 1.4, d - 1.6], ['ac', 2.0, 0.5]],
        [['solar', 0.5, 0.45], ['solar', 1.7, 0.45], ['tank', w - 1.3, 1.0], ['laundry', 0.8, d - 1.6]],
        [['skylight', 1.0, 1.0], ['ac', w - 1.2, 0.5], ['vent', w - 1.6, d - 1.2]],
        [['garden', 0.6, 0.6], ['hut', w - 1.6, d - 1.6]],
        [['ac', 0.5, 0.6], ['ac', 0.5, 1.4], ['tank', w - 1.4, d - 1.6], ['vent', 2.4, d - 1.0]]
      ]) });
    take(x - 0.3, y - 0.3, w + 0.6, d + 0.9);
  }
  function shop(x, y, w, d) {
    var s = SHOPS[nShop++ % SHOPS.length];
    WD.farBuildings.push({ id: 'fshop' + nShop, name: s[0], style: 'shop', enter: false, x: r1(x), y: r1(y), w: r1(w), d: r1(d), h: Math.round(90 + rnd() * 26),
      color: pick(COLORS), mat: pick(['plaster', 'tile']), trim: '#ffffff', base: s[1], front: 'y', sign: s[0], signColor: s[1], awning: rnd() < 0.7 ? s[1] : undefined });
    take(x - 0.2, y - 0.2, w + 0.4, d + 0.6);
  }
  function r1(v) { return Math.round(v * 10) / 10; }

  function residential(b) {
    // 两排楼，中间是小花园：铺砖小路、长椅、花坛、路灯
    var rowD = 3.8, gapY = Math.max(2.6, b.d - 2 * rowD - 1.6);
    [b.y + 0.6, b.y + 0.6 + rowD + gapY].forEach(function (ry, k) {
      if (ry + rowD > b.y + b.d - 0.4) return;
      for (var x = b.x + 0.6; x + 4 < b.x + b.w - 0.4;) {
        var w = Math.min(4.2 + rnd() * 1.6, b.x + b.w - 0.5 - x);
        if (w >= 3.6) apt(x, ry + (k ? 0 : rnd() * 0.3), w, rowD - 0.2);
        x += w + 1.3 + rnd() * 0.6;
      }
    });
    var cy = b.y + 0.6 + rowD + 0.6, ch = gapY - 1.2;
    if (ch > 1) {
      WD.outerGround.push({ x: b.x + 0.6, y: cy + ch / 2 - 0.4, w: b.w - 1.2, d: 0.8, kind: 'paver', fill: '#ddd4c4' });
      take(b.x + 0.6, cy + ch / 2 - 0.4, b.w - 1.2, 0.8);
      for (var x2 = b.x + 1.4; x2 < b.x + b.w - 1.5; x2 += 3.2) {
        if (rnd() < 0.5) { prop({ kind: 'bench', x: x2, y: cy + ch / 2 - 1.0, w: 1.2, d: 0.42 }); take(x2, cy + ch / 2 - 1.0, 1.2, 0.5); }
        else if (rnd() < 0.6) { prop({ kind: 'flowerbed', x: x2, y: cy + ch / 2 + 0.6, w: 1.8, d: 0.9 }); take(x2, cy + ch / 2 + 0.6, 1.8, 0.9); }
        prop({ kind: 'lamp', x: x2 + 1.6, y: cy + ch / 2 + 0.5 });
      }
    }
    fillTrees(b);
  }
  function shopping(b) {
    // 靠下那条边（面朝 +y 的马路）一排店，后面一排住宅
    var sd = 3.2;
    for (var x = b.x + 0.4; x + 3 < b.x + b.w - 0.3;) {
      var w = Math.min(3.2 + rnd() * 1.4, b.x + b.w - 0.3 - x);
      if (w >= 3) shop(x, b.y + b.d - sd - 0.5, w, sd);
      x += w + 0.25;
    }
    for (var x3 = b.x + 1.2; x3 < b.x + b.w - 1; x3 += 2.6) {
      var p = pick(['umbrella', 'bikes', 'vending', 'planter', 'bins']);
      prop(p === 'bikes' ? { kind: 'bikes', x: x3, y: b.y + b.d - 0.4, w: 0.5, d: 1.4 } : p === 'umbrella' ? { kind: 'umbrella', x: x3, y: b.y + b.d - 0.35, w: 0.4, d: 0.4, color: pick(['#c0392b', '#2f6fd6', '#e67e22']) } : { kind: p, x: x3, y: b.y + b.d - 0.4, w: 0.42, d: 0.5 });
    }
    var room = b.d - sd - 1.6;
    if (room >= 4) residential({ x: b.x, y: b.y, w: b.w, d: room });
    else fillTrees(b);
  }
  function park(b) {
    WD.outerGround.push({ x: b.x + 0.3, y: b.y + 0.3, w: b.w - 0.6, d: b.d - 0.6, kind: 'grass' });
    var cx = b.x + b.w / 2, cy = b.y + b.d / 2;
    WD.outerGround.push({ x: b.x + 0.5, y: cy - 0.45, w: b.w - 1, d: 0.9, kind: 'path' }, { x: cx - 0.45, y: b.y + 0.5, w: 0.9, d: b.d - 1, kind: 'path' });
    take(b.x + 0.5, cy - 0.45, b.w - 1, 0.9); take(cx - 0.45, b.y + 0.5, 0.9, b.d - 1);
    if (rnd() < 0.5) { prop({ kind: 'fountain', x: cx - 0.8, y: cy - 0.8, w: 1.6, d: 1.6 }); take(cx - 1.3, cy - 1.3, 2.6, 2.6); }
    else { WD.ponds.push({ cx: cx + b.w * 0.22, cy: cy + b.d * 0.22, rx: 1.4, ry: 1.0 }); take(cx + b.w * 0.22 - 1.8, cy + b.d * 0.22 - 1.4, 3.6, 2.8); }
    if (b.w > 9 && b.d > 9) { prop({ kind: 'pavilion', x: b.x + 1.2, y: b.y + 1.2, w: 2, d: 2 }); take(b.x + 0.8, b.y + 0.8, 2.8, 2.8); }
    [[cx + 1.2, cy - 1.0], [cx - 2.6, cy + 0.6], [cx + 0.7, cy + 1.6], [cx - 1.6, cy - 2.4]].forEach(function (q) {
      if (free(q[0], q[1], 1.2, 0.45, 0.1)) { prop({ kind: 'bench', x: q[0], y: q[1], w: 1.2, d: 0.42 }); take(q[0], q[1], 1.2, 0.45); }
    });
    [[cx - 0.8, cy - 0.9], [cx + 0.9, cy + 0.8], [cx - 0.9, b.y + 1], [cx + 0.9, b.y + b.d - 1]].forEach(function (q) { prop({ kind: 'lamp', x: q[0], y: q[1] }); });
    for (var k = 0; k < 3; k++) {
      var fx = b.x + 1 + rnd() * (b.w - 3.5), fy = b.y + 1 + rnd() * (b.d - 2.5);
      if (free(fx, fy, 2.2, 1, 0.2)) { prop({ kind: 'flowerbed', x: fx, y: fy, w: 2.2, d: 1 }); take(fx, fy, 2.2, 1); }
    }
    fillTrees(b, 1.6);
  }
  function sports(b) {
    var cw = Math.min(7, b.w - 2), cd = Math.min(4.6, b.d - 2);
    var x = b.x + (b.w - cw) / 2, y = b.y + (b.d - cd) / 2;
    WD.outerGround.push({ x: x, y: y, w: cw, d: cd, kind: 'court' });
    take(x - 0.4, y - 0.4, cw + 0.8, cd + 0.8);
    prop({ kind: 'hoop', x: x + 0.3, y: y + cd / 2, w: 0.2, d: 0.2, face: 'x' });
    prop({ kind: 'hoop', x: x + cw - 0.3, y: y + cd / 2, w: 0.2, d: 0.2, face: 'x' });
    prop({ kind: 'bench', x: x + cw / 2 - 1.2, y: y + cd + 0.6, w: 1.2, d: 0.42 }); prop({ kind: 'bench', x: x + cw / 2 + 0.3, y: y + cd + 0.6, w: 1.2, d: 0.42 });
    take(x, y + cd + 0.4, cw, 0.8);
    fillTrees(b);
  }
  function parking(b) {
    var lw = Math.min(10, b.w - 1.6), ld = Math.min(3.2, b.d - 1.6);
    var x = b.x + 0.8, y = b.y + b.d - ld - 0.8;
    WD.outerGround.push({ x: x, y: y, w: lw, d: ld, kind: 'lot' });
    take(x - 0.2, y - 0.2, lw + 0.4, ld + 0.4);
    for (var cx = x + 0.5; cx < x + lw - 0.9; cx += 1.8) if (rnd() < 0.75) prop({ kind: 'car', x: cx, y: y + 0.35, w: 0.8, d: 1.6, color: pick(['#f6c344', '#e94b3c', '#ffffff', '#5b8fd6', '#4a4f57', '#8fc477']), parked: true });
    if (b.d - ld - 2 >= 4) residential({ x: b.x, y: b.y, w: b.w, d: b.d - ld - 1.6 });
    else fillTrees(b);
  }
  function fillTrees(b, step) {
    step = step || 2.2;
    for (var y = b.y + 0.6; y < b.y + b.d - 0.4; y += step) {
      for (var x = b.x + 0.6; x < b.x + b.w - 0.4; x += step) {
        if (rnd() < 0.25) continue;
        tree(x + rnd() * 0.6, y + rnd() * 0.6);
      }
    }
  }
  var TYPES = [residential, residential, residential, shopping, shopping, park, park, sports, parking];
  blocks.forEach(function (b, k) {
    // 靠江、靠原地图的街区更常是公园和商业街
    var near = Math.abs(b.y + b.d / 2 - 23) < 9 || (b.x < W + 2 && b.x + b.w > -2 && b.y < H + 2 && b.y + b.d > -2);
    var fn = near && rnd() < 0.5 ? pick([park, shopping]) : TYPES[(k * 7 + Math.floor(rnd() * 9)) % TYPES.length];
    fn(b);
  });
  // 人行道上种行道树、立路灯
  walks.forEach(function (g) {
    var along = g.w > g.d, len = along ? g.w : g.d;
    for (var s = 1.6; s < len - 0.5; s += 3.4) {
      var px = along ? g.x + s : g.x + g.w / 2, py = along ? g.y + g.d / 2 : g.y + s;
      // 只看横穿过来的那几条路（自己旁边那条马路当然挨着）
      var onRoad = roads.filter(function (r) { return r.lane !== (along ? 'x' : 'y'); }).concat(bridges).some(function (r) { return px > r.x - 0.9 && px < r.x + r.w + 0.9 && py > r.y - 0.9 && py < r.y + r.d + 0.9; });
      if (onRoad || (px > -0.5 && px < W + 0.5 && py > -0.5 && py < H + 0.5)) continue;   // 路口、原地图里不种
      prop(Math.floor(s / 3.4) % 3 === 2 ? { kind: 'lamp', x: px, y: py } : { kind: 'tree', x: px, y: py, s: 0.8 });
    }
  });
})();
