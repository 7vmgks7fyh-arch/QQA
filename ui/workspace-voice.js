/* Local Japanese lobby cues. Independent from the owner-chat / QQ message pipeline. */
'use strict';
(() => {
  const home = document.querySelector('#view-lobby');
  const controls = home?.querySelector('.wl-controls');
  const manifest = window.WORKSPACE_VOICE_MANIFEST;
  if (!home || !controls || !manifest?.characters || window.WorkspaceVoice) return;
  const names = { deepseek: 'DeepSeek', claude: 'Claude', gpt: 'GPT', qwen: 'Qwen' };
  const aliases = { 'eye-left': 'eye', 'eye-right': 'eye', 'cheek-left': 'cheek', 'cheek-right': 'cheek', 'hand-left': 'hand', 'hand-right': 'hand', 'shoulder-left': 'shoulder', 'shoulder-right': 'shoulder', 'knee-left': 'knee', 'knee-right': 'knee', 'foot-left': 'foot', 'foot-right': 'foot', character: 'generic' };
  const storageKey = 'qqa-workspace-voice-v1';
  let enabled = true, volume = .8, audio = null, epoch = 0, playing = null, endTimer = null, lastError = '';
  // queue：正在播时点的下一句话；pendingAt / pendingKey 用来做双击去抖。
  let queue = null, pendingAt = 0, pendingKey = '';
  // graceUntil：一句刚播完的收尾期。真人连点（含立绘切换、动画 settle）落在这一句刚结束的空档里时，
  // 不能再开新句互相切，而是并进同一个队列，等手停下来再挑一句，避免“听半句就换”。
  let graceUntil = 0, graceId = '';
  const GRACE = 2600;
  const bags = new Map(), previousCue = new Map();
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
    if (saved) { enabled = saved.enabled !== false; if (Number.isFinite(saved.volume)) volume = Math.max(0, Math.min(1, saved.volume)); }
  } catch {}
  const panel = document.createElement('section');
  panel.className = 'workspace-voice-controls';
  panel.setAttribute('aria-label', '主界面角色语音');
  panel.innerHTML = '<div class="workspace-voice-buttons"><button type="button" id="workspace-voice-toggle" aria-pressed="true">语音 · 开</button><button type="button" id="workspace-voice-test">▶ 试听</button><button type="button" id="workspace-voice-stop" hidden>停止</button></div><label class="workspace-voice-volume">音量 <input type="range" min="0" max="1" step="0.05" value="0.8" aria-label="角色语音音量"></label><p id="workspace-voice-status" role="status"></p>';
  controls.after(panel);
  const caption = document.createElement('section');
  caption.className = 'workspace-voice-caption'; caption.hidden = true;
  caption.setAttribute('aria-label', '日语互动语音字幕');
  caption.innerHTML = '<strong></strong><p></p>';
  home.append(caption);
  // Speech bubble follows the character's live mouth anchor, not a central subtitle bar.
  const tail = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  tail.classList.add('workspace-voice-tail'); tail.setAttribute('aria-hidden', 'true');
  const triangle = document.createElementNS(tail.namespaceURI, 'polygon');
  tail.append(triangle); caption.prepend(tail);
  // 角色聊天气泡（#companion-bubble）也默认停在 left:52%/top:25%，会和字幕完全重叠。
  // 两条规则：聊天气泡正在显示时，语音字幕不抢——气泡本身就是「主人会话」的显示位，
  // 字幕只在没有气泡时出现（聊天气泡是更高的显示优先级）。若上层强制要两条都在，
  // 下面的让位逻辑负责把字幕挪开，绝不允许压住气泡。
  const bubble = document.querySelector('#companion-bubble');
  function bubbleVisible() { return !!bubble && !bubble.hidden && bubble.getBoundingClientRect().width > 0; }
  function avoidBubble(x, y, width, height) {
    if (!bubble || bubble.hidden) return null;
    const b = bubble.getBoundingClientRect();
    if (!b.width || !b.height) return null;
    const pad = 10;
    const overlapX = x < b.right + pad && x + width > b.left - pad;
    const overlapY = y < b.bottom + pad && y + height > b.top - pad;
    return overlapX && overlapY ? b : null;
  }
  function positionCaption(anchor) {
    if (caption.hidden || caption.style.display === 'none') return;
    const live = anchor?.id === current() ? anchor : window.WorkspaceRig?.mouthAnchor();
    if (!live || (live.id && live.id !== current()) || !Number.isFinite(live.x) || !Number.isFinite(live.y)) return;
    caption.classList.remove('shift-up');
    const width = Math.min(280, innerWidth - 24);
    if (caption.style.width !== width + 'px') caption.style.width = width + 'px';
    const r = caption.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const sx = r.width / caption.offsetWidth, sy = r.height / caption.offsetHeight;
    const side = innerWidth - live.x >= live.x ? 'right' : 'left';
    const x = Math.max(12, Math.min(innerWidth - r.width - 12, side === 'right' ? live.x + 48 : live.x - r.width - 48));
    let y = Math.max(12, Math.min(innerHeight - r.height - 16, live.y - r.height * .55));
    const hit = avoidBubble(x, y, r.width, r.height);
    if (hit) {
      const above = hit.top - r.height - 12, below = hit.bottom + 12;
      if (above >= 12) y = above;
      else if (below + r.height <= innerHeight - 16) y = below;
      else { caption.style.visibility = 'hidden'; return; }
    }
    // fixed 元素的包含块可能被舞台缩放；将视口差值换算回该包含块坐标。
    const left = (parseFloat(caption.style.left) || 0) + (x - r.left) / sx;
    const top = (parseFloat(caption.style.top) || 0) + (y - r.top) / sy;
    if (Math.abs(r.left - x) > .15) caption.style.left = left + 'px';
    if (Math.abs(r.top - y) > .15) caption.style.top = top + 'px';
    caption.style.visibility = '';
    const base = side === 'right' ? 0 : caption.offsetWidth;
    const tipX = (live.x - x) / sx, tipY = (live.y - y) / sy;
    const baseY = Math.max(24, Math.min(caption.offsetHeight - 24, tipY));
    triangle.setAttribute('points', base+','+(baseY-8)+' '+tipX+','+tipY+' '+base+','+(baseY+8));
    caption.dataset.mouthX = String(live.x); caption.dataset.mouthY = String(live.y);
  }
  let captionFrame = null, captionLive = null;
  function scheduleCaption(anchor) {
    if (anchor?.id) captionLive = anchor;
    if (captionFrame !== null) return;
    captionFrame = requestAnimationFrame(() => {
      captionFrame = null;
      const live = captionLive; captionLive = null;
      positionCaption(live);
    });
  }
  document.addEventListener('workspace-mouthmove', event => scheduleCaption(event.detail));
  window.addEventListener('resize', () => scheduleCaption());
  new ResizeObserver(() => scheduleCaption()).observe(caption);
  if (bubble) {
    new ResizeObserver(() => scheduleCaption()).observe(bubble);
    new MutationObserver(() => scheduleCaption()).observe(bubble, { attributes: true, attributeFilter: ['hidden', 'class', 'style'] });
  }
  const toggle = panel.querySelector('#workspace-voice-toggle');
  const test = panel.querySelector('#workspace-voice-test');
  const stopButton = panel.querySelector('#workspace-voice-stop');
  const slider = panel.querySelector('input');
  const status = panel.querySelector('#workspace-voice-status');
  slider.value = String(volume);
  function current() { return document.body.dataset.companion || 'deepseek'; }
  function available(id = current()) { return !!manifest.characters[id]?.cues; }
  function visible() { return !document.hidden && home.classList.contains('active') && !document.body.classList.contains('workspace-panel-open'); }
  function persist() { try { localStorage.setItem(storageKey, JSON.stringify({ enabled, volume })); } catch {} }
  function sync() {
    toggle.textContent = enabled ? '语音 · 开' : '语音 · 关';
    toggle.setAttribute('aria-pressed', String(enabled));
    test.disabled = !available();
    stopButton.hidden = !playing;
    status.textContent = lastError || (!available() ? (names[current()] || current()) + ' · 专属语音待制作' : playing?.key === 'live_chat' ? '朗读回复 · 播放中' : playing ? '日语互动 · 播放中' : enabled ? 'DeepSeek 日语互动 · 点击角色试试' : '互动语音已关闭');
    test.title = '播放固定日语问候；不会发送聊天消息';
    panel.title = '本地预录互动语音；主人聊天回复继续显示文字，不把固定语音冒充聊天朗读。';
  }
  function clearPlayback() {
    clearTimeout(endTimer); endTimer = null;
    queue = null; pendingKey = '';
    clearTimeout(flushTimer); flushTimer = null;
    clearTimeout(tapTimer); tapTimer = null; pendingTap = null;
    if (audio) { audio.onended = audio.onerror = audio.onplaying = null; audio.pause(); audio.removeAttribute('src'); audio.load(); audio = null; }
    if (playing) window.WorkspaceRig?.talk(false);
    playing = null; hideCaption(); delete document.body.dataset.workspaceVoice;
  }
  // 字幕只在真正有声、且还在 lobby 里的时候显示。广播里报「还有一条朗读句」时，
  // 哪怕预录句的交接把它藏掉了，也立刻补回来——否则测试/真人都会看到“有声无字”。
  function hideCaption() {
    caption.hidden = true; caption.style.visibility = '';
    if (document.body.dataset.workspaceVoiceCaption === 'live_chat') delete document.body.dataset.workspaceVoiceCaption;
  }
  function showCaption(text, cue, id) {
    if (!caption || !text) return false;
    // 角色聊天气泡在场（闲聊回复已写在气泡里）时，语音字幕不重复占位，声音照放、口型照动。
    if (bubbleVisible()) { hideCaption(); return false; }
    captionHost();
    const name = names[id] || id;
    if (caption.querySelector('strong').textContent !== name) caption.querySelector('strong').textContent = name;
    if (caption.querySelector('p').textContent !== text) caption.querySelector('p').textContent = text;
    caption.hidden = false;
    caption.style.visibility = '';
    document.body.dataset.workspaceVoiceCaption = 'live_chat';
    delete document.body.dataset.workspaceVoice;
    const stage = document.querySelector('#workspace-character');
    const rect = stage ? stage.getBoundingClientRect() : null;
    const anchor = captionAnchor() || (cue && Number.isFinite(cue.x) ? cue : null) || (rect && rect.width ? { id, x: rect.right + 40, y: rect.top + rect.height * .42 } : null);
    if (anchor) positionCaption(anchor);
    // 舞台还没布局好时 positionCaption 会早退，下一帧再量一次。
    requestAnimationFrame(() => { if (!caption.hidden) positionCaption(anchor); });
    return true;
  }
  const SPEECH_START = 'workspace-speech-start';
  const SPEECH_END = 'workspace-speech-end';
  function speechStart(text) {
    document.dispatchEvent(new CustomEvent(SPEECH_START, { detail: { text } }));
  }
  function speechEnd() {
    document.dispatchEvent(new CustomEvent(SPEECH_END, {}));
  }
  function stop() { epoch++; clearPlayback(); sync(); }
  function choose(part, index = 0, id = current()) {
    const cues = manifest.characters[id]?.cues;
    if (!cues) return null;
    const key = aliases[part] || part;
    let options = Object.keys(cues).filter(k => k.startsWith(key + '_')).sort();
    if (!options.length) options = Object.keys(cues).filter(k => k.startsWith('generic_')).sort();
    // index 只是触碰计数（同一部位总有同一余数），真正的换句靠不重复抽签。
    if (options.length <= 1) return options[0] || 'generic_0';
    const bagKey = id + ':' + key;
    let bag = bags.get(bagKey) || [];
    if (!bag.length) {
      bag = options.slice();
      for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
      if (bag.length > 1 && bag[bag.length - 1] === previousCue.get(bagKey)) [bag[0], bag[bag.length - 1]] = [bag[bag.length - 1], bag[0]];
    }
    const picked = bag.pop();
    bags.set(bagKey, bag); previousCue.set(bagKey, picked);
    return picked;
  }
  // playing 在首次 await 前同步占位，包含音频加载阶段。
  let observedCharacter = current();
  // 页面切页签、弹窗、窗口缩放都会让口型锚点短暂拿不到；字幕因此可以被压制好几秒，
  // 起句时就必须自己先确定位置，不能只依赖后续的 mouthmove 事件。
  function captionAnchor() {
    const live = window.WorkspaceRig?.mouthAnchor?.();
    return live && Number.isFinite(live.x) && Number.isFinite(live.y) ? live : null;
  }
  function captionHost() {
    // 字幕节点早期挂在 #view-lobby 上（CSS 也按 #view-lobby 定位）。页签被重建过就不能再依赖它。
    if (!caption.isConnected) document.querySelector('#view-lobby')?.appendChild(caption);
    return caption.isConnected ? caption.parentElement : null;
  }
  function revealCaption(cue, id) {
    const text = cue.zh || cue.ja || '';
    if (!text) return;
    const host = captionHost();
    if (!host) return;
    showCaption(text, cue, id);
    document.body.dataset.workspaceVoice = id;
  }
  async function play(key, id = current(), options = {}) {
    if (!enabled || !visible() || id !== current()) return false;
    const cue = manifest.characters[id]?.cues?.[key];
    if (!cue || typeof cue.src !== 'string' || !cue.src.startsWith('/assets/voice/home/')) return false;
    // 正在播（或已有一句在加载）的时候不硬切：先排队，等这一句说完再接上。
    if (playing && !options.force) {
      queue = { id, key }; pendingKey = key; pendingAt = performance.now();
      return false;
    }
    // 上一句刚说完的收尾期里也不立刻起新句：交给 whenIdle 合并队列。
    if (!options.force && graceUntil > performance.now() && id === graceId) return false;
    stop(); lastError = '';
    const ticket = epoch;
    const element = new Audio(); audio = element; element.preload = 'auto'; element.volume = volume;
    playing = { id, key }; sync();
    element.onplaying = () => {
      if (ticket !== epoch) return;
      // 实时朗读正在说话时，预录句不许抢字幕：它只是陪衬，字幕归朗读内容。
      if (!document.body.dataset.workspaceVoiceCaption) revealCaption(cue, id);
      window.WorkspaceRig?.talk(true); sync();
    };
    const finish = () => {
      if (ticket !== epoch) return;
      const next = queue; queue = null;
      graceUntil = performance.now() + GRACE; graceId = id;
      stop();
      if (next && next.id === current() && enabled && visible()) {
        queue = next;
        flushTimer = setTimeout(flushQueue, GRACE);
      }
    };
    element.onended = finish;
    element.onerror = () => { if (ticket !== epoch) return; stop(); lastError = '语音加载失败 · 可点击试听重试'; sync(); };
    // 只接受媒体 ended 事件推进队列；清单时长与加载耗时不代表实际播放结束。
    // 缓冲或系统负载变慢时，墙钟定时器会误判句尾并截断仍在播放的音频。
    element.src = cue.src;
    try { await element.play(); return ticket === epoch; }
    catch (error) {
      // 这一句被新的一句顶掉时，认领权已经转交出去，这里不能再清。
      if (ticket !== epoch) return false;
      stop(); lastError = error?.name === 'NotAllowedError' ? '请点「试听」启用播放' : '语音播放失败 · 可点击试听重试'; sync(); return false;
    }
  }
  // 点击部位：说话期间不打断，排队等这句说完再接下一句。
  let flushTimer = null;
  function flushQueue() {
    clearTimeout(flushTimer); flushTimer = null;
    if (playing) return;
    if (graceUntil > performance.now()) {
      flushTimer = setTimeout(flushQueue, graceUntil - performance.now()); return;
    }
    const next = queue; queue = null;
    graceUntil = 0; graceId = '';
    if (next && enabled && visible() && next.id === current()) void play(next.key, next.id);
  }
  function whenIdle(key, id) {
    if (!key) return;
    if (!playing) {
      if (!(graceUntil > performance.now() && id === graceId)) { void play(key, id); return; }
      // 收尾期里先记账，等手停下来再出声。
      pendingKey = key; pendingAt = performance.now(); queue = { id, key };
      clearTimeout(flushTimer); flushTimer = setTimeout(flushQueue, GRACE);
      return;
    }
    if (key === pendingKey && performance.now() - pendingAt < 4000) return;
    pendingKey = key; pendingAt = performance.now();
    queue = { id, key };
  }
  // 区域点击专用：只记录“还想要一句”，到点再抽签；同一部位连点不会把队列冲爆。
  let pendingTap = null, tapTimer = null;
  function requestTap(part, id) {
    if (!available(id)) return;
    pendingTap = { part, id };
    clearTimeout(tapTimer);
    tapTimer = setTimeout(flushTap, 350);
  }
  function flushTap() {
    tapTimer = null;
    const tap = pendingTap; pendingTap = null;
    if (!tap) return;
    // 到点就抽一句放进队列；真正的“能不能开口”由 play 自己判断（含收尾期）。
    const key = choose(tap.part, 0, tap.id);
    if (!key) return;
    whenIdle(key, tap.id);
  }
  toggle.addEventListener('click', () => { enabled = !enabled; lastError = ''; persist(); if (!enabled) stop(); else void play('greeting_0'); sync(); });
  test.addEventListener('click', () => { enabled = true; lastError = ''; persist(); void play('greeting_0'); sync(); });
  stopButton.addEventListener('click', stop);
  slider.addEventListener('input', () => { volume = Math.max(0, Math.min(1, Number(slider.value))); if (audio) audio.volume = volume; persist(); });
  document.addEventListener('workspace-touch-response', event => {
    const detail = event.detail;
    if (!detail || detail.id !== current()) return;
    requestTap(detail.part, detail.id);
  });
  // ---- 系统池：切换角色 / 离开主页 / 回来 / 长时间没互动 / 聊天回复 ----
  let poolKey = '', poolBag = [], lastPool = '';
  function pool(prefix) {
    const cues = manifest.characters[current()]?.cues || {};
    return Object.keys(cues).filter(k => k.startsWith(prefix)).sort();
  }
  function fromPool(prefix) {
    const options = pool(prefix);
    if (!options.length) return null;
    if (poolKey !== prefix) { poolKey = prefix; poolBag = []; }
    if (!poolBag.length) {
      poolBag = options.slice();
      for (let i = poolBag.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [poolBag[i], poolBag[j]] = [poolBag[j], poolBag[i]]; }
      if (poolBag.length > 1 && poolBag[poolBag.length - 1] === lastPool) [poolBag[0], poolBag[poolBag.length - 1]] = [poolBag[poolBag.length - 1], poolBag[0]];
    }
    lastPool = poolBag.pop(); return lastPool;
  }
  function say(prefix) {
    const key = fromPool(prefix);
    if (!key) return null;
    whenIdle(key, current());
    return key;
  }
  // ---- 实时朗读：把主人会话的文字回复翻成日语再念出来 ----
  // 预录清单（852 条）只覆盖点击互动；聊天回复内容每次都不同，必须现场合成。
  // 合成服务跑在云服务器上（CPU RTF≈5），本机经 SSH 隧道 127.0.0.1:19980 访问。
  // 走同源代理 /api/tts（服务端 routes.js 转发到隧道 127.0.0.1:19980），
  // 因为 CSP 的 connect-src 只放行 'self'，直连会被浏览器当场掐掉。
  // ?tts=<url> 仍保留为调试入口，可临时直连其它合成服务。
  const ttsBase = (() => {
    const q = new URLSearchParams(location.search).get('tts');
    if (q && /^https?:\/\//.test(q)) return q.replace(/\/+$/, '');
    return location.origin && /^https?:/.test(location.origin) ? '' : '';
  })();
  const ttsEndpoint = () => (ttsBase ? ttsBase + '/tts' : '/api/tts');
  let speakQueue = [], speaking = false, speakToken = 0, ttsBusy = false, ttsLastError = '';
  // speechBusy 与 ttsBusy 不同：它只在朗读循环真正退出时清理，不会被别的路径提前 reset。
  let speechBusy = false;
  const TTS_MAX_CHARS = 90;
  // 日语朗读只要语音，不要括号里的动作/表情/中文旁白。
  // 日语句子里汉字交给 TTS 读，整体保留；只清掉代码块、URL、邮箱和非日文字母。
  function cleanForSpeech(text) {
    return String(text || '')
      .replace(/（[^）]*）|\([^)]*\)|【[^】]*】|\[[^\]]*\]/g, ' ')
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/`[^`]*`/g, ' ')
      .replace(/https?:\/\/\S+/g, ' ')
      .replace(/[\w.+-]+@[\w.-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  function toJapanese(text) {
    const s = cleanForSpeech(text);
    if (!s) return '';
    const kanaCount = (s.match(/[\u3041-\u309F\u30A0-\u30FF\uFF66-\uFF9F]/g) || []).length;
    const total = (s.match(/[^\s]/g) || []).length;
    if (!total) return '';
    // 假名占比过低说明是中文或英文回复，不硬念。
    if (kanaCount / total < 0.18) return '';
    const spoken = s.replace(/[^\u3041-\u309F\u30A0-\u30FF\uFF66-\uFF9F\u3400-\u4DBF\u4E00-\u9FFF\u3001\u3002\uFF01\uFF1F\u2026\u30FB\u30FC\u3005\u3006\s]/g, '').trim();
    return spoken.length >= 2 ? spoken : '';
  }  function splitSpeech(text) {
    const ja = toJapanese(text);
    if (!ja) return [];
    const raw = ja.split(/(?<=[。！？!?…])/);
    const out = [];
    let buf = '';
    for (const piece of raw) {
      const t = piece.trim();
      if (!t) continue;
      if (!buf) buf = t;
      else if (buf.length + t.length <= TTS_MAX_CHARS) buf += t;
      else { out.push(buf); buf = t; }
      while (buf.length > TTS_MAX_CHARS) { out.push(buf.slice(0, TTS_MAX_CHARS)); buf = buf.slice(TTS_MAX_CHARS); }
    }
    if (buf) out.push(buf);
    return out;
  }
  function speakStatus(message) { if (message) ttsLastError = message; sync(); }
  async function ttsFetch(text) {
    const url = ttsEndpoint();
    const started = performance.now();
    // 合成走的是 SSH 隧道 + CPU 推理（RTF≈5，一句话 10~20 秒），
    // 网络抖一下、隧道刚重连、ECS 忙时都可能瞬时报错。整句直接丢掉太亏，短退避重试两次。
    let lastError = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
          body: JSON.stringify({ text, lang: 'ja', speed: 1.0, seed: 42 }),
          signal: AbortSignal.timeout ? AbortSignal.timeout(180000) : undefined
        });
        if (!response.ok) throw Error('TTS ' + response.status);
        const blob = await response.blob();
        return { blob, wait: performance.now() - started, attempts: attempt + 1 };
      } catch (error) {
        lastError = error;
        if (!enabled) throw error;
        await new Promise(r => setTimeout(r, 700 + attempt * 1300));
      }
    }
    throw lastError || Error('TTS 失败');
  }
  async function speakLoop(token) {
    // 只能有一个朗读循环。之前这里用的是 ttsBusy，而循环结束会在 finally 里把它清掉，
    // 于是「上一句念完」和「新一句开始」同时发生时，没有任何循环在跑、队列也没人看，
    // 合成请求就一直挂在那里——这就是“点了没声音、测试里 /tts 停在 pending”的根因。
    if (speechBusy) return;
    speechBusy = true;
    try {
      while (speakQueue.length && token === speakToken && enabled && visible()) {
        const next = speakQueue.shift();
        let mediaUrl = null;
        try {
          const speech = Number(token);
          speakQueue.liveText = next;
          speechStart(next);
          const { blob, wait } = await ttsFetch(next);
          if (token !== speakToken) break;
          mediaUrl = URL.createObjectURL(blob);
          await new Promise(resolve => {
            const element = new Audio();
            audio = element; element.preload = 'auto'; element.volume = volume;
            speakQueue.playing = { text: next, wait };
            playing = { id: current(), key: 'live_chat' }; sync();
            let settled = false;
            const done = () => { if (settled) return; settled = true; element.onended = element.onerror = element.onplaying = null; if (audio === element) audio = null; playing = null; sync(); resolve(); };
            element.onplaying = () => {
              if (token !== speakToken) return;
              // 声音一响就把字幕钉回这一句：合成期间预录句可能已经把字幕换掉或收掉。
              speakQueue.liveText = next;
              showCaption(next, null, current());
              window.WorkspaceRig?.talk(true); sync();
            };
            element.onended = () => { window.WorkspaceRig?.talk(false); done(); };
            element.onerror = () => {
              window.WorkspaceRig?.talk(false);
              // 有声音但被播放策略挡住时，别让一句台词被无声吞掉。
              if (!lastError) lastError = '请点「试听」启用播放';
              done();
            };
            talkEndTimer = setTimeout(done, Math.max(20000, Number(element.duration || 0) * 1000 + 12000) + wait);
            element.src = mediaUrl;
            void element.play().then(() => { if (speech === speakToken) showCaption(next, null, current()); }).catch(error => {
              // 浏览器自动播放白名单：没有用户手势就播不出声，界面得明说怎么解开。
              if (!lastError) lastError = error?.name === 'NotAllowedError' ? '请点「试听」启用播放' : '语音播放失败 · 可点击试听重试';
              done();
            });
          });
        } catch (error) {
          ttsLastError = '朗读合成失败 · ' + (error?.message || '未知错误');
          break;
        } finally {
          clearTimeout(talkEndTimer); talkEndTimer = null;
          if (mediaUrl) URL.revokeObjectURL(mediaUrl);
        }
      }
    } finally {
      speechBusy = false;
      speakQueue.liveText = null;
      if (!speakQueue.length && speakQueue.playing) speakQueue.playing = null;
      speechEnd();
      sync();
      // 收尾时如果又有人把句子塞进队列（新的聊天回复落在这句刚结束的空档里），接着念。
      if (speakQueue.length && enabled && visible()) void speakLoop(speakToken);
      else if (!speakQueue.length) speaking = false;
    }
  }
  let talkEndTimer = null;
  let voiceLastReply = '', speechKeepTimer = null;
  // 朗读一开始就先把字幕挂出来（合成要 10s+，字得先有；声音一响口型跟着动）。
  document.addEventListener(SPEECH_START, event => {
    const text = event.detail?.text;
    if (!text || !visible()) return;
    clearInterval(speechKeepTimer);
    // 预录句的 ended 会在朗读句之间把字幕收掉，这条 120ms 的巡检把它顶回去；
    // 真正没声了（playing 为空）就停手，别把字幕钉死。
    speechKeepTimer = setInterval(() => {
      const want = speakQueue.liveText || null;
      if (!want || !visible()) { clearInterval(speechKeepTimer); speechKeepTimer = null; return; }
      if (caption.hidden || !caption.querySelector('p').textContent) showCaption(want, null, current());
    }, 120);
    showCaption(text, null, current());
  });
  document.addEventListener(SPEECH_END, () => {
    if (speechKeepTimer) { clearInterval(speechKeepTimer); speechKeepTimer = null; }
    if (document.body.dataset.workspaceVoiceCaption === 'live_chat') hideCaption();
  });
  function speakReply(text) {
    if (!enabled) return;
    // 判定和排队要一气呵成：以前 stopSpeech() 排在判定之后，
    // 中间被别处 stopSpeech() 抬高 speakToken 的话，这里的 speakLoop 会立刻退出，整句话无声无息消失。
    const parts = splitSpeech(text);
    if (!parts.length) return;
    stopSpeech();
    speakToken++;
    const token = speakToken;
    speakQueue = parts.slice();
    voiceLastReply = String(text || '').slice(0, 400);
    // 预录互动句让位：正在播的 cue 立刻收掉，别和朗读抢同一张嘴。
    if (playing && playing.key !== 'live_chat') stop();
    speaking = true;
    speakStatus('');
    void speakLoop(token);
  }
  function stopSpeech() {
    speakToken++;
    speaking = false;
    speakQueue = []; speakQueue.playing = null; speakQueue.liveText = null;
    if (speechKeepTimer) { clearInterval(speechKeepTimer); speechKeepTimer = null; }
    if (document.body.dataset.workspaceVoiceCaption === 'live_chat') hideCaption();
  }
  let idleTimer = null, idleStep = 0, idleAt = 0;
  function resetIdle() {
    clearInterval(idleTimer); idleTimer = null; idleStep = 0; idleAt = 0;
    if (!enabled) return;
    // 每 32 秒最多一句，连续 3 次没反应就停下，避免一直自说自话。
    // 一次互动后至少安静 55 秒才允许待机台词，免得刚聊完就插话。
    idleTimer = setInterval(() => {
      if (!visible() || playing || document.hidden) return;
      if (idleStep >= 3) { clearInterval(idleTimer); idleTimer = null; return; }
      if (!idleAt) { idleAt = Date.now(); return; }
      if (Date.now() - idleAt < 55000) return;
      idleStep++; idleAt = Date.now(); say('system_idle_');
    }, 32000);
  }
  ['pointerdown', 'keydown', 'wheel'].forEach(type => window.addEventListener(type, () => { if (manifest.characters[current()]) resetIdle(); }, { passive: true }));
  document.addEventListener('workspace-characterchange', event => {
    const id = event.detail?.id;
    if (!id || id !== current() || id === observedCharacter) return;
    observedCharacter = id;
    stop(); lastError = ''; sync();
    graceUntil = 0; graceId = '';
    if (!available()) return;
    say('system_switch_'); resetIdle();
  });
  document.addEventListener('workspace-tabchange', event => {
    if (!visible()) { if (available() && enabled) say('system_leave_'); clearInterval(idleTimer); idleTimer = null; }
    else { resetIdle(); if (available() && enabled) say('system_back_'); }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { stop(); clearInterval(idleTimer); idleTimer = null; } else resetIdle(); });
  document.addEventListener('workspace-chat-reply', event => {
    if (!enabled || !visible()) return;
    const text = event.detail?.text;
    if (text) { speakReply(text); return; }
    if (available()) say('system_chat_');
  });
  document.querySelector('#companion-form')?.addEventListener('submit', () => { if (enabled && visible() && available()) say('system_chat_'); });
  window.addEventListener('pagehide', stop);
  document.addEventListener('workspace-chat-done', event => {
    const text = event.detail?.text;
    if (text && enabled && visible()) speakReply(text);
  });
  resetIdle();
  window.WorkspaceVoice = { play, stop, say, choose, speakReply, stopSpeech, toJapanese, splitSpeech, ttsBase, inspect: () => ({ enabled, volume, character: current(), available: available(), playing: playing && { ...playing }, lastError, ttsBase, ttsError: ttsLastError, speaking, queued: speakQueue.length, lastReply: voiceLastReply, liveText: speakQueue.liveText || '', captionVisible: !caption.hidden && caption.isConnected, cueCount: Object.keys(manifest.characters[current()]?.cues || {}).length, parts: Object.keys(manifest.characters[current()]?.cues || {}).length }) };
  sync();
})();
