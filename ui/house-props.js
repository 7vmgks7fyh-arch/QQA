// 店里的家具、墙上的招牌菜单、小人和橘猫。往 house-art.js 的 KIND / WALL_KINDS / GLOW 里加画法。
(function () {
  'use strict';
  var A = window.__HouseArt;
  var P = A.P, el = A.el, poly = A.poly, seg = A.seg, blob = A.blob, leaf = A.leaf, bush = A.bush, shade = A.shade, edge = A.edge;
  var GREENS = A.GREENS, wp = A.wp, wallQuad = A.wallQuad;
  var K = A.KIND;

  var GOODS = {
    snacks: ['#e94b3c', '#f6c344', '#4f9ad8', '#6cc07a', '#f28c38', '#b76ad6', '#ffffff'],
    books:  ['#c0504d', '#4f81bd', '#e2b44d', '#7aa35a', '#8064a2', '#e6e0d4', '#a0522d'],
    parcels: ['#d9b48a', '#c99b6a', '#e8cba4', '#bf8f5f', '#f0dcc0'],
    paint:  ['#e94b3c', '#f6c344', '#4f9ad8', '#6cc07a', '#b76ad6', '#ffffff', '#222222', '#f28c38'],
    jars:   ['#e9d8b4', '#c9e0c4', '#f2c9c0', '#d6e6f2', '#f6e3a8'],
    bread:  ['#d99a55', '#e8b56f', '#c98242', '#f0c987'],
    meds:   ['#ffffff', '#e8f3ee', '#cfe8dc', '#ffffff', '#f6e3a8', '#d6e6f2', '#f2c9c0'],
    flowers: ['#c9805a', '#b9a68a', '#e9e2d6', '#8fb3c9'],
    bottles: ['#ffffff', '#c8b6e6', '#2b2b33', '#f2c4c0', '#9cc7de']
  };

  // 一格一格的货：在某个立面上排一层层
  function rowsOnFace(g, F, face, len, h, goods, opt) {
    opt = opt || {};
    var cols = GOODS[goods] || GOODS.snacks, k = opt.seed || 0;
    var levels = opt.levels || Math.max(2, Math.floor((h - 6) / 22));
    var step = (h - 6) / levels;
    for (var row = 0; row < levels; row++) {
      var z = 4 + row * step;
      poly(g, face === 'y' ? F.quadY(F.D + 0.002, 0.04, len - 0.04, z, z + 2.5) : F.quadX(F.W + 0.002, 0.04, len - 0.04, z, z + 2.5), '#e9e4dc');
      var t = 0.08;
      while (t < len - 0.14) {
        var bw = goods === 'parcels' ? 0.22 + (k % 3) * 0.06 : 0.08 + (k % 3) * 0.035;
        var hh = Math.min(step - 4, goods === 'parcels' ? 9 + (k % 4) * 2 : goods === 'books' ? 12 + (k * 7) % 6 : 7 + (k % 4) * 2);
        var c = cols[k % cols.length];
        var q = face === 'y' ? F.quadY(F.D + 0.004, t, t + bw, z + 2.5, z + 2.5 + hh) : F.quadX(F.W + 0.004, t, t + bw, z + 2.5, z + 2.5 + hh);
        poly(g, q, c, { stroke: 'rgba(0,0,0,.16)', 'stroke-width': 0.5 });
        t += bw + (goods === 'books' ? 0.012 : 0.04); k++;
      }
    }
  }

  K.shelfunit = function (g, f, F) {
    var W = F.W, D = F.D, h = f.h, c = f.color || '#d8d2c8';
    F.box(g, 0, 0, W, D, h, c);
    poly(g, F.quadY(D + 0.001, 0.04, W - 0.04, 3, h - 3), shade(c, 0.6));
    rowsOnFace(g, F, 'y', W, h, f.goods, { seed: f.x * 3 | 0 });
    if (f.both) { poly(g, F.quadX(W + 0.001, 0.04, D - 0.04, 3, h - 3), shade(c, 0.55)); rowsOnFace(g, F, 'x', D, h, f.goods, { seed: 5 }); }
    if (f.label) {
      var p0 = F.P(W / 2, D, h + 6);
      el('rect', { x: p0[0] - 14, y: p0[1] - 7, width: 28, height: 10, rx: 2, fill: '#ffffff', stroke: '#ccc', 'stroke-width': 0.5 }, g);
      el('text', { x: p0[0], y: p0[1] + 0.5, 'text-anchor': 'middle', 'font-size': 6.5, fill: '#555' }, g).textContent = f.label;
    }
  };

  K.cafebar = function (g, f, F) {
    var W = F.W, D = F.D, h = f.h, c = f.color || '#b98f62';
    F.box(g, 0, 0, W, D, h - 4, c);
    for (var t = 0.12; t < W; t += 0.14) A.seg(g, F.P(t, D + 0.002, 2), F.P(t, D + 0.002, h - 6), shade(c, 0.8), 0.7);
    F.box(g, -0.04, -0.02, W + 0.08, D + 0.06, 4, '#f4efe6', h - 4);
    // 咖啡机、磨豆机、杯子、甜点柜、收银机、小费罐
    F.box(g, 0.25, 0.12, 0.7, 0.42, 22, '#c8ccd0', h);
    poly(g, F.quadY(0.545, 0.32, 0.88, h + 8, h + 18), '#9aa2a8');
    F.box(g, 0.4, 0.5, 0.1, 0.1, 5, '#333', h + 3); F.box(g, 0.7, 0.5, 0.1, 0.1, 5, '#333', h + 3);
    F.cyl(g, 0.48, 0.66, 0.06, h, 4, '#ffffff'); F.cyl(g, 0.76, 0.66, 0.06, h, 4, '#ffffff');
    F.cyl(g, 1.2, 0.3, 0.1, h, 14, '#444a52'); F.cyl(g, 1.2, 0.3, 0.12, h + 14, 6, 'rgba(220,230,235,1)');
    for (var i = 0; i < 4; i++) F.cyl(g, 1.55, 0.3, 0.08, h + i * 3, 3, '#ffffff');
    if (W > 2.4) {
      var px = W - 1.25;
      F.box(g, px, 0.12, 0.8, 0.5, 2, '#e6d3b3', h);
      [[0.15, 0.25, '#e8b56f'], [0.4, 0.3, '#f2c9c0'], [0.62, 0.22, '#c98242']].forEach(function (b) { blob(g, F.P(px + b[0], b[1], h + 5), 3.6, b[2]); });
      var gg = el('g', { opacity: 0.35 }, g);
      F.box(gg, px, 0.12, 0.8, 0.5, 16, '#dff3ff', h + 2);
    }
    F.box(g, W - 0.38, 0.2, 0.3, 0.26, 8, '#3b3f46', h);
    poly(g, F.quadY(0.462, W - 0.34, W - 0.12, h + 4, h + 8), '#9be3ff');
    F.cyl(g, W - 0.5, 0.65, 0.06, h, 7, 'rgba(220,240,250,1)');
    blob(g, F.P(W - 0.5, 0.65, h + 5), 1.6, '#e2b44d');
  };

  K.cooler = function (g, f, F) {
    var W = F.W, D = F.D, h = f.h, c = f.color || '#e6ebee';
    F.box(g, 0, 0, W, D, h, c);
    poly(g, F.quadY(D + 0.002, 0.06, W - 0.06, 6, h - 10), '#cfe6f2');
    var cols = ['#e94b3c', '#f6c344', '#4f9ad8', '#6cc07a', '#ffffff', '#f28c38'], k = 0;
    for (var row = 0; row < 4; row++) {
      var z = 8 + row * (h - 18) / 4;
      for (var t = 0.12; t < W - 0.12; t += 0.11) {
        poly(g, F.quadY(D + 0.004, t, t + 0.07, z, z + 10), cols[k++ % cols.length], { stroke: 'rgba(0,0,0,.15)', 'stroke-width': 0.4 });
      }
    }
    poly(g, F.quadY(D + 0.005, 0.06, W - 0.06, 6, h - 10), 'rgba(255,255,255,.18)', { stroke: '#aab4bb', 'stroke-width': 1 });
    for (var d0 = 0.06 + (W - 0.12) / 2; d0 < W - 0.1; d0 += (W - 0.12) / 2) seg(g, F.P(d0, D + 0.006, 6), F.P(d0, D + 0.006, h - 10), '#aab4bb', 1);
    poly(g, F.quadY(D + 0.004, 0.06, W - 0.06, h - 9, h - 3), '#4f9ad8');
  };

  K.cashier = function (g, f, F) {
    var W = F.W, D = F.D, h = f.h, c = f.color || '#d9bc96';
    F.box(g, 0, 0, W, D, h - 3, c);
    poly(g, F.quadY(D + 0.002, 0.08, W - 0.08, 6, h - 8), shade(c, 1.08));
    F.box(g, -0.03, -0.03, W + 0.06, D + 0.06, 3, shade(c, 1.15), h - 3);
    F.box(g, 0.15, 0.15, 0.4, 0.35, 6, '#3b3f46', h);
    F.box(g, 0.2, 0.18, 0.3, 0.06, 12, '#3b3f46', h + 6);
    poly(g, F.quadY(0.241, 0.22, 0.48, h + 9, h + 17), '#9be3ff');
    var pr = f.props;
    if (pr === 'oden') {
      F.box(g, W - 0.85, 0.15, 0.7, 0.5, 6, '#c8ccd0', h);
      poly(g, F.rect(W - 0.8, 0.2, 0.6, 0.4, h + 6.1), '#c98242');
      for (var i = 0; i < 6; i++) seg(g, F.P(W - 0.75 + i * 0.1, 0.35 + (i % 2) * 0.1, h + 7), F.P(W - 0.75 + i * 0.1, 0.35 + (i % 2) * 0.1, h + 16), '#e8cba4', 1);
      steam(g, F.P(W - 0.5, 0.4, h + 18));
    } else if (pr === 'scanner') {
      F.box(g, W - 0.6, 0.2, 0.3, 0.2, 3, '#555', h);
      seg(g, F.P(W - 0.45, 0.3, h + 3), F.P(W - 0.45, 0.3, h + 12), '#e94b3c', 2);
      F.box(g, 0.7, 0.2, 0.5, 0.35, 8, '#d9b48a', h);
    } else if (pr === 'sample') {
      F.box(g, W - 0.8, 0.15, 0.6, 0.45, 2, '#ffffff', h);
      for (var s = 0; s < 5; s++) seg(g, F.P(W - 0.72 + s * 0.1, 0.25, h + 2.2), F.P(W - 0.68 + s * 0.1, 0.5, h + 2.2), ['#e94b3c', '#4f9ad8', '#6cc07a', '#b76ad6', '#222'][s], 1.2);
    } else if (pr === 'books') {
      F.box(g, W - 0.7, 0.15, 0.45, 0.3, 3, '#a0522d', h); F.box(g, W - 0.68, 0.17, 0.42, 0.27, 3, '#e6e0d4', h + 3);
    } else if (pr === 'tea') {
      F.cyl(g, W - 0.4, 0.4, 0.07, h, 6, '#ffffff');
    }
  };

  function steam(g, at) {
    var s = el('g', { 'class': 'steam', opacity: 0.55 }, g);
    [-5, 0, 5].forEach(function (dx, i) {
      el('path', { d: 'M' + (at[0] + dx) + ',' + at[1] + ' q-3,-6 0,-12 t0,-12', stroke: '#ffffff', 'stroke-width': 1.6, fill: 'none', 'stroke-linecap': 'round', style: 'animation-delay:' + (i * 0.4) + 's' }, s);
    });
  }

  K.bookpile = function (g, f, F) {
    var W = F.W, D = F.D, cols = GOODS.books;
    var piles = f.piles || [[0.05, 0.05, 9], [0.4, 0.1, 6], [0.15, 0.42, 7]];
    piles.forEach(function (p0, pi) {
      for (var i = 0; i < p0[2]; i++) {
        var off = ((i * 37 + pi * 11) % 7 - 3) * 0.012;
        F.box(g, p0[0] + off, p0[1] - off, 0.34, 0.26, 4, cols[(i + pi * 3) % cols.length], i * 4);
      }
    });
  };

  K.easel = function (g, f, F) {
    var W = F.W, D = F.D, h = f.h;
    var top = F.P(W / 2, D * 0.3, h), l = F.P(0.05, D, 0), r = F.P(W - 0.05, D, 0), b = F.P(W / 2, 0, 0);
    seg(g, b, top, '#a0784f', 2.2);
    seg(g, l, top, '#b8895c', 2.4); seg(g, r, top, '#b8895c', 2.4);
    poly(g, F.quadY(D * 0.55, 0.05, W - 0.05, h * 0.38, h * 0.95), '#fffdf8', edge('#dddddd'));
    poly(g, F.quadY(D * 0.551, 0.12, W - 0.12, h * 0.42, h * 0.62), '#bfe1f5');
    blob(g, F.P(W * 0.4, D * 0.552, h * 0.8), 5, '#f6c344');
    seg(g, F.P(0.05, D * 0.56, h * 0.37), F.P(W - 0.05, D * 0.56, h * 0.37), '#8a6440', 2);
  };

  K.stall = function (g, f, F) {
    var W = F.W, D = F.D, h = f.h, c = f.color || '#9a7b5a';
    F.legs(g, 0, 0, W, D, h - 3, shade(c, 0.75));
    F.box(g, 0, 0, W, D, 3, c, h - 3);
    var goods = f.goods || 'veg';
    var palette = { veg: ['#5aa05a', '#e0533f', '#f28c38', '#7cc46a', '#e9d36b'], fruit: ['#e94b3c', '#f6c344', '#9ccc4f', '#f28c38', '#b76ad6'], meat: ['#e79a9a', '#d77878', '#f2b8b8'], tofu: ['#f7f1e3', '#efe5cc'], fish: ['#9fb8c8', '#c3d2db'] }[goods];
    var nx = Math.max(2, Math.floor(W / 0.55));
    for (var i = 0; i < nx; i++) {
      var cx = 0.08 + i * (W - 0.16) / nx;
      F.box(g, cx, 0.1, (W - 0.16) / nx - 0.05, D - 0.2, 6, '#c9a66b', h);
      var col = palette[i % palette.length];
      for (var j = 0; j < 5; j++) blob(g, F.P(cx + 0.08 + (j % 3) * 0.12, 0.25 + Math.floor(j / 3) * 0.2, h + 8), goods === 'tofu' ? 0 : 3.2, col, { stroke: shade(col, 0.75), 'stroke-width': 0.4 });
      if (goods === 'tofu') F.box(g, cx + 0.05, 0.2, 0.25, 0.25, 4, palette[i % 2], h + 6);
    }
    if (f.awning) {
      var zt = h + 58;
      F.box(g, 0, D - 0.06, 0.06, 0.06, zt - 6, '#8a8070'); F.box(g, W - 0.06, D - 0.06, 0.06, 0.06, zt - 6, '#8a8070');
      var stripes = 6;
      for (var s = 0; s < stripes; s++) {
        var a = s * W / stripes, b2 = (s + 1) * W / stripes;
        poly(g, [F.P(a, -0.1, zt + 8), F.P(b2, -0.1, zt + 8), F.P(b2, D + 0.15, zt - 4), F.P(a, D + 0.15, zt - 4)], s % 2 ? '#ffffff' : f.awning, edge('#cccccc'));
      }
    }
    if (f.sign) {
      var p0 = F.P(W / 2, D, h - 8);
      el('rect', { x: p0[0] - 16, y: p0[1] - 6, width: 32, height: 11, rx: 2, fill: '#fff8e8', stroke: '#b7926a', 'stroke-width': 0.6 }, g);
      el('text', { x: p0[0], y: p0[1] + 2, 'text-anchor': 'middle', 'font-size': 7, fill: '#6b5442' }, g).textContent = f.sign;
    }
  };

  K.fishtank = function (g, f, F) {
    var W = F.W, D = F.D, h = f.h;
    F.box(g, 0, 0, W, D, 10, '#8a969c');
    var gg = el('g', { opacity: 0.55 }, g);
    F.box(gg, 0, 0, W, D, h - 10, '#8fd0ee', 10);
    [[0.3, 0.3, 22, '#f28c38'], [0.7, 0.5, 30, '#9fb8c8'], [1.1, 0.35, 18, '#e94b3c'], [0.5, 0.6, 36, '#9fb8c8']].forEach(function (fi) {
      if (fi[0] > W - 0.1) return;
      var c = F.P(fi[0], fi[1], fi[2]);
      el('ellipse', { cx: c[0], cy: c[1], rx: 5, ry: 2.4, fill: fi[3] }, g);
      poly(g, [[c[0] + 4, c[1]], [c[0] + 8, c[1] - 3], [c[0] + 8, c[1] + 3]], fi[3]);
    });
    for (var i = 0; i < 4; i++) blob(g, F.P(0.2 + i * 0.25, D * 0.5, h - 6 - i * 5), 1.2, 'rgba(255,255,255,.8)');
  };

  K.noodlebar = function (g, f, F) {
    var W = F.W, D = F.D, h = f.h, c = f.color || '#a8744a';
    F.box(g, 0, 0, W, D, h - 4, c);
    poly(g, F.quadY(D + 0.002, 0, W, h - 14, h - 6), '#c0504d');
    F.box(g, -0.03, -0.03, W + 0.06, D + 0.06, 4, '#e9dfcf', h - 4);
    [[0.35, '#8a969c'], [0.95, '#6b7178']].forEach(function (p0) {
      F.cyl(g, p0[0], 0.35, 0.24, h, 16, p0[1]);
      poly(g, F.ellZ(p0[0], 0.35, 0.2, 0.2, h + 16.2), '#e8d7b0');
      steam(g, F.P(p0[0], 0.35, h + 22));
    });
    for (var i = 0; i < 4 && 1.5 + i * 0.32 < W - 0.2; i++) {
      F.cyl(g, 1.5 + i * 0.32, 0.65, 0.12, h, 5, '#ffffff');
      poly(g, F.ellZ(1.5 + i * 0.32, 0.65, 0.09, 0.09, h + 5.1), '#e9b46a');
    }
    F.cyl(g, W - 0.25, 0.3, 0.07, h, 10, '#c79d72');
    seg(g, F.P(W - 0.25, 0.3, h + 10), F.P(W - 0.23, 0.3, h + 18), '#7a5c40', 1); seg(g, F.P(W - 0.25, 0.3, h + 10), F.P(W - 0.27, 0.3, h + 18), '#7a5c40', 1);
  };

  K.teabar = function (g, f, F) {
    var W = F.W, D = F.D, h = f.h, c = f.color || '#f2e6d6';
    F.box(g, 0, 0, W, D, h - 4, c);
    poly(g, F.quadY(D + 0.002, 0.1, W - 0.1, 8, h - 10), '#f6c9c0');
    F.box(g, -0.03, -0.03, W + 0.06, D + 0.06, 4, '#ffffff', h - 4);
    ['#7a4a2a', '#c98242', '#9ccc4f', '#f2b8c6'].forEach(function (col, i) {
      F.cyl(g, 0.3 + i * 0.32, 0.25, 0.12, h, 18, '#e9eef0');
      poly(g, F.ellZ(0.3 + i * 0.32, 0.25, 0.09, 0.09, h + 18.1), col);
    });
    F.box(g, W - 0.6, 0.15, 0.4, 0.4, 14, '#d0d6da', h);
    for (var i2 = 0; i2 < 5; i2++) {
      var col2 = ['#e9d8b4', '#c98242', '#f2b8c6', '#9ccc4f', '#e9d8b4'][i2];
      F.cyl(g, 0.3 + i2 * 0.18, 0.7, 0.06, h, 10, col2);
      blob(g, F.P(0.3 + i2 * 0.18, 0.7, h + 3), 1.4, '#3b2a20');
    }
  };

  K.bench = function (g, f, F) {
    var W = F.W, D = F.D, h = f.h, c = f.color || '#b98f62';
    F.box(g, 0.08, 0.08, 0.08, D - 0.16, h - 3, '#5e5045'); F.box(g, W - 0.16, 0.08, 0.08, D - 0.16, h - 3, '#5e5045');
    for (var i = 0; i < 3; i++) F.box(g, 0, i * D / 3 + 0.02, W, D / 3 - 0.04, 2.5, c, h - 3);
    if (f.back) { F.box(g, 0.08, 0, 0.06, 0.06, 26, '#5e5045'); F.box(g, W - 0.14, 0, 0.06, 0.06, 26, '#5e5045'); F.box(g, 0, 0, W, 0.06, 7, c, h + 10); }
  };

  K.crate = function (g, f, F) {
    var W = F.W, D = F.D, h = f.h;
    if (f.goods === 'parcel') {
      F.box(g, 0, 0, W, D, h * 0.5, '#d9b48a');
      F.box(g, 0.05, 0.08, W * 0.6, D * 0.7, h * 0.4, '#c99b6a', h * 0.5);
      F.box(g, W * 0.55, 0.15, W * 0.4, D * 0.5, h * 0.3, '#e8cba4', h * 0.5);
      return;
    }
    F.box(g, 0, 0, W, D, h, '#c9a66b');
    seg(g, F.P(0, D + 0.002, h / 2), F.P(W, D + 0.002, h / 2), '#a0784f', 1);
    var cols = { veg: ['#5aa05a', '#7cc46a'], fruit: ['#f6c344', '#e94b3c'], cabbage: ['#b9dc8a', '#a3cc72'] }[f.goods || 'veg'];
    for (var i = 0; i < 4; i++) blob(g, F.P(0.12 + (i % 2) * (W - 0.24), 0.12 + Math.floor(i / 2) * (D - 0.24), h + 3), 3.4, cols[i % 2]);
  };

  K.longtable = function (g, f, F) {
    var W = F.W, D = F.D, h = f.h, c = f.color || '#b58b5e';
    F.legs(g, 0.05, 0.05, W - 0.1, D - 0.1, h - 3, shade(c, 0.72));
    F.box(g, 0, 0, W, D, 3, c, h - 3);
    for (var t = 0.6; t < W - 0.3; t += 1.4) {
      F.box(g, t, D / 2 - 0.05, 0.1, 0.1, 9, '#c9a24a', h);
      F.box(g, t - 0.12, D / 2 - 0.1, 0.34, 0.2, 5, '#2e7d4f', h + 9);
      F.box(g, t + 0.35, 0.1, 0.4, 0.3, 2.5, GOODS.books[(t * 3 | 0) % 7], h);
    }
  };
  A.GLOW.longtable = function (f, F) { return { at: F.P(0.65, F.D / 2, f.h + 12), rx: 70, ry: 44, dy: 10 }; };

  K.paperrolls = function (g, f, F) {
    var W = F.W, D = F.D, h = f.h;
    F.cyl(g, W / 2, D / 2, W * 0.46, 0, h, '#8a7660');
    ['#ffffff', '#f6e3a8', '#bfe1f5', '#f2c9c0', '#d8f0d0'].forEach(function (col, i) {
      F.cyl(g, W / 2 + Math.cos(i * 1.3) * 0.12, D / 2 + Math.sin(i * 1.3) * 0.12, 0.05, h, 26 + (i % 3) * 6, col);
    });
  };

  K.planter = function (g, f, F) {
    var W = F.W, D = F.D, h = f.h;
    F.box(g, 0, 0, W, D, h, f.color || '#8a7660');
    poly(g, F.rect(0.05, 0.05, W - 0.1, D - 0.1, h + 0.1), '#5a4434');
    for (var t = 0.2; t < Math.max(W, D) - 0.1; t += 0.35) bush(g, W > D ? F.P(t, D / 2, h + 6) : F.P(W / 2, t, h + 6), 0.6, GREENS);
  };

  K.pendant = function (g, f, F) {
    var top = F.P(F.W / 2, F.D / 2, f.top || 170), at = F.P(F.W / 2, F.D / 2, f.h);
    seg(g, top, at, '#555', 0.8);
    poly(g, [[at[0] - 3, at[1]], [at[0] + 3, at[1]], [at[0] + 9, at[1] + 9], [at[0] - 9, at[1] + 9]], f.color || '#2e7d4f', edge(f.color || '#2e7d4f'));
    el('ellipse', { cx: at[0], cy: at[1] + 9, rx: 9, ry: 2.5, fill: '#fff3c4' }, g);
  };
  A.GLOW.pendant = function (f, F) { return { at: F.P(F.W / 2, F.D / 2, f.h - 9), rx: 70, ry: 46, dy: 30 }; };

  // 面包房的玻璃展示柜：里面两层小蛋糕
  K.cakecase = function (g, f, F) {
    var W = F.W, D = F.D, h = f.h, c = f.color || '#f3efe6';
    F.box(g, 0, 0, W, D, h - 2, c);
    poly(g, F.quadY(D + 0.002, 0.06, W - 0.06, 4, h - 6), shade(c, 0.93));
    var cakes = ['#f2c4c0', '#f6e3a8', '#8a5a3a', '#ffffff', '#c8e6c9', '#e8b56f'];
    [0.25, D - 0.25].forEach(function (yy, ri) {
      for (var t = 0.2; t < W - 0.1; t += 0.32) {
        var k = Math.round(t * 10) + ri * 2, col = cakes[k % cakes.length];
        F.cyl(g, t, yy, 0.11, h + (ri ? 0 : 12), 6, col);
        blob(g, F.P(t, yy, h + (ri ? 7 : 19)), 1.4, '#e94b3c');
      }
    });
    F.box(g, 0.02, 0.15, W - 0.04, 0.02, 12, '#e9e2d6', h + 10);
    var gg = el('g', { opacity: 0.32 }, g);
    F.box(gg, 0, 0, W, D, 24, '#dff3ff', h - 2);
    seg(g, F.P(0, D, h + 22), F.P(W, D, h + 22), 'rgba(255,255,255,.8)', 1);
  };
  // 花店：一排排铁桶插着花
  K.flowerbuckets = function (g, f, F) {
    var W = F.W, D = F.D, cols = ['#f7a7b8', '#ffffff', '#f6d38b', '#b9a2e6', '#f28a8a', '#e94b3c', '#ffb6c1'];
    F.box(g, 0, 0, W, D * 0.5, 16, '#a8865f');
    F.box(g, 0, D * 0.5, W, D * 0.5, 6, '#9a7b5a');
    [[D * 0.25, 16], [D * 0.75, 6]].forEach(function (row, ri) {
      for (var t = 0.15; t < W - 0.05; t += 0.26) {
        var k = Math.round(t * 10) + ri * 3;
        F.cyl(g, t, row[0], 0.1, row[1], 9, '#c8ccd0');
        var c = F.P(t, row[0], row[1] + 13);
        bush(g, [c[0], c[1] + 4], 0.32, GREENS);
        [[-2.5, -2], [2.5, -1], [0, -5], [-1, 1]].forEach(function (o, j) { blob(g, [c[0] + o[0], c[1] + o[1]], 2.4, cols[(k + j) % cols.length], { stroke: 'rgba(0,0,0,.12)', 'stroke-width': 0.4 }); });
      }
    });
  };
  // 理发店的转椅：底座、坐垫、靠背（朝着墙上的镜子）
  K.salonchair = function (g, f, F) {
    var W = F.W, D = F.D, c = f.color || '#3b3f46';
    F.cyl(g, W / 2, D / 2, W * 0.36, 0, 2, '#9aa2a8');
    F.cyl(g, W / 2, D / 2, 0.06, 2, 10, '#b8c2c8');
    F.box(g, 0.05, 0.05, W - 0.1, D - 0.1, 5, c, 12);
    F.box(g, 0, 0.1, 0.08, D - 0.2, 6, shade(c, 0.85), 17); F.box(g, W - 0.08, 0.1, 0.08, D - 0.2, 6, shade(c, 0.85), 17);
    F.box(g, 0.08, D - 0.14, W - 0.16, 0.1, 22, c, 15);
    F.box(g, W / 2 - 0.12, D - 0.12, 0.24, 0.08, 6, shade(c, 1.3), 37);
  };
  // 电影院：一排红座椅，椅背朝后（大家看着前面的银幕）
  K.seatrow = function (g, f, F) {
    var W = F.W, D = F.D, c = f.color || '#b93a3a';
    for (var t = 0; t + 0.5 <= W + 0.01; t += 0.55) {
      F.box(g, t + 0.02, 0.05, 0.5, D - 0.15, 9, shade(c, 0.85));
      F.box(g, t + 0.04, 0.05, 0.46, D - 0.25, 3, c, 9);
      F.box(g, t + 0.04, D - 0.2, 0.46, 0.14, 22, c, 9);
      F.box(g, t, 0.1, 0.05, D - 0.2, 6, '#3b3f46', 12);
    }
  };
  K.popcorn = function (g, f, F) {
    var W = F.W, D = F.D, h = f.h;
    F.box(g, 0, 0, W, D, h, '#c0392b');
    var gg = el('g', { opacity: 0.4 }, g);
    F.box(gg, 0.04, 0.04, W - 0.08, D - 0.08, 22, '#dff3ff', h);
    for (var i = 0; i < 10; i++) blob(g, F.P(0.12 + (i % 4) * (W - 0.24) / 3, 0.15 + Math.floor(i / 4) * 0.15, h + 3 + (i % 3) * 2), 2.6, '#f6e3a8');
    F.box(g, -0.02, -0.02, W + 0.04, D + 0.04, 4, '#e94b3c', h + 22);
  };
  // 墙上一排镜子（理发店），每面镜子上面一条灯
  A.WALL_KINDS.mirrorrow = function (g, it) {
    var w = it.wall, n = it.n || 2, gap = 0.2, mw = (it.b - it.a - gap * (n - 1)) / n;
    for (var i = 0; i < n; i++) {
      var a = it.a + i * (mw + gap), b = a + mw;
      poly(g, wallQuad(w, a, b, it.z1, it.z2), '#cfdde4', { stroke: '#e6e0d4', 'stroke-width': 2.4 });
      seg(g, wp(w, a + 0.15, it.z1 + 8), wp(w, a + 0.4, it.z2 - 10), 'rgba(255,255,255,.85)', 2);
      seg(g, wp(w, a + 0.28, it.z1 + 6), wp(w, a + 0.42, it.z1 + 18), 'rgba(255,255,255,.6)', 1.2);
      poly(g, wallQuad(w, a + 0.1, b - 0.1, it.z2 + 3, it.z2 + 6), '#fff6d8');
      poly(g, wallQuad(w, a, b, it.z1 - 10, it.z1 - 6), '#e6e0d4');
    }
  };
  // 电影院银幕：画面是片子里的一幕（夜空、月亮、一个回头的人影）
  A.WALL_KINDS.screen = function (g, it) {
    var w = it.wall, a = it.a, b = it.b, z1 = it.z1, z2 = it.z2;
    poly(g, wallQuad(w, a - 0.12, b + 0.12, z1 - 6, z2 + 6), '#1d1b26');
    poly(g, wallQuad(w, a, b, z1, z2), '#24305e');
    poly(g, wallQuad(w, a, b, z1, z1 + (z2 - z1) * 0.35), '#3b3f7a');
    poly(g, wallQuad(w, a, b, z1, z1 + (z2 - z1) * 0.12), '#e07a5f');
    blob(g, wp(w, a + (b - a) * 0.72, z1 + (z2 - z1) * 0.72), 12, '#f6e3a8');
    blob(g, wp(w, a + (b - a) * 0.72 + 0.1, z1 + (z2 - z1) * 0.74), 11, '#24305e');
    [[0.15, 0.85], [0.3, 0.65], [0.45, 0.9], [0.9, 0.5], [0.6, 0.78]].forEach(function (s) { blob(g, wp(w, a + (b - a) * s[0], z1 + (z2 - z1) * s[1]), 1.1, '#ffffff'); });
    var h = wp(w, a + (b - a) * 0.35, z1 + (z2 - z1) * 0.12);
    el('path', { d: 'M' + h[0].toFixed(1) + ',' + h[1].toFixed(1) + ' q-6,-20 0,-32 q9,-8 12,3 q3,15 -3,29 z', fill: '#141a33' }, g);
    blob(g, [h[0] + 4, h[1] - 37], 6, '#141a33');
  };
  A.WALL_GLOW.screen = function (it) {
    var c = wp(it.wall, (it.a + it.b) / 2, (it.z1 + it.z2) / 2);
    return [[[c[0], c[1] + 60], 260, 120]];
  };

  // 橘猫：缩成一团睡觉；z 是它躺的高度（比如书堆顶上）
  K.cat = function (g, f, F) { drawCat(g, F.P(F.W / 2, F.D / 2, f.z || 0), 1); };
  function drawCat(g, c, s) {
    el('ellipse', { cx: c[0], cy: c[1] - 5 * s, rx: 13 * s, ry: 7 * s, fill: '#f0a04b', stroke: '#c97a2c', 'stroke-width': 0.7 }, g);
    for (var i = 0; i < 3; i++) seg(g, [c[0] - 4 * s + i * 4 * s, c[1] - 11 * s], [c[0] - 2 * s + i * 4 * s, c[1] - 6 * s], '#d27f2e', 1.4);
    el('path', { d: 'M' + (c[0] + 10 * s) + ',' + (c[1] - 2 * s) + ' q8,1 6,-8', stroke: '#f0a04b', 'stroke-width': 3.2 * s, fill: 'none', 'stroke-linecap': 'round' }, g);
    var hx = c[0] - 11 * s, hy = c[1] - 7 * s;
    blob(g, [hx, hy], 6 * s, '#f0a04b', { stroke: '#c97a2c', 'stroke-width': 0.7 });
    poly(g, [[hx - 5 * s, hy - 3 * s], [hx - 5 * s, hy - 10 * s], [hx - 1 * s, hy - 5 * s]], '#f0a04b', { stroke: '#c97a2c', 'stroke-width': 0.6 });
    poly(g, [[hx + 1 * s, hy - 5 * s], [hx + 4 * s, hy - 10 * s], [hx + 5 * s, hy - 3 * s]], '#f0a04b', { stroke: '#c97a2c', 'stroke-width': 0.6 });
    seg(g, [hx - 3.5 * s, hy], [hx - 1.5 * s, hy + 0.6 * s], '#5a3a1a', 0.9); seg(g, [hx + 0.8 * s, hy + 0.6 * s], [hx + 2.8 * s, hy], '#5a3a1a', 0.9);
    blob(g, [hx - 0.4 * s, hy + 2 * s], 0.9 * s, '#e57a8a');
  }

  // ── 小人：Q 版，脚底在原点；look 决定发型和衣服 ─────────────
  function drawPerson(look, s) {
    look = look || {};
    var outer = el('g', { 'class': 'npc' });
    var g = el('g', { transform: 'scale(' + (s || 1) + ')' }, outer);
    s = 1;   // 下面都按 1 倍画，缩放交给外层
    var skin = look.skin || '#ffe3d1', hair = look.hair || '#3b2a20', top = look.top || '#9cc7de', bottom = look.bottom || '#4f5d75';
    el('ellipse', { cx: 0, cy: 0, rx: 13 * s, ry: 5 * s, fill: 'rgba(40,30,20,.22)' }, g);
    function R(x, y, w, h, fill, rx) { return el('rect', { x: x * s, y: y * s, width: w * s, height: h * s, rx: (rx || 0) * s, fill: fill, stroke: shade(fill, 0.7), 'stroke-width': 0.6 }, g); }
    if (look.style === 'long' || look.style === 'pony') R(-13, -76, 26, look.style === 'long' ? 40 : 30, hair, 10);
    R(-6, -24, 5, 22, look.legs || '#f3e9e0', 2); R(1, -24, 5, 22, look.legs || '#f3e9e0', 2);
    el('rect', { x: 1, y: -24, width: 2.4, height: 20, fill: 'rgba(0,0,0,.07)' }, g);
    R(-8, -4, 8, 4, '#4a3a30', 2); R(0, -4, 8, 4, '#4a3a30', 2);
    seg(g, [-6.5, -3.2], [-3.5, -3.2], 'rgba(255,255,255,.35)', 0.8); seg(g, [1.5, -3.2], [4.5, -3.2], 'rgba(255,255,255,.35)', 0.8);
    var low = look.dress ? top : bottom;
    el('path', { d: 'M' + (-9 * s) + ',' + (-50 * s) + ' L' + (9 * s) + ',' + (-50 * s) + ' L' + (13 * s) + ',' + (-20 * s) + ' L' + (-13 * s) + ',' + (-20 * s) + ' Z', fill: low, stroke: shade(low, 0.7), 'stroke-width': 0.6 }, g);
    el('path', { d: 'M3,-50 L9,-50 L13,-20 L5,-20 Z', fill: 'rgba(0,0,0,.08)' }, g);
    if (look.dress) seg(g, [-12.6, -21.5], [12.6, -21.5], shade(low, 0.82), 1.2);
    // 衣服：右半边暗一点，领口，袖口
    el('rect', { x: -3, y: -54, width: 6, height: 5, fill: shade(skin, 0.9) }, g);
    R(-9.5, -51, 19, 18, top, 5);
    el('path', { d: 'M2,-51 h3 a5,5 0 0 1 4.5,5 v8 a5,5 0 0 1 -5,5 h-2.5 z', fill: 'rgba(0,0,0,.08)' }, g);
    el('path', { d: 'M-4.5,-51 L0,-46 L4.5,-51 Z', fill: shade(top, 1.35), stroke: shade(top, 0.75), 'stroke-width': 0.5 }, g);
    if (look.apron) { R(-7, -44, 14, 24, look.apron, 2); seg(g, [-7, -44], [-9, -50], look.apron, 1.2); seg(g, [7, -44], [9, -50], look.apron, 1.2); el('rect', { x: -3.5, y: -34, width: 7, height: 5, rx: 1, fill: shade(look.apron, 0.92) }, g); }
    R(-14, -49, 5, 18, top, 2.5); R(9, -49, 5, 18, shade(top, 0.9), 2.5);
    seg(g, [-14, -34], [-9, -34], shade(top, 0.78), 0.8); seg(g, [9, -34], [14, -34], shade(top, 0.7), 0.8);
    blob(g, [-11.5 * s, -30 * s], 2.6 * s, skin); blob(g, [11.5 * s, -30 * s], 2.6 * s, shade(skin, 0.95));
    blob(g, [0, -64 * s], 14 * s, skin, { stroke: shade(skin, 0.8), 'stroke-width': 0.6 });
    // 头发：顶 + 刘海 + 两侧鬓发 + 一道高光
    if (look.style !== 'bald') {
      var lock = look.style === 'short' ? 7 : 12;
      R(-14.6, -66, 4.2, lock, hair, 2); R(10.4, -66, 4.2, lock, hair, 2);
    }
    el('path', { d: 'M' + (-14.5 * s) + ',' + (-62 * s) + ' a14.5,14.5 0 0 1 ' + (29 * s) + ',0 q-6,-4 -12,-2 q-4,-5 -9,0 q-5,-1 -8,2 z', fill: hair, stroke: shade(hair, 0.7), 'stroke-width': 0.6 }, g);
    if (look.style !== 'bald') el('path', { d: 'M-8,-74 q6,-4 13,-1', stroke: shade(hair, 1.6), 'stroke-width': 1.6, fill: 'none', 'stroke-linecap': 'round', opacity: 0.55 }, g);
    if (look.style === 'bun') blob(g, [0, -80 * s], 6 * s, hair, { stroke: shade(hair, 0.7), 'stroke-width': 0.6 });
    if (look.style === 'pony') el('path', { d: 'M' + (10 * s) + ',' + (-72 * s) + ' q10,6 6,22', stroke: hair, 'stroke-width': 5 * s, fill: 'none', 'stroke-linecap': 'round' }, g);
    if (look.style === 'bald') el('path', { d: 'M' + (-14 * s) + ',' + (-60 * s) + ' q-1,-6 3,-8 M' + (14 * s) + ',' + (-60 * s) + ' q1,-6 -3,-8', stroke: hair, 'stroke-width': 3 * s, fill: 'none' }, g);
    el('ellipse', { cx: -5 * s, cy: -61 * s, rx: 1.6 * s, ry: 2.2 * s, fill: '#2b2b33' }, g);
    el('ellipse', { cx: 5 * s, cy: -61 * s, rx: 1.6 * s, ry: 2.2 * s, fill: '#2b2b33' }, g);
    blob(g, [-4.4, -62], 0.6, '#ffffff'); blob(g, [5.6, -62], 0.6, '#ffffff');
    blob(g, [-8 * s, -57 * s], 2 * s, '#f7a7b8', { opacity: 0.6 }); blob(g, [8 * s, -57 * s], 2 * s, '#f7a7b8', { opacity: 0.6 });
    el('path', { d: 'M' + (-2 * s) + ',' + (-55.5 * s) + ' q2,1.6 4,0', stroke: '#b5656f', 'stroke-width': 0.9, fill: 'none' }, g);
    if (look.glasses) {
      el('circle', { cx: -5 * s, cy: -61 * s, r: 3.6 * s, fill: 'none', stroke: '#333', 'stroke-width': 0.9 }, g);
      el('circle', { cx: 5 * s, cy: -61 * s, r: 3.6 * s, fill: 'none', stroke: '#333', 'stroke-width': 0.9 }, g);
      seg(g, [-1.4 * s, -61 * s], [1.4 * s, -61 * s], '#333', 0.9);
    }
    return outer;
  }

  // ── 墙上：菜单板、招牌字、墙架、软木板 ─────────────────────
  // 墙面上的字：y0 墙沿 x 走，x0 墙沿 -y 走，都用斜切贴上去
  function wallText(g, wall, a, z, text, size, fill, anchor) {
    var p = wp(wall, a, z);
    var m = wall === 'y0' ? '1,0.5,0,1,' : '1,-0.5,0,1,';
    var t = el('text', { transform: 'matrix(' + m + p[0].toFixed(1) + ',' + p[1].toFixed(1) + ')', 'font-size': size, fill: fill, 'text-anchor': anchor || 'start', 'font-weight': 600 }, g);
    t.textContent = text;
    return t;
  }
  A.wallText = wallText;
  var W = A.WALL_KINDS;
  W.menuboard = function (g, it) {
    var w = it.wall, a = it.a, b = it.b, z1 = it.z1, z2 = it.z2;
    poly(g, wallQuad(w, a, b, z1, z2), '#2f3a35', { stroke: '#8a6440', 'stroke-width': 2.4 });
    var lines = it.lines || [], st = w === 'y0' ? a + 0.12 : b - 0.12;
    if (it.title) wallText(g, w, st, z2 - 11, it.title, 8.5, '#f6e3a8');
    lines.forEach(function (l, i) { wallText(g, w, st, z2 - 22 - i * 9, l, 6.5, '#f3efe6'); });
  };
  W.sign = function (g, it) {
    var w = it.wall, a = it.a, b = it.b;
    poly(g, wallQuad(w, a, b, it.z1, it.z2), it.bg || '#fffaf0', { stroke: it.border || '#b7926a', 'stroke-width': 1.4 });
    wallText(g, w, w === 'y0' ? a + 0.14 : b - 0.14, it.z1 + (it.z2 - it.z1) * 0.28, it.text, it.size || 11, it.color || '#6b5442');
  };
  W.shelfwall = function (g, it) {
    var w = it.wall, a = it.a, b = it.b, z = it.z1;
    var cols = GOODS[it.goods || 'jars'];
    for (var r = 0; r < (it.rows || 2); r++) {
      var zz = z + r * 22;
      if (w === 'y0') A.box(g, a, 0, b - a, 0.28, 2.5, '#c9a079', zz); else A.box(g, 0, a, 0.28, b - a, 2.5, '#c9a079', zz);
      var k = r * 3;
      for (var t = a + 0.12; t < b - 0.1; t += 0.22) {
        var c = cols[k++ % cols.length];
        if (w === 'y0') A.cyl(g, t, 0.14, 0.06, zz + 2.5, 8 + (k % 3) * 2, c); else A.cyl(g, 0.14, t, 0.06, zz + 2.5, 8 + (k % 3) * 2, c);
      }
    }
  };
  W.noticeboard = function (g, it) {
    var w = it.wall, a = it.a, b = it.b, z1 = it.z1, z2 = it.z2;
    poly(g, wallQuad(w, a, b, z1, z2), '#c9a06a', { stroke: '#8a6440', 'stroke-width': 1.6 });
    [['#ffffff', 0.1, 0.4, 0.55, 0.9], ['#f6e3a8', 0.45, 0.8, 0.35, 0.8], ['#bfe1f5', 0.2, 0.55, 0.1, 0.45], ['#f2c9c0', 0.6, 0.9, 0.1, 0.5]].forEach(function (n) {
      poly(g, wallQuad(w, a + (b - a) * n[1], a + (b - a) * n[2], z1 + (z2 - z1) * n[3], z1 + (z2 - z1) * n[4]), n[0]);
      blob(g, wp(w, a + (b - a) * (n[1] + n[2]) / 2, z1 + (z2 - z1) * n[4] - 2), 1.2, '#d9534f');
    });
  };
  W.bigwindow = function (g, it, light) {
    var w = it.wall, a = it.a, b = it.b, z1 = it.z1, z2 = it.z2;
    poly(g, wallQuad(w, a - 0.06, b + 0.06, z1 - 4, z2 + 4), '#4a4f55');
    poly(g, wallQuad(w, a, b, z1, z2), 'url(#sky)');
    if (light.key !== 'night') {
      poly(g, wallQuad(w, a + 0.1, a + 0.6, z1, z1 + 26), 'rgba(140,160,190,.35)');
      poly(g, wallQuad(w, b - 0.8, b - 0.2, z1, z1 + 36), 'rgba(140,160,190,.3)');
      A.leaf(g, wp(w, a + (b - a) * 0.5, z1 + 30), 18, 9, 0, 'rgba(120,180,120,.35)');
    } else {
      for (var i = 0; i < 6; i++) blob(g, wp(w, a + (b - a) * ((i * 37) % 100) / 100, z1 + (z2 - z1) * ((i * 53) % 100) / 100), 0.9, '#ffffff');
    }
    for (var t = a + 0.75; t < b - 0.2; t += 0.75) seg(g, wp(w, t, z1), wp(w, t, z2), '#4a4f55', 2.4);
    seg(g, wp(w, a, z1 + (z2 - z1) * 0.7), wp(w, b, z1 + (z2 - z1) * 0.7), '#4a4f55', 2);
  };
  W.lockers = function (g, it) {
    var w = it.wall, a = it.a, b = it.b, z1 = it.z1, z2 = it.z2;
    poly(g, wallQuad(w, a, b, z1, z2), '#4f9a5a', { stroke: '#3b7a46', 'stroke-width': 1 });
    for (var t = a + 0.3; t < b; t += 0.3) seg(g, wp(w, t, z1), wp(w, t, z2), '#3b7a46', 0.8);
    for (var z = z1 + 14; z < z2; z += 14) seg(g, wp(w, a, z), wp(w, b, z), '#3b7a46', 0.8);
  };

  A.drawPerson = drawPerson;
  A.drawCat = drawCat;
  A.GOODS = GOODS;
})();
