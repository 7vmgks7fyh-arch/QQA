/* 熵核回廊 · lobby adapter. Combat and progress stay entirely local. */
(() => {
  'use strict';
  const root = document.getElementById('squad-game');
  if (!root) return;
  const HISTORY_KEY = 'qq-chaos-history-v1';
  let layer = null, frame = null, active = false, previousFocus = null;
  let readyTimer = null;
  function armReadyTimer() {
    clearTimeout(readyTimer);
    readyTimer = setTimeout(() => {
      if (!active) return;
      const loading = layer?.querySelector('.cx-host-loading');
      if (!loading) return;
      loading.querySelector('p').textContent = '游戏未能启动。请重新载入；若仍失败，请重启 QQ Agent。';
      loading.querySelector('button').hidden = false;
    }, 12000);
  }
  function history() {
    try {
      const rows = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
      return Array.isArray(rows) ? rows.filter(r => r && typeof r.id === 'string' && Number.isFinite(r.at) && typeof r.name === 'string').slice(0, 40) : [];
    } catch { return []; }
  }
  function pause() { frame?.contentWindow?.postMessage({ type: 'chaos:pause' }, location.origin); }
  function close() {
    if (!active) return;
    clearTimeout(readyTimer); readyTimer = null;
    pause();
    // Same-origin settlement completes synchronously before removing the frame.
    try { frame?.contentWindow?.dispatchEvent(new Event('pagehide')); } catch { /* browser will deliver the real pagehide */ }
    if (document.fullscreenElement && layer.contains(document.fullscreenElement)) document.exitFullscreen().catch(() => {});
    active = false; frame?.remove(); frame = null; layer.remove(); layer = null;
    root.classList.remove('cx-on'); document.dispatchEvent(new CustomEvent('chaos-close'));
    const target = previousFocus?.isConnected ? previousFocus : root.querySelector('[data-act="chaos-open"]'); target?.focus?.({ preventScroll: true });
  }
  function open() {
    if (active) { frame?.focus(); return; }
    previousFocus = document.activeElement;
    layer = document.createElement('section'); layer.className = 'cx-layer'; layer.setAttribute('aria-label', '熵核回廊游戏');
    layer.innerHTML = '<header class="cx-host-bar"><button type="button" class="cx-host-back">← 游戏厅</button><div><b>熵核回廊</b><small>ENTROPY CORRIDOR · 横版动作肉鸽</small></div><span>空格 跳跃 / J 连击 / K 闪避 / L 技能 / I 终结 / Esc 暂停</span></header><div class="cx-host-viewport"><div class="cx-host-loading" role="status"><p>正在接入回廊…</p><button type="button" hidden>重新载入</button></div></div>';
    layer.querySelector('.cx-host-back').addEventListener('click', close);
    frame = document.createElement('iframe'); frame.title = '熵核回廊：横版动作肉鸽'; frame.allow = 'fullscreen'; frame.setAttribute('allowfullscreen', '');
    frame.src = '/chaos/index.html?embedded=1&v=20261101-bb4';
    layer.querySelector('.cx-host-loading button').addEventListener('click', () => {
      if (!active) return;
      const loading = layer.querySelector('.cx-host-loading');
      loading.querySelector('p').textContent = '正在重新接入回廊…';
      loading.querySelector('button').hidden = true;
      frame.src = '/chaos/index.html?embedded=1&v=20261101-bb4&reload=' + Date.now();
      armReadyTimer();
    });
    layer.querySelector('.cx-host-viewport').append(frame); root.append(layer); root.classList.add('cx-on'); active = true;
    root.scrollIntoView({ block: 'start', behavior: 'auto' });
    armReadyTimer();
  }
  function heroHtml() {
    return '<section class="sg3-hero cx-hero"><div class="sg3-hero-text"><small>单人 · 横版动作肉鸽 · 本地战斗</small><h2>熵核回廊</h2><p>高清角色、四段连击与浮空追击。以闪避、空中和连段技能派生，构筑你的破局之刃。</p><button type="button" class="sg3-go" data-act="chaos-open">进入回廊 <span aria-hidden="true">↗</span></button></div><div class="cx-hero-art" aria-hidden="true"><i class="cx-art-moon"></i><i class="cx-art-tower"></i><i class="cx-art-blade"></i><span>BREAK THE LOOP<small>4 CHARACTERS / 3 BOSSES / 18 BLESSINGS</small></span></div></section>';
  }
  window.addEventListener('message', event => {
    if (!active || event.origin !== location.origin || event.source !== frame?.contentWindow) return;
    if (event.data?.type === 'chaos:ready') {
      clearTimeout(readyTimer); readyTimer = null;
      layer.querySelector('.cx-host-loading')?.remove();
      if (document.hidden || !root.closest('.view')?.classList.contains('active')) pause(); else frame.focus();
    }
    else if (event.data?.type === 'chaos:close') close();
    else if (event.data?.type === 'chaos:history') document.dispatchEvent(new CustomEvent('chaos-history'));
  });
  document.addEventListener('workspace-tabchange', event => { if (active && event.detail !== 'games') pause(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  window.addEventListener('pagehide', pause);
  window.ChaosGame = Object.freeze({ open, close, history, heroHtml, get playing() { return active; } });
})();
