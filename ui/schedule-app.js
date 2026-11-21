// 日程表渲染（整洁版）：少即是多。
// 数据由 her-world 心跳变化时重写 schedule-data.js；时钟 30 秒走，数据 60 秒拉。
(function () {
  'use strict';

  var WD = '日一二三四五六';
  var TYPE_NAME = { start: '开始', done: '完成', half: '半途放下', interrupt: '被打断', ambient: '偶然', idle: '发呆', resume: '又想起' };

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function hm(d) {
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  var ERRS = [];
  function guard(name, fn) {
    try { fn(); } catch (e) { ERRS.push(name + '：' + (e && e.message ? e.message : e)); }
  }

  function paintErrors() {
    var box = document.getElementById('err');
    if (box && ERRS.length) box.textContent = '⚠ 部分渲染失败：' + ERRS.join(' ｜ ');
  }

  function render() {
    var d = window.__SCHEDULE_DATA;
    ERRS = [];
    if (!d) { ERRS.push('数据还没加载（schedule-data.js）'); paintErrors(); return; }
    var now = new Date();
    var wd = '周' + WD[now.getDay()];
    document.getElementById('clock').textContent =
      String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
    document.getElementById('now-date').innerHTML =
      '<b>' + esc(d.day) + '</b> ' + esc(d.weekday || wd) +
      (d.weather ? '<small>· ' + esc(d.weather) + '</small>' : '');

    var cur = d.current || null;
    var uf = d.unfinished || [];

    // ── 此刻 ──
    if (cur) {
      var mins = cur.startedAt ? Math.max(0, Math.round((Date.now() - cur.startedAt) / 60000)) : 0;
      var pct = Math.max(4, Math.min(100, Math.round(mins / Math.max(1, cur.durationMin || 45) * 100)));
      document.getElementById('now-where').textContent =
        (cur.at ? '在「' + cur.at + '」' : '在家') + ' · 开始 ' + (cur.startedAt ? hm(new Date(cur.startedAt)) : '') + ' · 做了约 ' + mins + ' 分钟';
      document.getElementById('now-title').textContent = cur.title;
      document.getElementById('now-sense').textContent = cur.sensory ? '——' + cur.sensory : '';
      document.getElementById('now-bar').style.width = pct + '%';
    } else {
      document.getElementById('now-where').textContent = '在家 · 没在手头的事里';
      document.getElementById('now-title').textContent =
        uf.length ? '手边摆着「' + uf[uf.length - 1].title + '」' : '就是待着';
      document.getElementById('now-sense').textContent = '——她也不知道接下来会做什么';
      document.getElementById('now-bar').style.width = '0%';
    }

    // ── 挂念（hero 右栏）──
    var todo = document.getElementById('todo');
    todo.innerHTML = '';
    (d.todo || []).forEach(function (t) {
      var li = document.createElement('li');
      li.textContent = t;
      todo.appendChild(li);
    });
    if (!(d.todo || []).length) todo.innerHTML = '<li class="empty">没有挂着的</li>';

    // ── 走过的路（时间线：所有事件）──
    var flow = document.getElementById('flow');
    flow.innerHTML = '';
    var events = d.events || [];
    if (!events.length) {
      flow.innerHTML = '<div class="empty">这一天才刚开始，什么都还没发生</div>';
    } else {
      events.forEach(function (e) {
        var div = document.createElement('div');
        var isInt = e.type === 'interrupt';
        div.className = 'row' + (isInt ? ' int' : '');
        div.innerHTML =
          '<div class="t"><b>' + esc(e.at) + '</b>' + esc(TYPE_NAME[e.type] || '') + '</div>' +
          '<div class="x">' + esc(e.text) + '</div>';
        flow.appendChild(div);
      });
    }

    // ── 没做完的 ──
    var ufBox = document.getElementById('unfinished');
    ufBox.innerHTML = '';
    (d.unfinished || []).forEach(function (u) {
      var li = document.createElement('li');
      li.innerHTML = esc(u.title) + '<small>' + esc(u.note || '做到一半放下了') + '</small>';
      ufBox.appendChild(li);
    });
    if (!(d.unfinished || []).length) ufBox.innerHTML = '<div class="empty">没有——都做完了，或者忘了</div>';

    // ── 朋友 ──
    var fr = document.getElementById('friends');
    fr.innerHTML = '';
    (d.friends || []).forEach(function (f) {
      var div = document.createElement('div');
      div.className = 'fr';
      div.innerHTML = '<span class="nm">' + esc(f.name) + '</span>' +
        (f.place ? '<span class="pl">' + esc(f.place) + '</span>' : '') +
        '<span class="nt">' + esc(f.note) + '</span>';
      fr.appendChild(div);
    });
    if (!(d.friends || []).length) fr.innerHTML = '<div class="empty">还没有</div>';
    paintErrors();

    // ── 她的世界（地点药丸：hover 看细节）──
    var world = document.getElementById('world');
    world.innerHTML = '';
    var here = cur && cur.at ? cur.at : '她的房间';
    var groups = [['home', '家'], ['hood', '楼下'], ['town', '街区'], ['trip', '偶尔远行']];
    groups.forEach(function (g) {
      var list = (d.places || []).filter(function (p0) { return p0.kind === g[0]; });
      if (!list.length) return;
      var gdiv = document.createElement('div');
      gdiv.className = 'wg';
      var html = '<div class="wk">' + esc(g[1]) + '</div><div class="pills">';
      list.forEach(function (p0) {
        html += '<span class="pill' + (here === p0.name ? ' here' : '') + '" title="' +
          esc(p0.note || '') + '">' + esc(p0.name) + '</span>';
      });
      html += '</div>';
      gdiv.innerHTML = html;
      world.appendChild(gdiv);
    });
    var trcs = (d.traces || []);
    if (trcs.length) {
      var td = document.createElement('div');
      td.className = 'wg';
      td.innerHTML = '<div class="wk">她留下的痕迹</div><div class="pills">' +
        trcs.map(function (t) { return '<span class="pill" title="她生活过的证据">' + esc(t) + '</span>'; }).join('') + '</div>';
      world.appendChild(td);
    }
  }

  // 时钟
  function tickClock() {
    var d = new Date();
    document.getElementById('clock').textContent =
      String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }
  tickClock();
  setInterval(tickClock, 30000);

  render();
  loadData();
  setInterval(loadData, 60000);

  function loadData() {
    var s = document.createElement('script');
    s.src = (window.__SCHEDULE_SRC || 'schedule-data.js') + '?t=' + Date.now();
    s.onload = render;
    s.onerror = render;
    document.body.appendChild(s);
  }
})();
