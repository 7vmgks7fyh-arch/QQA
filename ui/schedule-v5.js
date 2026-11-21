/* 她的一天 · v5（2026-11-12）。数据：window.__SCHEDULE_DATA（src/life-world.js v5 导出；cast-pick.js 按 ?char= 选文件）。
   页面骨架只建一次，之后每分钟拉一次数据、原地更新；新发生的事滑进「走过的路」。 */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function pad(n) { return String(n).padStart(2, '0'); }
  // 所有钟点都按引擎那一天的零点（D.base）来算：引擎跑在 UTC+8，而这台机器的系统时钟是东京时间，
  // 直接用浏览器本地时区会和「打算」里的钟点差一个小时
  function hm(ms) { if (D && D.base) return hmH((ms - D.base) / 3600000); var d = new Date(ms); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function hmH(h) { var m = Math.round((((h % 24) + 24) % 24) * 60); return pad(Math.floor(m / 60) % 24) + ':' + pad(m % 60); }
  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function mins(m) { m = Math.round(m); if (m < 60) return Math.max(0, m) + ' 分钟'; var h = Math.floor(m / 60), r = m % 60; return h + ' 小时' + (r ? ' ' + r + ' 分' : ''); }
  var store = { get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) { } } };
  var REDUCED = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  var KIND = { sleep: '睡觉', wash: '洗漱', meal: '吃饭', work: '干活', chore: '家务', errand: '跑腿', hobby: '爱好', leisure: '消遣', social: '见人', rest: '歇着', transit: '路上' };
  var KORDER = ['sleep', 'work', 'hobby', 'leisure', 'social', 'meal', 'chore', 'errand', 'wash', 'rest', 'transit'];
  function kc(k) { return 'var(--k-' + (KIND[k] ? k : 'rest') + ')'; }
  var I = {
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M20.5 13.2A8.5 8.5 0 1 1 10.8 3.5a6.6 6.6 0 0 0 9.7 9.7z"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/>',
    bolt: '<path d="M13 2L4.5 13.5H11L10 22l8.5-11.5H12z"/>',
    chat: '<path d="M20.5 11.5a8 8 0 0 1-11.7 7.1L4 20l1.4-4.4A8 8 0 1 1 20.5 11.5z"/>',
    walk: '<path d="M4 12h15M13.5 6l6 6-6 6"/>',
    bowl: '<path d="M3.5 11.5h17a8.5 8.5 0 0 1-17 0zM9 8c0-1.6 1.6-1.6 1.6-3.4M13.5 8c0-1.6 1.6-1.6 1.6-3.4"/>',
    drop: '<path d="M12 3s6 6.6 6 11a6 6 0 0 1-12 0c0-4.4 6-11 6-11z"/>',
    pen: '<path d="M4 20l4.2-1L19.5 7.7a2.1 2.1 0 0 0-3-3L5.2 15.8 4 20z"/>',
    leaf: '<path d="M5 19.5C5 11 10.5 5 20 4.5c-.4 9.4-6.5 15-15 15zM5 19.5l7.5-7.5"/>',
    skip: '<path d="M8.5 14.5L4 10l4.5-4.5M4 10h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    dots: '<circle cx="6" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18" cy="12" r="1.3"/>',
    play: '<path d="M8 5.5v13l10.5-6.5z"/>',
    home: '<path d="M3.5 11L12 4l8.5 7M6 9.5V20h12V9.5"/>',
    pin: '<path d="M12 21s7-6.2 7-11.8a7 7 0 0 0-14 0C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.3" r="2.4"/>',
    spark: '<path d="M12 3v3.5M12 17.5V21M3 12h3.5M17.5 12H21M6 6l2.4 2.4M15.6 15.6L18 18M6 18l2.4-2.4M15.6 8.4L18 6"/>',
    rot: '<path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
    route: '<circle cx="6" cy="18" r="2.2"/><circle cx="18" cy="6" r="2.2"/><path d="M8.2 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.8"/>',
    users: '<circle cx="9" cy="8" r="3.4"/><path d="M3 20c.6-3.4 3-5.4 6-5.4s5.4 2 6 5.4M16 4.8a3.4 3.4 0 0 1 0 6.4M18 14.8c1.7.7 2.8 2.5 3 5.2"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.6 3.8 5.6 3.8 9s-1.2 6.4-3.8 9c-2.6-2.6-3.8-5.6-3.8-9S9.4 5.6 12 3z"/>',
    gauge: '<path d="M4 18a8.5 8.5 0 1 1 16 0M12 13.5l4-4"/>',
    bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2h5c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3z"/>',
    next: '<path d="M5 12h12M13 7l5 5-5 5"/>',
    cloud: '<path d="M7 18.5a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.5 1.6A3.8 3.8 0 0 1 17.5 18.5z"/>'
  };
  function ic(n, extra) { return '<svg class="i' + (extra ? ' ' + extra : '') + '" viewBox="0 0 24 24" aria-hidden="true">' + (I[n] || I.dots) + '</svg>'; }
  var EVT = {
    wake: ['sun', 'var(--k-meal)'], sleep: ['moon', 'var(--k-sleep)'], work: ['pen', 'var(--k-work)'], meal: ['bowl', 'var(--k-meal)'],
    routine: ['drop', 'var(--k-wash)', 1], start: ['play', 'var(--her)'], done: ['check', '#4ade80'], delay: ['clock', '#fbbf24'],
    skip: ['skip', '#fbbf24'], interrupt: ['bolt', 'var(--k-work)'], ambient: ['leaf', '#8fb3a0', 1], social: ['chat', 'var(--k-social)'],
    move: ['walk', 'var(--k-transit)', 1], resume: ['rot', 'var(--her)'], idle: ['dots', 'var(--dim)', 1], half: ['clock', '#fbbf24'], drop: ['skip', 'var(--dim)', 1]
  };
  var RIGS = ['deepseek', 'claude', 'gpt', 'qwen'];
  function rigOf(r) { return RIGS.indexOf(r) >= 0 ? r : 'deepseek'; }
  function art(rig, pose) { return '/assets/workspace-characters/' + rigOf(rig) + '/' + pose + '.webp'; }
  // 日出日落（按月份，大致是江南一带）
  var SR = [6.9, 6.6, 6.1, 5.6, 5.1, 4.9, 5.0, 5.3, 5.6, 6.0, 6.4, 6.8], SS = [17.2, 17.6, 18.0, 18.4, 18.7, 19.0, 19.0, 18.7, 18.1, 17.5, 17.0, 16.9];

  var D = null, built = false, seen = {}, firstPaint = true, lastTitle = '', lastPose = '', friendData = {}, showRoutine = store.get('sched-routine') !== '0';

  /* ── 骨架 ───────────────────────────────────────── */
  function build() {
    var app = $('#app');
    var stars = '';
    for (var i = 0; i < 46; i++) stars += '<i style="left:' + (Math.random() * 100).toFixed(1) + '%;top:' + (Math.random() * 62).toFixed(1) + '%;--d:' + (2 + Math.random() * 4).toFixed(1) + 's;--dl:-' + (Math.random() * 5).toFixed(1) + 's;' + (Math.random() < .2 ? 'width:3px;height:3px;' : '') + '"></i>';
    var clouds = '';
    for (var j = 0; j < 5; j++) clouds += '<span style="top:' + (6 + Math.random() * 40).toFixed(0) + '%;width:' + (90 + Math.random() * 140).toFixed(0) + 'px;--dur:' + (70 + Math.random() * 80).toFixed(0) + 's;--dl:-' + (Math.random() * 120).toFixed(0) + 's;--ca:' + (.35 + Math.random() * .35).toFixed(2) + '"></span>';
    app.innerHTML =
      '<header class="top rise" style="--i:0"><h1><span><span id="nm">她</span>的一天</span><small id="prof"></small></h1><span class="sp"></span>' +
      '<span class="chip live" id="live">实时</span><span class="chip" id="wx"></span></header>' +
      '<section class="card hero rise" style="--i:1" aria-label="此刻">' +
      '<div class="sky" id="sky"><div class="stars">' + stars + '</div><div class="orb" id="orb"></div><div class="clouds">' + clouds + '</div>' +
      '<canvas class="rain" id="rain"></canvas><div class="skyline">' + skyline() + '</div><div class="ground"></div>' +
      '<div class="her" id="her"><img alt=""><img alt=""></div>' +
      '<div class="clock"><div class="t" id="clk">--:--</div><div class="d" id="date"></div></div>' +
      '<div class="where-tag" id="where"></div></div>' +
      '<div class="now"><div class="row1"><span class="kchip" id="kchip"></span><span class="mood" id="mood"></span></div>' +
      '<div class="title" id="ttl"></div><div class="sense" id="sense"></div>' +
      '<div class="prog"><div class="bar"><i id="pbar"></i></div><div class="lbl"><span id="pl"></span><span id="pr"></span></div></div>' +
      '<div class="meta"><div class="tile"><div class="k">' + ic('next') + '等会儿</div><div class="v" id="next"></div></div>' +
      '<div class="tile"><div class="k">' + ic('gauge') + '精力</div><div class="energy"><div class="cells" id="ecells">' + Array.from({ length: 10 }, function (_, n) { return '<i style="--n:' + n + '"></i>'; }).join('') + '</div><b id="eval">--</b></div></div></div>' +
      '<div class="thought" id="thought" hidden></div></div></section>' +
      '<section class="card day rise" style="--i:2" aria-label="今天的 24 小时"><h2>' + ic('clock') + '今天 · 24 小时<small id="daysum"></small></h2>' +
      '<div class="ribbon"><div class="lanes" id="lanes">' +
      '<div class="lane plan"><span class="lane-l">打算</span><div id="lplan"></div></div>' +
      '<div class="lane act"><span class="lane-l">实际</span><div class="nightbg" id="nightbg"></div><div id="lact"></div></div>' +
      '<div class="lane en"><span class="lane-l">精力</span><svg class="curve" id="curve" viewBox="0 0 1440 100" preserveAspectRatio="none"></svg></div>' +
      '<div class="lane yest"><span class="lane-l">昨天</span><div id="lyest"></div></div>' +
      '<div class="future" id="future"></div><div class="nowline" id="nowline"><b></b></div></div>' +
      '<div class="ticks">' + [0, 3, 6, 9, 12, 15, 18, 21, 24].map(function (h) { return '<i style="left:' + (h / 24 * 100) + '%">' + pad(h % 24 === 0 && h ? 24 : h) + ':00</i>'; }).join('') + '</div></div>' +
      '<div class="legend" id="legend"></div><div id="hint"></div></section>' +
      '<div class="cols">' +
      '<div class="stack"><section class="card rise" style="--i:3"><h2>' + ic('list') + '今天的打算<small id="plansum"></small></h2><div class="plan-list" id="plan"></div>' +
      '<button class="toggle" id="rtoggle" type="button"></button></section></div>' +
      '<div class="stack"><section class="card rise" style="--i:4"><h2>' + ic('route') + '走过的路<small id="evsum"></small></h2><div class="diary" id="diary"></div></section></div>' +
      '<div class="stack"><section class="card rise" style="--i:5"><h2>' + ic('users') + '朋友们此刻</h2><div class="friends" id="friends"></div></section>' +
      '<section class="card rise" style="--i:6"><h2>' + ic('gauge') + '今天的账</h2><div class="stats" id="stats"></div></section>' +
      '<section class="card rise" style="--i:7"><h2>' + ic('bulb') + '心里挂着的</h2><ul class="notes" id="notes"></ul></section></div></div>' +
      '<section class="card world rise" style="--i:8"><h2>' + ic('globe') + '她的世界<small>亮着的是她此刻在的地方，带小点的是今天去过的</small></h2><div class="wgrid" id="wgrid"></div><div class="traces" id="traces"></div></section>' +
      '<div class="foot">her-world v5 · 打算 + 走样 + 一点点偶然 · 她自己也说不准下一步</div><div class="tip" id="tip" role="tooltip"></div>';
    bindTips();
    $('#rtoggle').addEventListener('click', function () { showRoutine = !showRoutine; store.set('sched-routine', showRoutine ? '1' : '0'); paintPlan(); });
    built = true;
  }
  function skyline() {
    var s = '<svg viewBox="0 0 400 70" preserveAspectRatio="none" aria-hidden="true">', x = 0, seed = 7;
    function r() { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; }
    while (x < 400) {
      var w = 18 + r() * 30, h = 18 + r() * 48;
      s += '<rect x="' + x.toFixed(1) + '" y="' + (70 - h).toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + h.toFixed(1) + '" fill="currentColor"/>';
      for (var wy = 70 - h + 5; wy < 64; wy += 7) for (var wx = x + 4; wx < x + w - 4; wx += 6) if (r() < .32) s += '<rect class="win" x="' + wx.toFixed(1) + '" y="' + wy.toFixed(1) + '" width="2.4" height="3"/>';
      x += w + 1 + r() * 4;
    }
    return s + '</svg>';
  }

  /* ── 时间 ── */
  function nowH() { return D && D.base ? (Date.now() - D.base) / 3600000 : new Date().getHours() + new Date().getMinutes() / 60; }
  function pctH(h) { return clamp(h / 24 * 100, 0, 100); }
  function todayStr() { if (D && D.base) { var h0 = nowH(); if (h0 >= 0 && h0 < 24) return D.day; } var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }

  /* ── 此刻的天空 ── */
  var SKY = [[0, '#060a19', '#101a36'], [4.5, '#0a1130', '#1f2350'], [5.8, '#2a2f66', '#c97b7a'], [6.8, '#4a76c4', '#f2c39a'], [8.5, '#3d86dc', '#a9d6f5'],
    [15, '#3b84d8', '#b2daf4'], [16.4, '#5163b2', '#f0a77c'], [17.2, '#3a2c6c', '#e0705a'], [18, '#1b1d4a', '#5b3a70'], [19.5, '#0a1029', '#18203f'], [24, '#060a19', '#101a36']];
  function mix(a, b, t) { var pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16); var r = (pa >> 16) + (((pb >> 16) - (pa >> 16)) * t), g = ((pa >> 8) & 255) + ((((pb >> 8) & 255) - ((pa >> 8) & 255)) * t), bl = (pa & 255) + (((pb & 255) - (pa & 255)) * t); return 'rgb(' + Math.round(r) + ',' + Math.round(g) + ',' + Math.round(bl) + ')'; }
  function paintSky() {
    var d = new Date(), h = ((nowH() % 24) + 24) % 24, mo = d.getMonth(), sr = SR[mo], ss = SS[mo];
    // 天色表按 11 月的日出日落写的；别的月份按比例拉伸白天
    var hh = h < sr ? h * (6.8 / sr) : h > ss ? 17.2 + (h - ss) * ((24 - 17.2) / (24 - ss)) : 6.8 + (h - sr) * ((17.2 - 6.8) / (ss - sr));
    var a = SKY[0], b = SKY[SKY.length - 1];
    for (var i = 0; i < SKY.length - 1; i++) if (hh >= SKY[i][0] && hh <= SKY[i + 1][0]) { a = SKY[i]; b = SKY[i + 1]; break; }
    var t = (hh - a[0]) / Math.max(.001, b[0] - a[0]);
    var sky = $('#sky'), wx = String((D && D.weather) || ''), wet = /雨|雪/.test(wx), grey = wet || /阴|雾|霾/.test(wx);
    var c1 = mix(a[1], b[1], t), c2 = mix(a[2], b[2], t);
    if (grey) { c1 = mix(c1.replace(/rgb\((\d+),(\d+),(\d+)\)/, function (_, r, g, bb) { return '#' + [r, g, bb].map(function (x) { return pad(Number(x).toString(16)); }).join(''); }), '#4a5566', .45); }
    sky.style.background = 'linear-gradient(180deg,' + c1 + ',' + c2 + ')';
    var night = h < sr - .3 || h > ss + .6 ? 1 : h < sr + .4 ? clamp((sr + .4 - h) / .7, 0, 1) : h > ss - .2 ? clamp((h - ss + .2) / .8, 0, 1) : 0;
    sky.style.setProperty('--night', grey ? night * .25 : night);
    sky.style.setProperty('--lights', h > ss - .4 || h < sr + .3 ? (h > 23.5 || h < 5 ? .45 : 1) : 0);
    sky.style.setProperty('--cloud', grey ? .85 : /云/.test(wx) ? .4 : night > .5 ? .12 : .25);
    var orb = $('#orb'), day = h >= sr && h <= ss, p, x, y;
    if (day) { p = (h - sr) / (ss - sr); orb.className = 'orb sun'; }
    else { var len = 24 - ss + sr; p = ((h - ss + 24) % 24) / len; orb.className = 'orb moon'; }
    // 太阳 / 月亮走在左半边的天上（右边是她）
    x = 10 + 42 * p; y = 72 - 50 * Math.sin(Math.PI * clamp(p, 0, 1));
    orb.style.setProperty('--ox', x.toFixed(1) + '%'); orb.style.setProperty('--oy', y.toFixed(1) + '%');
    orb.style.opacity = grey && day ? .35 : 1;
    rain(wet ? (/雪/.test(wx) ? 'snow' : 'rain') : '');
  }
  var rainState = { mode: '', raf: 0, drops: [] };
  function rain(mode) {
    var cv = $('#rain');
    if (mode === rainState.mode) return;
    rainState.mode = mode; cancelAnimationFrame(rainState.raf);
    var ctx = cv.getContext('2d');
    if (!mode || REDUCED) { ctx.clearRect(0, 0, cv.width, cv.height); return; }
    function size() { cv.width = cv.clientWidth * devicePixelRatio; cv.height = cv.clientHeight * devicePixelRatio; }
    size(); window.addEventListener('resize', size);
    rainState.drops = Array.from({ length: mode === 'snow' ? 70 : 110 }, function () { return { x: Math.random(), y: Math.random(), v: .5 + Math.random() * .7, r: Math.random() }; });
    (function frame() {
      if (!document.hidden) {
        var W = cv.width, Hh = cv.height; ctx.clearRect(0, 0, W, Hh);
        ctx.strokeStyle = 'rgba(200,220,255,.45)'; ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = devicePixelRatio;
        rainState.drops.forEach(function (d) {
          if (mode === 'snow') { d.y += .0012 * d.v; d.x += Math.sin((d.y + d.r) * 12) * .0006; ctx.beginPath(); ctx.arc(d.x * W, d.y * Hh, (1 + d.r * 1.6) * devicePixelRatio, 0, 7); ctx.fill(); }
          else { d.y += .012 * d.v; d.x -= .0016 * d.v; ctx.beginPath(); ctx.moveTo(d.x * W, d.y * Hh); ctx.lineTo((d.x + .006) * W, (d.y - .045) * Hh); ctx.stroke(); }
          if (d.y > 1.05) { d.y = -.05; d.x = Math.random() * 1.1; }
        });
      }
      rainState.raf = requestAnimationFrame(frame);
    })();
  }

  /* ── 立绘：跟着她在做的事换姿势 ── */
  function poseFor(cur, energy) {
    if (!cur) return '17-hands-back';
    var k = cur.kind || '', t = cur.title || '';
    if (k === 'sleep' || /睡/.test(t) && k !== 'leisure') return '38-sleep-cheek';
    if (k === 'transit') return /回家/.test(t) ? '23-walk-left' : '24-walk-right';
    if (energy != null && energy < 22) return '37-tired-yawn';
    if (/书|读|翻/.test(t)) return '41-hold-book';
    if (/茶|咖啡|奶茶/.test(t)) return '43-tea-cup';
    if (k === 'meal') return '44-tea-tray';
    if (k === 'wash') return '26-stretch';
    if (k === 'work') return /改|校对|核对|卡/.test(t) ? '14-temple-think' : '46-sit-stool';
    if (k === 'social') return /电话/.test(t) ? '16-lean-listen' : '29-laugh-cover';
    if (/手机|短视频|番|游戏|球赛|唱片|歌/.test(t)) return '45-hug-cushion';
    if (/发呆|待着|窗边/.test(t)) return '47-sit-side';
    if (k === 'chore') return /晾|浇/.test(t) ? '25-tiptoe' : '50-reach-down';
    if (k === 'errand') return '22-step-forward';
    if (k === 'hobby') return /画|写|字|信|笔记/.test(t) ? '46-sit-stool' : '13-chin-think';
    if (k === 'rest') return '47-sit-side';
    return '17-hands-back';
  }
  function paintHer(pose) {
    var src = art(D.rig, pose);
    if (src === lastPose) return;
    lastPose = src;
    var imgs = $('#her').querySelectorAll('img'), on = imgs[0].classList.contains('on') ? 0 : 1, nx = imgs[1 - on];
    nx.onload = function () { imgs[on].classList.remove('on'); nx.classList.add('on'); };
    nx.onerror = function () { if (!/01-wave/.test(nx.src)) nx.src = art(D.rig, '01-wave'); };
    nx.src = src;
  }

  /* ── 此刻 ── */
  function paintNow() {
    var cur = D.current, now = Date.now();
    $('#nm').textContent = D.name || '她';
    $('#prof').textContent = D.profile || '';
    document.title = (D.name || '她') + '的一天';
    var k = cur ? (cur.kind || (cur.tag === 'out' ? 'errand' : 'rest')) : 'rest';
    var kcEl = $('#kchip');
    kcEl.style.setProperty('--c', kc(k));
    kcEl.innerHTML = '<span class="dot"></span>' + (cur ? (cur.transit ? '在路上' : '正在' + (KIND[k] || '')) : '空着');
    $('#mood').textContent = cur && cur.mood ? '心情 · ' + cur.mood : '';
    var title = cur ? cur.title : '什么也没在做';
    if (title !== lastTitle) { $('#ttl').innerHTML = '<span class="swap">' + esc(title) + '</span>'; lastTitle = title; }
    var sense = $('#sense');
    sense.textContent = cur && cur.sensory ? cur.sensory : '';
    sense.style.display = cur && cur.sensory ? '' : 'none';
    if (cur && cur.startedAt) {
      var end = cur.endsAt || (cur.startedAt + (cur.durationMin || 30) * 60000);
      var el = Math.max(0, (now - cur.startedAt) / 60000), tot = Math.max(1, (end - cur.startedAt) / 60000);
      $('#pbar').style.width = clamp(el / tot * 100, 3, 100).toFixed(1) + '%';
      $('#pl').innerHTML = '从 <b>' + hm(cur.startedAt) + '</b> 开始 · 已经 ' + mins(el);
      $('#pr').innerHTML = k === 'sleep' ? '大概 <b>' + hm(end) + '</b> 醒' : el > tot ? '比预想的久了' : '大概到 <b>' + hm(end) + '</b>';
    } else { $('#pbar').style.width = '0%'; $('#pl').textContent = ''; $('#pr').textContent = ''; }
    var nx = D.next;
    $('#next').innerHTML = nx ? '<span class="tm">' + hmH(nx.from) + '</span>' + esc(nx.t) + (nx.with ? ' · 和' + esc(nx.with.join('、')) : '') : '<span style="color:var(--dim)">今天没别的安排了</span>';
    $('#next').title = nx ? hmH(nx.from) + ' ' + nx.t + (nx.at ? '（' + nx.at + '）' : '') : '';
    var e = D.energy == null ? null : clamp(D.energy, 0, 100);
    var cells = $('#ecells').children, ec = e == null ? '#4ade80' : e >= 60 ? '#4ade80' : e >= 30 ? '#fbbf24' : '#f87171';
    $('#ecells').style.setProperty('--ec', ec);
    for (var i = 0; i < cells.length; i++) cells[i].classList.toggle('on', e != null && i < Math.round(e / 10));
    $('#eval').textContent = e == null ? '--' : e;
    $('#eval').style.color = ec;
    var th = $('#thought');
    if (D.thought) { th.hidden = false; th.innerHTML = '<small>醒来时脑子里的第一句</small>' + esc(D.thought); } else th.hidden = true;
    var wh = $('#where');
    if (cur && cur.transit) wh.innerHTML = ic('walk') + '在路上' + (cur.transit.dest ? ' → ' + esc(cur.transit.dest) : '');
    else wh.innerHTML = ic(cur && cur.tag === 'out' ? 'pin' : 'home') + esc((cur && cur.at) || '家');
    paintHer(poseFor(cur, D.energy));
  }
  function paintClock() {
    var t = hm(Date.now()).split(':');
    $('#clk').innerHTML = t[0] + '<span class="colon">:</span>' + t[1];
    var dm = String(D.day || '').match(/^\d+-(\d+)-(\d+)$/), d = new Date();
    $('#date').textContent = (dm ? Number(dm[1]) + '月' + Number(dm[2]) + '日' : (d.getMonth() + 1) + '月' + d.getDate() + '日') + ' · ' + (D.weekday || '周' + '日一二三四五六'[d.getDay()]);
  }

  /* ── 24 小时色带 ── */
  function segsNow() {
    var list = (D.segs || []).slice();
    var cur = D.current;
    if (cur && cur.startedAt && D.schema === 5) list.push({ from: cur.startedAt, to: Math.max(cur.startedAt + 60000, Math.min(Date.now(), D.base + 86400000)), t: cur.title, k: cur.kind || 'rest', at: cur.at, transit: !!cur.transit, live: true, pid: D.curPid });
    return list.filter(function (s) { return s.to > D.base && s.from < D.base + 86400000; });
  }
  function paintRibbon() {
    var nh = clamp(nowH(), 0, 24), segs = segsNow(), anim = firstPaint && !REDUCED;
    var mo = new Date().getMonth();
    $('#nightbg').innerHTML = '<i style="left:0;width:' + pctH(SR[mo]) + '%"></i><i style="left:' + pctH(SS[mo]) + '%;right:0"></i>';
    $('#lact').innerHTML = segs.map(function (s, i) {
      var a = (s.from - D.base) / 3600000, b = (s.to - D.base) / 3600000, w = pctH(b) - pctH(a);
      return '<div class="seg' + (s.transit ? ' transit' : '') + (s.live ? ' live' : '') + (anim ? ' anim' : '') + '" style="--c:' + kc(s.k) + ';--i:' + i + ';left:' + pctH(a).toFixed(3) + '%;width:' + w.toFixed(3) + '%"' +
        ' data-pid="' + esc(s.pid || '') + '" data-tip="' + esc(JSON.stringify({ t: s.t, a: hm(s.from), b: s.live ? '现在' : hm(s.to), m: Math.round((s.to - s.from) / 60000), at: s.at, k: s.k })) + '">' +
        (w > 5.5 && !s.transit ? '<span>' + esc(s.t) + '</span>' : '') + '</div>';
    }).join('');
    $('#lplan').innerHTML = (D.plan || []).filter(function (p) { return p.from != null && p.from < 24 && p.k !== 'transit'; }).map(function (p) {
      var a = Math.max(0, p.from), b = Math.min(24, Math.max(p.to || a + .25, a + .1));
      return '<div class="pseg ' + esc(p.status) + '" style="--c:' + kc(p.k) + ';left:' + pctH(a).toFixed(3) + '%;width:' + (pctH(b) - pctH(a)).toFixed(3) + '%" data-pid="' + esc(p.id) + '"' +
        ' data-tip="' + esc(JSON.stringify({ t: p.t, a: hmH(p.from), b: hmH(p.to || p.from + .25), at: p.at, plan: statusText(p).t })) + '"></div>';
    }).join('');
    var y = D.yesterday && D.yesterday.segs ? D.yesterday.segs : [];
    $('#lyest').innerHTML = y.map(function (s) { return '<div class="ys" style="--c:' + kc(s[2]) + ';left:' + pctH(s[0]).toFixed(3) + '%;width:' + Math.max(.1, pctH(s[1]) - pctH(s[0])).toFixed(3) + '%" data-tip="' + esc(JSON.stringify({ t: s[3], a: hmH(s[0]), b: hmH(s[1]), yest: 1 })) + '"></div>'; }).join('');
    $('.lane.yest').style.display = y.length ? '' : 'none';
    // 精力曲线
    var pts = (D.curve || []).filter(function (p) { return p[0] >= 0 && p[0] <= 24; });
    var svg = $('#curve');
    if (pts.length > 1) {
      var P = pts.map(function (p) { return [p[0] / 24 * 1440, 96 - clamp(p[1], 0, 100) * .9]; });
      var dLn = 'M' + P.map(function (p) { return p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join(' L');
      var dAr = dLn + ' L' + P[P.length - 1][0].toFixed(1) + ' 100 L' + P[0][0].toFixed(1) + ' 100 Z';
      svg.innerHTML = '<defs><linearGradient id="eg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#4ade80" stop-opacity=".45"/><stop offset="1" stop-color="#4ade80" stop-opacity="0"/></linearGradient></defs>' +
        '<path class="ar" d="' + dAr + '"/><path class="ln" d="' + dLn + '" style="--len:3000' + (anim ? '' : ';stroke-dashoffset:0;animation:none') + '"/>';
    } else svg.innerHTML = '';
    var fut = $('#future'); fut.style.left = pctH(nh) + '%';
    var nl = $('#nowline'); nl.style.left = pctH(nh) + '%'; nl.querySelector('b').textContent = hm(Date.now());
    nl.style.display = D.day === todayStr() ? '' : 'none'; fut.style.display = nl.style.display;
    // 图例 + 各类时长
    var tot = {};
    segs.forEach(function (s) { tot[s.k] = (tot[s.k] || 0) + (s.to - s.from) / 60000; });
    $('#legend').innerHTML = KORDER.filter(function (k) { return tot[k] > 0; }).map(function (k) { return '<span style="--c:' + kc(k) + '"><i></i>' + KIND[k] + '<em>' + (tot[k] >= 60 ? (tot[k] / 60).toFixed(1) + 'h' : Math.round(tot[k]) + 'm') + '</em></span>'; }).join('');
    var st = D.stats || {};
    $('#daysum').textContent = D.wakeAt != null ? '今天 ' + hmH(D.wakeAt) + ' 左右该起' + (D.bedAt ? ' · 打算 ' + hmH(D.bedAt) + ' 睡' : '') : '';
    $('#hint').innerHTML = D.schema === 5 ? '' : '<div class="hint">日程引擎已经升级成 v5：重启一次 QQ Agent 之后，这里会显示完整的一天（打算、实际、精力曲线）。现在显示的是旧数据。</div>';
  }
  function bindTips() {
    var tip = $('#tip');
    document.addEventListener('mousemove', function (e) {
      var el = e.target.closest && e.target.closest('[data-tip]');
      if (!el) { tip.classList.remove('on'); return; }
      var d; try { d = JSON.parse(el.getAttribute('data-tip')); } catch (x) { return; }
      tip.innerHTML = '<b>' + esc(d.t) + '</b><small>' + (d.yest ? '昨天 ' : '') + esc(d.a) + ' – ' + esc(d.b) + (d.m != null ? ' · ' + mins(d.m) : '') + '</small>' +
        (d.at ? '<div style="color:var(--ink2);margin-top:3px">' + esc(d.at) + '</div>' : '') + (d.plan ? '<div style="color:var(--dim);margin-top:3px">打算 · ' + esc(d.plan) + '</div>' : '');
      tip.classList.add('on');
      var x = e.clientX + 14, y = e.clientY + 16, r = tip.getBoundingClientRect();
      if (x + r.width > innerWidth - 8) x = e.clientX - r.width - 14;
      if (y + r.height > innerHeight - 8) y = e.clientY - r.height - 12;
      tip.style.left = x + 'px'; tip.style.top = y + 'px';
    });
    // 打算 ↔ 色带：指着一件打算，色带上对应的那几段亮起来
    document.addEventListener('mouseover', function (e) {
      var el = e.target.closest && e.target.closest('[data-pid]');
      var pid = el && el.getAttribute('data-pid');
      document.querySelectorAll('.hl').forEach(function (x) { x.classList.remove('hl'); });
      if (!pid) return;
      document.querySelectorAll('[data-pid="' + CSS.escape(pid) + '"]').forEach(function (x) { x.classList.add('hl'); });
    });
  }

  /* ── 今天的打算 ── */
  function statusText(p) {
    var nh = nowH();
    if (p.status === 'done') return { t: p.aTo ? hm(p.aTo) + ' 做完' : '做完了', c: '' };
    if (p.status === 'doing') return { t: '正在做', c: 'doing' };
    if (p.status === 'partial') return { t: '做了一半', c: 'moved' };
    if (p.status === 'moved') return { t: p.note ? p.note : '挪到明天', c: 'moved' };
    if (p.status === 'skipped') return { t: p.note || '没做', c: 'skipped' };
    if (p.tentative) return { t: '等回复', c: 'wait' };
    if (p.from == null) return { t: '有空再说', c: '' };
    if (p.from <= nh) return { t: '该做了', c: 'wait' };
    var left = (p.from - nh) * 60;
    return { t: left < 90 ? Math.round(left) + ' 分钟后' : '还没到', c: '' };
  }
  function paintPlan() {
    var plan = (D.plan || []).filter(function (p) { return p.k !== 'transit' && !(p.from != null && p.from >= 24); });
    var routine = function (p) { return p.src === 'routine'; };
    var timed = plan.filter(function (p) { return p.from != null && (showRoutine || !routine(p)); });
    var loose = plan.filter(function (p) { return p.from == null; });
    var face = function (n) { var f = (D.friends || []).filter(function (x) { return x.name === n; })[0]; return f ? '<span class="face" style="--img:url(\'' + art(f.rig, '01-wave') + '\')" title="' + esc(n) + '"></span>' : ''; };
    function row(p) {
      var s = statusText(p);
      return '<div class="pi ' + esc(p.status) + (routine(p) ? ' routine' : '') + '" style="--c:' + kc(p.k) + '" data-pid="' + esc(p.id) + '">' +
        '<span class="tm">' + (p.from != null ? hmH(p.from) : '—') + '</span><span class="ck">' + ic('check') + '</span>' +
        '<span class="tx"><b title="' + esc(p.t) + '">' + esc(p.t) + '</b>' + (routine(p) && !p.out ? '' : '<small>' + (p.with ? '<span class="faces">' + p.with.map(face).join('') + '</span>和' + esc(p.with.join('、')) + ' · ' : '') + (p.out ? ic('pin') : '') + esc(p.at || '') + (p.auto ? ' · 临时起意' : '') + '</small>') + '</span>' +
        (routine(p) && p.status !== 'doing' && !(p.status === 'skipped') ? '<span></span>' : '<span class="st ' + s.c + '">' + esc(s.t) + '</span>') + '</div>';
    }
    var html = timed.map(row).join('');
    if (loose.length) html += '<div class="sec">有空再做</div>' + loose.map(row).join('');
    if (!plan.length) html = '<div class="empty">还没有今天的打算</div>';
    $('#plan').innerHTML = html;
    var ag = plan.filter(function (p) { return !routine(p) && !p.auto; }), done = ag.filter(function (p) { return p.status === 'done'; }).length;
    $('#plansum').textContent = ag.length ? '做完 ' + done + ' / ' + ag.length + ' 件' : '';
    $('#rtoggle').innerHTML = ic(showRoutine ? 'list' : 'clock') + (showRoutine ? '收起吃饭睡觉这些作息' : '也显示吃饭睡觉这些作息');
  }

  /* ── 走过的路 ── */
  function partOf(h) { return h < 5 ? '凌晨' : h < 8 ? '清晨' : h < 11 ? '上午' : h < 13 ? '中午' : h < 17 ? '下午' : h < 19 ? '傍晚' : h < 23 ? '晚上' : '深夜'; }
  function paintDiary() {
    var box = $('#diary'), evs = D.events || [];
    var nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
    var html = '', part = '', fresh = 0;
    var frMap = {}; (D.friends || []).forEach(function (f) { frMap[f.name] = f; });
    evs.forEach(function (e, i) {
      var h = Number(String(e.at).slice(0, 2)) + Number(String(e.at).slice(3, 5)) / 60;
      var p0 = partOf(h);
      if (p0 !== part) { html += '<div class="part">' + p0 + '</div>'; part = p0; }
      var m = EVT[e.type] || ['dots', 'var(--dim)', 1];
      var key = (e.ts || e.at) + '|' + e.text;
      var isNew = !firstPaint && !seen[key];
      if (isNew) fresh++;
      seen[key] = 1;
      var who = e.who && frMap[e.who] ? '<span class="face who" style="--img:url(\'' + art(frMap[e.who].rig, '01-wave') + '\')"></span>' : '';
      html += '<div class="ev' + (m[2] ? ' minor' : '') + (isNew ? ' new' : '') + (i === evs.length - 1 ? ' last' : '') + '" style="--c:' + m[1] + '">' +
        '<span class="tm">' + esc(e.at) + '</span><span class="ic">' + ic(m[0]) + '</span><span class="tx">' + who + esc(e.text) + '</span></div>';
    });
    box.innerHTML = html || '<div class="empty">这一天才刚开始，什么都还没发生</div>';
    if (firstPaint || (fresh && nearBottom)) box.scrollTo({ top: box.scrollHeight, behavior: firstPaint || REDUCED ? 'auto' : 'smooth' });
    $('#evsum').textContent = evs.length ? evs.length + ' 件小事' : '';
  }

  /* ── 朋友们此刻 ── */
  function friendSrc(f) { return f.char === 'xiaojingyu' ? 'schedule-data.js' : 'cast-data/schedule-' + f.char + '.js'; }
  function loadFriends() {
    (D.friends || []).forEach(function (f) {
      if (!f.char || !/^[a-z0-9_-]{1,32}$/.test(f.char)) return;
      fetch(friendSrc(f) + '?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.text() : ''; }).then(function (t) {
        var m = String(t).match(/^\s*window\.__SCHEDULE_DATA\s*=\s*([\s\S]*?);?\s*$/);
        if (!m) return;
        try { friendData[f.char] = JSON.parse(m[1]); paintFriends(); } catch (e) { }
      }).catch(function () { });
    });
  }
  function paintFriends() {
    var fr = D.friends || [];
    if (!fr.length) { $('#friends').innerHTML = '<div class="empty">还没有</div>'; return; }
    $('#friends').innerHTML = fr.map(function (f) {
      var d = friendData[f.char], cur = d && d.day === todayStr() ? d.current : null;
      var k = cur ? (cur.kind || (cur.tag === 'out' ? 'errand' : 'rest')) : 'rest';
      var doing = cur ? (cur.transit ? '在路上 · ' + cur.title : (k === 'sleep' ? '睡着了' : cur.title) + (cur.at && k !== 'sleep' ? ' · ' + cur.at : '')) : (d ? '没在忙什么' : '');
      var since = cur && cur.startedAt ? '　' + mins((Date.now() - cur.startedAt) / 60000) : '';
      var date = (D.plan || []).filter(function (p) { return p.with && p.with.indexOf(f.name) >= 0 && (p.status === 'pending' || p.status === 'doing'); })[0];
      return '<div class="fr' + (k === 'sleep' ? ' asleep' : '') + '" style="--c:' + kc(k) + '"><span class="av" style="--img:url(\'' + art(f.rig, '01-wave') + '\')"></span>' +
        '<div style="min-width:0"><div class="nm">' + esc(f.name) + (cur ? '<small>' + esc(since) + '</small>' : '') + '</div>' +
        (doing ? '<div class="doing" title="' + esc(doing) + '">' + esc(doing) + '</div>' : '') + '<div class="note">' + esc(f.note || '') + '</div></div>' +
        (date ? '<span class="date">' + (date.status === 'doing' ? '正在一起' : '约了 ' + hmH(date.from)) + '</span>' : '') + '</div>';
    }).join('');
  }

  /* ── 今天的账 / 心里挂着的 ── */
  var countFrom = {};
  function countUp(el, to, digits) {
    var from = countFrom[el.id] || 0; countFrom[el.id] = to;
    if (REDUCED || from === to) { el.firstChild.nodeValue = to.toFixed(digits); return; }
    var t0 = performance.now();
    (function f(t) { var p = clamp((t - t0) / 900, 0, 1), e = 1 - Math.pow(1 - p, 3); el.firstChild.nodeValue = (from + (to - from) * e).toFixed(digits); if (p < 1) requestAnimationFrame(f); })(t0);
  }
  function paintStats() {
    var s = D.stats;
    if (!s) { $('#stats').innerHTML = '<div class="empty">升级后会有</div>'; return; }
    if (!$('#st-sleep')) {
      $('#stats').innerHTML = [['sleep', '昨晚睡了', 'st-sleep', '小时'], ['work', '干活', 'st-work', '小时'], ['transit', '出门', 'st-out', '趟'], ['errand', '去过', 'st-pl', '个地方']].map(function (x) {
        return '<div class="stat" style="--c:' + kc(x[0]) + '"><div class="k"><i></i>' + x[1] + '</div><div class="v" id="' + x[2] + '">0<small>' + x[3] + '</small></div></div>';
      }).join('');
    }
    countUp($('#st-sleep'), (s.sleepMin || 0) / 60, 1);
    countUp($('#st-work'), (s.workMin || 0) / 60, 1);
    countUp($('#st-out'), s.outTrips || 0, 0);
    countUp($('#st-pl'), (s.places || []).length, 0);
  }
  function paintNotes() {
    var li = [];
    (D.todo || []).forEach(function (t) { li.push('<li>' + esc(t) + '</li>'); });
    (D.unfinished || []).forEach(function (u) { li.push('<li class="u">' + esc(u.title) + '<small>' + esc(u.note || '做到一半放下了') + '</small></li>'); });
    (D.carry || []).forEach(function (c) { if (!(D.plan || []).some(function (p) { return p.t === c; })) li.push('<li class="m">' + esc(c) + '<small>昨天没弄完的</small></li>'); });
    $('#notes').innerHTML = li.join('') || '<li class="none">没有挂着的事，心里挺空的</li>';
  }

  /* ── 她的世界 ── */
  function paintWorld() {
    var here = D.current && D.current.at || '', been = {};
    ((D.stats && D.stats.places) || []).forEach(function (n) { been[n] = 1; });
    (D.segs || []).forEach(function (s) { if (s.at) been[s.at] = 1; });
    var G = [['home', '家', 'home'], ['hood', '楼下', 'pin'], ['town', '过桥进城', 'route'], ['trip', '偶尔远行', 'globe']];
    $('#wgrid').innerHTML = G.map(function (g) {
      var list = (D.places || []).filter(function (p) { return p.kind === g[0]; });
      if (!list.length) return '';
      return '<div class="wg"><h3>' + ic(g[2]) + g[1] + '</h3><div class="pills">' + list.map(function (p) {
        return '<span class="pill' + (p.name === here ? ' here' : been[p.name] ? ' been' : '') + '" title="' + esc(p.note || '') + '">' + esc(p.name) + '</span>';
      }).join('') + '</div></div>';
    }).join('');
    $('#traces').innerHTML = (D.traces || []).map(function (t) { return '<span class="trace">' + ic('spark') + ' ' + esc(t) + '</span>'; }).join('');
  }

  /* ── 状态条 ── */
  function paintTop() {
    var live = $('#live'), stale = D.day !== todayStr() || (D.exportedAt && Date.now() - D.exportedAt > 25 * 60000);
    live.className = 'chip ' + (stale ? 'stale' : 'live');
    live.textContent = stale ? (D.exportedAt ? Math.round((Date.now() - D.exportedAt) / 60000) + ' 分钟前更新' : '数据停在 ' + (D.day || '?')) : '实时';
    $('#wx').innerHTML = D.weather ? ic('cloud') + '<b>' + esc(D.weather) + '</b>' : ic('cloud') + '天气未知';
    document.documentElement.setAttribute('data-rig', rigOf(D.rig));
  }

  function render() {
    D = window.__SCHEDULE_DATA;
    if (!D) return;
    if (!built) build();
    var steps = [paintTop, paintNow, paintRibbon, paintPlan, paintDiary, paintFriends, paintStats, paintNotes, paintWorld, paintSky];
    steps.forEach(function (f) { try { f(); } catch (e) { console.error('[schedule]', f.name, e); } });
    if (firstPaint) loadFriends();
    firstPaint = false;
  }
  function loadData() {
    var s = document.createElement('script');
    s.src = (window.__SCHEDULE_SRC || 'schedule-data.js') + '?t=' + Date.now();
    s.onload = function () { render(); s.remove(); };
    s.onerror = function () { s.remove(); };
    document.body.appendChild(s);
  }

  render();
  setInterval(function () { if (!D) return; paintClock(); }, 5000);
  setInterval(function () { if (!D) return; try { paintNow(); paintRibbon(); paintSky(); paintPlan(); paintTop(); } catch (e) { } }, 30000);
  setInterval(loadData, 60000);
  setInterval(function () { if (D) loadFriends(); }, 120000);
  if (D) paintClock();
  document.addEventListener('visibilitychange', function () { if (!document.hidden && D) { loadData(); paintClock(); } });
})();
