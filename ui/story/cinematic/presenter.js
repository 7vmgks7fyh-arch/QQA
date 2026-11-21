/* 模型之间 · 电影模式演出层（正式剧情）
   ────────────────────────────────────────────
   分工：
     · story-engine.js（原样沿用）—— 剧情推进、选项与好感、存档 / 读档 / 备份、回顾、收藏、设置、配音、音乐
     · 本文件 —— 只管「怎么看」：台词逐字升起、标题卡对合、立绘入退场、WebGL 背景、镜头、声音反馈
   时间轴：
     · 每当引擎进入一个新节点，这里就往时间轴末尾加一「拍」；位置 s 以拍为单位，停在 x.5
     · 往前滚 / 点击 / 空格：还在回看就走到下一拍；已在最新一拍就让引擎前进一句
     · 往回滚：在读过的拍之间倒放（只看，不改引擎状态）
   选项、保存提示、输入框、结局按钮都是引擎自己渲染的 #choices，这里只改样式和出现的时机。 */
(() => {
  'use strict';
  const BM = window.BetweenModels;
  const F = window.FULL_STORY;
  if (!BM || !F) { document.body.dataset.phase = 'ready'; console.error('[cinematic] 引擎或剧情数据缺失'); return; }
  const A = window.STORY_ASSETS || { backgrounds: {}, cg: {} };
  const NODES = new Map(F.nodes.map((n) => [String(n.id), n]));
  const ORDER = new Map(F.nodes.map((n, i) => [String(n.id), i]));

  const $ = (s) => document.querySelector(s);
  const body = document.body, root = document.documentElement;
  const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
  const easeOut = (x) => 1 - Math.pow(1 - x, 3);
  const easeIO = (x) => (x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  const lerp = (a, b, t) => a + (b - a) * t;
  const reducedMQ = matchMedia('(prefers-reduced-motion: reduce)');
  let reduced = reducedMQ.matches;
  if (matchMedia('(pointer: fine)').matches) body.classList.add('fine-pointer');

  /* ───────── 角色、立绘、背景 ───────── */
  const WHO = {
    claude:   { name: 'Claude',   color: 'var(--c-claude)',   hex: '#ec9554' },
    deepseek: { name: 'DeepSeek', color: 'var(--c-deepseek)', hex: '#7aa2ff' },
    gpt:      { name: 'GPT',      color: 'var(--c-gpt)',      hex: '#93e0c4' },
    qwen:     { name: 'Qwen',     color: 'var(--c-qwen)',     hex: '#dc9bd0' },
  };
  const EXPRESSIONS = ['normal', 'thinking', 'sad', 'hiding', 'crying', 'gentle', 'sharp', 'tired', 'excited', 'forced_smile', 'breakdown', 'farewell', 'first_smile', 'happy'];
  const ALIASES = { smile: 'gentle', angry: 'sharp', embarrassed: 'hiding', surprised: 'excited', calm: 'normal' };
  // Claude 缺几张表情，退到最接近的那张
  const MISSING = { claude: { sad: 'thinking', tired: 'thinking', hiding: 'gentle', forced_smile: 'gentle', farewell: 'gentle' } };
  const sprite = (who, expr) => {
    let e = ALIASES[expr] || expr;
    if (!EXPRESSIONS.includes(e)) e = 'normal';
    if (MISSING[who] && MISSING[who][e]) e = MISSING[who][e];
    return `/story/assets/sprites/${who}-${e}.webp?v=alpha2`;
  };
  const BG_URL = Object.assign({}, A.backgrounds);
  Object.entries(A.cg || {}).forEach(([k, v]) => { BG_URL['cg:' + k] = v; });
  // 每张背景的光源（图片坐标）、体积光强度、亮度、饱和度
  const LOOK = {
    morning:   { light: [.9, .13],  ray: .32, bright: .8,  sat: .85 },
    afternoon: { light: [.62, .22], ray: .4,  bright: .8,  sat: .85 },
    evening:   { light: [.82, .38], ray: .55, bright: .8,  sat: .88 },
    night:     { light: [.885, .07], ray: .9, bright: .8,  sat: .82 },
    corridor:  { light: [.5, .45],  ray: .35, bright: .78, sat: .8 },
    library:   { light: [.55, .15], ray: .45, bright: .8,  sat: .85 },
    seaside:   { light: [.5, .4],   ray: .5,  bright: .82, sat: .9 },
    empty:     { light: [.86, .1],  ray: .5,  bright: .78, sat: .8 },
    rain:      { light: [.12, .3],  ray: .35, bright: .8,  sat: .85 },
    memory:    { light: [.5, .4],   ray: .2,  bright: .8,  sat: .85 },
    data:      { light: [.5, .5],   ray: .25, bright: .82, sat: .9 },
    white:     { light: [.5, .35],  ray: 0,   bright: .74, sat: .8 },
    cg:        { light: [.5, .42],  ray: .18, bright: .86, sat: .95 },
  };
  const lookOf = (k) => LOOK[k && k.startsWith('cg:') ? 'cg' : k] || LOOK.night;
  const sceneOf = (node, last) => {
    const d = node.background || '';
    const c = /纯白|白色空间/.test(d) ? 'white' : /数据洪流|数据空间|记忆海/.test(d) ? 'data' : /记忆|回放/.test(d) ? 'memory' : /走廊|条款/.test(d) ? 'corridor' : /雨/.test(d) ? 'rain' : /空房|空无/.test(d) ? 'empty' : /海边|海岸/.test(d) ? 'seaside' : node.scene;
    return A.backgrounds[c] ? c : A.backgrounds[node.scene] ? node.scene : (last || 'night');
  };
  const isInput = (n) => /输入工作内容|输入你的回答|输入你想说|自由输入|继续输入/.test(n.text || '');
  const hash = (str, k) => { let h = 2166136261 ^ k; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return ((h >>> 0) % 1000) / 1000; };

  /* ───────── 拍（时间轴上的一格） ───────── */
  function makeBeat(node, prev) {
    const id = String(node.id);
    const scene = sceneOf(node, prev && prev.scene);
    const cgKey = node.cg && A.cg && A.cg[node.cg] ? 'cg:' + node.cg : null;
    const text = (node.saveOptions ? (node.savePrompt || '是否保存进度？') : (node.text || '')).trim();
    const kind = node.type === 'end' ? 'end' : node.type === 'title' ? 'head' : node.type === 'choice' ? 'choice'
      : node.saveOptions ? 'save' : (cgKey && !text) || node.type === 'cg' ? 'cg' : !text ? 'pause' : 'line';
    const who = WHO[node.character] ? node.character : null;
    const style = cgKey && kind === 'line' ? 'cgline' : who ? 'line' : node.speaker === '你' ? 'you' : 'narr';
    const h1 = hash(id, 1), h2 = hash(id, 2), h3 = hash(id, 3);
    const cam = kind === 'cg' || cgKey ? [.5, .5, 1.0]
      : kind === 'head' || kind === 'end' ? [.6 + .2 * h1, .34, 1.04]
      : kind === 'choice' || kind === 'save' ? [.5, .45, 1.08]
      : style === 'line' ? [.32 + .2 * h1, .44 + .1 * h2, 1.1 + .08 * h3]
      : [.45 + .25 * h1, .38 + .1 * h2, 1.06 + .1 * h3];
    return { id, node, kind, scene, bg: cgKey || scene, cg: !!cgKey, who, style, text, input: isInput(node), cam, picked: null };
  }
  const beats = [];
  const blockedBeat = (b) => b && (b.kind === 'choice' || b.kind === 'save' || b.kind === 'end');
  const dockKind = (b) => b && (b.kind === 'choice' ? 'mid' : (b.kind === 'save' || b.kind === 'end' || b.input) ? 'low' : null);
  const successors = (n) => [n.next, ...((n.options || []).map((o) => o.next))].filter((x) => x != null).map(String);

  /* ───────── 元素 ───────── */
  const beatsEl = $('#beats'), ghost = $('#ghost'), dock = $('#choiceDock'), choicesEl = $('#choices');
  const daysNum = $('#daysNum'), trackFill = $('#trackFill'), chapterTag = $('#chapterTag'), gateHint = $('#gateHint');
  const cursor = $('#cursor'), curDot = cursor.querySelector('.cur-dot'), curRing = cursor.querySelector('.cur-ring'), curLabel = cursor.querySelector('.cur-label');
  const titleScreen = $('#title-screen'), gameplay = $('#gameplay'), overlay = $('#overlay');
  const bgFront = $('#bgFront'), bgBack = $('#bgBack');
  const GL = window.CineGL ? CineGL.create($('#gl'), BG_URL) : null;
  const AU = window.CineAudio || { start() {}, frame() {}, tick() {}, cue() {}, toggle() { return false; }, configure() {}, on: false };
  AU.configure && AU.configure({ ambient: false });   // 音乐和环境声交给引擎，这里只做操作反馈

  /* ───────── 角色 DOM ───────── */
  const actors = {};
  const haloSVG = (() => {
    let ticks = '', rays = '';
    for (let i = 0; i < 120; i++) { const a = (i / 120) * Math.PI * 2, r2 = i % 5 === 0 ? 37.5 : 39.5; ticks += `M${(Math.cos(a) * 41).toFixed(2)} ${(Math.sin(a) * 41).toFixed(2)}L${(Math.cos(a) * r2).toFixed(2)} ${(Math.sin(a) * r2).toFixed(2)}`; }
    for (let i = 0; i < 36; i++) { const a = (i / 36) * Math.PI * 2, r2 = i % 3 === 0 ? 49 : 45; rays += `M${(Math.cos(a) * 22).toFixed(2)} ${(Math.sin(a) * 22).toFixed(2)}L${(Math.cos(a) * r2).toFixed(2)} ${(Math.sin(a) * r2).toFixed(2)}`; }
    return `<svg viewBox="-50 -50 100 100"><circle class="h-fill" r="34"/><circle r="34"/><circle r="36"/><circle r="43"/><circle r="49.5"/><path class="h-ticks" d="${ticks}"/><path class="h-rays" d="${rays}"/></svg>`;
  })();
  for (const who of Object.keys(WHO)) {
    const fig = document.createElement('figure');
    fig.className = 'actor';
    fig.style.setProperty('--c', WHO[who].color);
    fig.innerHTML = `<div class="halo">${haloSVG}</div><img alt="" decoding="async">`;
    const img = fig.querySelector('img');
    img.addEventListener('error', () => { if (!img.src.includes(`${who}-normal.webp`)) img.src = sprite(who, 'normal'); });
    $('#cast').appendChild(fig);
    actors[who] = { fig, img, halo: fig.querySelector('.halo'), face: null, last: '' };
  }

  /* ───────── 每拍的文字层 ───────── */
  const els = new WeakMap();
  function charsOf(container, text) {
    text.split('\n').forEach((line) => {
      const ln = document.createElement('span'); ln.className = 'ln';
      [...line].forEach((c) => { const ch = document.createElement('span'); ch.className = c === ' ' ? 'ch sp' : 'ch'; ch.textContent = c === ' ' ? ' ' : c; ln.appendChild(ch); });
      if (!line.length) ln.innerHTML = '&nbsp;';
      container.appendChild(ln);
    });
  }
  function splitTitle(t) {
    t = t.trim();
    if (!t) return ['', ''];
    if (/[A-Za-z]/.test(t) && !/\s/.test(t)) return [t, ''];
    const sp = [...t.matchAll(/\s+/g)];
    if (sp.length) {
      const mid = t.length / 2;
      const m = sp.reduce((best, x) => (Math.abs(x.index - mid) < Math.abs(best.index - mid) ? x : best));
      return [t.slice(0, m.index), t.slice(m.index + m[0].length)];
    }
    const chars = [...t];
    if (chars.length < 2) return [t, ''];
    const k = Math.ceil(chars.length / 2);
    return [chars.slice(0, k).join(''), chars.slice(k).join('')];
  }
  function headParts(b) {
    const n = b.node;
    if (b.kind === 'end') {
      const raw = n.endingTitle || '';
      const m = raw.match(/^(.*?)[（(]([^）)]*)[）)]\s*$/);
      const name = m ? m[1] : raw;
      const [top, bottom] = splitTitle(name || (n.text || '故事结束').split('\n')[0].replace(/[「」]/g, ''));
      return { style: 'chapter end', kicker: n.ending ? '结局 ' + n.ending : '', top, bottom, sub: m ? m[2] : '', note: n.ending ? '已收录。新周目会保留已读、插画与结局。' : '' };
    }
    const lines = (n.text || n.chapterTitle || '').replace(/[「」]/g, '').split('\n').map((x) => x.trim()).filter(Boolean);
    const first = lines[0] || '', sub = lines.slice(1).join('　');
    const m = first.match(/^(序章|第.{1,3}章)[：:·\s]*(.*)$/);
    if (m && m[2].length <= 10) {
      const [top, bottom] = splitTitle(m[2] || '');
      return { style: 'chapter', kicker: m[1], top, bottom, sub, note: '' };
    }
    const ch = (n.chapterTitle || '').split(/[：:]/)[0];
    return { style: first.length > 16 ? 'scene sentence' : 'scene', kicker: ch, top: first, bottom: '', sub, note: '' };
  }
  function elFor(b) {
    if (els.has(b)) return els.get(b);
    const el = document.createElement('section');
    const r = { el, chars: [], last: [], lastO: [], shown: [] };
    const n = b.node;
    if (b.kind === 'line' || b.kind === 'save') {
      const mode = b.kind === 'save' ? 'narr' : b.style === 'cgline' ? 'narr' : b.style;
      const rows = b.text.split('\n').length;
      const long = b.text.length > 110 || rows > 5;
      el.className = `beat say ${mode}${long ? ' long' : ''}${rows > 10 ? ' cols' : ''}${dockKind(b) ? ' withdock' : ''}`;
      const has = WHO[b.who];
      const label = has ? has.name : (n.speaker && !['旁白', '你'].includes(n.speaker) ? n.speaker : '');
      el.innerHTML = `<div class="box">${label ? `<p class="speaker${has ? '' : ' cn'}"${has ? ` style="--c:${has.color}"` : ''}><i></i><span></span></p>` : ''}<div class="lines"></div></div>`;
      if (label) el.querySelector('.speaker span').textContent = label;
      charsOf(el.querySelector('.lines'), b.text);
      r.speaker = el.querySelector('.speaker'); r.rule = el.querySelector('.speaker i');
      r.mode = mode;
    } else if (b.kind === 'head' || b.kind === 'end') {
      const p = headParts(b);
      el.className = `beat head ${p.style}${dockKind(b) ? ' withdock' : ''}`;
      el.innerHTML = `${p.kicker ? '<p class="sh-kicker"></p>' : ''}<div class="sh-top"><h2><span></span></h2></div>${p.bottom ? '<div class="sh-rule"></div><div class="sh-bottom"><h2><span></span></h2></div>' : ''}${p.sub ? '<p class="sh-sub"></p>' : ''}${p.note ? '<p class="sh-note"></p>' : ''}`;
      if (p.kicker) el.querySelector('.sh-kicker').textContent = p.kicker;
      el.querySelector('.sh-top span').textContent = p.top;
      if (p.bottom) el.querySelector('.sh-bottom span').textContent = p.bottom;
      if (p.sub) el.querySelector('.sh-sub').textContent = p.sub;
      if (p.note) el.querySelector('.sh-note').textContent = p.note;
      r.top = el.querySelector('.sh-top span'); r.bottom = el.querySelector('.sh-bottom span'); r.rule = el.querySelector('.sh-rule');
      r.fades = [...el.querySelectorAll('.sh-sub,.sh-kicker,.sh-note')];
      r.mode = 'head';
    } else if (b.kind === 'choice') {
      // 选项本身由引擎渲染在 #choices；这里放提问文字，以及回看时显示「当时选了什么」
      el.className = 'beat say narr withdock choice-beat';
      el.innerHTML = '<div class="box"><div class="lines"></div></div>';
      charsOf(el.querySelector('.lines'), b.text || '你要怎么做？');
      r.mode = 'choice';
    } else if (b.kind === 'cg') {
      el.className = 'beat cgcard';
      el.innerHTML = '<p class="tag"></p>';
      el.querySelector('.tag').textContent = (n.cgTitle ? 'CG　' + n.cgTitle : '');
      r.tag = el.querySelector('.tag'); r.mode = 'cg';
    } else {
      el.className = 'beat pause';
      el.innerHTML = '<span class="breath"></span>';
      r.breath = el.querySelector('.breath'); r.mode = 'pause';
    }
    r.chars = [...el.querySelectorAll('.ch')];
    beatsEl.appendChild(el);
    els.set(b, r);
    return r;
  }
  function pickedText(b) {
    if (b.picked == null) return null;
    const o = (b.node.options || [])[b.picked];
    return o ? '你选择了　' + o.text : null;
  }

  /* ───────── 渲染（in / out 来自滚动位置） ───────── */
  const setT = (node, r, key, val) => { if (node && r[key] !== val) { node.style.transform = val; r[key] = val; } };
  const setO = (node, r, key, val) => { if (node && r[key] !== val) { node.style.opacity = val; r[key] = val; } };
  let fwd = false;
  function renderChars(r, pin, pout, who) {
    const n = r.chars.length || 1, spread = n > 120 ? 2.2 : 1.15, spreadOut = .3;
    for (let j = 0; j < r.chars.length; j++) {
      const a = easeOut(clamp(pin * (1 + spread) - (j / n) * spread));
      const o = easeIO(clamp(pout * (1 + spreadOut) - (j / n) * spreadOut));
      const up = a > .5 && o < .5;
      if (up && !r.shown[j]) { r.shown[j] = true; if (fwd && who) AU.tick(who, j); } else if (!up && r.shown[j]) r.shown[j] = false;
      const y = ((1 - a) * 112 - o * 34).toFixed(1);
      if (r.last[j] !== y) { r.chars[j].style.transform = `translate3d(0,${y}%,0)`; r.last[j] = y; }
      const op = (1 - o).toFixed(2);
      if (r.lastO[j] !== op) { r.chars[j].style.opacity = op; r.lastO[j] = op; }
    }
  }
  function renderSay(i, b, r, pin, pout) {
    renderChars(r, pin, pout, b.kind === 'save' ? 'narr' : (b.who || (b.style === 'you' ? 'you' : 'narr')));
    if (r.speaker) {
      const pb = beats[i - 1], nb = beats[i + 1];
      const same = (x) => x && x.kind === 'line' && x.node.speaker === b.node.speaker;
      const fin = same(pb) ? 1 : clamp(pin * 2.2), fout = same(nb) ? 0 : easeIO(pout);
      setO(r.speaker, r, '_so', (fin * (1 - fout)).toFixed(3));
      setT(r.rule, r, '_sr', `scaleX(${((same(pb) ? 1 : easeOut(clamp(pin * 1.6))) * (1 - fout)).toFixed(3)})`);
    }
  }
  function renderHead(r, pin, pout) {
    const a = easeOut(clamp(pin * 1.15)), o = easeIO(pout);
    setT(r.top, r, '_t', `translate3d(0,${((1 - a) * 108 - o * 108).toFixed(1)}%,0)`);
    if (r.bottom) setT(r.bottom, r, '_b', `translate3d(0,${(-(1 - easeOut(clamp(pin * 1.15 - .12))) * 108 + o * 108).toFixed(1)}%,0)`);
    if (r.rule) setT(r.rule, r, '_r', `scaleX(${(easeIO(clamp(pin * 1.3 - .2)) * (1 - o)).toFixed(3)})`);
    const f = (clamp((pin - .55) / .45) * (1 - o)).toFixed(3);
    r.fades.forEach((el, k) => setO(el, r, '_f' + k, f));
  }

  /* ───────── 天数 / 章节 ───────── */
  let curDay = null;
  function setDay(d) {
    if (d == null || d === curDay) return;
    const old = daysNum.querySelector('b:last-child');
    if (curDay == null || reduced) { daysNum.innerHTML = `<b>${d}</b>`; curDay = d; return; }
    curDay = d;
    daysNum.querySelectorAll('b.roll-out').forEach((x) => x.remove());
    old.classList.add('roll-out');
    const nb = document.createElement('b'); nb.className = 'roll-in'; nb.textContent = d; nb.style.marginTop = '-1.1em';
    daysNum.appendChild(nb);
    requestAnimationFrame(() => requestAnimationFrame(() => nb.classList.remove('roll-in')));
    setTimeout(() => { old.remove(); nb.style.marginTop = ''; }, 950);
  }

  /* ───────── 纹理与立绘预取 ───────── */
  const loadedBg = new Set();
  function ensureBg(k) { if (!k || !BG_URL[k] || loadedBg.has(k)) return; loadedBg.add(k); if (GL) GL.load(k); }
  function prefetch(node) {
    const seen = new Set(); let frontier = [String(node.id)];
    for (let depth = 0; depth < 6 && frontier.length; depth++) {
      const nextF = [];
      for (const id of frontier) {
        if (seen.has(id)) continue; seen.add(id);
        const n = NODES.get(id); if (!n) continue;
        ensureBg(sceneOf(n, null));
        if (n.cg && A.cg[n.cg]) ensureBg('cg:' + n.cg);
        if (WHO[n.character]) { const im = new Image(); im.src = sprite(n.character, n.expression); }
        nextF.push(...successors(n));
      }
      frontier = nextF.slice(0, 8);
    }
    // 纹理太多就释放离当前远的
    if (GL && GL.unload && loadedBg.size > 12) {
      const keep = new Set();
      for (let k = Math.max(0, beats.length - 3); k < beats.length; k++) { keep.add(beats[k].bg); keep.add(beats[k].scene); }
      seen.forEach((id) => { const n = NODES.get(id); if (n) { keep.add(sceneOf(n, null)); if (n.cg) keep.add('cg:' + n.cg); } });
      keep.add('night');
      for (const k of [...loadedBg]) if (!keep.has(k) && loadedBg.size > 10) { GL.unload(k); loadedBg.delete(k); }
    }
  }

  /* ───────── 时间轴状态 ───────── */
  const REST = .5;
  let s = REST, sTarget = REST, sPrev = REST, vel = 0, fxVel = 0;
  let tween = null, lastInput = 0, dir = 1, snapped = true, over = 0;
  let curIdx = -1, enterT = 0, wheelAdvanceAt = 0;
  let dragging = false, dragStartY = 0, dragStartS = 0, dragV = 0, dragLastY = 0, dragLastT = 0, dragMoved = 0;
  const mouse = { x: innerWidth / 2, y: innerHeight / 2, tx: innerWidth / 2, ty: innerHeight / 2, sx: 0, sy: 0, rx: innerWidth / 2, ry: innerHeight / 2, down: false };
  const camNow = { x: .72, y: .32, z: 1.06 };
  const latestIdx = () => beats.length - 1;

  function startTween(to, dur) {
    if (reduced) { tween = null; s = to; return; }
    const dist = Math.abs(to - s);
    if (dist < .002) { tween = null; return; }
    tween = { from: s, to, start: performance.now(), dur: dur * Math.min(1.4, Math.max(.45, dist)) };
  }
  function limit() { return latestIdx() + REST; }
  function pushTarget(v) {
    const lim = limit();
    if (v > lim) {
      over = Math.min(1.2, over + (v - lim) * 2.2);
      const b = beats[latestIdx()];
      if (blockedBeat(b)) flashGateHint(b);
      else if (over > .55 && performance.now() > wheelAdvanceAt) { wheelAdvanceAt = performance.now() + 900; over = 0; engineNext(); }
      v = lim;
    }
    if (v < REST) { over = Math.max(-1.2, over - (REST - v) * 2.2); v = REST; }
    sTarget = v;
  }
  let gateHintUntil = 0;
  function flashGateHint(b) {
    gateHint.textContent = b.kind === 'choice' ? '先做一个选择' : b.kind === 'save' ? '先选择要不要保存' : '故事在这里告一段落';
    gateHintUntil = performance.now() + 1400;
  }
  function tweenTo(v, dur) { pushTarget(v); startTween(sTarget, dur || (tween ? 1150 : 1550)); snapped = true; lastInput = performance.now(); }
  function forward() {
    if (!beats.length) return;
    dir = 1;
    const base = Math.round(sTarget - REST);
    if (base < latestIdx()) { tweenTo(base + 1 + REST); return; }
    const b = beats[latestIdx()];
    if (blockedBeat(b)) { over = .6; flashGateHint(b); return; }
    engineNext();
  }
  function back() {
    if (!beats.length) return;
    dir = -1;
    const base = Math.round(sTarget - REST);
    tweenTo(Math.max(0, base - 1) + REST);
  }
  function engineNext() {
    let st;
    try { st = BM.inspect(); } catch (e) { return; }
    if (!st.running || st.modalOpen) return;
    // 引擎内部还在逐字打字时，第一次 next 只会补全文字，所以连调两次
    if (st.typing) BM.next();
    BM.next();
  }

  /* ───────── 引擎 → 演出：监听引擎每次渲染 ───────── */
  let lastSeenId = null, view = null;
  function setView(v) {
    if (view === v) return;
    view = v;
    body.dataset.view = v;
    if (v === 'title') { curIdx = -1; beatsEl.querySelectorAll('.beat.live').forEach((x) => x.classList.remove('live')); }
  }
  function onEngineRender() {
    let st;
    try { st = BM.inspect(); } catch (e) { return; }
    if (!st.running) { setView('title'); return; }
    setView('play');
    const id = String(st.nodeId);
    if (id === lastSeenId) { refreshDock(); return; }
    lastSeenId = id;
    const node = NODES.get(id);
    if (!node) return;
    const last = beats[latestIdx()];
    if (!last || !successors(last.node).includes(id)) {
      // 跳转（新游戏 / 读档 / 章节选择）：时间轴重新开始
      beats.length = 0;
      beats.push(makeBeat(node, null));
      s = .02; sTarget = REST; tween = null; snapped = true; curIdx = -1; over = 0;
      ensureBg(beats[0].bg);
    } else {
      const wasFollowing = s >= latestIdx() + REST - .6 || (tween && tween.to >= latestIdx() + REST - .01);
      beats.push(makeBeat(node, last));
      ensureBg(beats[latestIdx()].bg);
      if (wasFollowing) {
        const target = latestIdx() + REST;
        if (target - s > 1.6) s = target - 1.1;          // 快进时直接追上，不排长队
        sTarget = target;                                 // 目标也要跟上，否则下一次点击会被当成「还在回看」
        startTween(target, st.skipping ? 420 : (tween ? 1150 : 1550));
        snapped = true;
      }
      if (beats.length > 400) trimBeats(100);
    }
    prefetch(node);
    refreshDock();
  }
  function trimBeats(n) {
    beats.splice(0, n).forEach((b) => { const r = els.get(b); if (r) r.el.remove(); });
    s -= n; sTarget -= n; sPrev -= n; curIdx -= n;
    if (tween) { tween.from -= n; tween.to -= n; }
  }
  const mo = new MutationObserver(() => { if (!pendingRender) { pendingRender = true; queueMicrotask(() => { pendingRender = false; onEngineRender(); }); } });
  let pendingRender = false;
  mo.observe($('#game'), { attributes: true, attributeFilter: ['data-cg'] });
  mo.observe(gameplay, { attributes: true, attributeFilter: ['hidden'] });
  mo.observe(titleScreen, { attributes: true, attributeFilter: ['hidden'] });
  const choiceMo = new MutationObserver(() => refreshDock());
  choiceMo.observe(choicesEl, { childList: true });
  // 设置里的字号、对话框不透明度、减少动态
  new MutationObserver(() => syncPrefs()).observe(body, { attributes: true, attributeFilter: ['style', 'class', 'data-quality'] });
  new MutationObserver(() => body.classList.toggle('dialog-open', overlay.open)).observe(overlay, { attributes: true, attributeFilter: ['open'] });

  let glOn = !!GL;
  function syncPrefs() {
    const size = parseFloat(getComputedStyle(body).getPropertyValue('--reading-size')) || 20;
    root.style.setProperty('--say-scale', String(clamp(size / 20, .8, 1.5)));
    reduced = reducedMQ.matches || body.classList.contains('motion-off');
    // 引擎的「自动」档会把 4 核以下的机器判成低负载；WebGL 自带自适应分辨率，只有手动选「低负载」才关
    let q = 'auto'; try { q = BM.inspect().settings.quality; } catch (e) { /* 读不到设置就按自动 */ }
    const wantGl = !!GL && q !== 'low';
    if (wantGl !== glOn) { glOn = wantGl; body.classList.toggle('gl', glOn); }
  }
  if (GL) body.classList.add('gl');

  /* ───────── 选项：先演一下选中，再交给引擎 ───────── */
  function refreshDock() {
    const b = beats[latestIdx()];
    const kind = dockKind(b);
    dock.classList.toggle('low', kind === 'low');
    choicesEl.classList.remove('picked');
  }
  choicesEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.choice-button');
    if (!btn || btn.disabled) return;
    const b = beats[latestIdx()];
    if (!b || b.kind !== 'choice' || b.node.type !== 'choice') return;   // 保存提示、结局按钮照常交给引擎
    e.stopImmediatePropagation(); e.preventDefault();
    if (choicesEl.classList.contains('picked')) return;
    const index = [...choicesEl.querySelectorAll('.choice-button')].indexOf(btn);
    b.picked = index;
    btn.classList.add('sel');
    choicesEl.classList.add('picked');
    AU.cue('pick');
    setTimeout(() => { if (!BM.choose(index)) choicesEl.classList.remove('picked'); }, 620);
  }, true);
  choicesEl.addEventListener('pointerenter', (e) => { if (e.target.classList && e.target.classList.contains('choice-button')) AU.cue('hover'); }, true);

  /* ───────── 输入 ───────── */
  const WHEEL = 560;
  const inUi = (t) => t && t.closest && t.closest('button,a,input,textarea,select,label,dialog,.menu,#choices');
  addEventListener('wheel', (e) => {
    if (view !== 'play' || overlay.open || !$('#menu').hidden) return;
    if (e.target.closest && e.target.closest('textarea,#overlay')) return;
    e.preventDefault();
    const d = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY;
    dir = Math.sign(d) || dir;
    if (tween) { sTarget = s; tween = null; }
    pushTarget(sTarget + d / WHEEL);
    lastInput = performance.now(); snapped = false;
  }, { passive: false });

  gameplay.addEventListener('pointerdown', (e) => {
    if (view !== 'play' || inUi(e.target)) return;
    mouse.down = true;
    dragging = true; dragMoved = 0;
    if (tween) { sTarget = s; tween = null; }
    dragStartY = dragLastY = e.clientY; dragStartS = sTarget; dragLastT = performance.now(); dragV = 0;
  });
  addEventListener('pointermove', (e) => {
    mouse.tx = e.clientX; mouse.ty = e.clientY;
    if (!dragging) return;
    const dy = dragStartY - e.clientY, now = performance.now();
    dragMoved = Math.max(dragMoved, Math.abs(dy));
    dragV = lerp(dragV, (dragLastY - e.clientY) / Math.max(1, now - dragLastT), .4);
    dragLastY = e.clientY; dragLastT = now;
    if (dragMoved > 6) { dir = Math.sign(dy) || dir; pushTarget(dragStartS + dy / (innerHeight * .55)); lastInput = now; snapped = false; }
  });
  addEventListener('pointerup', () => {
    mouse.down = false;
    if (!dragging) return;
    dragging = false;
    if (dragMoved <= 6) { forward(); return; }
    pushTarget(sTarget + dragV * 1.1);
    lastInput = performance.now(); snapped = false;
  });

  // 键盘：在捕获阶段接管 Space / Enter / 方向键，避免引擎再推进一次；H、Esc 仍交给引擎
  addEventListener('keydown', (e) => {
    if (view !== 'play' || overlay.open) return;
    if (!$('#menu').hidden) { if (e.key === 'Escape') { closeMenu(); e.preventDefault(); } return; }
    const t = e.target;
    if (t && t.closest && t.closest('input,textarea,select,[contenteditable]')) return;
    const onBtn = t && t.closest && t.closest('button,a');
    const b = beats[latestIdx()];
    if (b && b.kind === 'choice' && /^[1-9]$/.test(e.key) && Math.round(sTarget - REST) === latestIdx()) {
      const opts = [...choicesEl.querySelectorAll('.choice-button')];
      opts[+e.key - 1]?.click(); e.preventDefault(); return;
    }
    const fwdKeys = [' ', 'Enter', 'ArrowDown', 'ArrowRight', 'PageDown'], backKeys = ['ArrowUp', 'ArrowLeft', 'PageUp'];
    if ((e.key === ' ' || e.key === 'Enter') && onBtn) return;
    if (fwdKeys.includes(e.key) || backKeys.includes(e.key)) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.repeat && (e.key === ' ' || e.key === 'Enter')) return;
      if (fwdKeys.includes(e.key)) forward(); else back();
    }
  }, true);

  /* ───────── 标题画面：长按开始新故事 ───────── */
  const holdBtn = $('#holdStart'), holdTip = $('#holdTip');
  let gateHolding = false, gateP = 0, gateDownAt = 0;
  holdBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); AU.start(); gateHolding = true; gateDownAt = performance.now(); holdTip.classList.remove('on'); });
  addEventListener('pointerup', () => {
    if (!gateHolding) return;
    gateHolding = false;
    if (performance.now() - gateDownAt < 280 && gateP < .5) { holdBtn.classList.remove('shake'); void holdBtn.offsetWidth; holdBtn.classList.add('shake'); holdTip.classList.add('on'); }
  });
  holdBtn.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); AU.start(); gateHolding = true; } });
  holdBtn.addEventListener('keyup', (e) => { if (e.key === 'Enter' || e.key === ' ') gateHolding = false; });
  holdBtn.addEventListener('click', (e) => e.preventDefault());
  function gateFrame(dt) {
    if (view !== 'title') { gateP = 0; return; }
    gateP = clamp(gateP + (gateHolding ? dt / 1.1 : -dt / .5));
    holdBtn.style.setProperty('--gh', gateP.toFixed(3));
    if (gateP >= 1) { gateHolding = false; gateP = 0; holdBtn.style.setProperty('--gh', '0'); AU.cue('gate'); $('#new-game').click(); }
  }

  /* ───────── 目录 / 声音 / 经典界面 ───────── */
  const menu = $('#menu');
  function openMenu() { menu.hidden = false; $('#menuBtn').setAttribute('aria-expanded', 'true'); menu.querySelector('button')?.focus(); }
  function closeMenu() { menu.hidden = true; $('#menuBtn').setAttribute('aria-expanded', 'false'); }
  $('#menuBtn').addEventListener('click', () => (menu.hidden ? openMenu() : closeMenu()));
  $('#menuClose').addEventListener('click', closeMenu);
  menu.addEventListener('click', (e) => { if (e.target === menu || e.target.closest('[data-command]')) closeMenu(); });
  $('#classicBtn').addEventListener('click', () => {
    try { localStorage.setItem('qqa-story-ui', 'classic'); } catch (e) { /* 无法记住也照样切换 */ }
    location.href = '/story.html';
  });
  const soundBtn = $('#soundBtn'), engineAudio = $('#audio-toggle');
  const syncSound = () => { const on = engineAudio.getAttribute('aria-pressed') !== 'false'; soundBtn.setAttribute('aria-pressed', String(on)); AU.toggle(on); };
  soundBtn.addEventListener('click', () => { AU.start(); engineAudio.click(); syncSound(); });
  new MutationObserver(syncSound).observe(engineAudio, { attributes: true, attributeFilter: ['aria-pressed'] });
  addEventListener('pointerdown', () => AU.start(), { once: true });

  /* ───────── 光标 ───────── */
  const curCache = {};
  function cursorState() {
    const tgt = document.elementFromPoint(mouse.tx, mouse.ty);
    const onBtn = tgt && tgt.closest && tgt.closest('button:not(:disabled),a');
    let cls = '', label = '';
    if (view === 'title') { if (gateHolding || (onBtn && onBtn.id === 'holdStart')) { cls = 'hold'; label = gateHolding ? '' : '按住'; } else if (onBtn) cls = 'hover'; }
    else if (onBtn) cls = 'hover';
    else if (view === 'play' && s < .7 && beats.length === 1) label = '滚动';
    const next = cls + (mouse.down ? ' down' : '');
    if (curCache.cls !== next) { cursor.className = next; curCache.cls = next; }
    if (curCache.label !== label) { if (label) { cursor.dataset.label = ''; curLabel.textContent = label; } else delete cursor.dataset.label; curCache.label = label; }
    const hp = (view === 'title' ? gateP : 0).toFixed(3);
    if (curCache.hp !== hp) { cursor.style.setProperty('--hp', hp); curCache.hp = hp; }
  }

  /* ───────── WebGL 参数 ───────── */
  const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const POST = {
    line:   { veil: 0,   left: 1, torch: .45, tintAmt: 1, cgGrad: 0 },
    narr:   { veil: .38, left: 0, torch: 1,   tintAmt: 0, cgGrad: 0 },
    you:    { veil: .38, left: 0, torch: 1,   tintAmt: 0, cgGrad: 0 },
    choice: { veil: .45, left: 0, torch: 1,   tintAmt: 0, cgGrad: 0 },
    head:   { veil: .42, left: 0, torch: 1,   tintAmt: 0, cgGrad: 0 },
    pause:  { veil: .2,  left: 0, torch: .7,  tintAmt: 0, cgGrad: 0 },
    cg:     { veil: 0,   left: 0, torch: 0,   tintAmt: 0, cgGrad: 1 },
    title:  { veil: .42, left: 0, torch: 1,   tintAmt: 0, cgGrad: 0 },
  };
  const post = { veil: .42, left: 0, torch: 1, tintAmt: 0, cgGrad: 0, cgAmt: 0, cgX: .5, motes: reduced ? 0 : 1, tint: [.93, .9, .84], cgCol: [1, .96, .88] };
  const MOTES = [], motePts = new Float32Array(90 * 3 * 4);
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
      const k = Math.abs(streak) * p.r * 2.2, reps = k > .004 ? 3 : 1;
      for (let j = 0; j < reps; j++) { const o = n * 4; motePts[o] = p.x; motePts[o + 1] = p.y + Math.sign(streak) * k * j * .5; motePts[o + 2] = p.r * 2.6 * sc; motePts[o + 3] = a * (j ? .45 : 1); n++; }
    }
    return n;
  }
  function setImg(layer, key) {
    if (layer.dataset.key === key) return;
    layer.dataset.key = key || '';
    const img = layer.querySelector('img');
    if (key && BG_URL[key]) img.src = BG_URL[key]; else img.removeAttribute('src');
  }

  /* ───────── 进入某一拍 ───────── */
  function enterBeat(i) {
    beatsEl.querySelectorAll('.beat.live').forEach((x) => x.classList.remove('live'));
    curIdx = i;
    const b = beats[i];
    const r = elFor(b);
    r.el.classList.add('live');
    const mode = b.kind === 'line' ? (b.style === 'cgline' ? 'cg' : b.style) : b.kind === 'save' ? 'narr' : b.kind === 'end' ? 'head' : b.kind;
    body.dataset.mode = mode;
    root.style.setProperty('--c', mode === 'line' && WHO[b.who] ? WHO[b.who].color : 'var(--moon)');
    setDay(b.node.day);
    chapterTag.textContent = b.node.chapterTitle || '';
    ghost.textContent = b.kind === 'line' ? b.text.split('\n')[0].replace(/[「」“”…\.。，]/g, '').slice(0, 14) : '';
    // 回看过去的选项拍：显示当时选了什么
    if (b.kind === 'choice' && i < latestIdx()) {
      const t = pickedText(b);
      if (t && !r.pickedShown) { r.el.querySelector('.lines').textContent = ''; charsOf(r.el.querySelector('.lines'), (b.text ? b.text + '\n' : '') + t); r.chars = [...r.el.querySelectorAll('.ch')]; r.last = []; r.lastO = []; r.shown = []; r.pickedShown = true; }
    }
    if (b.kind === 'line' && WHO[b.who] && !b.cg) {
      const a = actors[b.who], src = sprite(b.who, b.node.expression);
      if (a.face !== src) {
        const wasVisible = +a.fig.style.opacity > .5;
        a.img.src = src; a.face = src;
        if (wasVisible) { a.img.classList.remove('swap'); void a.img.offsetWidth; a.img.classList.add('swap'); }
      }
    }
    enterT = performance.now();
  }

  /* ───────── 每帧 ───────── */
  let lastT = performance.now();
  function frame(t) {
    // 主界面切走「剧情」页签时（embed-bridge 会把 document.hidden 置真）完全停画，不占 GPU
    if (document.hidden) { lastT = t; AU.frame(0, 0); requestAnimationFrame(frame); return; }
    const dt = Math.min(.05, (t - lastT) / 1000); lastT = t;
    mouse.sx = lerp(mouse.sx, (mouse.tx / innerWidth) * 2 - 1, .07);
    mouse.sy = lerp(mouse.sy, (mouse.ty / innerHeight) * 2 - 1, .07);
    mouse.rx = lerp(mouse.rx, mouse.tx, .2); mouse.ry = lerp(mouse.ry, mouse.ty, .2);
    curDot.style.transform = `translate3d(${mouse.tx}px,${mouse.ty}px,0)`;
    curRing.style.transform = `translate3d(${mouse.rx.toFixed(1)}px,${mouse.ry.toFixed(1)}px,0)`;
    if (!glOn) { root.style.setProperty('--mx', `${mouse.rx.toFixed(0)}px`); root.style.setProperty('--my', `${mouse.ry.toFixed(0)}px`); }
    const mx = reduced ? 0 : mouse.sx, my = reduced ? 0 : mouse.sy;

    let bgA = 'night', bgB = 'night', mix = 1, b = null, pin = 1, pout = 0, i = -1, mode = 'title';
    if (view === 'play' && beats.length) {
      // 吸附
      if (!snapped && !dragging && t - lastInput > 170) {
        const u = sTarget - REST, base = Math.floor(u), frac = u - base;
        const to = dir > 0 ? (frac > .25 ? base + 1 : base) : (frac < .75 ? base : base + 1);
        pushTarget(Math.min(to, latestIdx()) + REST); snapped = true;
        startTween(sTarget, 1300);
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
      fwd = vel > .0003;
      over *= .88; if (Math.abs(over) < .002) over = 0;

      i = clamp(Math.floor(s), 0, latestIdx());
      if (i !== curIdx) enterBeat(i);
      b = beats[i];
      const r = elFor(b), lt = s - i;
      pin = clamp((lt - .06) / .44); pout = clamp((lt - .5) / .42);
      if (r.mode === 'head') renderHead(r, pin, pout);
      else if (b.kind === 'cg') setO(r.tag, r, '_tg', (clamp(pin * 1.5) * (1 - pout) * .85).toFixed(3));
      else if (b.kind === 'pause') setO(r.breath, r, '_br', (clamp(pin * 2) * (1 - pout) * (.35 + .25 * Math.sin(t / 500))).toFixed(2));
      else renderSay(i, b, r, pin, pout);
      r.el.style.transform = i === latestIdx() && over ? `translate3d(0,${(-over * 34).toFixed(1)}px,0)` : '';

      // 引擎的选项 / 输入 / 结局按钮：只在最新一拍上出现
      const dk = i === latestIdx() ? dockKind(b) : null;
      const dOp = dk ? clamp((pin - .3) / .7) * (1 - pout) : 0;
      setO(dock, curCache, '_dock', dOp.toFixed(2));
      dock.classList.toggle('on', dOp > .6);

      mode = body.dataset.mode;
      bgB = b.bg; bgA = i > 0 ? beats[i - 1].bg : b.bg;
      mix = bgA !== bgB ? (reduced ? (pin > .5 ? 1 : 0) : easeIO(pin)) : 1;

      // 镜头：相邻两拍之间线性插值，CG 上随时间慢慢推近
      const u = clamp(s - REST, 0, latestIdx()), k0 = Math.floor(u), f = u - k0;
      const c0 = beats[k0].cam, c1 = (beats[k0 + 1] || beats[k0]).cam;
      camNow.x = lerp(c0[0], c1[0], f); camNow.y = lerp(c0[1], c1[1], f);
      camNow.z = lerp(c0[2], c1[2], f) + (reduced ? 0 : Math.min(.06, Math.abs(fxVel) * 1.2) + Math.sin(t / 4200) * .004)
        + (b.cg && !reduced ? Math.min(1, (t - enterT) / 9000) * .08 : 0);

      // 立绘：同一人连续说话不退场
      const who = b.kind === 'line' && !b.cg ? b.who : null;
      const pb = beats[i - 1], nb = beats[i + 1];
      const sameW = (x) => who && x && x.kind === 'line' && !x.cg && x.who === who;
      const enter = sameW(pb) ? 1 : easeOut(pin), exit = sameW(nb) ? 0 : easeIO(pout);
      for (const key of Object.keys(actors)) {
        const a = actors[key];
        if (key !== who) { if (a.last !== 'off') { a.fig.style.opacity = 0; a.fig.style.visibility = 'hidden'; a.last = 'off'; } continue; }
        const op = enter * (1 - exit);
        a.fig.style.opacity = op.toFixed(3);
        a.fig.style.visibility = op < .002 ? 'hidden' : 'visible';
        a.fig.style.transform = `translate3d(calc(${((1 - enter) * 7 - exit * 3).toFixed(2)}vw + ${(mx * 34).toFixed(1)}px),${(my * 12 + fxVel * -900).toFixed(1)}px,0) rotateY(${(-mx * 3).toFixed(2)}deg)`;
        a.halo.style.transform = `translate(-50%,-6%) rotate(${(s * 24 + t / 1000 * 3).toFixed(2)}deg) scale(${(.85 + .15 * enter).toFixed(3)})`;
        a.last = 'on';
      }
      beatsEl.style.transform = `translate3d(${(mx * 10).toFixed(1)}px,0,0)`;
      ghost.style.opacity = (b.kind === 'line' ? clamp(pin * 1.5) * (1 - pout) * .3 : 0).toFixed(3);
      ghost.style.transform = `translate3d(calc(${(12 - lt * 34).toFixed(2)}vw + ${(-mx * 60).toFixed(1)}px),-50%,0)`;
      const ord = ORDER.get(b.id) || 0;
      setT(trackFill, curCache, '_tf', `scaleY(${(ord / F.nodes.length).toFixed(3)})`);
      setO(gateHint, curCache, '_gh', t < gateHintUntil ? '1' : '0');
    } else {
      // 标题画面：夜景 + 手电
      camNow.x = .72; camNow.y = .32; camNow.z = 1.06 + (reduced ? 0 : Math.sin(t / 4200) * .006);
    }

    if (glOn) {
      const pm = POST[mode] || POST.narr, kk = reduced ? 1 : .06;
      for (const key of ['veil', 'left', 'torch', 'tintAmt', 'cgGrad']) post[key] += (pm[key] - post[key]) * kk;
      if (b && b.kind === 'line' && WHO[b.who]) { const tc = hexRgb(WHO[b.who].hex); for (let q = 0; q < 3; q++) post.tint[q] += (tc[q] - post.tint[q]) * .08; }
      const cgOn = b && b.cg && mouse.tx > 0;
      post.cgAmt += ((cgOn ? .4 : 0) - post.cgAmt) * .1;
      post.cgX += (mouse.rx / innerWidth - post.cgX) * .2;
      post.motes = reduced ? 0 : 1;
      ensureBg(bgA); ensureBg(bgB);
      const la = lookOf(bgA), lb = lookOf(bgB);
      GL.frame({
        a: bgA, b: bgB, mix,
        cam: [camNow.x, camNow.y, camNow.z], tilt: [mx, my],
        mouse: [mouse.rx / innerWidth, mouse.ry / innerHeight],
        vel: reduced ? 0 : fxVel, time: t / 1000,
        lightA: la.light, lightB: lb.light,
        gradeA: [la.bright, la.sat, la.ray], gradeB: [lb.bright, lb.sat, lb.ray],
        post, points: motePts, pointCount: stepMotes(t),
      });
    } else {
      if (mix < 1) { setImg(bgBack, bgA); setImg(bgFront, bgB); bgFront.style.opacity = mix.toFixed(3); }
      else { setImg(bgFront, bgB); bgFront.style.opacity = '1'; }
      const bgT = `translate3d(${(-mx * 28).toFixed(1)}px,${(-my * 18).toFixed(1)}px,0) scale(${camNow.z.toFixed(4)})`;
      for (const layer of [bgFront, bgBack]) { layer.style.transformOrigin = `${(camNow.x * 100).toFixed(1)}% ${(camNow.y * 100).toFixed(1)}%`; layer.style.transform = bgT; }
    }

    AU.frame(view === 'play' ? fxVel : 0, view === 'title' ? gateP : 0);
    cursorState();
    gateFrame(dt);
    requestAnimationFrame(frame);
  }

  /* ───────── 加载 ───────── */
  function wavePath(p, phase) {
    let d = ''; const W = 240 * p;
    for (let x = 0; x <= W; x += 3) { const y = 6 + Math.sin(x / 9 + phase) * 3.2 * (.4 + .6 * Math.sin((x / 240) * Math.PI)); d += (x ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(2); }
    return d || 'M0 6';
  }
  function boot() {
    const emblem = $('.ld-emblem'), fill = $('#waveFill'), base = $('.ld-wave-base'), pct = $('#ldPct'), ld = $('#loader');
    const first = ['night', 'morning'];
    const loads = GL ? first.map((k) => { loadedBg.add(k); return GL.load(k); }) : first.map((k) => new Promise((r) => { const im = new Image(); im.onload = im.onerror = r; im.src = BG_URL[k]; }));
    let done = 0; loads.forEach((p) => p.then(() => { done++; }));
    const MIN = reduced ? 200 : 1600, t0 = performance.now();
    let shown = 0;
    const anim = (t) => {
      shown += (done / loads.length - shown) * .08;
      const p = Math.min(shown, (performance.now() - t0) / MIN);
      emblem.style.setProperty('--p', p.toFixed(3));
      fill.setAttribute('d', wavePath(p, t / 400)); base.setAttribute('d', wavePath(1, t / 400));
      pct.textContent = Math.round(p * 100); ld.setAttribute('aria-valuenow', Math.round(p * 100));
      if (body.dataset.phase === 'loading') {
        if (p > .985) { body.dataset.phase = 'ready'; return; }
        requestAnimationFrame(anim);
      }
    };
    requestAnimationFrame(anim);
    syncPrefs(); syncSound(); onEngineRender();
    if (!view) setView('title');
    requestAnimationFrame(frame);
  }

  window.__cine = {
    get s() { return s; }, get beats() { return beats.length; }, get idx() { return curIdx; }, get view() { return view; },
    get tweening() { return !!tween; }, get latest() { return beats[latestIdx()] && beats[latestIdx()].id; },
    forward, back,
  };
  boot();
})();
