// 精细版的家 · 墙上的东西（2026-11-11）：窗和窗帘、画和海报、拍立得、镜子、热水器、挂杆、油烟机、挂钟、串灯。
// 每件的坐标系：原点在墙面上、x 沿墙、y 向上、z 朝屋里。
(function () {
  'use strict';
  (window.__InteriorKitParts = window.__InteriorKitParts || []).push(function (K, kit) {
    const T = K.T, P = kit.P, noise = K.noise;
    const { rb, rbb, cyl, cylb, cylH, ball, dome, rod, lathe, tube, torus, pillow, flat, card, frustum, M, clear, pic, leaf, shade, put } = P;
    const TRIM = '#fbf8f1', brass = () => M('#c9a35a', 'brass'), chrome = () => M('#dfe3e6', 'chrome');

    // ── 窗帘：一幅打着褶的布 ──
    function curtainGeo() {
      const g = new T.PlaneGeometry(1, 1, 36, 6), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), k = .55 + (.5 - y) * .5; p.setZ(i, Math.sin((x + .5) * Math.PI * 2 * 5) * .5 * k + Math.sin((x + .5) * 37) * .08); }
      g.computeVertexNormals(); return g;
    }
    function drape(x, yTop, yBot, width, depth, color, z) { put('curtain', curtainGeo, M(color, 'linen', { u: 3, side: T.DoubleSide }), x, (yTop + yBot) / 2, z, width, yTop - yBot, depth); }
    P.drape = drape;

    // ── 画：按名字挑一张 ──
    const ART = {
      cloud(g, W, H) {   // 没画完的云：两朵上了色，一朵还只是铅笔稿
        const s = g.createLinearGradient(0, 0, 0, H); s.addColorStop(0, '#a9d2ee'); s.addColorStop(.7, '#e6f1f6'); s.addColorStop(1, '#fbf3e4'); g.fillStyle = s; g.fillRect(0, 0, W, H);
        const puff = (cx, cy, r, fill) => { for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI, x = cx + Math.cos(a) * r * 1.3 * (i % 2 ? .6 : 1), y = cy - Math.sin(a) * r * .55, rr = r * (.55 + noise(i + cx) * .35); if (fill) { const rg = g.createRadialGradient(x - rr * .3, y - rr * .3, 2, x, y, rr); rg.addColorStop(0, '#ffffff'); rg.addColorStop(1, '#e3ebf2'); g.fillStyle = rg; g.beginPath(); g.arc(x, y, rr, 0, 7); g.fill(); } else { g.strokeStyle = 'rgba(90,96,110,.55)'; g.lineWidth = 2; g.setLineDash([9, 5]); g.beginPath(); g.arc(x, y, rr, Math.PI * .9, Math.PI * 2.1); g.stroke(); g.setLineDash([]); } } if (fill) { g.fillStyle = '#f4f7fa'; g.fillRect(cx - r * 1.5, cy - r * .2, r * 3, r * .5); } };
        puff(W * .3, H * .34, 74, true); puff(W * .68, H * .56, 92, true); puff(W * .36, H * .8, 66, false);
        g.strokeStyle = 'rgba(90,96,110,.25)'; g.lineWidth = 1; for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(0, H * i / 4); g.lineTo(W, H * i / 4); g.moveTo(W * i / 4, 0); g.lineTo(W * i / 4, H); g.stroke(); }
        g.fillStyle = 'rgba(244,224,170,.85)'; for (const [x, y, r] of [[0, 0, .6], [W - 70, 0, -.6]]) { g.save(); g.translate(x + 35, y + 22); g.rotate(r); g.fillRect(-46, -11, 92, 22); g.restore(); }
      },
      whale(g, W, H) {   // 鲸鱼海报
        const s = g.createLinearGradient(0, 0, 0, H); s.addColorStop(0, '#bfe6ee'); s.addColorStop(.3, '#5fb2c9'); s.addColorStop(1, '#173f66'); g.fillStyle = s; g.fillRect(0, 0, W, H);
        g.globalAlpha = .13; g.fillStyle = '#ffffff'; for (let i = 0; i < 5; i++) { g.beginPath(); g.moveTo(W * (.1 + i * .2), 0); g.lineTo(W * (.02 + i * .2), H); g.lineTo(W * (.12 + i * .2), H); g.lineTo(W * (.16 + i * .2), 0); g.fill(); } g.globalAlpha = 1;
        g.save(); g.translate(W * .5, H * .52); g.rotate(-.12);
        g.fillStyle = '#2d5f8e'; g.beginPath(); g.moveTo(-190, 10); g.bezierCurveTo(-170, -90, 60, -100, 150, -30); g.bezierCurveTo(175, -12, 196, -40, 222, -70); g.bezierCurveTo(214, -30, 222, 0, 240, 22); g.bezierCurveTo(205, 12, 180, 12, 150, 28); g.bezierCurveTo(60, 86, -150, 84, -190, 10); g.fill();
        g.fillStyle = '#e8f1f4'; g.beginPath(); g.moveTo(-186, 16); g.bezierCurveTo(-140, 80, 40, 82, 130, 34); g.bezierCurveTo(40, 52, -110, 48, -186, 16); g.fill();
        g.strokeStyle = 'rgba(45,95,142,.45)'; g.lineWidth = 2; for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(-160 + i * 26, 30 + i * 3); g.quadraticCurveTo(-90 + i * 22, 56, 40 + i * 12, 50 - i * 2); g.stroke(); }
        g.fillStyle = '#244f79'; g.beginPath(); g.moveTo(-70, 40); g.quadraticCurveTo(-40, 110, 10, 112); g.quadraticCurveTo(-18, 70, -22, 44); g.fill();
        g.fillStyle = '#10243a'; g.beginPath(); g.arc(-138, -6, 6, 0, 7); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(-140, -8, 2, 0, 7); g.fill(); g.restore();
        g.fillStyle = 'rgba(255,255,255,.7)'; for (let i = 0; i < 14; i++) { g.beginPath(); g.arc(W * (.18 + noise(i) * .1), H * (.3 - i * .016), 3 + noise(i + 3) * 6, 0, 7); g.fill(); }
        g.fillStyle = '#fdf6e3'; g.font = '600 30px Georgia,serif'; g.textAlign = 'center'; g.fillText('THE BLUE WHALE', W / 2, H - 58); g.font = '18px Georgia,serif'; g.fillText('— sleeps in the sound of the sea —', W / 2, H - 30);
      },
      map(g, W, H) {
        g.fillStyle = '#e9d9b6'; g.fillRect(0, 0, W, H); g.strokeStyle = 'rgba(120,90,50,.25)'; for (let i = 1; i < 8; i++) { g.beginPath(); g.moveTo(0, H * i / 8); g.lineTo(W, H * i / 8); g.moveTo(W * i / 8, 0); g.lineTo(W * i / 8, H); g.stroke(); }
        for (let k = 0; k < 4; k++) { g.fillStyle = ['#b9c79a', '#d2bd8a', '#a9bb8c', '#c9ad7c'][k]; g.strokeStyle = '#7a5a34'; g.lineWidth = 2; g.beginPath(); const cx = W * (.25 + (k % 2) * .5), cy = H * (.28 + (k > 1 ? .45 : 0)); for (let i = 0; i <= 16; i++) { const a = i / 16 * 6.283, r = 80 + noise(k * 20 + (i % 16)) * 70; if (i) g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r * .8); else g.moveTo(cx + r, cy); } g.fill(); g.stroke(); }
        g.strokeStyle = '#8a3a2a'; g.lineWidth = 2; g.setLineDash([8, 6]); g.beginPath(); g.moveTo(W * .2, H * .3); g.quadraticCurveTo(W * .5, H * .5, W * .76, H * .72); g.stroke(); g.setLineDash([]);
        g.translate(W * .84, H * .16); g.strokeStyle = '#5a4026'; for (let i = 0; i < 8; i++) { g.rotate(Math.PI / 4); g.beginPath(); g.moveTo(0, 0); g.lineTo(0, i % 2 ? -22 : -40); g.stroke(); } g.beginPath(); g.arc(0, 0, 26, 0, 7); g.stroke();
      },
      star(g, W, H) {
        const s = g.createRadialGradient(W / 2, H / 2, 20, W / 2, H / 2, H * .7); s.addColorStop(0, '#24345e'); s.addColorStop(1, '#0d1430'); g.fillStyle = s; g.fillRect(0, 0, W, H);
        for (let i = 0; i < 260; i++) { g.fillStyle = 'rgba(255,255,255,' + (.3 + noise(i) * .7) + ')'; g.beginPath(); g.arc(noise(i + 2) * W, noise(i + 9) * H, .6 + noise(i + 5) * 1.8, 0, 7); g.fill(); }
        g.strokeStyle = 'rgba(240,220,160,.75)'; g.lineWidth = 1.6; for (let k = 0; k < 5; k++) { g.beginPath(); let x = W * (.15 + noise(k * 9) * .6), y = H * (.12 + k * .17); g.moveTo(x, y); for (let i = 0; i < 5; i++) { g.fillStyle = '#ffe9a8'; g.fillRect(x - 3, y - 3, 6, 6); x += 34 + noise(k * 7 + i) * 50; y += (noise(k * 3 + i * 5) - .5) * 90; g.lineTo(x, y); } g.stroke(); }
        g.strokeStyle = 'rgba(240,220,160,.3)'; g.beginPath(); g.arc(W / 2, H / 2, W * .44, 0, 7); g.stroke();
      },
      calli(g, W, H) {
        g.fillStyle = '#f3ecdc'; g.fillRect(0, 0, W, H); g.fillStyle = '#1b1b1c'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '900 ' + Math.round(W * .62) + 'px "KaiTi","STKaiti","楷体","SimSun",serif'; g.fillText('静', W / 2, H * .46);
        g.font = '500 30px "KaiTi","STKaiti","楷体",serif'; g.fillText('宁 静 致 远', W / 2, H * .86); g.fillStyle = '#b3261e'; g.fillRect(W * .76, H * .78, 52, 52); g.fillStyle = '#f3ecdc'; g.font = '700 24px "KaiTi",serif'; g.fillText('千问', W * .76 + 26, H * .78 + 27);
      },
      cake(g, W, H) {
        g.fillStyle = '#ffe3ea'; g.fillRect(0, 0, W, H); g.fillStyle = '#fff'; for (let i = 0; i < 40; i++) { g.beginPath(); g.arc(noise(i) * W, noise(i + 7) * H, 4, 0, 7); g.fill(); }
        const cx = W / 2; g.fillStyle = '#f6c39a'; g.beginPath(); g.roundRect(cx - 150, H * .5, 300, 150, 16); g.fill(); g.fillStyle = '#fff6f0'; g.beginPath(); g.roundRect(cx - 160, H * .44, 320, 60, 30); g.fill(); for (let i = 0; i < 7; i++) { g.beginPath(); g.ellipse(cx - 140 + i * 46, H * .53, 20, 26 + noise(i) * 26, 0, 0, 7); g.fill(); }
        g.fillStyle = '#f29ab0'; g.beginPath(); g.roundRect(cx - 110, H * .3, 220, 96, 14); g.fill(); g.fillStyle = '#fff6f0'; g.beginPath(); g.roundRect(cx - 118, H * .27, 236, 40, 20); g.fill();
        g.fillStyle = '#e8503a'; for (let i = 0; i < 5; i++) { g.beginPath(); g.arc(cx - 84 + i * 42, H * .255, 15, 0, 7); g.fill(); } g.fillStyle = '#b06a4a'; g.font = '600 34px Georgia,serif'; g.textAlign = 'center'; g.fillText('Sweet Day', cx, H * .9);
      },
      notes(g, W, H) {
        g.fillStyle = '#fbf6e9'; g.fillRect(0, 0, W, H); g.strokeStyle = 'rgba(120,150,190,.35)'; for (let y = 60; y < H; y += 34) { g.beginPath(); g.moveTo(30, y); g.lineTo(W - 30, y); g.stroke(); }
        g.strokeStyle = '#3b4a66'; g.lineWidth = 2.4; for (let j = 0; j < 14; j++) { g.beginPath(); let x = 44; const y = 52 + j * 34; g.moveTo(x, y); const end = W * (.5 + noise(j) * .4); while (x < end) { x += 9; g.lineTo(x, y + (noise(x + j * 31) - .5) * 9); } g.stroke(); }
        for (const [x, y, c] of [[W * .62, 60, '#ffe27a'], [W * .7, H * .46, '#ffb3c8'], [W * .1, H * .72, '#a9dcff']]) { g.fillStyle = c; g.save(); g.translate(x, y); g.rotate((noise(x) - .5) * .3); g.fillRect(0, 0, 120, 110); g.restore(); }
      },
      hills(g, W, H) {
        const s = g.createLinearGradient(0, 0, 0, H); s.addColorStop(0, '#f1dfc2'); s.addColorStop(1, '#e9c9a4'); g.fillStyle = s; g.fillRect(0, 0, W, H); g.fillStyle = '#f7efe0'; g.beginPath(); g.arc(W * .7, H * .26, 46, 0, 7); g.fill();
        ['#b9c4b0', '#8fa598', '#6d8a80', '#4f6b66'].forEach((c, i) => { g.fillStyle = c; g.beginPath(); g.moveTo(0, H * (.48 + i * .12)); for (let j = 0; j <= 12; j++) g.lineTo(j * W / 12, H * (.5 + i * .12) + Math.sin(j * .6 + i * 1.7) * 46 + noise(j + i * 9) * 20); g.lineTo(W, H); g.lineTo(0, H); g.fill(); });
      }
    };
    function artFor(item) {
      const n = (item.name || '') + ' ' + (item.id || '');
      return /云|cloud/.test(n) ? 'cloud' : /鲸|whale|poster/.test(n) && !/星|帖|大纲|故事/.test(n) ? 'whale' : /地图/.test(n) ? 'map' : /星/.test(n) ? 'star' : /字|帖|静/.test(n) ? 'calli' : /蛋糕/.test(n) ? 'cake' : /大纲|故事/.test(n) ? 'notes' : 'hills';
    }
    const artMat = k => pic('art:' + k, 512, 640, (g, W, H) => { ART[k](g, W, H); }, { rough: .9 });
    P.artMat = artMat;

    kit.wall.painting = function (item, w, y, h) {
      const k = artFor(item), oak = M('#b98a5e', 'wood');
      // 实木画框 + 白卡纸 + 画心；画框下沿落一道影子
      rb(0, y, .02, w + .09, h + .09, .04, oak, .008); rb(0, y, .036, w + .01, h + .01, .012, M('#fbf8f0', 'paper'), .002); card(0, y, .0435, w * .84, h * .84, artMat(k));
      rb(0, y - h / 2 - .075, .006, w * .9, .05, .004, M('#3a2d22', 'matte', { transparent: true, opacity: .12, ud: { noCast: true } }), 0);
    };
    kit.wall.poster = function (item, w, y, h) {
      const k = artFor(item), bar = M('#a87c52', 'wood');
      // 磁吸挂轴：上下两根木条夹着一张纸，纸面微微鼓出墙
      rb(0, y, .012, w, h, .004, M('#fbf8f0', 'paper'), 0); card(0, y, .0145, w * .97, h * .97, artMat(k));
      for (const s of [1, -1]) rb(0, y + s * (h / 2 + .012), .016, w + .04, .034, .022, bar, .008);
      rod([-w * .3, y + h / 2 + .03, .016], [0, y + h / 2 + .19, .01], .003, M('#6b5a48', 'matte')); rod([w * .3, y + h / 2 + .03, .016], [0, y + h / 2 + .19, .01], .003, M('#6b5a48', 'matte')); ball(0, y + h / 2 + .19, .012, .012, .012, .012, brass());
    };
    // 一串拍立得 / 书签 / 贴纸 / 剪纸：一根细绳，小木夹夹着几张
    kit.wall.frames = function (item, w, y, h) {
      const n = 5, name = item.name || '', red = /剪纸/.test(name), line = M('#8a7a66', 'matte');
      const yy = x => y + h * .34 - Math.sin((x / w + .5) * Math.PI) * .07;
      tube([[-w / 2, y + h * .36, .02], [-w / 4, yy(-w / 4), .024], [0, yy(0), .026], [w / 4, yy(w / 4), .024], [w / 2, y + h * .36, .02]], .003, line, 20, 5);
      for (const s of [-1, 1]) ball(s * w / 2, y + h * .36, .018, .012, .012, .012, brass());
      for (let i = 0; i < n; i++) {
        const x = -w / 2 + (i + .5) * w / n, top = yy(x), cw = Math.min(.17, w / n * .82), ch = cw * 1.22, tilt = (noise(i + name.length) - .5) * .22;
        const m = pic('snap:' + (red ? 'r' : '') + i + ':' + name, 128, 156, (g, W, H) => {
          if (red) { g.fillStyle = '#c8281e'; g.fillRect(0, 0, W, H); g.fillStyle = '#f6dfa0'; g.translate(W / 2, H / 2); for (let k = 0; k < 8; k++) { g.rotate(Math.PI / 4); g.beginPath(); g.ellipse(0, -34, 9, 26, 0, 0, 7); g.fill(); } g.beginPath(); g.arc(0, 0, 12, 0, 7); g.fill(); return; }
          g.fillStyle = '#fdfbf5'; g.fillRect(0, 0, W, H);
          const pal = [['#9fd0ee', '#fbe7c2'], ['#f6b9c6', '#fff1d6'], ['#b9dfb0', '#f3f7d9'], ['#c9b9ee', '#f9d9e6'], ['#f7c98a', '#fdf0cf']][i % 5], s = g.createLinearGradient(0, 8, 0, 112); s.addColorStop(0, pal[0]); s.addColorStop(1, pal[1]); g.fillStyle = s; g.fillRect(9, 9, W - 18, 104);
          g.fillStyle = 'rgba(255,255,255,.85)'; if (i % 3 === 0) { g.beginPath(); g.arc(44, 64, 16, 0, 7); g.arc(64, 56, 20, 0, 7); g.arc(84, 66, 15, 0, 7); g.fill(); } else if (i % 3 === 1) { g.beginPath(); g.arc(88, 36, 13, 0, 7); g.fill(); g.fillStyle = 'rgba(80,110,120,.55)'; g.beginPath(); g.moveTo(9, 113); g.lineTo(46, 62); g.lineTo(76, 96); g.lineTo(96, 74); g.lineTo(119, 113); g.fill(); } else { g.fillStyle = 'rgba(70,110,150,.6)'; g.beginPath(); g.ellipse(64, 70, 34, 18, -.2, 0, 7); g.fill(); g.beginPath(); g.moveTo(92, 62); g.lineTo(112, 46); g.lineTo(108, 76); g.fill(); }
          g.fillStyle = '#8a8478'; g.font = '13px "Segoe Script","Comic Sans MS",cursive'; g.textAlign = 'center'; g.fillText(['5.20', 'sea', 'home', '~', 'sunny'][i % 5], W / 2, 140);
        }, { rough: .7 });
        card(x, top - ch / 2 - .012, .028 + i % 2 * .003, cw, ch, m, 0, 0, tilt); rb(x, top - .006, .034, .016, .04, .012, M('#d9b98a', 'wood'), .003, 1, 0, 0, tilt);
      }
    };

    kit.wall.window = function (item, w, y, h, D) {
      const fr = M(TRIM, 'paint'), glassM = K.mat('#f2f4f2', 'glass'), bath = item.room === 'bath';
      // 窗套 → 窗洞 → 玻璃（核心会给它换上窗外的景和天色）→ 窗扇
      rb(0, y, .014, w + .17, h + .17, .034, fr, .012); rb(0, y, .024, w, h, .02, M('#59636a', 'matte'), 0); K.box(0, y, .036, w - .03, h - .03, .006, glassM);
      for (const s of [-1, 1]) { rb(s * (w / 2 - .028), y, .05, .056, h, .03, fr, .008); rb(0, y + s * (h / 2 - .028), .05, w, .056, .03, fr, .008); }
      rb(0, y, .05, .06, h - .04, .032, fr, .008); if (!bath) { rb(0, y + h * .2, .048, w - .05, .03, .024, fr, .006); for (const s of [-1, 1]) rb(s * .045, y - h * .08, .068, .014, .1, .014, brass(), .005); }
      rb(0, y - h / 2 - .05, .1, w + .28, .045, .21, M('#f3efe6', 'marble'), .016, 2); rb(0, y - h / 2 - .1, .02, w + .18, .06, .03, fr, .01);
      if (bath) { rb(0, y + h * .28, .07, w - .06, h * .42, .01, M('#eef3f2', 'linen'), .002); cylH(0, y + h / 2 - .03, .075, .022, w - .04, M('#dfe3e6', 'metal'), 'x'); rb(0, y + h * .065, .076, w - .08, .018, .016, M('#cfd6d6', 'metal'), .004); ball(0, y - .02, .08, .012, .012, .012, M('#cfd6d6', 'metal')); return; }
      // 窗台上：一小盆多肉、一支蜡烛
      const sy = y - h / 2 - .028; lathe([[.045, 0], [.06, .08], [.064, .085], [.052, .085], [.0001, .085]], -w * .28, sy, .13, 1, 1, M('#e9dfd0', 'ceramic')); for (let i = 0; i < 9; i++) leaf('round', -w * .28, sy + .08, .13, .05 + (i % 3) * .012, .034, i * 2.4, .35 + (i % 3) * .35, 0, i % 2 ? '#d7f0d0' : '#ffffff');
      cylb(w * .3, sy, .12, .022, .07, M('#f6efe2', 'matte')); cylb(w * .3, sy + .07, .12, .002, .012, M('#3a2d22', 'matte')); ball(w * .3, sy + .095, .12, .008, .014, .008, K.glow('flame', { color: '#fff0c0', emissive: '#ffb648' }, .3, 3.2));
      if (!item.curtain) return;
      const rodY = y + h / 2 + .2, c = item.curtain;
      cylH(0, rodY, .15, .013, w + .78, brass(), 'x'); for (const s of [-1, 1]) { ball(s * (w / 2 + .4), rodY, .15, .03, .03, .03, brass()); rb(s * (w / 2 + .3), rodY, .075, .02, .02, .15, brass(), .006); }
      if (item.cafe) {   // 厨房：上面一道短帘头，下面半截咖啡帘
        drape(0, rodY + .01, rodY - .3, w + .56, .05, c, .15);
        cylH(0, y + .02, .1, .008, w + .12, brass(), 'x'); drape(0, y + .03, y - h / 2 + .02, w + .1, .035, shade(c, .25), .1);
      } else {           // 卧室：两幅落地帘收在两边，中间一层白纱
        for (const s of [-1, 1]) { drape(s * (w / 2 + .14), rodY + .01, .1, .46, .075, c, .15); rb(s * (w / 2 + .14), y - h * .12, .17, .3, .05, .1, M(shade(c, -.18), 'linen', { u: 2 }), .02, 2); }
        put('curtain', curtainGeo, M('#ffffff', 'linen', { u: 3, side: T.DoubleSide, transparent: true, opacity: .34, depthWrite: false, ud: { noCast: true } }), 0, (rodY + y - h / 2) / 2 - .02, .11, w + .1, rodY - (y - h / 2) + .06, .03);
      }
    };

    kit.wall.mirror = function (item, w, y, h) {
      // 圆角镜 + 黄铜细框 + 镜前灯 + 一小块搁板
      rb(0, y, .016, w, h, .028, brass(), .09, 3); rb(0, y, .026, w - .035, h - .035, .012, M('#e6f1f6', 'satin', { roughness: .04, metalness: .55, envMapIntensity: 1.7 }), .078, 3);
      rb(0, y + h / 2 + .13, .07, w * .7, .035, .05, brass(), .014, 2); rb(0, y + h / 2 + .112, .07, w * .64, .012, .036, K.glow('vanity', { color: '#fff6e6', emissive: '#ffe2b0' }, .9, 3.2), .004); rb(0, y + h / 2 + .13, .03, .04, .04, .06, brass(), .008);
      K.lamp(0, y + h / 2 + .02, .45, '#ffe6c0', 7, 4.5);
      const sy = y - h / 2 - .1; rb(0, sy, .1, w * .95, .02, .19, M('#f3efe6', 'marble'), .008, 2); for (const s of [-1, 1]) rb(s * w * .36, sy - .03, .06, .02, .05, .1, brass(), .006);
      const cols = ['#e8c9a8', '#b9d6d0', '#f2b8c6']; for (let i = 0; i < 3; i++) { const x = -w * .3 + i * .1; cylb(x, sy + .01, .1, .022, .09 + i * .02, M(cols[i], 'ceramic'), null, 14); cylb(x, sy + .1 + i * .02, .1, .012, .03, brass(), null, 10); }
      lathe([[.03, 0], [.04, .07], [.042, .075], [.034, .075], [.0001, .075]], w * .3, sy + .01, .1, 1, 1, M('#f6f4ef', 'ceramic')); leaf('frond', w * .3, sy + .08, .1, .16, .07, .4, 1.1, 0); leaf('frond', w * .3, sy + .08, .1, .14, .06, 2.6, .9, 0);
    };

    kit.wall.heater = function (item, w, y, h) {
      // 电热水器：横卧的白色圆筒、两头圆盖、显示面板、底下两根水管
      const white = M('#f7f7f4', 'plastic'), len = w + .28, r = .2;
      cylH(0, y, r + .03, r, len, white, 'x', 28); for (const s of [-1, 1]) { ball(s * len / 2, y, r + .03, .05, r, r, M('#e9ebe8', 'plastic')); rb(s * len * .3, y + r * .2, .016, .05, r * 1.4, .03, M('#b9bdbb', 'metal'), .006); }
      rb(0, y - .02, r * 2 + .025, .2, .11, .016, M('#dfe3e2', 'plastic'), .02, 2); rb(-.03, y - .01, r * 2 + .034, .09, .045, .004, K.glow('heater-lcd', { color: '#10221c', emissive: '#7fe6b8' }, .7, 1.6), .004); cylH(.06, y - .02, r * 2 + .036, .018, .014, chrome(), 'z', 14);
      for (const s of [-1, 1]) { const x = s * len * .22, c = M(s < 0 ? '#d9534a' : '#4a8fd9', 'plastic'); tube([[x, y - r + .02, r + .03], [x, y - r - .18, r + .03], [x, y - r - .3, r - .05], [x, y - r - .34, .02]], .013, chrome(), 16, 8); cylH(x, y - r - .1, r + .03, .022, .03, c, 'x', 10); }
    };

    kit.wall.utensils = function (item, w, y, h) {
      const st = M('#cfd3d6', 'metal'), wood = M('#b98a5e', 'wood'), ry = y + h * .32, n = Math.max(3, Math.round(w / .13));
      cylH(0, ry, .06, .009, w + .12, brass(), 'x'); for (const s of [-1, 1]) { rb(s * (w / 2 + .03), ry, .03, .018, .018, .06, brass(), .005); ball(s * (w / 2 + .065), ry, .06, .014, .014, .014, brass()); }
      for (let i = 0; i < n; i++) {
        const x = -w / 2 + (i + .5) * w / n, k = i % 4; torus(x, ry - .018, .06, .016, .003, brass(), Math.PI / 2);
        if (k === 0) { rod([x, ry - .03, .06], [x, ry - .3, .06], .006, st); dome(x, ry - .35, .06, .045, -.045, .045, st); }                         // 汤勺
        else if (k === 1) { rod([x, ry - .03, .06], [x, ry - .22, .06], .007, wood); rb(x, ry - .29, .06, .07, .13, .006, st, .012, 2); }               // 锅铲
        else if (k === 2) { rod([x, ry - .03, .06], [x, ry - .18, .06], .007, st); for (let q = 0; q < 3; q++) put('whisk', () => new T.TorusGeometry(1, .04, 5, 20), st, x, ry - .27, .06, .034, .09, .034, q * Math.PI / 3); }   // 打蛋器
        else { rod([x, ry - .03, .06], [x, ry - .2, .06], .008, wood); ball(x, ry - .26, .06, .034, .06, .012, wood); }                                 // 木勺
      }
    };

    kit.wall.hood = function (item, w) {
      // 不锈钢烟机：烟道 + 梯形罩 + 底沿一圈 + 两盏小灯（位置按灶台高度算，不照搬数据里的高度）
      const st = M('#d3d7d9', 'metal'), dk = M('#3b4044', 'iron'), by = 1.72;
      rb(0, (by + .3 + 3.18) / 2, .16, w * .3, 3.18 - by - .3, .28, st, .01); frustum(0, by + .19, .26, w, .26, .5, st, .42); rb(0, by + .03, .26, w + .012, .06, .512, st, .008);
      rb(0, by - .004, .26, w - .1, .008, .4, dk, 0); for (const s of [-1, 1]) cylb(s * w * .28, by - .014, .32, .04, .012, K.glow('hood-led', { color: '#fff6e0', emissive: '#ffe2ae' }, .7, 3.4), null, 14);
      for (let i = 0; i < 4; i++) cylH(-.09 + i * .06, by + .03, .52, .012, .008, i === 3 ? K.glow('hood-btn', { color: '#9fe0ff', emissive: '#59c6ff' }, 1, 2) : dk, 'z', 12);
      K.lamp(0, by - .2, .38, '#ffe3b8', 8, 3.8);
    };

    kit.wall.clock = function (item, w, y) {
      const r = Math.min(.2, w * .44), d = new Date(), a = ((d.getHours() % 12) + d.getMinutes() / 60) * Math.PI / 6, b = d.getMinutes() * Math.PI / 30, ink = M('#3b4034', 'matte');
      cylH(0, y, .016, r, .03, M('#b98a5e', 'wood'), 'z', 36); torus(0, y, .032, r * .96, r * .06, M('#a87c52', 'wood'));
      put('disc', () => new T.CircleGeometry(1, 40), pic('clockface', 256, 256, (g, W, H) => { g.fillStyle = '#fbf8ef'; g.beginPath(); g.arc(128, 128, 128, 0, 7); g.fill(); g.fillStyle = '#3b4034'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '600 26px Georgia,serif'; for (let i = 1; i <= 12; i++) { const an = i * Math.PI / 6; g.fillText(String(i), 128 + Math.sin(an) * 96, 130 - Math.cos(an) * 96); } for (let i = 0; i < 60; i++) { const an = i * Math.PI / 30, r0 = i % 5 ? 118 : 112; g.fillRect(128 + Math.sin(an) * r0 - 1, 128 - Math.cos(an) * r0 - 1, 2, 2); } }, { rough: .6 }), 0, y, .033, r * .9, r * .9, 1);
      rb(Math.sin(a) * r * .22, y + Math.cos(a) * r * .22, .037, .014, r * .46, .004, ink, .003, 1, 0, 0, -a); rb(Math.sin(b) * r * .33, y + Math.cos(b) * r * .33, .04, .009, r * .68, .004, ink, .003, 1, 0, 0, -b); cylH(0, y, .042, .014, .008, brass(), 'z', 12);
    };

    kit.wall.lights = function (item, w, y) {
      // 一串暖色小灯：电线自然下垂，灯泡之间夹着几张小照片
      const wire = M('#4a4238', 'matte'), n = Math.max(6, Math.round(w / .17)), pts = [], sagAt = t => Math.pow(Math.abs(Math.sin(t * Math.PI * 3)), .8) * .09;
      for (let i = 0; i <= 18; i++) { const t = i / 18; pts.push([-w / 2 + t * w, y - sagAt(t), .03]); } tube(pts, .0035, wire, 54, 5);
      for (let i = 0; i <= 3; i++) ball(-w / 2 + i * w / 3, y + .006, .022, .011, .011, .011, M('#c9a35a', 'brass'));
      const cols = ['#ffe2a0', '#ffd0b0', '#fff1c8'], em = ['#ffc45a', '#ff9a6a', '#ffe08a'];
      for (let i = 0; i < n; i++) { const t = (i + .5) / n, x = -w / 2 + t * w, yy = y - sagAt(t); cylb(x, yy - .028, .03, .008, .02, M('#5a5046', 'matte'), null, 8); ball(x, yy - .048, .03, .02, .025, .02, K.glow('string:' + i % 3, { color: cols[i % 3], emissive: em[i % 3], roughness: .35 }, .55, 4.2)); }
      for (let i = 0; i < 3; i++) { const t = (i + .75) / 3.5, x = -w / 2 + t * w, yy = y - sagAt(t); card(x, yy - .14, .026, .1, .12, pic('lightsnap:' + i, 96, 116, (g, W, H) => { g.fillStyle = '#fdfbf5'; g.fillRect(0, 0, W, H); const s = g.createLinearGradient(0, 6, 0, 84); s.addColorStop(0, ['#f6b9c6', '#9fd0ee', '#f7d98a'][i]); s.addColorStop(1, '#fff6e6'); g.fillStyle = s; g.fillRect(7, 7, W - 14, 78); g.fillStyle = 'rgba(255,255,255,.8)'; g.beginPath(); g.arc(48, 46, 15, 0, 7); g.fill(); }, { rough: .7 }), 0, 0, (noise(i + 4) - .5) * .25); rb(x, yy - .07, .03, .012, .03, .01, M('#d9b98a', 'wood'), .003); }
      K.lamp(0, y - .25, .5, '#ffc67a', 7, 5);
    };
  });
})();
