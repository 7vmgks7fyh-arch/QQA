// 小屋 + 街区：2.5D 等距的她的世界。
// 场景：home（她家，house-data.js）、每家店的室内（places-data.js）、街区地图（world-data.js）。
// 画法在 house-art.js / house-props.js / world-art.js；她此刻在干嘛来自 her-world 导出的 schedule-data.js（60 秒拉一次）；
// QQ 聊天走 /api/events。街区和店铺使用写实 3D；家中及兼容模式保留 SVG。
(function () {
  'use strict';

  var HOME = window.__HOUSE, PLACES = window.__PLACES || {}, WD = window.__WORLD;
  var A = window.__HouseArt, WA = window.__WorldArt;
  var P = A.P, el = A.el, poly = A.poly;
  var TW = A.TW, TH = A.TH;
  var HER_H = 104;                      // 她的立绘显示高度（室内）
  var WORLD_K = 0.72;                   // 街上她缩到多大
  var WALK_IN = 2.4, WALK_OUT = 3.4;    // 室内/街上走路速度（格/秒）
  // 看的是哪位角色的家（?char=，见 cast-pick.js）：立绘、家具摆放各用各的；街上散步的换成另外几位
  var MY_RIG = ['deepseek', 'claude', 'gpt', 'qwen'].indexOf((window.__SCHEDULE_DATA || {}).rig) >= 0 ? window.__SCHEDULE_DATA.rig : 'deepseek';
  // 家具摆放按人分开存；-big：2026-10-31 户型放大以后，旧的摆放坐标对不上了，换一套新的键
  var CAST_KEY = (window.__CAST_CHAR ? '-' + window.__CAST_CHAR : '') + '-big';
  var POSE_DIR = 'assets/workspace-characters/' + MY_RIG + '/';
  // 每个人自己的动作（2026-10-31）：走路的节奏、站着时的呼吸和晃动、闲着会换的小动作、坐下时上半身的姿势。
  //   walk：speed 速度倍数 / bob 每步上下起伏（像素）/ stride 一步多长（格）/ lean 前倾角度 / sway 左右摆 / hop 蹦跳感
  //   idle / sit：breath 呼吸幅度 / sway 摇摆角度 / period 一个来回几秒 / bounce 原地轻轻颠
  //   idles：站着闲下来时会轮流换的姿势；swap：通用姿势换成她自己的版本（比如抱靠垫 → Claude 端茶杯）
  var MOTIONS = {
    deepseek: { walk: { speed: 1, bob: 3.4, stride: 0.5, lean: 2.5, sway: 2.2, hop: 0 }, idle: { breath: 0.014, sway: 0.9, period: 4.2, bounce: 0 }, sit: { breath: 0.012, sway: 0.7, period: 3.8 },
      idles: ['17-hands-back', '16-lean-listen', '25-tiptoe', '30-shy-sleeve', '20-look-back', '28-small-fists'], swap: {} },
    claude: { walk: { speed: 0.78, bob: 1.5, stride: 0.42, lean: 1.2, sway: 1, hop: 0 }, idle: { breath: 0.011, sway: 0.45, period: 5.6, bounce: 0 }, sit: { breath: 0.009, sway: 0.3, period: 5.2 },
      idles: ['17-hands-back', '13-chin-think', '41-hold-book', '43-tea-cup', '09-clasp', '42-read-note'],
      swap: { '45-hug-cushion': '43-tea-cup', '16-lean-listen': '13-chin-think', '25-tiptoe': '41-hold-book' } },
    gpt: { walk: { speed: 1.15, bob: 6, stride: 0.6, lean: 1.5, sway: 4, hop: 1 }, idle: { breath: 0.018, sway: 1.8, period: 2.6, bounce: 2.2 }, sit: { breath: 0.014, sway: 2.2, period: 2.2 },
      idles: ['17-hands-back', '12-hands-hips', '39-peace-sign', '27-cheer', '26-stretch', '01-wave', '40-heart-gesture'],
      swap: { '45-hug-cushion': '39-peace-sign', '13-chin-think': '04-point-up', '09-clasp': '27-cheer' } },
    qwen: { walk: { speed: 1.28, bob: 2.2, stride: 0.62, lean: 4.5, sway: 1.2, hop: 0 }, idle: { breath: 0.012, sway: 0.5, period: 3.3, bounce: 0, tap: 1 }, sit: { breath: 0.01, sway: 0.4, period: 3 },
      idles: ['17-hands-back', '11-arms-crossed', '12-hands-hips', '15-shrug', '20-look-back', '18-side-profile'],
      swap: { '45-hug-cushion': '11-arms-crossed', '16-lean-listen': '11-arms-crossed', '30-shy-sleeve': '20-look-back', '09-clasp': '12-hands-hips' } }
  };
  var MOTION = MOTIONS[MY_RIG] || MOTIONS.deepseek;
  var QS = new URLSearchParams(location.search);
  var HOUR_OVERRIDE = QS.has('hour') ? Number(QS.get('hour')) : null;   // 调试：?hour=22 看夜里
  // 街景跟真实时间走（2026-11-04）；「清晨/正午/黄昏/夜里」按钮只是预览，她的日程不受影响。null = 实时
  var STREET_LIGHT_HOUR = HOUR_OVERRIDE != null && !isNaN(HOUR_OVERRIDE) ? HOUR_OVERRIDE : null;
  function streetLightUi() { document.querySelectorAll('[data-real-hour]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.realHour === 'live' ? STREET_LIGHT_HOUR == null : STREET_LIGHT_HOUR != null && Math.abs(Number(b.dataset.realHour) - STREET_LIGHT_HOUR) < .01)); }); }
  // 天色 · 天气 · 节日（world-sky.js）。调试：?weather=rain|snow|fog|storm|cloudy|overcast|clear  ?festival=spring|midautumn|christmas|none
  function worldEnv(hour) {
    if (!window.__WorldSky) return null;
    return window.__WorldSky.env(new Date(), sched().weather, { hour: hour, weather: QS.get('weather') || '', festival: QS.get('festival') || '' });
  }
  function streetEnv() { return worldEnv(STREET_LIGHT_HOUR); }
  function skyChip() {
    var e = worldEnv(HOUR_OVERRIDE), chip = $('sky-chip');
    if (!e || !chip) return;
    chip.hidden = false;
    chip.textContent = e.weather.label + ' ' + e.weather.temp + '°' + (e.festival ? ' · ' + e.festival.name : '');
    chip.title = e.line + (e.weather.real ? '' : '（没有接真实天气时按季节模拟）');
    chip.dataset.weather = e.weather.kind;
  }
  var BUS_STOP = { x: 27.9, y: 14.9 };  // 去了地图外面的地方：从公交站走/回来

  var $ = function (id) { return document.getElementById(id); };
  var svg = $('scene');
  var L = {
    ground: $('g-ground'), floor: $('g-floor'), shadow: $('g-shadow'), walls: $('g-walls'),
    objects: $('g-objects'), night: $('g-night'), glow: $('g-glow'), top: $('g-top')
  };

  var ERRS = [];
  function guard(name, fn) {
    try { return fn(); } catch (e) { ERRS.push(name + '：' + (e && e.message ? e.message : e)); paintErrors(); }
  }
  function paintErrors() { $('err').textContent = ERRS.length ? '⚠ 部分渲染失败：' + ERRS.slice(-3).join(' ｜ ') : ''; }

  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function sched() { return window.__SCHEDULE_DATA || {}; }
  function hourNow() {
    if (HOUR_OVERRIDE != null && !isNaN(HOUR_OVERRIDE)) return HOUR_OVERRIDE;
    var d = new Date(); return d.getHours() + d.getMinutes() / 60;
  }
  function raining() { var e = worldEnv(HOUR_OVERRIDE); return e ? !!e.weather.wet : !!(sched().weather && /雨/.test(sched().weather)); }
  function syncArt() { A.ctx.hour = hourNow(); A.ctx.env = worldEnv(HOUR_OVERRIDE); A.ctx.raining = raining(); A.ctx.screenOn = state.screenOn; }
  function light() { A.ctx.env = worldEnv(HOUR_OVERRIDE); return A.lightOf(hourNow()); }

  // ── 场景：数据 + 家具布局（每个室内各自存 localStorage）────────
  var SC = {};
  function sceneData(id) { return id === 'home' ? HOME : id === 'world' ? WD : PLACES[id]; }
  function scene(id) {
    if (SC[id]) return SC[id];
    var D = sceneData(id);
    if (!D) return null;
    var S = { id: id, D: D, world: id === 'world', FURN: [], DEF: {}, key: (id === 'home' ? 'house-layout-v1' : 'house-layout-' + id) + CAST_KEY };
    (D.furniture || []).forEach(function (f) { S.DEF[f.id] = f; });
    if (!S.world) loadLayout(S);
    SC[id] = S;
    return S;
  }
  function resetLayout(S) {
    S.FURN = (S.D.furniture || []).map(function (f) { var o = {}; for (var k in f) o[k] = f[k]; o.rot = f.rot || 0; o.hidden = false; return o; });
  }
  function loadLayout(S) {
    resetLayout(S);
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem(S.key) || 'null'); } catch (e) { saved = null; }
    if (!saved) return;
    S.FURN.forEach(function (f) {
      var o = saved[f.id], d0 = S.DEF[f.id]; if (!o) return;
      if ((o.rot || 0) !== (d0.rot || 0)) { f.rot = o.rot || 0; f.w = d0.d; f.d = d0.w; }
      if (isFinite(o.x)) f.x = o.x;
      if (isFinite(o.y)) f.y = o.y;
      f.hidden = !!o.hidden;
    });
  }
  function saveLayout(S) {
    var s = {};
    S.FURN.forEach(function (f) { s[f.id] = { x: f.x, y: f.y, rot: f.rot, hidden: f.hidden }; });
    try { localStorage.setItem(S.key, JSON.stringify(s)); } catch (e) { /* 无痕模式等：这次布置只在本次打开有效 */ }
  }
  function furn(S, id) { for (var i = 0; i < S.FURN.length; i++) if (S.FURN[i].id === id) return S.FURN[i]; return null; }
  function depthOf(f) { return f.h <= 1 && f.kind !== 'cat' ? -100 + f.x + f.y : (f.x + f.w / 2) + (f.y + f.d / 2); }
  function roomById(S, id) { var r = S.D.rooms || []; for (var i = 0; i < r.length; i++) if (r[i].id === id) return r[i]; return null; }
  function roomAt(S, x, y) {
    var r = S.D.rooms || [];
    for (var i = 0; i < r.length; i++) if (x >= r[i].x && x < r[i].x + r[i].w && y >= r[i].y && y < r[i].y + r[i].d) return r[i].id;
    return '';
  }

  // ── 状态 ───────────────────────────────────────────────────
  var state = {
    selected: null, editing: false, screenOn: false, follow: true,
    running: {},            // sessionId → { chatKey, at }
    say: [], sayUntil: 0,   // 她刚发出去的话（排队播）
    react: 0                // 点她以后的小反应截止时间
  };
  // scene：她此刻在哪个场景（null = 去了地图外面）；dest：正在去的场景
  var her = { scene: 'home', x: 3.6, y: 3.4, spotKey: 'roomMid', on: null, fid: null, pose: '', walking: false, traveling: false, dest: undefined, token: 0, placed: false };
  var view = { id: null };   // 正在看的场景
  var cam = { cx: 0, cy: 0, z: 1 };
  var realWorld = null, realWorldLoading = null, realWorldFailed = false, realWorldFocusWanted = false;
  var realInterior = null, realInteriorFailed = false;
  function usingRealInterior() { return (!!PLACES[view.id] || view.id === 'home') && !!window.__RealInterior && !realInteriorFailed && QS.get('renderer') !== 'svg'; }
  function syncRealInterior() {
    if (!realInterior || !usingRealInterior()) return;
    realInterior.updatePeople({ x: her.x, y: her.y, rig: MY_RIG, name: herName, pose: her.pose || '17-hands-back', on: her.walking ? null : her.on, mask: sitArt && sitArt.cut, visible: her.scene === view.id, speech: state.say.length ? clip(state.say[0], 28) : runningChat() ? '正在回复…' : '' }, npcsOf(V()));
  }
  function interiorFailure(error) {
    if (realInteriorFailed) return;
    realInteriorFailed = true; console.warn('[写实店铺]', error && error.message || error);
    if (realInterior) { realInterior.dispose(); realInterior = null; }
    realVisibility(); if (PLACES[view.id]) { setView(view.id, true); toast('当前设备已切回兼容室内视图'); }
  }
  function refreshRealInterior(rebuild) {
    if (!usingRealInterior()) return;
    try {
      if (!realInterior) {
        realInterior = window.__RealInterior.create({ canvas: $('real-interior-canvas'), stage: $('real-interior-layer'),
          onSelect: function (id) { if (state.editing) select(id); },
          onFpExit: function () { fpWalkOut(view.id); },
          onFurniture: function (id, ev) { var f = furn(V(), id); if (f) placeCard(ev, interiorCard(V(), f.x + f.w / 2, f.y + f.d / 2, f.name)); },
          onWall: function (id, ev) { var w = (V().D.wallItems || []).filter(function (w) { return w.id === id; })[0]; if (w) placeCard(ev, cardHtml(V().id, w.name || '店内陈设', V().D.name)); },
          onNPC: function (n, ev) { if (n) placeCard(ev, '<h3>' + esc(n.who) + '<small>' + esc(V().D.name) + '</small></h3><p>' + esc(n.note || '') + '</p>'); },
          onHero: function () { var cur = sched().current; state.react = Date.now() + 2600; state.reactPose = '01-wave'; state.reactText = cur ? [cur.sensory, cur.mood].filter(Boolean).join(' · ') || '嗯？' : '嗯？'; card.hidden = true; apply(); setTimeout(apply, 2700); },
          onMove: function (id, x, y) { var S = V(), f = furn(S, id); if (!f) return; f.x = x; f.y = y; clampF(f); saveLayout(S); rebuildObjects(); snapHer(); },
          onBlank: function () { card.hidden = true; }, onError: interiorFailure
        });
        window.__houseRealInterior = realInterior; rebuild = true;
      }
      if (rebuild) { var S = V(); realInterior.setRoom(Object.assign({}, S.D, { furniture: S.FURN })); }
      interiorEnv(); realInterior.setActive(true); realInterior.setEditing(state.editing); syncRealInterior();
    } catch (error) { interiorFailure(error); }
  }
  document.querySelectorAll('[data-interior-view]').forEach(function (b) { b.addEventListener('click', function () { if (!realInterior) return; realInterior.choose(b.dataset.interiorView); if (b.dataset.interiorView === 'walls') return; document.querySelectorAll('[data-interior-view]').forEach(function (v) { v.setAttribute('aria-pressed', String(v.dataset.interiorView === (b.dataset.interiorView === 'detail' ? 'detail' : 'overview'))); }); }); });
  function interiorEnv() { var e = worldEnv(HOUR_OVERRIDE); if (e && realInterior.setEnv) realInterior.setEnv(e); else realInterior.setHour(hourNow()); }
  function usingRealWorld() { return view.id === 'world' && !!window.__RealWorld && !realWorldFailed && QS.get('renderer') !== 'svg'; }
  function realCameraUi(name) { document.querySelectorAll('[data-real-view]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.realView === name)); }); }
  function realVisibility() {
    var on = usingRealWorld();
    var inside = usingRealInterior();
    $('real-world-layer').hidden = !on; $('real-interior-layer').hidden = !inside; svg.style.display = on || inside ? 'none' : '';
    svg.setAttribute('aria-hidden', String(on || inside));
    document.body.classList.toggle('real-world-on', on);
    document.body.classList.toggle('real-interior-on', inside);
    if (realWorld) realWorld.setActive(on);
    if (realInterior) realInterior.setActive(inside);
  }
  function realFailure(error) {
    if (realWorldFailed) return;
    realWorldFailed = true;
    console.warn('[写实街区]', error && error.message || error);
    if (realWorld) { realWorld.dispose(); realWorld = null; }
    realVisibility();
    if (view.id === 'world') { setView('world', true); toast('当前设备暂时无法打开 3D，已切回可操作的街区地图'); }
  }
  function syncRealHero() {
    if (!realWorld) return;
    var inside = her.scene && her.scene !== 'world';
    var b = inside && WD.buildings.filter(function (o) { return o.id === her.scene; })[0];
    var spot = inside ? worldDoor(her.scene) : { x: her.x, y: her.y };
    realWorld.setHero({ x: b ? b.x + b.w / 2 : spot.x, y: b ? b.y + b.d / 2 : spot.y, height: b ? b.h / 16 + 1 : 0, indoor: !!inside, visible: !!her.scene, name: herName, rig: MY_RIG, pose: her.pose || '17-hands-back', where: inside ? (sceneData(her.scene) || {}).name || '室内' : '', speaking: !!(state.say.length || runningChat()), speech: state.say.length ? clip(state.say[0], 28) : runningChat() ? '正在回复…' : '' });
  }
  function syncRealStreet() {
    if (!realWorld || view.id !== 'world') return;
    realWorld.updateStreet({ cars: street.cars.map(function (c) { var p = pointAt(c.c.path, Math.min(c.s, c.len)); return { id: WD.traffic.indexOf(c.c), x: p[0], y: p[1], visible: c.s <= c.len }; }), walkers: street.walkers.map(function (w, i) { return { id: i, x: w.x, y: w.y, rig: w.w.char, name: w.w.name, note: w.w.note, pose: w.pose || '17-hands-back' }; }), signals: lightState(street.t) });
  }
  function focusRealPosition() {
    if (!realWorld) { realWorldFocusWanted = true; return; }
    realWorldFocusWanted = false;
    var b = WD.buildings.filter(function (o) { return o.id === her.scene; })[0];
    var p = her.scene === 'world' ? { x: her.x, y: her.y } : her.scene ? worldDoor(her.scene) : BUS_STOP;
    realWorld.focusAt(b ? b.x + b.w / 2 : p.x, b ? b.y + b.d / 2 : p.y, b ? b.h / 32 : 0);
    syncRealHero();
  }
  // background：不切到街区，在后台把 3D 街区搭好（她在家/在店里拍窗外、拍店门口时用）
  // 街区画风（2026-11-04）：默认动漫（赛璐璐 + 描边），可以切回写实；?style=real|anime 临时指定
  // 拍照也跟随这个设置（2026-11-06 确认：街区就用动漫，不强制写实）
  function worldStyle() {
    var q = QS.get('style');
    if (q === 'real' || q === 'anime') return q;
    try { return localStorage.getItem('house-world-style') === 'real' ? 'real' : 'anime'; } catch (e) { return 'anime'; }
  }
  (function () {
    var b = $('btn-style'); if (!b) return;
    var cur = worldStyle();
    b.textContent = cur === 'anime' ? '换成写实画风' : '换成动漫画风';
    b.addEventListener('click', function () {
      try { localStorage.setItem('house-world-style', cur === 'anime' ? 'real' : 'anime'); } catch (e) { /* 存不了就只换这一次 */ }
      var u = new URL(location.href); u.searchParams.delete('style'); location.href = u.toString();
    });
  })();
  function ensureRealWorld(background) {
    if (realWorld || realWorldLoading) return;
    if (!usingRealWorld() && !(background && window.__RealWorld && !realWorldFailed && QS.get('renderer') !== 'svg')) return;
    if (usingRealWorld()) $('real-world-loading').hidden = false;
    realWorldLoading = window.__RealWorld.create({ data: WD, canvas: $('real-world-canvas'), stage: $('real-world-layer'), env: streetEnv(), style: worldStyle(),
      onPlace: function (id, ev) { if (scene(id)) { setView(id); return; } var bd = WD.buildings.concat(WD.farBuildings || []).filter(function (b) { return b.id === id; })[0]; placeCard(ev, '<h3>' + esc(bd ? bd.name : id) + '<small>街区</small></h3><p class="dim">别人住的地方，不进去打扰了</p>'); },
      onHero: function () { window.__houseFocus(); },
      onActor: function (actor, ev) { if (actor) placeCard(ev, '<h3>' + esc(actor.name) + '<small>街区</small></h3><p>' + esc(actor.note || '') + '</p>'); },
      onBlank: function () { card.hidden = true; },
      onInteract: function () { if (state.follow) { state.follow = false; updateFollowBtn(); } card.hidden = true; },
      onFriend: function (fr, ev) { if (!fr) return; if (fr.scene && scene(fr.scene)) { setView(fr.scene); return; } placeCard(ev, '<h3>' + esc(fr.name) + '<small>' + esc(fr.where) + '</small></h3><p>' + esc(fr.text || '') + '</p>'); },
      fpDoors: function () { var out = []; Object.keys(WD.places).forEach(function (id) { var p0 = WD.places[id]; if (p0.door && (PLACES[id] || id === 'home')) out.push({ id: id, x: p0.door[0], y: p0.door[1] }); }); return out; },
      onFpEnter: function (id) { fpWalkIn(id); },
      onCamera: realCameraUi, onError: realFailure, onFrame: function () { $('real-world-loading').hidden = true; }
    }).then(function (api) { realWorld = api; realWorld.setEnv(streetEnv()); streetLightUi(); realVisibility(); realCameraUi(api.getSnapshot().camera.view); syncRealHero(); syncRealStreet(); syncCast(); if (realWorldFocusWanted) focusRealPosition(); window.__houseRealWorld = api; return api; }).catch(realFailure);
  }
  document.querySelectorAll('[data-real-view]').forEach(function (b) { b.addEventListener('click', function () { if (realWorld) { state.follow = false; updateFollowBtn(); realWorld.choose(b.dataset.realView); card.hidden = true; } }); });
  document.querySelectorAll('[data-real-hour]').forEach(function (b) { b.addEventListener('click', function () { STREET_LIGHT_HOUR = b.dataset.realHour === 'live' ? null : Number(b.dataset.realHour); streetLightUi(); if (realWorld) realWorld.setEnv(streetEnv()); }); });
  $('real-world-find').addEventListener('click', function () { window.__houseFocus(); });
  window.addEventListener('pagehide', function () { if (realWorld) realWorld.dispose(); if (realInterior) realInterior.dispose(); });

  function V() { return scene(view.id); }

  // ── 画：静态部分 ───────────────────────────────────────────
  function drawStatic() {
    if (usingRealInterior()) { refreshRealInterior(false); return; }
    syncArt();
    var S = V(), lt = light();
    $('sky-a').setAttribute('stop-color', lt.sky[0]);
    $('sky-b').setAttribute('stop-color', lt.sky[1]);
    L.ground.textContent = ''; L.floor.textContent = ''; L.walls.textContent = ''; L.shadow.textContent = '';
    // 屋子外面是天空（跟着时间变：白天浅蓝、傍晚橘紫、夜里深蓝），不再是一片黑
    // 街区：画面边上是草地色（城外那圈画到头以后也接得上），按时间变暗
    var GRASS_BG = { day: '#a5cf8a', dusk: '#93a983', dawn: '#a3b58f', night: '#2c3a36' };
    svg.style.background = S.world ? (GRASS_BG[lt.key] || GRASS_BG.day) : 'linear-gradient(180deg,' + lt.sky[0] + ' 0%,' + lt.sky[1] + ' 100%)';
    if (S.world) {
      if (usingRealWorld()) { if (realWorld) realWorld.setEnv(streetEnv()); return; }
      guard('街区地面', function () { WA.drawGround(L.floor, WD, lt); });
      placeOutskirts();
      buildOutskirts(lt);
      return;
    }
    if (typeof placeOutskirts === 'function') placeOutskirts();
    guard('地基', function () { A.drawGround(L.ground, S.D); });
    guard('地板', function () { A.drawFloor(L.floor, S.D); });
    guard('墙', function () { A.drawWalls(L.walls, S.D, lt); });
  }

  // ── 会互相遮挡的东西 ───────────────────────────────────────
  var objs = [];   // [{ depth, node }]，按 depth 从后往前
  function rebuildObjects() {
    if (usingRealInterior()) { refreshRealInterior(true); return; }
    syncArt();
    var S = V(), layer = L.objects, lt = light();
    layer.textContent = '';
    objs = [];
    if (S.world) {
      if (usingRealWorld()) { if (!street.built || street.late !== lateNight()) buildStreet(); street.tickers = []; placeHer(); startStreet(); return; }
      WD.buildings.forEach(function (b) { guard('楼 ' + b.name, function () { objs.push(WA.drawBuilding(b, lt, { herHome: her.scene === 'home' })); }); });
      WD.props.forEach(function (p) { guard('街景', function () { objs = objs.concat(WA.drawProp(p, lt)); }); });
      street.tickers = objs.filter(function (o) { return o.node.__tick; }).map(function (o) { return o.node.__tick; });
      var h = hourNow();
      if (h >= 14 && h < 17.5) objs.push(catAt(3.2, 9.0, '橘猫（下午三点会出现）'));
      if (!street.built || street.late !== lateNight()) guard('街上的车和人', buildStreet);
      street.signals.forEach(function (sg) { objs.push(sg); });
    } else {
      S.FURN.forEach(function (f) {
        if (f.hidden) return;
        guard('家具 ' + f.name, function () { objs.push({ depth: depthOf(f), node: A.drawFurniture(f, state.selected === f.id) }); });
      });
      A.partitionPieces(S.D).forEach(function (pc) { objs.push(A.drawPiece(pc)); });
      var fr = A.drawFrontRail(S.D, lt);
      if (fr) objs.push(fr);
      if (S.id === 'home' && her.scene !== 'home') objs.push(A.drawOutSign(spotPos(S, 'door'), clip(awayText(), 9)));
      guard('店里的人', function () { npcsOf(S).forEach(function (n) { objs.push(drawNpc(n)); }); });
      guard('阴影', function () { A.drawShadows(L.shadow, S.D, S.FURN); });
    }
    objs.sort(function (a, b) { return a.depth - b.depth; });
    objs.forEach(function (o) { layer.appendChild(o.node); });
    if (S.world) startStreet();
    placeHer();
  }
  // ── 城外（world-outskirts.js）：几百栋楼、上千棵树一次性画成两张图 ──
  // 都用矢量的话街区有十万个元素，拖一下要一秒才画完。这些东西又不会动，所以：
  //   在看不见的地方画一遍 → 转成图片 → 地图后面一张（北边、西边），地图前面一张（南边、东边，会挡住地图边上的东西）
  // 只在天色变了（白天 / 傍晚 / 夜里）时重画；画好之前先只显示草地，画好了淡进来。
  var farFront = el('g', { id: 'g-far-front', 'pointer-events': 'none' });
  L.objects.parentNode.insertBefore(farFront, L.objects.nextSibling);
  var outskirts = { key: '', busy: false, back: null, front: null };
  function placeOutskirts() {
    if (!farFront) return;
    var on = V().world;
    farFront.style.display = on ? '' : 'none';
    if (!on) return;
    ['back', 'front'].forEach(function (k) {
      var r = outskirts[k];
      if (!r) return;
      var parent = k === 'front' ? farFront : (L.floor.querySelector('.far-slot') || L.floor);
      if (!r.node) {
        r.node = el('image', { x: r.x, y: r.y, width: r.w, height: r.h, href: r.href, preserveAspectRatio: 'none' });
        r.node.style.cssText = 'opacity:0;transition:opacity .5s ease';
        setTimeout(function () { r.node.style.opacity = '1'; }, 40);
      }
      if (r.node.parentNode !== parent) parent.appendChild(r.node);
    });
  }
  function buildOutskirts(lt) {
    if (!WD.outer || !WD.farBuildings || outskirts.busy || outskirts.key === lt.key) return;
    outskirts.busy = true;
    var key = lt.key;
    setTimeout(function () {   // 先让「进街区」那一下画出来，再在后面慢慢做
      var NS = 'http://www.w3.org/2000/svg';
      var tmp = document.createElementNS(NS, 'svg');
      tmp.setAttribute('style', 'position:absolute;left:-40000px;top:0;width:100px;height:100px;overflow:visible;visibility:hidden');
      document.body.appendChild(tmp);
      var box = {}, ground = {}, things = {};
      ['back', 'front'].forEach(function (k) {
        box[k] = document.createElementNS(NS, 'g'); ground[k] = document.createElementNS(NS, 'g'); things[k] = document.createElementNS(NS, 'g');
        box[k].appendChild(ground[k]); box[k].appendChild(things[k]); tmp.appendChild(box[k]);
      });
      var isFront = function (x, y, w, d) { return y + (d || 0) / 2 > WD.H || x + (w || 0) / 2 > WD.W; };
      var lists = { back: [], front: [] };
      try { WA.drawOuterGround(ground.back, ground.front, WD); } catch (e) { ERRS.push('城外地面：' + e.message); }
      WD.farBuildings.forEach(function (b) { try { lists[isFront(b.x, b.y, b.w, b.d) ? 'front' : 'back'].push(WA.drawBuilding(b, lt, {})); } catch (e) { /* 一栋画坏了跳过 */ } });
      WD.farProps.forEach(function (p) { try { [].concat(WA.drawProp(p, lt)).forEach(function (o) { if (o && o.node) lists[isFront(p.x, p.y, p.w, p.d) ? 'front' : 'back'].push(o); }); } catch (e) { /* 跳过 */ } });
      ['back', 'front'].forEach(function (k) { lists[k].sort(function (a, b) { return a.depth - b.depth; }).forEach(function (o) { things[k].appendChild(o.node); }); });
      var defs = [].map.call(svg.querySelectorAll('defs'), function (d) { return new XMLSerializer().serializeToString(d); }).join('');
      var SCALE = Math.min(1.6, Math.max(1, (window.devicePixelRatio || 1) * 1.15));
      var jobs = ['back', 'front'].map(function (k) {
        var bb = box[k].getBBox();
        if (!bb.width || !bb.height) return Promise.resolve(null);
        var w = Math.ceil(bb.width) + 4, h = Math.ceil(bb.height) + 4, x = Math.floor(bb.x) - 2, y = Math.floor(bb.y) - 2;
        var cw = Math.round(w * SCALE), ch = Math.round(h * SCALE);
        var src = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="' + cw + '" height="' + ch + '" viewBox="' + [x, y, w, h].join(' ') + '">' + defs + new XMLSerializer().serializeToString(box[k]) + '</svg>';
        return new Promise(function (res) {
          var url = URL.createObjectURL(new Blob([src], { type: 'image/svg+xml' }));
          var img = new Image();
          img.onload = function () {
            var cv = document.createElement('canvas');
            cv.width = cw; cv.height = ch;
            cv.getContext('2d').drawImage(img, 0, 0, cw, ch);
            URL.revokeObjectURL(url);
            cv.toBlob(function (bl) { res(bl ? { k: k, href: URL.createObjectURL(bl), x: x, y: y, w: w, h: h } : null); });
          };
          img.onerror = function () { URL.revokeObjectURL(url); ERRS.push('城外画成图片失败'); paintErrors(); res(null); };
          img.src = url;
        });
      });
      tmp.remove();
      Promise.all(jobs).then(function (rs) {
        rs.forEach(function (r) {
          if (!r) return;
          var old = outskirts[r.k];
          if (old) { if (old.node) old.node.remove(); URL.revokeObjectURL(old.href); }
          outskirts[r.k] = r;
        });
        outskirts.key = key;
        outskirts.busy = false;
        placeOutskirts();
        if (light().key !== key && V().world) buildOutskirts(light());   // 做的时候天色又变了
      });
    }, 80);
  }

  // 动来动去的东西（她、车、路人）按深度插进排好序的图层；几个动的挤在同一个空里就不来回搬
  function insertByDepth(node, dep) {
    node.__dyn = true;
    var before = null;
    for (var i = 0; i < objs.length; i++) if (objs[i].depth > dep) { before = objs[i].node; break; }
    if (node.parentNode === L.objects) {
      var n = before ? before.previousSibling : L.objects.lastChild;
      while (n && n.__dyn) { if (n === node) return; n = n.previousSibling; }
    }
    if (before) L.objects.insertBefore(node, before); else L.objects.appendChild(node);
  }
  function catAt(x, y, name) {
    var g = el('g', { 'class': 'npc-hit' });
    A.drawCat(g, P(x, y, 0), 0.8);
    el('title', null, g).textContent = name;
    return { depth: x + y, node: g };
  }

  // ── 店里的人：店员一直在；朋友名单里有的朋友待在自己的店 ─────
  function friendsList() { return sched().friends || null; }
  function hashLook(name) {
    var h = 0; for (var i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
    var hairs = ['#2b2b33', '#3b2a20', '#7a4a2a', '#c98242', '#5b4636'], tops = ['#9cc7de', '#f2c9c0', '#f6e3a8', '#b9dc8a', '#c8b6e6', '#e94b3c'];
    return { hair: hairs[h % 5], style: ['short', 'long', 'bun', 'pony'][(h >> 3) % 4], top: tops[(h >> 5) % 6], bottom: '#4f5d75', dress: (h >> 7) % 2 === 0 };
  }
  function npcsOf(S) {
    var out = [], list = friendsList(), named = {};
    var byName = {};
    (list || []).forEach(function (f) { byName[f.name] = f; });
    (S.D.npcs || []).forEach(function (n) {
      if (n.role === 'friend' && list && !byName[n.who]) return;
      named[n.who] = 1;
      out.push({ x: n.x, y: n.y, who: n.who, look: n.look || window.__FRIEND_LOOKS[n.who] || hashLook(n.who), note: (byName[n.who] || {}).note || (n.staff ? '在店里忙' : '') });
    });
    var here = castInShop(S), hereNames = {};
    here.forEach(function (c) { hereNames[c.who] = 1; });
    out = out.filter(function (n) { return !hereNames[n.who]; }).concat(here);
    var extra = (S.D.extraSpots || []).slice(here.length);
    (list || []).forEach(function (f) {
      if (hereNames[f.name]) return;
      if (named[f.name] || f.place !== S.D.name || !extra.length) return;
      var sp = extra.shift();
      out.push({ x: sp[0], y: sp[1], who: f.name, look: window.__FRIEND_LOOKS[f.name] || hashLook(f.name), note: f.note || '' });
    });
    return out;
  }
  // ── 另外几位此刻在哪（2026-11-04）：读她们各自的日程文件，和日程表里写的一致 ──
  // 每人有自己住的楼：小鲸鱼住「她住的楼」，Claude / GPT / 千问住对面小区；看谁的小屋，谁就住「她住的楼」
  var CAST_HOME = { xiaojingyu: 'home', claude: 'apt2', gpt: 'apt3', qwen: 'apt4' };
  var MY_CHAR = window.__CAST_CHAR || 'xiaojingyu';
  var cast = { list: [], sig: '', loaded: false };
  function homeOf(id) {
    if (id === MY_CHAR) return 'home';
    var h = CAST_HOME[id] || 'apt4';
    return h === 'home' ? (CAST_HOME[MY_CHAR] || 'apt2') : h;
  }
  function castSpot(d) {
    var cur = d.current, at = cur && cur.at || '';
    var pl = (d.places || []).filter(function (p0) { return p0.name === at; })[0];
    if (!cur || !at || (pl && pl.kind === 'home')) return { kind: 'home', where: at || '家里' };
    var pid = pl ? pl.id : placeIdOf(at), wp0 = pid && WD.places[pid];
    if (pid && PLACES[pid]) return { kind: 'shop', id: pid, where: at };
    if (wp0 && wp0.outdoor) return { kind: 'outdoor', id: pid, spot: wp0.spot, pose: wp0.pose, where: at };
    return { kind: 'away', where: at };
  }
  function loadCast() {
    if (!window.fetch) return;
    var others = (sched().friends || []).filter(function (f0) { return f0.char && f0.char !== MY_CHAR && /^[a-z0-9_-]{1,32}$/.test(f0.char); });
    Promise.all(others.map(function (f0) {
      var url = f0.char === 'xiaojingyu' ? 'schedule-data.js' : 'cast-data/schedule-' + f0.char + '.js';
      return fetch(url + '?t=' + Date.now()).then(function (r) { return r.ok ? r.text() : ''; }).then(function (t) {
        var m = String(t).match(/^\s*window\.__SCHEDULE_DATA\s*=\s*([\s\S]*?);?\s*$/);
        var d = m ? JSON.parse(m[1]) : null;
        if (!d) return null;
        var rig = /^(deepseek|claude|gpt|qwen)$/.test(d.rig || f0.rig) ? d.rig || f0.rig : 'deepseek';
        return { id: f0.char, name: d.name || f0.name, rig: rig, cur: d.current || null, spot: castSpot(d) };
      }).catch(function () { return null; });
    })).then(function (rows) {
      cast.list = rows.filter(Boolean); cast.loaded = true;
      var sig = JSON.stringify(cast.list.map(function (c) { return [c.id, c.spot.kind, c.spot.id || '', c.cur && c.cur.title]; }));
      if (sig === cast.sig) return;
      cast.sig = sig; street.built = false;
      syncCast();
      if (view.id === 'world' || PLACES[view.id]) guard('朋友', rebuildObjects);
    });
  }
  window.__houseCast = { reload: loadCast, list: function () { return cast.list; } };   // 调试用
  function castNote(c) { return c.cur ? c.cur.title + (c.cur.sensory ? ' · ' + c.cur.sensory : '') : '待在家里'; }
  // 在外面的：站到那个地点去（坐着、蹲着的就不来回走）
  function castWalkers() {
    return cast.list.filter(function (c) { return c.spot.kind === 'outdoor'; }).map(function (c, i) {
      var sp = c.spot.spot, still = /sit|crouch|sleep/.test(c.spot.pose || '');
      var dx = 0.35 + i * 0.5;
      return { char: c.rig, name: c.name, note: '在「' + c.spot.where + '」' + castNote(c), speed: still ? 0 : 0.18,
        path: still ? [[sp[0] + i * 0.6, sp[1]], [sp[0] + i * 0.6, sp[1]]] : [[sp[0] - dx, sp[1] + 0.2], [sp[0] + dx, sp[1] + 0.2]],
        idle: [c.spot.pose || '17-hands-back', '17-hands-back'] };
    });
  }
  function syncCast() {
    if (!realWorld || !realWorld.setFriends) return;
    var byBuilding = {};
    realWorld.setFriends(cast.list.filter(function (c) { return c.spot.kind !== 'away'; }).map(function (c) {
      var bid = c.spot.kind === 'home' ? homeOf(c.id) : c.spot.kind === 'shop' ? c.spot.id : '';
      var b = bid && WD.buildings.filter(function (o) { return o.id === bid; })[0];
      var n = bid ? (byBuilding[bid] = (byBuilding[bid] || 0) + 1) - 1 : 0;
      var where = c.spot.kind === 'home' ? '在家' : c.spot.where;
      if (b) return { key: c.id, name: c.name, where: where, text: castNote(c), x: b.x + b.w / 2, y: b.y + b.d / 2, height: b.h / 16 + 1.4 + n * 1.1, scene: c.spot.kind === 'shop' ? c.spot.id : '' };
      var sp = c.spot.spot || [BUS_STOP.x, BUS_STOP.y];
      return { key: c.id, name: c.name, where: where, text: castNote(c), x: sp[0], y: sp[1], height: 3.3, scene: '' };
    }));
  }
  // 店里：真的在这家店的那几位，站在店里空着的位置上
  function castInShop(S) {
    var spots = (S.D.extraSpots || []).slice(), out = [];
    cast.list.forEach(function (c, i) {
      if (c.spot.kind !== 'shop' || c.spot.id !== S.id) return;
      var sp = spots.shift() || [Math.min(S.D.W - 0.8, 1.2 + i * 0.9), Math.min(S.D.H - 0.8, S.D.H * 0.6)];
      out.push({ x: sp[0], y: sp[1], who: c.name, rig: c.rig, pose: '17-hands-back', note: castNote(c) });
    });
    return out;
  }

  function drawNpc(n) {
    var g = el('g', { 'class': 'npc-hit', 'data-who': n.who });
    var p = P(n.x, n.y, 0);
    var body = A.drawPerson(n.look, 0.95);
    body.setAttribute('transform', 'translate(' + p[0].toFixed(1) + ',' + p[1].toFixed(1) + ')');
    g.appendChild(body);
    el('title', null, g).textContent = n.who + (n.note ? ' · ' + n.note : '');
    g.__npc = n;
    return { depth: n.x + n.y + 0.01, node: g };
  }

  function drawLights() {
    if (usingRealInterior()) { if (realInterior) interiorEnv(); return; }
    if (usingRealWorld()) { if (realWorld) realWorld.setEnv(streetEnv()); return; }
    syncArt();
    var S = V(), lt = light();
    if (S.world) { WA.drawLights(L.night, L.glow, WD, lt, { herHome: her.scene === 'home' }); return; }
    var atHome = her.scene === 'home';
    A.drawLights(L.night, L.glow, S.D, lt, {
      furn: function (id) { return furn(S, id); }, list: S.FURN,
      asleep: atHome && her.pose === '38-sleep-cheek', out: S.id === 'home' && !atHome, screenOn: S.id === 'home' && state.screenOn
    });
  }

  // ── 街上的车、路人、红绿灯（只在看街区时动；深夜车少、人少、红绿灯改黄灯闪）──
  var street = { built: false, late: false, cars: [], walkers: [], signals: [], tickers: [], t: 0, last: 0, running: false };
  var REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function lateNight() { var h = hourNow(); return h >= 23 || h < 6; }
  function pathLen(pts) { var n = 0; for (var i = 1; i < pts.length; i++) n += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return n; }
  // 路径上走了 s 格的位置 + 这一段的方向
  function pointAt(pts, s) {
    for (var i = 1; i < pts.length; i++) {
      var a = pts[i - 1], b = pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (s <= l || i === pts.length - 1) { var t = l ? Math.max(0, Math.min(1, s / l)) : 0; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, b[0] - a[0], b[1] - a[1]]; }
      s -= l;
    }
    return [pts[0][0], pts[0][1], 1, 0];
  }
  function buildStreet() {
    var late = lateNight();
    street.cars = (WD.traffic || []).filter(function (c, i) { return !late || i % 2 === 0; }).map(function (c) {
      var a = c.path[0], b = c.path[1], len = pathLen(c.path);
      var dir = c.axis === 'x' ? (b[0] > a[0] ? '+x' : '-x') : (b[1] > a[1] ? '+y' : '-y');
      var g = el('g', { 'class': 'mover', 'pointer-events': 'none' });
      WA.drawCar(g, 0, 0, dir, c.color);
      var start = c.axis === 'x' ? a[0] : a[1];
      var stops = [].concat(c.stop == null ? [] : c.stop).map(function (v) { return Math.abs(v - start); }).sort(function (u, v) { return u - v; });
      return { c: c, lane: c.path.join('|'), len: len, s: c.at * len, v: c.speed, stops: stops, node: g };
    });
    var source = cast.loaded ? castWalkers() : late ? [] : (WD.walkers || []);
    street.walkers = source.map(function (w) { return w.char === MY_RIG ? Object.assign({}, w, { char: 'deepseek', name: '小鲸鱼', note: '出门晃一圈，说是顺路', idle: MOTIONS.deepseek.idles }) : w; }).map(function (w, i) {
      var len = pathLen(w.path), node = WA.drawWalker(HER_H * WORLD_K);
      node.__npc = { who: w.name, note: w.note || '' };
      el('title', null, node).textContent = w.name + (w.note ? ' · ' + w.note : '');
      ['23-walk-left', '24-walk-right'].concat(w.idle || []).forEach(function (p) { new Image().src = charPose(w.char, p); });   // 先把要用的姿势载进来，换的时候不闪
      return { w: w, len: len, s: (i * 0.37 % 1) * len, dirn: i % 2 ? -1 : 1, wait: 0, idle: '', pose: '', x: 0, y: 0, node: node };
    });
    street.signals = (WD.signals || []).map(function (s) { var r = WA.drawSignal(s); r.axis = s.axis; r.state = ''; return r; });
    street.built = true; street.late = late;
  }
  // 16 秒一轮：东西向绿 7 秒、黄 1.5 秒；全红一下；南北向绿 4.5 秒、黄 1.5 秒
  function lightState(t) {
    var m = t % 16;
    return { x: m < 7 ? 'g' : m < 8.5 ? 'y' : 'r', y: m >= 9.5 && m < 14 ? 'g' : m >= 14 && m < 15.5 ? 'y' : 'r' };
  }
  // 十字路口的方块（东西向马路和南北向马路重叠的地方）
  var CROSS_BOX = (function () {
    var xs = WD.ground.filter(function (g) { return g.kind === 'road' && g.lane === 'x'; }), ys = WD.ground.filter(function (g) { return g.kind === 'road' && g.lane === 'y'; }), out = [];
    xs.forEach(function (a) { ys.forEach(function (b) { var x0 = Math.max(a.x, b.x), x1 = Math.min(a.x + a.w, b.x + b.w), y0 = Math.max(a.y, b.y), y1 = Math.min(a.y + a.d, b.y + b.d); if (x1 > x0 && y1 > y0) out.push({ x0: x0, x1: x1, y0: y0, y1: y1 }); }); });
    return out;
  })();
  function inBox(p, b, pad) { return p[0] > b.x0 - pad && p[0] < b.x1 + pad && p[1] > b.y0 - pad && p[1] < b.y1 + pad; }
  function stepCars(dt, LS) {
    var carPos = street.cars.map(function (c) { return pointAt(c.c.path, Math.min(c.s, c.len)); });
    street.cars.forEach(function (car) {
      var want = car.c.speed;
      street.cars.forEach(function (o) {   // 跟前车留两个车身
        if (o === car || o.lane !== car.lane || o.s <= car.s || o.s > o.len) return;
        var gap = o.s - car.s;
        if (gap < 4.2) want = Math.min(want, Math.max(0, (gap - 2.75) * 1.6));
      });
      var stopS = car.stops.filter(function (v) { return car.s <= v + 0.05; })[0];   // 前面最近的那条停车线
      if (stopS != null && !street.late) {   // 红灯停在线前；黄灯离得近就过去
        var st = LS[car.c.axis], dist = stopS - car.s;
        if (st !== 'g' && dist < 3 && !(st === 'y' && dist < 0.6)) want = Math.min(want, Math.max(0, dist * 1.4));
      }
      if (car.s < car.len) {   // 有人在车前面过马路（她、或者街上逛的那几个）：等人过去
        var p0 = pointAt(car.c.path, car.s), ux = Math.sign(p0[2]), uy = Math.sign(p0[3]);
        // 前面的路口里有横着走的车：在路口外面停下等它过去（车身一半大约 1 格）
        CROSS_BOX.forEach(function (bx) {
          if (inBox(p0, bx, 0)) return;
          var ahead = ux > 0 ? bx.x0 - p0[0] : ux < 0 ? p0[0] - bx.x1 : uy > 0 ? bx.y0 - p0[1] : p0[1] - bx.y1;
          var lateral = ux !== 0 ? (p0[1] > bx.y0 && p0[1] < bx.y1) : (p0[0] > bx.x0 && p0[0] < bx.x1);
          if (!lateral || ahead < 0 || ahead > 3) return;
          var busy = street.cars.some(function (o, j) { return o !== car && o.c.axis !== car.c.axis && o.s <= o.len && inBox(carPos[j], bx, 1.1); });
          if (busy) want = Math.min(want, Math.max(0, (ahead - 1.15) * 1.5));
        });
        var pedBlock = false;
        var peds = street.walkers.map(function (wk) { return [wk.x, wk.y]; });
        if (her.scene === 'world') peds.push([her.x, her.y]);
        peds.forEach(function (pd) {
          var rx = pd[0] - p0[0], ry = pd[1] - p0[1], ahead = rx * ux + ry * uy, side = Math.abs(rx * uy - ry * ux);
          if (ahead > 0 && ahead < 2.2 && side < 0.6) pedBlock = true;
        });
        // 有人站在车前面：先等；等了 5 秒还不走，就慢慢绕过去，免得整条街的车都卡住
        if (pedBlock) { car.pedWait = (car.pedWait || 0) + dt; if (car.pedWait < 5) want = 0; else want = Math.min(want, 1.2); } else car.pedWait = 0;
      }
      car.v = Math.max(0, car.v + Math.max(-5 * dt, Math.min(2 * dt, want - car.v)));
      car.s += car.v * dt;
      if (car.s > car.len) {   // 开出地图：起点那头空出来了再从头开进来
        var clear = street.cars.every(function (o) { return o === car || o.lane !== car.lane || o.s > 3.2; });
        if (clear) { car.s = 0; car.v = car.c.speed; } else car.s = car.len + 0.01;
      }
      var p = pointAt(car.c.path, Math.min(car.s, car.len)), sp = P(p[0], p[1], 0);
      if (usingRealWorld()) return;
      var op = Math.max(0, Math.min(1, Math.min(car.s, car.len - car.s) / 0.8));
      car.node.setAttribute('transform', 'translate(' + sp[0].toFixed(1) + ',' + sp[1].toFixed(1) + ')');
      car.node.setAttribute('opacity', op.toFixed(2));
      insertByDepth(car.node, p[0] + p[1]);
    });
  }
  function charPose(ch, pose) { return 'assets/workspace-characters/' + ch + '/' + pose + '.webp'; }
  function stepWalkers(dt) {
    street.walkers.forEach(function (wk) {
      if (wk.wait > 0) wk.wait -= dt;
      else {
        wk.s += wk.dirn * wk.w.speed * dt;
        var end = wk.s >= wk.len || wk.s <= 0;
        if (end) {   // 走到头：停下来摆个姿势，再往回走
          wk.s = Math.max(0, Math.min(wk.len, wk.s)); wk.dirn = -wk.dirn; wk.wait = 3 + Math.random() * 4;
          var ids = wk.w.idle || ['17-hands-back'];
          wk.idle = ids[Math.floor(Math.random() * ids.length)];
        }
      }
      var p = pointAt(wk.w.path, wk.s), sp = P(p[0], p[1], 0);
      wk.x = p[0]; wk.y = p[1];
      var pose = wk.wait > 0 ? wk.idle : (p[2] - p[3]) * wk.dirn < 0 ? '23-walk-left' : '24-walk-right';
      if (usingRealWorld()) { wk.pose = pose; return; }
      if (pose !== wk.pose) { wk.pose = pose; wk.node.__img.setAttribute('href', charPose(wk.w.char, pose)); }
      var bob = wk.wait > 0 ? 0 : Math.abs(Math.sin(street.t * 6 + wk.len)) * 2;
      wk.node.setAttribute('transform', 'translate(' + sp[0].toFixed(1) + ',' + (sp[1] - 2).toFixed(1) + ')');
      wk.node.__bob.setAttribute('transform', 'translate(0,' + (-bob).toFixed(1) + ')');
      insertByDepth(wk.node, p[0] + p[1]);
    });
  }
  function stepSignals(LS) {
    street.signals.forEach(function (sg) {
      var st = street.late ? (street.t % 1.2 < 0.6 ? 'y' : 'off') : LS[sg.axis];
      if (st === sg.state) return;
      sg.state = st;
      ['r', 'y', 'g'].forEach(function (k, i) { sg.lamps[i].setAttribute('fill', st === k ? ['#ff5a4a', '#ffd04a', '#5ae08a'][i] : '#3a3d42'); });
    });
  }
  function streetFrame(dt) {
    street.t += dt;
    var LS = lightState(street.t);
    stepWalkers(dt); stepCars(dt, LS); stepSignals(LS);
    street.tickers.forEach(function (tk) { tk(street.t); });   // 摩天轮慢慢转
    if (usingRealWorld()) syncRealStreet();
  }
  function startStreet() {
    streetFrame(0);   // 先按当前位置摆好
    if (REDUCED || street.running) return;
    street.running = true; street.last = performance.now();
    nextFrame(function loop(now) {
      if (view.id !== 'world') { street.running = false; return; }
      var dt = Math.min(0.1, (now - street.last) / 1000); street.last = now;
      streetFrame(dt);
      nextFrame(loop);
    });
  }

  // ── 她 ────────────────────────────────────────────────────
  var herG = el('g', { id: 'her' });
  var herBody = el('g', null, herG);
  el('ellipse', { cx: 0, cy: 0, rx: 18, ry: 7, fill: 'rgba(40,30,20,.24)', filter: 'url(#soft)' }, herBody);
  // herMotion：呼吸、走路起伏、摇摆都加在这一层；坐下 / 躺床的裁切和摆放仍然加在 herImg 自己身上，互不干扰
  var herMotion = el('g', null, herBody);
  var herImg = el('image', { x: -40, y: -HER_H, width: 80, height: HER_H, preserveAspectRatio: 'xMidYMax meet' }, herMotion);
  var bubbleG = el('g', { 'class': 'bubble' }, herG);
  var herTitle = el('title', null, herG);
  function herK() { return view.id === 'world' ? WORLD_K : 1; }

  // ── 找得到她（2026-10-31）：脚下一圈光环 + 名牌；在街上一直显示（人太小），在家里只在「找她」时亮几秒，
  //    「找她」时头顶还有个一跳一跳的箭头。顶上角色条点她的头像 / 点「去找她」都会触发 ──
  var herName = (sched().name || '') || ({ deepseek: '小鲸鱼', claude: 'Claude', gpt: 'GPT', qwen: '千问' }[MY_RIG] || '她');
  var ringG = el('g', { 'class': 'her-ring', 'pointer-events': 'none' });
  herG.insertBefore(ringG, herBody);
  el('ellipse', { cx: 0, cy: 0, rx: 24, ry: 9, fill: 'rgba(108,198,255,.16)', stroke: '#6cc6ff', 'stroke-width': 2 }, ringG);
  el('ellipse', { 'class': 'her-ring-wave', cx: 0, cy: 0, rx: 24, ry: 9, fill: 'none', stroke: '#6cc6ff', 'stroke-width': 2 }, ringG);
  var plateG = el('g', { 'class': 'her-plate', 'pointer-events': 'none' }, herG);
  var plateText = el('text', { x: 0, y: 25, 'text-anchor': 'middle', 'font-size': 12, 'font-weight': 700, fill: '#ffffff' }, null);
  plateText.textContent = herName;
  var plateW = 16 + herName.length * (/^[\x00-\x7f]+$/.test(herName) ? 7.2 : 12.5);
  el('rect', { x: -plateW / 2, y: 12, width: plateW, height: 18, rx: 9, fill: 'rgba(16,32,52,.82)', stroke: '#6cc6ff', 'stroke-width': 1.2 }, plateG);
  plateG.appendChild(plateText);
  var arrowG = el('g', { 'class': 'her-arrow', 'pointer-events': 'none' }, herG);
  el('path', { d: 'M-9,-14 L9,-14 L0,0 Z', fill: '#ffd36b', stroke: '#c9902a', 'stroke-width': 1.2 }, arrowG);
  var spotlightUntil = 0;
  function markHer() {
    var world = view.id === 'world', lit = Date.now() < spotlightUntil;
    ringG.style.display = world || lit ? '' : 'none';
    plateG.style.display = world || lit ? '' : 'none';
    arrowG.style.display = lit ? '' : 'none';
    herG.classList.toggle('spotlit', lit);
    var k = herK();
    ringG.setAttribute('transform', 'scale(' + k + ')');
    // 箭头在头顶气泡的上面，别和她说的话叠在一起
    var talking = bubbleG.childNodes.length > 0 && bubbleG.style.display !== 'none';
    arrowG.setAttribute('transform', 'translate(0,' + (-HER_H * k - (talking ? 58 : 16)).toFixed(1) + ')');
  }
  // 聚光：「找她」时画面其余地方暗下来，只留她周围一圈亮着，两秒多以后慢慢散掉
  var spotDefs = el('radialGradient', { id: 'her-spot', gradientUnits: 'userSpaceOnUse', r: 150 }, document.querySelector('#scene defs'));
  el('stop', { offset: '0.55', 'stop-color': '#0a1423', 'stop-opacity': 0 }, spotDefs);
  el('stop', { offset: '1', 'stop-color': '#0a1423', 'stop-opacity': 0.5 }, spotDefs);
  var spotRect = el('rect', { fill: 'url(#her-spot)', 'pointer-events': 'none' }, L.top);
  spotRect.style.cssText = 'opacity:0;transition:opacity .45s ease';
  function spotlight() {
    if (herG.style.display === 'none' || !herG.isConnected) return;
    var vb = svg.viewBox.baseVal, m = (herG.getAttribute('transform') || '').match(/translate\(([-\d.]+),([-\d.]+)\)/);
    if (!m || !vb) return;
    var hx = +m[1], hy = +m[2] - HER_H * herK() * 0.45;
    spotDefs.setAttribute('cx', hx); spotDefs.setAttribute('cy', hy);
    spotDefs.setAttribute('r', Math.max(vb.width, vb.height) * 0.75);
    spotDefs.querySelector('stop').setAttribute('offset', String(Math.min(0.5, (HER_H * herK() * 1.1) / (Math.max(vb.width, vb.height) * 0.75))));
    // 画面比 viewBox 宽（两边留白也要暗下来），所以铺得比 viewBox 大一圈
    spotRect.setAttribute('x', vb.x - vb.width); spotRect.setAttribute('y', vb.y - vb.height); spotRect.setAttribute('width', vb.width * 3); spotRect.setAttribute('height', vb.height * 3);
    spotRect.style.opacity = '1';
    clearTimeout(spotlight.t);
    spotlight.t = setTimeout(function () { spotRect.style.opacity = '0'; }, 2400);
  }
  // 给顶上的角色切换条用：跳到她所在的地方、镜头跟着她、亮一下
  window.__houseFocus = function (options) {
    state.follow = true;
    updateFollowBtn();
    var keepWorld = options && options.keepWorld && window.__RealWorld && !realWorldFailed && QS.get('renderer') !== 'svg';
    setView(keepWorld ? 'world' : her.scene || 'world', true);
    if (usingRealWorld()) focusRealPosition();
    spotlightUntil = Date.now() + 4500;
    markHer();
    setTimeout(markHer, 4600);
    setTimeout(spotlight, 120);   // 等镜头切过去、她摆好位置再打光
    if (!her.scene) toast('她现在在「' + awayText() + '」，不在地图上');
  };
  var toastEl = null;
  function toast(text) {
    if (!toastEl) { toastEl = document.createElement('div'); toastEl.className = 'house-toast'; document.querySelector('.stage').appendChild(toastEl); }
    toastEl.textContent = text;
    toastEl.classList.add('on');
    clearTimeout(toast.t);
    toast.t = setTimeout(function () { toastEl.classList.remove('on'); }, 3200);
  }

  function setPose(name) {
    name = MOTION.swap[name] || name;
    // 坐到椅子 / 沙发 / 凳子 / 藤椅上：一律用她自己的侧坐图（有腿）；睡觉、躺床不算
    if (isSeat(her.on) && !her.walking && name !== '38-sleep-cheek') name = '47-sit-side';
    if (!name || her.pose === name) return;
    her.pose = name;
    var url = POSE_DIR + name + '.webp';
    var img = new Image();
    img.onload = function () {
      if (her.pose !== name) return;
      var r = img.naturalWidth / img.naturalHeight || 0.66;
      var w = HER_H * r;
      herImg.setAttribute('width', w.toFixed(1));
      herImg.setAttribute('x', (-w / 2).toFixed(1));
      herImg.setAttribute('href', url);
      if (usingRealInterior()) syncRealInterior();
    };
    img.onerror = function () { ERRS.push('立绘加载失败：' + name); paintErrors(); };
    img.src = url;
  }

  function herDepth() {
    var S = V();
    if (her.on && !S.world) { var f = furn(S, her.on); if (f && !f.hidden) return depthOf(f) + 0.05; }
    return her.x + her.y + 0.01;
  }
  // 只挪她自己在图层里的位置，不整层重排
  function placeHer() {
    if (usingRealInterior()) { herG.style.display = 'none'; syncRealInterior(); return; }
    if (usingRealWorld()) { herG.style.display = 'none'; syncRealHero(); if (realWorld && state.follow && her.scene === 'world') realWorld.trackAt(her.x, her.y); return; }
    var here = her.scene === view.id && her.scene != null;
    herG.style.display = here ? '' : 'none';
    if (!here) return;
    var k = herK();
    herBody.setAttribute('transform', 'scale(' + k + ')');
    markHer();
    var p = P(her.x, her.y, 0);
    // 街上跟着她：镜头慢慢追过去
    if (view.id === 'world' && state.follow && !pan.on) {
      cam.cx += (p[0] - cam.cx) * 0.12; cam.cy += (p[1] - 60 - cam.cy) * 0.12;
      fitView();
    }
    var lift = her.on ? 6 * k : 0;
    herG.setAttribute('transform', 'translate(' + p[0].toFixed(1) + ',' + (p[1] - lift).toFixed(1) + ')');
    layHer(p[0], p[1] - lift);
    insertByDepth(herG, herDepth());
  }

  // ── 睡觉：立绘只有站姿，躺床时把它横过来顺着床放，再盖上被子 ──
  // 床头在床的局部 x=0 一侧（见 house-art.js 的 bed 画法）；布置房间里床能转向，
  // 所以头脚位置按床的实际坐标和朝向现算，不写死。
  var herShadow = herBody.firstChild;
  var blanketG = el('g', { 'class': 'blanket' });
  herG.insertBefore(blanketG, bubbleG);
  // ── 坐着：立绘同样只有站姿（坐姿图自带一张白凳子），坐到椅子 / 沙发 / 懒人沙发上时
  //    把图从胯部裁开、只留上半身，再把胯部放到坐面高度 —— 腿看起来被椅子挡住，就是坐进去了 ──
  var seatClip = el('clipPath', { id: 'her-seat-clip' }, herG);
  var seatRect = el('rect', { x: -400, y: -HER_H, width: 800, height: HER_H }, seatClip);
  var SIT_CUT = { '46-sit-stool': 0.66, '47-sit-side': 0.64 };   // 坐姿图：裁在凳面；其它站姿：裁在胯部
  // 坐在椅子 / 沙发 / 凳子上（2026-10-31）：用她自己那张侧坐图，腿留着垂下来；
  // 图里自带的那张凳子用一块多边形遮掉（每个人凳子画的位置不一样，坐标是图内比例，量过）。
  // seat：图里她屁股坐的那条线（从上往下的比例），用来把坐面对齐到家具高度
  var SIT_ART = {
    deepseek: { seat: 0.655, cut: [[0.495, 0.66, 0.76, 1], [0.44, 0.66, 0.495, 0.78], [0.44, 0.93, 0.495, 1]] },
    claude: { seat: 0.555, cut: [[0.765, 0.6, 1, 1], [0.46, 0.925, 0.52, 1]] },
    gpt: { seat: 0.575, cut: [[0.355, 0.6, 0.405, 1], [0.345, 0.552, 0.48, 0.6], [0.47, 0.68, 0.492, 0.82]] },
    qwen: { seat: 0.555, cut: [[0.765, 0.54, 1, 1], [0.735, 0.72, 0.765, 1], [0.62, 0.845, 0.735, 1], [0.65, 0.79, 0.7, 0.845]] }
  };
  var sitArt = SIT_ART[MY_RIG] || SIT_ART.deepseek;
  var stoolMask = el('clipPath', { id: 'her-stool-mask', clipPathUnits: 'objectBoundingBox' }, herG);
  el('path', { 'clip-rule': 'evenodd', d: 'M0 0H1V1H0Z ' + sitArt.cut.map(function (r) { return 'M' + r[0] + ' ' + r[1] + 'H' + r[2] + 'V' + r[3] + 'H' + r[0] + 'Z'; }).join(' ') }, stoolMask);
  function isSeat(id) { return !!id && id !== 'bed'; }
  function seatHer() {
    var S = V();
    if (S.world || !her.on || her.on === 'bed' && her.pose === '38-sleep-cheek' || her.walking) return false;
    var f = furn(S, her.on);
    if (!f || f.hidden) return false;
    if (her.pose === '47-sit-side' && isSeat(her.on)) {
      // 整张侧坐图（带腿），只遮掉凳子；坐面对齐家具高度，脚自然落在家具前面的地上
      herImg.setAttribute('clip-path', 'url(#her-stool-mask)');
      var down = HER_H * (1 - sitArt.seat) - Math.max(0, (f.h || 14) - 6);
      herImg.setAttribute('transform', 'translate(0,' + down.toFixed(1) + ')');
      bubbleG.setAttribute('transform', 'translate(0,' + down.toFixed(1) + ')');
      herShadow.style.display = 'none';
      return true;
    }
    var cut = SIT_CUT[her.pose] || 0.58;
    seatRect.setAttribute('height', (HER_H * cut).toFixed(1));
    herImg.setAttribute('clip-path', 'url(#her-seat-clip)');
    // herG 的原点已经抬高了 6px（placeHer 里的 lift）；坐面在家具高度 h 处
    var drop = HER_H * (1 - cut) - Math.max(0, (f.h || 14) - 6);
    herImg.setAttribute('transform', 'translate(0,' + drop.toFixed(1) + ')');
    bubbleG.setAttribute('transform', 'translate(0,' + drop.toFixed(1) + ')');
    herShadow.style.display = 'none';
    return true;
  }
  function layHer(ox, oy) {
    var S = V();
    var f = !S.world && her.on === 'bed' && her.pose === '38-sleep-cheek' ? furn(S, 'bed') : null;
    blanketG.textContent = '';
    herImg.removeAttribute('clip-path');
    if (!f || f.hidden) {
      herImg.removeAttribute('transform');
      bubbleG.removeAttribute('transform');
      herShadow.style.display = '';
      seatHer();
      return;
    }
    var r = !!f.rot, W = r ? f.d : f.w, D = r ? f.w : f.d;
    function at(lx, ly, z) { var q = r ? [f.x + ly, f.y + lx] : [f.x + lx, f.y + ly]; var s = P(q[0], q[1], z); return [s[0] - ox, s[1] - oy]; }
    var head = at(0.42, D / 2, 21), feet = at(W - 0.18, D / 2, 21);
    var dx = head[0] - feet[0], dy = head[1] - feet[1];
    var ang = Math.atan2(dy, dx) * 180 / Math.PI + 90;            // 立绘「脚→头」本来朝正上方
    var s = Math.min(1, Math.hypot(dx, dy) / (HER_H * 0.92));
    herImg.setAttribute('transform', 'translate(' + feet[0].toFixed(1) + ',' + feet[1].toFixed(1) + ') rotate(' + ang.toFixed(1) + ') scale(' + s.toFixed(3) + ')');
    herShadow.style.display = 'none';
    // 被子：从腰部盖到床尾，顶面 + 看得见的两个侧面，再加一道翻折的被头
    var x0 = W * 0.46, x1 = W - 0.04, y0 = 0.05, y1 = D - 0.05, zt = 27, zb = 19;
    var pts = function (arr) { return arr.map(function (q) { return q[0].toFixed(1) + ',' + q[1].toFixed(1); }).join(' '); };
    el('polygon', { points: pts([at(x0, y1, zt), at(x1, y1, zt), at(x1, y1, zb), at(x0, y1, zb)]), fill: '#86b8d2' }, blanketG);
    el('polygon', { points: pts([at(x1, y0, zt), at(x1, y1, zt), at(x1, y1, zb), at(x1, y0, zb)]), fill: '#78a9c4' }, blanketG);
    el('polygon', { points: pts([at(x0, y0, zt), at(x1, y0, zt), at(x1, y1, zt), at(x0, y1, zt)]), fill: '#a9d1e6', stroke: '#8fbcd4', 'stroke-width': 0.6 }, blanketG);
    el('polygon', { points: pts([at(x0, y0, zt + 1), at(x0 + 0.26, y0, zt + 1), at(x0 + 0.26, y1, zt + 1), at(x0, y1, zt + 1)]), fill: '#eef7fb', stroke: '#cfe3ee', 'stroke-width': 0.6 }, blanketG);
    // 「zZ」冒在她头上，而不是原来站着时的头顶高度
    var top = -HER_H * herK() - 10;
    bubbleG.setAttribute('transform', 'translate(' + head[0].toFixed(1) + ',' + (head[1] - 14 - (top + 7)).toFixed(1) + ')');
  }

  // ── 让她活起来（2026-10-31）：走路一步一起伏、站着会呼吸会晃、坐着也不是一张贴纸 ──
  // 立绘本身是静态的，动作全靠 herMotion 这一层的位移 / 旋转 / 缩放（原点在脚底），节奏按 MOTION 里她自己的参数
  var animStart = performance.now();
  function animate(now) {
    var t = (now - animStart) / 1000, tr = '';
    if (herG.style.display !== 'none') {
      var lying = her.on === 'bed' && her.pose === '38-sleep-cheek';
      if (her.walking) {
        var w = MOTION.walk, ph = (her.stride || 0) / w.stride * Math.PI;   // 一步 = 半个周期
        var s = Math.abs(Math.sin(ph));
        var up = w.hop ? Math.pow(s, 0.55) * w.bob : s * w.bob;            // GPT 是蹦着走的
        var rot = (her.dir || 1) * w.lean + Math.sin(ph) * w.sway * 0.5;
        var sq = 1 - (1 - s) * 0.035 * (w.hop ? 1.7 : 1);                  // 落地那一下微微压扁
        tr = 'translate(0,' + (-up).toFixed(2) + ') rotate(' + rot.toFixed(2) + ') scale(' + (2 - sq).toFixed(3) + ',' + sq.toFixed(3) + ')';
        herShadow.setAttribute('rx', (18 - up * 0.7).toFixed(1));
      } else if (lying) {
        tr = 'translate(0,' + (Math.sin(t * 2 * Math.PI / 4.5) * 0.6).toFixed(2) + ')';   // 睡着了，只剩呼吸
      } else {
        var seated = !!her.on;
        var m = seated ? MOTION.sit : MOTION.idle, ang = t * 2 * Math.PI / m.period;
        var br = Math.sin(ang * 1.3) * m.breath;
        var sway = Math.sin(ang) * m.sway;
        var bx = seated ? 0 : Math.sin(ang * 0.5) * 1.2;                     // 重心在两只脚之间慢慢换
        var by = 0;
        if (!seated && m.bounce) by = -Math.max(0, Math.sin(ang * 2)) * m.bounce * (Math.sin(t * 0.7) > 0.3 ? 1 : 0.15);
        if (!seated && m.tap && Math.sin(t * 9) > 0.9 && Math.sin(t * 0.4) > 0.5) by = -0.9;   // 千问不耐烦地点脚
        tr = 'translate(' + bx.toFixed(2) + ',' + by.toFixed(2) + ') rotate(' + sway.toFixed(2) + ') scale(' + (1 - br * 0.4).toFixed(4) + ',' + (1 + br).toFixed(4) + ')';
        herShadow.setAttribute('rx', '18');
      }
    }
    herMotion.setAttribute('transform', tr);
    requestAnimationFrame(animate);
  }
  requestAnimationFrame(animate);

  // 站着闲下来时，隔一会儿换一个她自己的小动作（只在「没在做具体的事」时换）
  setInterval(function () {
    if (!her.placed || her.walking || her.traveling || her.on || !lastSt || !her.scene) return;
    if (Date.now() < state.react || runningChat() || (state.say.length && Date.now() < state.sayUntil)) return;
    var base = MOTION.swap[lastSt.pose] || lastSt.pose;
    if (base !== '17-hands-back' && MOTION.idles.indexOf(base) < 0) return;
    if (Math.random() < 0.4) return;
    var pool = MOTION.idles.filter(function (p) { return p !== her.pose; });
    setPose(pool[Math.floor(Math.random() * pool.length)]);
  }, 6000);

  function clip(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
  function wrap(s, n, maxLines) {
    var out = [], str = String(s || '').replace(/\s+/g, ' ').trim();
    while (str.length && out.length < maxLines) { out.push(str.slice(0, n)); str = str.slice(n); }
    if (str.length && out.length) out[out.length - 1] = out[out.length - 1].slice(0, n - 1) + '…';
    return out;
  }
  function setBubble(kind, text) {
    var top = -HER_H * herK() - 10;
    var key = kind + '|' + text + '|' + top;
    if (bubbleG.getAttribute('data-key') === key) return;
    bubbleG.setAttribute('data-key', key);
    bubbleG.textContent = '';
    bubbleG.setAttribute('class', 'bubble ' + (kind || ''));
    if (!kind) return;
    if (kind === 'typing') {
      el('rect', { x: -24, y: top - 24, width: 48, height: 22, rx: 11 }, bubbleG);
      var dots = el('g', { 'class': 'typing' }, bubbleG);
      [-10, 0, 10].forEach(function (dx) { el('circle', { cx: dx, cy: top - 13, r: 3 }, dots); });
      poly(bubbleG, [[-5, top - 3], [5, top - 3], [0, top + 4]], '#ffffff');
      return;
    }
    var lines = wrap(text, 14, 3);
    var wpx = Math.max(40, Math.max.apply(null, lines.map(function (l) { return l.length; })) * 13 + 20);
    var hpx = lines.length * 17 + 12;
    el('rect', { x: -wpx / 2, y: top - hpx, width: wpx, height: hpx, rx: 9 }, bubbleG);
    poly(bubbleG, [[-5, top - 0.5], [5, top - 0.5], [0, top + 7]], kind === 'chat' ? '#eafaff' : 'rgba(255,255,255,.9)');
    lines.forEach(function (l, i) {
      var t = el('text', { x: 0, y: top - hpx + 19 + i * 17, 'text-anchor': 'middle' }, bubbleG);
      t.textContent = l;
    });
  }

  // 站位 → 当前坐标（跟着家具走）
  function spotPos(S, key) {
    var D = S.D, s = D.spots[key] || D.spots[(D.roomDefault || {})[(D.rooms || [{}])[0].id]] || { x: D.W / 2, y: D.H / 2, room: '' };
    if (s.f) {
      var f = furn(S, s.f), d0 = S.DEF[s.f];
      if (f && f.hidden) {
        var fb = (D.roomDefault || {})[s.room];
        return fb && fb !== key ? spotPos(S, fb) : { x: D.W / 2, y: D.H / 2, room: s.room, on: null, fid: null };
      }
      if (f) {
        var x = f.x + (s.x - d0.x), y = f.y + (s.y - d0.y);
        return { x: x, y: y, room: roomAt(S, x, y) || s.room, on: s.on || null, fid: s.f };
      }
    }
    return { x: s.x, y: s.y, room: s.room, on: s.on || null, fid: null };
  }

  // ── 找路：网格 BFS，绕开家具/隔断（室内）或楼和江（街上），再拉直 ──
  function blockedFn(S, skip) {
    var D = S.D;
    if (S.world) {
      // 江里不能走，桥上可以
      var inR = function (r, px, py, m) { return px > r.x - m && px < r.x + r.w + m && py > r.y - m && py < r.y + r.d + m; };
      var water = D.ground.filter(function (g0) { return g0.kind === 'water'; }), bridges = D.ground.filter(function (g0) { return g0.kind === 'bridge'; });
      return function (px, py) {
        if (px < 0.1 || py < 0.1 || px > D.W - 0.1 || py > D.H - 0.1) return true;
        if (water.some(function (r) { return inR(r, px, py, 0.15); }) && !bridges.some(function (r) { return inR({ x: r.x + 0.4, y: r.y - 0.3, w: r.w - 0.8, d: r.d + 0.6 }, px, py, 0); })) return true;
        for (var i = 0; i < D.buildings.length; i++) {
          var b = D.buildings[i];
          if (px > b.x - 0.08 && px < b.x + b.w + 0.08 && py > b.y - 0.08 && py < b.y + b.d + 0.08) return true;
        }
        return false;
      };
    }
    return function (px, py) {
      if (px < 0.15 || py < 0.15 || px > D.W - 0.15 || py > D.H - 0.15) return true;
      for (var i = 0; i < S.FURN.length; i++) {
        var f = S.FURN[i];
        if (f.hidden || f.h <= 1 || f.walk || f.kind === 'clothesline' || skip[f.id]) continue;
        if (px > f.x - 0.12 && px < f.x + f.w + 0.12 && py > f.y - 0.12 && py < f.y + f.d + 0.12) return true;
      }
      for (var j = 0; j < D.partitions.length; j++) {
        var p = D.partitions[j];
        var along = p.ax === 'x' ? py : px, across = p.ax === 'x' ? px : py;
        if (Math.abs(across - p.at) > 0.18) continue;
        if (along < p.from - 0.05 || along > p.to + 0.05) continue;
        if (p.gap && along > p.gap[0] + 0.1 && along < p.gap[1] - 0.1) continue;
        return true;
      }
      return false;
    };
  }
  function findPath(S, from, to, skip) {
    var D = S.D, G = S.world ? 2 : 4, blocked = blockedFn(S, skip);
    var nx = Math.round(D.W * G), ny = Math.round(D.H * G);
    function cell(v, n) { return Math.max(0, Math.min(n - 1, Math.floor(v * G))); }
    var si = cell(from.x, nx), sj = cell(from.y, ny), gi = cell(to.x, nx), gj = cell(to.y, ny);
    var block = new Uint8Array(nx * ny), prev = new Int32Array(nx * ny).fill(-1), i, j;
    for (j = 0; j < ny; j++) for (i = 0; i < nx; i++) block[j * nx + i] = blocked((i + 0.5) / G, (j + 0.5) / G) ? 1 : 0;
    block[sj * nx + si] = 0; block[gj * nx + gi] = 0;
    function free(x, y) { var ci = cell(x, nx), cj = cell(y, ny); return !block[cj * nx + ci]; }
    function lineClear(a, b) {
      var n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (0.5 / G));
      for (var k = 1; k < n; k++) if (!free(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n)) return false;
      return true;
    }
    var start = sj * nx + si, goal = gj * nx + gi, q = [start], head = 0, found = start === goal;
    prev[start] = start;
    var N = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    while (head < q.length && !found) {
      var c = q[head++], ci = c % nx, cj = (c - ci) / nx;
      for (var k = 0; k < 8; k++) {
        var ni = ci + N[k][0], nj = cj + N[k][1];
        if (ni < 0 || nj < 0 || ni >= nx || nj >= ny) continue;
        var nIdx = nj * nx + ni;
        if (block[nIdx] || prev[nIdx] !== -1) continue;
        if (k >= 4 && (block[cj * nx + ni] || block[nj * nx + ci])) continue;   // 斜着走不抄墙角
        prev[nIdx] = c; q.push(nIdx);
        if (nIdx === goal) { found = true; break; }
      }
    }
    if (!found) return [[to.x, to.y]];
    var cells = [], cur = goal;
    while (cur !== start) { cells.unshift(cur); cur = prev[cur]; }
    var raw = [[from.x, from.y]].concat(cells.slice(0, -1).map(function (c0) {
      var ci0 = c0 % nx; return [(ci0 + 0.5) / G, ((c0 - ci0) / nx + 0.5) / G];
    }), [[to.x, to.y]]);
    var out = [], at = 0;
    while (at < raw.length - 1) {
      var far = at + 1;
      for (var m = raw.length - 1; m > at + 1; m--) if (lineClear(raw[at], raw[m])) { far = m; break; }
      out.push(raw[far]); at = far;
    }
    return out;
  }

  // 下一帧：页面在后台时 requestAnimationFrame 会停，用定时器兜底，她不会卡在半路
  function nextFrame(fn) {
    var fired = false;
    function go() { if (fired) return; fired = true; fn(performance.now()); }
    requestAnimationFrame(go);
    setTimeout(go, 80);
  }

  // 在某个场景里走到 tgt；正在看这个场景就一步步走，没在看就直接到
  function walkTo(S, tgt, finalPose, done) {
    var token = her.token;
    var skip = {};
    if (her.on) skip[her.on] = 1;
    if (her.fid) skip[her.fid] = 1;
    if (tgt.on) skip[tgt.on] = 1;
    if (tgt.fid) skip[tgt.fid] = 1;
    function arrive() {
      her.walking = false;
      her.x = tgt.x; her.y = tgt.y; her.on = tgt.on || null; her.fid = tgt.fid || null;
      if (tgt.room) her.room = tgt.room;
      setPose(finalPose);
      placeHer();
      if (done) done();
    }
    if (view.id !== S.id) { arrive(); return; }
    var path = findPath(S, { x: her.x, y: her.y }, tgt, skip);
    her.on = null;
    her.walking = true;
    var speed = (S.world ? WALK_OUT : WALK_IN) * MOTION.walk.speed;
    var last = performance.now();
    function step(now) {
      if (token !== her.token) return;
      if (view.id !== S.id) { arrive(); return; }
      var dt = Math.min(0.25, (now - last) / 1000); last = now;
      var goal = path[0];
      var dx = goal[0] - her.x, dy = goal[1] - her.y, dist = Math.hypot(dx, dy);
      var mv = speed * dt;
      if (dist > 0.02) setPose((dx - dy) >= 0 ? '24-walk-right' : '23-walk-left');
      her.stride = (her.stride || 0) + Math.min(mv, dist); her.dir = (dx - dy) >= 0 ? 1 : -1;
      if (dist <= mv) { her.x = goal[0]; her.y = goal[1]; path.shift(); }
      else { her.x += dx / dist * mv; her.y += dy / dist * mv; }
      placeHer();
      if (path.length) { nextFrame(step); return; }
      arrive();
    }
    nextFrame(step);
  }

  // ── 出门 / 回家 / 换地方：出这扇门 → 街上走过去 → 进那扇门 ────
  function farPt(p) { return !!p && (p.x < -0.5 || p.x > WD.W + 0.5 || p.y < -0.5 || p.y > WD.H + 0.5); }
  function METRO_GATE() { var p = WD.places.plaza; return p ? { x: p.spot[0], y: p.spot[1] } : { x: BUS_STOP.x, y: BUS_STOP.y }; }
  // ── 第一人称进出门（2026-11-04）：街上走到门口 → 店里 / 家里从门口往里走；屋里走回门口 → 回到街上门外，背对着门 ──
  function fpWalkIn(id) {
    if (!scene(id)) return;
    if (realWorld && realWorld.fp) realWorld.fpExit();
    state.follow = false; updateFollowBtn();
    setView(id);
    var tries = 0;
    (function go() { if (realInterior && usingRealInterior() && view.id === id) { realInterior.choose('fp'); return; } if (++tries < 30) setTimeout(go, 120); })();
  }
  function fpWalkOut(id) {
    if (realInterior && realInterior.fp) realInterior.fpExit();
    var p0 = WD.places[id], b = WD.buildings.filter(function (o) { return o.id === id; })[0];
    setView('world');
    if (!p0 || !p0.door) return;
    var dx = 0, dy = 1;
    if (b) { dx = p0.door[0] - (b.x + b.w / 2); dy = p0.door[1] - (b.y + b.d / 2); var l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l; }
    var sx = p0.door[0] + dx * .5, sy = p0.door[1] + dy * .5, tries = 0;
    (function go() { if (realWorld && usingRealWorld() && view.id === 'world') { realWorld.fpEnterAt(sx, sy, sx + dx * 5, sy + dy * 5, true); return; } if (++tries < 40) setTimeout(go, 150); })();
  }
  function worldDoor(id) {
    var p = WD.places[id];
    if (!p) return { x: BUS_STOP.x, y: BUS_STOP.y };
    var pt = p.door || p.spot;
    return { x: pt[0], y: pt[1] };
  }
  function travel(tgt, pose) {
    var token = ++her.token;
    her.traveling = true; her.dest = tgt.scene;
    var from = her.scene, legs = [];
    function leg(sceneId, start, to, legPose) {
      legs.push(function (next) {
        her.scene = sceneId;
        if (start) { her.x = start.x; her.y = start.y; her.on = null; her.fid = null; }
        if (state.follow && view.id !== sceneId) setView(sceneId, true);
        else placeHer();
        refreshHerUi();
        walkTo(scene(sceneId), to, legPose, function () { setTimeout(next, view.id === sceneId ? 250 : 0); });
      });
    }
    if (from && from !== 'world') leg(from, null, spotPos(scene(from), 'door'), '17-hands-back');
    var startW = from === 'world' ? null : from ? worldDoor(from) : BUS_STOP;
    var endW = tgt.scene === 'world' ? tgt : tgt.scene ? worldDoor(tgt.scene) : BUS_STOP;
    // 城外新地区离得远：先走到地铁口，坐车过去直接出现在那里；回来也是从地铁口出来再走回去（地图网格外面没法找路）
    var wPose = tgt.scene === 'world' ? pose : '17-hands-back', curW = startW || { x: her.x, y: her.y };
    if (farPt(curW) && farPt(endW)) leg('world', endW, endW, wPose);
    else if (farPt(endW)) { leg('world', startW, METRO_GATE(), '17-hands-back'); leg('world', endW, endW, wPose); }
    else if (farPt(curW)) leg('world', METRO_GATE(), endW, wPose);
    else leg('world', startW, endW, wPose);
    if (tgt.scene && tgt.scene !== 'world') leg(tgt.scene, spotPos(scene(tgt.scene), 'door'), tgt, pose);
    function run() {
      if (token !== her.token) return;
      if (!legs.length) {
        her.traveling = false;
        if (!tgt.scene) { her.scene = null; placeHer(); }
        if (view.id === 'home' || view.id === 'world') rebuildObjects();   // 门口的牌子、她家窗户的灯
        apply();
        return;
      }
      legs.shift()(run);
    }
    run();
  }

  // ── 她此刻该在哪、什么姿势、头上说什么 ──────────────────────
  function homeRoomIdOf(name) {
    if (!name) return '';
    var pl = (sched().places || []).filter(function (p0) { return p0.kind === 'home' && p0.name === name; })[0];
    if (pl && roomById(scene('home'), pl.id)) return pl.id;
    var rs = HOME.rooms;
    for (var i = 0; i < rs.length; i++) if (rs[i].name === name) return rs[i].id;
    return '';
  }
  function placeIdOf(name) {
    if (!name) return '';
    var pl = (sched().places || []).filter(function (p0) { return p0.kind !== 'home' && p0.name === name; })[0];
    if (pl) return pl.id;
    for (var k in PLACES) if (PLACES[k].name === name) return k;
    return '';
  }
  function matchRule(title) {
    var s = String(title || '');
    for (var i = 0; i < HOME.activityRules.length; i++) if (HOME.activityRules[i][0].test(s)) return HOME.activityRules[i];
    return null;
  }
  function chatLabel(chatKey) {
    var k = String(chatKey || '');
    if (/^group/.test(k)) return '群聊';
    if (/^private/.test(k)) return '私聊';
    return '消息';
  }
  function runningChat() {
    var now = Date.now(), live = null;
    Object.keys(state.running).forEach(function (id) {
      if (now - state.running[id].at > 180000) delete state.running[id];   // 漏了 session-end 也别一直打字
      else live = state.running[id];
    });
    return live;
  }
  function awayText() { var c = sched().current; return (c && c.at) || '外面'; }

  // place：'home' / 某家店的 id / 'world'（街上的室外地点）/ null（去了地图外面）
  function desired() {
    var d = sched(), cur = d.current || null, h = hourNow();
    var st = { place: 'home', spotKey: 'roomMid', pose: '17-hands-back', bubble: null, text: '', where: '' };
    if (cur) {
      var roomId = homeRoomIdOf(cur.at), rule = matchRule(cur.title);
      if (roomId || (!cur.at && cur.tag !== 'out')) {
        var key = rule && rule[1];
        if (!roomId) key = key || 'roomMid';
        else if (!key || HOME.spots[key].room !== roomId) key = HOME.roomDefault[roomId];
        st.spotKey = key;
        if (rule) st.pose = rule[2];
      } else {
        var pid = placeIdOf(cur.at), wp0 = pid && WD.places[pid];
        if (pid && PLACES[pid]) { st.place = pid; st.spotKey = PLACES[pid].herSpot; st.pose = PLACES[pid].herPose; }
        else if (wp0 && wp0.outdoor) { st.place = 'world'; st.worldId = pid; st.pose = wp0.pose; }
        else { st.place = null; }
        st.where = cur.at || '外面';
      }
      st.bubble = 'dim'; st.text = cur.title;
    } else if (h >= 23.5 || h < 7) {
      st.spotKey = 'bed'; st.pose = '38-sleep-cheek'; st.bubble = 'dim'; st.text = 'zZ';
    } else {
      st.spotKey = 'couch'; st.pose = '45-hug-cushion'; st.bubble = 'dim'; st.text = '就是待着';
    }

    // QQ：有人在等她回 → 在家就去电脑前打字，在外面就掏手机；刚发出去的话冒在头上
    var chat = runningChat();
    var saying = state.say.length && Date.now() < state.sayUntil;
    if ((chat || saying) && st.place === 'home') { st.spotKey = 'desk'; st.pose = '46-sit-stool'; }
    else if (chat && st.place) st.pose = '16-lean-listen';
    if (chat) { st.bubble = 'typing'; st.text = ''; }
    if (saying) { st.bubble = 'chat'; st.text = state.say[0]; }

    // 点她一下：挥挥手
    if (Date.now() < state.react && st.place) {
      st.pose = state.reactPose || '01-wave';
      if (!chat && !saying) { st.bubble = 'dim'; st.text = state.reactText || '嗯？'; }
    }
    return st;
  }
  function targetOf(st) {
    if (st.place === null) return { scene: null };
    if (st.place === 'world') { var sp = WD.places[st.worldId].spot; return { scene: 'world', x: sp[0], y: sp[1], on: null, fid: null }; }
    var t = spotPos(scene(st.place), st.spotKey);
    t.scene = st.place;
    return t;
  }

  var lastSt = null;
  function apply() {
    var st = desired(), tgt = targetOf(st);
    lastSt = st;
    var wasScreen = state.screenOn;
    state.screenOn = tgt.scene === 'home' && st.spotKey === 'desk' && st.pose === '46-sit-stool';
    if (wasScreen !== state.screenOn && her.placed && view.id === 'home') rebuildObjects();   // 屏幕亮/灭要重画书桌

    if (!her.placed) {
      // 页面刚打开：她直接在该在的地方；默认就看她在的那个场景
      her.placed = true;
      her.scene = tgt.scene;
      if (tgt.scene) { her.x = tgt.x; her.y = tgt.y; her.on = tgt.on || null; her.fid = tgt.fid || null; }
      her.spotKey = st.spotKey;
      setPose(st.pose);
      setView(tgt.scene || 'home', true);
    } else if (her.traveling) {
      if (her.dest !== tgt.scene) travel(tgt, st.pose);
    } else if (her.scene !== tgt.scene) {
      travel(tgt, st.pose);
    } else if (tgt.scene) {
      var moved = Math.hypot(tgt.x - her.x, tgt.y - her.y) > 0.05;
      her.spotKey = st.spotKey;
      if (moved && tgt.scene === 'world' && (farPt(tgt) || farPt(her))) travel(tgt, st.pose);
      else if (moved) { her.token++; walkTo(scene(tgt.scene), tgt, st.pose, apply); }
      else if (!her.walking) { her.on = tgt.on || null; her.fid = tgt.fid || null; setPose(st.pose); placeHer(); }
    }
    refreshHerUi();
  }
  function refreshHerUi() {
    var st = lastSt || desired(), cur = sched().current || null;
    setBubble(her.walking && st.bubble === 'dim' ? null : st.bubble, st.text);
    herTitle.textContent = cur ? cur.title : '她';
    var where;
    if (her.traveling) where = '在路上 · 去' + (st.where || '家');
    else if (st.place === null) where = '出门了 · ' + st.where;
    else if (st.place === 'home') where = '在「' + ((roomById(scene('home'), spotPos(scene('home'), st.spotKey).room) || {}).name || '家') + '」';
    else where = '在「' + (st.where || (sceneData(st.place) || {}).name || '外面') + '」';
    $('now-where').textContent = where;
    $('now-what').textContent = cur ? cur.title : (st.text || '就是待着');
    $('now-sense').textContent = cur && (cur.sensory || cur.mood) ? '—— ' + [cur.sensory, cur.mood].filter(Boolean).join(' · ') : '';
    $('real-world-person-name').textContent = herName + ' · ' + where;
    $('real-world-story-title').textContent = cur ? cur.title : (st.text || '就是待着');
    $('real-world-story-copy').textContent = cur ? [cur.sensory, cur.mood].filter(Boolean).join(' · ') : (her.scene ? '点建筑进入室内，或去找她。' : '她正在地图外，回来后会出现在街区。');
    syncRealHero();
    syncRealInterior();
    var chat = runningChat(), chip = $('chat-chip');
    if (chat) { chip.hidden = false; chip.textContent = (her.scene === 'home' ? '在电脑前回' : '拿手机回') + chatLabel(chat.chatKey); }
    else chip.hidden = true;
    drawLights();
  }

  // ── 看哪个场景、镜头 ───────────────────────────────────────
  // 换场景（家 ↔ 街区 ↔ 店里）时交叉淡化：把旧画面拍一张「残影」盖在上面慢慢淡掉，新画面在底下直接画好
  var viewShown = false;
  function ghostFade() {
    if (usingRealWorld() || usingRealInterior()) return;
    if (!viewShown || !svg.parentNode) return;
    var ghost = svg.cloneNode(true);
    ghost.removeAttribute('id');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;opacity:1;transition:opacity .38s ease;' + (svg.style.background ? 'background:' + svg.style.background : '');
    svg.parentNode.appendChild(ghost);
    setTimeout(function () { ghost.style.opacity = '0'; }, 30);   // 不用 rAF：后台时会停
    setTimeout(function () { ghost.remove(); }, 450);
  }
  function setView(id, auto) {
    if (!scene(id)) return;
    if (view.id !== id) ghostFade();
    viewShown = true;
    if (!auto && id !== her.scene) state.follow = false;    // 自己逛到别处去了，就不再自动跟着她
    view.id = id;
    if (state.editing) toggleEdit(false);
    select(null);
    card.hidden = true;
    var S = V();
    $('scene-name').textContent = S.world ? '街区' : S.D.name;
    realVisibility();
    if (S.world) ensureRealWorld();
    $('scene-sub').textContent = S.world ? (usingRealWorld() ? '写实街景 · 点店进去' : '拖动看看，滚轮缩放，点店进去') : S.id === 'home' ? '她住的地方' : usingRealInterior() ? '店内实景 · 点物件看看' : '点人、点东西看看';
    $('btn-world').textContent = S.world ? '回她家' : '街区地图';
    $('btn-edit').hidden = S.world;
    $('zoom').hidden = !S.world;
    document.body.classList.toggle('in-world', S.world);
    updateFollowBtn();
    if (S.world) {
      var focus = her.scene === 'world' ? { x: her.x, y: her.y } : her.scene ? worldDoor(her.scene) : BUS_STOP;
      var c = P(focus.x, focus.y, 0);
      cam.cx = c[0]; cam.cy = c[1] - 60; cam.z = cam.z && cam.z !== 1 ? cam.z : 0.9;
    }
    fitView();
    drawStatic();
    rebuildObjects();
    renderDrawer();
    refreshHerUi();
  }
  function fitView() {
    var S = V(), D = S.D;
    if (usingRealInterior()) { if (realInterior) realInterior.resize(); return; }
    if (S.world && usingRealWorld()) { if (realWorld) realWorld.resize(); return; }
    if (S.world) {
      // 镜头别跑出城外：中心限制在原地图（加一点余量）的范围里，缩小也有下限（城外那圈只有 22 格宽）
      cam.z = Math.max(0.55, cam.z);
      var r = svg.getBoundingClientRect(), vw = (r.width || 800) / cam.z, vh = (r.height || 500) / cam.z;
      // 画面四个角换算回地面格子坐标，都得落在城外那圈的范围里；超了就把镜头往地图中心拉，还不行就放大一点
      var o = D.outer;
      if (o) {
        var toGrid = function (sx, sy) { var a = sx / (A.TW / 2), b = sy / (A.TH / 2); return [(a + b) / 2, (b - a) / 2]; };
        var inside = function () {
          return [[-1, -1], [1, -1], [-1, 1], [1, 1]].every(function (s) {
            var q = toGrid(cam.cx + s[0] * vw / 2, cam.cy + s[1] * vh / 2 + (s[1] < 0 ? 180 : 0));   // 上沿留 180px 给楼的高度
            return q[0] > o.x0 + 0.5 && q[0] < o.x1 - 0.5 && q[1] > o.y0 + 0.5 && q[1] < o.y1 - 0.5;
          });
        };
        var mid = P(D.W / 2, D.H / 2, 0);
        for (var it = 0; it < 40 && !inside(); it++) {
          if (it > 25) { cam.z *= 1.06; vw = (r.width || 800) / cam.z; vh = (r.height || 500) / cam.z; }
          cam.cx += (mid[0] - cam.cx) * 0.12; cam.cy += (mid[1] - cam.cy) * 0.12;
        }
      }
      svg.setAttribute('viewBox', [cam.cx - vw / 2, cam.cy - vh / 2, vw, vh].map(function (v) { return v.toFixed(1); }).join(' '));
      return;
    }
    var x0 = P(0, D.H, 0)[0] - 40, x1 = P(D.W, 0, 0)[0] + 40;
    var y0 = P(0, 0, D.WALL_H)[1] - 60, y1 = P(D.W, D.H, -A.BASE)[1] + 30;
    svg.setAttribute('viewBox', [x0, y0, x1 - x0, y1 - y0].join(' '));
  }
  function updateFollowBtn() {
    var b = $('btn-follow');
    b.setAttribute('aria-pressed', String(state.follow));
    b.textContent = state.follow ? '跟着她' : '去找她';
  }

  // ── 点击：她、人、家具、墙上的东西、房间、街上的楼 ─────────────
  var card = $('card');
  function placeCard(ev, html) {
    card.innerHTML = html;
    card.hidden = false;
    var sr = $('stage').getBoundingClientRect();
    var x = ev.clientX - sr.left + 14, y = ev.clientY - sr.top + 14;
    var cw = card.offsetWidth, ch = card.offsetHeight;
    if (x + cw > sr.width - 8) x = ev.clientX - sr.left - cw - 14;
    if (y + ch > sr.height - 8) y = sr.height - ch - 8;
    card.style.left = Math.max(8, x) + 'px';
    card.style.top = Math.max(8, y) + 'px';
  }
  function placeOf(id) { return (sched().places || []).filter(function (p0) { return p0.id === id; })[0] || null; }
  function tracesFor(name) {
    return (sched().traces || []).filter(function (t) { return name && (t.indexOf(name) >= 0 || t.indexOf(name.replace(/^一盆|^几盆/, '')) >= 0); });
  }
  function cardHtml(placeId, title, sub) {
    var pl = placeOf(placeId);
    var anchors = pl && pl.anchors && pl.anchors.length ? pl.anchors : [];
    var anchor = anchors.length ? anchors[Math.floor(Math.random() * anchors.length)] : '';
    var tr = tracesFor(title);
    return '<h3>' + esc(title || (pl && pl.name) || '') + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</h3>' +
      (pl && pl.note ? '<p>' + esc(pl.note) + '</p>' : '') +
      (anchor ? '<p class="dim">' + esc(anchor) + '</p>' : '') +
      tr.map(function (t) { return '<p class="trace">' + esc(t) + '</p>'; }).join('');
  }
  // 室内的卡片：家里按房间，店里按店
  function interiorCard(S, x, y, title) {
    if (S.id === 'home') { var rid = roomAt(S, x, y) || 'room'; return cardHtml(rid, title, (roomById(S, rid) || {}).name); }
    return cardHtml(S.id, title, S.D.name);
  }

  svg.addEventListener('click', function (ev) {
    if (drag.moved || pan.moved) { drag.moved = false; pan.moved = false; return; }
    var t = ev.target, S = V();
    var herHit = t.closest && t.closest('#her');
    var f = t.closest && t.closest('.fur');
    var wi = t.closest && t.closest('.wall-item');
    var rf = t.closest && t.closest('.room-floor');
    var npc = t.closest && t.closest('.npc-hit');
    var bld = t.closest && t.closest('.bld');
    if (state.editing) {
      if (f) select(f.getAttribute('data-id')); else select(null);
      return;
    }
    if (herHit) {
      var cur = sched().current;
      state.react = Date.now() + 2600;
      state.reactPose = Math.random() < 0.5 ? '01-wave' : '30-shy-sleeve';
      state.reactText = cur ? [cur.sensory, cur.mood].filter(Boolean).join(' · ') || '嗯？' : '嗯？';
      card.hidden = true;
      apply();
      setTimeout(apply, 2700);
      return;
    }
    if (bld) {
      var pid = bld.getAttribute('data-place');
      if (scene(pid)) { setView(pid); return; }
      var bd = WD.buildings.filter(function (b0) { return b0.id === pid; })[0];   // 住宅楼之类：不进去，弹个卡片
      placeCard(ev, '<h3>' + esc(bd ? bd.name : pid) + '<small>街区</small></h3><p class="dim">别人住的地方，不进去打扰了</p>');
      return;
    }
    if (npc && npc.__npc) {
      var n = npc.__npc;
      placeCard(ev, '<h3>' + esc(n.who) + '<small>' + esc(S.D.name) + '</small></h3>' + (n.note ? '<p>' + esc(n.note) + '</p>' : ''));
      return;
    }
    if (f) {
      var fo = furn(S, f.getAttribute('data-id'));
      placeCard(ev, interiorCard(S, fo.x + fo.w / 2, fo.y + fo.d / 2, fo.name));
      return;
    }
    if (wi) {
      var it = S.D.wallItems.filter(function (w) { return w.id === wi.getAttribute('data-wall'); })[0];
      if (it) placeCard(ev, S.id === 'home' ? cardHtml(it.room, it.name || '窗户', (roomById(S, it.room) || {}).name) : cardHtml(S.id, it.name || '窗户', S.D.name));
      return;
    }
    if (rf) {
      var rid = rf.getAttribute('data-room');
      placeCard(ev, S.id === 'home' ? cardHtml(rid, '', '') : cardHtml(S.id, S.D.name, ''));
      return;
    }
    card.hidden = true;
  });
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') { card.hidden = true; select(null); } });

  // ── 街区：拖动平移、滚轮缩放 ───────────────────────────────
  var pan = { on: false, sx: 0, sy: 0, cx: 0, cy: 0, moved: false };
  function zoomBy(f, clientX, clientY) {
    if (usingRealWorld()) { if (realWorld) realWorld.zoom(f); return; }
    var r = svg.getBoundingClientRect();
    var nz = Math.max(0.55, Math.min(2.2, cam.z * f));
    if (clientX != null) {
      var mx = (clientX - r.left - r.width / 2) / cam.z, my = (clientY - r.top - r.height / 2) / cam.z;
      cam.cx += mx - mx * cam.z / nz; cam.cy += my - my * cam.z / nz;
    }
    cam.z = nz;
    fitView();
  }
  svg.addEventListener('wheel', function (ev) {
    if (!V().world) return;
    ev.preventDefault();
    zoomBy(ev.deltaY < 0 ? 1.12 : 1 / 1.12, ev.clientX, ev.clientY);
  }, { passive: false });
  $('zoom-in').addEventListener('click', function () { zoomBy(1.2); });
  $('zoom-out').addEventListener('click', function () { zoomBy(1 / 1.2); });

  // ── 布置模式（室内）：拖动、旋转、收起 ─────────────────────────
  var drag = { id: null, sx: 0, sy: 0, ox: 0, oy: 0, moved: false, raf: 0 };
  function toGrid(ev) {
    var pt = svg.createSVGPoint(); pt.x = ev.clientX; pt.y = ev.clientY;
    var p = pt.matrixTransform(svg.getScreenCTM().inverse());
    return { x: (p.x / (TW / 2) + p.y / (TH / 2)) / 2, y: (p.y / (TH / 2) - p.x / (TW / 2)) / 2 };
  }
  function snap(v) { return Math.round(v * 4) / 4; }
  function clampF(f) {
    var D = V().D;
    f.x = Math.max(0, Math.min(D.W - f.w, f.x));
    f.y = Math.max(0, Math.min(D.H - f.d, f.y));
  }
  svg.addEventListener('pointerdown', function (ev) {
    var S = V();
    if (S.world) {
      pan.on = true; pan.moved = false; pan.sx = ev.clientX; pan.sy = ev.clientY; pan.cx = cam.cx; pan.cy = cam.cy;
      svg.setPointerCapture(ev.pointerId);
      return;
    }
    if (!state.editing) return;
    var g = ev.target.closest && ev.target.closest('.fur');
    if (!g) return;
    var f = furn(S, g.getAttribute('data-id'));
    var p = toGrid(ev);
    drag.id = f.id; drag.sx = p.x; drag.sy = p.y; drag.ox = f.x; drag.oy = f.y; drag.moved = false;
    svg.setPointerCapture(ev.pointerId);
    select(f.id);
  });
  svg.addEventListener('pointermove', function (ev) {
    if (pan.on) {
      var dx = ev.clientX - pan.sx, dy = ev.clientY - pan.sy;
      if (Math.abs(dx) + Math.abs(dy) > 4 && !pan.moved) { pan.moved = true; state.follow = false; updateFollowBtn(); }
      cam.cx = pan.cx - dx / cam.z; cam.cy = pan.cy - dy / cam.z;
      fitView();
      return;
    }
    if (!drag.id) return;
    var S = V(), p = toGrid(ev), f = furn(S, drag.id);
    var nx = snap(drag.ox + p.x - drag.sx), ny = snap(drag.oy + p.y - drag.sy);
    if (nx === f.x && ny === f.y) return;
    f.x = nx; f.y = ny; clampF(f);
    drag.moved = true;
    if (!drag.raf) drag.raf = requestAnimationFrame(function () { drag.raf = 0; rebuildObjects(); markDragging(); });
  });
  function endDrag() {
    if (pan.on) { pan.on = false; return; }
    if (!drag.id) return;
    var moved = drag.moved;
    drag.id = null;
    if (moved) { saveLayout(V()); rebuildObjects(); snapHer(); }
  }
  svg.addEventListener('pointerup', endDrag);
  svg.addEventListener('pointercancel', endDrag);
  function markDragging() {
    var n = L.objects.querySelector('.fur[data-id="' + drag.id + '"]');
    if (n) n.classList.add('dragging');
  }
  // 家具挪了以后她直接跟到新位置（不用走）
  function snapHer() {
    if (her.scene !== view.id || her.traveling || !lastSt || V().world) { apply(); return; }
    var t = targetOf(lastSt);
    if (t.scene === view.id) { her.token++; her.walking = false; her.x = t.x; her.y = t.y; her.on = t.on || null; her.fid = t.fid || null; }
    apply();
  }

  function select(id) {
    state.selected = id;
    if (realInterior && usingRealInterior()) realInterior.setSelected(id);
    L.objects.querySelectorAll('.fur').forEach(function (n) { n.classList.toggle('selected', n.getAttribute('data-id') === id); });
    var S = V(), f = id && !S.world && furn(S, id);
    $('edit-sel').hidden = !f;
    if (f) $('edit-sel-name').textContent = f.name;
  }
  function renderDrawer() {
    var box0 = $('drawer'), S = V(); box0.textContent = '';
    if (S.world) return;
    S.FURN.filter(function (f) { return f.hidden; }).forEach(function (f) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'btn'; b.textContent = '摆出' + f.name;
      b.addEventListener('click', function () { f.hidden = false; saveLayout(S); rebuildObjects(); renderDrawer(); snapHer(); });
      box0.appendChild(b);
    });
  }
  function toggleEdit(on) {
    state.editing = on;
    if (realInterior && usingRealInterior()) realInterior.setEditing(on);
    document.body.classList.toggle('editing', on);
    var b = $('btn-edit');
    b.setAttribute('aria-pressed', String(on));
    b.textContent = on ? '布置好了' : '布置房间';
    $('edit-bar').hidden = !on;
    card.hidden = true;
    if (!on) select(null);
  }
  $('btn-edit').addEventListener('click', function () { toggleEdit(!state.editing); });
  $('btn-world').addEventListener('click', function () { setView(view.id === 'world' ? 'home' : 'world'); });
  $('btn-follow').addEventListener('click', function () { window.__houseFocus(); });
  $('btn-rot').addEventListener('click', function () {
    var S = V(), f = furn(S, state.selected); if (!f) return;
    var cx = f.x + f.w / 2, cy = f.y + f.d / 2, w = f.w;
    f.w = f.d; f.d = w; f.rot = f.rot ? 0 : 1;
    f.x = snap(cx - f.w / 2); f.y = snap(cy - f.d / 2); clampF(f);
    saveLayout(S); rebuildObjects(); snapHer();
  });
  $('btn-hide').addEventListener('click', function () {
    var S = V(), f = furn(S, state.selected); if (!f) return;
    f.hidden = true; select(null);
    saveLayout(S); rebuildObjects(); renderDrawer(); snapHer();
  });
  var resetArm = 0;
  $('btn-reset').addEventListener('click', function () {
    var b = this, S = V();
    if (Date.now() > resetArm) {
      resetArm = Date.now() + 3000;
      b.textContent = '再点一次：家具全回原位';
      b.classList.add('warn');
      setTimeout(function () { if (Date.now() >= resetArm) { b.textContent = '恢复默认摆放'; b.classList.remove('warn'); } }, 3100);
      return;
    }
    resetArm = 0;
    b.textContent = '恢复默认摆放'; b.classList.remove('warn');
    try { localStorage.removeItem(S.key); } catch (e) { /* 读不到就当没存过 */ }
    resetLayout(S); select(null); rebuildObjects(); renderDrawer(); snapHer();
  });

  // ── QQ 聊天联动（SSE）──────────────────────────────────────
  function parse(s) { try { return JSON.parse(s) || {}; } catch (e) { return {}; } }
  function connectSSE() {
    if (!window.EventSource) return;
    var es = new EventSource('/api/events');
    es.addEventListener('session-start', function (ev) {
      var data = parse(ev.data);
      if (data.sessionId && data.status === 'running') { state.running[data.sessionId] = { chatKey: data.chatKey || '', at: Date.now() }; apply(); }
    });
    es.addEventListener('session-update', function (ev) {
      var data = parse(ev.data);
      if (!data.sessionId) return;
      var was = !!state.running[data.sessionId];
      if (data.status === 'running') state.running[data.sessionId] = { chatKey: data.chatKey || '', at: Date.now() };
      else delete state.running[data.sessionId];
      if (was !== !!state.running[data.sessionId]) apply();
    });
    es.addEventListener('session-end', function (ev) {
      var data = parse(ev.data);
      if (data.sessionId) delete state.running[data.sessionId]; else state.running = {};
      apply();
    });
    es.addEventListener('chat-update', function (ev) {
      var data = parse(ev.data);
      if (!data.self || !data.text) return;
      say(clip(String(data.text).replace(/\[CQ:[^\]]*\]/g, '').trim() || '［发了一张图］', 40));
    });
  }
  // 她说的话排队，每句停 5 秒
  function say(text) {
    state.say.push(text);
    if (state.say.length === 1) { state.sayUntil = Date.now() + 5000; apply(); setTimeout(nextSay, 5000); }
  }
  function nextSay() {
    state.say.shift();
    if (state.say.length) { state.sayUntil = Date.now() + 5000; setTimeout(nextSay, 5000); }
    apply();
  }

  // ── 时钟与数据 ─────────────────────────────────────────────
  function tickClock() {
    var d = new Date();
    $('clock').textContent = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    skyChip();
  }
  function loadData() {
    var s = document.createElement('script');
    s.src = (window.__SCHEDULE_SRC || 'schedule-data.js') + '?t=' + Date.now();
    s.onload = s.onerror = function () { s.remove(); guard('她', apply); loadCast(); };
    document.body.appendChild(s);
  }

  // ── 她拍一张（2026-11-04）：站在她此刻所在的地方，眼睛的高度，拍下眼前 ──
  // 在街上：对着离她最近的那栋楼；在店里：从街对面拍这家店；在家：从她家窗口往外拍；出远门了：公交站
  function photoSpec() {
    var cur = sched().current;
    // 地点名优先按"她实际在哪"取：日程的 cur.at 可能已经翻篇（真实路径里两者一致，但别赌）
    var where = her.scene === 'home' ? '家里'
      : her.scene === 'world' ? ((cur && cur.at) || '外面')
      : her.scene ? ((sceneData(her.scene) || {}).name || (cur && cur.at) || '外面')
      : ((cur && cur.at) || '外面');
    var near = function (x, y) {
      var best = null, bd = 1e9;
      WD.buildings.forEach(function (b) { var cx = b.x + b.w / 2, cy = b.y + b.d / 2, d = Math.hypot(cx - x, cy - y); if (d < bd && d > 1.5) { bd = d; best = b; } });
      return best;
    };
    // 街上的手持感：站位和朝向各偏一点，手机也没端平（roll），同一处拍两次也不会是同一张
    var jx = (Math.random() - 0.5) * 0.7, jy = (Math.random() - 0.5) * 0.7;
    var jEye = 1.55 + (Math.random() - 0.5) * 0.16, jFov = 56 + Math.random() * 10;
    var jRoll = (Math.random() - 0.5) * 0.10;
    if (her.scene === 'world' && farPt(her)) {   // 在城外新地区：对着那个地方的看点拍
      var fp = null; Object.keys(WD.places).forEach(function (k) { var p0 = WD.places[k]; if (p0.far && p0.spot && Math.hypot(p0.spot[0] - her.x, p0.spot[1] - her.y) < 4) fp = p0; });
      if (fp) return { x: her.x + jx, y: her.y + jy, eye: jEye, fov: jFov, roll: jRoll, look: [fp.look[0] + jx, fp.look[1] + jy], lookH: (fp.lookH || 2) + (Math.random() - 0.5) * 0.3, where: fp.name || where };
    }
    if (her.scene === 'world') {
      // 街上也交给自由机位：不再是"永远对准最近那栋楼的正中心"，
      // 而是可能沿街看过去、看眼前这家店、抬头看天、低头看脚下的影子。
      if (window.__FreeShot) {
        try {
          window.__FreeShot.setCast(window.__CAST_CHAR);
          var st = scene('world');
          var walk = window.__FreeShot.street({ S: st, her: her, blocked: blockedFn(st, {}) });
          if (walk) { walk.where = walk.tag || where; return walk; }
        } catch (err) { /* 退回老机位 */ }
      }
      var b = near(her.x, her.y);
      return {
        x: her.x + jx, y: her.y + jy, eye: jEye, fov: jFov, roll: jRoll,
        look: b ? [b.x + b.w / 2 + jx, b.y + b.d / 2 + jy] : [23 + jx, 22 + jy],
        lookH: (b ? 3.2 : 1.2) + (Math.random() - 0.5) * 0.4,
        where: (b && b.name) || where   // 街上就报眼前那栋楼的名字，比日程里的 cur.at 具体
      };
    }
    if (her.scene === 'home') {
      // 兜底路径（写实室内打不开时才会走到）：从她所在房间的窗口往外拍。
      // 不同房间开在不同位置、朝不同方向，再带一点手抖 —— 不再是永远同一个角度。
      var hb = WD.buildings.filter(function (o) { return o.id === 'home'; })[0] || { x: 2, y: 1.5, w: 6, d: 5.6 };
      var HS = scene('home') || { D: HOME };
      var rm = ((roomById(HS, (spotPos(HS, her.spotKey) || {}).room) || {}).id) || 'room';
      var SIDE = { room: 0.18, bath: 0.46, kitchen: 0.84, balcony: 0.28, sofa: 0.66 };
      var u = SIDE[rm] != null ? SIDE[rm] : 0.55;
      var ex = hb.x + hb.w * u + (Math.random() - 0.5) * 0.5;
      var ey = hb.y + hb.d + 0.35 + (Math.random() - 0.5) * 0.4;
      return { x: ex, y: ey, eye: 7.1 + Math.random() * 0.6, look: [ex + (u - 0.5) * 9 + 2.5, 19 + Math.random() * 4], lookH: 1, fov: 58 + Math.random() * 8, roll: jRoll, where: where + ' · 窗外' };
    }
    var door = her.scene ? worldDoor(her.scene) : BUS_STOP, bd0 = her.scene && WD.buildings.filter(function (o) { return o.id === her.scene; })[0];
    if (bd0) {
      var cx = bd0.x + bd0.w / 2, cy = bd0.y + bd0.d / 2, dx = door.x - cx, dy = door.y - cy, k = Math.hypot(dx, dy) || 1;
      return { x: door.x + dx / k * 4.2 + jx, y: door.y + dy / k * 4.2 + jy, eye: jEye, fov: jFov, roll: jRoll, look: [door.x + jx, door.y + jy], lookH: 2.3 + (Math.random() - 0.5) * 0.3, where: where };
    }
    // 她出门了（地图外）：公交站，同样带手持抖动
    return { x: door.x + jx, y: door.y + 0.6 + jy, eye: jEye, fov: jFov, roll: jRoll, look: [door.x - 6 + jx, door.y - 6 + jy], lookH: 2.5, where: where };
  }
  var photoBusy = false;
  function showPhoto(url, where, e) {
    $('photo-img').src = url;
    $('photo-img').alt = herName + '拍的照片：' + where;
    $('photo-who').textContent = herName + ' 拍下的';
    $('photo-cap').textContent = where + (e ? ' · ' + e.sky.label + ' · ' + e.weather.label + ' ' + e.weather.temp + '°' + (e.festival ? ' · ' + e.festival.name : '') : '');
    $('photo-save').href = url;
    $('photo-save').download = herName + '-' + where.replace(/[\\/:*?"<>|\s·]+/g, '') + '.jpg';
    $('photo-card').hidden = false;
    $('photo-post').disabled = false; $('photo-post').textContent = '发朋友圈';
  }
  // 家里也有写实室内（interiors-realistic 的 homeFloors/homeWalls），拍照该拍屋里，不该跑出去拍楼外
  // —— 之前只判 PLACES（店铺），她在家时一路掉进街景分支，拍出来永远是同一张楼外街景（2026-11-06 修）
  function insideRoom() { return !!(her.scene && (PLACES[her.scene] || her.scene === 'home') && window.__RealInterior && !realInteriorFailed); }
  // 她眼前看向哪儿（按站位）。坐标是 house-data.js 的格子坐标，房型 18×13，墙在 y0/x0 两侧。
  var SPOT_LOOK = {
    bed:     { look: [4.0, 2.5],  lookH: 1.20 },   // 躺着，看房间那头
    desk:    { look: [5.06, 0.6], lookH: 1.10 },   // 书桌和显示器那面
    window:  { look: [2.19, 0.2], lookH: 1.50 },   // 窗外
    shelf:   { look: [0.3, 1.76], lookH: 1.30 },   // 书架
    roomMid: { look: [2.5, 1.5],  lookH: 1.30 },
    sink:    { look: [8.25, 0.2], lookH: 1.50 },   // 镜子
    basin:   { look: [9.12, 3.2], lookH: 0.85 },   // 泡脚盆
    bathMid: { look: [8.6, 0.3],  lookH: 1.40 },
    counter: { look: [13.1, 0.5], lookH: 1.28 },   // 灶台 + 上方挂着的锅铲（太低就只剩台面）
    fridge:  { look: [17.2, 0.5], lookH: 1.30 },
    dining:  { look: [13.4, 2.6], lookH: 1.05 },   // 餐桌
    rattan:  { look: [1.2, 11.5], lookH: 1.20 },   // 栏杆外
    rail:    { look: [1.0, 12.8], lookH: 1.40 },
    couch:   { look: [12.6, 8.9], lookH: 1.10 },   // 窝着看电视那侧（别看得太远，广角会扫到没墙的地方）
    living:  { look: [10.0, 8.5], lookH: 1.10 },
    door:    { look: [13.0, 9.0], lookH: 1.20 }
  };
  var ROOM_LOOK = {
    room:    { look: [3.0, 1.5],  lookH: 1.30 },
    bath:    { look: [8.5, 0.5],  lookH: 1.40 },
    kitchen: { look: [13.0, 1.0], lookH: 1.10 },
    balcony: { look: [1.5, 11.0], lookH: 1.30 },
    sofa:    { look: [10.0, 8.5], lookH: 1.10 }
  };
  // 她举着手机拍眼前 —— 不是"拍她"，是她自己拍。
  // 镜头在她眼睛高度、画面里没有她自己、手机没端平（微微歪）、视角偏广。
  // 2026-11-06（第二次）：从这里开始，站哪儿/看什么/眼睛多高不再"按站位查表"，
  // 交给 free-shot.js 按房间能站的地方和能看见的东西现算 —— 人是会走动的。
  function interiorShotSpec() {
    var S = scene(her.scene);
    if (!S) return null;
    var isHome = her.scene === 'home';
    var sp = spotPos(S, her.spotKey) || { x: her.x, y: her.y, room: isHome ? 'room' : her.scene };
    // 用她真正的落脚点（可能正走到一半，和 spotKey 的落点有偏差）
    var hx = typeof her.x === 'number' ? her.x : sp.x;
    var hy = typeof her.y === 'number' ? her.y : sp.y;
    var D = S.D || {};
    var room = roomById(S, roomAt(S, hx, hy) || sp.room)
      || { id: her.scene, name: D.name || '屋里', x: 0, y: 0, w: D.W || 8, d: D.H || 6 };
    var jit = function (k) { return (Math.random() - 0.5) * k; };   // 手在晃
    // 这会儿屋里该有多暗：先按天光，再按她正在干嘛修正。
    // 只对家里算：店铺晚上也开着灯，压暗反而不对。
    var dark = 0;
    if (isHome) {
      var env = realInterior && realInterior.env;
      var sunAlt = (env && env.sky && Number(env.sky.sunAlt)) || 0;
      var day = Math.max(0, Math.min(1, (sunAlt + 6) / 16));
      var title = (sched().current || {}).title || '';
      dark = Math.max(0, Math.min(1, 1 - day * 1.35));
      if (/睡|关灯|躺|午觉/.test(title)) dark = Math.max(dark, 0.72);   // 睡着/关灯：至少暗到这个程度
      if (state.screenOn) dark *= 0.6;                                  // 屏幕还亮着，就留一点光
      dark = Math.min(dark, 0.85);   // 再暗也留一点，否则拍出来是纯黑一片，什么也看不见
    }
    var cur = sched().current || {};
    var spec = null;
    if (window.__FreeShot) {
      try {
        window.__FreeShot.setCast(window.__CAST_CHAR);
        spec = window.__FreeShot.indoor({
          S: S, her: { x: hx, y: hy, on: her.on, pose: her.pose },
          blocked: blockedFn(S, {}), room: room, key: her.scene
        });
      } catch (err) { spec = null; }
    }
    if (!spec) {
      // 兜底（free-shot.js 没加载时）：还是按站位拍，只是拍不出"人味"
      var aim = (isHome && SPOT_LOOK[her.spotKey]) || ROOM_LOOK[room.id]
        || { look: [room.x + room.w * 0.4, room.y + 0.5], lookH: 1.25 };
      spec = {
        x: hx + jit(0.18), y: hy + jit(0.18),
        eye: 1.52 + jit(0.09),
        look: [aim.look[0] + jit(0.5), aim.look[1] + jit(0.5)],
        lookH: aim.lookH + jit(0.2),
        minD: 0.6, fov: 66 + Math.random() * 6, roll: jit(0.09),
        where: room.name || cur.at || '屋里'
      };
    }
    spec.dark = dark;
    spec.keepHero = false;            // 画面里没有她自己
    spec.where = room.name || cur.at || '屋里';
    return spec;
  }
  // 拍到的照片交给页面外面（自动拍照的隐藏窗口、以后的「发到朋友圈」）：window.__housePhoto 是最近一张
  function photoTaken(url, where, e) {
    window.__housePhoto = { url: url, where: where, char: window.__CAST_CHAR || 'xiaojingyu', rig: MY_RIG, name: herName, at: Date.now(), line: e ? e.line : '', scene: her.scene || '', title: (sched().current || {}).title || '' };
    try { window.dispatchEvent(new CustomEvent('house-photo', { detail: window.__housePhoto })); } catch (err) { /* 老内核 */ }
  }
  function takeInteriorPhoto() {
    if (view.id !== her.scene) { state.follow = true; updateFollowBtn(); setView(her.scene); }
    refreshRealInterior(false);
    if (!realInterior || !realInterior.photo) { toast('屋里还没打开'); return false; }
    // 家 / 店都按「她此刻站在哪、朝哪边」现算机位，不再固定看同一个角
    var spec = interiorShotSpec();
    if (!spec) { toast('这里拍不了'); return false; }
    var url = realInterior.photo(spec);
    showPhoto(url, spec.where, realInterior.env); photoTaken(url, spec.where, realInterior.env);
    return true;
  }
  function takePhoto() {
    if (photoBusy) return;
    if (insideRoom()) {
      photoBusy = true; toast('咔嚓——');
      setTimeout(function () { try { takeInteriorPhoto(); } catch (err) { toast('没拍成：' + (err && err.message || err)); } photoBusy = false; }, view.id === her.scene ? 60 : 700);
      return;
    }
    if (!window.__RealWorld || realWorldFailed) { toast('这台设备打不开 3D 街区，拍不了照'); return; }
    if (!realWorld) {
      ensureRealWorld(true);
      toast('拿出手机…');
      if (realWorldLoading) realWorldLoading.then(function () { setTimeout(takePhoto, 300); });
      return;
    }
    photoBusy = true;
    toast('咔嚓——');
    setTimeout(function () {
      try { var r = shootStreet(); showPhoto(r.url, r.where, r.env); }
      catch (err) { toast('没拍成：' + (err && err.message || err)); }
      photoBusy = false;
    }, 60);
  }
  // 拍照永远按「此刻」的天色（预览按钮只是看看）；拍完再换回预览
  function shootStreet() {
    realWorld.setEnv(worldEnv(HOUR_OVERRIDE));
    var spec = photoSpec(), url = realWorld.photo(spec), e = realWorld.env;
    photoTaken(url, spec.where, e);
    if (STREET_LIGHT_HOUR !== HOUR_OVERRIDE) realWorld.setEnv(streetEnv());
    return { url: url, where: spec.where, env: e };
  }
  // 看不见的窗口里自动拍（her-world 插件开 house.html?snap=1 后调用）：等她站好、3D 搭好，拍一张交回去
  window.__houseSnap = function () {
    return new Promise(function (resolve, reject) {
      var t0 = Date.now();
      function fail(msg) { reject(new Error(msg)); }
      function step() {
        if (Date.now() - t0 > 60000) return fail('等太久了');
        if (!her.placed) return setTimeout(step, 300);
        try {
          if (insideRoom()) {
            if (view.id !== her.scene) { setView(her.scene); return setTimeout(step, 600); }
            refreshRealInterior(false);
            if (!realInterior || !realInterior.photo) return realInteriorFailed ? fail('屋里打不开') : setTimeout(step, 400);
            takeInteriorPhoto();
          } else {
            if (!realWorld) { if (realWorldFailed || !window.__RealWorld) return fail('3D 街区打不开'); ensureRealWorld(true); return setTimeout(step, 500); }
            shootStreet();
          }
          resolve(window.__housePhoto);
        } catch (err) { fail(err && err.message || String(err)); }
      }
      step();
    });
  };
  // 照片卡片上的「发朋友圈」：存进她的相册，再让她配着这张照片发一条
  $('photo-post').addEventListener('click', function () {
    var ph = window.__housePhoto, b = $('photo-post');
    if (!ph || !ph.url) return;
    b.disabled = true; b.textContent = '她在想写什么…';
    fetch('/api/house-photos', { method: 'POST', headers: { 'content-type': 'application/json', 'x-console-token': 'qq-agent-console' },
      body: JSON.stringify({ char: ph.char, image: ph.url, where: ph.where, line: ph.line, title: ph.title, moments: true }) })
      .then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || ('HTTP ' + r.status)); return d; }); })
      .then(function (d) { toast(herName + '发了朋友圈：' + clip(d.post && d.post.text || '', 24)); b.textContent = '已发朋友圈'; })
      .catch(function (err) { toast(/404|405/.test(err.message) ? '要重启一下 QQ Agent 才能发朋友圈' : '没发出去：' + err.message); b.disabled = false; b.textContent = '发朋友圈'; });
  });
  $('btn-photo').addEventListener('click', takePhoto);
  $('photo-again').addEventListener('click', takePhoto);
  $('photo-close').addEventListener('click', function () { $('photo-card').hidden = true; });

  guard('初始化', function () {
    tickClock();
    setInterval(tickClock, 30000);
    apply();   // 第一次会顺带 setView 到她在的场景
    if (window.__RealWorld && QS.get('scene') !== 'home') setView(scene(QS.get('scene')) ? QS.get('scene') : 'world');
    // 每分钟重画一次：挂钟、天色、窗外的光
    var lastLight = light().key;
    setInterval(function () {
      drawStatic();
      var k = light().key;
      if (k !== lastLight) { lastLight = k; guard('家具', rebuildObjects); }
      guard('她', apply);
    }, 60000);
    setInterval(loadData, 60000);
    window.addEventListener('resize', function () { if (V()) fitView(); });
    connectSSE();
    loadCast();
  });
  // 控制台调试用：__houseDebug.say('你好') / __houseDebug.apply() / __houseDebug.go('cafe')
  window.__houseDebug = { apply: apply, say: say, state: state, her: her, view: view, go: function (id) { setView(id); }, shotSpec: interiorShotSpec, streetSpec: photoSpec, spotPos: function (k) { return spotPos(scene('home'), k); }, syncHer: syncRealInterior,
    // 自由机位排障：看得见这些，才知道照片为什么拍成那样
    freeShot: function (roomId) {
      var S = scene(her.scene); if (!S || !window.__FreeShot) return null;
      return window.__FreeShot.map(S, blockedFn(S, {}), roomId || (roomAt(S, her.x, her.y) || roomById(S, her.scene) || S.D.rooms[0]).id);
    } };
})();
