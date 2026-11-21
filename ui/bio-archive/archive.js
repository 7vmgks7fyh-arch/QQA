/* QQAgent adapter for dsh-bio-archive 0.4.2. Original artwork and motion model: see LICENSE.txt. */
(() => {
  'use strict';
  const root = document.querySelector('#bio-archive-page');
  if (!root) return;
  const view = root.closest('.view');
  const prefix = 'qqa-bio-archive-v1:';
  const assets = '/bio-archive/assets/';
  const levelTable = [271, 189, 158, 142, 130, 121, 112, 105, 98, 91, 82];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const bounds = (value, min, max) => Math.min(max, Math.max(min, value));
  const number = (value, fallback, max) => Number.isFinite(value) ? bounds(value, 0, max) : fallback;
  const round = value => Math.round(value * 10) / 10;
  const fmt = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 });
  const clock = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short' });
  const layer = (file, cls = '') => '<img class="ba-layer ' + cls + '" src="' + assets + file + '.webp" alt="" draggable="false">';
  const wave = (key, opacity) => '<image href="' + assets + 'uterus-fluid.webp" width="1024" height="700" clip-path="url(#qqa-ba-' + key + ')" opacity="' + opacity + '"/>';
  // Extend only the lower cutaway. This is the original organ layer behind the original front frame.
  const leftRim = 'C454 489 459 507 460 526C462 548 454 563 465 583C474 600 492 610 512 611';
  const rightRim = 'C532 610 550 600 559 583C570 563 562 548 564 526C565 507 570 489 574 470';
  const rim = 'M450 470' + leftRim + rightRim;
  const windowShape = rim + 'Q547 489 512 489Q477 489 450 470Z';
  const plate = content => '<svg class="ba-layer" viewBox="0 0 1024 700" aria-hidden="true">' + content + '</svg>';
  const rearWindow = () => plate(
    '<defs><linearGradient id="qqa-ba-recess" x1="0" x2="0" y1="480" y2="611" gradientUnits="userSpaceOnUse">' +
    '<stop stop-color="#5b5157"/><stop offset=".45" stop-color="#50464f"/><stop offset="1" stop-color="#352e3c"/>' +
    '</linearGradient></defs><path d="' + windowShape + '" fill="url(#qqa-ba-recess)"/>' +
    '<path d="M461 506C470 539 462 563 477 587M563 506C554 539 562 563 547 587" fill="none" stroke="#9b8786" stroke-opacity=".36" stroke-width="2"/>'
  );
  const frontWindow = () => plate(
    '<defs><mask id="qqa-ba-front-frame" maskUnits="userSpaceOnUse" x="0" y="0" width="1024" height="700">' +
    '<rect width="1024" height="700" fill="white"/><path d="' + windowShape + '" fill="black"/></mask>' +
    '<linearGradient id="qqa-ba-rim-fade" x1="0" x2="0" y1="470" y2="588" gradientUnits="userSpaceOnUse">' +
    '<stop stop-color="#d6ac88" stop-opacity="0"/><stop offset=".3" stop-color="#d6ac88"/><stop offset="1" stop-color="#b18675"/>' +
    '</linearGradient><linearGradient id="qqa-ba-join-shadow" x1="0" x2="0" y1="584" y2="608" gradientUnits="userSpaceOnUse">' +
    '<stop stop-color="#382d36" stop-opacity="0"/><stop offset="1" stop-color="#382d36" stop-opacity=".95"/>' +
    '</linearGradient><clipPath id="qqa-ba-window"><path d="' + windowShape + '"/></clipPath></defs>' +
    '<rect x="458" y="584" width="108" height="24" clip-path="url(#qqa-ba-window)" fill="url(#qqa-ba-join-shadow)"/>' +
    '<image href="' + assets + 'mask.webp" width="1024" height="700" mask="url(#qqa-ba-front-frame)"/>' +
    '<path d="' + rim + '" fill="none" stroke="url(#qqa-ba-rim-fade)" stroke-width="3.6"/>'
  );
  let role = '';
  let record, shown = 0, target, targetDesire, frame = 0, timer = 0, stale = false, demo = false;
  let showingCover = true, animation, sensed, responseRequest = 0, homeCue;
  let emotionLink, animationTimeout;
  // 后台联动：linked = 当前与情绪插件同步的角色 id（主人私聊的值班角色）；其它角色仍用本地档案
  let linked = '', lastSync = 0, syncSeq = 0;
  // 口令控制：liveSeq = 已执行到的口令序号；pendingCommands 等动画载入后再下发
  let liveSeq = null, livePoll = 0, livePolling = false, pendingCommands = [];
  const cmdLabels = { insert: '插入', speed: '变速', mode: '换幅度', cum: '射入', stop: '拔出' };
  const speedLabels = { 0.6: '慢', 1: '中', 1.5: '快', 2.2: '极快' };
  let preferDemo = true;
  const $ = selector => root.querySelector(selector);
  const phaseLabels = {
    static: '静态', approach: '准备', motion: '节奏持续', reaction: '短时收缩',
    release: '开始流动', settling: '流动减弱', rest: '休息'
  };

  function mount() {
    root.innerHTML = '<header class="ba-header"><div><p>CHARACTER ARCHIVE</p><h1>子宫状态档案</h1></div>' +
      '<label class="ba-role">角色 <select data-role></select></label></header>' +
      '<div class="ba-nav" role="group" aria-label="子宫页视图">' +
        '<button type="button" data-demo aria-pressed="false">互动动画</button>' +
        '<button type="button" data-archive aria-pressed="true">档案与透视</button></div>' +
      '<div class="ba-grid"><section class="ba-card ba-preview" aria-label="状态动画">' +
        '<h2 data-preview-heading>腔体透视</h2><div class="ba-scene" data-mode="cover" role="img" aria-label="腔体剖视参考图">' +
          '<img data-cover class="ba-cover" src="' + assets + 'archive-cover-20261120.png" width="305" height="352" alt="" draggable="false">' +
          '<div class="ba-canvas">' +
          layer('body') + rearWindow() + '<div class="ba-seg ba-up">' + layer('organ') +
          '<svg class="ba-layer ba-fluid" viewBox="0 0 1024 700" aria-hidden="true"><defs>' +
            '<clipPath id="qqa-ba-back"><path/></clipPath><clipPath id="qqa-ba-front"><path/></clipPath>' +
          '</defs>' + wave('back', .45) + wave('front', .95) + '</svg></div>' +
          '<div class="ba-seg ba-low">' + layer('organ') + layer('canal-film', 'ba-film') + '</div>' +
          '<div class="ba-heat"></div>' + frontWindow() + layer('skin', 'ba-skin') + '</div></div>' +
        '<div class="ba-animation" data-animation hidden></div>' +
        '<div class="ba-frame-error" data-animation-error hidden role="status">' +
          '<p>动画未能载入。如果 QQAgent 还在使用旧后台，请从系统托盘退出，再重新打开 QQAgent。</p>' +
          '<button type="button" data-animation-retry>重新载入动画</button></div>' +
        '<label class="ba-xray">透视 <input data-xray type="range" min="0" max="100" step="5" value="50"><output data-xray-value>50%</output></label>' +
        '<div class="ba-actions" data-cover-actions><button type="button" data-cover-toggle>查看实时透视</button></div>' +
        '<p class="ba-preview-note" data-cover-note>静态主图，右侧数值为实际档案。</p>' +
      '</section><div class="ba-controls">' +
        '<section class="ba-card ba-sensing" data-sensing hidden><h2>口令控制</h2>' +
          '<p class="ba-preview-note" data-remote-status>在 QQ 私聊里说「插进去」「快点 / 慢点」「射了」「拔出来」，动画会跟着动；也可以直接点下面。</p>' +
          '<div class="ba-actions ba-remote">' +
            '<button type="button" data-cmd="insert">插入</button>' +
            '<button type="button" data-cmd="speed" data-speed="0.6">慢</button>' +
            '<button type="button" data-cmd="speed" data-speed="1">中</button>' +
            '<button type="button" data-cmd="speed" data-speed="1.5">快</button>' +
            '<button type="button" data-cmd="speed" data-speed="2.2">极快</button>' +
            '<button type="button" data-cmd="cum">射</button>' +
            '<button type="button" data-cmd="stop">拔出</button>' +
          '</div><h2>角色感知</h2>' +
          '<p class="ba-preview-note" data-signal>正在加载动画…</p>' +
          '<div class="ba-emotion"><label><input type="checkbox" data-emotion-toggle disabled> 联动情绪与生活状态</label>' +
            '<p class="ba-preview-note" data-emotion-status role="status"></p></div>' +
          '<div class="ba-actions">' +
            '<button type="button" data-reaction disabled>读取角色反馈</button>' +
            '<button type="button" data-copy-state disabled>写入当前储存量</button>' +
          '</div><p class="ba-preview-note">反馈调用所选角色的模型，只在这里显示。返回同一角色的首页会联动立绘。</p>' +
          '<p class="ba-reaction" data-reply aria-live="polite"></p></section>' +
      '<section class="ba-card" aria-label="档案状态">' +
        '<h2>档案状态</h2><div class="ba-stat"><span>储存量</span><strong data-storage-value></strong></div>' +
        '<meter data-storage-meter aria-label="储存量" min="0" max="200"></meter>' +
        '<div class="ba-zones"><span>渴求</span><span>满足</span><span>满溢</span></div>' +
        '<div class="ba-stat"><span>欲望</span><strong data-desire-value></strong></div>' +
        '<meter data-desire-meter aria-label="欲望" min="0" max="100"></meter>' +
        '<p class="ba-preview-note" data-link role="status">正在连接角色身体…</p>' +
      '</section><section class="ba-card" data-archive-edit><h2>更新档案</h2><form data-form>' +
        '<div class="ba-fields"><label>储存量<input name="storage" type="number" min="0" max="200" step="0.1" required></label>' +
        '<label>欲望<input name="desire" type="number" min="0" max="100" step="0.1" required></label></div>' +
        '<label class="ba-note">最近事件 <input name="event" type="text" maxlength="40" placeholder="可选，记一笔事件"></label>' +
        '<details><summary>自然吸收设置</summary><div class="ba-fields ba-absorb">' +
          '<label><input name="absorb" type="checkbox"> 启用</label><label>每小时减少<input name="rate" type="number" min="0" max="100" step="0.1" required></label>' +
        '</div></details>' +
        '<div class="ba-actions"><button type="submit">保存档案</button><span role="status" data-status></span></div>' +
      '</form></section><section class="ba-card" data-archive-events><h2>事件记录</h2><p class="ba-empty" data-empty>还没有记录。</p><ol class="ba-events" data-events></ol></section></div></div>';

    const picker = $('[data-role]');
    const library = window.WORKSPACE_CHARACTERS || { deepseek: { name: 'DeepSeek' } };
    for (const [id, item] of Object.entries(library)) picker.add(new Option(item.name, id));
    picker.addEventListener('change', () => selectRole(picker.value));
    const slider = $('[data-xray]');
    try {
      const saved = localStorage.getItem(prefix + 'xray');
      if (saved !== null) slider.value = number(Number(saved), 50, 100);
    } catch { /* Optional preference. */ }
    const updateXray = () => {
      $('.ba-skin').style.opacity = String(1 - slider.valueAsNumber / 100);
      $('[data-xray-value]').textContent = slider.value + '%';
    };
    updateXray();
    slider.addEventListener('input', () => {
      updateXray();
      try { localStorage.setItem(prefix + 'xray', slider.value); } catch { /* Still applied for this visit. */ }
      setCover(false);
      tick();
    });
    const cover = $('[data-cover]');
    const coverToggle = $('[data-cover-toggle]');
    coverToggle.addEventListener('click', () => {
      setCover(!showingCover);
      tick();
    });
    const fallback = () => {
      if (!demo) setCover(false);
      else {
        showingCover = false;
        $('.ba-scene').dataset.mode = 'live';
        cover.hidden = true;
      }
      coverToggle.hidden = true;
      if (record) tick();
    };
    cover.addEventListener('error', fallback, { once: true });
    if (cover.complete && !cover.naturalWidth) fallback();
    $('[data-form]').addEventListener('submit', save);
    $('[data-demo]').addEventListener('click', () => { preferDemo = true; setDemo(true); });
    $('[data-archive]').addEventListener('click', () => { preferDemo = false; setDemo(false); tick(); });
    $('[data-animation-retry]').addEventListener('click', () => { setDemo(false); setDemo(true); });
    $('[data-reaction]').addEventListener('click', requestReaction);
    $('[data-copy-state]').addEventListener('click', copyState);
    $('[data-emotion-toggle]').addEventListener('change', event => toggleEmotion(event.target.checked));
    root.querySelector('.ba-remote').addEventListener('click', event => {
      const button = event.target.closest('[data-cmd]');
      if (button) void sendCommand({ action: button.dataset.cmd, speed: button.dataset.speed ? Number(button.dataset.speed) : undefined });
    });
  }

  function setCover(on) {
    if (demo) setDemo(false);
    if (showingCover === on) return;
    showingCover = on;
    if (on) {
      cancelAnimationFrame(frame);
      frame = 0;
      target = undefined;
      shown = 0;
    }
    const scene = $('.ba-scene');
    scene.dataset.mode = on ? 'cover' : 'live';
    scene.setAttribute('aria-label', on ? '腔体剖视参考图' : '腔体动画示意');
    $('[data-cover]').hidden = !on;
    $('[data-cover-toggle]').textContent = on ? '查看实时透视' : '返回主图';
    $('[data-cover-note]').hidden = !on;
  }

  function setDemo(on) {
    if (demo === on) return;
    demo = on;
    clearTimeout(animationTimeout);
    sensed = undefined;
    stopEmotion();
    $('[data-emotion-toggle]').disabled = true;
    responseRequest++;
    $('[data-reply]').textContent = '';
    $('[data-reaction]').disabled = true;
    $('[data-copy-state]').disabled = true;
    $('[data-signal]').textContent = '正在加载动画…';
    const preview = $('[data-animation]');
    const error = $('[data-animation-error]');
    error.hidden = true;
    if (on) {
      cancelAnimationFrame(frame);
      frame = 0;
      animation = document.createElement('iframe');
      animation.title = '互动腔体动画';
      animation.src = '/bio-archive/animation.html?embed=1&v=3';
      preview.append(animation);
      animationTimeout = setTimeout(() => {
        if (sensed || !demo) return;
        preview.hidden = true;
        error.hidden = false;
        $('[data-signal]').textContent = '未收到动画状态';
      }, 6000);
    } else {
      animation?.remove();
      animation = undefined;
    }
    preview.hidden = !on;
    root.classList.toggle('ba-show-animation', on);
    $('[data-preview-heading]').textContent = on ? '互动动画' : '腔体透视';
    $('.ba-scene').hidden = on;
    $('.ba-xray').hidden = on;
    $('[data-cover-actions]').hidden = on;
    $('[data-cover-note]').hidden = on || !showingCover;
    $('[data-sensing]').hidden = !on;
    $('[data-archive-edit]').hidden = on;
    $('[data-archive-events]').hidden = on;
    $('[data-demo]').setAttribute('aria-pressed', String(on));
    $('[data-archive]').setAttribute('aria-pressed', String(!on));
  }

  window.addEventListener('message', event => {
    if (!demo || !animation || event.source !== animation.contentWindow || event.origin !== location.origin) return;
    const data = event.data;
    if (data?.type === 'qqa-anatomy-size' && Number.isInteger(data.height)) {
      animation.style.height = bounds(data.height, 170, 1000) + 'px';
      return;
    }
    if (data?.type !== 'qqa-anatomy-state') return;
    const next = data.state;
    if (!next || !Object.hasOwn(phaseLabels, next.phase) || !Number.isInteger(next.fill) ||
      next.fill < 0 || next.fill > 100 || !Number.isInteger(next.rounds) || next.rounds < 0 ||
      !Number.isSafeInteger(next.completed) || next.completed < 0 || next.completed < (sensed?.completed ?? 0)) return;
    if (!sensed) {
      clearTimeout(animationTimeout);
      $('[data-animation-error]').hidden = true;
      $('[data-animation]').hidden = false;
    }
    sensed = next;
    flushCommands();
    $('[data-signal]').textContent = `${phaseLabels[next.phase]} · 蓄积 ${next.fill}% · 完成 ${next.rounds} 轮`;
    $('[data-copy-state]').disabled = stale;
    if ($('[data-reaction]').dataset.pending !== String(responseRequest)) $('[data-reaction]').disabled = false;
    $('[data-emotion-toggle]').disabled = false;
    if (emotionLink?.linkId) void settleEmotion(emotionLink);
  });

  // ── 口令 → 动画 ──
  function remoteNote(text) { const el = $('[data-remote-status]'); if (el) el.textContent = text; }
  function describe(c) {
    return (cmdLabels[c.action] || c.action) + (c.action === 'speed' ? ' · ' + (speedLabels[c.speed] || '') : '') +
      (c.source === 'console' ? '（控制台）' : c.source === 'chat' ? '（主人说）' : '');
  }
  function flushCommands() {
    if (!demo || !animation || !sensed) return;
    for (const c of pendingCommands.splice(0)) animation.contentWindow.postMessage({ type: 'qqa-anatomy-command', command: c }, location.origin);
  }
  function runCommands(list) {
    if (!list.length) return;
    if (!demo) setDemo(true);   // 收到口令时自动切到互动动画
    pendingCommands.push(...list);
    remoteNote('最近口令：' + describe(list[list.length - 1]));
    flushCommands();
  }
  async function pollLive() {
    if (livePolling || !linked || linked !== role || !view.classList.contains('active')) return;
    livePolling = true;
    const id = role;
    try {
      const r = await api('/api/bio-archive/live?role=' + encodeURIComponent(id) + '&after=' + (liveSeq ?? 0));
      if (id !== role) return;
      if (liveSeq === null) {   // 首次：不重放旧口令，只接上当前进行状态
        liveSeq = r.seq;
        if (r.live?.state === 'motion') runCommands([{ action: 'insert', speed: r.live.speed, mode: r.live.mode, source: 'resume' }]);
        return;
      }
      liveSeq = r.seq;
      runCommands(r.commands || []);
    } catch { /* 下一轮再试 */ } finally { livePolling = false; }
  }
  async function sendCommand(command) {
    if (!(linked && linked === role)) {   // 非联动角色：只驱动本页动画
      runCommands([{ ...command, source: 'console' }]);
      return;
    }
    try {
      await api('/api/bio-archive/live', { method: 'POST', body: JSON.stringify({ role, command }) });
      await pollLive();
    } catch (error) { remoteNote(error.message); }
  }

  function stopEmotion(message = '开启后，每完成一轮就更新所选角色的情绪；每次开启最多记录 3 轮。') {
    emotionLink = undefined;
    $('[data-emotion-toggle]').checked = false;
    $('[data-emotion-status]').textContent = message;
  }

  function renderEmotion(result) {
    const { values, rounds } = result;
    const { maxRounds } = emotionLink;
    const progress = rounds === maxRounds ? '本次记录已满' : '已联动';
    $('[data-emotion-status]').textContent =
      `${progress} ${rounds}/${maxRounds} 轮 · 满足 ${fmt.format(values.satisfaction)} · 疲惫 ${fmt.format(values.fatigue)} · 余韵 ${fmt.format(values.afterglow)}`;
  }

  async function toggleEmotion(on) {
    if (!on || !demo || !sensed) return stopEmotion();
    const link = emotionLink = { role, baseline: sensed.completed };
    $('[data-emotion-status]').textContent = '正在连接情绪系统…';
    try {
      const result = await api('/api/bio-archive/emotion', {
        method: 'POST', body: JSON.stringify({ action: 'start', role: link.role })
      });
      if (emotionLink !== link) return;
      Object.assign(link, { linkId: result.linkId, maxRounds: result.maxRounds, rounds: result.rounds });
      renderEmotion(result);
      void settleEmotion(link);
    } catch (error) {
      if (emotionLink === link) stopEmotion(error.message);
    }
  }

  async function settleEmotion(link) {
    if (link.saving) return;
    link.saving = true;
    try {
      while (emotionLink === link && link.rounds < link.maxRounds && link.rounds < sensed.completed - link.baseline) {
        const result = await api('/api/bio-archive/emotion', {
          method: 'POST', body: JSON.stringify({
            action: 'complete', role: link.role, linkId: link.linkId, round: link.rounds + 1
          })
        });
        if (emotionLink !== link) return;
        link.rounds = result.rounds;
        renderEmotion(result);
      }
    } catch (error) {
      if (emotionLink === link) stopEmotion(error.message);
    } finally {
      link.saving = false;
    }
  }

  async function requestReaction() {
    if (!demo || !sensed) return;
    const sample = sensed, selected = role, request = ++responseRequest;
    const button = $('[data-reaction]'), out = $('[data-reply]');
    button.dataset.pending = String(request);
    button.disabled = true;
    out.textContent = '正在读取角色反馈…';
    try {
      const result = await api('/api/bio-archive/reaction', {
        method: 'POST', body: JSON.stringify({role: selected, state: sample, linkId: emotionLink?.linkId})
      });
      if (request !== responseRequest) return;
      out.textContent = `${result.name}（${phaseLabels[sample.phase]} · ${sample.fill}%）：${result.reply}`;
      homeCue = { role: selected, phase: sample.phase, at: Date.now() };
    } catch (error) {
      if (request === responseRequest) out.textContent = error.message;
    } finally {
      if (request === responseRequest) {
        delete button.dataset.pending;
        button.disabled = false;
      }
    }
  }

  function copyState() {
    if (!sensed || !demo || stale) return;
    const now = Date.now(), storage = sensed.fill * 2;
    const delta = round(storage - storageNow(record, now));
    const text = `动画状态 · 第 ${sensed.rounds} 轮`;
    const next = { ...record, storage, at: now,
      events: [{text, at: now, delta}, ...record.events].slice(0, 200)
    };
    if (storeRecord(next, { storage, event: text })) $('[data-reply]').textContent = '已把当前动画储存量写入 ' +
      $('[data-role]').selectedOptions[0].textContent + ' 的档案。';
  }

  function readRole(id) {
    let value;
    try { value = JSON.parse(localStorage.getItem(prefix + 'role:' + id)); } catch { /* Start with defaults. */ }
    const now = Date.now();
    return {
      storage: number(value?.storage, 0, 200), desire: number(value?.desire, 30, 100),
      absorb: typeof value?.absorb === 'boolean' ? value.absorb : true,
      rate: number(value?.rate, 4, 100),
      at: Number.isFinite(value?.at) && value.at > 0 ? Math.min(now, value.at) : now,
      events: Array.isArray(value?.events) ? value.events.filter(e => Number.isFinite(e?.at) && e.at > 0 && e.at <= now && typeof e.text === 'string').slice(0, 200) : []
    };
  }

  const storageNow = (entry, now) => entry.absorb
    ? round(Math.max(0, entry.storage - Math.max(0, now - entry.at) * entry.rate * (entry.mult || 1) / 3600000))
    : entry.storage;

  function selectRole(id) {
    const picker = $('[data-role]');
    role = Array.from(picker.options).some(option => option.value === id) ? id : picker.options[0].value;
    picker.value = role;
    setDemo(false);
    record = readRole(role);
    linked = '';
    liveSeq = null; pendingCommands = [];
    stale = false;
    setForm();
    renderEvents();
    $('[data-status]').textContent = '';
    target = undefined;
    shown = 0;
    setDemo(preferDemo);
    tick();
    void syncServer(role);
  }

  // ── 与情绪插件的子宫档案同步 ──
  function fromServer(r) {
    const now = Date.now();
    return {
      storage: number(r?.storage, 0, 200), desire: number(r?.desire, 0, 100),
      absorb: r?.absorb !== false, rate: number(r?.rate, 4, 100), mult: number(r?.absorbMultiplier, 1, 5),
      at: now, cycle: r?.cycle || null,
      events: Array.isArray(r?.events) ? r.events.filter(e => Number.isFinite(e?.at) && typeof e.text === 'string').slice(0, 200) : []
    };
  }

  function linkNote(text) { const el = $('[data-link]'); if (el) el.textContent = text; }

  async function syncServer(id, quiet = false) {
    const seq = ++syncSeq;
    try {
      let result = await api('/api/bio-archive/record?role=' + encodeURIComponent(id));
      if (seq !== syncSeq || id !== role) return;
      // 第一次接上：服务端是空档案而本地有旧记录时，把旧记录迁进去
      const local = readRole(id);
      const r = result.record;
      if (r && !r.events?.length && !r.storage && (local.events.length || local.storage > 0)) {
        result = await api('/api/bio-archive/record', { method: 'POST',
          body: JSON.stringify({ role: id, op: 'import', legacy: local }) });
        if (seq !== syncSeq || id !== role) return;
      }
      linked = id;
      lastSync = Date.now();
      const editing = root.contains(document.activeElement) && document.activeElement.closest('[data-form]');
      record = fromServer(result.record);
      if (!editing) setForm();
      renderEvents();
      tick();
      const cyc = record.cycle ? `；${record.cycle.label}${record.cycle.phase === 'period' ? '，吸收加快' : ''}` : '';
      linkNote('已装到角色身上：QQ 私聊里的亲密、玩具、高潮、生理期都会写进这份档案，她回复时能感受到' + cyc + '。');
    } catch (error) {
      if (seq !== syncSeq || id !== role) return;
      linked = '';
      if (!quiet) linkNote('仅本地档案（角色感受不到）：' + error.message);
    }
  }

  async function pushServer(id, patch) {
    try {
      const result = await api('/api/bio-archive/record', { method: 'POST',
        body: JSON.stringify({ role: id, op: 'set', patch }) });
      if (id !== role) return;
      record = fromServer(result.record);
      lastSync = Date.now();
      setForm(); renderEvents(); tick();
      $('[data-status]').textContent = '已保存，角色已感受到';
    } catch (error) {
      if (id === role) $('[data-status]').textContent = '保存失败：' + error.message;
    }
  }

  function setForm() {
    const fields = $('[data-form]').elements;
    const storage = storageNow(record, Date.now());
    fields.storage.value = storage;
    fields.storage.dataset.loaded = fields.storage.value;
    fields.desire.value = record.desire;
    fields.event.value = '';
    fields.absorb.checked = record.absorb;
    fields.rate.value = record.rate;
  }

  function save(event) {
    event.preventDefault();
    if (stale) return;
    const fields = event.currentTarget.elements;
    const now = Date.now();
    // If only a note or settings changed, settle the elapsed time instead of restoring a stale input.
    const current = storageNow(record, now);
    const storage = fields.storage.value === fields.storage.dataset.loaded ? current : fields.storage.valueAsNumber;
    const desire = fields.desire.valueAsNumber;
    const delta = round(storage - current);
    const title = fields.event.value.trim() || (delta ? '调整储存量' : desire !== record.desire ? '调整欲望' : '');
    const next = {
      storage, desire, at: now, absorb: fields.absorb.checked, rate: fields.rate.valueAsNumber,
      events: (title ? [{ text: title, at: now, delta }, ...record.events] : record.events).slice(0, 200)
    };
    const patch = { desire, absorb: fields.absorb.checked, rate: fields.rate.valueAsNumber, event: title || undefined };
    if (fields.storage.value !== fields.storage.dataset.loaded) patch.storage = storage;
    if (storeRecord(next, patch)) { setCover(false); tick(); }
  }

  function storeRecord(next, patch) {
    if (linked && linked === role && patch) {
      $('[data-status]').textContent = '正在写入角色档案…';
      void pushServer(role, patch);
      return true;
    }
    try { localStorage.setItem(prefix + 'role:' + role, JSON.stringify(next)); }
    catch {
      $('[data-status]').textContent = '本地存储不可用，档案没有保存。';
      return false;
    }
    record = next;
    setForm();
    renderEvents();
    tick();
    $('[data-status]').textContent = '已保存';
    return true;
  }

  function renderEvents() {
    const list = $('[data-events]');
    const rows = record.events.map(event => {
      const row = document.createElement('li');
      const time = document.createElement('time');
      const date = new Date(event.at);
      time.dateTime = date.toISOString();
      time.textContent = clock.format(date);
      const text = document.createElement('span');
      text.textContent = event.text;
      row.append(time, text);
      if (Number.isFinite(event.delta) && event.delta) {
        const delta = document.createElement('b');
        delta.textContent = (event.delta > 0 ? '+' : '') + fmt.format(event.delta);
        row.append(delta);
      }
      return row;
    });
    list.replaceChildren(...rows);
    $('[data-empty]').hidden = rows.length > 0;
  }

  function tick() {
    // 已联动时每 30 秒拉一次：QQ 那边发生的事要能出现在这里
    if (linked === role && Date.now() - lastSync > 30000 && view.classList.contains('active')) { lastSync = Date.now(); void syncServer(role, true); }
    const storage = storageNow(record, Date.now());
    $('[data-storage-value]').textContent = fmt.format(storage) + ' / 200';
    $('[data-desire-value]').textContent = fmt.format(record.desire) + ' / 100';
    $('[data-storage-meter]').value = storage;
    $('[data-desire-meter]').value = record.desire;
    root.querySelectorAll('.ba-zones span').forEach((el, i) => el.classList.toggle('on', i === (storage < 70 ? 0 : storage < 150 ? 1 : 2)));
    if (!showingCover && !demo) updateScene(storage / 200, record.desire / 100);
  }

  function wavePath(level, amplitude, offset) {
    let path = 'M' + (400 + offset) + ',' + level;
    for (let i = 0; i < 8; i++) path += ' q7.5,' + (-amplitude) + ' 15,0 t15,0';
    return path + ' V300 H' + (400 + offset) + 'Z';
  }

  function updateScene(fill, desire) {
    const scene = $('.ba-scene'), svg = $('.ba-fluid'), film = $('.ba-film');
    const back = $('#qqa-ba-back path'), front = $('#qqa-ba-front path');
    scene.style.setProperty('--ba-cycle', (4.4 - desire * 2) + 's');
    scene.style.setProperty('--ba-amp', .012 + desire * .02);
    scene.style.setProperty('--ba-glow', .04 + desire * .2);
    if (target === fill && targetDesire === desire && frame) return;
    cancelAnimationFrame(frame);
    target = fill;
    targetDesire = desire;
    const start = performance.now(), from = shown, duration = (2.6 - desire * 1.2) * 1000;
    const draw = now => {
      frame = 0;
      const t = reduced.matches ? 1 : bounds((now - start) / 2100, 0, 1);
      shown = from + (fill - from) * (1 - (1 - t) ** 3);
      const visible = shown > .002;
      svg.style.visibility = visible ? '' : 'hidden';
      film.style.opacity = visible ? String(.55 + .4 * shown) : '0';
      if (visible) {
        const i = Math.min(9, Math.floor(shown * 10));
        const y = levelTable[i] + (levelTable[i + 1] - levelTable[i]) * (shown * 10 - i);
        const phase = reduced.matches ? 0 : (now % duration) / duration * 30;
        const phaseBack = reduced.matches ? 15 : 15 + (now % (duration * 1.4)) / (duration * 1.4) * 30;
        back.setAttribute('d', wavePath(y - 1.5, 2, phaseBack));
        front.setAttribute('d', wavePath(y, 2.75, phase));
      }
      if (!reduced.matches && (t < 1 || visible) && view.classList.contains('active')) frame = requestAnimationFrame(draw);
    };
    draw(start);
  }

  function onTab(name) {
    if (name !== 'bio-archive') {
      clearInterval(timer);
      clearInterval(livePoll);
      if (demo) setDemo(false);
      cancelAnimationFrame(frame);
      frame = 0;
      if (name === 'lobby' && homeCue) {
        const cue = homeCue;
        homeCue = undefined;
        if (cue.role === document.body.dataset.companion && Date.now() - cue.at < 120000 &&
            !reduced.matches && !document.body.classList.contains('wl-motion-off')) {
          const clip = cue.phase === 'reaction' ? 'surprise' :
            ['release', 'settling'].includes(cue.phase) ? 'shy' : 'listen';
          window.WorkspaceRig?.sequence([clip, 'settle']);
        }
      }
      return;
    }
    if (!root.children.length) mount();
    let savedRole;
    try { savedRole = localStorage.getItem('qqa-workspace-character-v1'); } catch { /* Optional preference. */ }
    selectRole(document.body.dataset.companion || savedRole || role);
    clearInterval(timer);
    timer = setInterval(tick, 5000);
    clearInterval(livePoll);
    livePoll = setInterval(pollLive, 1500);
  }

  document.addEventListener('workspace-tabchange', event => onTab(event.detail));
  window.addEventListener('storage', event => {
    if (view.classList.contains('active') && !linked && event.key === prefix + 'role:' + role) {
      stale = true;
      $('[data-copy-state]').disabled = true;
      $('[data-status]').textContent = '档案在另一个窗口有更新。请重新打开本页后再编辑。';
    }
  });
  if (view.classList.contains('active')) onTab('bio-archive');
})();
