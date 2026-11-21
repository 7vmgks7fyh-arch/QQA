/* 她的一天 · v6「夜色玻璃」（2026-11-12）。
   数据：window.__SCHEDULE_DATA（src/life-world.js v5 导出；cast-pick.js 按 ?char= 选文件）。
   第一次打开播完整进场动画（表盘一段段画出来、指针扫到现在、标题逐字浮现）；
   之后每分钟拉一次数据原地更新，只有新发生的那几段 / 那几件事单独动一下。
   所有钟点按引擎那一天的零点（D.base）换算：引擎跑在 UTC+8，这台机器的系统时钟是东京时间。 */
(function () {
  'use strict';
  var $ = function (s) { return document.querySelector(s); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function pad(n) { return String(n).padStart(2, '0'); }
  function hmH(h) { var m = Math.round((((h % 24) + 24) % 24) * 60); return pad(Math.floor(m / 60) % 24) + ':' + pad(m % 60); }
  function hm(ms) { return D && D.base ? hmH((ms - D.base) / 36e5) : (function (d) { return pad(d.getHours()) + ':' + pad(d.getMinutes()); })(new Date(ms)); }
  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function mins(m) { m = Math.round(m); if (m < 60) return Math.max(0, m) + ' 分钟'; var h = Math.floor(m / 60), r = m % 60; return h + ' 小时' + (r ? ' ' + r + ' 分' : ''); }
  function attr(o) { return esc(JSON.stringify(o)); }
  var KIND = { sleep: '睡觉', wash: '洗漱', meal: '吃饭', work: '干活', chore: '家务', errand: '跑腿', hobby: '爱好', leisure: '消遣', social: '见人', rest: '歇着', transit: '路上' };
  var KORDER = ['sleep', 'work', 'hobby', 'leisure', 'social', 'meal', 'chore', 'errand', 'wash', 'rest', 'transit'];
  function kc(k) { return 'var(--k-' + (KIND[k] ? k : 'rest') + ')'; }
  var RIGS = ['deepseek', 'claude', 'gpt', 'qwen'];
  function rig(r) { return RIGS.indexOf(r) >= 0 ? r : 'deepseek'; }
  function art(r, p) { return '/assets/workspace-characters/' + rig(r) + '/' + p + '.webp'; }
  var I = {
    pin: '<path d="M12 21s7-6.2 7-11.8a7 7 0 0 0-14 0C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.3" r="2.4"/>',
    home: '<path d="M3.5 11L12 4l8.5 7M6 9.5V20h12V9.5"/>', walk: '<path d="M4 12h15M13.5 6l6 6-6 6"/>',
    cloud: '<path d="M7 18.5a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.5 1.6A3.8 3.8 0 0 1 17.5 18.5z"/>'
  };
  function ic(n) { return '<svg class="i" viewBox="0 0 24 24" aria-hidden="true">' + I[n] + '</svg>'; }
  var REDUCED = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var MO = new Date().getMonth();
  var SR = [6.9, 6.6, 6.1, 5.6, 5.1, 4.9, 5, 5.3, 5.6, 6, 6.4, 6.8][MO], SS = [17.2, 17.6, 18, 18.4, 18.7, 19, 19, 18.7, 18.1, 17.5, 17, 16.9][MO];

  var D = null, first = true, built = false, lastTitle = null, lastPose = '', seenSeg = {}, seenEv = {}, friendData = {};
  function nowMs() { return Date.now(); }
  function nowH() { return D && D.base ? (nowMs() - D.base) / 36e5 : 0; }
  function cur() { return D.current || null; }
  function kOf(c) { return c ? (c.kind || (c.tag === 'out' ? 'errand' : 'rest')) : 'rest'; }
  function segsNow() {
    var list = (D.segs || []).slice(), c = cur();
    if (D.schema === 5 && c && c.startedAt) list.push({ from: c.startedAt, to: Math.max(c.startedAt + 6e4, Math.min(nowMs(), D.base + 864e5)), k: kOf(c), t: c.title, at: c.at, transit: !!c.transit, live: 1 });
    return list.filter(function (s) { return s.to > D.base && s.from < D.base + 864e5; });
  }
  function segKey(s) { return s.live ? 'live' : s.from + '|' + s.t; }
  function pose(c) {
    if (!c) return '17-hands-back';
    var k = kOf(c), t = c.title || '';
    if (k === 'sleep') return '38-sleep-cheek';
    if (k === 'transit') return /回家/.test(t) ? '23-walk-left' : '24-walk-right';
    if (D.energy != null && D.energy < 22) return '37-tired-yawn';
    if (/书|读|翻/.test(t)) return '41-hold-book';
    if (/茶|咖啡|奶茶/.test(t)) return '43-tea-cup';
    if (k === 'meal') return '44-tea-tray';
    if (k === 'wash') return '26-stretch';
    if (k === 'work') return /改|校对|核对/.test(t) ? '14-temple-think' : '46-sit-stool';
    if (k === 'social') return /电话/.test(t) ? '16-lean-listen' : '29-laugh-cover';
    if (/手机|视频|番|游戏|唱片|球赛|歌/.test(t)) return '45-hug-cushion';
    if (/发呆|待着|窗边/.test(t)) return '47-sit-side';
    if (k === 'chore') return /晾|浇/.test(t) ? '25-tiptoe' : '50-reach-down';
    if (k === 'errand') return '22-step-forward';
    if (k === 'hobby') return /画|写|字|信|笔记/.test(t) ? '46-sit-stool' : '13-chin-think';
    return '47-sit-side';
  }

  /* ── 骨架 ── */
  function build() {
    $('#app').innerHTML =
      '<header class="top in" style="--d:0" id="top"></header>' +
      '<section class="glass hero in" style="--d:120" aria-label="此刻"><div class="dialbox"><div class="disc"></div><div id="dial"></div>' +
      '<div class="portrait"><img alt=""><img alt=""></div></div><div class="now" id="now"></div></section>' +
      '<section class="glass river in" style="--d:260" aria-label="今天的 24 小时"><div class="ttl"><div><div class="en">24 hours · plan vs. life</div><h2>今天 · 打算和实际</h2></div><small>上面细的是早上的打算，下面亮的是她真正过成的样子</small></div><div id="river"></div><div id="hint"></div></section>' +
      '<div class="cols"><section class="glass card in" style="--d:380" id="plan"></section><section class="glass card in" style="--d:460" id="diarybox"></section><section class="glass card in" style="--d:540" id="friends"></section></div>' +
      '<section class="glass atlas in" style="--d:620" id="atlas"></section><div class="foot">HER · WORLD · 她自己也说不准下一步</div><div class="tip" id="tip" role="tooltip"></div>';
    bindTips();
    document.addEventListener('pointermove', function (ev) {
      var g = ev.target.closest && ev.target.closest('.glass'); if (!g) return;
      var r = g.getBoundingClientRect(); g.style.setProperty('--mx', (ev.clientX - r.left) + 'px'); g.style.setProperty('--my', (ev.clientY - r.top) + 'px');
    });
    built = true;
  }

  /* ── 顶栏 ── */
  function paintTop() {
    var stale = !(nowH() >= 0 && nowH() < 24) || (D.exportedAt && nowMs() - D.exportedAt > 25 * 6e4);
    var live = stale ? (D.exportedAt ? Math.round((nowMs() - D.exportedAt) / 6e4) + ' 分钟前更新' : '数据停在 ' + (D.day || '?')) : 'LIVE';
    $('#top').innerHTML = '<div class="brand"><span class="mark"><b>' + esc(Array.from(D.name || '她')[0]) + '</b></span><div><h1>' + esc(D.name || '她') + ' 的一天</h1><small>' + esc(D.profile || 'her world') + '</small></div></div><span class="sp"></span>' +
      '<span class="pillx' + (stale ? ' stale' : '') + '"><span class="dotlive"></span>' + esc(live) + '</span><span class="pillx">' + ic('cloud') + '<b>' + esc(D.weather || '天气未知') + '</b></span><span class="pillx">' + esc(D.day || '') + ' · ' + esc(D.weekday || '') + '</span>';
    document.title = (D.name || '她') + '的一天';
    document.documentElement.setAttribute('data-rig', rig(D.rig));
  }

  /* ── 表盘 ── */
  var C = 270;
  function pt(h, r) { var a = (h / 24) * Math.PI * 2 - Math.PI / 2; return [C + r * Math.cos(a), C + r * Math.sin(a)]; }
  function arc(h0, h1, r) { if (h1 - h0 >= 23.999) h1 = h0 + 23.999; var a = pt(h0, r), b = pt(h1, r), large = (h1 - h0) > 12 ? 1 : 0; return 'M' + a[0].toFixed(2) + ' ' + a[1].toFixed(2) + ' A' + r + ' ' + r + ' 0 ' + large + ' 1 ' + b[0].toFixed(2) + ' ' + b[1].toFixed(2); }
  function paintDial() {
    var nh = clamp(nowH(), 0, 24), c = cur();
    var s = '<svg class="dial" viewBox="0 0 540 540"><defs>' +
      '<filter id="glow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>' +
      '<linearGradient id="hg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>';
    s += '<g class="spin"><circle cx="270" cy="270" r="262" fill="none" stroke="rgba(255,255,255,.05)" stroke-dasharray="1 9"/></g>';
    for (var m = 0; m < 96; m++) { var h = m / 4, maj = m % 12 === 0, mid = m % 4 === 0, a = pt(h, maj ? 236 : mid ? 240 : 243), b = pt(h, 248); s += '<line class="tick' + (maj ? ' major' : '') + '" x1="' + a[0].toFixed(1) + '" y1="' + a[1].toFixed(1) + '" x2="' + b[0].toFixed(1) + '" y2="' + b[1].toFixed(1) + '" stroke-width="' + (maj ? 2 : 1) + '"/>'; }
    [0, 3, 6, 9, 12, 15, 18, 21].forEach(function (h) { var p = pt(h, 222); s += '<text x="' + p[0].toFixed(1) + '" y="' + p[1].toFixed(1) + '" class="' + (h % 6 === 0 ? 'major' : '') + '">' + pad(h) + '</text>'; });
    s += '<path d="' + arc(SS, 24, 252) + '" stroke="#6b72ff" stroke-opacity=".35" stroke-width="2" fill="none"/><path d="' + arc(0, SR, 252) + '" stroke="#6b72ff" stroke-opacity=".35" stroke-width="2" fill="none"/>';
    s += '<path d="' + arc(SR, SS, 252) + '" stroke="#ffbe5c" stroke-opacity=".35" stroke-width="2" fill="none"/>';
    (D.plan || []).filter(function (p) { return p.from != null && p.from < 24 && p.k !== 'transit'; }).forEach(function (p, i) {
      var a = Math.max(0, p.from), b = Math.min(24, Math.max(p.to || a + .2, a + .15));
      s += '<path class="arc" pathLength="1" style="--i:' + i + '" d="' + arc(a + .02, b - .02, 200) + '" stroke="' + kc(p.k) + '" stroke-width="4" stroke-opacity="' + (p.status === 'moved' || p.status === 'skipped' ? .3 : .7) + '" data-tip="' + attr({ t: p.t, a: hmH(p.from), b: hmH(p.to || p.from + .25), at: p.at, k: p.k, plan: planStatus(p).t }) + '"/>';
    });
    var segs = segsNow();
    s += '<circle cx="270" cy="270" r="176" fill="none" stroke="rgba(255,255,255,.04)" stroke-width="26"/>';
    s += '<g class="glow">' + segs.map(function (g, i) {
      var a = clamp((g.from - D.base) / 36e5, 0, 24), b = clamp((g.to - D.base) / 36e5, 0, 24); if (b - a < .01) return '';
      var key = segKey(g), isNew = !first && !seenSeg[key] && !g.live; seenSeg[key] = 1;
      var tr = g.k === 'transit' || g.transit;
      return '<path class="arc' + (isNew ? ' new' : '') + '" pathLength="1" style="--i:' + i + '" d="' + arc(a, Math.max(a + .01, b - .015), 176) + '" stroke="' + kc(g.k) + '" stroke-width="' + (tr ? 6 : 22) + '"' + (tr ? ' stroke-dasharray="2 3"' : '') +
        ' data-tip="' + attr({ t: g.t, a: hm(g.from), b: g.live ? '现在' : hm(g.to), m: Math.round((g.to - g.from) / 6e4), at: g.at, k: g.k }) + '"/>';
    }).join('') + '</g>';
    var cv = (D.curve || []).filter(function (p) { return p[0] >= 0 && p[0] <= 24; });
    if (cv.length > 1) {
      var d = ''; cv.forEach(function (p, i) { var q = pt(p[0], 128 + clamp(p[1], 0, 100) * .28); d += (i ? ' L' : 'M') + q[0].toFixed(1) + ' ' + q[1].toFixed(1); });
      s += '<path d="' + d + '" fill="none" stroke="#3dff9a" stroke-width="1.6" stroke-opacity=".8" filter="url(#glow)" class="arc" pathLength="1" style="--i:12;pointer-events:none"/>';
    }
    if (nh > 0 && nh < 24) {
      var tail = ''; for (var j = 0; j < 14; j++) { var h0 = nh - (j + 1) * .12, h1 = nh - j * .12; if (h1 <= 0) break; tail += '<path d="' + arc(Math.max(0, h0), h1, 176) + '" stroke="#fff" stroke-opacity="' + (.32 * (1 - j / 14)).toFixed(3) + '" stroke-width="26" fill="none" style="pointer-events:none"/>'; }
      s += '<g>' + tail + '</g>';
    }
    var ang = first ? 0 : nh / 24 * 360;
    s += '<g class="hand" id="hand" style="transform:rotate(' + ang.toFixed(2) + 'deg)"><line x1="270" y1="270" x2="270" y2="18" stroke="url(#hg)" stroke-width="2"/><circle cx="270" cy="22" r="6" fill="#fff" filter="url(#glow)"/><circle cx="270" cy="94" r="4" fill="var(--her)"/></g>';
    $('#dial').innerHTML = s + '</svg>';
    if (first) requestAnimationFrame(function () { requestAnimationFrame(function () { var hd = $('#hand'); if (hd) hd.style.transform = 'rotate(' + (nh / 24 * 360).toFixed(2) + 'deg)'; }); });
    // 立绘：换姿势时交叉淡入
    var src = art(D.rig, pose(c));
    if (src !== lastPose) {
      lastPose = src;
      var imgs = document.querySelectorAll('.portrait img'), on = imgs[0].classList.contains('on') ? 0 : 1, nx = imgs[1 - on];
      nx.onload = function () { imgs[on].classList.remove('on'); nx.classList.add('on'); };
      nx.onerror = function () { if (!/01-wave/.test(nx.src)) nx.src = art(D.rig, '01-wave'); };
      nx.src = src;
    }
  }

  /* ── 此刻 ── */
  function paintNow() {
    var c = cur(), k = kOf(c), t = c ? c.title : '什么也没在做';
    var fresh = !first && t !== lastTitle; lastTitle = t;
    var chars = Array.from(t).map(function (ch, j) { return '<span style="--j:' + j + '">' + esc(ch) + '</span>'; }).join('');
    var end = c && (c.endsAt || c.startedAt + (c.durationMin || 30) * 6e4), el = c ? (nowMs() - c.startedAt) / 6e4 : 0, tot = c ? Math.max(1, (end - c.startedAt) / 6e4) : 1;
    var e = clamp(D.energy == null ? 0 : D.energy, 0, 100), gc = e >= 60 ? '#3dff9a' : e >= 30 ? '#ffd166' : '#ff5f87', gr = 19, gC = 2 * Math.PI * gr;
    var st = D.stats || {}, nx = D.next;
    var oldBar = $('#bar'), oldW = oldBar ? oldBar.style.width : '0%';
    $('#now').innerHTML =
      '<div class="eyebrow"><span class="tag" style="--c:' + kc(k) + '"><i></i>' + (c ? (c.transit ? '在路上' : '正在' + (KIND[k] || '')) : '空着') + '</span>' +
      '<span class="place">' + ic(c && c.transit ? 'walk' : c && c.tag === 'out' ? 'pin' : 'home') + esc(c && c.transit ? '→ ' + (c.transit.dest || '') : (c && c.at) || '家') + '</span>' + (c && c.mood ? '<span class="place">心情 · ' + esc(c.mood) + '</span>' : '') + '</div>' +
      '<div class="big' + (fresh ? ' fresh' : '') + '">' + chars + '</div>' + (c && c.sensory ? '<div class="sense">' + esc(c.sensory) + '</div>' : '') +
      (c && c.startedAt ? '<div><div class="bar"><i id="bar" style="width:' + oldW + '"></i></div><div class="barl"><span>从 <b>' + hm(c.startedAt) + '</b> 开始 · 已经 ' + mins(el) + '</span><span>' +
        (k === 'sleep' ? '大概 <b>' + hm(end) + '</b> 醒' : el > tot ? '比预想的久了' : '预计 <b>' + hm(end) + '</b> 结束') + '</span></div></div>' : '') +
      '<div class="kpis"><div class="kpi clock"><div class="k">Now<em>此刻</em></div><div class="v" id="clk">' + hm(nowMs()) + '</div><div class="s">' + (nx ? '下一件 · ' + hmH(nx.from) + ' ' + esc(nx.t) + (nx.with ? '（和' + esc(nx.with.join('、')) + '）' : '') : '今天没别的安排了') + '</div></div>' +
      '<div class="kpi"><div class="k">Energy<em>精力</em></div><div class="v" style="color:' + gc + '">' + Math.round(e) + '<small>%</small></div><svg class="gauge" viewBox="0 0 46 46"><circle cx="23" cy="23" r="' + gr + '" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="4"/><circle cx="23" cy="23" r="' + gr + '" fill="none" stroke="' + gc + '" stroke-width="4" stroke-linecap="round" stroke-dasharray="' + (gC * e / 100).toFixed(1) + ' ' + gC.toFixed(1) + '" transform="rotate(-90 23 23)" style="filter:drop-shadow(0 0 5px ' + gc + ')"/></svg><div class="s">' + (e >= 60 ? '精神不错' : e >= 30 ? '有点累了' : '快撑不住了') + '</div></div>' +
      '<div class="kpi"><div class="k">Worked<em>干活</em></div><div class="v">' + ((st.workMin || 0) / 60).toFixed(1) + '<small>h</small></div><div class="s">出门 ' + (st.outTrips || 0) + ' 趟 · 睡了 ' + ((st.sleepMin || 0) / 60).toFixed(1) + 'h</div></div></div>' +
      (D.thought ? '<div class="thought"><div><small>FIRST THOUGHT · 醒来时的第一句</small><p>' + esc(D.thought) + '</p></div></div>' : '');
    var w = c && c.startedAt ? clamp(el / tot * 100, 3, 100).toFixed(1) + '%' : '0%';
    setTimeout(function () { var b = $('#bar'); if (b) b.style.width = w; }, 50);
  }

  /* ── 时间河 ── */
  var seenRiver = {};
  function paintRiver() {
    var P = function (h) { return clamp(h / 24 * 100, 0, 100); }, nh = nowH(), segs = segsNow();
    var hours = ''; for (var h = 0; h <= 24; h += 3) hours += '<i style="left:' + P(h) + '%"></i><b style="left:' + P(h) + '%">' + pad(h) + ':00</b>';
    var act = segs.map(function (g, i) {
      var a = (g.from - D.base) / 36e5, b = (g.to - D.base) / 36e5, w = P(b) - P(a), key = segKey(g), isNew = !first && !seenRiver[key] && !g.live; seenRiver[key] = 1;
      var tr = g.transit || g.k === 'transit';
      return '<div class="seg' + (tr ? ' tr' : '') + (isNew ? ' new' : '') + '" style="--c:' + kc(g.k) + ';--i:' + i + ';left:' + P(a) + '%;width:' + w + '%" data-tip="' + attr({ t: g.t, a: hm(g.from), b: g.live ? '现在' : hm(g.to), m: Math.round((g.to - g.from) / 6e4), at: g.at, k: g.k }) + '">' + (w > 5 && !tr ? '<span>' + esc(g.t) + '</span>' : '') + '</div>';
    }).join('');
    var plan = (D.plan || []).filter(function (p) { return p.from != null && p.from < 24 && p.k !== 'transit'; }).map(function (p) {
      var a = Math.max(0, p.from), b = Math.min(24, Math.max(p.to || a + .2, a + .1));
      return '<div class="pseg ' + esc(p.status) + '" style="--c:' + kc(p.k) + ';left:' + P(a) + '%;width:' + (P(b) - P(a)) + '%" data-tip="' + attr({ t: p.t, a: hmH(p.from), b: hmH(p.to || p.from + .25), at: p.at, k: p.k, plan: planStatus(p).t }) + '"></div>';
    }).join('');
    var tot = {}; segs.forEach(function (g) { tot[g.k] = (tot[g.k] || 0) + (g.to - g.from) / 6e4; });
    var leg = KORDER.filter(function (x) { return tot[x] > 0; }).map(function (x) { return '<span style="--c:' + kc(x) + '"><i></i>' + KIND[x] + '<em>' + (tot[x] >= 60 ? (tot[x] / 60).toFixed(1) + 'h' : Math.round(tot[x]) + 'm') + '</em></span>'; }).join('');
    var inDay = nh >= 0 && nh < 24;
    $('#river').innerHTML = '<div class="rv"><div class="hours">' + hours + '</div><div class="lane p"><span class="l">PLAN</span>' + plan + '</div><div class="lane"><span class="l">LIVE</span>' + act + '</div>' +
      (inDay ? '<div class="fut" style="left:' + P(nh) + '%"></div><div class="beam" style="left:' + P(nh) + '%"><b>' + hm(nowMs()) + '</b></div>' : '') + '</div><div class="legend">' + leg + '</div>';
    $('#hint').innerHTML = D.schema === 5 ? '' : '<div class="hint">这份数据还是旧版日程引擎写的：重启一次 QQ Agent 之后，这里会显示完整的一天（打算、实际、精力）。</div>';
  }

  /* ── 今天的打算 ── */
  function planStatus(p) {
    var nh = nowH();
    if (p.status === 'done') return { t: p.aTo ? hm(p.aTo) + ' ✓' : '✓', c: '' };
    if (p.status === 'doing') return { t: '正在做', c: 'on' };
    if (p.status === 'partial') return { t: '做了一半', c: 'mv' };
    if (p.status === 'moved') return { t: p.note || '挪到明天', c: 'mv' };
    if (p.status === 'skipped') return { t: p.note || '没做', c: 'mv' };
    if (p.tentative) return { t: '等回复', c: '' };
    if (p.from == null) return { t: '有空再说', c: '' };
    if (p.from <= nh) return { t: '该做了', c: '' };
    var left = (p.from - nh) * 60;
    return { t: left < 90 ? Math.round(left) + ' 分钟后' : '', c: '' };
  }
  function paintPlan() {
    var ps = (D.plan || []).filter(function (p) { return p.k !== 'transit' && !(p.from != null && p.from >= 24); });
    var ag = ps.filter(function (p) { return p.src !== 'routine' && !p.auto; }), done = ag.filter(function (p) { return p.status === 'done'; }).length;
    var rows = ps.map(function (p) {
      var rt = p.src === 'routine', s = planStatus(p);
      return '<div class="pi ' + esc(p.status) + (rt ? ' rt' : '') + '" style="--c:' + kc(p.k) + '"><span class="t">' + (p.from != null ? hmH(p.from) : '—') + '</span><span class="ck"></span>' +
        '<span style="min-width:0"><b title="' + esc(p.t) + '">' + esc(p.t) + '</b>' + (rt ? '' : '<small>' + (p.with ? '和' + esc(p.with.join('、')) + ' · ' : '') + esc(p.at || '') + (p.auto ? ' · 临时起意' : '') + '</small>') + '</span>' +
        ((rt && p.status !== 'doing') || !s.t ? '<span></span>' : '<span class="st ' + s.c + '">' + esc(s.t) + '</span>') + '</div>';
    }).join('');
    var r = 15.5, cc = 2 * Math.PI * r, pc = ag.length ? done / ag.length : 0;
    var ring = '<svg class="ring" viewBox="0 0 38 38"><circle cx="19" cy="19" r="' + r + '" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="3"/><circle cx="19" cy="19" r="' + r + '" fill="none" stroke="var(--her)" stroke-width="3" stroke-linecap="round" stroke-dasharray="' + (cc * pc).toFixed(1) + ' ' + cc.toFixed(1) + '" transform="rotate(-90 19 19)" style="filter:drop-shadow(0 0 4px var(--her))"/><text x="19" y="19" text-anchor="middle" dominant-baseline="central" fill="#fff" style="font:600 10px var(--num)">' + done + '/' + ag.length + '</text></svg>';
    $('#plan').innerHTML = '<div class="ttl"><div><div class="en">Today\'s plan</div><h2>今天的打算</h2></div>' + ring + '</div><div class="pl">' + (rows || '<div class="empty">还没有今天的打算</div>') + '</div>';
  }

  /* ── 走过的路 ── */
  var EV = { wake: 'var(--k-meal)', sleep: 'var(--k-sleep)', work: 'var(--k-work)', meal: 'var(--k-meal)', routine: 'var(--k-wash)', start: 'var(--her)', done: '#3dff9a', delay: '#ffd166', skip: '#ffd166', interrupt: 'var(--k-work)', ambient: '#7a8bb0', social: 'var(--k-social)', move: 'var(--k-transit)', resume: 'var(--her)', idle: '#5d6b8c', half: '#ffd166', drop: '#5d6b8c' };
  var MINOR = { ambient: 1, move: 1, idle: 1, routine: 1, drop: 1 };
  function paintDiary() {
    var old = $('#diary'), near = !old || old.scrollHeight - old.scrollTop - old.clientHeight < 80;
    var fm = {}; (D.friends || []).forEach(function (f) { fm[f.name] = f; });
    var html = '', part = '', evs = D.events || [], fresh = 0;
    evs.forEach(function (e, i) {
      var h = +String(e.at).slice(0, 2), p = h < 5 ? 'NIGHT · 凌晨' : h < 11 ? 'MORNING · 上午' : h < 13 ? 'NOON · 中午' : h < 17 ? 'AFTERNOON · 下午' : h < 19 ? 'DUSK · 傍晚' : 'EVENING · 晚上';
      if (p !== part) { html += '<div class="part">' + p + '</div>'; part = p; }
      var key = (e.ts || e.at) + '|' + e.text, isNew = !first && !seenEv[key]; seenEv[key] = 1; if (isNew) fresh++;
      var face = e.who && fm[e.who] ? '<span class="face" style="--img:url(\'' + art(fm[e.who].rig, '01-wave') + '\')"></span>' : '';
      html += '<div class="ev' + (MINOR[e.type] ? ' mi' : '') + (isNew ? ' new' : '') + (i === evs.length - 1 ? ' last' : '') + '" style="--c:' + (EV[e.type] || '#7a8bb0') + '"><span class="t">' + esc(e.at) + '</span><span class="n"></span><span class="x">' + face + esc(e.text) + '</span></div>';
    });
    var top = old ? old.scrollTop : 0;
    $('#diarybox').innerHTML = '<div class="ttl"><div><div class="en">Footprints</div><h2>走过的路</h2></div><small>' + (evs.length ? evs.length + ' 件小事' : '') + '</small></div><div class="diary" id="diary">' + (html || '<div class="empty">这一天才刚开始，什么都还没发生</div>') + '</div>';
    var dy = $('#diary');
    if (first || (near && fresh)) dy.scrollTo({ top: dy.scrollHeight, behavior: first || REDUCED ? 'auto' : 'smooth' });
    else dy.scrollTop = near ? dy.scrollHeight : top;
  }

  /* ── 朋友们此刻 ── */
  function paintFriends() {
    var fr = D.friends || [];
    var html = fr.map(function (f) {
      var d = friendData[f.char], c = d && d.base && nowMs() - d.base < 864e5 && nowMs() >= d.base ? d.current : null;
      var k = kOf(c), p = c && c.startedAt && c.endsAt ? clamp((nowMs() - c.startedAt) / (c.endsAt - c.startedAt) * 100, 4, 100) : 0;
      var doing = c ? (c.transit ? '在路上 · ' + c.title : (k === 'sleep' ? '睡着了' : c.title) + (c.at && k !== 'sleep' ? ' · ' + c.at : '')) : (d ? '没在忙什么' : '');
      var dt = (D.plan || []).filter(function (x) { return x.with && x.with.indexOf(f.name) >= 0 && (x.status === 'pending' || x.status === 'doing'); })[0];
      return '<div class="fr' + (k === 'sleep' ? ' zz' : '') + '" style="--c:' + (c ? kc(k) : 'var(--dim)') + ';--p:' + p.toFixed(0) + '"><span class="av"><i style="--img:url(\'' + art(f.rig, '01-wave') + '\')"></i></span>' +
        '<div style="min-width:0"><div class="nm">' + esc(f.name) + '<small>' + (c && c.startedAt ? mins((nowMs() - c.startedAt) / 6e4) : '') + '</small></div>' +
        '<div class="dn" title="' + esc(f.note || '') + '">' + esc(doing || f.note || '') + '</div>' + (dt ? '<span class="date">' + (dt.status === 'doing' ? '正在一起' : '约了 ' + hmH(dt.from)) + '</span>' : '') + '</div></div>';
    }).join('');
    var notes = (D.todo || []).map(function (t) { return t; }).concat((D.unfinished || []).map(function (u) { return u.title + '（没做完）'; }))
      .concat((D.carry || []).filter(function (c) { return !(D.plan || []).some(function (p) { return p.t === c; }); }).map(function (c) { return c + '（昨天挪过来的）'; }));
    $('#friends').innerHTML = '<div class="ttl"><div><div class="en">Friends now</div><h2>朋友们此刻</h2></div></div>' + (html || '<div class="empty">还没有</div>') +
      '<ul class="notes">' + (notes.length ? notes.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') : '<li style="color:var(--dim)">心里没挂着什么事</li>') + '</ul>';
  }
  function loadFriends() {
    (D.friends || []).forEach(function (f) {
      if (!/^[a-z0-9_-]{1,32}$/.test(f.char || '')) return;
      fetch((f.char === 'xiaojingyu' ? 'schedule-data.js' : 'cast-data/schedule-' + f.char + '.js') + '?t=' + Date.now(), { cache: 'no-store' })
        .then(function (r) { return r.ok ? r.text() : ''; })
        .then(function (t) { var m = String(t).match(/^\s*window\.__SCHEDULE_DATA\s*=\s*([\s\S]*?);?\s*$/); if (!m) return; friendData[f.char] = JSON.parse(m[1]); paintFriends(); })
        .catch(function () { });
    });
  }

  /* ── 星图：今天走过的路线 ── */
  function paintAtlas() {
    var W = 1260, H = 520, cx = 630, cy = 258, groups = { hood: [180, 92], town: [380, 160], trip: [580, 232] }, pos = {}, nodes = '';
    var ps = D.places || [], home = ps.filter(function (p) { return p.kind === 'home'; }), c = cur(), homeName = home[0] ? home[0].name : '家';
    home.forEach(function (p) { pos[p.name] = [cx, cy]; }); pos['家'] = [cx, cy];
    ['hood', 'town', 'trip'].forEach(function (g, gi) {
      var list = ps.filter(function (p) { return p.kind === g; }), rx = groups[g][0], ry = groups[g][1];
      nodes += '<ellipse class="orbit" cx="' + cx + '" cy="' + cy + '" rx="' + rx + '" ry="' + ry + '"/><text class="ring-l" x="' + (cx + rx - 6) + '" y="' + (cy - 6) + '" text-anchor="end">' + ['HOOD · 楼下', 'TOWN · 进城', 'TRIPS · 远行'][gi] + '</text>';
      list.forEach(function (p, i) { var a = (i / list.length) * Math.PI * 2 + gi * .7 + .35 - Math.PI / 2; pos[p.name] = [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]; });
    });
    var path = [], last = '';
    (D.segs || []).concat(c ? [{ at: c.at, out: c.tag === 'out', k: kOf(c), transit: !!c.transit }] : []).forEach(function (s) {
      if (s.transit || s.k === 'transit') return; var n = s.out ? s.at : homeName; if (n && pos[n] && n !== last) { path.push(n); last = n; }
    });
    var been = {}; path.forEach(function (n) { been[n] = 1; });
    var d = ''; path.forEach(function (n, i) {
      var p = pos[n]; if (!i) { d = 'M' + p[0].toFixed(1) + ' ' + p[1].toFixed(1); return; }
      var q = pos[path[i - 1]], mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2, dx = p[0] - q[0], dy = p[1] - q[1], L = Math.hypot(dx, dy) || 1, bend = Math.min(80, L * .25) * (i % 2 ? 1 : -1);
      d += ' Q' + (mx - dy / L * bend).toFixed(1) + ' ' + (my + dx / L * bend).toFixed(1) + ' ' + p[0].toFixed(1) + ' ' + p[1].toFixed(1);
    });
    var here = c && c.tag === 'out' && !c.transit ? c.at : (c && c.transit ? '' : homeName);
    ps.filter(function (p) { return p.kind !== 'home'; }).forEach(function (p) {
      var q = pos[p.name]; if (!q) return; var cls = 'node' + (been[p.name] ? ' been' : '') + (p.name === here ? ' here' : '');
      nodes += '<g class="' + cls + '" data-tip="' + attr({ t: p.name, note: p.note || '', been: !!been[p.name] }) + '">' + (p.name === here ? '<circle class="halo" cx="' + q[0].toFixed(1) + '" cy="' + q[1].toFixed(1) + '" r="6"/>' : '') +
        '<circle class="c" cx="' + q[0].toFixed(1) + '" cy="' + q[1].toFixed(1) + '" r="' + (been[p.name] ? 6 : 4) + '"/><text x="' + q[0].toFixed(1) + '" y="' + (q[1] + 20).toFixed(1) + '">' + esc(p.name) + '</text></g>';
    });
    var atHome = here === homeName;
    var homeNode = '<g class="node home' + (atHome ? ' here' : '') + '" data-tip="' + attr({ t: '家', note: home.map(function (p) { return p.name; }).join('、') }) + '">' + (atHome ? '<circle class="halo" cx="' + cx + '" cy="' + cy + '" r="14"/>' : '') + '<circle class="c" cx="' + cx + '" cy="' + cy + '" r="14"/><text x="' + cx + '" y="' + (cy + 36) + '" style="fill:#fff;font-weight:700">家</text></g>';
    $('#atlas').innerHTML = '<div class="ttl"><div><div class="en">Her world · today\'s route</div><h2>她的世界</h2></div><small>发光的是今天去过的地方，流动的线是她今天走的路</small></div><div class="map"><svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="xMidYMid meet"><defs>' +
      '<filter id="glow2" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>' +
      '<linearGradient id="rg" x1="0" x2="1"><stop offset="0" stop-color="var(--her2)"/><stop offset="1" stop-color="var(--her)"/></linearGradient></defs>' +
      nodes + (d && path.length > 1 ? '<path class="route-base" d="' + d + '"/><path class="route" d="' + d + '"/>' : '') + homeNode + '</svg></div>';
  }

  /* ── 悬停提示 ── */
  function bindTips() {
    var tip = $('#tip');
    document.addEventListener('mousemove', function (e) {
      var el = e.target.closest && e.target.closest('[data-tip]');
      if (!el) { tip.classList.remove('on'); return; }
      var d; try { d = JSON.parse(el.getAttribute('data-tip')); } catch (x) { return; }
      tip.style.setProperty('--c', d.k ? kc(d.k) : 'var(--her)');
      tip.innerHTML = '<b>' + (d.k ? '<i></i>' : '') + esc(d.t) + '</b>' +
        (d.a ? '<small>' + esc(d.a) + ' – ' + esc(d.b) + (d.m != null ? ' · ' + mins(d.m) : '') + '</small>' : '') +
        (d.at ? '<div style="color:var(--ink2);margin-top:3px">' + esc(d.at) + '</div>' : '') +
        (d.note ? '<div style="color:var(--ink2);margin-top:3px">' + esc(d.note) + '</div>' : '') +
        (d.plan ? '<div style="color:var(--dim);margin-top:3px">打算 · ' + esc(d.plan) + '</div>' : '') +
        (d.been ? '<div style="color:var(--her);margin-top:3px">今天去过</div>' : '');
      tip.classList.add('on');
      var x = e.clientX + 16, y = e.clientY + 18, r = tip.getBoundingClientRect();
      if (x + r.width > innerWidth - 8) x = e.clientX - r.width - 16;
      if (y + r.height > innerHeight - 8) y = e.clientY - r.height - 14;
      tip.style.left = x + 'px'; tip.style.top = y + 'px';
    });
  }

  function render() {
    D = window.__SCHEDULE_DATA;
    if (!D) return;
    if (!built) build();
    [paintTop, paintDial, paintNow, paintRiver, paintPlan, paintDiary, paintFriends, paintAtlas].forEach(function (f) { try { f(); } catch (e) { console.error('[schedule]', f.name, e); } });
    if (first) {
      first = false; loadFriends();
      setTimeout(function () { document.body.classList.add('ready'); }, 3500);
    }
  }
  function loadData() {
    var s = document.createElement('script');
    s.src = (window.__SCHEDULE_SRC || 'schedule-data.js') + '?t=' + Date.now();
    s.onload = function () { s.remove(); if (!first) render(); };
    s.onerror = function () { s.remove(); };
    document.body.appendChild(s);
  }

  render();
  // 时钟 5 秒一跳；表盘指针、进度、「现在」光束每分钟跟着数据一起刷新
  setInterval(function () { var k = $('#clk'); if (k && D) k.textContent = hm(nowMs()); }, 5000);
  setInterval(loadData, 60000);
  setInterval(function () { if (D) loadFriends(); }, 120000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden && D && !first) loadData(); });
})();
