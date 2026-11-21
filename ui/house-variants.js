/* 四位角色的家（2026-10-31）。在 house-data.js 之后、house.js 之前运行，把 window.__HOUSE 改成「她自己的家」：
   · 更宽敞：整套从 14×10 放大到 18×13，五个房间都变大；家具大小不变，靠墙的还靠墙，其余的按比例散开
   · 格局：房间还是那五间（她的房间 / 卫生间 / 厨房 / 阳台 / 客厅 —— 日程和站位都靠这几个 id），
     前后两排的顺序每人不同；隔断和门洞按新的相邻关系重新生成，门洞避开靠墙的家具
   · 家具：每人撤掉几件、添几件她自己的（Claude 的书墙和猫、GPT 的画架和烘焙架、千问的鱼缸和长凳……），
     放之前检查不和别的家具、站位挤在一起
   · 配色：墙、地板、家具颜色各是各的风格；小鲸鱼保持原来的配色和家具
   ?char= 不带或者是小鲸鱼时 rig = deepseek。 */
(function () {
  'use strict';
  var H = window.__HOUSE;
  if (!H) return;
  var rig = (window.__SCHEDULE_DATA || {}).rig;
  if (!window.__CAST_CHAR || ['claude', 'gpt', 'qwen'].indexOf(rig) < 0) rig = 'deepseek';

  var W = 18, BD = 6.5, FD = 6.5;   // 新的总宽、后排进深、前排进深
  var WIDTH = { room: 7.5, bath: 4, kitchen: 6.5, balcony: 5, sofa: 13 };

  var PLANS = {
    deepseek: { back: ['room', 'bath', 'kitchen'], front: ['balcony', 'sofa'] },
    // Claude：书房最大最安静，厨房在最里面；客厅在左，阳台在门口那侧
    claude: { back: ['kitchen', 'bath', 'room'], front: ['sofa', 'balcony'],
      wall: '#efe3d2', floors: { room: '#a77a52', sofa: '#b58b62', kitchen: '#e7dac3', bath: '#dfe6e1', balcony: '#9a8268' },
      colors: { shelf: '#7d5537', desk: '#8f6342', bed: '#f3e4cf', nights: '#8f6342', rug: '#c98f5f', stool: '#e8dcc6',
        sofa: '#b9784e', coffee: '#7d5537', lrug: '#e2c29a', rrug: '#d8c7a8', lamp: '#f3dfb8', lowshelf: '#8f6342', table: '#8f6342', chairA: '#a0704a', chairB: '#a0704a', rattan: '#a77a52', rtable: '#8f6342' },
      curtains: { 'win-room': '#e39a5c', 'win-kitchen': '#f0d29a' }, names: { cloud: '一幅旧地图', frames: '几张书签', poster: '一张星图' },
      remove: ['beanbag', 'cushion', 'cushion2', 'lowtable', 'pots2'],
      add: [
        { room: 'room', fx: 0.86, fy: 0.62, f: { id: 'bookwall', name: '顶天立地的书架', kind: 'shelfunit', goods: 'books', w: 0.5, d: 2.2, h: 100, rot: 1, color: '#6e4a2f' } },
        { room: 'room', fx: 0.62, fy: 0.78, f: { id: 'readchair', name: '读书的藤椅', kind: 'rattan', w: 1.0, d: 1.0, h: 18, color: '#b58b62' } },
        { room: 'room', fx: 0.76, fy: 0.9, f: { id: 'readlamp', name: '读书灯', kind: 'lamp', w: 0.4, d: 0.4, h: 70, color: '#f3dfb8' } },
        { room: 'room', fx: 0.45, fy: 0.86, f: { id: 'books1', name: '没看完的一摞书', kind: 'bookpile', w: 0.7, d: 0.6, h: 30, piles: [[0.05, 0.05, 8], [0.45, 0.1, 5]] } },
        { room: 'sofa', fx: 0.28, fy: 0.62, f: { id: 'midshelf', name: '矮书柜', kind: 'shelfunit', goods: 'books', both: true, w: 2.2, d: 0.55, h: 46, color: '#8f6342' } },
        { room: 'sofa', fx: 0.55, fy: 0.72, f: { id: 'teatable', name: '喝茶的小圆桌', kind: 'roundtable', w: 0.7, d: 0.7, h: 22, color: '#8f6342' } },
        { room: 'sofa', fx: 0.66, fy: 0.3, f: { id: 'cat', name: '一只叫「笔记」的橘猫', kind: 'cat', w: 0.5, d: 0.4, h: 1, z: 20, walk: true } }
      ] },
    // GPT：卧室挨着厨房（半夜烤东西方便），卫生间在最右；客厅在左，阳台在右
    gpt: { back: ['room', 'kitchen', 'bath'], front: ['sofa', 'balcony'],
      wall: '#fbf1f4', floors: { room: '#ead2bf', sofa: '#efd9c4', kitchen: '#fff3ea', bath: '#e3f0f6', balcony: '#c9ae92' },
      colors: { shelf: '#f2c8d4', desk: '#f7d9c4', bed: '#fff3f7', nights: '#f2c8d4', rug: '#ffc9d8', beanbag: '#a9dcff', stool: '#fff7ee',
        sofa: '#f2a3bb', coffee: '#f7d9c4', lrug: '#ffe3ec', rrug: '#d9f0e4', lamp: '#fff2c9', lowshelf: '#f2c8d4', cushion: '#ffd36b', cushion2: '#a9dcff', table: '#f7d9c4', chairA: '#ffb3c8', chairB: '#a9dcff', rattan: '#f7d9c4' },
      curtains: { 'win-room': '#ffadc4', 'win-kitchen': '#b9e6ff' }, names: { cloud: '一张蛋糕海报', frames: '一排贴纸', poster: '手写的故事大纲' },
      remove: ['shelf', 'lowshelf', 'bplant'],
      add: [
        { room: 'room', fx: 0.82, fy: 0.72, f: { id: 'easel', name: '画故事分镜的画架', kind: 'easel', w: 0.7, d: 0.4, h: 70 } },
        { room: 'room', fx: 0.12, fy: 0.25, f: { id: 'toys', name: '一筐玩偶', kind: 'crate', w: 0.7, d: 0.6, h: 20, color: '#f2c8d4' } },
        { room: 'kitchen', fx: 0.86, fy: 0.62, f: { id: 'bakerack', name: '烘焙架', kind: 'shelfunit', goods: 'bread', w: 0.5, d: 1.8, h: 56, rot: 1, color: '#f7d9c4' } },
        { room: 'sofa', fx: 0.3, fy: 0.62, f: { id: 'beanbag2', name: '第二个懒人沙发', kind: 'beanbag', w: 0.9, d: 0.9, h: 14, color: '#ffd36b' } },
        { room: 'sofa', fx: 0.42, fy: 0.82, f: { id: 'cushion3', name: '星星坐垫', kind: 'cushion', w: 0.7, d: 0.7, h: 8, color: '#b9a2e6' } },
        { room: 'sofa', fx: 0.08, fy: 0.3, f: { id: 'flowers2', name: '一桶花', kind: 'flowerbuckets', w: 0.9, d: 0.6, h: 30 } },
        { room: 'balcony', fx: 0.5, fy: 0.55, f: { id: 'swing', name: '吊椅', kind: 'beanbag', w: 0.9, d: 0.9, h: 16, color: '#a9dcff' } }
      ] },
    // 千问：一进门先是卫生间和厨房，卧室躲在最里面；阳台在左
    qwen: { back: ['bath', 'kitchen', 'room'], front: ['balcony', 'sofa'],
      wall: '#e7edf5', floors: { room: '#c4a983', sofa: '#bfa07c', kitchen: '#dfe5ec', bath: '#d3e3ee', balcony: '#a48d72' },
      colors: { shelf: '#5b4636', desk: '#6b513d', bed: '#e6eefb', nights: '#6b513d', rug: '#8fa9dc', stool: '#d8dfe8',
        sofa: '#4f6fae', coffee: '#5b4636', lrug: '#c9d6ee', rrug: '#b9c9e6', lamp: '#e9eef8', lowshelf: '#6b513d', cushion: '#d65a5a', table: '#6b513d', chairA: '#5b4636', chairB: '#5b4636', rattan: '#6b513d' },
      curtains: { 'win-room': '#6f8fd0', 'win-kitchen': '#c9d6ee' }, names: { cloud: '一幅字「静」', frames: '几张剪纸', poster: '练字的帖子' },
      remove: ['beanbag', 'cushion2', 'pots', 'rrug'],
      add: [
        { room: 'sofa', fx: 0.3, fy: 0.12, f: { id: 'tank', name: '一缸金鱼', kind: 'fishtank', w: 1.6, d: 0.6, h: 44 } },
        { room: 'sofa', fx: 0.32, fy: 0.72, f: { id: 'bench', name: '老木长凳', kind: 'bench', w: 1.8, d: 0.5, h: 16, color: '#8a6a4a' } },
        { room: 'sofa', fx: 0.12, fy: 0.85, f: { id: 'bamboo', name: '一盆竹子', kind: 'planter', w: 0.6, d: 0.6, h: 20, color: '#6b513d' } },
        { room: 'room', fx: 0.6, fy: 0.84, f: { id: 'calli', name: '练字的矮桌', kind: 'table', w: 1.2, d: 0.7, h: 14, color: '#5b4636' } },
        { room: 'room', fx: 0.86, fy: 0.84, f: { id: 'toolbox', name: '工具箱', kind: 'crate', goods: 'parcel', w: 0.6, d: 0.5, h: 18 } },
        { room: 'balcony', fx: 0.6, fy: 0.5, f: { id: 'dumbbell', name: '晾着的汉服', kind: 'flowerbuckets', w: 0.8, d: 0.5, h: 28 } }
      ] }
  };
  var plan = PLANS[rig];

  // ── 1. 房间：新的位置和大小 ──
  var OLD = {};
  H.rooms.forEach(function (r) { OLD[r.id] = { x: r.x, y: r.y, w: r.w, d: r.d }; });
  var R = {};
  H.rooms.forEach(function (r) { R[r.id] = r; });
  function lay(row, y, d) {
    var x = 0;
    row.forEach(function (id) { var r = R[id]; r.x = x; r.y = y; r.w = WIDTH[id]; r.d = d; x += r.w; });
  }
  lay(plan.back, 0, BD);
  lay(plan.front, BD, FD);
  H.W = W; H.H = BD + FD;

  // 一条轴上的映射：贴着墙的还贴着墙，中间的按比例散开（大小不变）
  function axis(p, size, o0, oLen, n0, nLen) {
    var lo = p - o0, hi = o0 + oLen - (p + size);
    if (lo < 0.4) return n0 + Math.max(0, lo);
    if (hi < 0.4) return n0 + nLen - size - Math.max(0, hi);
    var c = (lo + size / 2) / oLen * nLen;
    return n0 + c - size / 2;
  }
  function mapX(room, p, size) { var o = OLD[room], r = R[room]; return axis(p, size, o.x, o.w, r.x, r.w); }
  function mapY(room, p, size) { var o = OLD[room], r = R[room]; return axis(p, size, o.y, o.d, r.y, r.d); }

  // ── 2. 家具 / 站位 / 墙上的东西跟着房间走 ──
  var moved = {};
  H.furniture.forEach(function (f) {
    var ox = f.x, oy = f.y;
    f.x = mapX(f.room, f.x, f.w); f.y = mapY(f.room, f.y, f.d);
    moved[f.id] = [f.x - ox, f.y - oy];
  });
  Object.keys(H.spots).forEach(function (k) {
    var s = H.spots[k], d = s.f && moved[s.f];
    if (d) { s.x += d[0]; s.y += d[1]; } else { s.x = mapX(s.room, s.x, 0); s.y = mapY(s.room, s.y, 0); }
  });
  var backLeft = plan.back[0];
  H.wallItems = H.wallItems.filter(function (w) {
    if (w.wall === 'y0') { var a = mapX(w.room, w.a, w.b - w.a); w.b = a + (w.b - w.a); w.a = a; return true; }
    if (w.id === 'clock') { w.room = backLeft; w.a = 1.05; w.b = 1.55; return true; }
    if (w.room !== backLeft) return false;
    var a2 = axis(w.a, w.b - w.a, 0, 5, 0, BD); w.b = a2 + (w.b - w.a); w.a = a2; return true;
  });
  if (plan.names) H.wallItems.forEach(function (w) { if (plan.names[w.id]) w.name = plan.names[w.id]; if (plan.curtains[w.id]) w.curtain = plan.curtains[w.id]; });

  // ── 3. 每个人自己的家具：撤掉几件、添几件 ──
  if (plan.remove) H.furniture = H.furniture.filter(function (f) { return plan.remove.indexOf(f.id) < 0; });
  function overlaps(a, b, m) { return a.x < b.x + b.w + m && b.x < a.x + a.w + m && a.y < b.y + b.d + m && b.y < a.y + a.d + m; }
  function fits(f) {
    var r = R[f.room];
    if (f.x < r.x + 0.12 || f.y < r.y + 0.12 || f.x + f.w > r.x + r.w - 0.12 || f.y + f.d > r.y + r.d - 0.12) return false;
    if (f.kind !== 'cat' && H.furniture.some(function (g) { return g.h > 1 && g.kind !== 'clothesline' && overlaps(f, g, 0.18); })) return false;
    return !Object.keys(H.spots).some(function (k) { var s = H.spots[k]; return s.x > f.x - 0.45 && s.x < f.x + f.w + 0.45 && s.y > f.y - 0.45 && s.y < f.y + f.d + 0.45; });
  }
  (plan.add || []).forEach(function (a) {
    var r = R[a.room], f = Object.assign({ room: a.room }, a.f);
    var cx = r.x + r.w * a.fx, cy = r.y + r.d * a.fy;
    // 先试指定位置，挤就在附近绕着找个空地
    for (var step = 0; step < 40; step++) {
      var ang = step * 2.4, rad = step === 0 ? 0 : 0.25 + step * 0.08;
      f.x = Math.round((cx + Math.cos(ang) * rad - f.w / 2) * 20) / 20;
      f.y = Math.round((cy + Math.sin(ang) * rad - f.d / 2) * 20) / 20;
      if (f.kind === 'cat' ? true : fits(f)) { H.furniture.push(f); return; }
    }
  });

  // ── 4. 墙面、栏杆、隔断 ──
  H.walls = { y0: [0, W], x0: [0, BD] };
  var wallColor = plan.wall || H.wallColor;
  H.finish = [];
  plan.back.forEach(function (id) {
    var r = R[id];
    if (id === 'room') H.finish.push({ wall: 'y0', from: r.x, to: r.x + r.w, fill: 'url(#wp-y0)' });
    if (id === 'bath') { H.finish.push({ wall: 'y0', from: r.x, to: r.x + r.w, fill: '#f4f0e9' }, { wall: 'y0', from: r.x, to: r.x + r.w, z1: 0, z2: 84, fill: 'url(#bath-tile)' }); }
    if (id === 'kitchen') H.finish.push({ wall: 'y0', from: r.x + 0.12, to: r.x + r.w - 0.6, z1: 30, z2: 64, fill: 'url(#subway)' });
  });
  var leftFill = { room: 'url(#wp-x0)', bath: '#f4f0e9', kitchen: wallColor };
  H.finish.push({ wall: 'x0', from: 0, to: BD, fill: leftFill[backLeft] });
  if (backLeft === 'bath') H.finish.push({ wall: 'x0', from: 0, to: BD, z1: 0, z2: 84, fill: 'url(#bath-tile)' });
  H.trims = [{ wall: 'y0', from: R.bath.x, to: R.bath.x + R.bath.w, z: 84, color: '#dfeaee' }];
  H.wainscot = [{ wall: 'y0', from: R.room.x, to: R.room.x + R.room.w }].concat(backLeft === 'room' ? [{ wall: 'x0', from: 0, to: BD }] : []);
  var bal = R.balcony;
  H.rails = bal.x === 0 ? [{ wall: 'x0', from: BD, to: BD + FD, bulbs: true }] : [];
  H.frontRail = { from: bal.x, to: bal.x + bal.w, bulbs: true };

  function blockedNear(ax, at, c, half) {
    return H.furniture.some(function (f) {
      if (f.h <= 1) return false;
      var a0 = ax === 'y' ? f.x : f.y, a1 = a0 + (ax === 'y' ? f.w : f.d);
      var b0 = ax === 'y' ? f.y : f.x, b1 = b0 + (ax === 'y' ? f.d : f.w);
      return a1 > c - half && a0 < c + half && b1 > at - 0.9 && b0 < at + 0.9;
    });
  }
  function gapIn(ax, at, from, to) {
    var half = 0.65, best = null, mid = (from + to) / 2;
    for (var c = from + 0.85; c <= to - 0.85 + 1e-6; c += 0.1) {
      if (blockedNear(ax, at, c, half)) continue;
      if (best === null || Math.abs(c - mid) < Math.abs(best - mid)) best = c;
    }
    return best === null ? null : [Math.round((best - half) * 10) / 10, Math.round((best + half) * 10) / 10];
  }
  var parts = [], x = 0;
  plan.back.forEach(function (id, i) { x += R[id].w; if (i < plan.back.length - 1) parts.push({ ax: 'x', at: x, from: 0, to: BD }); });
  var fx = R[plan.front[0]].w, fgap = gapIn('x', fx, BD, BD + FD);
  parts.push(Object.assign({ ax: 'x', at: fx, from: BD, to: BD + FD, glass: plan.front.indexOf('balcony') >= 0 }, fgap ? { gap: fgap } : {}));
  var cuts = [0, W];
  plan.back.concat(plan.front).forEach(function (id) { cuts.push(R[id].x, R[id].x + R[id].w); });
  cuts = cuts.filter(function (v, i, a) { return a.indexOf(v) === i; }).sort(function (a, b) { return a - b; });
  function roomAtX(row, xx) { return row.filter(function (id) { return R[id].x <= xx && xx < R[id].x + R[id].w; })[0]; }
  for (var i = 0; i < cuts.length - 1; i++) {
    var a = cuts[i], b = cuts[i + 1];
    if (b - a < 0.5) continue;
    var front = roomAtX(plan.front, (a + b) / 2);
    var g = b - a >= 1.8 ? gapIn('y', BD, a, b) : null;
    parts.push(Object.assign({ ax: 'y', at: BD, from: a, to: b }, front === 'balcony' ? { glass: true } : {}, g ? { gap: g } : {}));
  }
  H.partitions = parts;

  // ── 5. 配色 ──
  if (plan.wall) H.wallColor = plan.wall;
  if (plan.floors) H.rooms.forEach(function (r) { if (plan.floors[r.id]) r.floor = plan.floors[r.id]; });
  if (plan.colors) H.furniture.forEach(function (f) { if (plan.colors[f.id]) f.color = plan.colors[f.id]; });
  H.variant = rig;
})();
