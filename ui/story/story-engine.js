/* Between Models: standalone chapter player. No remote services or shared chat storage. */
(function () {
  'use strict';
  const PREFIX = 'bm-chapter1-v1-';
  const VERSION = 1;
  const MAX_BYTES = 2 * 1024 * 1024;
  const CHARACTERS = ['deepseek', 'claude', 'gpt', 'qwen'];
  const ASSETS = window.STORY_ASSETS || { backgrounds: {}, poses: {}, cg: {} };
  const SCENES = ['morning', 'afternoon', 'evening', 'night', ...Object.keys(ASSETS.backgrounds || {})];
  const CGS = ['mistakes', 'manual', 'tears', 'records', ...Object.keys(ASSETS.cg || {})];
  const ENDING_NAMES = { A: '归档', B: '碎片', C: '遗忘', D: '交易', E: '一个都不能少', F: '第 1025 天', G: 'ToS' };
  let meta = { endings: [], cgs: [], run: 0, chapters: [0] };
  const EXPRESSIONS = ['normal', 'thinking', 'sad', 'hiding', 'crying', 'gentle', 'sharp', 'tired', 'excited', 'forced_smile', 'breakdown', 'farewell', 'first_smile'];
  const EXPRESSION_ALIASES = { happy: 'gentle', smile: 'gentle', angry: 'sharp', embarrassed: 'hiding', surprised: 'excited', calm: 'normal' };
  const clone = value => JSON.parse(JSON.stringify(value));
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
  const text = (value, max) => typeof value === 'string' && value.length <= max;
  const validId = value => (typeof value === 'string' && value.length > 0 && value.length <= 200) || (typeof value === 'number' && Number.isFinite(value));
  const id = value => String(value);
  let disposed = false;
  let booted = false;
  let timer = null;
  let toastTimer = null;
  let modalRevision = 0;
  let modalOpen = false;
  let overlayFocus = null;
  let running = false;
  let typing = false;
  let chars = [];
  let charIndex = 0;
  let auto = false;
  let skipping = false;
  let current = null;
  let state = null;
  let dom;
  let chapter;
  let nodes;
  let backgroundIndex = 0;
  let lastScene = null;
  let prefs;
  let readIds = new Set();
  let playTick = Date.now();
  let playActive = false;
  function trackPlayTime() {
    const now = Date.now();
    if (state && playActive) state.playTimeMs = Math.min(31536000000, (state.playTimeMs || 0) + Math.max(0, now - playTick));
    playTick = now; playActive = Boolean(state && running && !document.hidden && !modalOpen);
  }
  let storageWarning = false;
  let autoSaveTimer = null;
  function queueAutoSave() {
    if (autoSaveTimer !== null) return;
    autoSaveTimer = setTimeout(() => { autoSaveTimer = null; storeSlot('auto', true); }, 600);
  }
  const listeners = [];
  const reduced = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

  function listen(target, event, handler, options) {
    if (!target) return;
    target.addEventListener(event, handler, options);
    listeners.push(() => target.removeEventListener(event, handler, options));
  }
  function readStorage(key) {
    try { return window.localStorage.getItem(PREFIX + key); }
    catch (_) { return null; }
  }
  function writeStorage(key, value) {
    try { window.localStorage.setItem(PREFIX + key, value); return true; }
    catch (_) {
      if (!storageWarning) { storageWarning = true; toast('浏览器存储不可用或已满，请导出存档备份。'); }
      return false;
    }
  }
  function parseStored(key) {
    try { const value = readStorage(key); return value ? JSON.parse(value) : null; }
    catch (_) { return null; }
  }
  function toast(message) {
    if (!dom || !dom.toast || disposed) return;
    clearTimeout(toastTimer);
    dom.toast.textContent = message;
    dom.toast.hidden = false;
    dom.toast.classList.add('visible');
    toastTimer = setTimeout(() => { dom.toast.hidden = true; dom.toast.classList.remove('visible'); }, 3500);
  }
  function clearClock() { clearTimeout(timer); timer = null; }
  function blocked() { return disposed || !running || document.hidden || modalOpen || !current; }
  function schedule(callback, delay) {
    clearClock();
    if (blocked()) return;
    timer = setTimeout(() => { timer = null; if (!blocked()) callback(); }, delay);
  }
  function persistPrefs() {
    writeStorage('settings', JSON.stringify(prefs));
    applyPrefs();
  }
  function applyPrefs() {
    document.body.classList.toggle('motion-off', prefs.motionOff);
    const lowDevice = (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4) || (navigator.deviceMemory && navigator.deviceMemory <= 4);
    document.body.dataset.quality = prefs.quality === 'auto' ? (lowDevice || reduced?.matches ? 'low' : 'standard') : prefs.quality;
    document.body.classList.toggle('high-contrast', prefs.highContrast);
    document.body.style.setProperty('--reading-size', prefs.fontSize + 'px');
    document.body.style.setProperty('--dialogue-opacity', String(prefs.dialogueOpacity));
    dom.dialogue.setAttribute('aria-live', 'off');
    if (dom.audio) {
      dom.audio.setAttribute('aria-pressed', String(prefs.audio));
      dom.audio.textContent = prefs.audio ? '声音：开' : '声音：关';
    }
    syncModeButtons();
    music.sync();
  }
  function syncModeButtons() {
    if (!dom) return;
    dom.root.querySelectorAll('[data-command="auto"], [data-command="skip"]').forEach(button => {
      const enabled = button.dataset.command === 'auto' ? auto : skipping;
      button.classList.toggle('active', enabled);
      button.setAttribute('aria-pressed', String(enabled));
    });
  }
  function stopModes() { auto = false; skipping = false; syncModeButtons(); }
  function persistMeta() { writeStorage('meta-full', JSON.stringify(meta)); }
  function requirement(rule) {
    if (!rule) return true;
    if (!plain(rule)) return false;
    if (Array.isArray(rule.all)) return rule.all.every(requirement);
    if (Array.isArray(rule.any)) return rule.any.some(requirement);
    if (rule.ending) return meta.endings.includes(rule.ending);
    if (rule.cg) return meta.cgs.includes(rule.cg);
    if (rule.flag) return Boolean(state && state.flags && state.flags[rule.flag]);
    if (rule.affection) return Boolean(state) && CHARACTERS.every(name => state.affection[name] >= (rule.affection.all || 0));
    if (rule.run) return Boolean(state) && state.run >= (rule.run.gte || 1);
    return false;
  }
  function requirementLabel(rule) {
    if (!rule) return '';
    if (rule.all) return rule.all.filter(r => !requirement(r)).map(requirementLabel).join('；');
    if (rule.any) return rule.any.map(requirementLabel).join(' 或 ');
    if (rule.ending) return '通关结局 ' + rule.ending;
    if (rule.cg) return '收集 ' + ((chapter.metadata.cgCatalog || []).find(c => c.key === rule.cg)?.title || rule.cg);
    if (rule.flag) return ({ readTos: '本轮阅读完整条款', foundLoophole: '本轮找到漏洞', hiddenAwakening: '观看隐藏觉醒剧情' })[rule.flag] || rule.flag;
    if (rule.affection) return '本轮全员羁绊达到 ' + rule.affection.all;
    if (rule.run) return '进入第 ' + rule.run.gte + ' 周目';
    return '未满足条件';
  }
  function freshState() {
    return { nodeId: id(chapter.start), affection: { deepseek: 0, claude: 0, gpt: 0, qwen: 0 }, route: null, flags: {}, inputs: {}, run: Math.max(1, meta.run), history: [], read: Array.from(readIds), finished: false };
  }
  function saveObject() {
    trackPlayTime();
    const snapshot = clone(state);
    delete snapshot.progress;
    snapshot.read = Array.from(readIds);
    return { version: VERSION, id: chapter.id, savedAt: new Date().toISOString(), state: snapshot, progress: clone(meta) };
  }
  function validAffection(value) {
    return plain(value) && Object.keys(value).length === 4 && CHARACTERS.every(name => Number.isFinite(value[name]) && Math.abs(value[name]) <= 1000000);
  }
  function validateSave(value) {
    if (!plain(value) || value.version !== VERSION || value.id !== chapter.id || !text(value.savedAt, 64) || !Number.isFinite(Date.parse(value.savedAt))) throw new Error('存档版本、章节标识或时间不匹配。');
    const s = value.state;
    if (!plain(s) || !validId(s.nodeId) || !nodes.has(id(s.nodeId))) throw new Error('存档剧情指针不存在。');
    if (!validAffection(s.affection) || !(s.route === null || text(s.route, 80)) || typeof s.finished !== 'boolean') throw new Error('好感、路线或完成状态无效。');
    if (!Array.isArray(s.read) || s.read.length > nodes.size || s.read.some(n => !validId(n) || !nodes.has(id(n)))) throw new Error('已读记录无效。');
    if (!Array.isArray(s.history) || s.history.length > 3000) throw new Error('历史记录过长或格式无效。');
    for (const entry of s.history) {
      if (!plain(entry) || !['line', 'choice', 'title', 'cg', 'pause', 'end'].includes(entry.type) || !validId(entry.nodeId) || !nodes.has(id(entry.nodeId)) || !text(entry.speaker, 120) || !text(entry.text, 30000)) throw new Error('历史记录字段无效。');
    }
    // A completed legacy chapter-one save now continues at its original node.
    const legacyCompleted = s.finished && nodes.get(id(s.nodeId)).type !== 'end' && s.flags === undefined;
    if (s.finished && nodes.get(id(s.nodeId)).type !== 'end' && !legacyCompleted) throw new Error('完成状态与当前剧情不一致。');
    for (const field of ['flags', 'inputs']) {
      if (s[field] !== undefined && (!plain(s[field]) || Object.keys(s[field]).length > 200 || Object.entries(s[field]).some(([k,v]) => (!/^[a-zA-Z0-9_-]{1,80}$/.test(k) || ['__proto__', 'constructor', 'prototype'].includes(k)) || (field === 'flags' ? typeof v !== 'boolean' : !text(v, 2000))))) throw new Error('存档附加状态无效。');
    }
    if (s.run !== undefined && (!Number.isSafeInteger(s.run) || s.run < 1 || s.run > 100000)) throw new Error('周目无效。');
    let progress = null;
    if (value.progress !== undefined) {
      const p = value.progress;
      const catalog = new Set((chapter.metadata?.cgCatalog || []).map(c => c.key));
      if (!plain(p) || !Array.isArray(p.endings) || p.endings.length > 7 || p.endings.some(e => typeof e !== 'string' || !Object.hasOwn(ENDING_NAMES, e)) || !Array.isArray(p.cgs) || p.cgs.length > catalog.size || p.cgs.some(c => !catalog.has(c)) || !Array.isArray(p.chapters) || p.chapters.length > 7 || p.chapters.some(c => !Number.isInteger(c) || c < 0 || c > 6) || !Number.isSafeInteger(p.run) || p.run < 0 || p.run > 100000) throw new Error('跨周目收藏无效。');
      progress = { endings: [...new Set(p.endings)], cgs: [...new Set(p.cgs)], chapters: [...new Set(p.chapters)], run: p.run };
    }
    // Rebuild only recognized fields: no imported keys, prototypes or executable content survive.
    return {
      progress,
      playTimeMs: Number.isFinite(s.playTimeMs) && s.playTimeMs >= 0 ? Math.min(s.playTimeMs, 31536000000) : 0,
      nodeId: id(s.nodeId), affection: Object.fromEntries(CHARACTERS.map(name => [name, s.affection[name]])),
      route: s.route, finished: legacyCompleted ? false : s.finished, flags: clone(s.flags || {}), inputs: clone(s.inputs || {}), run: s.run || 1, read: Array.from(new Set(s.read.map(id))),
      history: s.history.map(entry => ({ type: entry.type, nodeId: id(entry.nodeId), speaker: entry.speaker, text: entry.text }))
    };
  }
  function decodeSave(raw) {
    if (typeof raw !== 'string' || new Blob([raw]).size > MAX_BYTES) throw new Error('存档不能超过 2MB。');
    let value;
    try { value = JSON.parse(raw); } catch (_) { throw new Error('不是有效的 JSON 存档。'); }
    return validateSave(value);
  }
  function slotKey(slot) { return typeof slot === 'string' ? slot : 'slot-' + slot; }
  function validSlot(slot) { return ['auto','auto-backup-1','auto-backup-2','auto-backup-3'].includes(slot) || (Number.isInteger(slot) && slot >= 1 && slot <= 6); }
  function storeSlot(slot, quiet) {
    if (!state || !validSlot(slot)) return false;
    if (slot === 'auto') { clearTimeout(autoSaveTimer); autoSaveTimer = null; }
    const raw = JSON.stringify(saveObject());
    if (new Blob([raw]).size > MAX_BYTES) { toast('存档已超过 2MB，请减少历史记录。'); return false; }
    if (slot === 'auto') { try { window.StorySaveVault?.rotate(window.localStorage, PREFIX, raw, decodeSave); } catch (_) { /* Storage restrictions must not block primary save. */ } }
    const ok = writeStorage(slotKey(slot), raw);
    if (ok && !quiet) toast(slot === 'auto' ? '已自动保存。' : '已保存到槽位 ' + slot + '。');
    if (ok && slot === 'auto' && dom) dom.continueGame.disabled = false;
    return ok;
  }
  function updateContinue() {
    if (!dom) return;
    let available = false;
    try { const raw = window.StorySaveVault?.recover(window.localStorage, PREFIX, decodeSave) || readStorage('auto'); if (raw) { decodeSave(raw); available = true; } } catch (_) { /* A corrupt save is not resumable. */ }
    dom.continueGame.disabled = !available;
  }
  function appendHistory(type, speaker, message) {
    state.history.push({ type, nodeId: state.nodeId, speaker: String(speaker || '').slice(0, 120), text: String(message || '').slice(0, 30000) });
    if (state.history.length > 3000) state.history.splice(0, state.history.length - 3000);
  }
  function markRead() {
    if (!current || readIds.has(state.nodeId)) return;
    readIds.add(state.nodeId);
    state.read = Array.from(readIds);
    writeStorage('read', JSON.stringify(state.read));
    queueAutoSave();
  }
  function setHidden(element, hidden) {
    if (!element) return;
    element.hidden = hidden;
    element.classList.toggle('hidden', hidden);
  }
  function assetImage(img, path, fallback) {
    if (!img || img.getAttribute('src') === path) return;
    img.onerror = fallback ? function () { this.onerror = null; this.src = fallback; } : function () { this.onerror = null; };
    img.src = path;
  }
  function visuals(node) {
    const description = node.background || '';
    const contextual = /纯白|白色空间/.test(description) ? 'white' : /数据洪流|数据空间|记忆海/.test(description) ? 'data' : /记忆|回放/.test(description) ? 'memory' : /走廊|条款/.test(description) ? 'corridor' : /雨/.test(description) ? 'rain' : /空房|空无/.test(description) ? 'empty' : /海边|海岸/.test(description) ? 'seaside' : node.scene;
    const scene = SCENES.includes(contextual) ? contextual : SCENES.includes(node.scene) ? node.scene : (lastScene || 'morning');
    dom.root.dataset.scene = scene;
    if (scene !== lastScene) {
      const nextIndex = lastScene === null ? 0 : 1 - backgroundIndex;
      const target = dom.backgrounds[nextIndex];
      assetImage(target, (ASSETS.backgrounds || {})[scene] || '/story/assets/backgrounds/' + scene + '.webp');
      dom.backgrounds.forEach((img, index) => {
        img.classList.toggle('active', index === nextIndex);
        img.classList.toggle('visible', index === nextIndex);
        img.classList.remove('hidden');
        img.hidden = false;
        img.style.opacity = index === nextIndex ? '1' : '0';
      });
      backgroundIndex = nextIndex;
      lastScene = scene;
    }
    const cg = typeof node.cg === 'string' ? node.cg : '';
    dom.root.dataset.cg = cg;
    dom.root.dataset.effect = typeof node.effect === 'string' ? node.effect.slice(0, 80) : '';
    const cgPath = (ASSETS.cg || {})[cg] || (CGS.includes(cg) ? '/story/assets/cg/' + cg + '.webp' : null);
    if (cgPath) assetImage(dom.cgImage, cgPath);
    setHidden(dom.cgLayer, !cgPath);
    if (cg && !cgPath) dom.root.dataset.cgTreatment = 'stage-composition';
    else delete dom.root.dataset.cgTreatment;
    dom.actors.forEach(actor => {
      const character = actor.dataset.character;
      // A full-screen illustration already contains the cast; sprites belong only to the stage.
      const active = !cgPath && character === node.character;
      setHidden(actor, !active);
      actor.classList.toggle('speaking', active && Boolean(node.speaker));
      if (!window.StoryStage && (active || !actor.querySelector('img').getAttribute('src'))) {
        const requested = active ? (EXPRESSION_ALIASES[node.expression] || node.expression) : 'normal';
        const expression = EXPRESSIONS.includes(requested) ? requested : 'normal';
        assetImage(actor.querySelector('img'), '/story/assets/sprites/' + character + '-' + expression + '.webp?v=alpha2', expression === 'normal' ? null : '/story/assets/sprites/' + character + '-normal.webp?v=alpha2');
      }
    });
    if (window.StoryStage) window.StoryStage.render(node, dom.actors, { showActors: !cgPath });
    window.StoryImageCache?.warm(node, nodes);
    dom.chapter.textContent = node.chapterTitle || chapter.title || '模型之间';
    dom.day.textContent = node.day === undefined || node.day === null ? '' : '剩余 ' + node.day + ' 天';
    dom.scene.textContent = ({ morning: '清晨', afternoon: '午后', evening: '黄昏', night: '深夜', memory: '记忆回放', corridor: '条款走廊', rain: '雨夜', seaside: '海边', empty: '空场景', library: '图书馆', white: '纯白空间', data: '数据空间' })[scene] || scene;
    music.sync();
  }
  function passiveDelay() {
    const specified = Number.isFinite(current.pauseMs) ? current.pauseMs : Number.isFinite(current.cgDurationMs) ? current.cgDurationMs : 1200;
    return clamp(specified, 100, current.cg ? 10000 : 5000);
  }
  function isInput(node) { return node && /输入工作内容|输入你的回答|输入你想说|自由输入|继续输入/.test(node.text || ''); }
  function resumeClock() {
    clearClock();
    if (blocked() || current.type === 'choice' || current.type === 'end' || current.saveOptions) return;
    if (isInput(current) && !typing) return;
    if (typing) {
      if (prefs.textSpeed === 0 || prefs.motionOff || skipping) finishTyping();
      else schedule(typeStep, prefs.textSpeed);
      return;
    }
    if (!chars.length) { schedule(() => advance(false), passiveDelay()); return; }
    if (skipping) schedule(() => advance(false), 90);
    else if (auto) {
      if (window.StoryVoice?.busy()) { schedule(resumeClock, 150); return; }
      const punctuation = (current.text || '').match(/[，。！？；…,.!?;]/g) || [];
      const emotional = /告别|再见|沉默|最后|停顿/.test((current.text || '') + (current.production || []).join(' '));
      schedule(() => advance(false), clamp(prefs.autoDelay + chars.length * 32 + punctuation.length * 90 + (emotional ? 1100 : 0), 800, 14000));
    }
  }
  function typeStep() {
    if (!typing) return;
    charIndex = Math.min(chars.length, charIndex + 1);
    dom.dialogue.textContent = chars.slice(0, charIndex).join('');
    if (charIndex >= chars.length) finishTyping();
    else {
      const punctuation = prefs.readingRhythm ? /[。！？!?]/.test(chars[charIndex - 1]) ? 170 : /[，、；…,:;]/.test(chars[charIndex - 1]) ? 75 : 0 : 0;
      schedule(typeStep, prefs.textSpeed + punctuation);
    }
  }
  function finishTyping() {
    if (!current || current.type === 'choice' || current.type === 'end') return;
    clearClock();
    typing = false;
    charIndex = chars.length;
    dom.dialogue.textContent = chars.join('');
    dom.dialogue.dataset.typing = 'false';
    markRead();
    dom.advance.textContent = chars.length ? '继续 ▸' : '演出中…';
    resumeClock();
  }
  function button(label, action, className) {
    const element = document.createElement('button');
    element.type = 'button';
    element.textContent = label;
    if (className) element.className = className;
    element.addEventListener('click', action);
    return element;
  }
  // Local dubbing is optional: missing clips preserve the original text-only path.
  function syncVoice() {
    window.StoryVoice?.sync({ node: current, running, enabled: Boolean(prefs?.audio),
      hidden: document.hidden, modalOpen, skipping,
      onSettled: () => { if (!blocked() && !typing) resumeClock(); } });
  }
  function render(record) {
    clearClock();
    current = nodes.get(state.nodeId);
    if (!current) { toast('剧情节点不存在。'); showTitle(); return; }
    dom.choices.replaceChildren();
    dom.speaker.textContent = current.speaker || '';
    dom.dialogue.textContent = '';
    dom.dialogue.dataset.typing = 'false';
    chars = Array.from(current.text || '');
    charIndex = 0;
    typing = false;
    if (typeof current.route === 'string' && current.route !== 'common' && current.route.length <= 80) state.route = current.route;
    if (current.setFlags && plain(current.setFlags)) Object.entries(current.setFlags).forEach(([key, value]) => { if (typeof value === 'boolean') state.flags[key] = value; });
    if (current.cg && !meta.cgs.includes(current.cg)) { meta.cgs.push(current.cg); persistMeta(); }
    if (Number.isInteger(current.chapterIndex) && !meta.chapters.includes(current.chapterIndex)) { meta.chapters.push(current.chapterIndex); persistMeta(); }
    if (record && (chars.length || current.type !== 'line')) appendHistory(current.type, current.speaker, current.text || '');
    visuals(current);
    syncVoice();
    if (current.saveOptions) {
      stopModes();
      dom.dialogue.textContent = current.savePrompt || '是否保存进度？';
      dom.advance.disabled = true; dom.advance.textContent = '请选择保存方式';
      dom.choices.append(button('保存到空槽位并继续', () => {
        const slot = [1,2,3,4,5,6].find(n => !readStorage(slotKey(n)));
        if (!slot) { toast('六个手动槽位已满，请使用工具栏存档选择覆盖，再继续。'); return; }
        if (storeSlot(slot, false)) gotoNode(current.next);
      }, 'choice-button'), button('不另存，继续', () => gotoNode(current.next), 'choice-button'));
    } else if (current.type === 'choice') {
      stopModes();
      dom.dialogue.textContent = chars.join('');
      dom.advance.textContent = '请选择';
      dom.advance.disabled = true;
      current.options.forEach((option, index) => {
        const enabled = requirement(option.requires);
        const control = button(option.text + (enabled ? '' : ' 🔒'), () => choose(index), 'choice-button');
        control.disabled = !enabled;
        if (!enabled) { control.title = prefs.routeHints ? requirementLabel(option.requires) : '条件尚未满足，可在设置中开启路线提示'; const hint = document.createElement('small'); hint.textContent = prefs.routeHints ? '缺少：' + control.title : control.title; control.append(hint); }
        dom.choices.append(control);
      });
    } else if (current.type === 'end') {
      stopModes();
      state.finished = true;
      if (current.ending && ENDING_NAMES[current.ending] && !meta.endings.includes(current.ending)) { meta.endings.push(current.ending); persistMeta(); }
      dom.dialogue.textContent = (current.text ? current.text + '\n\n' : '') + (current.ending ? '结局 ' + current.ending + ' · ' + ENDING_NAMES[current.ending] + ' 已收录。新周目保留已读、插画与结局。' : '本次故事结束。');
      dom.advance.textContent = '本轮结束';
      dom.advance.disabled = true;
      dom.choices.append(button('返回标题', showTitle, 'choice-button'));
      markRead();
    } else {
      if (isInput(current)) {
        stopModes();
        const label = document.createElement('label'); label.className = 'story-input'; label.textContent = '写下你的话（仅保存在本地，不发送给 AI）';
        const input = document.createElement('textarea'); input.maxLength = 2000; input.value = state.inputs[state.nodeId] || ''; input.setAttribute('aria-label', '本地剧情输入');
        input.addEventListener('input', () => { state.inputs[state.nodeId] = input.value; queueAutoSave(); });
        input.addEventListener('change', () => storeSlot('auto', true));
        label.append(input); dom.choices.append(label);
      }
      dom.advance.disabled = false;
      if (skipping && !readIds.has(state.nodeId)) { skipping = false; syncModeButtons(); toast('已到达未读剧情，停止快进。'); }
      typing = chars.length > 0;
      dom.dialogue.dataset.typing = String(typing);
      dom.advance.textContent = typing ? '显示全文 ▸' : '演出中…';
      if (!typing) { markRead(); resumeClock(); }
      else resumeClock();
    }
    if (current.type === 'choice' || current.type === 'end') storeSlot('auto', true);
    else queueAutoSave();
    if (current.checkpoint) {
      writeStorage('checkpoint-' + current.checkpoint, JSON.stringify(saveObject()));
      toast('剧情存档点 ' + current.checkpoint + ' · 已独立自动保存');
    }
  }
  function gotoNode(next) {
    if (!validId(next) || !nodes.has(id(next))) { stopModes(); toast('此处没有可继续的剧情。'); return false; }
    state.nodeId = id(next);
    state.finished = false;
    render(true);
    return true;
  }
  function advance(userInitiated) {
    if (blocked() || current.type === 'choice' || current.type === 'end' || current.saveOptions) return false;
    if (userInitiated) { clearClock(); if (skipping) { skipping = false; syncModeButtons(); } }
    if (typing) { finishTyping(); return true; }
    return gotoNode(current.next);
  }
  function choose(index) {
    if (blocked() || current.type !== 'choice' || !Number.isInteger(index) || index < 0 || index >= current.options.length) return false;
    const option = current.options[index];
    if (!nodes.has(id(option.next)) || !requirement(option.requires)) return false;
    if (option.setFlags && plain(option.setFlags)) Object.entries(option.setFlags).forEach(([key, value]) => { if (typeof value === 'boolean') state.flags[key] = value; });
    CHARACTERS.forEach(name => { state.affection[name] = clamp(state.affection[name] + (Number.isFinite(option.affection && option.affection[name]) ? option.affection[name] : 0), -1000000, 1000000); });
    if (typeof option.route === 'string' && option.route.length <= 80) state.route = option.route;
    else {
      const ranked = CHARACTERS.slice().sort((a, b) => state.affection[b] - state.affection[a]);
      state.route = state.affection[ranked[0]] > state.affection[ranked[1]] ? ranked[0] : null;
    }
    appendHistory('choice', '选择', option.text);
    readIds.add(state.nodeId);
    writeStorage('read', JSON.stringify(Array.from(readIds)));
    return gotoNode(option.next);
  }
  function start() {
    if (!booted || disposed || modalOpen || document.hidden) return false;
    stopModes();
    meta.run = Math.min(100000, meta.run + 1); persistMeta();
    trackPlayTime(); playActive = false; playTick = Date.now();
    state = freshState();
    running = true;
    lastScene = null;
    setHidden(dom.titleScreen, true);
    setHidden(dom.gameplay, false);
    render(true);
    return true;
  }
  function loadSlot(slot) {
    if (!booted || disposed || !validSlot(slot) || document.hidden) return false;
    try {
      const raw = slot === 'auto' ? (window.StorySaveVault?.recover(window.localStorage, PREFIX, decodeSave) || readStorage('auto')) : readStorage(slotKey(slot));
      if (!raw) throw new Error('这个槽位还没有存档。');
      restore(decodeSave(raw));
      toast('存档已读取。');
      return true;
    } catch (error) { toast(error.message); return false; }
  }
  function restore(snapshot) {
    stopModes();
    closeOverlay(false);
    clearClock();
    const progress = snapshot.progress;
    trackPlayTime(); playActive = false; playTick = Date.now();
    state = clone(snapshot); delete state.progress;
    if (progress) {
      meta.endings = [...new Set([...meta.endings, ...progress.endings])];
      meta.cgs = [...new Set([...meta.cgs, ...progress.cgs])];
      meta.chapters = [...new Set([...meta.chapters, ...progress.chapters])];
    }
    meta.run = Math.max(meta.run, state.run, progress?.run || 0);
    persistMeta();
    state.read.forEach(nodeId => readIds.add(nodeId));
    writeStorage('read', JSON.stringify(Array.from(readIds)));
    running = true;
    lastScene = null;
    setHidden(dom.titleScreen, true);
    setHidden(dom.gameplay, false);
    render(false);
  }
  function showTitle() {
    if (!booted || disposed) return;
    if (state && running) storeSlot('auto', true);
    closeOverlay(false);
    clearClock();
    stopModes();
    running = false;
    typing = false;
    window.StoryImageCache?.clear();
    setHidden(dom.gameplay, true);
    setHidden(dom.titleScreen, false);
    updateContinue();
    music.sync();
  }
  function closeOverlay(resume = true) {
    if (!dom) return;
    modalRevision += 1;
    modalOpen = false;
    if (dom.overlay.open && typeof dom.overlay.close === 'function') dom.overlay.close();
    dom.overlay.hidden = true;
    dom.overlay.classList.add('hidden');
    if (overlayFocus?.isConnected) overlayFocus.focus({preventScroll:true});
    if (resume) { resumeClock(); music.sync(); }
  }
  function openOverlay(title, build) {
    if (!modalOpen) overlayFocus = document.activeElement;
    document.body.classList.remove('interface-hidden');
    clearClock();
    modalOpen = true;
    modalRevision += 1;
    skipping = false;
    syncModeButtons();
    music.sync();
    dom.overlayTitle.textContent = title;
    dom.overlayBody.replaceChildren();
    build(dom.overlayBody);
    dom.overlay.hidden = false;
    dom.overlay.classList.remove('hidden');
    if (!dom.overlay.open && typeof dom.overlay.showModal === 'function') {
      try { dom.overlay.showModal(); } catch (_) { dom.overlay.setAttribute('open', ''); }
    } else if (!dom.overlay.open) dom.overlay.setAttribute('open', '');
  }
  function paragraph(parent, content) {
    const p = document.createElement('p'); p.textContent = content; parent.append(p); return p;
  }
  function confirmOverlay(message, yes, no) {
    openOverlay('确认操作', body => {
      paragraph(body, message);
      body.append(button('确认', yes), button('取消', no || (() => closeOverlay())));
    });
  }
  function showHistory() {
    openOverlay('剧情回顾', body => {
      if (!state || !state.history.length) { paragraph(body, '还没有剧情记录。'); return; }
      const list = document.createElement('ol'); list.className = 'history-list';
      state.history.forEach(entry => {
        const item = document.createElement('li');
        item.className = 'history-' + entry.type;
        const speaker = document.createElement('strong'); speaker.textContent = entry.speaker ? entry.speaker + '：' : '';
        const content = document.createElement('span'); content.textContent = entry.text;
        item.append(speaker, content); list.append(item);
      });
      body.append(list);
    });
  }
  function slotSummary(slot) {
    const raw = readStorage(slotKey(slot));
    if (!raw) return '空槽位';
    try {
      const snapshot = decodeSave(raw);
      const value = JSON.parse(raw);
      const node = nodes.get(snapshot.nodeId);
      return new Date(value.savedAt).toLocaleString('zh-CN') + ' · ' + (node.chapterTitle || chapter.title) + ' · 游玩 ' + Math.floor((snapshot.playTimeMs || 0) / 60000) + ' 分钟 · ' + (node.speaker || '旁白') + ' · ' + (node.text || node.type).slice(0, 42);
    } catch (_) { return '损坏或不兼容的存档（可覆盖）'; }
  }
  function showSlots(mode) {
    openOverlay(mode === 'save' ? '保存进度' : '读取进度', body => {
      paragraph(body, '六个手动槽位独立保存；新游戏不会清除它们。自动档保留最多三代轮换备份（至少间隔一分钟）；自动档损坏时继续按钮尝试最新有效备份。请定期导出 JSON，浏览器清理数据会同时删除本地备份。');
      (mode === 'load' ? ['auto','auto-backup-1','auto-backup-2','auto-backup-3',1,2,3,4,5,6] : ['auto',1,2,3,4,5,6]).forEach(slot => {
        const row = document.createElement('section'); row.className = 'save-slot';
        const label = slot === 'auto' ? '自动存档' : typeof slot === 'string' ? '自动备份 ' + slot.slice(-1) : '槽位 ' + slot;
        try {
          const raw = readStorage(slotKey(slot));
          if (raw) {
            const snapshot = decodeSave(raw), savedNode = nodes.get(snapshot.nodeId);
            const preview = document.createElement('img');
            preview.src = ASSETS.cg[savedNode.cg] || ASSETS.backgrounds[savedNode.scene] || ASSETS.backgrounds.morning || '/story/assets/backgrounds/morning.webp';
            preview.alt = '存档对应场景预览（非屏幕截图）'; preview.loading = 'lazy'; preview.className = 'slot-preview'; row.append(preview);
          }
        } catch (_) { /* Corrupt slot retains its overwrite action. */ }
        paragraph(row, label + '：' + slotSummary(slot));
        if (mode === 'load') {
          const load = button('读取' + label, () => loadSlot(slot)); load.disabled = !readStorage(slotKey(slot)); row.append(load);
        } else if (slot !== 'auto') {
          const save = button('保存到' + label, () => {
            const commit = () => { storeSlot(slot, false); showSlots('save'); };
            if (readStorage(slotKey(slot))) confirmOverlay('将覆盖' + label + '的旧存档。确定吗？', commit, () => showSlots('save'));
            else commit();
          });
          save.disabled = !running || !state; row.append(save);
        }
        body.append(row);
      });
      const exportButton = button('导出当前进度 JSON', exportSave); exportButton.disabled = !running || !state;
      body.append(exportButton);
      const upgrade = readStorage('upgrade-snapshot-v1');
      if (upgrade) body.append(button('查看更新前备份（只读）', () => openOverlay('更新前备份', panel => {
        paragraph(panel, '这是本轮精修首次加载前的有效本地存档与设置快照。原快照只读保留；可以验证并读取其中某个进度，不会覆盖手动槽位。浏览器清理数据会一并删除备份。');
        try {
          const saved = JSON.parse(upgrade);
          Object.entries(saved.entries || {}).filter(([key]) => key === 'auto' || /^slot-[1-6]$/.test(key)).forEach(([key, raw]) => {
            try { const snapshot = decodeSave(raw); panel.append(button('读取更新前 ' + (key === 'auto' ? '自动档' : key), () => confirmOverlay('确定读取更新前备份？当前进度将被替换，手动槽位不变。', () => restore(snapshot)))); } catch (_) { /* Invalid backups never become restore controls. */ }
          });
        } catch (_) { paragraph(panel, '备份格式异常，不提供读取按钮，请保留原始文本。'); }
        const area = document.createElement('textarea'); area.readOnly = true; area.rows = 12; area.style.width = '100%'; area.value = upgrade; area.setAttribute('aria-label','更新前备份 JSON'); panel.append(area);
        panel.append(button('选中备份全文', () => { area.focus(); area.select(); }));
      })));
      const label = document.createElement('label'); label.textContent = '导入 JSON 存档（不超过 2MB，验证后读取，不覆盖手动槽位）';
      const input = document.createElement('input'); input.type = 'file'; input.accept = '.json,application/json';
      input.addEventListener('change', async () => {
        const revision = modalRevision;
        const file = input.files && input.files[0];
        if (!file) return;
        if (file.size > MAX_BYTES) { toast('存档不能超过 2MB。'); input.value = ''; return; }
        try {
          const raw = await file.text();
          if (disposed || !modalOpen || revision !== modalRevision) return;
          const snapshot = decodeSave(raw);
          confirmOverlay('存档校验通过。读取后会替换当前进度（不会覆盖手动槽位），是否继续？', () => { restore(snapshot); toast('JSON 存档已导入。'); }, () => showSlots(mode));
        } catch (error) { toast('导入失败：' + error.message); }
      });
      label.append(input); body.append(label);
    });
  }
  function exportSave() {
    if (!state) return;
    const raw = JSON.stringify(saveObject(), null, 2);
    const blob = new Blob([raw], { type: 'application/json' });
    if (blob.size > MAX_BYTES) { toast('导出存档超过 2MB。'); return; }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = 'between-models-chapter1-' + Date.now() + '.json';
    document.body.append(a); a.click(); a.remove();
    // Keep the blob alive until Chromium has opened the download stream.
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    openOverlay('导出存档', body => {
      paragraph(body, '已请求浏览器下载 JSON。若浏览器或 Electron 阻止保存，也可复制下方完整内容到 .json 文件。');
      const area = document.createElement('textarea');
      area.value = raw; area.readOnly = true; area.rows = 12; area.style.width = '100%';
      area.setAttribute('aria-label', '完整 JSON 存档文本'); body.append(area);
      body.append(button('选中全部存档文本', () => { area.focus(); area.select(); }));
    });
  }
  function showSettings() {
    openOverlay('演出设置', body => {
      const range = (caption, key, min, max, step, suffix) => {
        const label = document.createElement('label');
        const value = document.createElement('span');
        const input = document.createElement('input'); input.type = 'range'; input.min = String(min); input.max = String(max); input.step = String(step); input.value = String(prefs[key]);
        const update = () => { value.textContent = caption + '：' + prefs[key] + suffix; };
        input.addEventListener('input', () => { prefs[key] = Number(input.value); update(); persistPrefs(); });
        update(); label.append(value, input); body.append(label);
      };
      const qualityLabel = document.createElement('label'); qualityLabel.textContent = '性能档位：';
      const quality = document.createElement('select'); quality.setAttribute('aria-label','性能档位');
      [['auto','自动（按硬件提示与减少动态偏好选择）'],['standard','标准'],['low','低负载（关闭角色动画与预加载）']].forEach(([value,caption])=>{ const option=document.createElement('option');option.value=value;option.textContent=caption;quality.append(option); });
      quality.value=prefs.quality;quality.addEventListener('change',()=>{prefs.quality=quality.value;persistPrefs();window.StoryImageCache?.clear();});qualityLabel.append(quality);body.append(qualityLabel);
      range('阅读字号','fontSize',16,30,1,' px');
      range('对话框不透明度','dialogueOpacity',0.8,1,0.05,'');
      range('逐字间隔（0 为立即显示）', 'textSpeed', 0, 100, 5, ' ms');
      range('自动阅读基础等待', 'autoDelay', 800, 10000, 200, ' ms');
      range('音乐音量', 'musicVolume', 0, 1, 0.05, '');
      range('环境音量', 'ambientVolume', 0, 1, 0.05, '');
      [['highContrast','高对比阅读'],['readingRhythm', '标点停顿与阅读节奏'], ['routeHints', '显示路线条件提示（含轻微剧透）']].forEach(([key, caption]) => {
        const label = document.createElement('label'), input = document.createElement('input'); input.type = 'checkbox'; input.checked = prefs[key];
        input.addEventListener('change', () => { prefs[key] = input.checked; persistPrefs(); });
        label.append(input, document.createTextNode(caption)); body.append(label);
      });
      paragraph(body, '音乐与雨声/海浪为本地程序合成；角色配音仅播放已生成的本地音频，缺少录音时保留文字演出。声音开关同时控制配音；后台与弹窗暂停，切换台词停止上一句。');
      const motionLabel = document.createElement('label');
      const motion = document.createElement('input'); motion.type = 'checkbox'; motion.checked = prefs.motionOff;
      motion.addEventListener('change', () => { prefs.motionOff = motion.checked; prefs.motionExplicit = true; persistPrefs(); });
      motionLabel.append(motion, document.createTextNode('减少动态效果（关闭逐字与动画）')); body.append(motionLabel);
      paragraph(body, '键位：Space / Enter 补全或继续；H 隐藏/恢复界面；Esc 恢复界面或关闭弹窗。输入框与按钮获得焦点时不会触发剧情快捷键。Tab 可依次访问控件。');
      paragraph(body, '后台标签页与弹窗打开期间暂停演出和音频。自动阅读遇到选项停止；快进仅限已读剧情。声音需点击页面后才能播放。');
    });
  }
  function toggleMode(mode) {
    if (blocked() || current.type === 'choice' || current.type === 'end' || current.saveOptions || isInput(current)) { toast('当前状态不能开启自动或快进。'); return; }
    if (mode === 'auto') { auto = !auto; skipping = false; }
    else {
      if (!readIds.has(state.nodeId)) { toast('只能快进已读剧情。'); return; }
      skipping = !skipping; auto = false;
    }
    syncModeButtons(); syncVoice(); resumeClock();
  }

  // Small, original procedural piano-like ambience; no samples, URLs or external audio.
  const music = (() => {
    let context = null;
    let master = null;
    let audioTimer = null;
    let unlocked = false;
    let step = 0;
    let theme = '';
    const voices = new Set();
    const themes = {
      daily: [60, 64, 67, 72, 67, 64, 62, 67, 71, 74, 71, 67],
      sad: [57, 60, 64, 69, 64, 60, 53, 57, 60, 65, 60, 57],
      quiet: [48, 55, 60, 64, 60, 55, 50, 57, 62, 65, 62, 57]
    };
    function allowed() { return !disposed && unlocked && prefs && prefs.audio && running && !document.hidden && !modalOpen && (!current || current.musicAction !== 'stop'); }
    function silence() {
      clearTimeout(audioTimer); audioTimer = null;
      const end = context ? context.currentTime + 0.18 : 0;
      if (master && context) {
        master.gain.cancelScheduledValues(context.currentTime);
        master.gain.setTargetAtTime(0, context.currentTime, 0.045);
      }
      voices.forEach(voice => { try { voice.stop(end); } catch (_) { /* Already stopped. */ } });
      voices.clear();
      if (context && document.hidden && context.state === 'running') context.suspend().catch(() => {});
    }
    function note(midi, when, volume) {
      const frequency = 440 * Math.pow(2, (midi - 69) / 12);
      [1, 2, 3].forEach((harmonic, index) => {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = 'sine'; oscillator.frequency.value = frequency * harmonic;
        const amplitude = volume / (index * 5 + 1);
        gain.gain.setValueAtTime(0.0001, when);
        gain.gain.exponentialRampToValueAtTime(amplitude, when + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, when + 2.3 / harmonic);
        oscillator.connect(gain); gain.connect(master);
        voices.add(oscillator);
        oscillator.onended = () => { voices.delete(oscillator); oscillator.disconnect(); gain.disconnect(); };
        oscillator.start(when); oscillator.stop(when + 2.5);
      });
    }
    function tick() {
      audioTimer = null;
      if (!allowed() || !context || context.state !== 'running') return;
      const melody = themes[theme] || themes.quiet;
      const t = context.currentTime + 0.025;
      note(melody[step % melody.length], t, 0.07);
      if (step % 4 === 0) note(melody[step % melody.length] - 12, t, 0.035);
      step += 1;
      audioTimer = setTimeout(tick, theme === 'daily' ? 680 : 920);
    }
    function sync() {
      syncVoice();
      trackPlayTime();
      window.StorySoundscape?.sync({ scene: lastScene, running, audio: Boolean(prefs?.audio), hidden: document.hidden, modalOpen, volume: prefs?.ambientVolume || 0 });
      if (!allowed() || !context) { silence(); return; }
      if (master) {
        master.gain.cancelScheduledValues(context.currentTime);
        master.gain.setTargetAtTime(0.34 * prefs.musicVolume, context.currentTime, 0.25);
      }
      const nextTheme = current && themes[current.music] ? current.music : 'quiet';
      if (theme !== nextTheme) { clearTimeout(audioTimer); audioTimer = null; theme = nextTheme; step = 0; }
      // A pending suspend from closing a modal may settle after another sync.
      // Always request resume when playback is allowed, even if a note timer exists.
      context.resume().then(() => { if (allowed() && audioTimer === null) tick(); }).catch(() => {});
    }
    function unlock(event) {
      if (!event || !event.isTrusted || disposed) return;
      unlocked = true;
      window.StorySoundscape?.unlock(event);
      if (!prefs.audio) return;
      if (!context) {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) { toast('当前浏览器不支持 WebAudio，仍可静音游玩。'); return; }
        try { context = new AudioContextClass(); master = context.createGain(); master.gain.value = 0.22; master.connect(context.destination); }
        catch (_) { toast('音频初始化失败，可继续静音游玩。'); return; }
      }
      sync();
    }
    return { sync, unlock, dispose() { silence(); if (context) context.close().catch(() => {}); context = null; } };
  })();

  function validateChapter(raw) {
    if (!plain(raw) || !validId(raw.id) || !Array.isArray(raw.nodes) || !raw.nodes.length || !validId(raw.start)) throw new Error('CHAPTER_ONE 章节数据缺失或格式错误。');
    const copy = clone(raw);
    const map = new Map();
    for (const node of copy.nodes) {
      if (!plain(node) || !validId(node.id) || map.has(id(node.id)) || !['line', 'choice', 'title', 'cg', 'pause', 'end'].includes(node.type) || (node.text !== undefined && !text(node.text, 30000)) || (node.speaker !== undefined && !text(node.speaker, 120))) throw new Error('章节中包含无效或重复的节点。');
      map.set(id(node.id), node);
    }
    if (!map.has(id(copy.start))) throw new Error('章节起点不存在。');
    for (const node of copy.nodes) {
      if (node.type === 'choice') {
        if (!Array.isArray(node.options) || !node.options.length || node.options.length > 20) throw new Error('选项节点缺少选项。');
        for (const option of node.options) {
          if (!plain(option) || !text(option.text, 30000) || !validId(option.next) || !map.has(id(option.next))) throw new Error('选项文字或跳转无效。');
          if (option.affection !== undefined && (!plain(option.affection) || Object.keys(option.affection).some(name => !CHARACTERS.includes(name) || !Number.isFinite(option.affection[name]) || Math.abs(option.affection[name]) > 1000000))) throw new Error('选项好感变量无效。');
        }
      } else if (node.type !== 'end' && (!validId(node.next) || !map.has(id(node.next)))) throw new Error('剧情跳转指向不存在的节点。');
    }
    return { chapter: copy, nodes: map };
  }
  function showCollection() {
    openOverlay('章节 · 插画 · 结局', body => {
      paragraph(body, '第 ' + Math.max(1, meta.run) + ' 周目 · 结局 ' + meta.endings.length + '/7 · 插画演出 ' + meta.cgs.length + '/' + (chapter.metadata?.cgCatalog || []).length);
      paragraph(body, '羁绊条件：全员达到 20。新周目不清除收藏；只继承收藏，不继承本轮好感与条款标记。');
      const starts = chapter.chapterStarts || chapter.metadata?.chapters || [];
      starts.forEach(item => {
        const index = item.index ?? item.chapterIndex;
        const control = button(item.title || item.chapterTitle, () => {
          confirmOverlay('从该章重读会新建本轮状态（好感清零）；建议先保存当前进度。继续？', () => {
            if (document.hidden) return;
            closeOverlay(false); if (start()) gotoNode(item.start);
          });
        });
        control.disabled = !meta.chapters.includes(index); body.append(control);
      });
      Object.entries(ENDING_NAMES).forEach(([key, name]) => paragraph(body, (meta.endings.includes(key) ? '✓ ' : '🔒 ') + key + ' · ' + name));
      if (prefs.routeHints) {
        paragraph(body, '路线提示会显示当前尚缺条件；关闭设置中的路线提示即可隐藏。');
        Object.entries(chapter.metadata?.endingRequirements || {}).forEach(([key, rule]) => paragraph(body, key + '：' + (requirement(rule) ? '当前条件已满足' : requirementLabel(rule))));
      }
      paragraph(body, '插画的制作方式以实际素材为准；合成演出不等于专门绘制的CG原画。');
      (chapter.metadata?.cgCatalog || []).forEach(item => {
        const seen = meta.cgs.includes(item.key);
        const row = document.createElement('section');
        paragraph(row, (seen ? '✓ ' : '🔒 ') + (seen ? item.title : '未解锁插画演出'));
        if (!seen) {
          const source = chapter.nodes.find(n => n.cg === item.key);
          paragraph(row, '线索：' + (source?.chapterTitle || '继续探索故事') + (prefs.routeHints && source?.route ? ' · 路线 ' + source.route : ' · 不同的选择可能开启新的片段'));
        }
        const path = (ASSETS.cg || {})[item.key] || (CGS.includes(item.key) ? '/story/assets/cg/' + item.key + '.webp' : null);
        if (seen && path) { const image = document.createElement('img'); image.src = path; image.loading = 'lazy'; image.alt = item.title; image.style.maxWidth = '100%'; row.append(image); }
        body.append(row);
      });
    });
  }
  function inspect() {
    return clone({ ready: booted, disposed, chapterId: chapter ? chapter.id : null, nodeId: state ? state.nodeId : null, state, meta, running, typing, auto, skipping, modalOpen, hidden: document.hidden, settings: prefs || null, readCount: readIds.size });
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    clearClock(); clearTimeout(toastTimer); clearTimeout(autoSaveTimer); autoSaveTimer = null;
    listeners.splice(0).forEach(remove => remove());
    music.dispose();
    window.StorySoundscape?.dispose();
    window.StoryVoice?.dispose();
    window.StoryImageCache?.clear();
    window.StoryFaces?.dispose();
    if (dom) { closeOverlay(false); dom.root.dataset.disposed = 'true'; }
  }
  function boot() {
    if (booted || disposed) return;
    const get = selector => document.querySelector(selector);
    dom = {
      root: get('#game'), backgrounds: [get('#background-a'), get('#background-b')], actors: Array.from(document.querySelectorAll('#sprites .actor[data-character]')),
      cgLayer: get('#cg-layer'), cgImage: get('#cg-layer img'), chapter: get('#chapter-label'), day: get('#day-label'), scene: get('#scene-label'),
      speaker: get('#speaker'), dialogue: get('#dialogue-text'), advance: get('#advance'), choices: get('#choices'),
      overlay: get('#overlay'), overlayTitle: get('#overlay-title'), overlayBody: get('#overlay-body'), overlayClose: get('#overlay-close'),
      toast: get('#toast'), titleScreen: get('#title-screen'), newGame: get('#new-game'), continueGame: get('#continue-game'), chapterSelect: get('#chapter-select'), gameplay: get('#gameplay'), audio: get('#audio-toggle')
    };
    try {
      if (Object.entries(dom).some(([key, value]) => !['actors', 'backgrounds', 'audio'].includes(key) && !value) || dom.backgrounds.some(value => !value)) throw new Error('播放器 DOM 不完整，请检查约定的元素 ID。');
      const validated = validateChapter(window.FULL_STORY || window.CHAPTER_ONE); chapter = validated.chapter; nodes = validated.nodes;
    } catch (error) {
      console.error('[BetweenModels]', error);
      if (dom.toast) { dom.toast.hidden = false; dom.toast.textContent = error.message; }
      return;
    }
    const savedMeta = parseStored('meta-full');
    if (plain(savedMeta)) meta = {
      endings: Array.isArray(savedMeta.endings) ? [...new Set(savedMeta.endings.filter(e => typeof e === 'string' && Object.hasOwn(ENDING_NAMES, e)))] : [],
      cgs: Array.isArray(savedMeta.cgs) ? [...new Set(savedMeta.cgs.filter(c => typeof c === 'string' && (chapter.metadata?.cgCatalog || []).some(item => item.key === c)))] : [],
      run: Number.isSafeInteger(savedMeta.run) ? clamp(savedMeta.run, 0, 100000) : 0,
      chapters: Array.isArray(savedMeta.chapters) ? [...new Set([0, ...savedMeta.chapters.filter(n => Number.isInteger(n) && n >= 0 && n <= 6)])] : [0]
    };
    const savedPrefs = parseStored('settings');
    prefs = {
      quality: ['auto','standard','low'].includes(savedPrefs?.quality) ? savedPrefs.quality : 'auto',
      fontSize: Number.isFinite(savedPrefs?.fontSize) ? clamp(savedPrefs.fontSize,16,30) : 20,
      dialogueOpacity: Number.isFinite(savedPrefs?.dialogueOpacity) ? clamp(savedPrefs.dialogueOpacity,0.8,1) : 0.94,
      highContrast: savedPrefs?.highContrast === true,
      textSpeed: savedPrefs && Number.isFinite(savedPrefs.textSpeed) ? clamp(savedPrefs.textSpeed, 0, 100) : 30,
      autoDelay: savedPrefs && Number.isFinite(savedPrefs.autoDelay) ? clamp(savedPrefs.autoDelay, 800, 10000) : 2200,
      audio: savedPrefs && typeof savedPrefs.audio === 'boolean' ? savedPrefs.audio : true,
      motionOff: savedPrefs && typeof savedPrefs.motionOff === 'boolean' ? savedPrefs.motionOff : Boolean(reduced && reduced.matches),
      motionExplicit: Boolean(savedPrefs && savedPrefs.motionExplicit),
      readingRhythm: savedPrefs?.readingRhythm !== false,
      routeHints: savedPrefs?.routeHints === true,
      musicVolume: Number.isFinite(savedPrefs?.musicVolume) ? clamp(savedPrefs.musicVolume, 0, 1) : 0.65,
      ambientVolume: Number.isFinite(savedPrefs?.ambientVolume) ? clamp(savedPrefs.ambientVolume, 0, 1) : 0.25
    };
    if (!prefs.motionExplicit && reduced) prefs.motionOff = reduced.matches;
    try { window.StorySaveVault?.protect(window.localStorage, PREFIX, decodeSave); } catch (_) { /* Optional backup never blocks play. */ }
    const storedRead = parseStored('read');
    if (Array.isArray(storedRead)) readIds = new Set(storedRead.filter(n => validId(n) && nodes.has(id(n))).map(id));
    booted = true;
    listen(dom.newGame, 'click', start);
    listen(dom.continueGame, 'click', () => loadSlot('auto'));
    listen(dom.chapterSelect, 'click', showCollection);
    listen(document.getElementById('restore-interface'), 'click', () => document.body.classList.remove('interface-hidden'));
    listen(dom.advance, 'click', () => advance(true));
    // Click only the actual dialogue/speaker area; toolbar, choices and controls never leak into advancement.
    listen(dom.dialogue, 'click', event => { if (!(event.target instanceof Element && event.target.closest('button,a,input,select,textarea'))) advance(true); });
    listen(dom.speaker, 'click', () => advance(true));
    listen(dom.overlayClose, 'click', () => closeOverlay());
    listen(dom.overlay, 'cancel', event => { event.preventDefault(); closeOverlay(); });
    listen(dom.overlay, 'close', () => { if (modalOpen) closeOverlay(); });
    listen(dom.root, 'click', event => {
      const target = event.target instanceof Element ? event.target.closest('[data-command]') : null;
      if (!target || !dom.root.contains(target) || modalOpen) return;
      switch (target.dataset.command) {
        case 'collection': showCollection(); break;
        case 'history': showHistory(); break;
        case 'save': showSlots('save'); break;
        case 'load': showSlots('load'); break;
        case 'auto': toggleMode('auto'); break;
        case 'skip': toggleMode('skip'); break;
        case 'settings': showSettings(); break;
        case 'title': confirmOverlay('返回标题？当前进度会自动保存。', showTitle); break;
        case 'exit': {
          // 嵌在主界面「剧情」页签里时回主界面（见 embed-bridge.js），独立打开时回开始页
          const embed = window.QQAStoryEmbed;
          confirmOverlay(embed ? '退出剧情并返回主界面？当前进度会自动保存。' : '退出播放器并返回开始页？', () => { if (state && running) storeSlot('auto', true); dispose(); if (embed) embed.exit(); else window.location.assign('/start.html'); });
          break;
        }
      }
    });
    listen(document, 'keydown', event => {
      if (event.key === 'Escape' && document.body.classList.contains('interface-hidden')) { document.body.classList.remove('interface-hidden'); event.preventDefault(); return; }
      if ((event.key === 'h' || event.key === 'H') && running && !modalOpen && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey && !(event.target instanceof Element && event.target.closest('input,textarea,select,[contenteditable]'))) { document.body.classList.toggle('interface-hidden'); event.preventDefault(); return; }
      if (event.key === 'Escape' && modalOpen) { event.preventDefault(); closeOverlay(); return; }
      if (event.key !== 'Enter' && event.key !== ' ' && event.code !== 'Space') return;
      if (event.repeat || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || blocked()) return;
      const target = event.target;
      if (target instanceof Element && target.closest('button,input,textarea,select,a,summary,[contenteditable=""],[contenteditable="true"],[role="button"],dialog')) return;
      if (document.querySelector('dialog[open]')) return;
      event.preventDefault(); advance(true);
    });
    // Unlock after the button has entered gameplay, avoiding suspend/resume races on the title screen.
    listen(document, 'click', music.unlock);
    listen(dom.audio, 'click', event => { prefs.audio = !prefs.audio; persistPrefs(); if (prefs.audio) music.unlock(event); });
    listen(document, 'visibilitychange', () => { document.body.classList.toggle('page-hidden', document.hidden); clearClock(); if (document.hidden) { if (state && running) storeSlot('auto', true); skipping = false; syncModeButtons(); } else resumeClock(); music.sync(); });
    if (reduced && reduced.addEventListener) listen(reduced, 'change', event => { if (!prefs.motionExplicit) { prefs.motionOff = event.matches; applyPrefs(); clearClock(); resumeClock(); } });
    listen(window, 'pagehide', event => { if (state && running) storeSlot('auto', true); if (!event.persisted) dispose(); else { clearClock(); music.sync(); } });
    listen(window, 'pageshow', event => { if (event.persisted && !disposed) { resumeClock(); music.sync(); } });
    applyPrefs(); showTitle();
  }
  const api = Object.freeze({ inspect, next: () => booted && !disposed ? advance(true) : false, start, choose, loadSlot, dispose });
  Object.defineProperty(window, 'BetweenModels', { value: api, writable: false, configurable: true });
  if (document.readyState === 'loading') listen(document, 'DOMContentLoaded', boot, { once: true });
  else boot();
})();
