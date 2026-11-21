// 精细建模工具箱（2026-11-11）：interiors-realistic.js 的家 / 店铺用它搭圆角家具、布艺、植物、院子。
// 这一份只放「怎么造」：几何体（圆角板、车削件、弯管、枕头、叶片）、材质和贴图、家具朝向；
// 具体每件家具长什么样在 interior-kit-furniture.js，墙和院子在 interior-kit-home.js。
(function () {
  'use strict';
  var parts = window.__InteriorKitParts = window.__InteriorKitParts || [];
  window.__InteriorKit = function (K) {
    var kit = { furniture: {}, wall: {}, shop: new Set(), P: {} };
    parts.forEach(function (p) { p(K, kit); });
    return kit;
  };

  parts.push(function (K, kit) {
    const T = K.T, P = kit.P, noise = K.noise;
    const o3 = new T.Object3D(); o3.rotation.order = 'YXZ';
    const q = v => Math.round(v * 500) / 500;          // 尺寸取整到 2 毫米，几何体才好复用
    const rnd = (i, a, b) => a + noise(i) * (b - a);
    P.rnd = rnd;

    // ── 摆放：位置 + 缩放 + 先俯仰后转向（YXZ），烘进这件家具的网格 ──
    function put(key, make, m, x, y, z, sx, sy, sz, yaw, pitch, roll) {
      o3.position.set(x, y, z); o3.scale.set(sx, sy, sz); o3.rotation.set(pitch || 0, yaw || 0, roll || 0); o3.updateMatrix(); K.addM(key, make, o3.matrix, m);
    }
    P.put = put;

    // ── 圆角盒：边角是真的圆弧（n = 每 45° 几段），贴图按「米」铺、木纹顺着长边 ──
    function rbGeo(w, h, d, r, n) {
      const half = [w / 2, h / 2, d / 2]; r = Math.max(0, Math.min(r, half[0] - 1e-4, half[1] - 1e-4, half[2] - 1e-4)); if (r < 5e-4) r = 0;
      const coords = a => { if (!r) return [-a, a]; const o = []; for (let i = n; i >= 0; i--) o.push(-(a - r) - r * Math.tan(Math.PI / 4 * i / n)); for (let i = 0; i <= n; i++) o.push((a - r) + r * Math.tan(Math.PI / 4 * i / n)); return o; };
      const pos = [], nor = [], uv = [], idx = [], off = noise(w * 7.3 + h * 3.1 + d * 5.7) * 3;
      for (let k = 0; k < 3; k++) {
        const u = (k + 1) % 3, v = (k + 2) % 3, cu = coords(half[u]), cv = coords(half[v]);
        for (const s of [1, -1]) {
          const base = pos.length / 3;
          for (let j = 0; j < cv.length; j++) for (let i = 0; i < cu.length; i++) {
            const p = [0, 0, 0]; p[k] = s * half[k]; p[u] = cu[i]; p[v] = cv[j];
            const c = [0, 1, 2].map(a => Math.max(-(half[a] - r), Math.min(half[a] - r, p[a])));
            let dx = p[0] - c[0], dy = p[1] - c[1], dz = p[2] - c[2]; const l = Math.hypot(dx, dy, dz);
            if (l > 1e-9) { dx /= l; dy /= l; dz /= l; } else { dx = k === 0 ? s : 0; dy = k === 1 ? s : 0; dz = k === 2 ? s : 0; }
            pos.push(c[0] + dx * r, c[1] + dy * r, c[2] + dz * r); nor.push(dx, dy, dz);
            if (half[u] >= half[v]) uv.push(cu[i] + off, cv[j] + off * .7); else uv.push(cv[j] + off, cu[i] + off * .7);
          }
          for (let j = 0; j < cv.length - 1; j++) for (let i = 0; i < cu.length - 1; i++) {
            const a = base + j * cu.length + i, b = a + 1, c2 = a + cu.length, d2 = c2 + 1;
            if (s > 0) idx.push(a, b, d2, a, d2, c2); else idx.push(a, d2, b, a, c2, d2);
          }
        }
      }
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); return g;
    }
    // y 是中心高度；r 省略时给一道很细的倒角（木器、电器的边都不是刀切的）
    function rb(x, y, z, w, h, d, m, r, n, yaw, pitch, roll) {
      w = Math.max(.002, q(w)); h = Math.max(.002, q(h)); d = Math.max(.002, q(d));
      if (r == null) r = Math.min(.008, Math.min(w, h, d) * .25); r = q(r); n = n || 1;
      if (r < .0035) r = 0;                                   // 太细的倒角看不出来，省面
      if (n > 2 && Math.max(w, h, d) < .9) n = 2;
      put('rb:' + w + ':' + h + ':' + d + ':' + r + ':' + n, () => rbGeo(w, h, d, r, n), m, x, y, z, 1, 1, 1, yaw, pitch, roll);
    }
    // 底面落在 y0 上的写法（大部分家具从地面往上摞）
    function rbb(x, y0, z, w, h, d, m, r, n, yaw) { rb(x, y0 + h / 2, z, w, h, d, m, r, n, yaw); }
    P.rb = rb; P.rbb = rbb;

    // ── 圆柱 / 圆台 / 球 / 半球 ──
    function cyl(x, y, z, r, h, m, rTop, seg) {
      const ratio = rTop == null ? 1 : Math.round(rTop / r * 50) / 50, s = seg || 20;
      put('cy:' + s + ':' + ratio, () => new T.CylinderGeometry(ratio, 1, 1, s), m, x, y, z, r, h, r);
    }
    function cylb(x, y0, z, r, h, m, rTop, seg) { cyl(x, y0 + h / 2, z, r, h, m, rTop, seg); }
    // 横着的圆柱：axis 'x' 或 'z'
    function cylH(x, y, z, r, len, m, axis, seg) { const s = seg || 20; put('cy:' + s + ':1', () => new T.CylinderGeometry(1, 1, 1, s), m, x, y, z, r, len, r, 0, axis === 'z' ? Math.PI / 2 : 0, axis === 'z' ? 0 : Math.PI / 2); }
    function ball(x, y, z, rx, ry, rz, m, yaw, pitch, roll) { put('ball', () => new T.SphereGeometry(1, 16, 10), m, x, y, z, rx, ry == null ? rx : ry, rz == null ? rx : rz, yaw, pitch, roll); }
    function dome(x, y, z, rx, ry, rz, m) { put('dome', () => new T.SphereGeometry(1, 18, 7, 0, Math.PI * 2, 0, Math.PI / 2), m, x, y, z, rx, ry, rz); }
    const va = new T.Vector3(), vb = new T.Vector3(), up = new T.Vector3(0, 1, 0), m4 = new T.Matrix4(), qt = new T.Quaternion(), sc = new T.Vector3();
    // 两点之间的一根圆杆（桌腿斜撑、花茎、晾衣杆）
    function rod(a, b, r, m, r2) {
      va.set(a[0], a[1], a[2]); vb.set(b[0], b[1], b[2]); const len = va.distanceTo(vb); if (len < 1e-5) return;
      const ratio = r2 == null ? 1 : Math.round(r2 / r * 20) / 20, key = 'cy:12:' + ratio;
      qt.setFromUnitVectors(up, vb.clone().sub(va).normalize()); sc.set(r, len, r); m4.compose(va.add(vb).multiplyScalar(.5), qt, sc);
      K.addM(key, () => new T.CylinderGeometry(ratio, 1, 1, 12), m4, m);
    }
    P.cyl = cyl; P.cylb = cylb; P.cylH = cylH; P.ball = ball; P.dome = dome; P.rod = rod;

    // ── 车削件：给一条轮廓线 [半径, 高度]…，转一圈（花盆、灯罩、马桶、碗、瓶子）──
    function lathe(pts, x, y, z, sx, sy, m, seg, yaw, pitch, roll, sz) {
      const key = 'la:' + (seg || 22) + ':' + pts.map(p => p[0] + ',' + p[1]).join(';');
      put(key, () => { const g = new T.LatheGeometry(pts.map(p => new T.Vector2(Math.max(0.0001, p[0]), p[1])), seg || 22); g.computeVertexNormals(); return g; }, m, x, y, z, sx, sy, sz == null ? sx : sz, yaw, pitch, roll);
    }
    // 方锥台（油烟机罩、灯罩、花箱）：底 1×1、顶 top×top、高 1，四个面是平的
    function frustum(x, y, z, w, h, d, m, top, yaw) {
      const t = Math.round((top == null ? .5 : top) * 50) / 50;
      put('fr:' + t, () => { let g = new T.CylinderGeometry(t * Math.SQRT1_2, Math.SQRT1_2, 1, 4); g.rotateY(Math.PI / 4); g = g.toNonIndexed(); g.computeVertexNormals(); return g; }, m, x, y, z, w, h, d, yaw);
    }
    P.frustum = frustum;
    // ── 弯管：过几个点的光滑曲线（水龙头、藤条、电线、椅背）──
    function tube(pts, r, m, seg, radial, closed) {
      const key = 'tu:' + r + ':' + (seg || 0) + ':' + (closed ? 1 : 0) + ':' + pts.map(p => p.map(v => Math.round(v * 1000)).join(',')).join(';');
      K.addM(key, () => new T.TubeGeometry(new T.CatmullRomCurve3(pts.map(p => new T.Vector3(p[0], p[1], p[2])), !!closed, 'catmullrom', .5), seg || Math.max(8, pts.length * 6), r, radial || 8, !!closed), new T.Matrix4(), m);
    }
    function torus(x, y, z, R, r, m, yaw, pitch, roll, arc) { const a = arc || Math.PI * 2, rr = Math.round(r / R * 200) / 200; put('to:' + rr + ':' + Math.round(a * 100), () => new T.TorusGeometry(1, rr, 10, 36, a), m, x, y, z, R, R, R, yaw, pitch, roll); }
    P.lathe = lathe; P.tube = tube; P.torus = torus;

    // ── 枕头 / 靠垫：四边收薄、中间鼓起来 ──
    function pillowGeo() {
      const g = new T.SphereGeometry(1, 22, 14), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        const sx = Math.sign(x) * Math.pow(Math.abs(x), .55), sz = Math.sign(z) * Math.pow(Math.abs(z), .55), e = Math.max(Math.abs(sx), Math.abs(sz));
        p.setXYZ(i, sx * .5, y * .5 * (1 - .62 * Math.pow(e, 3.2)), sz * .5);
      }
      g.computeVertexNormals(); return g;
    }
    function pillow(x, y, z, w, h, d, m, yaw, pitch, roll) { put('pillow', pillowGeo, m, x, y, z, w, h, d, yaw, pitch, roll); }
    // ── 软垫：比圆角盒更「鼓」的坐垫（上表面微微拱起）──
    function cushionGeo() {
      const g = rbGeo(1, 1, 1, .22, 3), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); if (y > 0) p.setY(i, y + .09 * (1 - Math.min(1, (x * x + z * z) * 3.2)) * (y / .5)); }
      g.computeVertexNormals(); return g;
    }
    function cushion(x, y, z, w, h, d, m, yaw, pitch, roll) { put('cushion', cushionGeo, m, x, y, z, w, h, d, yaw, pitch, roll); }
    P.pillow = pillow; P.cushion = cushion;

    // ── 平面：贴在地上的（阴影、图案）/ 立着的（画、屏幕）──
    function flat(x, y, z, w, d, m, yaw) { put('flat', () => { const g = new T.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2); return g; }, m, x, y, z, w, 1, d, yaw); }
    function card(x, y, z, w, h, m, yaw, pitch, roll) { put('card', () => new T.PlaneGeometry(1, 1), m, x, y, z, w, h, 1, yaw, pitch, roll); }
    P.flat = flat; P.card = card;

    // ══ 贴图 ═══════════════════════════════════════════════════
    const hex = c => '#' + new T.Color(c).getHexString();
    function shade(c, k) { const col = new T.Color(c), h = {}; col.getHSL(h); col.setHSL(h.h, Math.max(0, Math.min(1, h.s * (k > 0 ? 1 - k * .2 : 1 + (-k) * .15))), Math.max(0, Math.min(1, h.l + k * (k > 0 ? 1 - h.l : h.l)))); return '#' + col.getHexString(); }
    P.shade = shade; P.hex = hex;
    function speckle(g, W, H, n, amp) { const im = g.getImageData(0, 0, W, H), d = im.data; for (let i = 0; i < d.length; i += 4) { const v = (noise(i * .37 + n) - .5) * amp; d[i] += v; d[i + 1] += v; d[i + 2] += v; } g.putImageData(im, 0, 0); }
    const TEX = {
      // 木纹：1 米见方，纹理顺着 U；浅底色，由材质颜色去染
      wood: () => K.texx('k-wood', 1024, 1024, (g, W, H) => {
        g.fillStyle = '#efe5d6'; g.fillRect(0, 0, W, H);
        for (let i = 0; i < 46; i++) { const y = noise(i + 3) * H, hh = 14 + noise(i + 9) * 60; g.fillStyle = 'rgba(120,82,44,' + (.02 + noise(i + 5) * .05) + ')'; g.fillRect(0, y, W, hh); }
        for (let i = 0; i < 1500; i++) { const y = noise(i + 14) * H, a = .02 + noise(i) * .085, ph = noise(i + 40) * 6.28, am = 1.5 + noise(i + 22) * 5; g.strokeStyle = 'rgba(96,60,28,' + a + ')'; g.lineWidth = .4 + noise(i + 1) * 1.5; g.beginPath(); for (let x = 0; x <= W; x += 64) { const yy = y + Math.sin(x / W * Math.PI * 2 + ph) * am; if (x) g.lineTo(x, yy); else g.moveTo(x, yy); } g.stroke(); }
        for (let j = 0; j < 7; j++) { const x = noise(j + 99) * W, y = noise(j + 93) * H; g.strokeStyle = 'rgba(104,66,34,.05)'; g.lineWidth = 1.2; for (let k = 0; k < 9; k++) { g.beginPath(); g.ellipse(x, y, 30 + k * 16, 2 + k * 1.4, 0, 0, Math.PI * 2); g.stroke(); } }
        speckle(g, W, H, 3, 7);
      }),
      // 地板：2.4 米见方，12 条 20 厘米宽的板，每条深浅略有不同、错缝拼
      planks: () => K.texx('k-planks', 1024, 1024, (g, W, H) => {
        const rows = 12, rh = H / rows;
        for (let j = 0; j < rows; j++) {
          let x = -noise(j * 7 + 1) * W * .5;
          for (let k = 0; x < W; k++) {
            const len = W * (.34 + noise(j * 13 + k * 5) * .3), tone = 226 + Math.round((noise(j * 31 + k * 17) - .5) * 34);
            g.fillStyle = 'rgb(' + tone + ',' + Math.round(tone * .955) + ',' + Math.round(tone * .9) + ')'; g.fillRect(x, j * rh, len, rh);
            g.save(); g.beginPath(); g.rect(x, j * rh, len, rh); g.clip();
            for (let i = 0; i < 26; i++) { const y = j * rh + noise(i + j * 9 + k * 3) * rh; g.strokeStyle = 'rgba(92,58,28,' + (.03 + noise(i + k) * .08) + ')'; g.lineWidth = .5 + noise(i * 3 + j) * 1.2; g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x + len * .3, y + (noise(i + 5) - .5) * 7, x + len * .7, y + (noise(i + 8) - .5) * 7, x + len, y + (noise(i + 2) - .5) * 4); g.stroke(); }
            if (noise(j * 3 + k * 11) > .72) { const kx = x + len * (.2 + noise(k + j) * .6), ky = j * rh + rh * (.3 + noise(k * 5 + j) * .4); g.strokeStyle = 'rgba(86,52,26,.16)'; for (let q2 = 0; q2 < 4; q2++) { g.beginPath(); g.ellipse(kx, ky, 4 + q2 * 5, 1.5 + q2 * 1.6, 0, 0, 7); g.stroke(); } }
            g.restore();
            g.fillStyle = 'rgba(60,38,20,.34)'; g.fillRect(x + len - 1.2, j * rh, 2.2, rh);
            x += len;
          }
          g.fillStyle = 'rgba(60,38,20,.36)'; g.fillRect(0, j * rh - 1, W, 2.2); g.fillStyle = 'rgba(255,255,255,.1)'; g.fillRect(0, j * rh + 1.4, W, 1.2);
        }
        speckle(g, W, H, 11, 6);
      }),
      // 户外防腐木：板更宽、缝更深、颜色更斑驳
      deck: () => K.texx('k-deck', 1024, 1024, (g, W, H) => {
        const rows = 8, rh = H / rows;
        for (let j = 0; j < rows; j++) {
          const tone = 214 + Math.round((noise(j * 31) - .5) * 40); g.fillStyle = 'rgb(' + tone + ',' + Math.round(tone * .94) + ',' + Math.round(tone * .87) + ')'; g.fillRect(0, j * rh, W, rh);
          for (let i = 0; i < 60; i++) { const y = j * rh + noise(i + j * 9) * rh; g.strokeStyle = 'rgba(70,46,26,' + (.04 + noise(i + j) * .1) + ')'; g.lineWidth = .6 + noise(i * 3 + j) * 1.6; g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(W * .3, y + (noise(i + 5) - .5) * 9, W * .7, y + (noise(i + 8) - .5) * 9, W, y); g.stroke(); }
          g.fillStyle = 'rgba(30,20,12,.78)'; g.fillRect(0, j * rh - 3, W, 6); g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(0, j * rh + 3, W, 2);
          for (const sx of [W * .25, W * .75]) { g.fillStyle = 'rgba(40,36,34,.55)'; g.beginPath(); g.arc(sx + (j % 2) * 30, j * rh + rh * .5, 3.5, 0, 7); g.fill(); }
        }
        speckle(g, W, H, 17, 9);
      }),
      // 方砖：0.6 米见方里 2×2 块，带砖缝和一点釉面起伏
      tile: () => K.texx('k-tile', 512, 512, (g, W, H) => {
        g.fillStyle = '#c9cfd0'; g.fillRect(0, 0, W, H);
        for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { const x = i * W / 2 + 4, y = j * H / 2 + 4, s = W / 2 - 8, t = 240 + Math.round((noise(i * 3 + j * 7) - .5) * 10); const gr = g.createLinearGradient(x, y, x + s, y + s); gr.addColorStop(0, 'rgb(' + (t + 8) + ',' + (t + 8) + ',' + (t + 8) + ')'); gr.addColorStop(1, 'rgb(' + (t - 8) + ',' + (t - 7) + ',' + (t - 5) + ')'); g.fillStyle = gr; g.beginPath(); g.roundRect(x, y, s, s, 5); g.fill(); }
        speckle(g, W, H, 23, 5);
      }),
      // 棋盘格：0.9 米见方里 2×2 块，两种深浅（由材质颜色统一染色）
      check: () => K.texx('k-check', 512, 512, (g, W, H) => {
        g.fillStyle = '#b9b2a6'; g.fillRect(0, 0, W, H);
        for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { const x = i * W / 2 + 3, y = j * H / 2 + 3, s = W / 2 - 6; g.fillStyle = (i + j) % 2 ? '#dcd2c2' : '#fbf8f2'; g.beginPath(); g.roundRect(x, y, s, s, 3); g.fill(); for (let k = 0; k < 14; k++) { g.strokeStyle = 'rgba(150,140,125,' + (.05 + noise(k + i * 5 + j * 9) * .09) + ')'; g.lineWidth = .6 + noise(k * 3) * 1.4; g.beginPath(); const x0 = x + noise(k + i * 7 + j) * s, y0 = y + noise(k * 5 + j * 3 + i) * s; g.moveTo(x0, y0); g.bezierCurveTo(x0 + 40, y0 + 20, x0 + 60, y0 - 30, x0 + 110, y0 + 12); g.stroke(); } }
        speckle(g, W, H, 29, 5);
      }),
      // 墙面瓷砖（卫生间、灶台后面）：小白砖，错缝
      subway: () => K.texx('k-subway', 512, 512, (g, W, H) => {
        g.fillStyle = '#c4cbcc'; g.fillRect(0, 0, W, H); const rows = 8, rh = H / rows, bw = W / 4;
        for (let j = 0; j < rows; j++) for (let i = -1; i < 5; i++) { const x = i * bw + (j % 2) * bw / 2 + 2, y = j * rh + 2, t = 244 + Math.round((noise(i * 5 + j * 11) - .5) * 12); const gr = g.createLinearGradient(0, y, 0, y + rh); gr.addColorStop(0, 'rgb(' + (t + 6) + ',' + (t + 7) + ',' + (t + 7) + ')'); gr.addColorStop(1, 'rgb(' + (t - 10) + ',' + (t - 8) + ',' + (t - 7) + ')'); g.fillStyle = gr; g.beginPath(); g.roundRect(x, y, bw - 4, rh - 4, 3); g.fill(); }
      }),
      fabric: () => K.texx('k-fabric', 256, 256, (g, W, H) => {
        g.fillStyle = '#eeeeea'; g.fillRect(0, 0, W, H);
        for (let i = 0; i < W; i += 4) { g.fillStyle = 'rgba(70,70,62,' + (.07 + noise(i) * .07) + ')'; g.fillRect(i, 0, 1.6, H); g.fillStyle = 'rgba(255,255,255,.2)'; g.fillRect(i + 2, 0, 1, H); }
        for (let j = 0; j < H; j += 4) { g.fillStyle = 'rgba(70,70,62,' + (.07 + noise(j + 50) * .07) + ')'; g.fillRect(0, j, W, 1.6); }
        speckle(g, W, H, 31, 13);
      }),
      linen: () => K.texx('k-linen', 256, 256, (g, W, H) => {
        g.fillStyle = '#f2f1ec'; g.fillRect(0, 0, W, H);
        for (let i = 0; i < 520; i++) { const h1 = i % 2; g.strokeStyle = 'rgba(100,96,84,' + (.04 + noise(i) * .1) + ')'; g.lineWidth = .6 + noise(i + 7) * 1.1; g.beginPath(); const p = noise(i + 3) * W, a = noise(i + 11) * W, l = 18 + noise(i + 5) * 70; if (h1) { g.moveTo(a, p); g.lineTo(a + l, p); } else { g.moveTo(p, a); g.lineTo(p, a + l); } g.stroke(); }
        speckle(g, W, H, 37, 9);
      }),
      knit: () => K.texx('k-knit', 256, 256, (g, W, H) => {
        g.fillStyle = '#ecebe6'; g.fillRect(0, 0, W, H); g.lineWidth = 3.2; g.lineCap = 'round';
        for (let j = 0; j < 16; j++) for (let i = 0; i < 16; i++) { const x = i * 16, y = j * 16; g.strokeStyle = 'rgba(60,58,50,.2)'; g.beginPath(); g.moveTo(x + 2, y + 2); g.lineTo(x + 8, y + 13); g.lineTo(x + 14, y + 2); g.stroke(); g.strokeStyle = 'rgba(255,255,255,.4)'; g.beginPath(); g.moveTo(x + 3.5, y + 2); g.lineTo(x + 8, y + 10.5); g.stroke(); }
      }),
      rattan: () => K.texx('k-rattan', 256, 256, (g, W, H) => {
        g.fillStyle = '#5f4a30'; g.fillRect(0, 0, W, H); const s = 32;
        for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) { const x = i * s, y = j * s, hz = (i + j) % 2; const gr = hz ? g.createLinearGradient(0, y, 0, y + s) : g.createLinearGradient(x, 0, x + s, 0); gr.addColorStop(0, '#c9a56f'); gr.addColorStop(.5, '#f1dcae'); gr.addColorStop(1, '#b58d58'); g.fillStyle = gr; if (hz) g.fillRect(x - 3, y + 5, s + 6, s - 10); else g.fillRect(x + 5, y - 3, s - 10, s + 6); }
      }),
      plaster: () => K.texx('k-plaster', 512, 512, (g, W, H) => {
        g.fillStyle = '#f4f3ef'; g.fillRect(0, 0, W, H);
        for (let i = 0; i < 240; i++) { const x = noise(i + 2) * W, y = noise(i + 8) * H, r = 20 + noise(i + 4) * 80, rg = g.createRadialGradient(x, y, 0, x, y, r); rg.addColorStop(0, i % 2 ? 'rgba(255,255,255,.09)' : 'rgba(120,112,100,.05)'); rg.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = rg; g.fillRect(x - r, y - r, r * 2, r * 2); }
        speckle(g, W, H, 41, 7);
      }),
      terrazzo: () => K.texx('k-terrazzo', 512, 512, (g, W, H) => {
        g.fillStyle = '#efede6'; g.fillRect(0, 0, W, H);
        const cols = ['#b9b3a6', '#d9c4a8', '#8e948f', '#e3d9c8', '#c7a58c', '#a9b6b3'];
        for (let i = 0; i < 620; i++) { g.fillStyle = cols[i % cols.length]; g.globalAlpha = .55 + noise(i) * .4; const x = noise(i + 2) * W, y = noise(i + 9) * H, r = 1.5 + noise(i + 5) * 6; g.beginPath(); g.moveTo(x + r, y); for (let k = 1; k < 6; k++) { const a = k / 6 * 6.28, rr = r * (.55 + noise(i * 7 + k) * .6); g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } g.fill(); }
        g.globalAlpha = 1; speckle(g, W, H, 43, 5);
      }),
      marble: () => K.texx('k-marble', 1024, 1024, (g, W, H) => {
        g.fillStyle = '#f6f5f1'; g.fillRect(0, 0, W, H);
        for (let i = 0; i < 34; i++) { let x = noise(i + 2) * W, y = noise(i + 8) * H; g.strokeStyle = 'rgba(120,124,128,' + (.05 + noise(i) * .16) + ')'; g.lineWidth = .6 + noise(i + 4) * 2.6; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 9; k++) { x += 30 + noise(i * 9 + k) * 90; y += (noise(i * 5 + k * 3) - .45) * 110; g.lineTo(x, y); } g.stroke(); }
        for (let i = 0; i < 70; i++) { const x = noise(i + 20) * W, y = noise(i + 80) * H, r = 40 + noise(i + 40) * 160, rg = g.createRadialGradient(x, y, 0, x, y, r); rg.addColorStop(0, 'rgba(150,152,156,.07)'); rg.addColorStop(1, 'rgba(150,152,156,0)'); g.fillStyle = rg; g.fillRect(x - r, y - r, r * 2, r * 2); }
      }),
      brick: () => K.texx('k-brick', 512, 512, (g, W, H) => {
        g.fillStyle = '#d9d2c4'; g.fillRect(0, 0, W, H); const rows = 8, rh = H / rows, bw = W / 4;
        for (let j = 0; j < rows; j++) for (let i = -1; i < 5; i++) { const x = i * bw + (j % 2) * bw / 2 + 3, y = j * rh + 3, t = noise(i * 5 + j * 11 + 2); g.fillStyle = 'rgb(' + Math.round(186 + t * 40) + ',' + Math.round(112 + t * 34) + ',' + Math.round(86 + t * 26) + ')'; g.beginPath(); g.roundRect(x, y, bw - 6, rh - 6, 2); g.fill(); }
        speckle(g, W, H, 47, 16);
      }),
      grass: () => K.texx('k-grass', 512, 512, (g, W, H) => {
        g.fillStyle = '#e6eede'; g.fillRect(0, 0, W, H);
        for (let i = 0; i < 9000; i++) { const x = noise(i + 2) * W, y = noise(i * 1.7 + 8) * H, l = 3 + noise(i + 4) * 7, t = noise(i + 6); g.strokeStyle = t > .66 ? 'rgba(255,255,240,.3)' : t > .33 ? 'rgba(96,120,70,.26)' : 'rgba(60,90,54,.24)'; g.lineWidth = 1; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (noise(i + 9) - .5) * 4, y - l); g.stroke(); }
        for (let i = 0; i < 40; i++) { const x = noise(i + 21) * W, y = noise(i + 81) * H, r = 30 + noise(i + 41) * 70, rg = g.createRadialGradient(x, y, 0, x, y, r); rg.addColorStop(0, i % 2 ? 'rgba(255,255,220,.1)' : 'rgba(40,70,40,.1)'); rg.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = rg; g.fillRect(x - r, y - r, r * 2, r * 2); }
      }),
      soil: () => K.texx('k-soil', 256, 256, (g, W, H) => { g.fillStyle = '#e9e2d8'; g.fillRect(0, 0, W, H); for (let i = 0; i < 1500; i++) { g.fillStyle = ['rgba(60,44,30,.3)', 'rgba(255,245,225,.3)', 'rgba(110,84,60,.3)'][i % 3]; g.beginPath(); g.arc(noise(i + 2) * W, noise(i + 9) * H, .8 + noise(i + 5) * 2.4, 0, 7); g.fill(); } }),
      water: () => K.texx('k-water', 256, 256, (g, W, H) => { g.fillStyle = '#eef6f8'; g.fillRect(0, 0, W, H); for (let i = 0; i < 60; i++) { g.strokeStyle = 'rgba(255,255,255,' + (.25 + noise(i) * .4) + ')'; g.lineWidth = 1 + noise(i + 3) * 2; g.beginPath(); const x = noise(i + 2) * W, y = noise(i + 9) * H; g.ellipse(x, y, 10 + noise(i + 5) * 26, 3 + noise(i + 7) * 5, 0, 0, Math.PI); g.stroke(); } })
    };
    // 每种贴图一格代表多少米
    const TEXSIZE = { wood: 1, planks: 2.4, deck: 2.4, tile: .6, check: .9, subway: .6, fabric: .22, linen: .32, knit: .16, rattan: .13, plaster: 1.6, terrazzo: .7, marble: 1.4, brick: .9, grass: 2.2, soil: .5, water: .8 };
    const texCache = new Map();
    function tex(kind, unitRepeat) {
      const key = kind + ':' + (unitRepeat || 0); if (texCache.has(key)) return texCache.get(key);
      const base = TEX[kind](); let t = base;
      if (unitRepeat) { t = base.clone(); t.repeat.set(unitRepeat, unitRepeat); t.needsUpdate = true; }   // 球、圆柱这类 0–1 展开的：直接说铺几遍
      else base.repeat.set(1 / TEXSIZE[kind], 1 / TEXSIZE[kind]);
      texCache.set(key, t); return t;
    }
    P.tex = tex;

    // ══ 材质 ═══════════════════════════════════════════════════
    const TYPES = {
      matte: { r: .9, e: .14 }, paint: { r: .48, e: .34 }, satin: { r: .36, e: .45 },
      wood: { t: 'wood', r: .58, e: .3 }, planks: { t: 'planks', r: .5, e: .32 }, deck: { t: 'deck', r: .82, e: .14 },
      tile: { t: 'tile', r: .22, e: .5 }, check: { t: 'check', r: .3, e: .42 }, subway: { t: 'subway', r: .2, e: .5 },
      fabric: { t: 'fabric', r: .97, e: .1 }, linen: { t: 'linen', r: .97, e: .1 }, knit: { t: 'knit', r: 1, e: .08 }, velvet: { r: 1, e: .06 },
      ceramic: { r: .14, e: .85 }, plastic: { r: .36, e: .5 }, rubber: { r: .8, e: .15 }, paper: { r: .92, e: .1 },
      metal: { r: .32, m: .85, e: 1 }, chrome: { r: .1, m: 1, e: 1.25 }, brass: { r: .26, m: .92, e: 1.05 }, iron: { r: .5, m: .55, e: .55 },
      stone: { t: 'terrazzo', r: .42, e: .4 }, marble: { t: 'marble', r: .2, e: .6 }, plaster: { t: 'plaster', r: .94, e: .12 }, brick: { t: 'brick', r: .9, e: .1 },
      rattan: { t: 'rattan', r: .7, e: .2 }, grass: { t: 'grass', r: 1, e: .06 }, soil: { t: 'soil', r: 1, e: .05 }, leaf: { r: .55, e: .3 }, water: { t: 'water', r: .06, e: 1.1 }
    };
    // M('#c9a079','wood')；opt：u = 0–1 展开的几何体上贴图铺几遍，其余直接传给材质（name / transparent / emissive…），ud 进 userData
    function M(color, type, opt) {
      const t = TYPES[type || 'matte'] || TYPES.matte, o = opt || {}, key = hex(color) + '|' + (type || 'matte') + '|' + JSON.stringify(o);
      return K.matx(key, () => {
        const p = { color: color, roughness: t.r, metalness: t.m || 0, envMapIntensity: t.e };
        if (t.t) p.map = tex(t.t, o.u);
        for (const k in o) if (k !== 'u' && k !== 'ud') p[k] = o[k];
        const m = new T.MeshStandardMaterial(p); if (o.ud) Object.assign(m.userData, o.ud); return m;
      });
    }
    // 透明件：玻璃杯、鱼缸、水面（不参与窗景贴图）
    function clear(color, opacity, rough) { return M(color || '#dfeef0', 'ceramic', { transparent: true, opacity: opacity == null ? .32 : opacity, roughness: rough == null ? .06 : rough, depthWrite: false, ud: { noCast: true } }); }
    // 一张画出来的图当材质（画、屏幕、书封、地毯图案）；emissive > 0 就自己发光
    function pic(key, w, h, draw, opt) {
      const o = opt || {};
      return K.matx('pic:' + key, () => {
        const t = K.texx('pic:' + key, w, h, draw, { clamp: !o.repeat, repeat: o.repeat });
        const p = { map: t, roughness: o.rough == null ? .85 : o.rough, metalness: 0, envMapIntensity: o.env == null ? .15 : o.env };
        if (o.alpha) { p.transparent = !o.cut; p.alphaTest = o.cut ? .5 : .02; p.side = T.DoubleSide; if (!o.cut) p.depthWrite = false; }
        if (o.side) p.side = o.side;
        const m = new T.MeshStandardMaterial(p); if (o.ud) Object.assign(m.userData, o.ud); return m;
      });
    }
    P.M = M; P.clear = clear; P.pic = pic;

    // ── 贴地的软阴影：家具底下、墙根（假的环境光遮蔽，核显也画得动）──
    function shadowMat(kind, strength) {
      return K.matx('ao:' + kind + ':' + strength, () => {
        const t = K.texx('ao:' + kind, 128, 128, (g, W, H) => {
          g.clearRect(0, 0, W, H);
          if (kind === 'blob') { const rg = g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, W / 2); rg.addColorStop(0, 'rgba(0,0,0,1)'); rg.addColorStop(.55, 'rgba(0,0,0,.55)'); rg.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = rg; g.fillRect(0, 0, W, H); }
          else if (kind === 'box') { g.filter = 'blur(12px)'; g.fillStyle = '#000'; g.fillRect(24, 24, W - 48, H - 48); g.filter = 'none'; }
          else { const lg = g.createLinearGradient(0, 0, 0, H); lg.addColorStop(0, 'rgba(0,0,0,1)'); lg.addColorStop(.35, 'rgba(0,0,0,.4)'); lg.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = lg; g.fillRect(0, 0, W, H); }
        }, { clamp: true });
        const m = new T.MeshBasicMaterial({ map: t, color: '#2a1d12', transparent: true, opacity: strength, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
        m.userData = { noCast: true, noReceive: true, order: 2 }; return m;
      });
    }
    // 家具脚下的一圈暗（w/d 是家具占地，自动放大一圈）
    function contact(x, z, w, d, strength, round) { flat(x, .026, z, w * 1.32 + .12, d * 1.32 + .12, shadowMat(round ? 'blob' : 'box', strength == null ? .34 : strength)); }
    // 墙根的一条暗：从 (x,z) 沿 yaw 方向铺 len 长、depth 宽
    function wallShade(x, z, len, depth, yaw, strength) { flat(x, .0245, z, len, depth, shadowMat('edge', strength == null ? .3 : strength), yaw); }
    P.contact = contact; P.wallShade = wallShade; P.shadowMat = shadowMat;

    // ══ 叶片：画出来的叶子贴在微微弯曲的面片上（比一条条绿带子像样得多）══
    function leafGeo() {
      const seg = 6, pos = [], uv = [], idx = [];
      for (let i = 0; i <= seg; i++) { const t = i / seg, arch = Math.sin(t * Math.PI * .9) * .14 - t * t * .1; for (let k = 0; k < 3; k++) { const x = (k - 1) * .5; pos.push(x, arch - Math.abs(x) * .16 * Math.sin(t * Math.PI), t); uv.push(k / 2, t); } }
      for (let i = 0; i < seg; i++) for (let k = 0; k < 2; k++) { const a = i * 3 + k, b = a + 1, c = a + 3, d = c + 1; idx.push(a, c, b, b, c, d); }
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
    }
    const LEAVES = {
      // 龟背竹：心形大叶，边上裂口、中间有洞
      monstera(g, W, H) {
        const cx = W / 2; g.fillStyle = '#3f6b45'; g.beginPath(); g.moveTo(cx, H * .03); g.bezierCurveTo(W * 1.02, H * .08, W * 1.0, H * .7, cx, H * .98); g.bezierCurveTo(0, H * .7, -W * .02, H * .08, cx, H * .03); g.fill();
        const gr = g.createLinearGradient(0, 0, W, H); gr.addColorStop(0, 'rgba(120,170,96,.5)'); gr.addColorStop(1, 'rgba(24,60,40,.4)'); g.fillStyle = gr; g.globalCompositeOperation = 'source-atop'; g.fillRect(0, 0, W, H);
        g.strokeStyle = 'rgba(190,220,160,.75)'; g.lineWidth = 5; g.beginPath(); g.moveTo(cx, H * .03); g.lineTo(cx, H * .95); g.stroke(); g.lineWidth = 2.4;
        for (let i = 0; i < 6; i++) for (const s of [-1, 1]) { const y = H * (.16 + i * .12); g.beginPath(); g.moveTo(cx, y); g.quadraticCurveTo(cx + s * W * .25, y + H * .02, cx + s * W * .46, y + H * .1); g.stroke(); }
        g.globalCompositeOperation = 'destination-out';
        for (let i = 0; i < 5; i++) for (const s of [-1, 1]) { const y = H * (.26 + i * .125); g.beginPath(); g.moveTo(cx + s * W * .56, y - H * .012); g.quadraticCurveTo(cx + s * W * .3, y + H * .012, cx + s * W * .2, y + H * .03); g.quadraticCurveTo(cx + s * W * .34, y + H * .05, cx + s * W * .56, y + H * .045); g.fill(); if (i < 4) { g.beginPath(); g.ellipse(cx + s * W * .13, y + H * .085, W * .035, H * .022, s * .5, 0, 7); g.fill(); } }
        g.globalCompositeOperation = 'source-over';
      },
      // 琴叶榕：提琴形的大厚叶
      fiddle(g, W, H) {
        const cx = W / 2; g.fillStyle = '#3d6a3c'; g.beginPath(); g.moveTo(cx, H * .02); g.bezierCurveTo(W * .78, H * .1, W * .62, H * .34, W * .8, H * .56); g.bezierCurveTo(W * 1.0, H * .82, W * .68, H * 1.0, cx, H * .98); g.bezierCurveTo(W * .32, H * 1.0, 0, H * .82, W * .2, H * .56); g.bezierCurveTo(W * .38, H * .34, W * .22, H * .1, cx, H * .02); g.fill();
        g.globalCompositeOperation = 'source-atop'; const gr = g.createLinearGradient(0, 0, W, 0); gr.addColorStop(0, 'rgba(18,50,30,.35)'); gr.addColorStop(.5, 'rgba(130,180,96,.35)'); gr.addColorStop(1, 'rgba(18,50,30,.35)'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
        g.strokeStyle = 'rgba(206,226,160,.8)'; g.lineWidth = 6; g.beginPath(); g.moveTo(cx, H * .02); g.lineTo(cx, H * .97); g.stroke(); g.lineWidth = 2.6;
        for (let i = 0; i < 7; i++) for (const s of [-1, 1]) { const y = H * (.14 + i * .11); g.beginPath(); g.moveTo(cx, y); g.quadraticCurveTo(cx + s * W * .2, y + H * .01, cx + s * W * .36, y + H * .09); g.stroke(); }
        g.globalCompositeOperation = 'source-over';
      },
      // 绿萝：小心形叶，带黄绿斑
      pothos(g, W, H) {
        const cx = W / 2; g.fillStyle = '#4f8a4a'; g.beginPath(); g.moveTo(cx, H * .1); g.bezierCurveTo(W * .7, -H * .06, W * 1.04, H * .2, W * .9, H * .5); g.bezierCurveTo(W * .8, H * .76, W * .6, H * .9, cx, H); g.bezierCurveTo(W * .4, H * .9, W * .2, H * .76, W * .1, H * .5); g.bezierCurveTo(-W * .04, H * .2, W * .3, -H * .06, cx, H * .1); g.fill();
        g.globalCompositeOperation = 'source-atop'; for (let i = 0; i < 26; i++) { g.fillStyle = 'rgba(214,226,120,' + (.25 + noise(i) * .35) + ')'; g.beginPath(); g.ellipse(noise(i + 3) * W, noise(i + 7) * H, 8 + noise(i + 5) * 30, 4 + noise(i + 9) * 12, noise(i) * 3, 0, 7); g.fill(); }
        g.strokeStyle = 'rgba(210,235,170,.8)'; g.lineWidth = 5; g.beginPath(); g.moveTo(cx, H * .1); g.lineTo(cx, H * .97); g.stroke(); g.globalCompositeOperation = 'source-over';
      },
      // 细长的叶（竹子、兰草、柳叶）
      blade(g, W, H) {
        const cx = W / 2; g.fillStyle = '#5a8f4c'; g.beginPath(); g.moveTo(cx, 0); g.bezierCurveTo(W * .86, H * .2, W * .8, H * .7, cx, H); g.bezierCurveTo(W * .2, H * .7, W * .14, H * .2, cx, 0); g.fill();
        g.globalCompositeOperation = 'source-atop'; const gr = g.createLinearGradient(0, 0, W, 0); gr.addColorStop(0, 'rgba(26,64,34,.4)'); gr.addColorStop(.5, 'rgba(160,204,110,.4)'); gr.addColorStop(1, 'rgba(26,64,34,.4)'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
        g.strokeStyle = 'rgba(214,236,170,.7)'; g.lineWidth = 3; g.beginPath(); g.moveTo(cx, 0); g.lineTo(cx, H); g.stroke(); g.globalCompositeOperation = 'source-over';
      },
      // 羽状复叶（蕨、散尾葵）：一根叶轴两边排小叶
      frond(g, W, H) {
        const cx = W / 2; g.strokeStyle = '#4a7a3e'; g.lineWidth = 6; g.beginPath(); g.moveTo(cx, 0); g.lineTo(cx, H); g.stroke();
        for (let i = 0; i < 17; i++) for (const s of [-1, 1]) { const y = H * (.04 + i * .056), l = W * .47 * Math.sin((i + 2) / 19 * Math.PI) * (.82 + noise(i + (s > 0 ? 0 : 30)) * .3); g.fillStyle = i % 2 ? '#4f8a45' : '#5c9a4c'; g.beginPath(); g.moveTo(cx, y); g.quadraticCurveTo(cx + s * l * .5, y - H * .03, cx + s * l, y + H * .05); g.quadraticCurveTo(cx + s * l * .5, y + H * .05, cx, y + H * .028); g.fill(); }
      },
      // 圆叶（多肉的一瓣、铜钱草）
      round(g, W, H) { const rg = g.createRadialGradient(W / 2, H * .6, 4, W / 2, H / 2, W * .5); rg.addColorStop(0, '#9cc79a'); rg.addColorStop(.7, '#6ea77a'); rg.addColorStop(1, '#4f8a66'); g.fillStyle = rg; g.beginPath(); g.moveTo(W / 2, 0); g.bezierCurveTo(W * 1.02, H * .25, W * .9, H * .86, W / 2, H); g.bezierCurveTo(W * .1, H * .86, -W * .02, H * .25, W / 2, 0); g.fill(); g.strokeStyle = 'rgba(180,90,110,.35)'; g.lineWidth = 5; g.stroke(); },
      // 花瓣
      petal(g, W, H) { const rg = g.createLinearGradient(0, 0, 0, H); rg.addColorStop(0, '#ffffff'); rg.addColorStop(1, '#e9e9e9'); g.fillStyle = rg; g.beginPath(); g.moveTo(W / 2, 0); g.bezierCurveTo(W * 1.05, H * .3, W * .85, H * .95, W / 2, H); g.bezierCurveTo(W * .15, H * .95, -W * .05, H * .3, W / 2, 0); g.fill(); g.strokeStyle = 'rgba(0,0,0,.08)'; g.lineWidth = 3; g.beginPath(); g.moveTo(W / 2, H * .05); g.lineTo(W / 2, H * .95); g.stroke(); }
    };
    function leafMat(kind, tint) {
      return K.matx('leaf:' + kind + ':' + (tint || ''), () => {
        const t = K.texx('leaf:' + kind, 256, 512, (g, W, H) => { g.clearRect(0, 0, W, H); LEAVES[kind](g, W, H); }, { clamp: true });
        return new T.MeshStandardMaterial({ map: t, color: tint || '#ffffff', alphaTest: .45, side: T.DoubleSide, roughness: .58, metalness: 0, envMapIntensity: .28 });
      });
    }
    // 一片叶子：从 (x,y,z) 朝 yaw 方向伸出去 len 长，lift 是抬起的角度（0 平伸，1.2 接近竖直）
    function leaf(kind, x, y, z, len, wid, yaw, lift, roll, tint) { put('leaf', leafGeo, leafMat(kind, tint), x, y, z, wid, len, len, yaw, -(lift || 0), roll || 0); }
    P.leaf = leaf; P.leafMat = leafMat;

    // ══ 朝向：靠着哪面墙，背就朝哪面墙 ══════════════════════════
    const MODE = { sofa: 'wide', bench: 'wide', shelf: 'wide', lowshelf: 'wide', cabinet: 'wide', counter: 'wide', desk: 'wide', sink: 'wide', fishtank: 'wide', tub: 'wide',
      bed: 'deep', armchair: 'any', guitar: 'any', toilet: 'any',
      shelfunit: 'wide', cashier: 'wide', cafebar: 'wide', teabar: 'wide', noodlebar: 'wide', cooler: 'wide', stall: 'wide', cakecase: 'wide', popcorn: 'any', fridge: 'any', washer: 'any', nightstand: 'any', rattan: 'any', easel: 'any', beanbag: 'any', lamp: 'any' };
    kit.place = function (f, D) {
      const W = f.w, Dp = f.d, mode = MODE[f.kind];
      if (f.kind === 'chair' && f.back) { let yaw = f.back === 'x0' ? Math.PI / 2 : f.back === 'x1' ? -Math.PI / 2 : f.back === 'y1' ? Math.PI : 0; if (f.rot) yaw += Math.PI / 2; const sw = Math.abs(Math.sin(yaw)) > .5; return { yaw: yaw, w: sw ? Dp : W, d: sw ? W : Dp }; }
      if (f.kind === 'seatrow') return { yaw: Math.PI, w: W, d: Dp };   // 影厅座椅朝银幕（后墙）
      if (!mode) return f.rot ? { yaw: Math.PI / 2, w: Dp, d: W } : { yaw: 0, w: W, d: Dp };   // 没有正反面的：照旧按「转个方向」来
      const cx = f.x + W / 2, cz = f.y + Dp / 2, r = (D.rooms || []).filter(r => cx >= r.x && cx < r.x + r.w && cz >= r.y && cz < r.y + r.d)[0] || { x: 0, y: 0, w: D.W, d: D.H };
      // 背朝 −z / −x / +z / +x 四种摆法；后两种背对镜头，稍微吃点亏
      const cand = [{ yaw: 0, dist: f.y - r.y, sw: false }, { yaw: Math.PI / 2, dist: f.x - r.x, sw: true }, { yaw: Math.PI, dist: r.y + r.d - (f.y + Dp) + .3, sw: false }, { yaw: -Math.PI / 2, dist: r.x + r.w - (f.x + W) + .3, sw: true }];
      const squareish = Math.abs(W / Dp - 1) < .13;
      const ok = cand.filter(c => { const lw = c.sw ? Dp : W, ld = c.sw ? W : Dp; return mode === 'any' || squareish || (mode === 'wide' ? lw >= ld : ld >= lw); });
      ok.sort((a, b) => a.dist - b.dist);
      const best = ok[0].dist < 1.5 ? ok[0] : (ok.filter(c => c.yaw === 0)[0] || ok[0]);
      return { yaw: best.yaw, w: best.sw ? Dp : W, d: best.sw ? W : Dp };
    };
  });
})();
