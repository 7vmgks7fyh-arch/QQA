/* Built-in, offline Shellcore player. Loaded before the games lobby. */
(() => {
  'use strict';
  const root = document.getElementById('squad-game');
  if (!root) return;
  let layer = null, frame = null, active = false;
  let frameLoaded = false, previousFocus = null;
  let entrance = null, entranceTimer = null;
  const entranceDuration = 2600;
  const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
  function gameVisible() {
    return !document.hidden && !!root.closest('.view')?.classList.contains('active');
  }
  function pause() {
    if (frame?.contentWindow) frame.contentWindow.postMessage({ type: 'shellcore:pause' }, location.origin);
  }
  function focusPlayer() {
    if (!active || !gameVisible()) return;
    if (frameLoaded) frame?.focus();
    else layer?.querySelector('.sc-back').focus({ preventScroll: true });
  }
  function finishEntrance(restoreFocus = true) {
    clearTimeout(entranceTimer);
    entranceTimer = null;
    const current = entrance;
    if (!current) return;
    const focusWasInside = current.contains(document.activeElement);
    entrance = null;
    current.remove();
    if (layer) {
      layer.classList.remove('sc-is-entering');
      layer.querySelector('.sc-bar').inert = false;
      layer.querySelector('.sc-viewport').inert = false;
    }
    if (!gameVisible()) pause();
    else if (restoreFocus && focusWasInside) focusPlayer();
  }
  function startEntrance() {
    if (motionPreference.matches) { focusPlayer(); return; }
    entrance = document.createElement('div');
    entrance.className = 'sc-entry';
    entrance.setAttribute('role', 'group');
    entrance.setAttribute('aria-label', 'AI协议启动动画');
    entrance.tabIndex = -1;
    entrance.innerHTML = `<div class="sc-entry-grid" aria-hidden="true"></div>
      <div class="sc-entry-shutter sc-entry-shutter-top" aria-hidden="true"></div><div class="sc-entry-shutter sc-entry-shutter-bottom" aria-hidden="true"></div>
      <div class="sc-entry-core" aria-hidden="true"><i></i><i></i><i></i><b></b></div>
      <div class="sc-entry-scan" aria-hidden="true"></div>
      <div class="sc-entry-corner sc-entry-corner-tl" aria-hidden="true"></div><div class="sc-entry-corner sc-entry-corner-br" aria-hidden="true"></div>
      <div class="sc-entry-copy"><p class="sc-entry-kicker">LOCAL SIMULATION / 04 PILOTS</p>
        <h2 class="sc-entry-title" aria-label="AI协议"><span class="sc-entry-ai" aria-hidden="true">AI</span><span class="sc-entry-cn" aria-hidden="true">协议</span></h2>
        <p class="sc-entry-en">AI PROTOCOL</p><div class="sc-entry-rail" aria-hidden="true"><i></i></div>
        <p class="sc-entry-line">唤醒核心，接入试炼。</p>
        <div class="sc-entry-tags"><span>WASD / 移动</span><span>SPACE / 翻滚</span><span>Q / 技能</span></div></div>
      <footer class="sc-entry-footer"><p class="sc-entry-status" role="status">${frameLoaded ? '试炼界面就绪，准备接入' : '正在连接试炼界面'}</p>
        <div><button type="button" data-sc-entry="cancel">← 返回游戏厅</button><button type="button" data-sc-entry="skip">跳过动画 <kbd>Esc</kbd></button></div></footer>`;
    entrance.addEventListener('click', e => {
      const action = e.target.closest('[data-sc-entry]')?.dataset.scEntry;
      if (action === 'skip') finishEntrance();
      else if (action === 'cancel') close();
    });
    layer.querySelector('.sc-bar').inert = true;
    layer.querySelector('.sc-viewport').inert = true;
    layer.classList.add('sc-is-entering');
    layer.append(entrance);
    entrance.focus({ preventScroll: true });
    const current = entrance;
    entranceTimer = setTimeout(() => { if (entrance === current) finishEntrance(); }, entranceDuration);
  }
  function close(restoreFocus = true) {
    finishEntrance(false);
    if (!active) return;
    pause();
    if (document.fullscreenElement && layer.contains(document.fullscreenElement)) document.exitFullscreen().catch(() => {});
    active = false; frameLoaded = false;
    frame?.remove(); frame = null;
    layer.remove(); layer = null;
    root.classList.remove('sc-on');
    document.dispatchEvent(new CustomEvent('shellcore-close'));
    if (restoreFocus) {
      const target = previousFocus?.isConnected ? previousFocus : root.querySelector('[data-act="shellcore-open"]');
      target?.focus?.({ preventScroll: true });
    }
  }
  function open() {
    if (active) { if (!entrance) focusPlayer(); return; }
    previousFocus = document.activeElement;
    frameLoaded = false;
    layer = document.createElement('section');
    layer.className = 'sc-layer';
    layer.setAttribute('aria-label', 'AI协议游戏');
    layer.innerHTML = '<header class="sc-bar"><button type="button" class="sc-back" title="退出当前试炼，返回游戏厅">← 游戏厅</button><div><b>AI协议</b><small>AI PROTOCOL · 射击生存</small></div><span>WASD 移动 / 左键射击 / 空格翻滚 / Q 技能 / Tab 构筑</span></header><div class="sc-viewport"><p class="sc-loading" role="status">正在载入试炼…</p></div>';
    layer.querySelector('.sc-back').addEventListener('click', close);
    frame = document.createElement('iframe');
    frame.title = 'AI协议：电脑键鼠射击生存游戏';
    frame.allow = 'fullscreen';
    frame.setAttribute('allowfullscreen', '');
    frame.src = '/shellcore/index.html?embedded=1&v=20261031-px3';
    const launchedFrame = frame, launchedLayer = layer;
    frame.addEventListener('load', () => {
      if (frame !== launchedFrame || !active) return;
      launchedLayer.querySelector('.sc-loading')?.remove();
      frameLoaded = true;
      if (entrance) entrance.querySelector('.sc-entry-status').textContent = '试炼界面就绪，准备接入';
      if (!gameVisible()) pause();
      else if (!entrance && launchedLayer.contains(document.activeElement)) launchedFrame.focus();
    }, { once: true });
    layer.querySelector('.sc-viewport').append(frame);
    root.append(layer); root.classList.add('sc-on'); active = true;
    root.scrollIntoView({ block: 'start', behavior: 'auto' });
    startEntrance();
  }
  root.addEventListener('keydown', e => {
    if (e.key === 'Escape' && entrance) { e.preventDefault(); e.stopPropagation(); finishEntrance(); }
  });
  motionPreference.addEventListener('change', e => { if (e.matches) finishEntrance(); });
  document.addEventListener('workspace-tabchange', e => {
    if (active && e.detail !== 'games') { if (entrance) close(false); else pause(); }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { if (entrance) close(false); else pause(); } });
  window.addEventListener('pagehide', () => { if (entrance) close(false); else pause(); });
  window.ShellcoreGame = Object.freeze({ open, close, get playing() { return active; } });
})();
