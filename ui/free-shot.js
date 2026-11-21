// 她的手机（2026-11-06）—— 拍照不再"站在站位点上、朝 SPOT_LOOK 里写死的那面墙"。
//
// 之前的做法：机位 = 站位坐标 ± 9cm，视线 = 16 个站位各自绑定的一个点 ± 25cm。
// 结果是同一个处境拍十张，构图几乎一样 —— 那不像人，像一台装在椅子上的相机。
//
// 这里换成：一个人在那个房间里，会站在哪儿、会看什么。
//   1. 位置：房间里所有"人真能站住"的地方（家具之间、离墙半步、不贴脸），
//      按"离她此刻多远"衰减抽样 —— 多数照片在她身边两三米内，偶尔走到房间另一头。
//   2. 眼高：跟着她正在做的事走。站着 1.5，坐着 1.1，窝沙发 1.0，躺床上 0.9，偶尔蹲下。
//   3. 视线：从房间里所有"值得看一眼"的东西里抽（窗、挂画、镜子、门洞、家具、天花板、脚下），
//      并检查隔断有没有挡在中间 —— 站在卧室里不会"看见"厨房。
//   4. 不重复：上次在哪儿拍的记下来，这次换个地方。
//
// 坐标全是格子系统（房型 18×13 / 店铺 8×6），和 interiors-realistic.js 的 photo(spec) 一致。
(function () {
  'use strict';

  // 这些不是"挡路的东西"：地毯、坐垫、吊灯、晾衣绳，人可以站在上面/下面
  var FLAT = { rug: 1, roundrug: 1, cushion: 1, pendant: 1, lights: 1, clothesline: 1 };
  var CAST = '';

  function R() { return Math.random(); }
  function rnd(a, b) { return a + R() * (b - a); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function num(v, d) { v = Number(v); return isFinite(v) ? v : d; }
  function dist(ax, ay, bx, by) { var dx = ax - bx, dy = ay - by; return Math.sqrt(dx * dx + dy * dy); }

  function weighted(list) {
    var total = 0, i, w;
    for (i = 0; i < list.length; i++) { w = list[i].w; if (w > 0) total += w; }
    if (total <= 0) return list[0] || null;
    var r = R() * total;
    for (i = 0; i < list.length; i++) { w = list[i].w; if (w > 0) { r -= w; if (r <= 0) return list[i]; } }
    return list[list.length - 1];
  }

  function roomsOf(D) {
    return (D.rooms && D.rooms.length) ? D.rooms
      : [{ id: D.id, name: D.name || '屋里', x: 0, y: 0, w: D.W || 8, d: D.H || 6 }];
  }
  function roomAt(D, x, y) {
    var rs = roomsOf(D);
    for (var i = 0; i < rs.length; i++) {
      if (x >= rs[i].x && x < rs[i].x + rs[i].w && y >= rs[i].y && y < rs[i].y + rs[i].d) return rs[i];
    }
    return null;
  }
  function inRoom(r, x, y, m) {
    m = m || 0;
    return x >= r.x - m && x <= r.x + r.w + m && y >= r.y - m && y <= r.y + r.d + m;
  }
  function solid(f) {
    return !!f && !f.hidden && !FLAT[f.kind] && !f.walk && (f.h == null || f.h > 1);
  }

  // ── 房间里"人真能站住"的点 ───────────────────────────────
  // blocked 是 house.js 的 blockedFn（家具 0.12 + 隔断 + 房型边界）。
  // 在此基础上再退半步：贴着家具站会拍到一堵"家具墙"，贴着墙站会拍到一堵白墙。
  function nearFurniture(S, x, y, pad) {
    for (var i = 0; i < S.FURN.length; i++) {
      var f = S.FURN[i];
      if (!solid(f)) continue;
      if (x > f.x - pad && x < f.x + f.w + pad && y > f.y - pad && y < f.y + f.d + pad) return true;
    }
    return false;
  }

  function stands(S, blocked, room) {
    var out = [], step = 0.3, inset = 0.5, pass;
    for (pass = 0; pass < 2; pass++, inset = 0.28) {
      out = [];
      for (var x = room.x + inset; x <= room.x + room.w - inset + 1e-6; x += step) {
        for (var y = room.y + inset; y <= room.y + room.d - inset + 1e-6; y += step) {
          var px = Math.round(x * 100) / 100, py = Math.round(y * 100) / 100;
          if (blocked(px, py)) continue;
          if (nearFurniture(S, px, py, 0.34)) continue;
          out.push({ x: px, y: py });
        }
      }
      if (out.length >= 5) break;   // 卫生间这种小房间，退到 0.28 还站不下就认了
    }
    return out;
  }

  // ── 隔断有没有横在中间（家具不算，人能看过去）───────────────
  function blockedAt(S, x, y) {
    var ps = S.D.partitions || [];
    for (var j = 0; j < ps.length; j++) {
      var p = ps[j];
      var along = p.ax === 'x' ? y : x, across = p.ax === 'x' ? x : y;
      if (Math.abs(across - p.at) > 0.13) continue;
      if (along < p.from - 0.05 || along > p.to + 0.05) continue;
      if (p.gap && along > p.gap[0] + 0.05 && along < p.gap[1] - 0.05) continue;
      return true;
    }
    return false;
  }
  // 顺着这个方向能看多远才撞墙：够深，画面里才有东西；贴脸就是一片白墙。
  function depthAhead(S, room, px, py, lx, ly) {
    var dx = lx - px, dy = ly - py, L = Math.sqrt(dx * dx + dy * dy) || 1;
    dx /= L; dy /= L;
    for (var t = 0.5; t <= 7.5; t += 0.25) {
      var x = px + dx * t, y = py + dy * t;
      if (x < room.x + 0.06 || x > room.x + room.w - 0.06 || y < room.y + 0.06 || y > room.y + room.d - 0.06) return t;
      if (blockedAt(S, x, y)) return t;
    }
    return 7.5;
  }
  // 整个画面开不开阔：左中右三条视线能看多远。小房间里侧着拍，半个画面都是墙。
  function frameQuality(S, room, px, py, lx, ly) {
    var ang = Math.atan2(ly - py, lx - px), half = 68 * Math.PI / 360, q = 0;
    for (var k = -1; k <= 1; k++) {
      var a = ang + k * half * 0.85;
      q += Math.min(1, depthAhead(S, room, px, py, px + Math.cos(a) * 6, py + Math.sin(a) * 6) / 3.2);
    }
    return q / 3;
  }

  function crosses(S, x0, y0, x1, y1) {
    var ps = S.D.partitions || [];
    if (!ps.length) return false;
    var n = Math.ceil(dist(x0, y0, x1, y1) / 0.16);
    for (var i = 1; i < n; i++) {
      var t = i / n, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
      for (var j = 0; j < ps.length; j++) {
        var p = ps[j];
        var along = p.ax === 'x' ? y : x, across = p.ax === 'x' ? x : y;
        if (Math.abs(across - p.at) > 0.15) continue;
        if (along < p.from - 0.06 || along > p.to + 0.06) continue;
        if (p.gap && along > p.gap[0] + 0.08 && along < p.gap[1] - 0.08) continue;
        return true;
      }
    }
    return false;
  }

  // ── 这间屋子里"值得看一眼"的东西 ──────────────────────────
  // 不手写表：从场景数据里长出来（墙上的窗/画/镜子、家具、门洞），
  // 所以家和 10 家店都自动覆盖，加一件新家具不用改这里。
  function wallPoint(it) {
    var mid = (it.a + it.b) / 2;
    return it.wall === 'x0' ? { x: 0.06, y: mid } : { x: mid, y: 0.06 };
  }

  function sights(S, room) {
    var D = S.D, out = [], i;
    (D.wallItems || []).forEach(function (it) {
      var p = wallPoint(it);
      if (!inRoom(room, p.x, p.y, 0.6)) return;
      // 和 interiors-realistic 的 wallDetails 用同一个换算，高度才对得上
      var h = ((it.z1 == null ? 40 : it.z1) + (it.z2 == null ? 68 : it.z2)) / 72;
      var k = it.kind || '';
      var w = /window|bigwindow/.test(k) ? 3.6 : /mirror/.test(k) ? 1.5 : /clock|lights|heater/.test(k) ? 0.55 : 1.5;
      out.push({ x: p.x, y: p.y, h: clamp(h, 0.5, 2.7), w: w, tag: it.name || (/window|bigwindow/.test(k) ? '窗' : k), kind: k,
        min: clamp(1.0 + (it.b - it.a) * 0.5, 1.1, 2.6) });
    });
    for (i = 0; i < S.FURN.length; i++) {
      var f = S.FURN[i];
      if (!solid(f)) continue;
      var cx = f.x + f.w / 2, cy = f.y + f.d / 2;
      if (!inRoom(room, cx, cy, 0.2)) continue;
      var wt = /desk|counter|table|shelf|sofa|bed|fridge/.test(f.kind) ? 1.5 : 0.95;
      out.push({ x: cx, y: cy, h: Math.min(1.3, 0.34 + (f.h || 20) / 32 * 0.72), w: wt, tag: f.name, kind: 'furn',
        // 大架子要退远看，不然整屏都是货架的一格
        min: clamp(1.0 + Math.max(f.w, f.d) * 0.55, 1.2, 2.9) });
    }
    (D.partitions || []).forEach(function (p) {
      if (!p.gap) return;
      var mid = (p.gap[0] + p.gap[1]) / 2;
      var pos = p.ax === 'x' ? { x: p.at, y: mid } : { x: mid, y: p.at };
      if (!inRoom(room, pos.x, pos.y, 1.0)) return;
      // 往里挪半步，别让镜头正对着门框的一侧
      var dx = p.ax === 'x' ? (room.x + room.w / 2 > pos.x ? 0.55 : -0.55) : 0;
      var dy = p.ax === 'y' ? (room.y + room.d / 2 > pos.y ? 0.55 : -0.55) : 0;
      out.push({ x: pos.x + dx, y: pos.y + dy, h: 1.35, w: 0.75, tag: '门口', kind: 'door' });
    });
    // 没具体东西可看时，人也会看房间那头。这两条是"空"的纵深。
    out.push({ x: room.x + room.w * 0.84, y: room.y + room.d * 0.8, h: 1.25, w: 0.9, tag: '', kind: 'empty' });
    out.push({ x: room.x + room.w * 0.18, y: room.y + room.d * 0.86, h: 1.15, w: 0.7, tag: '', kind: 'empty' });
    // 天花板 / 脚下：少见，但人真的会这么拍（尤其躺着的时候）
    out.push({ x: room.x + room.w * 0.5, y: room.y + room.d * 0.5, h: 3.05, w: 0.3, tag: '天花板', kind: 'up', any: 1 });
    out.push({ x: room.x + room.w * 0.55, y: room.y + room.d * 0.4, h: 0.1, w: 0.24, tag: '脚下', kind: 'down', any: 1 });
    return out;
  }

  // ── 眼高：她这会儿是什么姿势 ─────────────────────────────
  // 这是"像人"最关键的一条：窝在沙发里拍出来的照片，视角本来就该比站着低四十厘米。
  function eyeOf(S, her) {
    var f = null, i;
    if (her.on) for (i = 0; i < S.FURN.length; i++) if (S.FURN[i].id === her.on) { f = S.FURN[i]; break; }
    var k = f ? (f.kind || '') : '';
    var pose = String(her.pose || '');
    if (k === 'bed') return /38-sleep|37-tired|躺/.test(pose) ? rnd(0.96, 1.04) : rnd(1.04, 1.12);
    if (k === 'stool' || k === 'salonchair') return rnd(1.22, 1.32);   // 高脚凳
    if (k === 'sofa' || k === 'rattan' || k === 'cushion' || k === 'bench') return rnd(0.98, 1.07);
    if (her.on) return rnd(1.06, 1.15);
    if (R() < 0.07) return rnd(0.72, 0.88);                            // 蹲下来拍地上的东西
    return rnd(1.47, 1.58);
  }

  // ── 上次在哪儿拍的：同一间屋，别又站同一个角落 ─────────────
  function lastKey(key, room) { return 'free-shot:' + (CAST || 'x') + ':' + (key || '') + ':' + room; }
  function readLast(key, room) {
    try { return JSON.parse(localStorage.getItem(lastKey(key, room)) || 'null'); } catch (e) { return null; }
  }
  function writeLast(key, room, p, aim) {
    try {
      localStorage.setItem(lastKey(key, room), JSON.stringify({
        x: +p.x.toFixed(2), y: +p.y.toFixed(2), gx: +aim.x.toFixed(2), gy: +aim.y.toFixed(2), at: Date.now()
      }));
    } catch (e) { /* 无痕模式：这次拍的还是不一样，只是记不住 */ }
  }

  // ── 屋里拍一张 ────────────────────────────────────────────
  // o = { S, her, blocked, room, key }
  function indoor(o) {
    var S = o.S, her = o.her, D = S.D;
    var blocked = o.blocked || function () { return false; };
    var hx = num(her.x, D.W / 2), hy = num(her.y, D.H / 2);
    var room = o.room || roomAt(D, hx, hy) || roomsOf(D)[0];
    var sightsList = sights(S, room);
    var eye = eyeOf(S, her);
    var seated = !!her.on;
    var lying = seated && /38-sleep|37-tired|躺/.test(String(her.pose || ''));
    var low = eye < 1.2;

    // ① 站哪儿
    var pos, last = readLast(o.key, room.id);
    if (seated) {
      // 坐着/躺着的人不会瞬移到窗边，镜头就在她坐的地方
      pos = { x: hx, y: hy };
      var jx = rnd(-0.2, 0.2), jy = rnd(-0.2, 0.2);
      if (!blocked(hx + jx, hy + jy)) { pos.x = hx + jx; pos.y = hy + jy; }
    } else {
      var pts = stands(S, blocked, room);
      if (!pts.length) pts = [{ x: hx, y: hy }];
      // 她在房间这头，照片多半也在这头；但要允许她真的走过去看看
      var sig = Math.max(2.0, Math.min(2.8, Math.min(room.w, room.d) * 0.62));
      var scored = [], i, p, d, w, edge, dl;
      for (i = 0; i < pts.length; i++) {
        p = pts[i];
        d = dist(p.x, p.y, hx, hy);
        w = Math.exp(-(d * d) / (2 * sig * sig));
        edge = Math.min(p.x - room.x, room.x + room.w - p.x, p.y - room.y, room.y + room.d - p.y);
        w *= 0.5 + Math.min(1, edge) * 0.5;                      // 太贴墙的地方人不会站
        if (last) {                                              // 上次站过的地方，这次让一让
          dl = dist(p.x, p.y, last.x, last.y);
          if (dl < 1.0) w *= 0.15; else if (dl < 1.9) w *= 0.5;
        }
        scored.push({ x: p.x, y: p.y, w: w });
      }
      pos = weighted(scored) || pts[0];
      pos = { x: pos.x + rnd(-0.05, 0.05), y: pos.y + rnd(-0.05, 0.05) };   // 重心那点微动
    }

    // ② 看什么
    //   · 太近：等于把脸贴在家具上；太远：广角一拉就是十几米，中间全是空地。
    //   · 自己正坐着/躺着的那件家具不算 —— 人不会举着手机拍自己屁股底下的东西。
    //   · 客厅十几米宽，"4.6 米内"经常筛得只剩天花板，那就放宽一轮；再不行给个房间纵深兜底。
    function collect(maxD) {
      var out = [], j, g, gd, gw;
      for (j = 0; j < sightsList.length; j++) {
        g = sightsList[j];
        gd = dist(g.x, g.y, pos.x, pos.y);
        if (!g.any) {
          if (gd < (g.min || (g.kind === 'furn' ? 1.55 : 1.2))) continue;
          if (gd > maxD) continue;
          if (crosses(S, pos.x, pos.y, g.x, g.y)) continue;          // 隔断挡着，看不见
          if (g.kind === 'furn' && seated && her.on && Math.abs(g.x - hx) < 1.2 && Math.abs(g.y - hy) < 1.2) continue;
        }
        gw = g.w;
        if (!g.any) {
          // 顺着这个方向看，很快就撞墙的话，画面里全是白墙 —— 人不会拍那样的照片
          var dp = depthAhead(S, room, pos.x, pos.y, g.x, g.y);
          if (dp < 1.5) continue;
          gw *= Math.min(1, dp / 2.8);
          gw *= 0.4 + frameQuality(S, room, pos.x, pos.y, g.x, g.y) * 0.9;
        }
        if (g.kind === 'up') gw *= lying ? 1.1 : 0.22;               // 站着仰拍天花板很怪；躺着也常被床头板挡，别太高
        if (g.kind === 'down') gw *= lying ? 0.15 : low ? 2.2 : 0.5;
        if (g.kind === 'empty') gw *= gd < 2.0 ? 0.5 : 1;
        if (last && g.kind !== 'up' && g.kind !== 'down') {
          // 同一个方向刚拍过就别再拍一次 —— 人会换个东西看
          var a1 = Math.atan2(g.y - pos.y, g.x - pos.x), a2 = Math.atan2(last.gy - last.y, last.gx - last.x);
          var da = Math.abs(((a1 - a2 + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
          if (da < 0.34) continue;
          if (da < 0.7) gw *= 0.45;
        }
        out.push({ x: g.x, y: g.y, h: g.h, w: gw, tag: g.tag, kind: g.kind, d: gd });
      }
      return out;
    }
    var real = function (v) { return v.kind !== 'up' && v.kind !== 'down'; };
    var cand = collect(4.6);
    if (cand.filter(real).length < 2) cand = collect(7.0);
    if (cand.filter(real).length < 1) {
      // 屋里实在没东西可看：看她正前方约三米的空地
      cand = [{ x: pos.x + (pos.x < room.x + room.w / 2 ? 3 : -3), y: pos.y + rnd(-1.5, 1.5), h: rnd(1.0, 1.5), w: 1, tag: '', kind: 'empty' }];
    }
    var aim = weighted(cand);

    // ③ 手抖：位置、视线、焦距、端没端平
    var look, dLook, lookH;
    if (aim.kind === 'up') {
      // 仰拍天花板不是"看向房间正中的上空"—— 那是 40° 的斜视，前面一挡就全是家具背面。
      // 人躺床上举手机是几乎垂直朝上的：看点在头顶偏前一点（留 0.8 米，别被 minD 顶开）
      var ua = rnd(0, Math.PI * 2), ur = rnd(0.8, 1.1);
      look = [pos.x + Math.cos(ua) * ur, pos.y + Math.sin(ua) * ur];
      lookH = rnd(2.9, 3.15);
    } else {
      look = [
        clamp(aim.x + rnd(-0.3, 0.3), room.x + 0.1, room.x + room.w - 0.1),
        clamp(aim.y + rnd(-0.3, 0.3), room.y + 0.1, room.y + room.d - 0.1)
      ];
      // 举着手机的人俯仰不会夸张到 40°：越往远处看，视线越要压在墙顶以下，
      // 否则画面上半张全是没细节的天花板。
      lookH = aim.h + rnd(-0.11, 0.11);
      if (aim.kind !== 'up') lookH = Math.min(lookH, Math.max(1.15, 3.2 - dist(pos.x, pos.y, look[0], look[1]) * 0.42));
      lookH = Math.max(lookH, 0.08);
    }
    dLook = dist(pos.x, pos.y, look[0], look[1]);
    // 小房间（卫生间 4×6.5）用广角，半个画面都是墙；手机在小屋里本来也会往后退着拍
    var narrow = Math.min(room.w, room.d) < 5.2;
    var fov = aim.kind === 'up' ? rnd(74, 82) : narrow ? rnd(55, 63) : dLook < 2.4 ? rnd(60, 68) : rnd(66, 74);

    writeLast(o.key, room.id, pos, aim);

    return {
      x: pos.x, y: pos.y,
      eye: eye,
      look: look, lookH: lookH,
      minD: 0.5,                       // 第一人称，不该被"退远一点"顶开
      fov: fov,
      roll: rnd(-0.045, 0.045),        // ±2.5°，手机没端平
      keepHero: false,                 // 画面里没有她自己
      where: room.name || D.name || '屋里',
      tag: aim.tag || ''
    };
  }

  // ── 街上拍一张 ────────────────────────────────────────────
  // 街上不再永远"对准最近那栋楼的中心"：人也会顺着街看过去、抬头看天、低头看影子。
  function nearestRoad(D, x, y) {
    var best = null, bd = 1e9;
    (D.ground || []).forEach(function (g) {
      if (g.kind !== 'road') return;
      var cx = clamp(x, g.x, g.x + g.w), cy = clamp(y, g.y, g.y + g.d);
      var d = dist(x, y, cx, cy);
      if (d < bd) { bd = d; best = { road: g, d: d }; }
    });
    return bd < 15 ? best : null;
  }
  function nearestBuilding(D, x, y) {
    var best = null, bd = 1e9;
    (D.buildings || []).forEach(function (b) {
      var cx = b.x + b.w / 2, cy = b.y + b.d / 2, d = dist(cx, cy, x, y);
      if (d < bd && d > 1.5) { bd = d; best = b; }
    });
    return best;
  }

  function street(o) {
    var S = o.S, D = S.D, her = o.her;
    var hx = num(her.x, D.W / 2), hy = num(her.y, D.H / 2);
    var blocked = o.blocked || function () { return false; };
    // 一步半之内换个落脚点：街上的人本来就边走边拍
    var px = hx, py = hy, i;
    for (i = 0; i < 12; i++) {
      var tx = hx + rnd(-1.5, 1.5), ty = hy + rnd(-1.5, 1.5);
      if (!blocked(tx, ty)) { px = tx; py = ty; break; }
    }
    var eye = rnd(1.48, 1.6);
    var road = nearestRoad(D, px, py);
    var bld = nearestBuilding(D, px, py);
    var opts = [], dir;
    if (road) {                                   // 顺着这条街看过去
      dir = R() < 0.5 ? -1 : 1;
      if (road.road.lane === 'x') opts.push({ x: px + dir * rnd(15, 28), y: py + rnd(-1.3, 1.3), h: rnd(1.5, 2.6), w: 3.2 });
      else opts.push({ x: px + rnd(-1.3, 1.3), y: py + dir * rnd(15, 28), h: rnd(1.5, 2.6), w: 3.2 });
    }
    if (bld) opts.push({ x: bld.x + bld.w / 2, y: bld.y + bld.d / 2, h: rnd(2.2, 3.6), w: 2.6, tag: bld.name });
    opts.push({ x: px + rnd(-26, 26), y: py + rnd(-26, 26), h: rnd(3, 9), w: 1.4 });      // 街那头
    opts.push({ x: px + rnd(-2.5, 2.5), y: py + rnd(-2.5, 2.5), h: rnd(16, 30), w: 0.85 }); // 天
    opts.push({ x: px + rnd(-1.4, 1.4), y: py + rnd(-1.4, 1.4), h: -1.1, w: 0.5 });        // 脚下
    var aim = weighted(opts);
    var dLook = dist(px, py, aim.x, aim.y);
    return {
      x: px, y: py, eye: eye,
      // 街上尺度大，看同一个地方也会因为站的位置不同而不同 —— 顺手抖一两米
      look: [aim.x + rnd(-1.2, 1.2), aim.y + rnd(-1.2, 1.2)], lookH: aim.h + rnd(-0.2, 0.2),
      fov: dLook < 3 ? rnd(62, 74) : rnd(52, 66),
      roll: rnd(-0.045, 0.045),
      tag: aim.tag || ''
    };
  }

  window.__FreeShot = {
    indoor: indoor,
    street: street,
    setCast: function (c) { CAST = String(c || ''); },
    // 调试：看看某间屋子能站在哪儿、能看见什么
    map: function (S, blocked, roomId) {
      var room = null, rs = roomsOf(S.D), i;
      for (i = 0; i < rs.length; i++) if (rs[i].id === roomId) room = rs[i];
      room = room || rs[0];
      return {
        room: room.id,
        stands: stands(S, blocked || function () { return false; }, room),
        sights: sights(S, room).map(function (g) {
          return { tag: g.tag, kind: g.kind, x: +g.x.toFixed(2), y: +g.y.toFixed(2), h: +g.h.toFixed(2), w: g.w, any: !!g.any };
        })
      };
    }
  };
})();
