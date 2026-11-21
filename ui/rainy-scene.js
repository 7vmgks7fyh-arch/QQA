/* 雨夜房间 · 主界面场景
   ------------------------------------------------------------------
   · 两段小视频做底：床（15s）/ 书桌（20s），各自原生循环，切换靠交叉淡入
     —— 不用 seek，所以不受静态服务是否支持 Range 影响
   · 雨幕 canvas 只画在两扇玻璃里（双窗格多边形遮罩），不会漏进屋里
   · 状态：发呆 / 看手机 / 玩电脑；来消息自动看手机，说「玩电脑」会去书桌
   ------------------------------------------------------------------ */
'use strict';
(() => {
  const layer = document.getElementById('rainy-layer');
  if (!layer) return;

  const frame = document.getElementById('rainy-frame');
  const bgEl = document.getElementById('rainy-bg');
  const canvas = document.getElementById('rainy-rain');
  const ctx = canvas.getContext('2d');
  const glowLamp = document.getElementById('rainy-lamp');
  const glowPhone = document.getElementById('rainy-phone');
  const glowFace = document.getElementById('rainy-face');
  const flashEl = document.getElementById('rainy-flash');
  const switcher = document.getElementById('rainy-switch');
  const replyEl = document.getElementById('rainy-reply');
  const hintEl = document.getElementById('rainy-hint');
  const sceneBtn = document.getElementById('workspace-scene-toggle');
  const vids = {
    bed: document.getElementById('rainy-video-bed'),
    bed2: document.getElementById('rainy-video-bed2'),
    desk: document.getElementById('rainy-video-desk'),
    todesk: document.getElementById('rainy-video-todesk'),
    tobed: document.getElementById('rainy-video-tobed')
  };
  // 过渡片段（放一次就切到目标循环）
  const TRANSIT_HINT = { todesk: '她起身，走向书桌…', tobed: '她离开书桌，回到床上…' };

  const SCENE_KEY = 'qqa-lobby-scene';

  // 每段都是原片里她「不太动」的片段，原生 loop 就能接上
  const STATES = {
    idle: {
      clip: 'bed', bg: '/rainy-room/stills/bed-dark.jpg', lamp: .10, phone: .18, face: .0,
      cam: [.300, .550, .395, .520, 1.20],
      hint: '她窝在床上发呆'
    },
    phone: {
      clip: 'bed', bg: '/rainy-room/stills/bed-dark.jpg', lamp: .08, phone: 1.0, face: .55,
      cam: [.310, .525, .425, .505, 1.32],
      hint: '来消息了，先看眼手机'
    },
    desk: {
      clip: 'desk', bg: '/rainy-room/stills/desk.jpg', lamp: .72, phone: .26, face: .12,
      cam: [.560, .335, .470, .455, 1.34],
      hint: '在书桌前忙一会儿'
    }
  };

  let active = false;
  let state = 'idle';
  let transiting = null;        // 正在播放的过渡片段
  let bedClip = 'bed';          // 从书桌回来之后，床上的灯是亮着的（bed2）
  let autoTimer = null;
  let raf = null, lastFrame = 0;
  let flash = 0, nextStrike = 0;

  /* ---------------- 画幅 ---------------- */
  function fit() {
    if (!active) return;
    const vw = layer.clientWidth || window.innerWidth;
    const vh = layer.clientHeight || window.innerHeight;
    // contain：整幅画面完整显示，四周留白交给模糊底图
    const s = Math.min(vw / 1888, vh / 1078);
    const fw = Math.round(1888 * s), fh = Math.round(1078 * s);
    frame.style.width = fw + 'px';
    frame.style.height = fh + 'px';
    frame.style.left = Math.round((vw - fw) / 2) + 'px';
    frame.style.top = Math.round((vh - fh) / 2) + 'px';
    sizeCanvas(fw, fh);
  }

  function applyBackdrop(key) {
    const cfg = STATES[key] || STATES.idle;
    if (bgEl && cfg.bg) bgEl.style.backgroundImage = 'url(' + cfg.bg + ')';
  }

  /* ---------------- 雨幕 ---------------- */
  let W = 0, H = 0, DPR = 1, off = null, octx = null, maskCv = null;
  // 两扇玻璃（归一化坐标，按原片 1888×1078 量的）
  const PANES = [
    [[.124, .006], [.198, .006], [.198, .318], [.130, .326]],
    [[.206, .006], [.446, .006], [.446, .308], [.206, .316]]
  ];
  let drops = [];

  function sizeCanvas(fw, fh) {
    DPR = Math.min(window.devicePixelRatio || 1, 1.5);
    W = Math.max(2, Math.round(fw * DPR));
    H = Math.max(2, Math.round(fh * DPR));
    canvas.width = W; canvas.height = H;
    if (!off) { off = document.createElement('canvas'); octx = off.getContext('2d'); }
    off.width = W; off.height = H;
    buildMask();
    seedDrops();
  }

  // 羽化遮罩只生成一次，之后每帧 destination-in 复用
  function buildMask() {
    maskCv = document.createElement('canvas');
    maskCv.width = W; maskCv.height = H;
    const m = maskCv.getContext('2d');
    m.filter = 'blur(' + Math.round(3 * DPR) + 'px)';
    m.fillStyle = '#fff';
    PANES.forEach(pts => {
      m.beginPath();
      m.moveTo(pts[0][0] * W, pts[0][1] * H);
      for (let i = 1; i < pts.length; i++) m.lineTo(pts[i][0] * W, pts[i][1] * H);
      m.closePath(); m.fill();
    });
    m.filter = 'none';
  }

  function newDrop(init) {
    const q = PANES[Math.random() < .32 ? 0 : 1];
    const x0 = q[0][0] * W, x1 = q[1][0] * W;
    const y0 = q[0][1] * H, y1 = q[2][1] * H;
    return {
      x: x0 + Math.random() * (x1 - x0),
      y: init ? y0 + Math.random() * (y1 - y0) : y0 - Math.random() * 90,
      len: (7 + Math.random() * 15) * DPR,
      sp: (360 + Math.random() * 700) * DPR,
      a: .05 + Math.random() * .16,
      w: (.55 + Math.random() * .7) * DPR
    };
  }
  function seedDrops() {
    drops = [];
    const n = Math.round(Math.min(620, W * H / 2600));
    for (let i = 0; i < n; i++) drops.push(newDrop(true));
  }

  function drawRain(dt) {
    if (!octx || !maskCv) return;
    octx.clearRect(0, 0, W, H);
    octx.lineCap = 'round';
    const slant = .17;
    for (let i = 0; i < drops.length; i++) {
      const d = drops[i];
      d.y += d.sp * dt;
      d.x += d.sp * dt * slant;
      if (d.y > H * .36 || d.x > W * .5) { Object.assign(d, newDrop(false)); continue; }
      octx.beginPath();
      octx.strokeStyle = 'rgba(198,226,255,' + d.a + ')';
      octx.lineWidth = d.w;
      octx.moveTo(d.x, d.y);
      octx.lineTo(d.x - d.len * slant, d.y - d.len);
      octx.stroke();
    }
    octx.globalCompositeOperation = 'destination-in';
    octx.drawImage(maskCv, 0, 0);
    octx.globalCompositeOperation = 'source-over';

    ctx.clearRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = .8;
    ctx.drawImage(off, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  /* ---------------- 片段切换 ---------------- */
  function resolveClip(name) { return name === 'bed' ? bedClip : name; }

  // 只切显隐：淡入目标，其余淡出后再暂停
  function showOnly(name) {
    Object.keys(vids).forEach(key => {
      const v = vids[key];
      if (!v) return;
      if (key === name) { v.classList.add('on'); return; }
      v.classList.remove('on');
      setTimeout(() => { if (!v.classList.contains('on')) v.pause(); }, 820);
    });
  }

  function setClip(name) {
    transiting = null;
    const key = resolveClip(name);
    showOnly(key);
    const v = vids[key];
    if (v) v.play().catch(() => {});
  }

  // 放一遍过渡片段（起身→走过去→坐下），放完再切目标循环
  function playTransition(name, finalName) {
    const v = vids[name];
    if (!v || v.readyState < 2) { setClip(finalName); return; }
    transiting = name;
    showOnly(name);
    try { v.currentTime = 0; } catch (e) { /* 还没就绪 */ }
    if (hintEl) hintEl.textContent = TRANSIT_HINT[name] || '';
    const done = () => {
      if (transiting !== name || !active) return;
      v.removeEventListener('ended', done);
      clearTimeout(timer);
      transiting = null;
      if (name === 'tobed') bedClip = 'bed2';   // 回来以后灯是亮的
      setClip(finalName);
      applyLight(STATES[state]);
      if (hintEl) hintEl.textContent = STATES[state].hint;
    };
    const timer = setTimeout(done, ((v.duration || 9) + 0.8) * 1000);
    v.addEventListener('ended', done, { once: true });
    v.play().catch(() => { transiting = null; setClip(finalName); });
  }

  /* ---------------- 状态 ---------------- */
  function setState(key, opts) {
    opts = opts || {};
    if (!STATES[key] || !active) return;
    const cfg = STATES[key];
    const changed = key !== state;
    const prev = state;
    state = key;

    if (changed) {
      const fromDesk = resolveClip(STATES[prev].clip) === 'desk';
      const toDesk = cfg.clip === 'desk';
      if (fromDesk !== toDesk) {
        // 换地方：走一段真实动画（起身 → 走过去 → 坐下），而不是硬切
        playTransition(toDesk ? 'todesk' : 'tobed', cfg.clip);
      } else {
        setClip(cfg.clip);
      }
      applyBackdrop(key);
    }
    if (!transiting) applyLight(cfg);   // 过渡中先保持原灯光，到位后再变
    syncButtons();
    if (hintEl && !transiting) hintEl.textContent = cfg.hint;
    // 只有「在书桌前忙」值得记住；看手机是消息触发的临时状态，不该留到下次
    try { localStorage.setItem('qqa-rainy-state', key === 'desk' ? 'desk' : 'idle'); } catch (e) { /* 可选 */ }
    document.dispatchEvent(new CustomEvent('rainy-statechange', { detail: { state: key } }));
  }

  function applyLight(cfg) {
    glowLamp.dataset.target = String(cfg.lamp);
    glowPhone.dataset.target = String(cfg.phone);
    glowFace.dataset.target = String(cfg.face);
    glowLamp.style.opacity = String(cfg.lamp);
    glowPhone.style.opacity = String(cfg.phone);
    glowFace.style.opacity = String(cfg.face);
  }

  function syncButtons() {
    if (!switcher) return;
    switcher.querySelectorAll('[data-rainy-state]').forEach(b => {
      b.setAttribute('aria-pressed', String(b.dataset.rainyState === state));
    });
  }

  /* ---------------- 自动反应 ---------------- */
  function autoPhone() {
    if (!active || transiting) return;
    if (state === 'desk') {                    // 在忙就不打断，但给个反馈
      flashHint('她抬头看了眼屏幕，继续忙');
      return;
    }
    setState('phone');
    clearTimeout(autoTimer);
    autoTimer = setTimeout(() => {
      if (active && state === 'phone') setState('idle');
    }, 16000);
  }

  // 她的回复写进对话框里（这个场景不显示浮动气泡）
  function showReply(text) {
    if (!replyEl || !text) return;
    const span = replyEl.querySelector('span');
    if (span) span.textContent = text;
    replyEl.hidden = false;
    replyEl.scrollTop = 0;
  }
  document.addEventListener('workspace-chat-reply', e => {
    if (active && e.detail) showReply(e.detail.text);
  });

  document.addEventListener('workspace-chat-reply', autoPhone);
  document.addEventListener('workspace-chat-done', autoPhone);

  // 捕获阶段读输入框，避免被聊天脚本清空后再读到空串
  document.addEventListener('submit', e => {
    const form = e.target;
    if (!form || form.id !== 'companion-form') return;
    const box = document.getElementById('companion-input');
    const text = ((box && box.value) || '').trim();
    if (!text) return;
    if (/电脑|代码|编程|debug|工作|加班|写作业|学习|上课|开会|文档/i.test(text)) {
      setState('desk', { manual: true });
      flashHint('她走到书桌前坐下');
    } else if (/睡|晚安|休息|躺|困|累|歇/.test(text)) {
      setState('idle', { manual: true });
      flashHint('她缩回被窝里');
    } else {
      autoPhone();
    }
  }, true);

  function flashHint(text) {
    if (!hintEl) return;
    hintEl.textContent = text;
    setTimeout(() => { if (hintEl) hintEl.textContent = STATES[state].hint; }, 2600);
  }

  /* ---------------- 激活 / 关闭 ---------------- */
  function activate() {
    if (active) return;
    active = true;
    document.body.classList.add('scene-rainy');
    layer.removeAttribute('hidden');
    if (sceneBtn) sceneBtn.classList.add('scene-rainy-on');

    // 默认发呆：只有上次她确实在书桌前忙，才恢复成玩电脑
    let saved = 'idle';
    try { saved = localStorage.getItem('qqa-rainy-state') || 'idle'; } catch (e) { /* 可选 */ }
    state = saved === 'desk' ? 'desk' : 'idle';

    fit();
    applyLight(STATES[state]);
    syncButtons();
    if (hintEl) hintEl.textContent = STATES[state].hint;
    setClip(STATES[state].clip);
    applyBackdrop(state);
    nextStrike = performance.now() + 18000 + Math.random() * 15000;
    startLoop();
  }

  function deactivate() {
    if (!active) return;
    active = false;
    document.body.classList.remove('scene-rainy');
    if (sceneBtn) sceneBtn.classList.remove('scene-rainy-on');
    transiting = null;
    Object.keys(vids).forEach(k => { if (vids[k]) vids[k].pause(); });
    if (replyEl) { replyEl.hidden = true; const sp = replyEl.querySelector('span'); if (sp) sp.textContent = ''; }
    clearTimeout(autoTimer);
    stopLoop();
  }

  function startLoop() {
    if (raf) return;
    lastFrame = 0;
    const tick = t => {
      raf = requestAnimationFrame(tick);
      if (!active || document.hidden) return;
      if (t - lastFrame < 33) return;             // ~30fps
      const dt = Math.min(.05, (t - lastFrame) / 1000) || .016;
      lastFrame = t;
      drawRain(dt);
      const k = 1 + Math.sin(t / 1500) * .05;
      const lamp = +(glowLamp.dataset.target || 0);
      const phone = +(glowPhone.dataset.target || 0);
      const face = +(glowFace.dataset.target || 0);
      glowLamp.style.opacity = (lamp * k).toFixed(3);
      glowPhone.style.opacity = (phone * (1 + Math.sin(t / 2100) * .06)).toFixed(3);
      glowFace.style.opacity = (face * (1 + Math.sin(t / 2100) * .08)).toFixed(3);
      if (flash > .002) {
        flash *= Math.pow(.02, dt);
        flashEl.style.opacity = flash.toFixed(3);
      } else if (t > nextStrike) {
        flash = .5;
        nextStrike = t + 22000 + Math.random() * 26000;
        setTimeout(() => { flash = Math.max(flash, .3); }, 150);
      }
    };
    raf = requestAnimationFrame(tick);
  }
  function stopLoop() {
    if (raf) cancelAnimationFrame(raf);
    raf = null;
  }

  /* ---------------- 交互 ---------------- */
  if (switcher) {
    switcher.addEventListener('click', e => {
      const btn = e.target.closest('[data-rainy-state]');
      if (!btn) return;
      const key = btn.dataset.rainyState;
      if (key === state) return;
      setState(key, { manual: true });
      clearTimeout(autoTimer);
    });
  }

  // 切到别的页 / 点了「暂停」时，别让视频和雨幕在后台空转
  function pauseAll() {
    Object.keys(vids).forEach(k => { if (vids[k]) vids[k].pause(); });
    stopLoop();
  }
  function resumeAll() {
    if (!active) return;
    const v = vids[resolveClip(STATES[state].clip)];
    if (v) v.play().catch(() => {});
    startLoop();
  }

  document.addEventListener('workspace-tabchange', e => {
    if (!active) return;
    const tab = typeof e.detail === 'string' ? e.detail : (e.detail && e.detail.tab);
    if (tab && tab !== 'lobby') pauseAll(); else resumeAll();
  });

  new MutationObserver(() => {
    if (!active) return;
    if (document.body.classList.contains('wl-motion-off')) pauseAll(); else resumeAll();
  }).observe(document.body, { attributes: true, attributeFilter: ['class'] });

  document.addEventListener('workspace-scenechange', e => {
    const scene = e.detail && e.detail.scene;
    if (scene === 'rainy') activate(); else deactivate();
  });

  window.addEventListener('resize', () => { if (active) fit(); });
  window.addEventListener('orientationchange', () => { if (active) fit(); });

  window.RainyScene = {
    activate: activate,
    deactivate: deactivate,
    setState: setState,
    isActive: () => active,
    current: () => state,
    states: () => Object.keys(STATES)
  };

  // 上次退出时就在雨夜房间：大厅脚本比本文件先执行，广播已经错过了，这里直接补上
  try {
    if (localStorage.getItem(SCENE_KEY) === 'rainy' && !active) {
      activate();
      requestAnimationFrame(() => { if (active) fit(); });
    }
  } catch (e) { /* 可选 */ }
})();
