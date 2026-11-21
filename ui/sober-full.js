/* 独醒原版完整系统：React 游戏 + 创作工坊由本地 3218 服务提供。 */
(() => {
  'use strict';
  const root = document.getElementById('squad-game');
  if (!root) return;
  const origin = 'http://127.0.0.1:3218';
  let layer = null;
  let previousFocus = null;
  let currentView = 'home';
  let loadVersion = 0;
  let frameLoadController = null;
  let entrance = null;
  let entranceTimer = null;
  const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
  const entranceDuration = 2700;
  async function loadFrame(view) {
    const current = layer;
    const version = ++loadVersion;
    const body = current?.querySelector('.so-full-body');
    if (!body) return;
    frameLoadController?.abort();
    const controller = new AbortController();
    frameLoadController = controller;
    body.innerHTML = '<p class="so-full-opening" role="status">正在打开完整游戏与创作工坊…</p>';
    let embeddingAllowed = false;
    try {
      const response = await fetch('/', {cache:'no-store', signal:controller.signal});
      const policy = response.headers.get('content-security-policy') || '';
      const frameDirective = policy.split(';').find(part => part.trim().startsWith('frame-src '));
      embeddingAllowed = !frameDirective || frameDirective.split(/\s+/).includes(origin);
    } catch {
      if (controller.signal.aborted) return;
    } finally {
      if (frameLoadController === controller) frameLoadController = null;
    }
    if (layer !== current || version !== loadVersion) return;
    if (!embeddingAllowed) {
      body.innerHTML = `<div class="so-full-ready"><span>SOBER ALONE · FULL SYSTEM</span><h2>完整版已在本机就绪</h2><p>完整游戏与剧本创作工坊已经部署，可以直接进入使用。</p><div><a href="${origin}/" target="_blank" rel="noopener noreferrer">进入完整剧本杀 ↗</a><a href="${origin}/?editor=resume" target="_blank" rel="noopener noreferrer">进入剧本创作工坊 ↗</a></div><small>当前 QQ Agent 进程仍使用旧的嵌入策略。请从托盘正常退出并重新打开 QQ Agent，之后这里会直接显示完整游戏界面。</small></div>`;
      return;
    }
    body.innerHTML = `<iframe class="so-full-frame" title="剧本杀：完整游戏与剧本创作工坊" src="${origin}/${view === 'editor' ? '?editor=resume' : ''}" allow="autoplay; fullscreen" referrerpolicy="no-referrer"></iframe>`;
  }
  function finishEntrance(restoreFocus = true) {
    const current = entrance;
    clearTimeout(entranceTimer);
    entranceTimer = null;
    if (!current) return;
    const focusWasInside = current.contains(document.activeElement);
    entrance = null;
    current.remove();
    layer?.classList.remove('is-entering');
    if (layer) {
      layer.querySelector('.so-full-bar').inert = false;
      layer.querySelector('.so-full-body').inert = false;
      if (restoreFocus && focusWasInside && !layer.hidden) layer.querySelector('[data-full="close"]').focus({ preventScroll:true });
    }
  }
  function startEntrance(view) {
    if (motionPreference.matches) {
      layer.querySelector('[data-full="close"]').focus({ preventScroll:true });
      return;
    }
    entrance = document.createElement('div');
    entrance.className = 'so-entry';
    entrance.setAttribute('role', 'group');
    entrance.setAttribute('aria-label', '剧本杀入场动画');
    entrance.tabIndex = -1;
    const title = view === 'editor' ? '故事工坊' : '剧本杀';
    entrance.innerHTML = `<div class="so-entry-scene" aria-hidden="true"></div>
      <div class="so-entry-curtain so-entry-curtain-left" aria-hidden="true"></div>
      <div class="so-entry-curtain so-entry-curtain-right" aria-hidden="true"></div>
      <div class="so-entry-light" aria-hidden="true"></div>
      <div class="so-entry-dust" aria-hidden="true">${'<i></i>'.repeat(12)}</div>
      <div class="so-entry-copy"><p class="so-entry-kicker">${view === 'editor' ? 'EVERY STORY STARTS WITH YOU' : 'THE STORY BEGINS'}</p>
        <h2 class="so-entry-title" aria-label="${title}">${Array.from(title).map(letter => `<span aria-hidden="true">${letter}</span>`).join('')}</h2>
        <div class="so-entry-rule" aria-hidden="true"><i></i></div>
        <p class="so-entry-line">${view === 'editor' ? '一纸悬念，等你落笔。' : '灯暗了，故事开始了。'}</p>
        <span class="so-entry-seal" aria-hidden="true">入戏</span></div>
      <footer class="so-entry-footer"><p role="status">${view === 'editor' ? '正在铺开你的故事' : '灯光就位 · 准备入场'}</p>
        <div><button type="button" data-entry="cancel">← 返回游戏厅</button><button type="button" data-entry="skip">跳过动画 <kbd>Esc</kbd></button></div></footer>`;
    entrance.addEventListener('click', e => {
      const action = e.target.closest('[data-entry]')?.dataset.entry;
      if (action === 'skip') finishEntrance();
      else if (action === 'cancel') close();
    });
    layer.querySelector('.so-full-bar').inert = true;
    layer.querySelector('.so-full-body').inert = true;
    layer.classList.add('is-entering');
    layer.append(entrance);
    entrance.focus({ preventScroll:true });
    const current = entrance;
    entranceTimer = setTimeout(() => { if (entrance === current) finishEntrance(); }, entranceDuration);
  }
  const heroHtml = () => `<section class="so-lobby-card so-full-card" aria-label="剧本杀完整版">
    <img class="so-lobby-image" src="/sober/theatre.webp" alt="" loading="lazy">
    <div class="so-lobby-copy"><span class="so-overline"><i></i> SOBER ALONE · FULL EDITION</span>
      <h2><strong class="so-title-art">剧本杀</strong><i class="so-title-seal" aria-hidden="true">入戏</i><span>进入故事，也亲手写下故事。</span></h2>
      <p>完整剧本库、独立 AI 角色、实时讨论、线索演出与投票复盘。创作工坊从一个念头开始，生成、评审并保存你自己的案件。</p>
      <div class="so-lobby-bottom"><button type="button" class="so-launch" data-act="sober-full-open">进入完整版 <span aria-hidden="true">→</span></button>
      <button type="button" class="so-full-workshop" data-act="sober-full-editor">剧本创作工坊 ↗</button></div>
    </div><div class="so-lobby-stamp"><span>GAME + CREATIVE WORKSHOP</span><b>完整游戏与创作系统</b><small>本地存档 · 流式发言 · 工作流检查点</small></div></section>`;
  function open(view = 'home') {
    if (entrance) return;
    if (layer && !layer.hidden) {
      if (view === 'editor' && currentView !== view) { currentView = view; loadFrame(view); }
      return;
    }
    previousFocus = document.activeElement;
    const previousView = currentView;
    currentView = view;
    if (layer) {
      if ((view === 'editor' && previousView !== view) || !layer.querySelector('.so-full-frame,.so-full-ready')) loadFrame(view);
      layer.hidden = false; root.classList.add('so-full-on');
      root.scrollIntoView({ block:'start', behavior:'auto' });
      startEntrance(view);
      return;
    }
    layer = document.createElement('section');
    layer.className = 'so-full-layer';
    layer.setAttribute('aria-label', '剧本杀完整系统');
    layer.innerHTML = `<header class="so-full-bar"><button type="button" data-full="close">← 游戏厅</button>
      <div class="so-full-brand"><b>剧本杀</b><span>完整版</span></div>
      <p>游戏 · 剧本创作工坊 · 本地存档</p>
      <nav aria-label="独醒窗口工具"><button type="button" data-full="legacy">旧版对局</button><a href="${origin}/" target="_blank" rel="noopener noreferrer">独立窗口 ↗</a><button type="button" data-full="reload" title="重新加载完整系统">↻ 重载</button></nav></header>
      <div class="so-full-body"></div>`;
    layer.addEventListener('click', e => {
      const action = e.target.closest('[data-full]')?.dataset.full;
      if (action === 'close') close();
      else if (action === 'reload') { const frame = layer.querySelector('iframe'); if (frame) frame.src = frame.src; else loadFrame(currentView); }
      else if (action === 'legacy') { close(); window.SoberGame?.open(); }
    });
    root.append(layer);
    loadFrame(view);
    root.classList.add('so-full-on');
    root.scrollIntoView({ block:'start', behavior:'auto' });
    startEntrance(view);
  }
  function close(restoreFocus = true) {
    finishEntrance(false);
    ++loadVersion;
    frameLoadController?.abort();
    frameLoadController = null;
    if (!layer || layer.hidden) return;
    layer.hidden = true;
    root.classList.remove('so-full-on');
    document.dispatchEvent(new CustomEvent('sober-full-close'));
    if (restoreFocus) {
      const target = previousFocus?.isConnected ? previousFocus : root.querySelector('[data-act="sober-full-open"]');
      target?.focus?.({ preventScroll:true });
    }
  }
  root.addEventListener('keydown', e => {
    if (e.key === 'Escape' && entrance) { e.preventDefault(); e.stopPropagation(); finishEntrance(); }
  });
  motionPreference.addEventListener('change', e => { if (e.matches) finishEntrance(); });
  document.addEventListener('workspace-tabchange', e => { if (e.detail !== 'games' && entrance) close(false); });
  window.addEventListener('pagehide', () => finishEntrance(false));
  window.SoberFullGame = Object.freeze({ open, close, heroHtml, get playing() { return !!layer && !layer.hidden; } });
})();
