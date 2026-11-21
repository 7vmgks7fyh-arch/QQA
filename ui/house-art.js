// 小屋的画法：等距投影下的方块、圆柱、墙面贴图，以及每件家具/墙上物件的细节。
// 只管"画"，不管状态；house.js 每次重画前把 ctx 里的时间、天气、屏幕亮没亮填好。
window.__HouseArt = (function () {
  'use strict';

  var NS = 'http://www.w3.org/2000/svg';
  var TW = 64, TH = 32;                  // 一格在屏幕上的宽、高
  var T = 0.22;                          // 外墙厚度
  var BASE = 22;                         // 地基厚度（像素）
  var PART_H = 36;                       // 半高隔断
  // env：world-sky.js 的天色/天气/节日（2026-11-04），house.js 每分钟塞进来；没有就按钟点
  var ctx = { hour: 12, raining: false, screenOn: false, env: null };

  // ── 基础几何 ───────────────────────────────────────────────
  function P(x, y, z) { return [(x - y) * TW / 2, (x + y) * TH / 2 - (z || 0)]; }
  function pts(list) { return list.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' '); }
  function el(tag, attrs, parent) {
    var n = document.createElementNS(NS, tag);
    if (attrs) for (var k in attrs) if (attrs[k] != null) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }
  function poly(parent, list, fill, extra) {
    var a = { points: pts(list), fill: fill };
    if (extra) for (var k in extra) a[k] = extra[k];
    return el('polygon', a, parent);
  }
  function seg(parent, a, b, stroke, w, extra) {
    var o = { x1: a[0].toFixed(1), y1: a[1].toFixed(1), x2: b[0].toFixed(1), y2: b[1].toFixed(1), stroke: stroke, 'stroke-width': w || 1, 'stroke-linecap': 'round' };
    if (extra) for (var k in extra) o[k] = extra[k];
    return el('line', o, parent);
  }
  // f<1 变暗，f>1 往白里调
  function shade(hex, f) {
    var n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    function c(v) { return Math.max(0, Math.min(255, Math.round(f <= 1 ? v * f : v + (255 - v) * (f - 1)))); }
    return '#' + ((1 << 24) + (c(r) << 16) + (c(g) << 8) + c(b)).toString(16).slice(1);
  }
  function edge(color) { return { stroke: shade(color, 0.66), 'stroke-width': 0.6, 'stroke-linejoin': 'round' }; }

  function rectZ(x, y, w, d, z) { return [P(x, y, z), P(x + w, y, z), P(x + w, y + d, z), P(x, y + d, z)]; }
  function quadX(x, a, b, z1, z2) { return [P(x, a, z1), P(x, b, z1), P(x, b, z2), P(x, a, z2)]; }
  function quadY(y, a, b, z1, z2) { return [P(a, y, z1), P(b, y, z1), P(b, y, z2), P(a, y, z2)]; }
  function ellZ(cx, cy, rx, ry, z) {
    var out = [];
    for (var i = 0; i < 24; i++) { var t = i / 24 * Math.PI * 2; out.push(P(cx + rx * Math.cos(t), cy + ry * Math.sin(t), z)); }
    return out;
  }
  // 墙面：y0 是右后墙（沿 x），x0 是左后墙（沿 y）
  function wp(wall, a, z) { return wall === 'y0' ? P(a, 0, z) : P(0, a, z); }
  function wallQuad(wall, a, b, z1, z2) { return [wp(wall, a, z1), wp(wall, b, z1), wp(wall, b, z2), wp(wall, a, z2)]; }
  function wallEll(wall, ca, cz, ra, rz) {
    var out = [];
    for (var i = 0; i < 24; i++) { var t = i / 24 * Math.PI * 2; out.push(wp(wall, ca + ra * Math.cos(t), cz + rz * Math.sin(t))); }
    return out;
  }
  function blob(parent, at, r, fill, extra) {
    var o = { cx: at[0].toFixed(1), cy: at[1].toFixed(1), r: r, fill: fill };
    if (extra) for (var k in extra) o[k] = extra[k];
    return el('circle', o, parent);
  }
  function leaf(parent, at, rx, ry, deg, fill) {
    var g = el('g', { transform: 'rotate(' + deg + ' ' + at[0].toFixed(1) + ' ' + at[1].toFixed(1) + ')' }, parent);
    el('ellipse', { cx: at[0].toFixed(1), cy: at[1].toFixed(1), rx: rx, ry: ry, fill: fill, stroke: shade(fill, 0.72), 'stroke-width': 0.6 }, g);
    seg(g, [at[0] - rx * 0.8, at[1]], [at[0] + rx * 0.8, at[1]], shade(fill, 0.8), 0.6);
  }

  // 实心方块：右前面（x+w）→ 左前面（y+d）→ 顶面；侧面叠一层上亮下暗，顶面前沿描一道高光
  function box(parent, x, y, w, d, h, color, z0) {
    z0 = z0 || 0; var z1 = z0 + h, e = edge(color);
    var R = [P(x + w, y, z0), P(x + w, y + d, z0), P(x + w, y + d, z1), P(x + w, y, z1)];
    var F = [P(x, y + d, z0), P(x + w, y + d, z0), P(x + w, y + d, z1), P(x, y + d, z1)];
    if (h > 0.5) {
      poly(parent, R, shade(color, 0.76), e);
      poly(parent, F, shade(color, 0.88), e);
      if (h > 4) { poly(parent, R, 'url(#fshade)'); poly(parent, F, 'url(#fshade)'); }
    }
    poly(parent, rectZ(x, y, w, d, z1), color, e);
    if (w > 0.12 && d > 0.12 && h > 1.5) {
      el('polyline', { points: pts([P(x, y + d, z1), P(x + w, y + d, z1), P(x + w, y, z1)]), fill: 'none', stroke: shade(color, 1.3), 'stroke-width': 0.8, 'stroke-linejoin': 'round' }, parent);
    }
  }
  // 竖着的圆柱（花盆、杯子、灯罩）：朝向观众的半边侧面 + 顶面
  function cyl(parent, cx, cy, r, z0, h, color) {
    var side = [], i, t;
    for (i = 0; i <= 14; i++) { t = -Math.PI / 4 + Math.PI * i / 14; side.push(P(cx + r * Math.cos(t), cy + r * Math.sin(t), z0)); }
    for (i = 14; i >= 0; i--) { t = -Math.PI / 4 + Math.PI * i / 14; side.push(P(cx + r * Math.cos(t), cy + r * Math.sin(t), z0 + h)); }
    if (h > 0.5) { poly(parent, side, shade(color, 0.82), edge(color)); if (h > 3) poly(parent, side, 'url(#fshade)'); }
    poly(parent, ellZ(cx, cy, r, r, z0 + h), color, edge(color));
  }

  // 家具的局部坐标：转过方向（rot）时把局部 x/y 对调，同一份画法两种朝向都能用
  function frame(f) {
    var r = !!f.rot;
    function m(lx, ly) { return r ? [f.x + ly, f.y + lx] : [f.x + lx, f.y + ly]; }
    var F = {
      W: r ? f.d : f.w, D: r ? f.w : f.d,
      P: function (lx, ly, z) { var q = m(lx, ly); return P(q[0], q[1], z); },
      box: function (g, lx, ly, lw, ld, h, color, z0) {
        var q = m(lx, ly);
        if (r) box(g, q[0], q[1], ld, lw, h, color, z0); else box(g, q[0], q[1], lw, ld, h, color, z0);
      },
      cyl: function (g, cx, cy, rr, z0, h, color) { var q = m(cx, cy); cyl(g, q[0], q[1], rr, z0, h, color); },
      rect: function (lx, ly, lw, ld, z) { return [F.P(lx, ly, z), F.P(lx + lw, ly, z), F.P(lx + lw, ly + ld, z), F.P(lx, ly + ld, z)]; },
      quadX: function (lx, a, b, z1, z2) { return [F.P(lx, a, z1), F.P(lx, b, z1), F.P(lx, b, z2), F.P(lx, a, z2)]; },
      quadY: function (ly, a, b, z1, z2) { return [F.P(a, ly, z1), F.P(b, ly, z1), F.P(b, ly, z2), F.P(a, ly, z2)]; },
      ellZ: function (cx, cy, rx, ry, z) {
        var out = [];
        for (var i = 0; i < 24; i++) { var t = i / 24 * Math.PI * 2; out.push(F.P(cx + rx * Math.cos(t), cy + ry * Math.sin(t), z)); }
        return out;
      },
      ellY: function (ly, ca, cz, ra, rz) {
        var out = [];
        for (var i = 0; i < 24; i++) { var t = i / 24 * Math.PI * 2; out.push(F.P(ca + ra * Math.cos(t), ly, cz + rz * Math.sin(t))); }
        return out;
      },
      legs: function (g, lx, ly, lw, ld, h, color) {
        var s = 0.07;
        F.box(g, lx + 0.04, ly + 0.04, s, s, h, color);
        F.box(g, lx + lw - s - 0.04, ly + 0.04, s, s, h, color);
        F.box(g, lx + 0.04, ly + ld - s - 0.04, s, s, h, color);
        F.box(g, lx + lw - s - 0.04, ly + ld - s - 0.04, s, s, h, color);
      }
    };
    return F;
  }

  // ── 小物件 ─────────────────────────────────────────────────
  function whale(g, c) {
    el('ellipse', { cx: c[0], cy: c[1], rx: 12, ry: 7.5, fill: '#5f94da', stroke: '#3f6fae', 'stroke-width': 0.7 }, g);
    poly(g, [[c[0] + 10, c[1] - 1], [c[0] + 19, c[1] - 8], [c[0] + 18, c[1] + 3]], '#5f94da', { stroke: '#3f6fae', 'stroke-width': 0.7 });
    el('ellipse', { cx: c[0] - 1, cy: c[1] + 3, rx: 8, ry: 3.4, fill: '#eaf4ff' }, g);
    blob(g, [c[0] - 6.5, c[1] - 1.5], 1.3, '#1d2b44');
    blob(g, [c[0] - 4.5, c[1] + 1.5], 1.6, '#f7a7b8', { opacity: 0.8 });
  }
  function bush(g, c, scale, greens) {
    var L = [[-10, -6, 7, 3.6, -30], [9, -8, 7, 3.6, 25], [-3, -14, 7, 3.4, -80], [4, -3, 6, 3, 10], [-12, 2, 6, 3, -10], [12, 1, 6, 3, 15]];
    L.forEach(function (l, i) { leaf(g, [c[0] + l[0] * scale, c[1] + l[1] * scale], l[2] * scale, l[3] * scale, l[4], greens[i % greens.length]); });
  }
  var GREENS = ['#4f9a5a', '#62b06b', '#3f8a4f', '#74c27c'];

  // ── 家具 ───────────────────────────────────────────────────
  var KIND = {
    bed: function (g, f, F) {
      var W = F.W, D = F.D, wood = '#b88c62';
      F.legs(g, 0, 0, W, D, 4, shade(wood, 0.72));
      F.box(g, 0, 0, W, D, 6, wood, 4);
      F.box(g, 0, 0, 0.16, D, 40, wood);
      F.box(g, -0.02, -0.02, 0.2, D + 0.04, 3, shade(wood, 1.12), 40);
      F.box(g, 0.06, 0.06, W - 0.12, D - 0.12, 7, f.color, 10);
      F.box(g, 0.24, 0.2, 0.5, D / 2 - 0.28, 6, '#ffffff', 17);
      F.box(g, 0.24, D / 2 + 0.08, 0.5, D / 2 - 0.28, 6, '#fdeef1', 17);
      F.box(g, 0.92, 0.03, W - 0.97, D - 0.06, 4, '#a9d1e6', 17);
      F.box(g, 0.92, 0.03, 0.24, D - 0.06, 5, '#eef7fb', 17);
      for (var t = 1.4; t < W - 0.12; t += 0.32) seg(g, F.P(t, 0.05, 21), F.P(t, D - 0.05, 21), 'rgba(255,255,255,.45)', 0.8);
      whale(g, F.P(1.5, D * 0.42, 24));
    },
    nightstand: function (g, f, F) {
      var W = F.W, D = F.D, h = f.h, c = f.color;
      F.box(g, 0, 0, W, D, h, c);
      seg(g, F.P(0.04, D, h * 0.55), F.P(W - 0.04, D, h * 0.55), shade(c, 0.7), 0.8);
      blob(g, F.P(W / 2, D, h * 0.78), 1.4, '#7a5c40');
      F.box(g, 0.06, 0.06, 0.18, 0.26, 2, '#c0504d', h);
      F.cyl(g, W * 0.62, D * 0.55, 0.09, h, 2, '#8a7660');
      F.box(g, W * 0.62 - 0.02, D * 0.55 - 0.02, 0.04, 0.04, 11, '#8a7660', h + 2);
      F.cyl(g, W * 0.62, D * 0.55, 0.16, h + 11, 9, '#fbeed2');
    },
    desk: function (g, f, F) {
      var W = F.W, D = F.D, h = f.h, c = f.color;
      F.legs(g, 0, 0, W, D, h - 4, shade(c, 0.75));
      F.box(g, W - 0.72, 0.06, 0.66, D - 0.12, h - 8, shade(c, 0.96), 4);
      seg(g, F.P(W - 0.68, D - 0.06, h * 0.45), F.P(W - 0.1, D - 0.06, h * 0.45), shade(c, 0.66), 0.8);
      blob(g, F.P(W - 0.39, D - 0.06, h * 0.7), 1.3, '#6b5442');
      blob(g, F.P(W - 0.39, D - 0.06, h * 0.25), 1.3, '#6b5442');
      F.box(g, 0, 0, W, D, 4, c, h - 4);
      // 书、显示器、键盘、杯子、笔筒、台灯
      F.box(g, 0.1, 0.1, 0.36, 0.26, 3, '#d9534f', h);
      F.box(g, 0.12, 0.12, 0.32, 0.22, 3, '#5b8bd0', h + 3);
      F.box(g, 0.11, 0.11, 0.34, 0.24, 3, '#f0c05a', h + 6);
      F.box(g, 0.95, 0.22, 0.22, 0.14, 6, '#5a616b', h);
      F.box(g, 0.5, 0.17, 1.1, 0.08, 32, '#353c48', h + 5);
      var scr = F.quadY(0.25, 0.56, 1.54, h + 9, h + 34);
      poly(g, scr, ctx.screenOn ? '#9be3ff' : '#25313f', ctx.screenOn ? { 'class': 'flicker' } : null);
      if (ctx.screenOn) {
        for (var i = 0; i < 4; i++) seg(g, F.P(0.66, 0.25, h + 29 - i * 5), F.P(0.66 + 0.25 + (i % 3) * 0.2, 0.25, h + 29 - i * 5), 'rgba(40,90,120,.55)', 1.2);
      } else {
        seg(g, F.P(0.7, 0.25, h + 30), F.P(1.0, 0.25, h + 13), 'rgba(255,255,255,.12)', 3);
      }
      F.box(g, 0.6, 0.5, 0.84, 0.25, 2, '#eeeef1', h);
      F.box(g, 1.55, 0.55, 0.1, 0.15, 2, '#f4f4f6', h);
      F.cyl(g, 0.32, 0.66, 0.08, h, 8, '#ffffff');
      el('ellipse', { cx: F.P(0.42, 0.66, h + 4)[0], cy: F.P(0.42, 0.66, h + 4)[1], rx: 2.4, ry: 3, fill: 'none', stroke: '#e3e3e3', 'stroke-width': 1.4 }, g);
      F.cyl(g, 1.85, 0.68, 0.06, h, 9, '#8fb8d8');
      var pc = F.P(1.85, 0.68, h + 9);
      seg(g, pc, [pc[0] - 3, pc[1] - 8], '#f0c05a', 1.4); seg(g, pc, [pc[0] + 2, pc[1] - 9], '#d9534f', 1.4); seg(g, pc, [pc[0] + 4, pc[1] - 6], '#4f81bd', 1.4);
      F.cyl(g, W - 0.34, 0.24, 0.1, h, 2, '#6b5b4b');
      F.box(g, W - 0.36, 0.22, 0.04, 0.04, 24, '#6b5b4b', h + 2);
      F.cyl(g, W - 0.34, 0.24, 0.15, h + 24, 9, '#f6e0a6');
    },
    stool: function (g, f, F) {
      var W = F.W, D = F.D, h = f.h, c = shade(f.color, 0.8);
      F.box(g, 0.08, 0.08, 0.06, 0.06, h - 3, c); F.box(g, W - 0.14, 0.08, 0.06, 0.06, h - 3, c);
      F.box(g, 0.08, D - 0.14, 0.06, 0.06, h - 3, c); F.box(g, W - 0.14, D - 0.14, 0.06, 0.06, h - 3, c);
      F.cyl(g, W / 2, D / 2, W / 2, h - 3, 3, f.color);
    },
    pothos: function (g, f, F) {
      var W = F.W, D = F.D, h = f.h;
      F.cyl(g, W / 2, D / 2, W * 0.42, 0, h, f.color);
      F.cyl(g, W / 2, D / 2, W * 0.45, h - 3, 3, shade(f.color, 1.06));
      var c = F.P(W / 2, D / 2, h + 2);
      el('path', { d: 'M' + c[0] + ',' + c[1] + ' q12,4 14,20 t6,22', stroke: '#4f8a4f', 'stroke-width': 1.1, fill: 'none' }, g);
      [[8, 6], [13, 14], [15, 24], [19, 33], [21, 41]].forEach(function (o, i) { leaf(g, [c[0] + o[0], c[1] + o[1]], 4.2, 2.4, 30 + i * 20, GREENS[i % 4]); });
      bush(g, [c[0], c[1] - 4], 1, GREENS);
    },
    rug: function (g, f, F) {
      var W = F.W, D = F.D, c = f.color;
      poly(g, F.rect(0, 0, W, D, 0.5), c, edge(c));
      poly(g, F.rect(0.12, 0.12, W - 0.24, D - 0.24, 0.6), 'none', { stroke: shade(c, 1.4), 'stroke-width': 2 });
      if (W > 1.2 && D > 1) {
        poly(g, [F.P(W / 2, 0.3, 0.6), F.P(W - 0.4, D / 2, 0.6), F.P(W / 2, D - 0.3, 0.6), F.P(0.4, D / 2, 0.6)], shade(c, 1.18), { stroke: shade(c, 0.85), 'stroke-width': 0.7 });
        poly(g, [F.P(W / 2, 0.6, 0.7), F.P(W - 0.8, D / 2, 0.7), F.P(W / 2, D - 0.6, 0.7), F.P(0.8, D / 2, 0.7)], shade(c, 0.9));
        for (var t = 0.1; t < D - 0.05; t += 0.1) {
          seg(g, F.P(0, t, 0.5), F.P(-0.08, t, 0.5), shade(c, 1.3), 0.8);
          seg(g, F.P(W, t, 0.5), F.P(W + 0.08, t, 0.5), shade(c, 1.3), 0.8);
        }
      } else {
        for (var s = 0.15; s < W - 0.1; s += 0.15) seg(g, F.P(s, 0.1, 0.6), F.P(s, D - 0.1, 0.6), shade(c, 0.88), 0.7);
      }
    },
    beanbag: function (g, f, F) {
      var W = F.W, D = F.D, h = f.h, c = f.color;
      F.cyl(g, W / 2, D / 2, W * 0.47, 0, h * 0.55, shade(c, 0.95));
      poly(g, F.ellZ(W / 2 - 0.03, D / 2 - 0.03, W * 0.42, D * 0.4, h), c, edge(c));
      poly(g, F.ellZ(W / 2 - 0.12, D / 2 - 0.12, W * 0.2, D * 0.16, h + 1), shade(c, 1.12));
      seg(g, F.P(W * 0.2, D * 0.5, h), F.P(W * 0.75, D * 0.45, h * 0.7), shade(c, 0.82), 0.8);
    },
    shelf: function (g, f, F) {
      var W = F.W, D = F.D, h = f.h, c = f.color;
      F.box(g, 0, 0, W, D, h, c);
      poly(g, F.quadX(W + 0.001, 0.06, D - 0.06, 4, h - 4), shade(c, 0.5));
      var cols = ['#c0504d', '#4f81bd', '#e2b44d', '#7aa35a', '#8064a2', '#e6e0d4', '#d98c5f'], k = 0;
      for (var row = 0; row < 3; row++) {
        var z = 4 + row * 25;
        poly(g, F.quadX(W + 0.002, 0.06, D - 0.06, z, z + 3), shade(c, 1.05));
        var t = 0.1;
        while (t < D - 0.2) {
          if (row === 1 && t > D * 0.62 && t < D * 0.62 + 0.2) {   // 中间一层留一格放小盆栽
            F.cyl(g, W - 0.2, t + 0.12, 0.08, z + 3, 7, '#e8dccb');
            bush(g, F.P(W - 0.2, t + 0.12, z + 12), 0.45, GREENS);
            t += 0.34; continue;
          }
          var bw = 0.09 + (k % 3) * 0.03, hh = 13 + ((k * 7) % 6);
          poly(g, F.quadX(W + 0.003, t, t + bw, z + 3, z + 3 + hh), cols[k % cols.length], { stroke: 'rgba(0,0,0,.18)', 'stroke-width': 0.5 });
          t += bw + 0.015; k++;
        }
      }
      F.box(g, 0.12, 0.3, 0.36, 0.5, 9, '#e9d3a8', h);
      F.cyl(g, W / 2, D - 0.35, 0.1, h, 8, '#ffffff');
      bush(g, F.P(W / 2, D - 0.35, h + 12), 0.55, GREENS);
    },
    sink: function (g, f, F) {
      var W = F.W, D = F.D, h = f.h;
      F.box(g, 0.02, 0, W - 0.04, D - 0.02, h - 4, '#d9bf9b');
      seg(g, F.P(W / 2, D - 0.02, 4), F.P(W / 2, D - 0.02, h - 7), '#b89c78', 0.8);
      blob(g, F.P(W / 2 - 0.08, D - 0.02, h - 11), 1.2, '#7a6450'); blob(g, F.P(W / 2 + 0.08, D - 0.02, h - 11), 1.2, '#7a6450');
      F.box(g, 0, 0, W, D, 4, '#f9fafb', h - 4);
      poly(g, F.ellZ(W / 2, D / 2 + 0.05, W * 0.3, D * 0.3, h + 0.1), '#d6e2e8', { stroke: '#b9c7ce', 'stroke-width': 0.7 });
      poly(g, F.ellZ(W / 2, D / 2 + 0.07, W * 0.18, D * 0.16, h + 0.2), '#c3d2d9');
      F.box(g, W / 2 - 0.03, 0.05, 0.06, 0.06, 12, '#b8c2c8', h);
      F.box(g, W / 2 - 0.03, 0.05, 0.06, 0.2, 3, '#b8c2c8', h + 10);
      F.cyl(g, 0.15, 0.2, 0.06, h, 8, '#f2b8c6');
      seg(g, F.P(0.15, 0.2, h + 8), F.P(0.12, 0.2, h + 15), '#6cc0e0', 1.4);
      F.box(g, W - 0.26, 0.14, 0.15, 0.1, 3, '#f6e3a8', h);
    },
    toilet: function (g, f, F) {
      var W = F.W, D = F.D, h = f.h, c = f.color;
      F.box(g, 0.08, 0, W - 0.16, 0.24, h + 18, '#eef1f3');
      F.box(g, 0.06, -0.01, W - 0.12, 0.27, 2, '#ffffff', h + 18);
      F.box(g, 0.12, 0.22, W - 0.24, D - 0.27, h - 2, shade(c, 0.97));
      poly(g, F.ellZ(W / 2, 0.22 + (D - 0.25) / 2, (W - 0.2) / 2, (D - 0.25) / 2, h), '#ffffff', edge(c));
      poly(g, F.ellZ(W / 2, 0.24 + (D - 0.25) / 2, (W - 0.2) / 3.2, (D - 0.25) / 3.4, h + 0.1), '#d7e0e5');
    },
    tub: function (g, f, F) {
      var W = F.W, D = F.D, h = f.h, c = f.color;
      F.box(g, 0, 0, W, D, h, c);
      poly(g, F.rect(0.1, 0.1, W - 0.2, D - 0.2, h + 0.1), '#d9e5ea');
      poly(g, F.rect(0.13, 0.13, W - 0.26, D - 0.26, h + 0.2), 'rgba(140,200,232,.8)');
      [[0.3, 0.5, 3], [0.6, 0.9, 2.4], [0.4, 1.3, 2.8], [0.7, 1.55, 2]].forEach(function (b) { blob(g, F.P(b[0], b[1], h + 1), b[2], 'rgba(255,255,255,.85)'); });
      var d0 = F.P(W * 0.5, D * 0.62, h + 2);
      blob(g, d0, 3.4, '#ffd44d'); blob(g, [d0[0] - 2.5, d0[1] - 3.5], 2.2, '#ffd44d');
      poly(g, [[d0[0] - 4.5, d0[1] - 3.8], [d0[0] - 7, d0[1] - 3], [d0[0] - 4.5, d0[1] - 2.6]], '#ff9a3c');
      F.box(g, W / 2 - 0.04, 0.02, 0.08, 0.1, 12, '#b8c2c8', h);
      poly(g, F.quadX(W + 0.003, D * 0.5, D * 0.82, h - 16, h + 0.5), '#f6c9c0', { stroke: '#e0aaa0', 'stroke-width': 0.6 });
      poly(g, F.rect(W - 0.12, D * 0.5, 0.13, D * 0.32, h + 0.6), '#f9d6ce');
    },
    washer: function (g, f, F) {
      var W = F.W, D = F.D, h = f.h, c = f.color;
      F.box(g, 0, 0, W, D, h, c);
      poly(g, F.quadY(D + 0.002, 0.04, W - 0.04, h - 8, h - 2), '#d7dde0');
      blob(g, F.P(W - 0.15, D, h - 5), 1.6, '#7fa9c6');
      poly(g, F.ellY(D + 0.003, W / 2, h * 0.42, W * 0.33, h * 0.27), '#c3ccd2', { stroke: '#a6b1b8', 'stroke-width': 0.7 });
      poly(g, F.ellY(D + 0.004, W / 2, h * 0.42, W * 0.24, h * 0.2), '#7ea7c4');
      seg(g, F.P(W * 0.38, D, h * 0.5), F.P(W * 0.48, D, h * 0.58), 'rgba(255,255,255,.6)', 1.2);
      F.box(g, 0.1, 0.1, 0.42, 0.3, 4, '#9cc7de', h);
      F.box(g, 0.12, 0.12, 0.38, 0.26, 3, '#f6d38b', h + 4);
    },
    basin: function (g, f, F) {
      var W = F.W, D = F.D, h = f.h;
      F.cyl(g, W / 2, D / 2, W * 0.48, 0, h, f.color);
      poly(g, F.ellZ(W / 2, D / 2, W * 0.4, D * 0.4, h + 0.1), '#d3ecf8');
      blob(g, F.P(W * 0.4, D * 0.45, h + 1), 1.5, 'rgba(255,255,255,.9)');
    },
    counter: function (g, f, F) {
      var W = F.W, D = F.D, h = f.h, c = f.color;
      F.box(g, 0, 0, W, D, h - 4, c);
      poly(g, F.quadY(D + 0.002, 0, W, 0, 3), shade(c, 0.6));
      for (var t = 0.58; t < W - 0.1; t += 0.58) seg(g, F.P(t, D + 0.002, 4), F.P(t, D + 0.002, h - 6), shade(c, 0.72), 0.8);
      for (var u = 0.29; u < W; u += 0.58) seg(g, F.P(u - 0.08, D + 0.003, h - 10), F.P(u + 0.08, D + 0.003, h - 10), '#9a8f80', 1.4);
      F.box(g, -0.02, 0, W + 0.02, D + 0.03, 4, '#cfae86', h - 4);
      // 罐子、水槽、砧板、电磁炉上的锅和水壶
      F.cyl(g, 1.25, 0.14, 0.07, h, 10, '#e9d8b4'); F.cyl(g, 1.45, 0.14, 0.07, h, 8, '#c9e0c4'); F.cyl(g, 1.65, 0.14, 0.07, h, 12, '#f2c9c0');
      poly(g, F.rect(0.28, 0.14, 0.82, 0.58, h + 0.1), '#c3cdd2', edge('#c3cdd2'));
      poly(g, F.rect(0.34, 0.2, 0.7, 0.46, h + 0.2), '#a9b6bc');
      F.box(g, 0.66, 0.06, 0.06, 0.06, 13, '#aab4bb', h);
      F.box(g, 0.66, 0.06, 0.06, 0.22, 3, '#aab4bb', h + 11);
      F.box(g, 1.25, 0.32, 0.55, 0.38, 1.5, '#e2bf8f', h);
      blob(g, F.P(1.45, 0.5, h + 3), 3, '#e0533f'); seg(g, F.P(1.6, 0.4, h + 2), F.P(1.75, 0.45, h + 2), '#5aa05a', 2);
      poly(g, F.rect(2.05, 0.12, 1.2, 0.68, h + 0.1), '#2b2f36', edge('#2b2f36'));
      poly(g, F.ellZ(2.35, 0.46, 0.2, 0.2, h + 0.2), 'none', { stroke: '#5b616b', 'stroke-width': 0.8 });
      F.cyl(g, 2.35, 0.46, 0.17, h, 10, '#d9534f');
      poly(g, F.ellZ(2.35, 0.46, 0.15, 0.15, h + 10.2), shade('#d9534f', 1.15));
      blob(g, F.P(2.35, 0.46, h + 12), 1.5, '#333');
      F.cyl(g, 2.92, 0.46, 0.13, h, 13, '#ece6da');
      var sp = F.P(3.05, 0.46, h + 9); seg(g, sp, [sp[0] + 6, sp[1] - 4], '#d3cbbd', 2.2);
    },
    fridge: function (g, f, F) {
      var W = F.W, D = F.D, h = f.h, c = f.color, zc = h * 0.62;
      F.box(g, 0, 0, W, D, h, c);
      seg(g, F.P(0, D + 0.002, zc), F.P(W, D + 0.002, zc), shade(c, 0.65), 1.4);
      seg(g, F.P(W - 0.14, D + 0.003, zc + 8), F.P(W - 0.14, D + 0.003, zc + 24), '#8a969c', 2.2);
      seg(g, F.P(W - 0.14, D + 0.003, zc - 6), F.P(W - 0.14, D + 0.003, zc - 20), '#8a969c', 2.2);
      blob(g, F.P(0.25, D + 0.003, zc + 16), 2.4, '#e2b44d');
      blob(g, F.P(0.45, D + 0.003, zc + 22), 2.4, '#6cc0e0');
      poly(g, F.quadY(D + 0.003, 0.3, 0.62, zc - 22, zc - 6), '#ffffff', { stroke: '#d0d0d0', 'stroke-width': 0.5 });
      poly(g, F.quadY(D + 0.004, 0.34, 0.58, zc - 18, zc - 10), '#9cc7de');
      F.box(g, 0.15, 0.15, 0.55, 0.45, 8, '#c9a66b', h);
      blob(g, F.P(0.35, 0.35, h + 10), 3, '#f08a3c'); blob(g, F.P(0.5, 0.38, h + 10), 3, '#e94b3c');
    },
    table: function (g, f, F) {
      var W = F.W, D = F.D, h = f.h, c = f.color;
      F.legs(g, 0.05, 0.05, W - 0.1, D - 0.1, h - 3, shade(c, 0.74));
      F.box(g, 0, 0, W, D, 3, c, h - 3);
      if (f.props === 'fruit') {
        poly(g, F.ellZ(W / 2, D / 2, 0.24, 0.24, h + 0.5), '#ffffff', edge('#dddddd'));
        poly(g, F.ellZ(W / 2, D / 2, 0.17, 0.17, h + 2), '#f3f3f3');
        blob(g, F.P(W / 2 - 0.06, D / 2, h + 5), 3.6, '#f08a3c'); blob(g, F.P(W / 2 + 0.06, D / 2 - 0.05, h + 5), 3.6, '#e94b3c');
        blob(g, F.P(W / 2 + 0.02, D / 2 + 0.08, h + 5), 3.4, '#9ccc4f');
        F.box(g, 0.15, D - 0.42, 0.35, 0.3, 0.6, '#f4e7cf', h);
        F.cyl(g, W - 0.3, D - 0.3, 0.07, h, 7, '#ffffff');
      } else if (f.props === 'tea') {
        F.box(g, 0.12, 0.12, 0.42, 0.3, 2.5, '#5b8bd0', h);
        F.cyl(g, W / 2 + 0.1, D / 2, 0.13, h, 10, '#f3efe6');
        blob(g, F.P(W / 2 + 0.1, D / 2, h + 12), 1.8, '#c9a66b');
        F.cyl(g, W - 0.3, D / 2 + 0.1, 0.07, h, 5, '#ffffff');
      }
    },
    chair: function (g, f, F) {
      var W = F.W, D = F.D, h = f.h, c = f.color;
      F.legs(g, 0, 0, W, D, h - 2, shade(c, 0.72));
      if (f.back === 'x0') F.box(g, 0, 0, 0.06, D, 22, c, h);
      if (f.back === 'y0') F.box(g, 0, 0, W, 0.06, 22, c, h);
      F.box(g, 0, 0, W, D, 2, c, h - 2);
      F.box(g, 0.06, 0.06, W - 0.12, D - 0.12, 2, f.cushion || '#f6d38b', h);
      if (f.back === 'x1') F.box(g, W - 0.06, 0, 0.06, D, 22, c, h);
      if (f.back === 'y1') F.box(g, 0, D - 0.06, W, 0.06, 22, c, h);
    },
    rattan: function (g, f, F) {
      var W = F.W, D = F.D, h = f.h, c = f.color;
      F.box(g, 0, 0, W, 0.2, 46, shade(c, 0.96));
      for (var t = 0.08; t < W; t += 0.12) seg(g, F.P(t, 0.2, 2), F.P(t, 0.2, 44), shade(c, 0.78), 0.7);
      for (var z = 8; z < 46; z += 8) seg(g, F.P(0.02, 0.2, z), F.P(W - 0.02, 0.2, z), shade(c, 0.82), 0.6);
      F.box(g, 0, 0, 0.15, D, 28, shade(c, 0.93));
      F.box(g, 0.15, 0.2, W - 0.3, D - 0.2, h, c);
      F.box(g, 0.2, 0.25, W - 0.4, D - 0.35, 4, '#efd9ad', h);
      F.box(g, 0.32, 0.22, 0.42, 0.12, 14, '#9cc7de', h + 4);
      F.box(g, W - 0.15, 0, 0.15, D, 28, shade(c, 0.93));
    },
    roundtable: function (g, f, F) {
      var W = F.W, D = F.D, h = f.h, c = f.color;
      F.cyl(g, W / 2, D / 2, 0.18, 0, 1.5, '#8a7660');
      F.box(g, W / 2 - 0.03, D / 2 - 0.03, 0.06, 0.06, h - 2, '#8a7660');
      F.cyl(g, W / 2, D / 2, W / 2, h - 2, 2, c);
      poly(g, F.ellZ(W / 2 - 0.05, D / 2, 0.11, 0.11, h + 0.3), '#ffffff', edge('#dddddd'));
      F.cyl(g, W / 2 - 0.05, D / 2, 0.065, h, 5, '#ffffff');
      poly(g, F.ellZ(W / 2 - 0.05, D / 2, 0.05, 0.05, h + 5.1), '#b07a4a');
      F.box(g, W / 2 + 0.06, D / 2 - 0.2, 0.18, 0.22, 2, '#e9d3a8', h);
    },
    clothesline: function (g, f, F) {
      var len = F.D, ph = 74;
      F.box(g, -0.04, -0.04, 0.08, 0.08, ph, '#8a8070');
      F.box(g, -0.04, len - 0.04, 0.08, 0.08, ph, '#8a8070');
      var ta = F.P(0, 0, ph - 2), tb = F.P(0, len, ph - 2);
      el('path', { d: 'M' + ta[0] + ',' + ta[1] + ' Q' + ((ta[0] + tb[0]) / 2) + ',' + ((ta[1] + tb[1]) / 2 + 9) + ' ' + tb[0] + ',' + tb[1], stroke: '#776d60', 'stroke-width': 1.2, fill: 'none' }, g);
      var cloth = [['#f2b8c6', 0.5, 26, 0.5], ['#ffffff', 1.25, 34, 0.55], ['#9cc7de', 2.1, 22, 0.45], ['#f6d38b', 2.8, 18, 0.35]];
      cloth.forEach(function (c) {
        var t = c[1]; if (t + c[3] > len) return;
        var mid = 1 - Math.pow((t + c[3] / 2) / len * 2 - 1, 2), top = ph - 3 - mid * 8;
        poly(g, F.quadX(0, t, t + c[3], top - c[2], top), c[0], { stroke: shade(c[0], 0.8), 'stroke-width': 0.6 });
        blob(g, F.P(0, t + 0.06, top), 1.4, '#c0504d'); blob(g, F.P(0, t + c[3] - 0.06, top), 1.4, '#c0504d');
      });
    },
    bigplant: function (g, f, F) {
      var W = F.W, D = F.D, h = f.h;
      F.cyl(g, W / 2, D / 2, W * 0.42, 0, h, f.color);
      F.cyl(g, W / 2, D / 2, W * 0.46, h - 3, 3, shade(f.color, 1.05));
      poly(g, F.ellZ(W / 2, D / 2, W * 0.38, W * 0.38, h + 0.1), '#5a4434');
      var c = F.P(W / 2, D / 2, h);
      var L = [[-22, -40, 14, 6.5, -35], [20, -46, 15, 7, 30], [-8, -62, 13, 6, -75], [12, -28, 13, 6, 20], [-26, -22, 12, 5.5, -15], [26, -20, 12, 5.5, 18], [3, -72, 11, 5.5, 85], [-14, -52, 12, 5.5, -55]];
      L.forEach(function (l, i) {
        seg(g, c, [c[0] + l[0] * 0.75, c[1] + l[1] * 0.75], '#4a7c48', 1.1);
        leaf(g, [c[0] + l[0], c[1] + l[1]], l[2], l[3], l[4], GREENS[i % 4]);
      });
    },
    flowers: function (g, f, F) {
      var W = F.W, D = F.D, h = f.h;
      F.cyl(g, W / 2, D / 2, W * 0.42, 0, h, f.color);
      var c = F.P(W / 2, D / 2, h + 4);
      bush(g, c, 0.7, GREENS);
      [[-6, -8, '#f7a7b8'], [5, -10, '#ffffff'], [0, -14, '#f6d38b'], [8, -4, '#f7a7b8'], [-8, -2, '#b9a2e6']].forEach(function (p0) {
        blob(g, [c[0] + p0[0], c[1] + p0[1]], 2.6, p0[2], { stroke: shade(p0[2], 0.8), 'stroke-width': 0.4 });
        blob(g, [c[0] + p0[0], c[1] + p0[1]], 0.9, '#e2a53c');
      });
    },
    succulent: function (g, f, F) {
      var W = F.W, D = F.D, h = f.h;
      F.cyl(g, W / 2, D / 2, W * 0.42, 0, h, f.color);
      var c = F.P(W / 2, D / 2, h + 3);
      for (var i = 0; i < 8; i++) leaf(g, [c[0] + Math.cos(i * 0.785) * 4, c[1] + Math.sin(i * 0.785) * 2 - 1], 4, 2, i * 45, i % 2 ? '#8cc49a' : '#a3d1a8');
      blob(g, [c[0], c[1] - 2], 2.2, '#b9dfbd');
    },
    sofa: function (g, f, F) {
      var W = F.W, D = F.D, h = f.h, c = f.color, arm = 0.26;
      F.legs(g, 0.02, 0.02, W - 0.04, D - 0.04, 4, '#6b5442');
      F.box(g, 0, 0, W, 0.3, 34, shade(c, 0.9), 4);
      F.box(g, 0, 0, arm, D, 22, shade(c, 0.95), 4);
      F.box(g, arm, 0.3, W - arm * 2, D - 0.3, h - 10, shade(c, 0.86), 4);
      var half = (W - arm * 2) / 2;
      F.box(g, arm + 0.03, 0.31, half - 0.05, 0.2, 16, shade(c, 1.06), h);
      F.box(g, arm + half + 0.02, 0.31, half - 0.05, 0.2, 16, shade(c, 1.06), h);
      F.box(g, arm + 0.03, 0.34, half - 0.05, D - 0.38, 6, shade(c, 1.1), h - 6);
      F.box(g, arm + half + 0.02, 0.34, half - 0.05, D - 0.38, 6, shade(c, 1.1), h - 6);
      F.box(g, arm + 0.12, 0.5, 0.42, 0.14, 14, '#f2c9a0', h);
      F.box(g, W - arm - 0.6, 0.5, 0.42, 0.14, 14, '#f7e3b5', h);
      F.box(g, W - arm, 0, arm, D, 22, shade(c, 0.95), 4);
      F.box(g, W - arm - 0.02, 0.25, arm + 0.04, 0.55, 1.5, '#e8dcc6', 26);
      poly(g, F.quadX(W + 0.004, 0.25, 0.8, 10, 27.5), '#e8dcc6', edge('#e8dcc6'));
      for (var t = 0.33; t < 0.8; t += 0.1) seg(g, F.P(W + 0.005, t, 10), F.P(W + 0.005, t, 8), '#d8c8ae', 0.8);
    },
    lamp: function (g, f, F) {
      var W = F.W, D = F.D, h = f.h;
      F.cyl(g, W / 2, D / 2, 0.17, 0, 2, '#5e5045');
      F.box(g, W / 2 - 0.025, D / 2 - 0.025, 0.05, 0.05, h - 20, '#5e5045', 2);
      F.cyl(g, W / 2, D / 2, 0.25, h - 22, 22, f.color);
      poly(g, F.ellZ(W / 2, D / 2, 0.2, 0.2, h + 0.1), shade(f.color, 0.8));
    },
    roundrug: function (g, f, F) {
      var W = F.W, D = F.D, c = f.color;
      poly(g, F.ellZ(W / 2, D / 2, W / 2, D / 2, 0.5), c, edge(c));
      poly(g, F.ellZ(W / 2, D / 2, W * 0.4, D * 0.4, 0.6), 'none', { stroke: shade(c, 1.25), 'stroke-width': 3 });
      poly(g, F.ellZ(W / 2, D / 2, W * 0.28, D * 0.28, 0.6), 'none', { stroke: shade(c, 0.88), 'stroke-width': 1.5 });
      poly(g, F.ellZ(W / 2, D / 2, W * 0.14, D * 0.14, 0.6), shade(c, 1.15));
    },
    lowshelf: function (g, f, F) {
      var W = F.W, D = F.D, h = f.h, c = f.color;
      F.box(g, 0, 0, W, D, h, c);
      poly(g, F.quadY(D + 0.002, 0.05, W - 0.05, 3, h - 3), shade(c, 0.55));
      poly(g, F.quadY(D + 0.003, 0.05, W - 0.05, h / 2 - 1, h / 2 + 1), shade(c, 1.05));
      var cols = ['#4f81bd', '#e2b44d', '#c0504d', '#7aa35a', '#e6e0d4'];
      for (var i = 0; i < 6; i++) poly(g, F.quadY(D + 0.004, 0.1 + i * 0.075, 0.16 + i * 0.075, 3, 3 + 10 + (i % 3) * 1.5), cols[i % 5]);
      F.box(g, W - 0.45, 0.08, 0.36, 0.26, 7, '#e9d3a8', 3);
      // 柜子上：唱片机、相框、一小盆植物
      F.box(g, 0.08, 0.06, 0.42, 0.3, 4, '#5e5045', h);
      poly(g, F.ellZ(0.29, 0.21, 0.12, 0.12, h + 4.2), '#1e1e22');
      blob(g, F.P(0.29, 0.21, h + 4.5), 1.4, '#d9534f');
      F.box(g, 0.62, 0.12, 0.05, 0.2, 12, '#ffffff', h);
      poly(g, F.quadX(0.672, 0.14, 0.3, h + 2, h + 10), '#9cc7de');
      F.cyl(g, W - 0.18, D / 2, 0.08, h, 7, '#f2c9c0');
      bush(g, F.P(W - 0.18, D / 2, h + 10), 0.5, GREENS);
    },
    cushion: function (g, f, F) {
      var W = F.W, D = F.D, h = f.h, c = f.color;
      F.cyl(g, W / 2, D / 2, W * 0.48, 0, h, c);
      poly(g, F.ellZ(W / 2 - 0.04, D / 2 - 0.04, W * 0.3, D * 0.3, h + 0.5), shade(c, 1.12));
      blob(g, F.P(W / 2, D / 2, h + 1), 1.6, shade(c, 0.75));
    },
    cabinet: function (g, f, F) {
      var W = F.W, D = F.D, h = f.h, c = f.color;
      F.box(g, 0, 0, W, D, h, c);
      seg(g, F.P(W + 0.002, D / 2, 3), F.P(W + 0.002, D / 2, h - 3), shade(c, 0.62), 0.9);
      blob(g, F.P(W + 0.003, D / 2 - 0.08, h * 0.6), 1.3, '#7a5c40'); blob(g, F.P(W + 0.003, D / 2 + 0.08, h * 0.6), 1.3, '#7a5c40');
      F.box(g, 0.12, 0.15, 0.4, 0.3, 2, '#9a8f80', h);
      blob(g, F.P(0.3, 0.3, h + 3), 1.6, '#e2b44d');
      F.cyl(g, W / 2, D - 0.25, 0.09, h, 7, '#ffffff');
      bush(g, F.P(W / 2, D - 0.25, h + 11), 0.45, GREENS);
    }
  };

  function drawFurniture(f, selected) {
    var g = el('g', { 'class': 'fur' + (selected ? ' selected' : ''), 'data-id': f.id });
    var body = el('g', { 'class': 'box' }, g);
    var fn = KIND[f.kind];
    if (fn) fn(body, f, frame(f)); else box(body, f.x, f.y, f.w, f.d, f.h, f.color);
    el('title', null, g).textContent = f.name;
    return g;
  }

  // ── 光照 ───────────────────────────────────────────────────
  function lightOf(h) {
    var E = ctx.env;
    if (E && E.sky) {
      var gray = /overcast|rain|storm|snow|fog/.test(E.weather.kind), k = E.sky.phase;
      if (k === 'day') return gray ? { key: 'day', sky: ['#b4bec8', '#dfe4e8'], tint: '#55606b', a: E.weather.kind === 'cloudy' ? 0.04 : 0.1 } : { key: 'day', sky: E.weather.kind === 'cloudy' ? ['#b7d4ea', '#eaf2f8'] : ['#a9d8ff', '#e6f5ff'], tint: null, a: 0 };
      if (k === 'dusk' || k === 'dawn') return gray ? { key: k, sky: ['#a99a98', '#6f6f88'], tint: '#6d6680', a: 0.2 } : k === 'dusk' ? { key: 'dusk', sky: ['#f6a77f', '#7d6fae'], tint: '#ff9a62', a: 0.16 } : { key: 'dawn', sky: ['#f7c59f', '#9fb7e0'], tint: '#ffb37a', a: 0.1 };
      return { key: 'night', sky: gray ? ['#151b27', '#272e3c'] : ['#0c1636', '#22305e'], tint: '#16224a', a: 0.52 };
    }
    if (h >= 7 && h < 16.5) return { key: 'day', sky: ['#a9d8ff', '#e6f5ff'], tint: null, a: 0 };
    if (h >= 16.5 && h < 19) return { key: 'dusk', sky: ['#f6a77f', '#7d6fae'], tint: '#ff9a62', a: 0.16 };
    if (h >= 5 && h < 7) return { key: 'dawn', sky: ['#f7c59f', '#9fb7e0'], tint: '#ffb37a', a: 0.1 };
    return { key: 'night', sky: ['#0c1636', '#22305e'], tint: '#16224a', a: 0.52 };
  }

  // ── 地基、地板、软阴影 ─────────────────────────────────────
  // 房子不再悬在一片黑里（2026-10-31）：四周铺一圈草坪，前面两条边种上灌木和小花，房子底下压一层淡阴影
  function drawGround(layer, D) {
    layer.textContent = '';
    var m = 3.4, z = -BASE;
    var pts = function (arr) { return arr.map(function (q) { return q[0].toFixed(1) + ',' + q[1].toFixed(1); }).join(' '); };
    var corners = function (k) { return [P(-k, -k, z), P(D.W + k, -k, z), P(D.W + k, D.H + k, z), P(-k, D.H + k, z)]; };
    // 下雪天草坪盖白，下雨天颜色深一点
    var wk = ctx.env ? ctx.env.weather.kind : 'clear', snowy = wk === 'snow', wet = wk === 'rain' || wk === 'storm';
    var LAWN = snowy ? ['#dfe6e9', '#eef2f4', '#f6f8f9', '#e6ecee'] : wet ? ['#86b06b', '#9cc580', '#93bf78', '#a9d08f'] : ['#9cc77e', '#b4d995', '#a5cf86', '#c3e2a6'];
    el('polygon', { points: pts(corners(m + 0.8)), fill: LAWN[0], opacity: 0.55, filter: 'url(#softer)' }, layer);
    el('polygon', { points: pts(corners(m)), fill: LAWN[1], stroke: LAWN[0], 'stroke-width': 1 }, layer);
    // 草地上深浅不一的几块，看着不那么平
    var patch = function (x, y, r, c) { var p = P(x, y, z); el('ellipse', { cx: p[0], cy: p[1], rx: r * 26, ry: r * 13, fill: c, opacity: 0.5 }, layer); };
    patch(D.W + 1.6, D.H * 0.3, 1.4, LAWN[2]); patch(D.W * 0.25, D.H + 1.8, 1.6, LAWN[2]); patch(D.W * 0.7, D.H + 2.2, 1.2, LAWN[3]);
    // 门口一条石板路，从房子右前方通出去
    for (var i = 0; i < 6; i++) {
      var q = P(D.W + 0.4 + i * 0.55, D.H - 1.1 + (i % 2) * 0.12, z);
      el('ellipse', { cx: q[0], cy: q[1], rx: 15, ry: 7, fill: '#e7ddcc', stroke: '#cbbda6', 'stroke-width': 0.8 }, layer);
    }
    // 房子底下的影子
    var c = P(D.W / 2, D.H / 2, z);
    el('ellipse', { cx: c[0], cy: c[1] + 18, rx: (D.W + D.H) * 17, ry: (D.W + D.H) * 7, fill: 'rgba(40,60,30,.28)', filter: 'url(#softer)' }, layer);
    // 前面两条边上的灌木和小花（位置固定，不随机）
    var FL = ['#f7a7b8', '#ffffff', '#f6d38b', '#b9a2e6', '#f28a8a'];
    function bush(x, y, s, k) {
      var p = P(x, y, z);
      el('ellipse', { cx: p[0], cy: p[1] + 2, rx: 17 * s, ry: 7 * s, fill: 'rgba(40,70,30,.25)' }, layer);
      el('ellipse', { cx: p[0], cy: p[1] - 9 * s, rx: 15 * s, ry: 12 * s, fill: '#6fa55a' }, layer);
      el('ellipse', { cx: p[0] - 5 * s, cy: p[1] - 13 * s, rx: 9 * s, ry: 7 * s, fill: '#86bb6d' }, layer);
      for (var j = 0; j < 3; j++) el('circle', { cx: p[0] + (j - 1) * 7 * s, cy: p[1] - (8 + (j % 2) * 7) * s, r: 2.2 * s, fill: FL[(k + j) % FL.length] }, layer);
    }
    for (var bx = 0.8, k = 0; bx < D.W; bx += 2.6, k++) bush(bx, D.H + 1.0 + (k % 2) * 0.5, 0.9 + (k % 3) * 0.12, k);
    for (var by = 0.8, k2 = 1; by < D.H - 2; by += 2.4, k2++) bush(D.W + 1.0 + (k2 % 2) * 0.5, by, 0.85 + (k2 % 3) * 0.12, k2 + 2);
  }

  function roomFloor(g, r) {
    var i, j, x, k, a, b, jit;
    var line = shade(r.floor, 0.84);
    if (r.tile === 'wood' || r.tile === 'deck') {
      var along = r.tile === 'wood';            // 木地板沿 x 铺，户外木板沿 y 铺
      var rows = Math.round((along ? r.d : r.w) * (along ? 4 : 3)), rw = along ? 0.25 : 1 / 3;
      var span = along ? r.w : r.d, lens = [1.1, 1.5, 0.9, 1.8, 1.25];
      for (i = 0; i < rows; i++) {
        x = -((i * 0.37) % 1); k = 0;
        while (x < span) {
          a = Math.max(x, 0); b = Math.min(x + lens[(i + k) % 5], span);
          jit = 0.95 + (((i * 7 + k * 13) % 9) / 9) * 0.09;
          var q = along ? rectZ(r.x + a, r.y + i * rw, b - a, rw, 0) : rectZ(r.x + i * rw, r.y + a, rw, b - a, 0);
          poly(g, q, shade(r.floor, jit), { stroke: line, 'stroke-width': 0.5 });
          x += lens[(i + k) % 5]; k++;
        }
      }
    } else {
      var s = 0.5;
      for (j = 0; j < r.d / s; j++) {
        for (i = 0; i < r.w / s; i++) {
          var col = r.tile === 'check' && (i + j) % 2 ? r.floor2 : r.floor;
          jit = 0.97 + (((i * 5 + j * 11) % 7) / 7) * 0.05;
          poly(g, rectZ(r.x + i * s, r.y + j * s, s, s, 0), shade(col, jit), { stroke: shade(r.floor, 0.86), 'stroke-width': 0.6 });
        }
      }
    }
  }

  function drawFloor(layer, D) {
    layer.textContent = '';
    var W = D.W, H = D.H;
    // 地基：上面一圈地板截面，下面是深色底座
    poly(layer, quadX(W, -T, H, -BASE, 0), '#4f3f33');
    poly(layer, quadY(H, 0, W, -BASE, 0), '#5f4d3e');
    poly(layer, quadX(W, -T, H, -6, 0), '#b8956d');
    poly(layer, quadY(H, 0, W, -6, 0), '#c9a57c');
    seg(layer, P(0, H, -6), P(W, H, -6), 'rgba(0,0,0,.18)', 0.8);
    seg(layer, P(W, -T, -6), P(W, H, -6), 'rgba(0,0,0,.18)', 0.8);
    D.rooms.forEach(function (r) {
      var g = el('g', { 'class': 'room-floor', 'data-room': r.id }, layer);
      roomFloor(g, r);
      var at = P(r.x + 0.35, r.y + r.d - 0.3, 0);
      var t = el('text', { 'class': 'room-label', transform: 'translate(' + at[0].toFixed(1) + ',' + at[1].toFixed(1) + ') scale(1,.5) rotate(45)' }, g);
      t.textContent = r.name;
    });
    // 门洞的门槛
    D.partitions.forEach(function (p) {
      if (!p.gap || p.glass) return;
      var q = p.ax === 'x' ? rectZ(p.at - 0.08, p.gap[0], 0.16, p.gap[1] - p.gap[0], 0.3) : rectZ(p.gap[0], p.at - 0.08, p.gap[1] - p.gap[0], 0.16, 0.3);
      poly(layer, q, '#c79d72', { stroke: '#a77f58', 'stroke-width': 0.5, 'pointer-events': 'none' });
    });
  }

  function drawShadows(layer, D, FURN) {
    layer.textContent = '';
    var dark = 'rgba(52,34,18,';
    var wl = wallsOf(D);
    poly(layer, rectZ(0, 0, wl.y0[1], 0.32, 0), dark + '.22)');
    poly(layer, rectZ(0, 0, 0.32, wl.x0[1], 0), dark + '.22)');
    D.partitions.forEach(function (p) {
      if (p.glass) return;
      var spans = p.gap ? [[p.from, p.gap[0]], [p.gap[1], p.to]] : [[p.from, p.to]];
      spans.forEach(function (s) {
        var q = p.ax === 'x' ? rectZ(p.at, s[0], 0.3, s[1] - s[0], 0) : rectZ(s[0], p.at, s[1] - s[0], 0.3, 0);
        poly(layer, q, dark + '.16)');
      });
    });
    FURN.forEach(function (f) {
      if (f.hidden || f.h <= 1 || f.kind === 'clothesline' || f.walk) return;
      var k = Math.min(0.36, 0.16 + f.h / 320);
      poly(layer, rectZ(f.x + 0.03, f.y + 0.05, f.w + 0.07, f.d + 0.08, 0), dark + k.toFixed(2) + ')');
    });
  }

  // ── 墙 ─────────────────────────────────────────────────────
  function wainscot(g, wall, from, to) {
    var Q = function (a, b, z1, z2) { return wallQuad(wall, a, b, z1, z2); };
    poly(g, Q(from, to, 0, 38), wall === 'y0' ? '#efe2cf' : '#e5d6c0');
    for (var a = from + 0.12; a < to - 0.5; a += 0.72) poly(g, Q(a, a + 0.6, 9, 31), 'none', { stroke: wall === 'y0' ? '#dfcdb3' : '#d4c2a8', 'stroke-width': 0.8 });
    if (wall === 'y0') box(g, from, 0, to - from, 0.05, 3, '#fbf6ee', 38);
    else box(g, 0, from, 0.05, to - from, 3, '#f4ece0', 38);
  }

  var WALL_KINDS = {};   // 其它文件（house-props.js）往里加墙上物件的画法

  // 场景的墙怎么长，全在数据里：
  //   walls:   { y0: [0, W], x0: [0, 长度] }      两面后墙的范围（x0 可以比 H 短，剩下的是栏杆）
  //   finish:  [{ wall, from, to, z1, z2, fill }]  一块块刷墙面（fill 可以是 url(#图案)）
  //   wainscot:[{ wall, from, to }]               护墙板
  //   trims:   [{ wall, from, to, z }]            腰线
  //   rails:   [{ wall:'x0', from, to, bulbs }]   x0 墙后面接的栏杆；frontRail: { from, to, bulbs } 前沿栏杆
  function wallsOf(D) { return D.walls || { y0: [0, D.W], x0: [0, D.H] }; }
  function drawWalls(layer, D, light) {
    var g = layer; g.textContent = '';
    var WH = D.WALL_H, wl = wallsOf(D), ye = wl.y0[1], xe = wl.x0[1];
    poly(g, quadY(0, 0, ye, 0, WH), D.wallColor || '#f4eee5');
    poly(g, quadX(0, 0, xe, 0, WH), shade(D.wallColor || '#f4eee5', 0.95));
    (D.finish || []).forEach(function (f0) { poly(g, wallQuad(f0.wall, f0.from, f0.to, f0.z1 || 0, f0.z2 == null ? WH : f0.z2), f0.fill); });
    (D.trims || []).forEach(function (t0) {
      if (t0.wall === 'y0') box(g, t0.from, 0, t0.to - t0.from, 0.04, 2.5, t0.color || '#e9e1d4', t0.z);
      else box(g, 0, t0.from, 0.04, t0.to - t0.from, 2.5, t0.color || '#e9e1d4', t0.z);
    });
    // 踢脚线（护墙板会盖在上面）
    box(g, 0, 0, ye, 0.04, 7, D.skirting || '#d8c7af');
    box(g, 0, 0, 0.04, xe, 7, shade(D.skirting || '#d8c7af', 0.95));
    (D.wainscot || []).forEach(function (w0) { wainscot(g, w0.wall, w0.from, w0.to); });
    poly(g, quadY(0, 0, ye, 0, 24), 'url(#wall-ao)');
    poly(g, quadX(0, 0, xe, 0, 24), 'url(#wall-ao)');
    // 墙角那条竖线稍暗一点，墙才"立"得住
    poly(g, [P(0, 0, 0), P(0.12, 0, 0), P(0.12, 0, WH), P(0, 0, WH)], 'rgba(60,40,20,.08)');
    // 墙顶与墙截面
    poly(g, [P(-T, -T, WH), P(ye, -T, WH), P(ye, 0, WH), P(0, 0, WH)], '#fbf7f0', { stroke: '#d9cdbb', 'stroke-width': 0.6 });
    poly(g, [P(-T, -T, WH), P(0, 0, WH), P(0, xe, WH), P(-T, xe, WH)], '#fbf7f0', { stroke: '#d9cdbb', 'stroke-width': 0.6 });
    poly(g, quadX(ye, -T, 0, -BASE, WH), '#cfc1ad');
    poly(g, quadY(xe, -T, 0, xe >= D.H ? -BASE : 0, WH), '#dccdb8');
    (D.rails || []).forEach(function (r) {
      poly(g, quadX(0, r.from, r.to, 0, 38), 'rgba(190,220,235,.26)', { stroke: 'rgba(255,255,255,.35)', 'stroke-width': 0.6 });
      for (var yy = r.from + 0.5; yy < r.to; yy += 0.5) seg(g, P(0, yy, 0), P(0, yy, 38), 'rgba(110,120,130,.55)', 1.2);
      box(g, -0.06, r.from, 0.12, r.to - r.from, 3, '#8f969c', 38);
      if (r.bulbs) railBulbs(g, bulbsAlong('x0', r.from, r.to), light);
    });

    D.wallItems.forEach(function (it) { drawWallItem(g, it, light, D); });
  }

  // 栏杆上的小灯：位置在这里算，夜里的光晕由 drawLights 画在同样的位置
  function bulbsAlong(wall, from, to, at) {
    var out = [];
    for (var t = from + 0.3; t < to - 0.1; t += 0.42) {
      var z = 36 - Math.sin((t - from) / 0.42 * 1.1) * 2;
      out.push(wall === 'x0' ? P(0, t, z) : P(t, at, z));
    }
    return out;
  }
  function railBulbs(g, list, light) {
    var on = light.key !== 'day';
    list.forEach(function (p, i) { blob(g, [p[0], p[1] + 3], 1.6, on ? ['#ffe08a', '#ffd0a6', '#fff2c4'][i % 3] : '#f3ead6', { stroke: 'rgba(0,0,0,.15)', 'stroke-width': 0.4 }); });
  }
  function allRailBulbs(D) {
    var out = [];
    (D.rails || []).forEach(function (r) { if (r.bulbs) out = out.concat(bulbsAlong('x0', r.from, r.to)); });
    var fr = D.frontRail;
    if (fr && fr.bulbs) out = out.concat(bulbsAlong('y', fr.from, fr.to, D.H));
    return out;
  }
  function stringBulbs(it) {
    var out = [], n = Math.round((it.b - it.a) / 0.22);
    for (var i = 0; i <= n; i++) {
      var t = i / n, a = it.a + (it.b - it.a) * t;
      var sag = Math.sin(t * Math.PI * 3) * 3;
      out.push(wp(it.wall, a, it.z2 - 4 - Math.abs(sag) - 2));
    }
    return out;
  }

  // 节日的时候窗户上的小布置：窗花、花环、灯串、窗台上的南瓜 / 兔子灯 / 双十一的快递箱
  function festWindow(g, w, a, b, z1, z2, deco, night) {
    var m = (a + b) / 2, zc = (z1 + z2) / 2, L = b - a;
    if (deco === 'spring') {
      poly(g, [wp(w, a + L * 0.25, zc + 8), wp(w, a + L * 0.25 + 0.13, zc), wp(w, a + L * 0.25, zc - 8), wp(w, a + L * 0.25 - 0.13, zc)], '#d0201c', edge('#d0201c'));
      blob(g, wp(w, a + L * 0.25, zc), 1.6, '#f6d47a');
      var lp = wp(w, b - 0.1, z2 + 2); seg(g, wp(w, b - 0.1, z2 + 8), lp, '#7a5a3a', 0.8); blob(g, [lp[0], lp[1] + 5], 4.2, '#c8231b', night ? { filter: 'url(#soft)' } : null); blob(g, [lp[0], lp[1] + 5], 3.4, night ? '#ff5a3a' : '#c8231b');
    } else if (deco === 'christmas') {
      var c = wp(w, m, zc + 2); el('circle', { cx: c[0].toFixed(1), cy: c[1].toFixed(1), r: 7, fill: 'none', stroke: '#2f6b3a', 'stroke-width': 3.2 }, g); blob(g, [c[0], c[1] + 6], 2, '#c8231b');
    } else if (deco === 'halloween') {
      var pp = wp(w, b - 0.22, z1 - 5); blob(g, [pp[0], pp[1] - 3], 4.4, night ? '#ff9a2e' : '#e2731d'); seg(g, [pp[0], pp[1] - 7], [pp[0] + 1, pp[1] - 9.5], '#4c5a2a', 1.4);
    } else if (deco === 'lanterns') {
      var lq = wp(w, a + 0.12, z2 + 1); seg(g, wp(w, a + 0.12, z2 + 8), lq, '#7a5a3a', 0.8); blob(g, [lq[0], lq[1] + 4], 3.8, night ? '#ffc35a' : '#f2a03a');
    } else if (deco === 'love') {
      var hp = wp(w, a + L * 0.3, zc); blob(g, [hp[0] - 2, hp[1]], 2.6, '#ff8fb4'); blob(g, [hp[0] + 2, hp[1] - 1], 2.6, '#ff8fb4'); poly(g, [[hp[0] - 4.4, hp[1] + 0.8], [hp[0] + 4.4, hp[1] - 0.6], [hp[0] + 0.4, hp[1] + 5]], '#ff8fb4');
    } else if (deco === 'flags') {
      poly(g, wallQuad(w, a + 0.08, a + 0.3, z2 - 10, z2 - 2), '#d21d1d', edge('#d21d1d')); blob(g, wp(w, a + 0.13, z2 - 4), 1.1, '#ffd23a');
    } else if (deco === 'duanwu') {
      var dp = wp(w, b + 0.12, z2 + 4); seg(g, dp, [dp[0], dp[1] + 14], '#4f7a3b', 3); blob(g, [dp[0], dp[1] + 3], 1.4, '#c42a24');
    } else if (deco === 'sale') {
      if (w === 'y0') { box(g, b - 0.5, 0.01, 0.32, 0.14, 6, '#c49a68', z1 - 5); box(g, b - 0.42, 0.02, 0.2, 0.12, 4, '#d0aa7a', z1 + 1); }
      else { box(g, 0.01, b - 0.5, 0.14, 0.32, 6, '#c49a68', z1 - 5); box(g, 0.02, b - 0.42, 0.12, 0.2, 4, '#d0aa7a', z1 + 1); }
    }
    if (deco === 'lights' || deco === 'christmas' || deco === 'love') {
      var cols = deco === 'christmas' ? ['#ff4b3e', '#4fd17a', '#ffd25a'] : deco === 'love' ? ['#ff8fb4', '#ffd1e0'] : ['#ffe2a6'];
      for (var i = 0; i <= 8; i++) { var t = i / 8; blob(g, wp(w, a + L * t, z2 + 3 - Math.sin(t * Math.PI) * 3), night ? 1.6 : 1.2, cols[i % cols.length]); }
    }
  }

  function drawWallItem(parent, it, light, D) {
    var g = el('g', { 'class': 'wall-item', 'data-wall': it.id }, parent);
    var w = it.wall, a = it.a, b = it.b, z1 = it.z1, z2 = it.z2, m = (a + b) / 2;
    if (it.kind === 'window') {
      poly(g, wallQuad(w, a - 0.08, b + 0.08, z1 - 5, z2 + 5), '#fdfcf9', edge('#e9e3d8'));
      var glass = wallQuad(w, a + 0.04, b - 0.04, z1, z2);
      poly(g, glass, 'url(#sky)');
      var E = ctx.env, wk = E ? E.weather.kind : 'clear', gray = /overcast|rain|storm|snow|fog/.test(wk);
      if (light.key === 'night') {
        // 月亮按真实月相和有没有升起来；阴天下雨就看不见月亮星星
        var ph = E ? E.sky.moonPhase : 0.3, moonUp = !E || E.sky.moonAlt > -2;
        if (!gray && moonUp && Math.abs(ph - 0.5) < 0.47) {
          blob(g, wp(w, a + (b - a) * 0.72, z2 - 13), 5, '#f5f0d0');
          var off = (ph - 0.5) * 0.2;
          if (Math.abs(ph - 0.5) > 0.06) blob(g, wp(w, a + (b - a) * 0.72 + off, z2 - 13 + (ph < 0.5 ? 1 : -1)), 4.6, light.sky[1]);
        }
        if (!gray) [[0.2, 0.3], [0.45, 0.75], [0.8, 0.45], [0.3, 0.6]].forEach(function (s) { blob(g, wp(w, a + (b - a) * s[0], z1 + (z2 - z1) * s[1]), 0.9, '#ffffff'); });
        else poly(g, wallQuad(w, a + 0.05, b - 0.05, z1, z1 + 10), 'rgba(255,200,140,.12)');   // 远处的城市灯光映在云底
      } else {
        if (gray) poly(g, wallQuad(w, a + 0.04, b - 0.04, z2 - 22, z2), 'rgba(150,158,168,.45)');
        else if (wk === 'cloudy') { poly(g, wallEll(w, a + (b - a) * 0.3, z2 - 14, 0.24, 6), 'rgba(255,255,255,.92)'); poly(g, wallEll(w, a + (b - a) * 0.65, z2 - 9, 0.2, 5), 'rgba(240,244,248,.92)'); }
        poly(g, wallEll(w, a + (b - a) * 0.3, z2 - 14, 0.18, 5), gray ? 'rgba(200,205,212,.8)' : 'rgba(255,255,255,.9)');
        poly(g, wallEll(w, a + (b - a) * 0.42, z2 - 12, 0.14, 4), gray ? 'rgba(200,205,212,.8)' : 'rgba(255,255,255,.9)');
        // 远处的楼
        poly(g, wallQuad(w, a + 0.05, a + 0.3, z1, z1 + 14), 'rgba(140,160,190,.35)');
        poly(g, wallQuad(w, b - 0.35, b - 0.05, z1, z1 + 20), 'rgba(140,160,190,.3)');
      }
      if (wk === 'fog') poly(g, glass, 'rgba(226,230,232,.55)');
      if (wk === 'snow') {
        var sid = 'clip-' + it.id;
        var scp = el('clipPath', { id: sid }, g);
        poly(scp, glass, '#000');
        var snow = el('g', { 'class': 'snowfall', 'clip-path': 'url(#' + sid + ')' }, g);
        for (var si = 0; si < 14; si++) {
          var sp = wp(w, a + (b - a) * ((si * 37) % 100) / 100, z1 + (z2 - z1) * ((si * 53) % 100) / 100);
          blob(snow, sp, 1 + (si % 3) * 0.4, '#ffffff').style.animationDelay = (-(si * 0.29) % 2.4).toFixed(2) + 's';
        }
        poly(g, wallQuad(w, a + 0.04, b - 0.04, z1, z1 + 3), 'rgba(255,255,255,.9)');   // 窗框下沿积的一小条雪
      }
      if (ctx.raining) {
        var id = 'clip-' + it.id;
        var cp = el('clipPath', { id: id }, g);
        poly(cp, glass, '#000');
        var rain = el('g', { 'class': 'rain', 'clip-path': 'url(#' + id + ')' }, g);
        for (var i = 0; i < 16; i++) {
          var p = wp(w, a + (b - a) * ((i * 37) % 100) / 100, z1 + (z2 - z1) * ((i * 53) % 100) / 100);
          var ln = seg(rain, p, [p[0] - 2, p[1] + 7], null, 1);
          ln.style.animationDelay = (-(i * 0.13) % 0.7).toFixed(2) + 's';
        }
      }
      seg(g, wp(w, m, z1), wp(w, m, z2), '#fdfcf9', 2.6);
      seg(g, wp(w, a, (z1 + z2) / 2), wp(w, b, (z1 + z2) / 2), '#fdfcf9', 2.6);
      // 窗台
      if (w === 'y0') box(g, a - 0.12, 0, b - a + 0.24, 0.16, 3, '#f3eee6', z1 - 8);
      else box(g, 0, a - 0.12, 0.16, b - a + 0.24, 3, '#f3eee6', z1 - 8);
      if (E && E.festival && E.festival.deco && !it.cafe) festWindow(g, w, a, b, z1, z2, E.festival.deco, light.key === 'night');
      if (it.curtain && !it.cafe) {
        // 两侧垂下来的窗帘，一道道褶
        [[a - 0.3, a + 0.02], [b - 0.02, b + 0.3]].forEach(function (s) {
          poly(g, wallQuad(w, s[0], s[1], z1 - 16, z2 + 8), it.curtain, edge(it.curtain));
          for (var t = s[0] + 0.07; t < s[1]; t += 0.08) seg(g, wp(w, t, z1 - 14), wp(w, t, z2 + 6), shade(it.curtain, 0.88), 0.8);
        });
        seg(g, wp(w, a - 0.36, z2 + 9), wp(w, b + 0.36, z2 + 9), '#b7926a', 2);
      } else if (it.cafe) {
        poly(g, wallQuad(w, a + 0.02, b - 0.02, z1, z1 + (z2 - z1) * 0.42), it.curtain, edge(it.curtain));
        for (var tt = a + 0.08; tt < b - 0.04; tt += 0.1) seg(g, wp(w, tt, z1 + 1), wp(w, tt, z1 + (z2 - z1) * 0.42 - 1), shade(it.curtain, 0.88), 0.7);
        seg(g, wp(w, a, z1 + (z2 - z1) * 0.42), wp(w, b, z1 + (z2 - z1) * 0.42), '#b7926a', 1.6);
        F_potOnSill(g, w, b - 0.25, z1 - 5);
      }
    } else if (it.kind === 'painting') {
      poly(g, wallQuad(w, a, b, z1, z2), '#b7926a', edge('#b7926a'));
      poly(g, wallQuad(w, a + 0.06, b - 0.06, z1 + 3, z2 - 3), '#fffdf8');
      poly(g, wallQuad(w, a + 0.08, b - 0.08, z1 + 5, (z1 + z2) / 2), '#e8f3fb');
      poly(g, wallEll(w, a + (b - a) * 0.38, (z1 + z2) / 2 + 3, 0.22, 6), '#bfe1f5');
      poly(g, wallEll(w, a + (b - a) * 0.58, (z1 + z2) / 2 + 6, 0.28, 8), '#d4ecf9');
      poly(g, wallEll(w, a + (b - a) * 0.72, (z1 + z2) / 2 + 2, 0.16, 5), '#bfe1f5');
      // 只画了一半：右下角还是铅笔线
      seg(g, wp(w, a + (b - a) * 0.55, z1 + 9), wp(w, b - 0.12, z1 + 13), '#9aa0a6', 0.7);
      seg(g, wp(w, a + (b - a) * 0.62, z1 + 13), wp(w, b - 0.16, z1 + 9), '#9aa0a6', 0.7);
      blob(g, wp(w, m, z2 + 1), 2, '#d9534f');
    } else if (it.kind === 'frames') {
      [[a, a + 0.32, z1 + 10, z2 - 4, '#f2c9c0'], [a + 0.4, a + 0.66, z1, z2 - 12, '#9cc7de'], [a + 0.72, b, z1 + 14, z2, '#f6e3a8']].forEach(function (fr) {
        poly(g, wallQuad(w, fr[0], fr[1], fr[2], fr[3]), '#ffffff', edge('#dddddd'));
        poly(g, wallQuad(w, fr[0] + 0.04, fr[1] - 0.04, fr[2] + 7, fr[3] - 3), fr[4]);
      });
      seg(g, wp(w, a - 0.05, z2 + 4), wp(w, b + 0.05, z2 + 4), '#c79d72', 1);
    } else if (it.kind === 'mirror') {
      poly(g, wallEll(w, m, (z1 + z2) / 2, (b - a) / 2, (z2 - z1) / 2), '#cfdde4', { stroke: '#b7926a', 'stroke-width': 2.2 });
      seg(g, wp(w, a + 0.18, z1 + 10), wp(w, a + 0.38, z2 - 8), 'rgba(255,255,255,.9)', 2);
      seg(g, wp(w, a + 0.3, z1 + 8), wp(w, a + 0.42, z1 + 18), 'rgba(255,255,255,.7)', 1.4);
    } else if (it.kind === 'heater') {
      box(g, a, 0, b - a, 0.38, z2 - z1, '#eef1f3', z1);
      blob(g, P(m, 0.38, z1 + 10), 2.2, '#e0645a');
      seg(g, P(a + 0.12, 0.2, z1), P(a + 0.12, 0.2, z1 - 14), '#aab4bb', 2);
      seg(g, P(b - 0.12, 0.2, z1), P(b - 0.12, 0.2, z1 - 14), '#aab4bb', 2);
    } else if (it.kind === 'hood') {
      box(g, a + 0.3, 0, b - a - 0.6, 0.32, z2 - z1 - 14, '#dfe4e6', z1 + 14);
      box(g, a, 0, b - a, 0.6, 14, '#cfd5d8', z1);
      seg(g, P(a + 0.1, 0.6, z1 + 4), P(b - 0.1, 0.6, z1 + 4), '#aab4bb', 1);
    } else if (it.kind === 'utensils') {
      seg(g, wp(w, a, z2), wp(w, b, z2), '#8a969c', 1.6);
      [[a + 0.08, 16, '#c79d72'], [a + 0.2, 20, '#8a969c'], [a + 0.32, 14, '#c79d72']].forEach(function (u) {
        seg(g, wp(w, u[0], z2), wp(w, u[0], z2 - u[1]), u[2], 1.6);
        blob(g, wp(w, u[0], z2 - u[1]), 2.4, u[2]);
      });
    } else if (it.kind === 'poster') {
      poly(g, wallQuad(w, a, b, z1, z2), '#22395c', edge('#22395c'));
      [[0.15, 0.7], [0.4, 0.85], [0.8, 0.75], [0.65, 0.9]].forEach(function (s) { blob(g, wp(w, a + (b - a) * s[0], z1 + (z2 - z1) * s[1]), 0.8, '#ffffff'); });
      poly(g, wallEll(w, m, (z1 + z2) / 2 - 2, (b - a) * 0.3, 7), '#7fc4e8');
      poly(g, [wp(w, m + (b - a) * 0.28, (z1 + z2) / 2 - 2), wp(w, b - 0.1, (z1 + z2) / 2 + 7), wp(w, b - 0.1, (z1 + z2) / 2 - 9)], '#7fc4e8');
      poly(g, wallEll(w, m - 0.04, (z1 + z2) / 2 - 5, (b - a) * 0.2, 3), '#d8f0fb');
      blob(g, wp(w, m - (b - a) * 0.17, (z1 + z2) / 2), 1.4, '#22395c');
      seg(g, wp(w, a + 0.1, z1 + 5), wp(w, b - 0.1, z1 + 5), '#7fc4e8', 1);
    } else if (it.kind === 'clock') {
      var ra = (b - a) / 2, cz = (z1 + z2) / 2;
      poly(g, wallEll(w, m, cz, ra, ra * 34), '#ffffff', { stroke: '#6b5b4b', 'stroke-width': 1.8 });
      var hh = ctx.hour, mm = (hh % 1) * 60;
      var ah = (hh % 12) / 12 * Math.PI * 2, am = mm / 60 * Math.PI * 2;
      seg(g, wp(w, m, cz), wp(w, m + Math.sin(ah) * ra * 0.5, cz + Math.cos(ah) * ra * 17), '#333', 1.6);
      seg(g, wp(w, m, cz), wp(w, m + Math.sin(am) * ra * 0.8, cz + Math.cos(am) * ra * 27), '#333', 1);
    } else if (it.kind === 'lights') {
      var bs = stringBulbs(it), on = light.key !== 'day';
      el('polyline', { points: pts(bs), fill: 'none', stroke: '#6b5b4b', 'stroke-width': 0.7 }, g);
      bs.forEach(function (p, i) { blob(g, [p[0], p[1] + 2.5], 1.8, on ? ['#ffe08a', '#ffc4d0', '#fff2c4', '#c8ecff'][i % 4] : '#f3ead6', { stroke: 'rgba(0,0,0,.18)', 'stroke-width': 0.4 }); });
    } else if (WALL_KINDS[it.kind]) {
      WALL_KINDS[it.kind](g, it, light);
    }
    var room = (D.rooms.filter(function (r) { return r.id === it.room; })[0] || {}).name || '';
    el('title', null, g).textContent = it.name || room + '的窗户';
  }
  // 厨房窗台上的小盆栽
  function F_potOnSill(g, w, a, z) {
    var c = w === 'y0' ? [a, 0.08] : [0.08, a];
    cyl(g, c[0], c[1], 0.07, z, 6, '#e1d6c4');
    bush(g, P(c[0], c[1], z + 9), 0.4, GREENS);
  }

  // ── 隔断、前栏杆、出门牌 ───────────────────────────────────
  function partitionPieces(D) {
    var out = [];
    D.partitions.forEach(function (p) {
      var spans = p.gap ? [[p.from, p.gap[0]], [p.gap[1], p.to]] : [[p.from, p.to]];
      spans.forEach(function (s) {
        for (var a = s[0]; a < s[1] - 0.01; a += 1) out.push({ ax: p.ax, at: p.at, a: a, b: Math.min(s[1], a + 1), glass: !!p.glass, end: Math.min(s[1], a + 1) >= s[1] - 0.01, start: a === s[0] });
      });
    });
    return out;
  }
  function drawPiece(pc) {
    var g = el('g', { 'pointer-events': 'none' });
    var t = 0.14;
    var x = pc.ax === 'x' ? pc.at - t / 2 : pc.a, y = pc.ax === 'x' ? pc.a : pc.at - t / 2;
    var w = pc.ax === 'x' ? t : pc.b - pc.a, d = pc.ax === 'x' ? pc.b - pc.a : t;
    if (pc.glass) {
      var gg = el('g', { opacity: 0.45 }, g);
      box(gg, x, y, w, d, PART_H + 24, '#cfe3ea');
      if (pc.start) box(g, x, y, pc.ax === 'x' ? w : 0.06, pc.ax === 'x' ? 0.06 : d, PART_H + 24, '#8f969c');
      if (pc.end) box(g, pc.ax === 'x' ? x : x + w - 0.06, pc.ax === 'x' ? y + d - 0.06 : y, pc.ax === 'x' ? w : 0.06, pc.ax === 'x' ? 0.06 : d, PART_H + 24, '#8f969c');
      box(g, x, y, w, d, 2.5, '#8f969c', PART_H + 24);
    } else {
      box(g, x, y, w, d, PART_H, '#f1e8da');
      poly(g, pc.ax === 'x' ? quadX(x + w + 0.001, y, y + d, 0, 6) : quadY(y + d + 0.001, x, x + w, 0, 6), '#d8c7af');
      box(g, x - 0.02, y - 0.02, w + 0.04, d + 0.04, 3, '#c9a079', PART_H);
    }
    return { depth: (x + w / 2) + (y + d / 2), node: g };
  }
  function drawFrontRail(D, light) {
    var fr = D.frontRail;
    if (!fr) return null;
    var g = el('g', { 'pointer-events': 'none' });
    poly(g, quadY(D.H, fr.from, fr.to, 0, 38), 'rgba(190,220,235,.2)', { stroke: 'rgba(255,255,255,.3)', 'stroke-width': 0.6 });
    for (var x = fr.from + 0.5; x < fr.to; x += 0.5) seg(g, P(x, D.H, 0), P(x, D.H, 38), 'rgba(110,120,130,.5)', 1.2);
    box(g, fr.from, D.H - 0.06, fr.to - fr.from, 0.12, 3, '#8f969c', 38);
    if (fr.bulbs) railBulbs(g, bulbsAlong('y', fr.from, fr.to, D.H), light);
    return { depth: 99, node: g };
  }
  function drawOutSign(s, text) {
    var g = el('g', { 'pointer-events': 'none' });
    box(g, s.x - 0.04, s.y - 0.04, 0.08, 0.08, 42, '#8a7660');
    var c = P(s.x, s.y, 56);
    el('rect', { x: c[0] - 46, y: c[1] - 14, width: 92, height: 31, rx: 6, fill: '#fffaf0', stroke: '#b7926a', 'stroke-width': 1.2 }, g);
    var t1 = el('text', { x: c[0], y: c[1] - 0.5, 'text-anchor': 'middle', 'font-size': 11, fill: '#6b5442' }, g);
    t1.textContent = '出门了';
    var t2 = el('text', { x: c[0], y: c[1] + 12.5, 'text-anchor': 'middle', 'font-size': 9.5, fill: '#9a826b' }, g);
    t2.textContent = text;
    return { depth: s.x + s.y + 0.2, node: g };
  }

  // ── 夜色与灯光 ─────────────────────────────────────────────
  // 夜里会亮的家具：返回灯在家具局部坐标里的位置 [lx, ly, z, rx, ry]；awake 为真表示她睡着就关
  var GLOW = {
    desk: function (f, F) { return { at: F.P(F.W - 0.34, 0.24, f.h + 28), rx: 90, ry: 60, dy: 22, awake: true }; },
    nightstand: function (f, F) { return { at: F.P(F.W * 0.62, F.D * 0.55, f.h + 16), rx: 80, ry: 52, dy: 16, dim: true }; },
    lamp: function (f, F) { return { at: F.P(F.W / 2, F.D / 2, f.h - 10), rx: 140, ry: 90, dy: 34, awake: true }; }
  };
  // o: { furn(id), list: 家具数组, asleep, out, screenOn }
  function drawLights(nightLayer, glowLayer, D, light, o) {
    nightLayer.textContent = ''; glowLayer.textContent = '';
    var W = D.W, H = D.H, WH = D.WALL_H, xe = wallsOf(D).x0[1];
    if (light.tint) {
      var hull = [P(-T, -T, WH + 2), P(W, -T, WH + 2), P(W, -T, -BASE), P(W, H, -BASE), P(0, H, -BASE)];
      hull = hull.concat(xe < H ? [P(0, H, 42), P(0, xe, 42), P(-T, xe, WH + 2)] : [P(-T, H, -BASE), P(-T, H, WH + 2)]);
      poly(nightLayer, hull, light.tint, { opacity: light.a, style: 'mix-blend-mode:multiply', 'pointer-events': 'none' });
    }
    var g = el('g', { style: 'mix-blend-mode:screen', 'pointer-events': 'none' }, glowLayer);
    // 白天：窗户斜斜地漏进来一束光
    if (light.key === 'day' || light.key === 'dawn') {
      var s = (ctx.hour - 12) * 0.14;
      D.wallItems.forEach(function (it) {
        if (it.kind !== 'window' || it.wall !== 'y0') return;
        poly(g, [P(it.a + 0.08, 0, it.z2 - 4), P(it.b - 0.08, 0, it.z2 - 4), P(it.b + s + 0.1, 2.3, 0), P(it.a + s + 0.1, 2.3, 0)], 'url(#beam)', { opacity: 0.5, filter: 'url(#soft)' });
        poly(g, [P(it.a + s * 0.5, 0.25, 0.3), P(it.b + s * 0.5, 0.25, 0.3), P(it.b + s + 0.1, 2.3, 0.3), P(it.a + s + 0.1, 2.3, 0.3)], '#fff1c6', { opacity: 0.28, filter: 'url(#soft)' });
      });
      return;
    }
    function glow(at, rx, ry, fill) { el('ellipse', { cx: at[0].toFixed(1), cy: at[1].toFixed(1), rx: rx, ry: ry, fill: fill || 'url(#glow)' }, g); }
    // 家里有人住：她睡了/出门了就关掉；店里的灯一直亮
    var home = !!D.lived;
    (o.list || []).forEach(function (f) {
      if (f.hidden || !GLOW[f.kind]) return;
      var gl = GLOW[f.kind](f, frame(f));
      if (home && (o.out || (gl.awake && o.asleep))) return;
      var k = home && gl.dim && o.asleep ? 0.6 : 1;
      glow([gl.at[0], gl.at[1] + gl.dy], gl.rx * k, gl.ry * k);
    });
    var desk = o.furn('desk');
    if (o.screenOn && desk && !desk.hidden) {
      var F = frame(desk), sc = F.P(1.05, 0.3, desk.h + 20);
      glow([sc[0], sc[1] + 12], 64, 40, 'url(#screen-glow)');
    }
    // 小灯串：每颗灯一小团光
    D.wallItems.forEach(function (it) { if (it.kind === 'lights') stringBulbs(it).forEach(function (p) { glow([p[0], p[1] + 3], 11, 9, 'url(#bulb-glow)'); }); });
    allRailBulbs(D).forEach(function (p) { glow([p[0], p[1] + 3], 9, 7, 'url(#bulb-glow)'); });
    (D.wallItems || []).forEach(function (it) { if (WALL_GLOW[it.kind]) WALL_GLOW[it.kind](it).forEach(function (q) { glow(q[0], q[1], q[2]); }); });
  }
  var WALL_GLOW = {};

  return {
    ctx: ctx, P: P, el: el, poly: poly, seg: seg, box: box, cyl: cyl, blob: blob, leaf: leaf, bush: bush, GREENS: GREENS,
    shade: shade, edge: edge, rectZ: rectZ, quadX: quadX, quadY: quadY, ellZ: ellZ, wp: wp, wallQuad: wallQuad, wallEll: wallEll,
    frame: frame, KIND: KIND, GLOW: GLOW, WALL_KINDS: WALL_KINDS, WALL_GLOW: WALL_GLOW, lightOf: lightOf,
    drawGround: drawGround, drawFloor: drawFloor, drawShadows: drawShadows, drawWalls: drawWalls,
    drawFurniture: drawFurniture, partitionPieces: partitionPieces, drawPiece: drawPiece,
    drawFrontRail: drawFrontRail, drawOutSign: drawOutSign, drawLights: drawLights,
    BASE: BASE, TW: TW, TH: TH, T: T
  };
})();
