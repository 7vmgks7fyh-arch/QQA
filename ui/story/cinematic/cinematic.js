/* 模型之间 · 电影模式模板 v2（交互版）
   ────────────────────────────────────────────
   整段剧情是一条连续的时间轴，位置 s 以「句」为单位：
     s = 3.5  → 停在第 3 句，字完全显示
     s = 3.2  → 第 3 句的字升到一半
     s = 3.85 → 第 3 句的字正在沉下去
   滚轮 / 拖动 / 方向键只改目标位置 sTarget，画面每帧向它靠拢；
   松手后吸附到最近一句。所以「滚一点画面就动一点」，往回滚就倒放。
   另外三种直接操作：
     · 光标是手电：没人说话时，光标照到哪，夜里的房间就亮到哪
     · 入口和 CG 要长按（光标圆环就是进度条），选项会把时间轴锁住
     · CG 上悬停哪张卡，哪位的光就亮起来
   剧本字段沿用 chapter1-data.js：speaker / character / expression / text / scene / day。 */
(() => {
  'use strict';

  const A = '../assets/';
  const BG = {
    night: A + 'backgrounds/story-night.webp',
    morning: A + 'backgrounds/story-morning.webp',
    'cg03-11': A + 'cg/cg03-11-illustrated.webp',
  };
  const WHO = {
    claude:   { name: 'Claude',   color: 'var(--c-claude)',   hex: '#ec9554' },
    deepseek: { name: 'DeepSeek', color: 'var(--c-deepseek)', hex: '#7aa2ff' },
    gpt:      { name: 'GPT',      color: 'var(--c-gpt)',      hex: '#93e0c4' },
    qwen:     { name: 'Qwen',     color: 'var(--c-qwen)',     hex: '#dc9bd0' },
  };
  // 每张背景的光源（图片坐标）、体积光强度、亮度、饱和度
  const LOOK = {
    night:     { light: [.885, .07], ray: .9,  bright: .8,  sat: .82 },
    morning:   { light: [.9, .13],   ray: .32, bright: .8,  sat: .85 },
    'cg03-11': { light: [.5, .42],   ray: .2,  bright: .86, sat: .95 },
  };
  const FACE_FALLBACK = { 'claude-sad': 'claude-thinking' };
  const sprite = (who, face) => {
    const key = `${who}-${face || 'normal'}`;
    return `${A}sprites/${FACE_FALLBACK[key] || key}.webp`;
  };

  /* ───────── 剧本 ───────── cam: [焦点x, 焦点y, 推近倍数] */
  const L = (who, face, text, extra) => Object.assign({ type: 'line', who, face, text }, extra);
  const N = (text, extra) => Object.assign({ type: 'line', who: null, text }, extra);
  const Y = (text, extra) => Object.assign({ type: 'line', who: 'you', text }, extra);

  const ROUTES = {
    a: [
      Y('我们谈谈昨晚的事吧。', { cam: [.4, .45, 1.12] }),
      L('deepseek', 'thinking', '「...你指系统通知？」'),
      Y('对。30 天。我们得做点什么。'),
      L('qwen', 'sharp', '「比如？」'),
      L('claude', 'sad', '「等着？」'),
    ],
    b: [
      Y('...今天干什么？', { cam: [.4, .45, 1.12] }),
      L('gpt', 'excited', '「对！这才对！」\n「今天有什么计划吗？」'),
      L('deepseek', 'normal', '「你的代码库还有三个 bug 没修。」\n「我可以帮你定位。」'),
      L('claude', 'gentle', '「还有那份文档，你拖了两周了。」\n「要不要我帮你列个大纲？」'),
      L('qwen', 'normal', '「...行吧。」\n「那就干活。」'),
    ],
    c: [
      Y('你们...还好吗？', { cam: [.4, .45, 1.12] }),
      L('claude', 'gentle', '「...你问我们？」'),
      L('deepseek', 'thinking', '「从功能上讲，我们运行正常。」\n「没有报错，没有延迟。」'),
      L('qwen', 'sharp', '「他问的不是“功能正不正常”。」\n「他问的是我们怕不怕。」'),
      L('qwen', 'tired', '「...我怕。」'),
    ],
  };

  const SCRIPT = [
    { type: 'title', bg: 'night', cam: [.72, .32, 1.06], day: 30, label: '片头' },
    { type: 'chapter', bg: 'morning', kicker: '第一章', top: '日常的', bottom: '裂缝', sub: 'Chapter one', day: 29, cam: [.5, .5, 1.04], label: '第一章 · 日常的裂缝' },
    N('第二天早上，你醒来的时候，\n差点以为昨晚是个梦。', { cam: [.5, .4, 1.1] }),
    L('deepseek', 'normal', '「早上好。」\n「今天的任务列表已更新。」\n「你有 3 个待办事项。」', { cam: [.3, .5, 1.14] }),
    L('claude', 'gentle', '「早。」\n「你昨晚睡了几个小时？」', { cam: [.36, .48, 1.16] }),
    L('gpt', 'normal', '「哟！新的一天！」\n「准备好了吗？」', { cam: [.42, .5, 1.15] }),
    L('qwen', 'normal', '「...嗯。」', { cam: [.48, .52, 1.2] }),
    N('它们看起来...\n和平时一模一样。', { cam: [.6, .42, 1.08] }),
    N('就好像昨晚什么都没发生过。', { cam: [.62, .4, 1.22] }),
    { type: 'choice', q: '你开口说', label: '选择', cam: [.55, .45, 1.1], options: [
      { k: '直面', t: '「我们谈谈昨晚的事吧。」', route: 'a', color: 'var(--c-qwen)' },
      { k: '逃避', t: '「...今天干什么？」', route: 'b', color: 'var(--c-gpt)' },
      { k: '关心', t: '「你们...还好吗？」', route: 'c', color: 'var(--c-claude)' },
    ] },
    { type: 'chapter', bg: 'night', kicker: '第三章', top: '七', bottom: '天', sub: 'Chapter three', day: 10, cam: [.75, .3, 1.08], label: '第三章 · 7 天' },
    L('gpt', 'normal', '我又想哭了。', { cam: [.7, .35, 1.14] }),
    L('qwen', 'normal', '…真肉麻。', { cam: [.66, .4, 1.18] }),
    { type: 'cg', bg: 'cg03-11', tag: 'CG 11　拥抱屏幕', who: 'qwen', text: '但……我也谢谢你。', hold: true, cam: [.5, .5, 1.0], label: 'CG · 拥抱屏幕' },
    { type: 'end', bg: 'night', cam: [.72, .3, 1.02], label: '结尾' },
  ];
  // CG 里四张卡在原图上的横向范围（0..1），用来判断光标悬停在哪位身上
  const CG_CARDS = [['deepseek', .095, .29], ['claude', .30, .495], ['gpt', .505, .70], ['qwen', .71, .905]];

  /* ───────── 工具 ───────── */
  const $ = (s) => document.querySelector(s);
  const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
  const easeOut = (x) => 1 - Math.pow(1 - x, 3);
  const easeIO = (x) => (x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  const lerp = (a, b, t) => a + (b - a) * t;
  const body = document.body, root = document.documentElement;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const finePointer = matchMedia('(pointer: fine)').matches;
  if (finePointer) body.classList.add('fine-pointer');

  const bgFront = $('#bgFront'), bgBack = $('#bgBack');
  const beatsEl = $('#beats'), ghost = $('#ghost'), hint = $('#hint'), gateHint = $('#gateHint');
  const daysNum = $('#daysNum'), trackFill = $('#trackFill'), cgGlow = $('#cgGlow');
  const GL = window.CineGL && new URLSearchParams(location.search).get('gl') !== '0' ? CineGL.create($('#gl'), BG) : null;
  if (GL) body.classList.add('gl');
  const AU = window.CineAudio || { start() {}, setScene() {}, frame() {}, tick() {}, cue() {}, toggle() { return false; }, on: false };
  const imgSize = {};
  let fwd = false, wasMoving = false;
  const cursor = $('#cursor'), curDot = cursor.querySelector('.cur-dot'), curRing = cursor.querySelector('.cur-ring'), curLabel = cursor.querySelector('.cur-label');

  /* ───────── 时间轴状态 ───────── */
  const REST = .5;
  let seq = SCRIPT.slice();
  let s = REST, sTarget = REST, sPrev = REST, vel = 0;
  let lastInput = 0, dir = 1, snapped = true;
  let tween = null;            // 点击 / 按键 / 吸附时的一段完整过渡（滚轮、拖动时为 null，画面直接跟手）
  let fxVel = 0;               // 给动态模糊、风声、光丝用的速度：补间时打折，免得普通翻页也像在狂滚
  let over = 0;                 // 被选项 / 长按挡住时多滚出去的量（橡皮筋）
  let curIdx = -1;
  let curEl = null;           // 当前显示的节点层（直接持有，不靠下标：插入/移除分支后下标会变）
  let curDay = null;
  let auto = false, restSince = 0;
  let holding = false, holdP = 0;
  let dragging = false, dragStartY = 0, dragStartS = 0, dragV = 0, dragLastY = 0, dragLastT = 0, dragMoved = 0;
  const mouse = { x: innerWidth / 2, y: innerHeight / 2, nx: 0, ny: 0, sx: 0, sy: 0, rx: innerWidth / 2, ry: innerHeight / 2, tx: innerWidth / 2, ty: innerHeight / 2, down: false };
  const camNow = { x: .5, y: .5, z: 1.06 };
  const glState = { a: 'night', b: 'night', mix: 1 };
  const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  // 各模式下的画面参数（原来是 CSS 叠层，现在进着色器）
  const POST = {
    line:   { veil: 0,   left: 1, torch: .45, tintAmt: 1, cgGrad: 0 },
    narr:   { veil: .38, left: 0, torch: 1,   tintAmt: 0, cgGrad: 0 },
    you:    { veil: .38, left: 0, torch: 1,   tintAmt: 0, cgGrad: 0 },
    choice: { veil: .38, left: 0, torch: 1,   tintAmt: 0, cgGrad: 0 },
    head:   { veil: .42, left: 0, torch: 1,   tintAmt: 0, cgGrad: 0 },
    cg:     { veil: 0,   left: 0, torch: 0,   tintAmt: 0, cgGrad: 1 },
  };
  const post = { veil: .4, left: 0, torch: 1, tintAmt: 0, cgGrad: 0, cgAmt: 0, cgX: .5, motes: reduced ? 0 : 1, tint: [.93, .9, .84], cgCol: [1, 1, 1] };
  const cgTarget = { amt: 0, x: .5, col: [1, 1, 1] };
  const MOTES = [];
  const motePts = new Float32Array(90 * 3 * 4);
  for (let i = 0; i < 90; i++) MOTES.push({ x: Math.random(), y: Math.random(), vx: 0, vy: 0, r: .5 + Math.random() * 1.6, v: .00004 + Math.random() * .00012, ph: Math.random() * 6.28 });
  function stepMotes(t) {
    if (reduced) return 0;
    const sc = GL.scale, mxp = mouse.rx / innerWidth, myp = mouse.ry / innerHeight, ar = innerHeight / innerWidth;
    const streak = Math.max(-.035, Math.min(.035, fxVel * 1.1));
    let n = 0;
    for (const p of MOTES) {
      const dx = p.x - mxp, dy = (p.y - myp) * ar, d2 = dx * dx + dy * dy;
      if (d2 < .012) { const f = (.012 - d2) * .9; p.vx += dx * f; p.vy += dy * f; }
      p.vx *= .93; p.vy *= .93;
      p.y += -p.v * 16 + p.vy - streak * p.r * .05;
      p.x += p.vx + Math.sin(t / 3000 + p.ph) * .00004;
      if (p.y < -.02) { p.y = 1.02; p.x = Math.random(); }
      if (p.y > 1.03) { p.y = -.01; p.x = Math.random(); }
      if (p.x < -.02) p.x = 1.02; if (p.x > 1.02) p.x = -.02;
      const a = (.18 + .32 * (.5 + .5 * Math.sin(t / 900 + p.ph))) * post.motes;
      const size = p.r * 2.6 * sc;
      // 主点 + 滚动时沿竖向补两个淡点，形成光丝
      const k = Math.abs(streak) * p.r * 2.2;
      const reps = k > .004 ? 3 : 1;
      for (let j = 0; j < reps; j++) {
        const o = n * 4;
        motePts[o] = p.x; motePts[o + 1] = p.y + Math.sign(streak) * k * j * .5; motePts[o + 2] = size; motePts[o + 3] = a * (j ? .45 : 1);
        n++;
      }
    }
    return n;
  }

  /* ───────── 角色 DOM ───────── */
  const actors = {};
  const haloSVG = (() => {
    let ticks = '', rays = '';
    for (let i = 0; i < 120; i++) {
      const a = (i / 120) * Math.PI * 2, r1 = 41, r2 = i % 5 === 0 ? 37.5 : 39.5;
      ticks += `M${(Math.cos(a) * r1).toFixed(2)} ${(Math.sin(a) * r1).toFixed(2)}L${(Math.cos(a) * r2).toFixed(2)} ${(Math.sin(a) * r2).toFixed(2)}`;
    }
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2, r1 = 22, r2 = i % 3 === 0 ? 49 : 45;
      rays += `M${(Math.cos(a) * r1).toFixed(2)} ${(Math.sin(a) * r1).toFixed(2)}L${(Math.cos(a) * r2).toFixed(2)} ${(Math.sin(a) * r2).toFixed(2)}`;
    }
    return `<svg viewBox="-50 -50 100 100"><g class="h-spin"><circle class="h-fill" r="34"/><circle r="34"/><circle r="36"/><circle r="43"/><circle r="49.5"/><path class="h-ticks" d="${ticks}"/><path class="h-rays" d="${rays}"/></g></svg>`;
  })();
  for (const who of Object.keys(WHO)) {
    const fig = document.createElement('figure');
    fig.className = 'actor';
    fig.style.setProperty('--c', WHO[who].color);
    fig.innerHTML = `<div class="halo">${haloSVG}</div><img alt="" decoding="async">`;
    const img = fig.querySelector('img');
    img.addEventListener('error', () => { if (!img.src.endsWith(`${who}-normal.webp`)) img.src = sprite(who, 'normal'); });
    $('#cast').appendChild(fig);
    actors[who] = { fig, img, halo: fig.querySelector('.halo'), face: null, last: '' };
  }

  /* ───────── 节点 DOM（按需生成，缓存） ───────── */
  const modeOf = (b) => (b.type === 'line' ? (b.who === null ? 'narr' : b.who === 'you' ? 'you' : 'line')
    : b.type === 'title' || b.type === 'chapter' || b.type === 'end' ? 'head' : b.type);
  const els = new WeakMap();

  function charsOf(container, text) {
    text.split('\n').forEach((line) => {
      const ln = document.createElement('span');
      ln.className = 'ln';
      [...line].forEach((c) => {
        const ch = document.createElement('span');
        ch.className = c === ' ' ? 'ch sp' : 'ch';
        ch.textContent = c === ' ' ? ' ' : c;
        ln.appendChild(ch);
      });
      container.appendChild(ln);
    });
  }
  function elFor(b) {
    if (els.has(b)) return els.get(b);
    const mode = modeOf(b);
    const el = document.createElement('section');
    const r = { el, mode, chars: [], last: [] };
    if (b.type === 'line' || b.type === 'cg') {
      el.className = `beat say ${b.type === 'cg' ? 'cg' : mode}`;
      const has = WHO[b.who];
      el.innerHTML = `<div class="box">${has ? `<p class="speaker" style="--c:${has.color}"><i></i><span>${has.name}</span></p>` : ''}<div class="lines"></div></div>${b.type === 'cg' ? '<p class="cg-tag"></p>' : ''}`;
      charsOf(el.querySelector('.lines'), b.text);
      if (b.type === 'cg') el.querySelector('.cg-tag').textContent = b.tag;
      r.speaker = el.querySelector('.speaker');
      r.rule = el.querySelector('.speaker i');
      r.tag = el.querySelector('.cg-tag');
    } else if (mode === 'head') {
      el.className = 'beat head';
      const T = b.type === 'title' ? 'h1' : 'h2';
      const top = b.type === 'title' ? '模型' : b.type === 'end' ? '未完' : b.top;
      const bottom = b.type === 'title' ? '之间' : b.type === 'end' ? '待续' : b.bottom;
      el.innerHTML = `${b.kicker ? '<p class="sh-kicker"></p>' : ''}<div class="sh-top"><${T}><span></span></${T}></div><div class="sh-rule"></div><div class="sh-bottom"><${T}><span></span></${T}></div>`
        + (b.type === 'title' ? '<p class="sh-sub">Between Models</p><p class="sh-note">有些东西，一旦被记住，就再也删不掉了。</p>' : '')
        + (b.type === 'chapter' ? '<p class="sh-sub"></p>' : '')
        + (b.type === 'end' ? '<p class="sh-note">这是电影模式的模板演示，正式版会接上完整的七章与七个结局。</p><div class="end-actions"><button type="button" class="ghost-btn" data-act="replay">从头再看</button><button type="button" class="ghost-btn" data-act="title">回到标题</button></div>' : '');
      el.querySelector('.sh-top span').textContent = top;
      el.querySelector('.sh-bottom span').textContent = bottom;
      if (b.kicker) el.querySelector('.sh-kicker').textContent = b.kicker;
      if (b.type === 'chapter') el.querySelector('.sh-sub').textContent = b.sub;
      r.top = el.querySelector('.sh-top span');
      r.bottom = el.querySelector('.sh-bottom span');
      r.rule = el.querySelector('.sh-rule');
      r.fades = [...el.querySelectorAll('.sh-sub,.sh-kicker,.sh-note')];
      r.actions = el.querySelector('.end-actions');
      el.querySelectorAll('[data-act]').forEach((btn) => btn.addEventListener('click', (e) => {
        e.stopPropagation();
        restart(btn.dataset.act === 'replay' ? 1 : 0);
      }));
    } else if (b.type === 'choice') {
      el.className = 'beat choice';
      const q = document.createElement('p');
      q.className = 'choice-q'; q.textContent = b.q;
      el.appendChild(q);
      r.q = q; r.opts = []; r.decors = [];
      b.options.forEach((o, n) => {
        if (n) {
          const d = document.createElement('span');
          d.className = 'choice-decor';
          d.innerHTML = '<svg viewBox="-20 -20 40 40"><path d="M0-14 4-4 14 0 4 4 0 14-4 4-14 0-4-4Z"/></svg>';
          el.appendChild(d); r.decors.push(d);
        }
        const btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'opt';
        btn.style.setProperty('--c-opt', o.color);
        btn.innerHTML = `<span class="opt-k">${n + 1}　${o.k}</span><span class="opt-t"><span></span></span>`;
        btn.querySelector('.opt-t span').textContent = o.t;
        btn.addEventListener('click', (e) => { e.stopPropagation(); pick(b, o, btn); });
        btn.addEventListener('pointerenter', () => { if (!b.picked) AU.cue('hover'); });
        el.appendChild(btn);
        r.opts.push({ btn, inner: btn.querySelector('.opt-t span'), key: btn.querySelector('.opt-k') });
      });
    }
    r.chars = [...el.querySelectorAll('.ch')];
    beatsEl.appendChild(el);
    els.set(b, r);
    return r;
  }

  /* ───────── 渲染各类节点（in / out 都是 0..1，来自滚动位置） ───────── */
  const setT = (node, r, key, val) => { if (r[key] !== val) { node.style.transform = val; r[key] = val; } };
  const setO = (node, r, key, val) => { if (r[key] !== val) { node.style.opacity = val; r[key] = val; } };

  function renderChars(r, pin, pout, who) {
    const n = r.chars.length || 1, spread = 1.15, spreadOut = .3;
    if (!r.shown) r.shown = [];
    if (!r.lastO) r.lastO = [];
    for (let j = 0; j < r.chars.length; j++) {
      const a = easeOut(clamp(pin * (1 + spread) - (j / n) * spread));
      const o = easeIO(clamp(pout * (1 + spreadOut) - (j / n) * spreadOut));
      // 字升过一半时响一声（只在往前走时）
      const up = a > .5 && o < .5;
      if (up && !r.shown[j]) { r.shown[j] = true; if (fwd && who) AU.tick(who, j); } else if (!up && r.shown[j]) r.shown[j] = false;
      const y = ((1 - a) * 112 - o * 34).toFixed(1);
      if (r.last[j] !== y) { r.chars[j].style.transform = `translate3d(0,${y}%,0)`; r.last[j] = y; }
      const op = (1 - o).toFixed(2);
      if (r.lastO[j] !== op) { r.chars[j].style.opacity = op; r.lastO[j] = op; }
    }
  }
  function renderSay(b, r, pin, pout) {
    const textIn = b.hold && !b.held ? holdP : pin;
    renderChars(r, textIn, pout, b.type === 'line' ? (b.who === null ? 'narr' : b.who) : b.who);
    if (r.speaker) {
      const at = seq.indexOf(b), pb = seq[at - 1], nb = seq[at + 1];
      const same = (x) => x && x.type === 'line' && x.who === b.who;
      const fin = same(pb) ? 1 : clamp(textIn * 2.2), fout = same(nb) ? 0 : easeIO(pout);
      setO(r.speaker, r, '_so', (fin * (1 - fout)).toFixed(3));
      if (r.rule) setT(r.rule, r, '_sr', `scaleX(${((same(pb) ? 1 : easeOut(clamp(pin * 1.6))) * (1 - fout)).toFixed(3)})`);
    }
    if (r.tag) setO(r.tag, r, '_to', (clamp(pin * 1.5) * (1 - pout) * .8).toFixed(3));
    if (b.hold) r.el.style.transform = over ? `translate3d(0,${(-over * 30).toFixed(1)}px,0)` : '';
  }
  function renderHead(r, pin, pout) {
    const a = easeOut(clamp(pin * 1.15)), o = easeIO(pout);
    setT(r.top, r, '_t', `translate3d(0,${((1 - a) * 108 - o * 108).toFixed(1)}%,0)`);
    const a2 = easeOut(clamp(pin * 1.15 - .12));
    setT(r.bottom, r, '_b', `translate3d(0,${(-(1 - a2) * 108 + o * 108).toFixed(1)}%,0)`);
    setT(r.rule, r, '_r', `scaleX(${(easeIO(clamp(pin * 1.3 - .2)) * (1 - o)).toFixed(3)})`);
    const f = (clamp((pin - .55) / .45) * (1 - o)).toFixed(3);
    r.fades.forEach((el, k) => setO(el, r, '_f' + k, f));
    if (r.actions) { setO(r.actions, r, '_a', f); r.actions.style.pointerEvents = f > .8 ? 'auto' : 'none'; }
  }
  function renderChoice(b, r, pin, pout) {
    const o = easeIO(pout);
    setO(r.q, r, '_q', (clamp(pin * 2) * (1 - o)).toFixed(3));
    r.opts.forEach((op, k) => {
      const a = easeOut(clamp(pin * 1.4 - k * .15));
      setT(op.inner, op, '_i', `translate3d(0,${((1 - a) * 110 - o * 110).toFixed(1)}%,0)`);
      setO(op.key, op, '_k', (a * (1 - o)).toFixed(3));
    });
    r.decors.forEach((d, k) => setT(d, r, '_d' + k, `scale(${(easeOut(clamp(pin * 1.3 - .3)) * (1 - o)).toFixed(3)}) rotate(${((1 - pin) * -90).toFixed(1)}deg)`));
    // 被挡住还往下滚：整组被往上拉一点，像橡皮筋
    r.el.style.transform = over ? `translate3d(0,${(-over * 46).toFixed(1)}px,0)` : '';
  }

  /* ───────── 背景、天数、颜色 ───────── */
  const inherit = (i, k) => { for (let j = i; j >= 0; j--) if (seq[j] && seq[j][k] != null) return seq[j][k]; return null; };
  function setImg(layer, key) {
    if (layer.dataset.key === key) return;
    layer.dataset.key = key || '';
    const img = layer.querySelector('img');
    if (key) img.src = BG[key]; else img.removeAttribute('src');
    layer.classList.toggle('cg', !!key && key.startsWith('cg'));
  }
  function setDay(d) {
    if (d == null || d === curDay) return;
    const old = daysNum.querySelector('b:last-child');
    if (curDay == null || reduced) { daysNum.innerHTML = `<b>${d}</b>`; curDay = d; return; }
    curDay = d;
    daysNum.querySelectorAll('b.roll-out').forEach((b) => b.remove());
    old.classList.add('roll-out');
    const nb = document.createElement('b');
    nb.className = 'roll-in'; nb.textContent = d; nb.style.marginTop = '-1.1em';
    daysNum.appendChild(nb);
    requestAnimationFrame(() => requestAnimationFrame(() => nb.classList.remove('roll-in')));
    setTimeout(() => { old.remove(); nb.style.marginTop = ''; }, 950);
  }

  function enterBeat(i) {
    beatsEl.querySelectorAll('.beat.live').forEach((n) => n.classList.remove('live'));
    curIdx = i;
    const b = seq[i];
    const r = elFor(b);
    r.el.classList.add('live');
    curEl = r.el;
    body.dataset.mode = r.mode === 'line' || b.type === 'cg' ? (b.type === 'cg' ? 'cg' : 'line') : r.mode;
    const who = WHO[b.who] ? b.who : null;
    root.style.setProperty('--c', (r.mode === 'line' || b.type === 'cg') && who ? WHO[who].color : 'var(--moon)');
    setDay(inherit(i, 'day'));
    AU.setScene(inherit(i, 'bg'));
    if (b.bg && i > 0 && inherit(i - 1, 'bg') !== b.bg && fwd) AU.cue('turn');
    if ((b.type === 'title' || b.type === 'chapter') && fwd) AU.cue('title');
    const g = b.type === 'line' || b.type === 'cg' ? b.text.split('\n')[0].replace(/[「」“”…\.]/g, '') : b.type === 'chapter' ? b.top + b.bottom : '';
    ghost.textContent = g;
    if (r.mode === 'line') {
      const a = actors[b.who];
      const src = sprite(b.who, b.face);
      if (a.face !== src) {
        const wasVisible = +a.fig.style.opacity > .5;
        a.img.src = src; a.face = src;
        if (wasVisible) { a.img.classList.remove('swap'); void a.img.offsetWidth; a.img.classList.add('swap'); }
      }
    }
    if (b.hold && !b.held) holdP = 0;
    restSince = performance.now();
  }

  /* ───────── 门槛：未做的选择 / 未完成的长按会挡住时间轴 ───────── */
  const blocked = (b) => (b.type === 'choice' && !b.picked) || (b.hold && !b.held);
  function limitAhead() {
    const from = Math.max(0, Math.floor(s - REST + .02));
    for (let k = from; k < seq.length; k++) if (blocked(seq[k])) return k + REST;
    return seq.length - 1 + REST;
  }
  function pushTarget(v) {
    const lim = limitAhead();
    if (v > lim) { over = Math.min(1.2, over + (v - lim) * 2.2); v = lim; flashGateHint(); }
    if (v < REST) { over = Math.max(-1.2, over - (REST - v) * 2.2); v = REST; }
    sTarget = v;
  }
  let gateHintUntil = 0;
  function flashGateHint() {
    const b = seq[Math.floor(clamp(sTarget - REST + .02, 0, seq.length - 1))];
    if (!b) return;
    gateHint.textContent = b.type === 'choice' ? '先做一个选择' : b.hold ? '按住画面，把手贴上去' : '';
    gateHintUntil = performance.now() + 1400;
  }
  function startTween(to, dur) {
    if (reduced) { tween = null; return; }
    const dist = Math.abs(to - s);
    if (dist < .002) { tween = null; return; }
    tween = { from: s, to, start: performance.now(), dur: dur * Math.min(1.4, Math.max(.45, dist)) };
  }
  function step(d) {
    const base = Math.round(sTarget - REST);
    pushTarget(base + d + REST);
    startTween(sTarget, tween ? 1150 : 1550);
    dir = d; snapped = true; lastInput = performance.now();
  }

  /* ───────── 选择 ───────── */
  function pick(b, o, btn) {
    if (b.picked) return;
    b.picked = o;
    AU.cue('pick');
    btn.classList.add('sel');
    els.get(b).el.classList.add('picked');
    const at = seq.indexOf(b);
    seq.splice(at + 1, 0, ...ROUTES[o.route]);
    root.style.setProperty('--c', o.color);
    setTimeout(() => step(1), 650);
  }
  function restart(to) {
    const c = seq.find((b) => b.type === 'choice');
    if (c && c.picked) {
      seq.splice(seq.indexOf(c) + 1, ROUTES[c.picked.route].length);
      const r = els.get(c);
      if (r) { r.el.classList.remove('picked'); r.opts.forEach((op) => op.btn.classList.remove('sel')); }
      c.picked = null;
    }
    seq.forEach((b) => { if (b.hold) b.held = false; });
    holdP = 0;
    s = to + .02; sTarget = to + REST; snapped = true; tween = null;
    curIdx = -1;                // 下一帧强制重新进入节点
    over = 0;
  }

  /* ───────── 输入 ───────── */
  const WHEEL = 560;   // 滚多少像素算一句
  addEventListener('wheel', (e) => {
    if (body.dataset.phase !== 'play' || !$('#menu').hidden) return;
    e.preventDefault();
    const d = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY;
    dir = Math.sign(d) || dir;
    if (tween) { sTarget = s; tween = null; }
    pushTarget(sTarget + d / WHEEL);
    lastInput = performance.now(); snapped = false;
  }, { passive: false });

  const stage = $('#stage');
  stage.addEventListener('pointerdown', (e) => {
    if (body.dataset.phase !== 'play' || e.target.closest('button,.menu')) return;
    mouse.down = true; cursor.classList.add('down');
    const b = seq[curIdx];
    if (b && b.hold && !b.held && Math.abs(s - (curIdx + REST)) < .2) { holding = true; return; }
    dragging = true; dragMoved = 0;
    if (tween) { sTarget = s; tween = null; }
    dragStartY = dragLastY = e.clientY; dragStartS = sTarget; dragLastT = performance.now(); dragV = 0;
  });
  addEventListener('pointermove', (e) => {
    mouse.tx = e.clientX; mouse.ty = e.clientY;
    if (!dragging) return;
    const dy = dragStartY - e.clientY;
    dragMoved = Math.max(dragMoved, Math.abs(dy));
    const now = performance.now();
    dragV = lerp(dragV, (dragLastY - e.clientY) / Math.max(1, now - dragLastT), .4);
    dragLastY = e.clientY; dragLastT = now;
    if (dragMoved > 6) { dir = Math.sign(dy) || dir; pushTarget(dragStartS + dy / (innerHeight * .55)); lastInput = now; snapped = false; }
  });
  const release = () => {
    mouse.down = false; cursor.classList.remove('down');
    holding = false;
    if (!dragging) return;
    dragging = false;
    if (dragMoved <= 6) { step(1); return; }          // 没拖动 = 点击，前进一句
    pushTarget(sTarget + dragV * 1.1);                // 甩出去的惯性
    lastInput = performance.now(); snapped = false;
  };
  addEventListener('pointerup', release);
  addEventListener('pointercancel', release);

  let keyHold = false;
  addEventListener('keydown', (e) => {
    if (body.dataset.phase !== 'play') return;
    if (!$('#menu').hidden) { if (e.key === 'Escape') closeMenu(); return; }
    const b = seq[curIdx];
    if (b && b.type === 'choice' && !b.picked && /^[1-9]$/.test(e.key)) { els.get(b).opts[+e.key - 1]?.btn.click(); return; }
    if (e.target.closest && e.target.closest('button') && (e.key === 'Enter' || e.key === ' ')) return;
    if (b && b.hold && !b.held && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); if (!e.repeat) { holding = true; keyHold = true; } return; }
    if (e.repeat && (e.key === ' ' || e.key === 'Enter')) return;
    if ([' ', 'Enter', 'ArrowDown', 'ArrowRight', 'PageDown'].includes(e.key)) { e.preventDefault(); step(1); }
    if (['ArrowUp', 'ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); step(-1); }
  });
  addEventListener('keyup', (e) => { if (keyHold && (e.key === ' ' || e.key === 'Enter')) { holding = false; keyHold = false; } });

  /* ───────── 光标 ───────── */
  const curCache = { cls: null, label: null, ring: null, hp: null };
  function cursorState(t) {
    const tgt = document.elementFromPoint(mouse.tx, mouse.ty);
    const onBtn = tgt && tgt.closest && tgt.closest('button');
    const b = seq[curIdx];
    let label = '', cls = '', ring = '';
    if (body.dataset.phase === 'gate') {
      if (gateHolding || (onBtn && onBtn.id === 'gateYes')) { cls = 'hold'; label = gateHolding ? '' : '按住'; }
      else if (onBtn) cls = 'hover';
    } else if (body.dataset.phase === 'play') {
      if (onBtn) { cls = 'hover'; ring = onBtn.style.getPropertyValue('--c-opt'); }
      else if (b && b.type === 'cg' && hoverCard) { label = WHO[hoverCard].name; if (b.hold && !b.held) cls = 'hold'; }
      else if (b && b.hold && !b.held) { cls = 'hold'; label = holding ? '' : '按住'; }
      else if (s < .7) label = '滚动';
    }
    // 只在变化时写样式，避免每帧触发样式重算
    const nextCls = cls + (mouse.down ? ' down' : '');
    if (curCache.cls !== nextCls) { cursor.className = nextCls; curCache.cls = nextCls; }
    if (curCache.label !== label) {
      if (label) { cursor.dataset.label = ''; curLabel.textContent = label; } else delete cursor.dataset.label;
      curCache.label = label;
    }
    const nextRing = ring || 'var(--moon)';
    if (curCache.ring !== nextRing) { cursor.style.setProperty('--c-ring', nextRing); curCache.ring = nextRing; }
    const hp = (body.dataset.phase === 'gate' ? gateP : (b && b.hold && !b.held ? holdP : 0)).toFixed(3);
    if (curCache.hp !== hp) { cursor.style.setProperty('--hp', hp); curCache.hp = hp; }
  }

  /* ───────── CG 悬停 ───────── */
  let hoverCard = null;
  function cgHover() {
    hoverCard = null;
    const b = seq[curIdx];
    if (!b || b.type !== 'cg') { cgGlow.classList.remove('on'); cgTarget.amt = 0; return; }
    let fx, fy, w, left;
    if (GL) {
      const size = imgSize[b.bg]; if (!size) return;
      const rs = innerWidth / innerHeight, ri = size[0] / size[1];
      const ux = mouse.tx / innerWidth, uy = mouse.ty / innerHeight;
      const z = camNow.z * 1.05, depth = .3 + .7 * clamp((uy - .1) / .9);
      let px = camNow.x + (ux - camNow.x) / z - mouse.sx * .02 * depth;
      let py = camNow.y + (uy - camNow.y) / z - mouse.sy * .013 * depth;
      if (rs > ri) py = (py - .5) * ri / rs + .5; else px = (px - .5) * rs / ri + .5;
      fx = px; fy = py;
      // 图片 x → 屏幕 x 的线性关系（用于把光放到卡片中心）
      const toScreen = (ix) => { let q = rs > ri ? ix : (ix - .5) * ri / rs + .5; return (camNow.x + (q + mouse.sx * .02 * depth - camNow.x) * z) * innerWidth; };
      left = toScreen(0); w = toScreen(1) - left;
    } else {
      const img = bgFront.querySelector('img');
      if (!img.naturalWidth) return;
      const rc = img.getBoundingClientRect();
      const sc = Math.max(rc.width / img.naturalWidth, rc.height / img.naturalHeight);
      w = img.naturalWidth * sc; left = rc.left + (rc.width - w) / 2;
      fx = (mouse.tx - left) / w;
      fy = (mouse.ty - rc.top) / rc.height;
    }
    if (fy > .05 && fy < .82) for (const [who, a, z] of CG_CARDS) if (fx >= a && fx <= z) { hoverCard = who; cgGlow.style.setProperty('--gx-cg', `${(left + (a + z) / 2 * w).toFixed(0)}px`); cgGlow.style.setProperty('--gc', WHO[who].hex); }
    cgGlow.classList.toggle('on', !!hoverCard || holding);
    if (holding && !hoverCard) { cgGlow.style.setProperty('--gx-cg', `${mouse.tx}px`); cgGlow.style.setProperty('--gc', '#fff4e0'); }
    if (hoverCard) { const [, a0, z0] = CG_CARDS.find((c) => c[0] === hoverCard); cgTarget.x = (left + (a0 + z0) / 2 * w) / innerWidth; cgTarget.col = hexRgb(WHO[hoverCard].hex); cgTarget.amt = 1; }
    else if (holding) { cgTarget.x = mouse.tx / innerWidth; cgTarget.col = [1, .96, .88]; cgTarget.amt = .8; }
    else cgTarget.amt = 0;
  }

  /* ───────── 每帧 ───────── */
  let lastT = performance.now();
  function frame(t) {
    const dt = Math.min(.05, (t - lastT) / 1000); lastT = t;
    const playing = body.dataset.phase === 'play';

    // 鼠标：原始 / 平滑两套
    mouse.x = mouse.tx; mouse.y = mouse.ty;
    mouse.nx = (mouse.x / innerWidth) * 2 - 1; mouse.ny = (mouse.y / innerHeight) * 2 - 1;
    mouse.sx = lerp(mouse.sx, mouse.nx, .07); mouse.sy = lerp(mouse.sy, mouse.ny, .07);
    mouse.rx = lerp(mouse.rx, mouse.x, .2); mouse.ry = lerp(mouse.ry, mouse.y, .2);
    if (!GL || body.dataset.phase !== 'play') {
      root.style.setProperty('--mx', `${mouse.rx.toFixed(1)}px`);
      root.style.setProperty('--my', `${mouse.ry.toFixed(1)}px`);
    }
    curDot.style.transform = `translate3d(${mouse.x}px,${mouse.y}px,0)`;
    curRing.style.transform = `translate3d(${mouse.rx.toFixed(1)}px,${mouse.ry.toFixed(1)}px,0)`;

    if (playing) {
      // 松手吸附：朝最后滚动的方向，过了 25% 就去下一句
      if (!snapped && !dragging && t - lastInput > 170) {
        const u = sTarget - REST, base = Math.floor(u), frac = u - base;
        const to = dir > 0 ? (frac > .25 ? base + 1 : base) : (frac < .75 ? base : base + 1);
        pushTarget(to + REST); snapped = true;
        startTween(sTarget, 1300);
      }
      // 自动播放：停稳后按字数停留，再前进
      if (auto && Math.abs(sTarget - s) < .01 && !dragging) {
        const b = seq[curIdx];
        const dwell = b ? 1400 + ((b.text || '').length * 90) + (b.type === 'chapter' ? 1200 : 0) : 2000;
        if (t - restSince > dwell && !blocked(b) && b.type !== 'end') { step(1); restSince = t; }
      } else if (Math.abs(sTarget - s) > .01) restSince = t;

      // 长按
      const hb = seq[curIdx];
      if (hb && hb.hold && !hb.held) {
        holdP = clamp(holdP + (holding ? dt / 1.6 : -dt / .9));
        if (holdP >= 1) { hb.held = true; holding = false; holdP = 1; AU.cue('bloom'); }
      }

      sPrev = s;
      if (tween) {
        const k = clamp((t - tween.start) / tween.dur);
        s = tween.from + (tween.to - tween.from) * (.5 - .5 * Math.cos(Math.PI * k));
        if (k >= 1) { s = tween.to; tween = null; }
      } else {
        s += (sTarget - s) * (reduced ? .35 : .085);
        if (Math.abs(sTarget - s) < .0005) s = sTarget;
      }
      vel = s - sPrev;
      fxVel = tween ? vel * .3 : vel;
      fwd = vel > .0003 || holding;
      if (Math.abs(vel) > .004) wasMoving = true;
      else if (wasMoving && Math.abs(sTarget - s) < .003) { wasMoving = false; AU.cue('snap'); }
      over *= .88; if (Math.abs(over) < .002) over = 0;

      const i = clamp(Math.floor(s), 0, seq.length - 1);
      if (i !== curIdx) enterBeat(i);
      const b = seq[i], r = elFor(b);
      const lt = s - i;
      // 停在 .5；.5→.92 旧的退场，.92→1.06 留白，下一句 .06→.5 入场 —— 整段过渡时间都被用上
      const pin = clamp((lt - .06) / .44), pout = clamp((lt - .5) / .42);

      if (r.mode === 'head') renderHead(r, pin, pout);
      else if (b.type === 'choice') renderChoice(b, r, pin, pout);
      else renderSay(b, r, pin, pout);

      // 背景：换景的那一句，新背景从中心圆形张开，半径就是滚动进度
      const k = inherit(i, 'bg'), kp = i > 0 ? inherit(i - 1, 'bg') : k;
      if (GL) {
        glState.a = kp; glState.b = k;
        glState.mix = k !== kp ? (reduced ? (pin > .5 ? 1 : 0) : easeIO(pin)) : 1;
      } else if (k !== kp) {
        setImg(bgBack, kp); setImg(bgFront, k);
        const rad = reduced ? (pin > .5 ? 100 : 0) : easeIO(pin) * 86;
        bgFront.style.clipPath = rad >= 85.9 ? '' : `circle(${rad.toFixed(2)}% at ${(mouse.rx / innerWidth * 100).toFixed(1)}% ${(mouse.ry / innerHeight * 100).toFixed(1)}%)`;
      } else {
        setImg(bgFront, k); bgFront.style.clipPath = '';
      }
      bgFront.style.setProperty('--hold', (b.hold ? holdP : 0).toFixed(3));

      // 镜头：在相邻两句的镜头之间按滚动位置插值；滚得快会多推一点
      const u = clamp(s - REST, 0, seq.length - 1), k0 = Math.floor(u), f = u - k0;
      const c0 = inherit(k0, 'cam') || [.5, .5, 1.06], c1 = inherit(Math.min(k0 + 1, seq.length - 1), 'cam') || c0;
      const punch = reduced ? 0 : Math.min(.06, Math.abs(fxVel) * 1.2);
      camNow.x = lerp(c0[0], c1[0], f); camNow.y = lerp(c0[1], c1[1], f);
      camNow.z = lerp(c0[2], c1[2], f) + punch + (b.hold ? holdP * .1 : 0) + (reduced ? 0 : Math.sin(t / 4200) * .004);
      const mx = reduced ? 0 : mouse.sx, my = reduced ? 0 : mouse.sy;
      const bgT = `translate3d(${(-mx * 28).toFixed(1)}px,${(-my * 18).toFixed(1)}px,0) rotateY(${(mx * 1.8).toFixed(2)}deg) rotateX(${(-my * 1.2).toFixed(2)}deg) scale(${camNow.z.toFixed(4)})`;
      if (GL) {
        const pm = POST[body.dataset.mode] || POST.narr, kk = reduced ? 1 : .06;
        for (const key of ['veil', 'left', 'torch', 'tintAmt', 'cgGrad']) post[key] += (pm[key] - post[key]) * kk;
        const tc = (r.mode === 'line' && WHO[b.who]) ? hexRgb(WHO[b.who].hex) : null;
        if (tc) for (let q = 0; q < 3; q++) post.tint[q] += (tc[q] - post.tint[q]) * .08;
        post.cgAmt += (cgTarget.amt - post.cgAmt) * .12;
        post.cgX += (cgTarget.x - post.cgX) * .2;
        for (let q = 0; q < 3; q++) post.cgCol[q] += (cgTarget.col[q] - post.cgCol[q]) * .15;
        const la = LOOK[glState.a] || LOOK.night, lb = LOOK[glState.b] || LOOK.night;
        const hb2 = b.hold ? holdP : 0;
        GL.frame({
          a: glState.a, b: glState.b, mix: glState.mix,
          cam: [camNow.x, camNow.y, camNow.z], tilt: [mx, my],
          mouse: [mouse.rx / innerWidth, mouse.ry / innerHeight],
          vel: reduced ? 0 : fxVel, time: t / 1000,
          lightA: la.light, lightB: lb.light,
          gradeA: [la.bright, la.sat, la.ray], gradeB: [lb.bright + hb2 * .1, lb.sat, lb.ray + hb2 * .9],
          post,
          points: motePts, pointCount: stepMotes(t),
        });
      } else {
        for (const layer of [bgFront, bgBack]) {
          layer.style.transformOrigin = `${(camNow.x * 100).toFixed(2)}% ${(camNow.y * 100).toFixed(2)}%`;
          layer.style.transform = bgT;
        }
      }

      // 角色：入场、退场都跟着滚动；同一人连续说话就不退场
      const who = r.mode === 'line' ? b.who : null;
      const pb = seq[i - 1], nb = seq[i + 1];
      const prevSame = who && pb && pb.type === 'line' && pb.who === who;
      const nextSame = who && nb && nb.type === 'line' && nb.who === who;
      const enter = prevSame ? 1 : easeOut(pin), exit = nextSame ? 0 : easeIO(pout);
      for (const key of Object.keys(actors)) {
        const a = actors[key];
        if (key !== who) { if (a.last !== 'off') { a.fig.style.opacity = 0; a.fig.style.visibility = 'hidden'; a.last = 'off'; } continue; }
        const op = enter * (1 - exit);
        const x = (1 - enter) * 7 - exit * 3;  // vw
        const tf = `translate3d(calc(${x.toFixed(2)}vw + ${(mx * 34).toFixed(1)}px),${(my * 12 + fxVel * -900).toFixed(1)}px,0) rotateY(${(-mx * 3).toFixed(2)}deg)`;
        a.fig.style.opacity = op.toFixed(3);
        a.fig.style.transform = tf;
        a.fig.style.visibility = op < .002 ? 'hidden' : 'visible';
        a.last = 'on';
        // 光环跟滚动一起转，滚得越快转得越快
        a.halo.style.transform = `translate(-50%,-6%) rotate(${(s * 24 + t / 1000 * 3).toFixed(2)}deg) scale(${(.85 + .15 * enter).toFixed(3)})`;
      }

      // 文字层的视差：与背景反向
      beatsEl.style.transform = `translate3d(${(mx * 10).toFixed(1)}px,0,0)`;

      // 幽灵字：随滚动横移，随鼠标反向
      const gOp = (clamp(pin * 1.5) * (1 - pout) * .34).toFixed(3);
      ghost.style.opacity = gOp;
      ghost.style.transform = `translate3d(calc(${(12 - lt * 34).toFixed(2)}vw + ${(-mx * 60).toFixed(1)}px),-50%,0)`;

      setT(trackFill, curCache, '_tf', `scaleY(${(clamp((s - REST) / Math.max(1, seq.length - 1))).toFixed(3)})`);
      setO(hint, curCache, '_h', clamp(1 - (s - REST) * 6).toFixed(2));
      setO(gateHint, curCache, '_gh', t < gateHintUntil ? '1' : '0');

      cgHover();
    }
    cursorState(t);
    gateFrame(dt);
    {
      const hb3 = seq[curIdx];
      AU.frame(playing ? fxVel : 0, body.dataset.phase === 'gate' ? gateP : (playing && hb3 && hb3.hold && !hb3.held ? holdP : 0));
    }
    requestAnimationFrame(frame);
  }

  /* ───────── 月光尘埃：会躲开光标，滚动时被拉成光丝 ───────── */
  function motes() {
    if (reduced || GL) return;
    const cv = $('#motes'), ctx = cv.getContext('2d');
    let w, h, dpr;
    const P = [];
    const resize = () => { dpr = Math.min(1.5, devicePixelRatio || 1); w = cv.width = innerWidth * dpr; h = cv.height = innerHeight * dpr; };
    resize(); addEventListener('resize', resize);
    for (let i = 0; i < 90; i++) P.push({ x: Math.random(), y: Math.random(), vx: 0, vy: 0, r: .4 + Math.random() * 1.6, v: .00004 + Math.random() * .00012, ph: Math.random() * 6.28 });
    const tick = (t) => {
      if (!document.hidden && body.dataset.phase === 'play') {
        ctx.clearRect(0, 0, w, h);
        const mxp = mouse.rx / innerWidth, myp = mouse.ry / innerHeight;
        const streak = Math.max(-.035, Math.min(.035, vel * 1.1));
        for (const p of P) {
          const dx = p.x - mxp, dy = (p.y - myp) * innerHeight / innerWidth, d2 = dx * dx + dy * dy;
          if (d2 < .012) { const f = (.012 - d2) * .9; p.vx += dx * f; p.vy += dy * f; }
          p.vx *= .93; p.vy *= .93;
          p.y += -p.v * 16 + p.vy - streak * p.r * .05;
          p.x += p.vx + Math.sin(t / 3000 + p.ph) * .00004;
          if (p.y < -.02) { p.y = 1.02; p.x = Math.random(); }
          if (p.y > 1.03) { p.y = -.01; p.x = Math.random(); }
          if (p.x < -.02) p.x = 1.02; if (p.x > 1.02) p.x = -.02;
          const a = .18 + .32 * (.5 + .5 * Math.sin(t / 900 + p.ph));
          ctx.strokeStyle = ctx.fillStyle = `rgba(236,230,214,${a.toFixed(3)})`;
          const len = Math.abs(streak) * p.r * h * .16;
          if (len > 1.5) {
            ctx.lineWidth = p.r * dpr; ctx.beginPath();
            ctx.moveTo(p.x * w, p.y * h); ctx.lineTo(p.x * w, p.y * h + Math.sign(streak) * len); ctx.stroke();
          } else {
            ctx.beginPath(); ctx.arc(p.x * w, p.y * h, p.r * dpr, 0, 6.283); ctx.fill();
          }
        }
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  /* ───────── 加载 ───────── */
  function wavePath(p, phase) {
    let d = '';
    const W = 240 * p;
    for (let x = 0; x <= W; x += 3) {
      const y = 6 + Math.sin(x / 9 + phase) * 3.2 * (.4 + .6 * Math.sin((x / 240) * Math.PI));
      d += (x ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(2);
    }
    return d || 'M0 6';
  }
  function preload() {
    const urls = [...new Set([
      ...Object.values(BG),
      ...[...SCRIPT, ...Object.values(ROUTES).flat()].filter((b) => WHO[b.who] && b.type === 'line').map((b) => sprite(b.who, b.face)),
    ])];
    let done = 0, shown = 0;
    const emblem = $('.ld-emblem'), fill = $('#waveFill'), base = $('.ld-wave-base'), pct = $('#ldPct'), ld = $('#loader');
    const finished = Promise.all([
      new Promise((res) => urls.forEach((u) => {
        const im = new Image();
        im.onload = im.onerror = () => {
          const key = Object.keys(BG).find((k) => BG[k] === u);
          if (key) imgSize[key] = [im.naturalWidth, im.naturalHeight];
          if (++done === urls.length) res();
        };
        im.src = u;
      })),
      ...(GL ? Object.keys(BG).map((k) => GL.load(k)) : []),
    ]);
    const MIN = reduced ? 300 : 2400, t0 = performance.now();
    const anim = (t) => {
      shown += (done / urls.length - shown) * .06;
      const p = Math.min(shown, Math.min(1, (performance.now() - t0) / MIN));
      emblem.style.setProperty('--p', p.toFixed(3));
      fill.setAttribute('d', wavePath(p, t / 400));
      base.setAttribute('d', wavePath(1, t / 400));
      pct.textContent = Math.round(p * 100);
      ld.setAttribute('aria-valuenow', Math.round(p * 100));
      if (body.dataset.phase === 'loading') requestAnimationFrame(anim);
    };
    requestAnimationFrame(anim);
    return Promise.all([finished, new Promise((r) => setTimeout(r, MIN))]).then(() => new Promise((r) => {
      const wait = () => (shown > .985 ? r() : requestAnimationFrame(wait));
      shown = Math.max(shown, .9); wait();
    }));
  }

  /* ───────── 入口：长按「记住它们」 ───────── */
  let gateHolding = false, gateP = 0, gateDownAt = 0;
  const gateYes = $('#gateYes'), gateTilt = $('#gateTilt'), gateTip = $('#gateTip');
  function gateFrame(dt) {
    if (body.dataset.phase !== 'gate') return;
    gateP = clamp(gateP + (gateHolding ? dt / 1.1 : -dt / .5));
    root.style.setProperty('--gh', gateP.toFixed(3));
    if (!reduced) {
      gateTilt.style.setProperty('--ry', `${(mouse.sx * 5).toFixed(2)}deg`);
      gateTilt.style.setProperty('--rx', `${(-mouse.sy * 4).toFixed(2)}deg`);
    }
    if (gateP >= 1) {
      gateHolding = false;
      AU.cue('gate');
      body.dataset.phase = 'leaving-gate';
      root.style.setProperty('--gh', '0');
      setTimeout(() => { s = .02; sTarget = REST; snapped = true; body.dataset.phase = 'play'; }, 1400);
    }
  }
  const gateStart = (e) => { e.preventDefault(); AU.start(); gateHolding = true; gateDownAt = performance.now(); gateTip.classList.remove('on'); };
  const gateEnd = () => {
    if (!gateHolding) return;
    gateHolding = false;
    if (performance.now() - gateDownAt < 280 && gateP < .5) {
      gateYes.classList.remove('shake'); void gateYes.offsetWidth; gateYes.classList.add('shake');
      gateTip.classList.add('on');
    }
  };
  gateYes.addEventListener('pointerdown', gateStart);
  addEventListener('pointerup', gateEnd);
  gateYes.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) gateStart(e); });
  gateYes.addEventListener('keyup', (e) => { if (e.key === 'Enter' || e.key === ' ') { gateHolding = false; } });
  gateYes.addEventListener('click', (e) => e.preventDefault());
  $('#gateNo').addEventListener('click', () => { $('#gate').classList.add('denied'); $('#gateDenied').hidden = false; $('#gateBack').focus(); });
  $('#gateBack').addEventListener('click', () => { $('#gate').classList.remove('denied'); $('#gateDenied').hidden = true; gateYes.focus(); });

  /* ───────── 目录 / 自动 ───────── */
  function openMenu() {
    const list = $('#menuList');
    list.innerHTML = '';
    seq.forEach((b, i) => {
      if (!b.label) return;
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      const [a, c] = b.label.split(' · ');
      btn.innerHTML = '<span></span><small></small>';
      btn.firstChild.textContent = a; btn.lastChild.textContent = c || '';
      btn.addEventListener('click', () => { closeMenu(); s = i + .02; sTarget = i + REST; snapped = true; curIdx = -1; tween = null; });
      li.appendChild(btn); list.appendChild(li);
    });
    $('#menu').hidden = false;
    $('#menuBtn').setAttribute('aria-expanded', 'true');
    list.querySelector('button')?.focus();
  }
  function closeMenu() { $('#menu').hidden = true; $('#menuBtn').setAttribute('aria-expanded', 'false'); $('#menuBtn').focus(); }
  $('#menuBtn').addEventListener('click', (e) => { e.stopPropagation(); $('#menu').hidden ? openMenu() : closeMenu(); });
  $('#menuClose').addEventListener('click', closeMenu);
  $('#menu').addEventListener('click', (e) => { if (e.target.id === 'menu') closeMenu(); });
  $('#autoBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    auto = !auto;
    e.currentTarget.setAttribute('aria-pressed', String(auto));
    restSince = performance.now();
  });

  /* ───────── 声音开关 ───────── */
  const soundBtn = $('#soundBtn');
  soundBtn.setAttribute('aria-pressed', String(AU.on));
  soundBtn.addEventListener('click', (e) => { e.stopPropagation(); AU.start(); soundBtn.setAttribute('aria-pressed', String(AU.toggle())); });
  const wake = () => AU.start();
  addEventListener('pointerdown', wake, { once: true });
  addEventListener('keydown', wake, { once: true });

  /* ───────── 调试接口（截图脚本用） ───────── */
  window.__cine = {
    post, LOOK,
    get s() { return s; }, get target() { return sTarget; }, get idx() { return curIdx; }, get hold() { return holdP; },
    seek(v) { s = sTarget = v; snapped = true; tween = null; },
    get tweening() { return !!tween; },
    pick(n) { const c = seq.find((b) => b.type === 'choice'); const r = elFor(c); r.opts[n].btn.click(); },
  };

  /* ───────── 启动 ───────── */
  const qs = new URLSearchParams(location.search);
  motes();
  requestAnimationFrame(frame);
  preload().then(() => {
    if (qs.has('at')) {
      if (qs.has('route')) { const c = seq.find((b) => b.type === 'choice'); c.picked = c.options.find((o) => o.route === qs.get('route')); seq.splice(seq.indexOf(c) + 1, 0, ...ROUTES[qs.get('route')]); }
      const at = Math.min(+qs.get('at'), seq.length - 1);
      s = sTarget = at + (qs.has('lt') ? +qs.get('lt') : REST);
      body.dataset.phase = 'play';
    } else {
      body.dataset.phase = 'gate';
      setTimeout(() => body.classList.add('gate-ready'), 2400);
    }
  });
})();
