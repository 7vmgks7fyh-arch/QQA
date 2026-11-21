/* Illustrated combat poses: the 16 hand-made key poses per character (assets/combat-poses, built
   into chaos/poses by tools/build-chaos-poses.py), played on the combat timeline like anime keyframes.
   Motion between keys comes from short cross-fades, anticipation squash before a strike, a stretch
   and afterimages on the snap into it, breathing, a run bob and landing squash. */
(function () {
  'use strict';
  const script = document.currentScript;
  const base = new URL('./poses/', script ? script.src : location.href).href;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ease = k => k * k * (3 - 2 * k);
  const GLOW = { deepseek: '#62e7ff', claude: '#ffb261', gpt: '#a2fff0', qwen: '#aaa2ff' };
  const P = {
    idle: '01-idle-stance', runA: '02-run-a', runB: '03-run-b', jump: '04-jump', fall: '05-fall',
    wind1: '06-light1-windup', light1: '07-light1-strike', light2: '08-light2-strike', light3: '09-light3-strike',
    windH: '10-heavy-windup', heavy: '11-heavy-strike', launcher: '12-launcher', dash: '13-dash',
    skill: '14-skill', ultimate: '15-ultimate', hurt: '16-hurt'
  };
  // Pose keys over the normalized action phase. The strike key lands just before the hit frame
  // in combat.js, so the blow reads at the moment damage is dealt. Each light hit starts from the
  // pose the previous one ended on, which keeps the chain continuous.
  const TIMELINE = {
    light1: [[0, P.wind1], [.2, P.light1]],
    light2: [[0, P.light1], [.19, P.light2]],
    light3: [[0, P.light2], [.2, P.light3]],
    heavy: [[0, P.windH], [.25, P.heavy]],
    launcher: [[0, P.heavy], [.17, P.launcher]],
    dive: [[0, P.windH], [.15, P.heavy]],
    dash: [[0, P.dash]],
    skill: [[0, P.wind1], [.13, P.skill]],
    ultimate: [[0, P.windH], [.13, P.ultimate]]
  };
  const ULT_HITS = [.18, .41, .67];
  const RUN_STEP = .14, FADE = .075;

  const heroes = {};
  let manifest = null;
  function toCanvas(im) {
    const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
    c.getContext('2d').drawImage(im, 0, 0); return c;
  }
  const ready = fetch(base + 'manifest.json').then(r => { if (!r.ok) throw new Error('pose manifest ' + r.status); return r.json(); }).then(m => {
    manifest = m;
    return Promise.all(Object.entries(m.heroes).map(([id, poses]) => {
      const hero = heroes[id] = { poses: {}, tints: new Map(), loaded: false };
      return Promise.all(Object.entries(poses).map(([key, meta]) => new Promise(resolve => {
        const im = new Image();
        im.onload = () => { hero.poses[key] = { ...meta, canvas: toCanvas(im) }; resolve(); };
        im.onerror = () => resolve();
        im.src = base + meta.file + '?v=' + m.version;
      }))).then(() => { hero.loaded = Object.values(P).every(k => hero.poses[k]); });
    }));
  });

  // Solid-colour silhouette of a pose: rim light, afterimages and the hit flash.
  function tint(hero, key, color) {
    const id = key + color; let c = hero.tints.get(id);
    if (!c) {
      const src = hero.poses[key].canvas; c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
      const g = c.getContext('2d'); g.drawImage(src, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, c.width, c.height);
      hero.tints.set(id, c);
    }
    return c;
  }

  function poseAt(action, phase, time, s) {
    const line = TIMELINE[action];
    if (line) {
      let i = 0; while (i + 1 < line.length && phase >= line[i + 1][0]) i++;
      return { key: line[i][1], seg: i, snapAt: line.length > 1 ? line[line.length - 1][0] : -1 };
    }
    if (action === 'run') return { key: Math.floor(time / RUN_STEP) % 2 ? P.runB : P.runA, seg: -1, snapAt: -1 };
    if (action === 'jump' || action === 'fall' || action === 'hurt') return { key: P[action], seg: -1, snapAt: -1 };
    return { key: P.idle, seg: -1, snapAt: -1 };
  }

  const states = new Map();
  function drawPose(ctx, hero, key, alpha, img) {
    const m = hero.poses[key];
    ctx.globalAlpha = alpha;
    ctx.drawImage(img || m.canvas, -m.ax, -m.ay);
  }

  function drawHero(ctx, s) {
    const id = heroes[s.id] ? s.id : 'deepseek', hero = heroes[id];
    if (!hero || !hero.loaded) return false;
    const time = Number(s.time) || 0, action = String(s.action || 'idle'), phase = clamp(Number(s.phase) || 0, 0, 1);
    const face = s.face === -1 ? -1 : 1, alpha0 = s.alpha === undefined ? 1 : clamp(Number(s.alpha) || 0, 0, 1);
    const color = /^#[0-9a-f]{6}$/i.test(String(s.color)) ? s.color : GLOW[id];
    const k = (Number(s.height) || 166) / manifest.standHeight;
    const pose = poseAt(action, phase, time, s);

    if (s.ghost === true) {
      // Afterimage left by dashes: additive silhouette of the current pose.
      ctx.save(); ctx.translate(Number(s.x) || 0, Number(s.y) || 0); ctx.scale(face * k, k);
      ctx.globalCompositeOperation = 'lighter';
      drawPose(ctx, hero, pose.key, ctx.globalAlpha * alpha0, tint(hero, pose.key, color));
      ctx.restore(); return true;
    }

    let st = states.get(id);
    if (!st) { st = { key: '', prev: '', at: -1, act: '', actAt: 0, grounded: true, landAt: -9, last: 0 }; states.set(id, st); }
    if (time < st.last - .5) { st.at = -1; st.landAt = -9; }
    st.last = time;
    const actKey = action + ':' + (s.actionSerial || 0);
    if (actKey !== st.act) { st.act = actKey; st.actAt = time; }
    if (pose.key !== st.key) { st.prev = st.key; st.key = pose.key; st.at = time; }
    const grounded = s.grounded !== false;
    if (grounded && !st.grounded && action !== 'dash') st.landAt = time;
    st.grounded = grounded;
    const since = st.at < 0 ? 9 : time - st.at;
    const snapped = TIMELINE[action] && pose.snapAt >= 0 && phase >= pose.snapAt;

    // Procedural motion on top of the key poses (dx/dy in world units, sx/sy around the feet).
    let dx = 0, dy = 0, sx = 1, sy = 1, rot = 0;
    if (action === 'idle') {
      const b = Math.sin(time * 2.4); sy = 1 + .011 * b; sx = 1 - .006 * b;
    } else if (action === 'run') {
      const u = (time % RUN_STEP) / RUN_STEP, bob = Math.sin(u * Math.PI);
      dy = -bob * 4; sy = 1 + .02 * bob; sx = 1 - .012 * bob; rot = .025;
    } else if (action === 'jump' || action === 'fall') {
      rot = clamp((Number(s.vy) || 0) * .00012, -.07, .07);
      const stretch = clamp(Math.abs(Number(s.vy) || 0) / 900, 0, 1) * .05; sy = 1 + stretch; sx = 1 - stretch * .6;
    } else if (action === 'hurt') {
      const d = clamp(1 - (time - st.actAt) / .3, 0, 1); dx = Math.sin(time * 75) * 3 * d - 4 * d; rot = -.04 * d;
    } else if (action === 'dash') {
      dx = 4; sx = 1.05; sy = .97;
    } else if (TIMELINE[action]) {
      if (!snapped && pose.snapAt > 0) {
        // Anticipation: pull back and compress into the wind-up.
        const u = ease(clamp(phase / pose.snapAt, 0, 1)); dx = -5 * u; sx = 1 + .025 * u; sy = 1 - .03 * u;
      } else {
        // Snap: stretch along the swing, then settle.
        const e = Math.pow(clamp(1 - since / .16, 0, 1), 2); dx = 9 * e; sx = 1 + .08 * e; sy = 1 - .045 * e;
        if (action === 'launcher') { dy = -8 * e; sy = 1 + .05 * e; sx = 1 - .03 * e; }
        if (action === 'skill') { const p = Math.sin(time * 16) * .012; sx += p; sy -= p * .6; }
        if (action === 'ultimate') {
          for (const h of ULT_HITS) { const q = clamp(1 - Math.abs(phase - h) / .04, 0, 1); sx += .05 * q; sy -= .03 * q; }
          dy -= Math.sin(clamp((phase - .13) / .8, 0, 1) * Math.PI) * 4;
        }
      }
    }
    const land = clamp(1 - (time - st.landAt) / .14, 0, 1);
    if (land > 0 && grounded) { sy -= .07 * land * land; sx += .045 * land * land; }

    ctx.save();
    ctx.translate((Number(s.x) || 0) + face * dx, (Number(s.y) || 0) + dy);
    ctx.scale(face * k * sx, k * sy);
    if (rot) ctx.rotate(rot);
    const a = ctx.globalAlpha * alpha0;
    const fade = st.prev && hero.poses[st.prev] && since < FADE ? ease(since / FADE) : 1;
    const snapFx = snapped && since < .13 ? 1 - since / .13 : 0;

    // Back-light rim: the pose's silhouette in the character colour, enlarged behind the body.
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const m = hero.poses[st.key], cy = -m.ay * .45;
    ctx.translate(-3, cy - 3); ctx.scale(1.03, 1.02); ctx.translate(0, -cy);
    drawPose(ctx, hero, st.key, a * .5, tint(hero, st.key, color));
    ctx.restore();

    // Afterimages on the snap: the wind-up fading out and a smear of the strike trailing behind.
    if (snapFx > 0) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      if (st.prev && hero.poses[st.prev]) drawPose(ctx, hero, st.prev, a * .45 * snapFx, tint(hero, st.prev, color));
      ctx.translate(-34 * snapFx, 0); drawPose(ctx, hero, st.key, a * .35 * snapFx, tint(hero, st.key, color));
      ctx.translate(-30 * snapFx, 0); drawPose(ctx, hero, st.key, a * .18 * snapFx, tint(hero, st.key, color));
      ctx.restore();
    }

    // Body: short cross-fade from the previous key.
    if (fade < 1) drawPose(ctx, hero, st.prev, a * (1 - fade));
    drawPose(ctx, hero, st.key, a * Math.min(1, fade * 1.6));

    // Hit flash at the start of a stagger.
    if (action === 'hurt' && s.hurt) {
      const f = clamp(1 - (time - st.actAt) / .12, 0, 1);
      if (f > 0) drawPose(ctx, hero, st.key, a * .6 * f, tint(hero, st.key, '#ffffff'));
    }
    ctx.restore();
    return true;
  }

  window.ChaosPoses = Object.freeze({ ready, drawHero, poses: P });
})();
