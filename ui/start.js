'use strict';
(() => {
  const $ = (s) => document.querySelector(s);
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const motionButton = $('#motionToggle');
  const characterButton = $('#character');
  const expressionHint = $('#expressionHint');
  let expressionTimer = null;
  let changingExpression = false;
  let expressionGeneration = 0;
  let pageActive = true;
  const characterImage = $('#characterImage');
  const canvas = $('#particles');
  const ctx = canvas.getContext('2d');
  const preferenceKey = 'qqa-start-motion-v1';
  let savedPreference = null;
  try { savedPreference = localStorage.getItem(preferenceKey); } catch { /* Storage may be unavailable. */ }
  let motionEnabled = !reducedMotion.matches && savedPreference !== 'off';
  let frameId = null;
  let lastTime = 0;
  let particles = [];
  let width = 0;
  let height = 0;
  let navigating = false;
  let expressionIndex = 0;
  const expressions = [
    { src: 'assets/whale-maid/normal.png', name: '日常', line: '你来啦。茶已经准备好了，今天想和我聊些什么？' },
    { src: 'assets/whale-maid/happy.png', name: '开心', line: '见到你，今天也变得亮晶晶的。来聊聊刚刚发生的趣事吧！' },
    { src: 'assets/whale-maid/gentle.png', name: '温柔', line: '不着急，先在这里休息一下吧。你的故事，我会慢慢听。' }
  ];
  const imageReady = new Map([[expressions[0].src, characterImage]]);
  for (const item of expressions.slice(1)) {
    const image = new Image();
    image.src = item.src;
    imageReady.set(item.src, image);
  }
  characterImage.addEventListener('error', () => { $('#assetWarning').hidden = false; });
  if (characterImage.complete && !characterImage.naturalWidth) $('#assetWarning').hidden = false;
  function stopExpressionTimer() {
    if (expressionTimer !== null) clearTimeout(expressionTimer);
    expressionTimer = null;
  }
  function scheduleExpression(manual = false) {
    stopExpressionTimer();
    const automatic = motionEnabled && !document.hidden && pageActive && !navigating;
    expressionHint.textContent = automatic ? '表情会自动变化 · 点点她试试' : '自动变化已暂停 · 点击仍可换表情';
    if (!automatic) return;
    // No fixed interval: each change gets a fresh delay. Clicking grants a longer dwell.
    expressionTimer = setTimeout(() => {
      expressionTimer = null;
      void changeExpression(false);
    }, manual ? 18000 : 10000 + Math.random() * 5000);
  }
  async function changeExpression(manual) {
    if (changingExpression || navigating || !pageActive || document.hidden) return;
    stopExpressionTimer();
    changingExpression = true;
    const generation = expressionGeneration;
    const next = manual ? (expressionIndex + 1) % expressions.length
      : (expressionIndex + 1 + Math.floor(Math.random() * (expressions.length - 1))) % expressions.length;
    const item = expressions[next];
    try {
      await imageReady.get(item.src).decode();
      if (generation !== expressionGeneration || navigating || !pageActive || document.hidden) return;
      characterImage.src = item.src;
      characterImage.alt = `蓝发女仆装小鲸鱼立绘 · ${item.name}`;
      $('#dialogueText').textContent = item.line;
      $('#assetWarning').hidden = true;
      expressionIndex = next;
    } catch { if (generation === expressionGeneration) $('#assetWarning').hidden = false; }
    finally {
      changingExpression = false;
      scheduleExpression(manual);
    }
  }
  characterButton.addEventListener('click', () => { void changeExpression(true); });

  // Keep the existing backend navigation contracts. These do not create or delete sessions.
  const routes = { continue: '/index.html', new: '/index.html', history: '/index.html', settings: '/index.html#settings', about: '/index.html#about' };
  document.querySelectorAll('[data-action]').forEach((button) => {
    button.addEventListener('click', () => {
      const target = routes[button.dataset.action];
      if (!target || navigating) return;
      navigating = true;
      expressionGeneration++;
      stopExpressionTimer();
      $('#navigationStatus').textContent = '正在打开工作台…';
      document.querySelectorAll('[data-action]').forEach((item) => { item.disabled = true; });
      document.body.classList.add('leaving');
      window.setTimeout(() => { window.location.href = target; }, motionEnabled ? 200 : 0);
    });
  });
  window.addEventListener('pageshow', () => {
    pageActive = true;
    navigating = false;
    document.body.classList.remove('leaving');
    $('#navigationStatus').textContent = '';
    document.querySelectorAll('[data-action]').forEach((item) => { item.disabled = false; });
    syncMotion();
  });

  function createParticle(randomY = false) {
    return { x: Math.random() * width, y: randomY ? Math.random() * height : height + 8,
      size: 1 + Math.random() * 2, speed: 8 + Math.random() * 15, phase: Math.random() * Math.PI * 2,
      alpha: .25 + Math.random() * .45 };
  }
  function resize() {
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    width = rect.width; height = rect.height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    particles = Array.from({ length: Math.min(22, Math.floor(width * height / 22000)) }, () => createParticle(true));
  }
  function animate(time) {
    frameId = null;
    if (!motionEnabled || document.hidden || !ctx) return;
    const dt = Math.min((time - lastTime) / 1000 || 0, .05);
    lastTime = time;
    ctx.clearRect(0, 0, width, height);
    particles.forEach((p, i) => {
      p.y -= p.speed * dt; p.phase += dt * .7; p.x += Math.sin(p.phase) * dt * 5;
      if (p.y < -10) { particles[i] = createParticle(); return; }
      ctx.fillStyle = `rgba(255,252,231,${p.alpha})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
    });
    frameId = requestAnimationFrame(animate);
  }
  function syncMotion() {
    expressionGeneration++;
    scheduleExpression();
    document.body.classList.toggle('motion-off', !motionEnabled);
    document.body.classList.toggle('page-hidden', document.hidden);
    motionButton.textContent = motionEnabled ? '动态 · 开' : '动态 · 关';
    motionButton.setAttribute('aria-pressed', String(motionEnabled));
    if (frameId !== null) { cancelAnimationFrame(frameId); frameId = null; }
    if (ctx) ctx.clearRect(0, 0, width, height);
    if (motionEnabled && !document.hidden && ctx) { lastTime = performance.now(); frameId = requestAnimationFrame(animate); }
  }
  motionButton.addEventListener('click', () => {
    if (reducedMotion.matches) {
      motionEnabled = false;
      $('#navigationStatus').textContent = '系统已启用“减少动态效果”，当前保持静态。';
    } else {
      motionEnabled = !motionEnabled;
      try { localStorage.setItem(preferenceKey, motionEnabled ? 'on' : 'off'); } catch { /* Nonessential preference. */ }
    }
    syncMotion();
  });
  reducedMotion.addEventListener('change', () => {
    let off = false;
    try { off = localStorage.getItem(preferenceKey) === 'off'; } catch { /* Default motion policy. */ }
    motionEnabled = !reducedMotion.matches && !off;
    syncMotion();
  });
  document.addEventListener('visibilitychange', syncMotion);
  window.addEventListener('pagehide', () => {
    pageActive = false;
    expressionGeneration++;
    stopExpressionTimer();
    if (frameId !== null) cancelAnimationFrame(frameId);
    frameId = null;
  });
  window.addEventListener('resize', resize);
  resize(); syncMotion();
})();
