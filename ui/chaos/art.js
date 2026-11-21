/* Illustrated combat rigs. The original character artwork stays untouched. */
(function () {
  'use strict';
  const script = document.currentScript;
  const base = new URL('./art/', script ? script.src : location.href).href;
  const W = 384, H = 576, COLS = 4, ROWS = 10;
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const smooth = (a, b, x) => { const v = clamp((x - a) / (b - a), 0, 1); return v * v * (3 - 2 * v); };
  const palettes = {
    deepseek: { main: '#62e7ff', light: '#eaffff', dark: '#173c87', accent: '#86aaff' },
    claude: { main: '#ffb261', light: '#fff3cf', dark: '#8a351e', accent: '#ff6c46' },
    gpt: { main: '#a2fff0', light: '#ffffff', dark: '#2c6e73', accent: '#d3afff' },
    qwen: { main: '#aaa2ff', light: '#ecedff', dark: '#343488', accent: '#5ee9ff' }
  };
  const rigs = {};
  const PAD_X = 128, PAD_Y = 32;
  const poses = ['idle', 'stride', 'strike', 'cast'];
  const BODY_HZ = 30;
  const fallbackDuration = { light1: .34, light2: .38, light3: .43, heavy: .68, launcher: .66, dive: .58, dash: .30, skill: .84, ultimate: 1.35 };
  const vertices = new Float32Array((COLS + 1) * (ROWS + 1) * 2);
  const triangles = [];
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const a = row * (COLS + 1) + col, b = a + 1, c = a + COLS + 1, d = c + 1;
      for (const ids of [[a, b, c], [b, d, c]]) {
        const src = ids.map(i => [(i % (COLS + 1)) * W / COLS, Math.floor(i / (COLS + 1)) * H / ROWS]);
        const x0 = src[0][0], y0 = src[0][1], x1 = src[1][0], y1 = src[1][1], x2 = src[2][0], y2 = src[2][1];
        const det = x0 * (y1 - y2) + x1 * (y2 - y0) + x2 * (y0 - y1);
        triangles.push({ ids, x0, y0, x1, y1, x2, y2, inv: 1 / det });
      }
    }
  }
  const ready = Promise.all(Object.keys(palettes).map(id => {
    const surfaces = [document.createElement('canvas'), document.createElement('canvas'), document.createElement('canvas')];
    for (const surface of surfaces) { surface.width = W + PAD_X * 2; surface.height = H + PAD_Y * 2; }
    const rig = rigs[id] = { images: {}, loaded: false, surfaces, contexts: surfaces.map(c => c.getContext('2d')), renderScale: 1, pose: null, previous: null, changedAt: 0, cached: false, cachedIndex: 0, sampleAction: null, sampleFrame: -1, sampleDuration: 0, sampleVelocity: 0, sampleGrounded: true };
    return Promise.all(poses.map(pose => new Promise(resolve => {
      const im = new Image();
      im.onload = () => { rig.images[pose] = im; resolve(); };
      im.onerror = () => resolve();
      im.src = base + id + '-' + pose + '.webp';
    }))).then(() => {
      if (!rig.images.idle) throw new Error('Required HD character texture failed to load: ' + id + '-idle.webp');
      rig.loaded = true; loadExtras(id, rig);
    });
  }));
  // Extra key poses from the character's own illustration set, downscaled once to the rig size
  // so a hard cut between them reads like an anime keyframe. Missing files fall back to the core poses.
  const EXTRA = { hurt: '33-recoil', jump: '26-stretch', fall: '25-tiptoe', launcher: '04-point-up', heavy: '34-angry-point', light3: '34-angry-point', dash: '22-step-forward' };
  function loadExtras(id, rig) {
    const files = [...new Set(Object.values(EXTRA))];
    files.forEach(file => {
      const im = new Image();
      im.onload = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, W, H); rig.images['x:' + file] = c; };
      im.src = '/assets/workspace-characters/' + id + '/' + file + '.webp';
    });
  }
  function tintOf(rig, color) {
    // Colored silhouette of the current skin: rim light and afterimages.
    const src = rig.surfaces[rig.cachedIndex];
    if (!rig.tint || rig.tint.width !== src.width || rig.tint.height !== src.height) { rig.tint = document.createElement('canvas'); rig.tint.width = src.width; rig.tint.height = src.height; }
    const g = rig.tint.getContext('2d'); g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, src.width, src.height); g.drawImage(src, 0, 0);
    g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, src.width, src.height); g.globalCompositeOperation = 'source-over';
    rig.tintColor = color; return rig.tint;
  }

  /* A continuous skin avoids cut-out seams. Each vertex follows the nearest
     body joint plus independent hair, hem, wing and foot secondary motion. */
  function deform(id, time, action, phase, velocity, grounded) {
    const running = action === 'run', airborne = grounded === false || action === 'jump' || action === 'fall';
    const attack = /^(light[123]|heavy|launcher|dive|skill|ultimate)$/.test(action);
    const gait = time * (running ? 11.5 : 2.1);
    const beat = Math.sin(gait), breath = Math.sin(time * 2.9);
    const progress = smooth(0.02, 0.7, phase);
    const strike = attack ? Math.sin(progress * Math.PI) : 0;
    const recovery = attack ? Math.sin(phase * TAU) : 0;
    const heavy = action === 'heavy' || action === 'light3';
    const casting = action === 'skill' || action === 'ultimate';
    const maid = id === 'deepseek';
    const skirtStart = maid ? 0.47 : 0.44, skirtEnd = maid ? 0.71 : 0.92;
    const lean = running ? 0.055 + Math.abs(beat) * 0.014 : action === 'dash' ? 0.15 : action === 'hurt' ? -0.075 : attack ? (heavy ? 0.085 : 0.045) * recovery : 0;
    const rootY = running ? -Math.abs(beat) * 6 : -breath * 1.5;
    const neckX = W * 0.5, neckY = H * 0.285;
    for (let row = 0; row <= ROWS; row++) {
      const v = row / ROWS, sy = v * H;
      for (let col = 0; col <= COLS; col++) {
        const u = col / COLS, sx = u * W, side = u < 0.5 ? -1 : 1;
        let x = sx, y = sy;
        const head = 1 - smooth(0.22, 0.32, v);
        const headTurn = (running ? -0.016 * beat : Math.sin(time * 1.7) * 0.011) + (attack ? -recovery * 0.022 : 0);
        x += (-(sy - neckY) * headTurn + Math.sin(time * 1.8) * 1.1) * head;
        y += (sx - neckX) * headTurn * head;
        const chest = smooth(0.22, 0.34, v) * (1 - smooth(0.42, 0.52, v));
        x += (sx - W * 0.5) * breath * 0.006 * chest;
        y -= breath * 1.7 * chest;
        const outer = smooth(0.13, 0.32, Math.abs(u - 0.5));
        const hair = outer * smooth(0.12, 0.28, v) * (1 - smooth(0.63, 0.84, v));
        x += hair * (Math.sin(time * 3.2 - v * 7 + side) * (running ? 9 : 3.5) - clamp(velocity / 50, -7, 7));
        y += hair * Math.cos(time * 3.2 - v * 5 + side) * (running ? 4 : 1.8);
        if (id === 'gpt') {
          const wing = outer * smooth(0.22, 0.34, v) * (1 - smooth(0.5, 0.62, v));
          x += side * wing * (Math.sin(time * 2.8) * 5 + (casting ? strike * 17 : 0));
          y += wing * Math.sin(time * 2.8 + 0.7) * 5;
        }
        const arm = smooth(0.1, 0.25, Math.abs(u - 0.5)) * smooth(0.27, 0.34, v) * (1 - smooth(0.52, 0.64, v));
        const armAngle = running ? beat * side * 0.09 : attack ? recovery * (heavy ? 0.22 : 0.14) : Math.sin(time * 2.4 + side) * 0.014;
        x -= (sy - H * 0.32) * armAngle * arm;
        y += (sx - W * (side < 0 ? 0.38 : 0.62)) * armAngle * arm;
        if (casting) { x += side * strike * arm * 9; y -= strike * arm * 7; }
        const cloth = smooth(skirtStart, skirtStart + 0.12, v) * (1 - smooth(skirtEnd, skirtEnd + 0.06, v));
        const hem = smooth(skirtStart, skirtEnd, v);
        x += cloth * (Math.sin(time * (running ? 7 : 2.2) - v * 8) * (running ? 7 : 2.5) * hem + recovery * strike * 12);
        y += cloth * Math.sin(time * 3.4 + u * 8) * hem * (running ? 3.8 : 1.4);
        const legs = smooth(maid ? 0.69 : 0.85, maid ? 0.79 : 0.94, v);
        const legPhase = gait + (side > 0 ? Math.PI : 0);
        if (running) {
          x += Math.sin(legPhase) * (maid ? 24 : 14) * legs;
          y -= Math.max(0, Math.cos(legPhase)) * (maid ? 23 : 12) * legs;
        } else if (airborne) {
          x += side * (maid ? 12 : 6) * legs;
          y -= (side > 0 ? 18 : 8) * legs;
        } else if (attack) {
          x += side * strike * (heavy ? 13 : 6) * legs;
          y -= Math.max(0, -side * recovery) * 3 * legs;
        }
        x += (H - y) * lean;
        y += rootY * (1 - legs);
        if (action === 'dash') { x += (H - y) * 0.045; y = H - (H - y) * 0.96; }
        const at = (row * (COLS + 1) + col) * 2;
        vertices[at] = x; vertices[at + 1] = y;
      }
    }
  }
  function skin(ctx, im) {
    for (let i = 0; i < triangles.length; i++) {
      const t = triangles[i], p0 = t.ids[0] * 2, p1 = t.ids[1] * 2, p2 = t.ids[2] * 2;
      const x0 = vertices[p0], y0 = vertices[p0 + 1], x1 = vertices[p1], y1 = vertices[p1 + 1], x2 = vertices[p2], y2 = vertices[p2 + 1];
      const a = (x0 * (t.y1 - t.y2) + x1 * (t.y2 - t.y0) + x2 * (t.y0 - t.y1)) * t.inv;
      const c = (x0 * (t.x2 - t.x1) + x1 * (t.x0 - t.x2) + x2 * (t.x1 - t.x0)) * t.inv;
      const e = (x0 * (t.x1 * t.y2 - t.x2 * t.y1) + x1 * (t.x2 * t.y0 - t.x0 * t.y2) + x2 * (t.x0 * t.y1 - t.x1 * t.y0)) * t.inv;
      const b = (y0 * (t.y1 - t.y2) + y1 * (t.y2 - t.y0) + y2 * (t.y0 - t.y1)) * t.inv;
      const d = (y0 * (t.x2 - t.x1) + y1 * (t.x0 - t.x2) + y2 * (t.x1 - t.x0)) * t.inv;
      const f = (y0 * (t.x1 * t.y2 - t.x2 * t.y1) + y1 * (t.x2 * t.y0 - t.x0 * t.y2) + y2 * (t.x0 * t.y1 - t.x1 * t.y0)) * t.inv;
      const cx = (x0 + x1 + x2) / 3, cy = (y0 + y1 + y2) / 3;
      // Subpixel overlap closes antialiased triangle edges at gameplay scale.
      const k = 1.12;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cx + (x0 - cx) * k, cy + (y0 - cy) * k);
      ctx.lineTo(cx + (x1 - cx) * k, cy + (y1 - cy) * k);
      ctx.lineTo(cx + (x2 - cx) * k, cy + (y2 - cy) * k);
      ctx.closePath(); ctx.clip();
      ctx.transform(a, b, c, d, e, f);
      ctx.drawImage(im, 0, 0, W, H);
      ctx.restore();
    }
  }
  function blade(ctx, id, action, phase, time) {
    const p = palettes[id];
    const attacking = /^(light[123]|heavy|launcher|dive|skill|ultimate)$/.test(action);
    const cast = action === 'skill' || action === 'ultimate';
    const sweep = smooth(0.05, 0.7, phase);
    const power = attacking ? Math.sin(sweep * Math.PI) : 0;
    ctx.save();
    ctx.translate(W * (attacking ? 0.65 : 0.64), H * (attacking ? 0.4 : 0.49));
    let angle = -1.12 + Math.sin(time * 2.2) * 0.035;
    if (attacking) angle = action === 'launcher' ? 1.1 - sweep * 3.3 : action === 'dive' ? 0.55 : -2 + sweep * 3.1;
    ctx.rotate(angle);
    ctx.globalAlpha *= attacking ? 0.95 : 0.64;
    ctx.shadowColor = p.main; ctx.shadowBlur = attacking ? 22 : 10;
    if (cast) {
      ctx.rotate(-angle + time * 0.7);
      ctx.strokeStyle = p.main; ctx.lineWidth = 2;
      const radius = 43 + power * 28;
      for (let ring = 0; ring < 2; ring++) {
        ctx.beginPath(); ctx.ellipse(0, 0, radius + ring * 12, radius * 0.42 + ring * 5, ring * 0.8, 0, TAU); ctx.stroke();
      }
      ctx.fillStyle = p.light; ctx.beginPath();
      ctx.moveTo(0, -16); ctx.lineTo(9, 0); ctx.lineTo(0, 16); ctx.lineTo(-9, 0); ctx.closePath(); ctx.fill();
    } else if (id === 'qwen') {
      ctx.fillStyle = p.dark; ctx.strokeStyle = p.main; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-17, -6); ctx.lineTo(40, -13); ctx.lineTo(68, 0); ctx.lineTo(40, 13); ctx.lineTo(-17, 6); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = p.light; ctx.fillRect(1, -2, 58, 4);
      for (let n = 0; n < 3; n++) { ctx.fillStyle = p.accent; ctx.fillRect(4 + n * 14, -9, 5, 3); }
      ctx.strokeStyle = p.light; ctx.beginPath(); ctx.arc(48, 0, 20, -1.3, 1.3); ctx.stroke();
    } else {
      const length = id === 'claude' ? 124 : id === 'gpt' ? 136 : 145;
      ctx.strokeStyle = '#c3d2e0'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(-24, 0); ctx.lineTo(18, 0); ctx.stroke();
      ctx.strokeStyle = p.main; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(10, -14); ctx.lineTo(10, 14); ctx.stroke();
      const grad = ctx.createLinearGradient(15, -10, 15, 10);
      grad.addColorStop(0, p.main); grad.addColorStop(0.47, p.light); grad.addColorStop(1, p.dark);
      ctx.fillStyle = grad; ctx.beginPath();
      ctx.moveTo(16, -8); ctx.lineTo(length * 0.72, -6); ctx.lineTo(length, 0); ctx.lineTo(length * 0.72, 8); ctx.lineTo(16, 8); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = p.light; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(18, -3); ctx.lineTo(length - 5, 0); ctx.stroke();
      if (id === 'deepseek') { ctx.strokeStyle = p.main; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(length * 0.65, 0, 39, -1.35, 0.9); ctx.stroke(); }
    }
    ctx.restore();
  }
  function renderSkin(rig, index, im) {
    const c = rig.contexts[index];
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    c.clearRect(0, 0, rig.surfaces[index].width, rig.surfaces[index].height);
    c.scale(rig.renderScale, rig.renderScale);
    c.translate(PAD_X, PAD_Y);
    c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'medium';
    skin(c, im);
  }
  function drawHero(ctx, s) {
    // Combat uses the illustrated key poses (poses.js); the skeletal model (rig.js) covers them if they failed to load.
    if (window.ChaosPoses && window.ChaosPoses.drawHero(ctx, s)) return true;
    if (window.ChaosRig) return window.ChaosRig.drawHero(ctx, s);
    const id = rigs[s.id] ? s.id : 'deepseek', rig = rigs[id];
    if (!rig.loaded) return false;
    const t = Number(s.time) || 0, action = s.action || 'idle', phase = clamp(Number(s.phase) || 0, 0, 1);
    let pose = 'idle';
    if (action === 'run' || action === 'jump' || action === 'fall' || action === 'light1' || action === 'dive') pose = 'stride';
    if (/^(light2|light3|heavy|launcher|dash)$/.test(action)) pose = 'strike';
    if (action === 'skill' || action === 'ultimate') pose = 'cast';
    if (EXTRA[action] && rig.images['x:' + EXTRA[action]]) pose = 'x:' + EXTRA[action];
    const im = rig.images[pose] || rig.images.idle;
    // Combat trails reuse the last complete hero skin. Eight ghosts therefore
    // cost eight bitmap draws, rather than eight complete mesh deformations.
    const ghost = s.ghost === true || (action === 'dash' && s.alpha !== undefined && s.alpha <= 0.5);
    if (!ghost || !rig.cached) {
      // Two texture pixels per logical hero pixel retain detail at DPR1.5
      // without rasterizing a 576px character for every 128px combat frame.
      // ~1.25 texture pixels per logical pixel: still above display density at the 1.18x camera zoom,
      // while the 80-triangle skin costs about half as much to rasterize under software rendering.
      const size = Math.ceil(clamp((Number(s.height) || 124) * 1.25 / H, 0.3, 1) * (H + PAD_Y * 2) / 16) * 16;
      if (rig.surfaces[0].height !== size) {
        for (const surface of rig.surfaces) { surface.width = size; surface.height = size; }
        rig.renderScale = size / (H + PAD_Y * 2);
        rig.cached = false; rig.previous = null;
      }
      const now = performance.now();
      if (rig.pose === null) rig.pose = pose;
      if (!ghost && rig.pose !== pose) {
        rig.previous = rig.cached ? rig.pose : null; rig.pose = pose; rig.changedAt = now;
        // Capture the already-rendered outgoing pose once. During its 85ms
        // blend only the new pose needs a fresh skeletal deformation.
        if (rig.cached) {
          const previous = rig.contexts[2]; previous.setTransform(1, 0, 0, 1, 0, 0);
          previous.clearRect(0, 0, size, size);
          previous.drawImage(rig.surfaces[rig.cachedIndex], 0, 0);
        }
      }
      const mix = ghost || !rig.previous ? 1 : smooth(0, 85, now - rig.changedAt);
      if (!ghost && mix >= 1) rig.previous = null;
      // The illustrated body uses conventional30Hz animation sampling. World
      // transforms, weapon sweeps and the fade below still update every frame.
      // Simulation-time/action-phase keys naturally stay unchanged in hitstop.
      const duration = Number(s.duration) > 0 ? Number(s.duration) : fallbackDuration[action] || 0;
      const active = duration > 0;
      // Idle breathing reads fine at 20Hz; running and attacks keep 30Hz.
      const hz = active || action === 'run' || action === 'dash' ? BODY_HZ : 20;
      const sampleFrame = Math.floor((active ? phase * duration : t) * hz + 1e-6);
      const sampleAction = action + ':' + (s.actionId || '') + ':' + (s.actionSerial || 0);
      const velocity = Math.round((Number(s.vx) || 0) / 40) * 40;
      const grounded = s.grounded !== false;
      if (!rig.cached || rig.sampleAction !== sampleAction || rig.sampleFrame !== sampleFrame || rig.sampleDuration !== duration || rig.sampleVelocity !== velocity || rig.sampleGrounded !== grounded) {
        const sampleTime = Math.floor(t * hz + 1e-6) / hz;
        const samplePhase = active ? clamp(sampleFrame / (duration * hz), 0, 1) : phase;
        deform(id, sampleTime, action, samplePhase, velocity, grounded);
        renderSkin(rig, 0, im);
        rig.sampleAction = sampleAction; rig.sampleFrame = sampleFrame; rig.sampleDuration = duration;
        rig.sampleVelocity = velocity; rig.sampleGrounded = grounded;
      }
      if (mix < 1 && rig.images[rig.previous]) {
        const c = rig.contexts[1], surface = rig.surfaces[1];
        c.setTransform(1, 0, 0, 1, 0, 0);
        c.clearRect(0, 0, size, size); c.drawImage(rig.surfaces[2], 0, 0);
        c.globalCompositeOperation = 'destination-in'; c.globalAlpha = 1 - mix;
        c.fillStyle = '#fff'; c.fillRect(0, 0, surface.width, surface.height);
        c.globalCompositeOperation = 'lighter'; c.globalAlpha = mix;
        c.drawImage(rig.surfaces[0], 0, 0);
        c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
      }
      rig.cachedIndex = mix < 1 ? 1 : 0;
      rig.cached = true;
      rig.tintStale = true;
    }
    const rimColor = /^#[0-9a-f]{6}$/i.test(String(s.color)) ? s.color : palettes[id].main;
    if (rig.tintStale || !rig.tint || rig.tintColor !== rimColor) { tintOf(rig, rimColor); rig.tintStale = false; }
    ctx.save();
    ctx.globalAlpha *= s.alpha === undefined ? 1 : clamp(s.alpha, 0, 1);
    ctx.translate(Number(s.x) || 0, Number(s.y) || 0);
    const scale = (Number(s.height) || 124) / H;
    ctx.scale((s.face === -1 ? -1 : 1) * scale, scale);
    ctx.translate(-W / 2, -H);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    if (ghost) {
      // Colored afterimage.
      ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(rig.tint, -PAD_X, -PAD_Y, W + PAD_X * 2, H + PAD_Y * 2);
      ctx.restore(); return true;
    }
    // Rim light: the tinted silhouette drawn once, slightly enlarged about the body, under the artwork.
    const base = ctx.globalAlpha, k = 1.035, cx = W / 2, cy = H * .55;
    ctx.globalAlpha = base * .7; ctx.imageSmoothingQuality = 'low';
    ctx.drawImage(rig.tint, cx + (-PAD_X - cx) * k, cy + (-PAD_Y - cy) * k, (W + PAD_X * 2) * k, (H + PAD_Y * 2) * k);
    ctx.globalAlpha = base; ctx.imageSmoothingQuality = 'medium';
    ctx.drawImage(rig.surfaces[rig.cachedIndex], -PAD_X, -PAD_Y, W + PAD_X * 2, H + PAD_Y * 2);
    if (s.hurt) {
      // Light contour flash keeps costume details visible while taking damage.
      ctx.save(); ctx.globalAlpha *= Math.min(0.48, Number(s.hurt) || 0.2);
      ctx.globalCompositeOperation = 'screen'; ctx.shadowColor = '#ffb8c7'; ctx.shadowBlur = 18; ctx.drawImage(rig.surfaces[0], -PAD_X, -PAD_Y, W + PAD_X * 2, H + PAD_Y * 2); ctx.restore();
    }
    if (!ghost) blade(ctx, id, action, phase, t);
    ctx.restore();
    return true;
  }
  function drawPortrait(canvas, id) {
    const ctx = canvas.getContext('2d'), rig = rigs[id] || rigs.deepseek, p = palettes[id] || palettes.deepseek;
    const paint = () => {
      if (!rig.loaded) return;
      const w = canvas.width, h = canvas.height;
      ctx.clearRect(0, 0, w, h);
      const bg = ctx.createLinearGradient(0, 0, w, h); bg.addColorStop(0, p.dark); bg.addColorStop(1, '#10172b');
      ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip();
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      const cropH = 216 * h / w;
      ctx.drawImage(rig.images.idle, 84, 5, 216, cropH, 0, 0, w, h);
      const shade = ctx.createLinearGradient(0, h * 0.68, 0, h); shade.addColorStop(0, '#0c132300'); shade.addColorStop(1, '#0c1323bb');
      ctx.fillStyle = shade; ctx.fillRect(0, 0, w, h);
      ctx.restore();
    };
    if (rig.loaded) paint(); else ready.then(paint);
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r); ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  }
  // Entropy wraiths: hooded cloaks with a porcelain mask, glowing eye slits, a ragged animated hem
  // and orbiting shards. Bosses add horns, a halo ring and more shards.
  function drawEnemy(ctx, s) {
    const w = s.w || (s.boss ? 78 : 38), h = s.h || (s.boss ? 90 : 48);
    const t = Number(s.time === undefined ? s.t : s.time) || 0, core = s.boss ? '#ff4d6d' : s.elite ? '#c18aff' : '#ff5e83';
    const face = s.face === -1 ? -1 : 1, wind = s.wind > 0, seed = (Number(s.id) || 1) * 1.7;
    const hover = s.type === 'drone' || s.type === 'ranged' || s.type === 'fly';
    const W2 = w * (s.boss ? 1.25 : 1.15), H2 = h * (s.boss ? 1.3 : 1.25);
    ctx.save(); ctx.translate(s.x || 0, (s.y || 0) + (hover ? Math.sin(t * 3 + seed) * 5 - 10 : 0));
    // Ground shadow.
    ctx.globalAlpha = .45; ctx.fillStyle = '#000'; ctx.beginPath(); ctx.ellipse(0, hover ? 14 : 0, W2 * .55, 6, 0, 0, TAU); ctx.fill(); ctx.globalAlpha = 1;
    if (s.boss) {
      // Halo ring and aura behind the boss.
      ctx.save(); ctx.translate(0, -H2 * .72); ctx.rotate(t * .4); ctx.strokeStyle = core + '88'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0, 0, W2 * .9, 0, TAU); ctx.stroke(); ctx.setLineDash([8, 10]); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(0, 0, W2 * 1.05, 0, TAU); ctx.stroke(); ctx.setLineDash([]); ctx.restore();
      const aura = ctx.createRadialGradient(0, -H2 * .5, 4, 0, -H2 * .5, W2 * 1.4); aura.addColorStop(0, core + '44'); aura.addColorStop(1, core + '00'); ctx.fillStyle = aura; ctx.fillRect(-W2 * 1.4, -H2 * 1.9, W2 * 2.8, H2 * 2.2);
    }
    ctx.scale(face, 1);
    // Cloak: bell silhouette with a fluttering ragged hem.
    const lean = wind ? .18 : Math.abs(s.vx || 0) > 20 ? .1 : 0, sway = Math.sin(t * 4 + seed);
    const cloak = new Path2D(), hemY = hover ? -H2 * .05 : 0, n = 7;
    cloak.moveTo(-W2 * .2, -H2 * .78);
    cloak.bezierCurveTo(-W2 * .55, -H2 * .55, -W2 * .62 - sway * 3, -H2 * .2, -W2 * .58 - sway * 4, hemY);
    for (let i = 0; i <= n; i++) { const x = lerpX(-W2 * .58, W2 * .58, i / n) - sway * 4 * (1 - i / n), y = hemY + (i % 2 ? -H2 * .1 : 0) + Math.sin(t * 7 + i + seed) * 3; cloak.lineTo(x, y); }
    cloak.bezierCurveTo(W2 * .62, -H2 * .2, W2 * .55, -H2 * .55, W2 * .2, -H2 * .78); cloak.closePath();
    ctx.save(); ctx.transform(1, 0, -lean, 1, 0, 0);
    const body = ctx.createLinearGradient(0, -H2, 0, 0); body.addColorStop(0, '#2a2140'); body.addColorStop(.5, '#130f22'); body.addColorStop(1, '#07050e');
    ctx.fillStyle = body; ctx.fill(cloak);
    ctx.strokeStyle = core + (wind ? 'cc' : '66'); ctx.lineWidth = 1.6; ctx.stroke(cloak);
    // Inner cloth fold lines.
    ctx.strokeStyle = '#3a2f58'; ctx.lineWidth = 1; for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(i * W2 * .14, -H2 * .55); ctx.quadraticCurveTo(i * W2 * .2 + sway * 2, -H2 * .25, i * W2 * .26, hemY - 4); ctx.stroke(); }
    // Claw arm swings forward on the attack wind-up.
    ctx.save(); ctx.translate(W2 * .32, -H2 * .5); ctx.rotate(wind ? -1.1 : .35 + sway * .1);
    ctx.fillStyle = '#0c0916'; ctx.fillRect(-3, 0, 6, H2 * .32); ctx.fillStyle = core;
    for (let k = -1; k <= 1; k++) { ctx.beginPath(); ctx.moveTo(k * 4, H2 * .32); ctx.lineTo(k * 6 + 2, H2 * .46); ctx.lineTo(k * 4 + 3, H2 * .32); ctx.fill(); }
    ctx.restore();
    // Hood and porcelain mask.
    const hy = -H2 * .8;
    ctx.fillStyle = '#1d1730'; ctx.beginPath(); ctx.ellipse(0, hy, W2 * .3, H2 * .22, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = core + '55'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = '#05030a'; ctx.beginPath(); ctx.ellipse(W2 * .04, hy + 2, W2 * .2, H2 * .15, 0, 0, TAU); ctx.fill();
    const mask = ctx.createLinearGradient(0, hy - H2 * .12, 0, hy + H2 * .12); mask.addColorStop(0, '#f4eefc'); mask.addColorStop(1, '#a89cc4');
    ctx.fillStyle = mask; ctx.beginPath(); ctx.ellipse(W2 * .06, hy + 3, W2 * .14, H2 * .12, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#2a1a3a'; ctx.fillRect(W2 * .06 - 1, hy - H2 * .1, 2, H2 * .2);
    // Eye slits glow; brighter while winding up.
    ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = core;
    for (const ex of [-.05, .14]) { ctx.beginPath(); ctx.ellipse(W2 * ex + W2 * .02, hy + 1, W2 * .05, 2.2, ex > 0 ? -.3 : .3, 0, TAU); ctx.fill(); }
    const eg = ctx.createRadialGradient(W2 * .06, hy, 0, W2 * .06, hy, W2 * (wind ? .55 : .3)); eg.addColorStop(0, core + (wind ? 'aa' : '55')); eg.addColorStop(1, core + '00');
    ctx.fillStyle = eg; ctx.fillRect(-W2 * .6, hy - W2 * .6, W2 * 1.2, W2 * 1.2);
    ctx.globalCompositeOperation = 'source-over';
    if (s.boss) {
      // Horns sweep back from the hood.
      ctx.fillStyle = '#e8e0f4'; for (const side of [-1, 1]) { ctx.beginPath(); ctx.moveTo(side * W2 * .18, hy - H2 * .14); ctx.quadraticCurveTo(side * W2 * .5, hy - H2 * .5, side * W2 * .2 - W2 * .2, hy - H2 * .62); ctx.quadraticCurveTo(side * W2 * .34, hy - H2 * .34, side * W2 * .05, hy - H2 * .16); ctx.fill(); }
    }
    if (s.hit) { ctx.globalCompositeOperation = 'source-atop'; ctx.globalAlpha = .85; ctx.fillStyle = '#ffffff'; ctx.fill(cloak); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; }
    ctx.restore();
    // Orbiting shards.
    ctx.globalCompositeOperation = 'lighter';
    const shards = s.boss ? 6 : s.elite ? 4 : 2;
    for (let i = 0; i < shards; i++) {
      const a = t * (1.6 + i * .2) + i * TAU / shards + seed, rx = W2 * (.65 + (i % 2) * .2), x = Math.cos(a) * rx, y = -H2 * .55 + Math.sin(a) * H2 * .25;
      ctx.save(); ctx.translate(x, y); ctx.rotate(a * 2); ctx.fillStyle = core + 'cc'; ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(3, 0); ctx.lineTo(0, 6); ctx.lineTo(-3, 0); ctx.closePath(); ctx.fill(); ctx.restore();
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.restore();
    return true;
  }
  function lerpX(a, b, k) { return a + (b - a) * k; }
  // Wait for the combat poses too, but never block the game on them: the rig is the fallback.
  const posesReady = window.ChaosPoses ? window.ChaosPoses.ready.catch(error => console.warn('Combat poses unavailable, using the rig', error)) : null;
  window.ChaosArt = { ready: Promise.all([ready, posesReady]), drawHero, drawPortrait, drawEnemy, palettes };
}());

