/* Entropy Corridor — procedural layered 2D skeletal characters (original vector artwork).
   Bones: pelvis → spine → neck → head; shoulders → upper arm → forearm → hand (+ weapon);
   hips → thigh → shin → foot. Hair, skirt, ribbons, wings and tail are spring-driven.
   Units: 1 unit = 1 world pixel before camera zoom; feet at (0,0), facing +x. */
(() => {
  'use strict';
  const TAU = Math.PI * 2, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t, ease = t => t * t * (3 - 2 * t);
  const dir = a => [Math.cos(a), Math.sin(a)], add = (p, v, k = 1) => [p[0] + v[0] * k, p[1] + v[1] * k];
  const OUT = '#1a1428';

  /* ---------- Character models ---------- */
  const MODELS = {
    deepseek: { hairLen: 80, hairW: 25, wavy: true, skirt: 'maid', skirtLen: 30, weapon: 'tide',
      c: { skin: '#ffe7dc', skinS: '#efbfae', hair: '#2d3d94', hairS: '#1b2462', hairTip: '#46d4f0', eye: '#2f7dff', eyeL: '#9fd6ff',
        top: '#27367f', topS: '#18215a', skirt: '#27367f', skirtS: '#18215a', apron: '#f8f6ff', apronS: '#c8c4e6', sleeve: '#27367f', sleeveS: '#18215a', cuff: '#f8f6ff',
        leg: '#f3f1ff', legS: '#c9c6e6', shoe: '#1f2c78', accent: '#2f8cff', blade: '#dffcff', edge: '#46d4f0', glow: '#46d4f0' } },
    claude: { hairLen: 104, hairW: 22, wavy: false, skirt: 'long', skirtLen: 58, weapon: 'sabre',
      c: { skin: '#ffe9df', skinS: '#f0c4b2', hair: '#f07a2a', hairS: '#c0521a', hairTip: '#ffb066', eye: '#d0701c', eyeL: '#ffc98a',
        top: '#fbf6ef', topS: '#ddd0bf', skirt: '#f6efe6', skirtS: '#d6c9b6', panel: '#2a1e24', corset: '#2a1e24', sleeve: '#fbf6ef', sleeveS: '#ddd0bf', cuff: '#fbf6ef',
        leg: '#f4ede4', legS: '#d6ccbf', shoe: '#f4ede4', sash: '#f07a2a', accent: '#ff8a2a', blade: '#fff3e0', edge: '#ff9a3c', glow: '#ff9a3c' } },
    gpt: { hairLen: 86, hairW: 21, wavy: false, skirt: 'gown', skirtLen: 60, weapon: 'great',
      c: { skin: '#fff0e8', skinS: '#f1cdbf', hair: '#ece8f6', hairS: '#aea6cc', hairTip: '#d9c8ff', eye: '#8a76ee', eyeL: '#d9cfff',
        top: '#fbfaff', topS: '#cfc7e6', skirt: '#fbfaff', skirtS: '#cdc5e4', sleeve: '#fbfaff', sleeveS: '#cfc7e6', cuff: '#9a93b8',
        leg: '#fff0e8', legS: '#f1cdbf', shoe: '#d8d2ea', horn: '#f3eff9', hornS: '#a49cc0', wing: '#f0ebfa', wingS: '#b2a8d4', accent: '#b48cff', blade: '#f6f2ff', edge: '#b48cff', glow: '#c8b2ff' } },
    qwen: { hairLen: 72, hairW: 20, wavy: false, skirt: 'robe', skirtLen: 56, weapon: 'fan',
      c: { skin: '#ffeade', skinS: '#f0c6b4', hair: '#4a74e8', hairS: '#2c48aa', hairTip: '#8aaaff', eye: '#3d6cff', eyeL: '#acc4ff',
        top: '#f4f2fb', topS: '#cfd2ea', skirt: '#f4f2fb', skirtS: '#cfd2ea', robe: '#23308a', robeS: '#151c5a', gold: '#e8c26a', sleeve: '#23308a', sleeveS: '#151c5a', cuff: '#e8c26a',
        leg: '#ffeade', legS: '#f0c6b4', shoe: '#2f4cc0', hat: '#1e2a78', accent: '#3f8cff', blade: '#f4f2fb', edge: '#ffd257', glow: '#ffd257' } }
  };

  /* ---------- Poses ---------- */
  // Angles in radians. Arms: S shoulder (0 = hanging, +forward/up), E elbow (+ bends forward), W wrist.
  // Legs: H hip (+ forward), K knee (+ bends back). lean (+ forward), head tilt, rx/ry root offset, wp weapon extra (+ blade up).
  const STANCE = { rx: 0, ry: 0, lean: .07, head: -.04, nS: .55, nE: 1.05, nW: 0, fS: -.18, fE: .45, nH: .2, nK: .26, fH: -.22, fK: .3, wp: .75, sq: 0 };
  const P = o => Object.assign({}, STANCE, o);
  const ACTIONS = {
    light1: [[0, P({})], [.22, P({ nS: 2.5, nE: .35, wp: 1.3, lean: -.06, rx: -2, fS: .4 })], [.4, P({ nS: 1.35, nE: .08, wp: .15, lean: .18, rx: 6 })], [.58, P({ nS: .25, nE: .25, wp: -1.0, lean: .3, rx: 9, nH: .5, nK: .35, fH: -.5 })], [1, P({ lean: .12, rx: 5 })]],
    light2: [[0, P({ nS: .25, wp: -1, lean: .2, rx: 6 })], [.2, P({ nS: -.35, nE: .6, wp: -1.6, lean: .12, rx: 4 })], [.42, P({ nS: 1.7, nE: .05, wp: .45, lean: .05, rx: 10 })], [.6, P({ nS: 2.6, nE: .2, wp: 1.3, lean: -.08, rx: 12, nH: .45, fH: -.45 })], [1, P({ rx: 8 })]],
    light3: [[0, P({ rx: 8 })], [.24, P({ nS: 1.15, nE: 1.9, wp: 2.6, lean: -.12, rx: 4, fS: .9, fE: 1.2 })], [.42, P({ nS: 1.55, nE: 0, wp: 0, lean: .32, rx: 16, nH: .7, nK: .45, fH: -.6, fK: .2, fS: -.6 })], [.62, P({ nS: .85, nE: .3, wp: -1.2, lean: .28, rx: 18, nH: .6, nK: .5, fH: -.55 })], [1, P({ rx: 14 })]],
    heavy: [[0, P({})], [.3, P({ nS: 2.95, nE: .3, wp: 1.7, fS: 2.6, fE: .4, lean: -.18, ry: 3, nH: .1, nK: .5, fH: -.3, fK: .6 })], [.44, P({ nS: .35, nE: 0, wp: -.55, fS: .6, lean: .5, ry: 10, rx: 14, nH: .85, nK: .6, fH: -.75, fK: .25, sq: .5 })], [.7, P({ nS: .3, nE: .05, wp: -.6, fS: .5, lean: .45, ry: 9, rx: 14, nH: .85, nK: .6, fH: -.75, fK: .25 })], [1, P({ rx: 10 })]],
    launcher: [[0, P({})], [.25, P({ nS: -.4, nE: .3, wp: -1.7, lean: .3, ry: 12, nH: .6, nK: 1.0, fH: -.3, fK: 1.0, sq: .5 })], [.45, P({ nS: 2.9, nE: .1, wp: 1.5, lean: -.22, ry: -8, rx: 6, nH: .9, nK: .9, fH: -.2, fK: .2, fS: -.8 })], [.7, P({ nS: 2.7, nE: .2, wp: 1.3, lean: -.15, ry: -6, rx: 6, nH: .7, nK: 1.1, fH: .1, fK: .8 })], [1, P({ nS: 1.4, wp: .6 })]],
    dive: [[0, P({ nS: 2.6, nE: .3, wp: 1.5, lean: -.1, nH: .8, nK: 1.4, fH: .4, fK: 1.2 })], [.3, P({ nS: 2.9, nE: .2, wp: 1.8, lean: -.2, nH: .9, nK: 1.5, fH: .5, fK: 1.4 })], [.5, P({ nS: .3, nE: 0, wp: -1.55, lean: .55, nH: .3, nK: .5, fH: -.2, fK: .4 })], [1, P({ nS: .4, wp: -1.4, lean: .4 })]],
    dash: [[0, P({ lean: .75, ry: 12, nS: -.7, nE: .2, wp: -.5, fS: -1.1, fE: .2, nH: 1.0, nK: 1.1, fH: -1.0, fK: .4 })], [1, P({ lean: .7, ry: 11, nS: -.75, nE: .25, wp: -.45, fS: -1.1, fE: .2, nH: .9, nK: 1.0, fH: -.95, fK: .4 })]],
    skill: [[0, P({})], [.22, P({ nS: .15, nE: 2.0, wp: .55, fS: 1.0, fE: 1.3, lean: -.1, rx: -4, nH: .1, nK: .5, fH: -.4, fK: .5 })], [.4, P({ nS: 1.55, nE: 0, wp: 0, fS: 1.45, fE: .1, lean: .38, rx: 18, nH: .9, nK: .5, fH: -.8, fK: .2 })], [.75, P({ nS: 1.5, nE: .05, wp: .05, fS: 1.4, fE: .15, lean: .35, rx: 18, nH: .9, nK: .5, fH: -.8, fK: .2 })], [1, P({ rx: 12 })]],
    ultimate: [[0, P({})], [.25, P({ nS: 3.05, nE: .15, wp: 1.6, fS: 2.95, fE: .2, lean: -.2, ry: -4, head: -.25, nH: .15, nK: .15, fH: -.15, fK: .2 })], [.5, P({ nS: 3.05, nE: .15, wp: 1.6, fS: 2.95, fE: .2, lean: -.22, ry: -6, head: -.3, nH: .15, nK: .15, fH: -.15, fK: .2 })], [.62, P({ nS: .3, nE: 0, wp: -.7, fS: .4, lean: .55, ry: 10, rx: 16, nH: .9, nK: .65, fH: -.8, fK: .25, sq: .6 })], [.88, P({ nS: .3, nE: .05, wp: -.7, fS: .4, lean: .5, ry: 9, rx: 16, nH: .9, nK: .65, fH: -.8, fK: .25 })], [1, P({ rx: 12 })]],
    hurt: [[0, P({ lean: -.4, head: -.35, nS: -.6, nE: .9, fS: .9, fE: .4, ry: 3, rx: -6, nH: -.25, nK: .4, fH: .35, fK: .3 })], [1, P({ lean: -.2, head: -.15, nS: .1, nE: .8, fS: .3, ry: 1, rx: -4 })]],
    jump: [[0, P({ lean: .1, nS: 1.0, nE: .7, wp: .9, fS: -.7, fE: .6, nH: 1.0, nK: 1.45, fH: .35, fK: 1.0, ry: -2 })], [1, P({ lean: .12, nS: 1.1, nE: .6, wp: 1.0, fS: -.8, fE: .5, nH: .9, nK: 1.3, fH: .25, fK: 1.1 })]],
    fall: [[0, P({ lean: .03, nS: 1.3, nE: .4, wp: .7, fS: .7, fE: .3, nH: .3, nK: .35, fH: -.2, fK: .55 })], [1, P({ lean: .03, nS: 1.4, nE: .35, wp: .6, fS: .8, fE: .3, nH: .25, nK: .3, fH: -.25, fK: .6 })]]
  };
  ACTIONS.slam = ACTIONS.heavy;
  // Fan wielders (Qwen) cast with an open palm: different weapon carriage, same skeleton.
  const FIELDS = Object.keys(STANCE);
  function sampleAction(name, phase) {
    const keys = ACTIONS[name]; if (!keys) return null;
    let i = 0; while (i < keys.length - 2 && phase > keys[i + 1][0]) i++;
    const [t0, a] = keys[i], [t1, b] = keys[Math.min(i + 1, keys.length - 1)], k = t1 > t0 ? ease(clamp((phase - t0) / (t1 - t0), 0, 1)) : 1;
    const out = {}; for (const f of FIELDS) out[f] = lerp(a[f], b[f], k); return out;
  }
  function locomotion(name, time, speed) {
    if (name === 'run') {
      const ph = time * 11.5, s = Math.sin(ph), c = Math.cos(ph);
      return P({ lean: .3, rx: 2, ry: 2 - Math.abs(s) * 4, head: -.08, nH: .8 * s, fH: -.8 * s, nK: .25 + Math.max(0, -c) * 1.3, fK: .25 + Math.max(0, c) * 1.3, nS: .7 - .35 * s, nE: 1.1, wp: .5, fS: .55 * s, fE: .7 });
    }
    // Idle: breathing, weight shift, weapon sway.
    const b = Math.sin(time * 2.4), w = Math.sin(time * 1.1);
    return P({ ry: b * .8, lean: .07 + b * .015, head: -.04 + Math.sin(time * 1.3) * .03, nS: .55 + w * .04, wp: .75 + Math.sin(time * 1.7) * .06, fS: -.18 - b * .03, nK: .26 + b * .03, fK: .3 + b * .03 });
  }

  /* ---------- Forward kinematics ---------- */
  function solve(p) {
    const T = -Math.PI / 2 + p.lean, sq = p.sq || 0;
    const pelvis = [p.rx, -76 + p.ry + sq * 4];
    const up = dir(T), side = dir(T + Math.PI / 2);
    const chest = add(pelvis, up, 32 - sq * 2);
    const neck = add(chest, up, 6);
    const headA = T + p.head, head = add(neck, dir(headA), 13);
    const shN = add(add(chest, side, 6), up, -3), shF = add(add(chest, side, -8), up, -3);
    const uN = T + Math.PI - p.nS, fN = uN - p.nE, uF = T + Math.PI - p.fS, fF = uF - p.fE;
    const elN = add(shN, dir(uN), 25), haN = add(elN, dir(fN), 23), elF = add(shF, dir(uF), 25), haF = add(elF, dir(fF), 23);
    const hipN = add(pelvis, side, 3), hipF = add(pelvis, side, -5);
    const tN = T + Math.PI - p.nH, sN = tN + p.nK, tF = T + Math.PI - p.fH, sF = tF + p.fK;
    const kN = add(hipN, dir(tN), 38), aN = add(kN, dir(sN), 36), kF = add(hipF, dir(tF), 38), aF = add(kF, dir(sF), 36);
    const weaponA = fN - p.nW - p.wp;
    return { T, up, side, pelvis, chest, neck, head, headA, shN, shF, elN, elF, haN, haF, uN, fN, uF, fF, hipN, hipF, kN, kF, aN, aF, tN, sN, tF, sF, weaponA };
  }

  /* ---------- Drawing helpers ---------- */
  let FLAT = null; // when set, every fill uses this colour (afterimages / hit flash)
  const fillC = c => FLAT || c;
  function limb(g, a, b, w0, w1, col, shade, outline = true) {
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), n = [-Math.sin(ang), Math.cos(ang)];
    g.beginPath();
    g.moveTo(a[0] + n[0] * w0, a[1] + n[1] * w0); g.lineTo(b[0] + n[0] * w1, b[1] + n[1] * w1);
    g.arc(b[0], b[1], w1, ang + Math.PI / 2, ang - Math.PI / 2, true);
    g.lineTo(a[0] - n[0] * w0, a[1] - n[1] * w0);
    g.arc(a[0], a[1], w0, ang - Math.PI / 2, ang + Math.PI / 2, true); g.closePath();
    g.fillStyle = fillC(col); g.fill();
    if (!FLAT && shade) {
      // Cel shadow on the trailing half.
      g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.lineTo(b[0] - n[0] * w1, b[1] - n[1] * w1); g.lineTo(a[0] - n[0] * w0, a[1] - n[1] * w0); g.closePath();
      g.fillStyle = shade; g.fill();
    }
    if (outline && !FLAT) { g.beginPath(); g.moveTo(a[0] + n[0] * w0, a[1] + n[1] * w0); g.lineTo(b[0] + n[0] * w1, b[1] + n[1] * w1); g.arc(b[0], b[1], w1, ang + Math.PI / 2, ang - Math.PI / 2, true); g.lineTo(a[0] - n[0] * w0, a[1] - n[1] * w0); g.arc(a[0], a[1], w0, ang - Math.PI / 2, ang + Math.PI / 2, true); g.closePath(); g.strokeStyle = OUT; g.lineWidth = 1.1; g.stroke(); }
  }
  // A two-segment limb drawn as one piece: dark outline pass first, then fills, so joints have no seams.
  function capsule(g, a, b, w0, w1) {
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), n = [-Math.sin(ang), Math.cos(ang)];
    g.beginPath(); g.moveTo(a[0] + n[0] * w0, a[1] + n[1] * w0); g.lineTo(b[0] + n[0] * w1, b[1] + n[1] * w1);
    g.arc(b[0], b[1], w1, ang + Math.PI / 2, ang - Math.PI / 2, true); g.lineTo(a[0] - n[0] * w0, a[1] - n[1] * w0);
    g.arc(a[0], a[1], w0, ang - Math.PI / 2, ang + Math.PI / 2, true); g.closePath();
  }
  function chain(g, segs) {
    // segs: [a, b, w0, w1, fill, shade]
    if (!FLAT) { g.fillStyle = OUT; for (const [a, b, w0, w1] of segs) { capsule(g, a, b, w0 + 1.1, w1 + 1.1); g.fill(); } }
    for (const [a, b, w0, w1, col] of segs) { capsule(g, a, b, w0, w1); g.fillStyle = fillC(col); g.fill(); }
    if (FLAT) return;
    for (const [a, b, w0, w1, , shade] of segs) {
      if (!shade) continue;
      const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), n = [-Math.sin(ang), Math.cos(ang)];
      g.beginPath(); g.moveTo(a[0] - n[0] * w0 * .15, a[1] - n[1] * w0 * .15); g.lineTo(b[0] - n[0] * w1 * .15, b[1] - n[1] * w1 * .15); g.lineTo(b[0] - n[0] * w1, b[1] - n[1] * w1); g.lineTo(a[0] - n[0] * w0, a[1] - n[1] * w0); g.closePath();
      g.fillStyle = shade; g.fill();
    }
  }
  function shape(g, pts, col, shade, smooth = true) {
    g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
    if (smooth) { for (let i = 1; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; g.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2); } }
    else for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
    g.closePath(); g.fillStyle = fillC(col); g.fill();
    if (!FLAT) { g.strokeStyle = OUT; g.lineWidth = 1.1; g.stroke(); }
    return g;
  }
  function local(g, origin, angle, fn) { g.save(); g.translate(origin[0], origin[1]); g.rotate(angle); fn(g); g.restore(); }

  /* ---------- Body parts ---------- */
  function drawLeg(g, m, hip, knee, ankle, shinA, near) {
    const c = m.c, dim = near ? 0 : 1;
    const legC = dim ? c.legS : c.leg;
    chain(g, [[hip, knee, 7.6, 5.2, legC, dim ? null : c.legS], [knee, ankle, 5.2, 3.4, legC, dim ? null : c.legS]]);
    // Shoe / boot.
    local(g, ankle, shinA - Math.PI / 2, s => {
      const boot = m.skirt === 'long';
      if (boot) { s.beginPath(); s.moveTo(-3.6, -16); s.lineTo(3.6, -16); s.lineTo(3.4, -1); s.lineTo(-3.4, -1); s.closePath(); s.fillStyle = fillC(dim ? c.legS : c.shoe); s.fill(); if (!FLAT) { s.strokeStyle = OUT; s.lineWidth = 1; s.stroke(); s.strokeStyle = c.sash; s.lineWidth = .8; for (let y = -13; y < -2; y += 3.5) { s.beginPath(); s.moveTo(-2.4, y); s.lineTo(2.4, y + 1.6); s.stroke(); } } }
      shape(s, [[-3.6, -2], [4, -2.6], [10.5, -.6], [11, 1.8], [-3.8, 2]], dim ? c.legS : c.shoe, null, false);
    });
  }
  function drawArm(g, m, sh, el, ha, uA, fA, near) {
    const c = m.c, robe = m.skirt === 'robe';
    const sleeve = near ? c.sleeve : c.sleeveS;
    const handC = near ? c.skin : c.skinS, wrist = add(el, dir(fA), 20);
    if (m.weapon === 'great') {
      // GPT: bare arm with a detached gauze sleeve on the forearm.
      chain(g, [[sh, el, 4.6, 3.6, near ? c.skin : c.skinS, near ? c.skinS : null], [el, ha, 3.6, 2.8, handC, null]]);
      chain(g, [[add(el, dir(fA), 3), wrist, 4.4, 5.2, sleeve, near ? c.sleeveS : null]]);
    } else if (robe) {
      // Qwen: wide hanging robe sleeve flaring from the elbow.
      chain(g, [[sh, el, 5.6, 5, sleeve, near ? c.sleeveS : null], [el, ha, 2.8, 2.4, handC, null]]);
      const w0 = add(el, dir(fA), 2), w1 = add(wrist, [0, 1], 6);
      shape(g, [add(w0, dir(fA - Math.PI / 2), 5), add(w0, dir(fA + Math.PI / 2), 5), add(w1, dir(fA + Math.PI / 2), 8), [w1[0], w1[1] + 6], add(w1, dir(fA - Math.PI / 2), 7)], sleeve, null);
      if (!FLAT) { g.strokeStyle = c.gold; g.lineWidth = 1.2; g.beginPath(); g.moveTo(...add(w1, dir(fA + Math.PI / 2), 8)); g.lineTo(w1[0], w1[1] + 6); g.lineTo(...add(w1, dir(fA - Math.PI / 2), 7)); g.stroke(); }
    } else {
      chain(g, [[sh, el, 4.8, 4, sleeve, near ? c.sleeveS : null], [el, ha, 4, 3, sleeve, near ? c.sleeveS : null]]);
      if (!FLAT) { g.save(); g.translate(...wrist); g.rotate(fA); g.fillStyle = c.cuff; g.fillRect(-2, -4.2, 4, 8.4); g.strokeStyle = OUT; g.lineWidth = .8; g.strokeRect(-2, -4.2, 4, 8.4); g.restore(); }
    }
    // Hand.
    g.beginPath(); g.ellipse(ha[0], ha[1], 3.2, 2.6, fA, 0, TAU); g.fillStyle = fillC(handC); g.fill(); if (!FLAT) { g.strokeStyle = OUT; g.lineWidth = .9; g.stroke(); }
  }
  function drawTorso(g, m, j, time) {
    const c = m.c;
    local(g, j.chest, j.T + Math.PI / 2, s => {
      // Local: chest at (0,0), pelvis at (0, 32). x+ toward the facing side.
      const top = m.skirt === 'robe' ? c.top : c.top;
      // Shoulders, bust, cinched waist and hips in 3/4 view.
      s.beginPath(); s.moveTo(-4, -4.5); s.quadraticCurveTo(-13, -3, -13, 2); s.quadraticCurveTo(-13, 10, -10.5, 13); s.quadraticCurveTo(-7.5, 19, -8, 24); s.quadraticCurveTo(-10.5, 29, -10.5, 34);
      s.lineTo(10.5, 34); s.quadraticCurveTo(10, 28, 7.5, 24); s.quadraticCurveTo(7, 19, 10.5, 13); s.quadraticCurveTo(14, 8, 13, 2); s.quadraticCurveTo(13, -3, 4, -4.5); s.closePath();
      s.fillStyle = fillC(top); s.fill(); if (!FLAT) { s.strokeStyle = OUT; s.lineWidth = 1.1; s.stroke(); }
      if (!FLAT) {
        s.beginPath(); s.moveTo(-13, 2); s.quadraticCurveTo(-13, 10, -10.5, 13); s.quadraticCurveTo(-7.5, 19, -8, 24); s.lineTo(-3, 24); s.quadraticCurveTo(-5, 14, -6, 2); s.closePath(); s.fillStyle = c.topS; s.fill();
        s.strokeStyle = c.topS; s.lineWidth = .9; s.beginPath(); s.moveTo(-6, 11); s.quadraticCurveTo(0, 14, 7, 10); s.stroke();
        if (m.skirt === 'maid') {
          // Apron bib with frill edge, collar and blue bow.
          shape(s, [[-5.5, 1], [5.5, 1], [6, 24], [-6, 24]], c.apron);
          s.fillStyle = c.apronS; s.fillRect(-5.5, 1, 2, 23);
          s.fillStyle = c.apron; for (let y = 2; y < 24; y += 3) { s.beginPath(); s.arc(-6.2, y, 1.3, 0, TAU); s.arc(6.2, y, 1.3, 0, TAU); s.fill(); }
          s.fillStyle = c.accent; s.beginPath(); s.moveTo(0, -1); s.lineTo(-5, -4); s.lineTo(-5, 2); s.closePath(); s.fill(); s.beginPath(); s.moveTo(0, -1); s.lineTo(5, -4); s.lineTo(5, 2); s.closePath(); s.fill();
          s.fillStyle = '#ffd257'; s.fillRect(-1, -2, 2, 2);
          s.fillStyle = c.apron; s.fillRect(-8, 22, 16, 3.5);
        } else if (m.skirt === 'long') {
          // Claude: ruffled jabot, black corset with laces, orange brooch.
          s.fillStyle = c.corset; s.beginPath(); s.moveTo(-7.5, 14); s.lineTo(7.5, 14); s.lineTo(8.5, 32); s.lineTo(-8.5, 32); s.closePath(); s.fill();
          s.strokeStyle = c.sash; s.lineWidth = .7; for (let y = 16; y < 31; y += 3) { s.beginPath(); s.moveTo(-1.5, y); s.lineTo(1.5, y + 1.5); s.moveTo(1.5, y); s.lineTo(-1.5, y + 1.5); s.stroke(); }
          s.fillStyle = '#fffaf3'; for (let y = 0; y < 12; y += 2.5) { s.beginPath(); s.ellipse(0, y, 3.2 - y * .1, 1.6, 0, 0, TAU); s.fill(); }
          s.fillStyle = c.corset; s.fillRect(-1, -3, 2, 7); s.fillStyle = c.accent; s.beginPath(); s.arc(0, 4, 2.2, 0, TAU); s.fill(); s.fillStyle = '#ffd257'; s.beginPath(); s.arc(0, 4, .9, 0, TAU); s.fill();
        } else if (m.skirt === 'gown') {
          // GPT: halter bodice with silver filigree.
          s.strokeStyle = c.cuff; s.lineWidth = .8; s.beginPath(); s.moveTo(-6, 2); s.quadraticCurveTo(0, 12, 6, 2); s.stroke();
          s.beginPath(); s.moveTo(0, 6); s.lineTo(0, 30); s.stroke(); for (let y = 12; y < 30; y += 6) { s.beginPath(); s.arc(0, y, 1.4, 0, TAU); s.stroke(); }
          s.fillStyle = c.accent; s.beginPath(); s.arc(0, 2, 1.6, 0, TAU); s.fill();
          s.fillStyle = c.cuff; for (let x = -8; x <= 8; x += 2.5) { s.beginPath(); s.arc(x, 31, .9, 0, TAU); s.fill(); }
        } else {
          // Qwen: white qipao front, navy robe lapels with gold trim, frog buttons.
          s.fillStyle = c.robe; s.beginPath(); s.moveTo(-11, 6); s.lineTo(-9, -2); s.lineTo(-4, -2); s.lineTo(-6, 33); s.lineTo(-8.5, 33); s.closePath(); s.fill();
          s.beginPath(); s.moveTo(11, 6); s.lineTo(9, -2); s.lineTo(4, -2); s.lineTo(6, 33); s.lineTo(8.5, 33); s.closePath(); s.fill();
          s.strokeStyle = c.gold; s.lineWidth = .9; s.beginPath(); s.moveTo(-4, -2); s.lineTo(-6, 33); s.moveTo(4, -2); s.lineTo(6, 33); s.stroke();
          s.strokeStyle = '#1e2a78'; s.lineWidth = .8; for (let y = 4; y < 24; y += 5) { s.beginPath(); s.moveTo(-2, y); s.lineTo(2, y); s.stroke(); }
          s.fillStyle = c.accent; s.fillRect(-6, 22, 12, 3); s.fillStyle = c.gold; s.beginPath(); s.arc(0, 23.5, 1.6, 0, TAU); s.fill();
        }
      }
    });
  }
  // Skirt from the waist; hem points take spring offsets so cloth trails and flutters.
  function drawSkirt(g, m, j, sp, time) {
    const c = m.c, L = m.skirtLen;
    const waist = add(j.pelvis, j.up, 4), side = j.side;
    const flare = m.skirt === 'maid' ? 17 : m.skirt === 'gown' ? 15 : m.skirt === 'robe' ? 14 : 13;
    const legSpread = clamp((j.kN[0] - j.kF[0]) * .25, -8, 12);
    const hemY = L + 2, sway = sp.skirt, flutter = Math.sin(time * 9) * Math.min(3, Math.abs(sway) * .2);
    const W = (x, y) => add(add(waist, side, x), j.up, -y);
    const pts = [W(-8, 0), W(8, 0), W(flare + legSpread * .5 + sway * .3, hemY * .55), W(flare + legSpread + sway * .9 + flutter, hemY), W(-flare - legSpread * .3 + sway * .9 - flutter, hemY + 1), W(-flare + sway * .3, hemY * .55)];
    // Gravity keeps the hem below the waist even when the torso leans.
    for (let i = 2; i < pts.length; i++) pts[i][1] = Math.max(pts[i][1], waist[1] + 6);
    const base = m.skirt === 'robe' ? c.robe : c.skirt, shade = m.skirt === 'robe' ? c.robeS : c.skirtS;
    shape(g, pts, base);
    if (FLAT) return;
    // Shade fold on the back half + hem trims per costume.
    g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); g.lineTo(pts[5][0], pts[5][1]); g.lineTo(pts[4][0], pts[4][1]); g.lineTo(lerp(pts[4][0], pts[3][0], .35), lerp(pts[4][1], pts[3][1], .35)); g.closePath(); g.fillStyle = shade; g.fill();
    const hem = (k, col, w) => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(lerp(pts[4][0], pts[5][0], k), lerp(pts[4][1], pts[5][1], k)); g.lineTo(lerp(pts[3][0], pts[2][0], k), lerp(pts[3][1], pts[2][1], k)); g.stroke(); };
    if (m.skirt === 'maid') {
      // Apron panel and scalloped white petticoat frills.
      const a0 = lerp(pts[0][0], pts[1][0], .25), a1 = lerp(pts[0][0], pts[1][0], .75);
      shape(g, [[a0, pts[0][1]], [a1, pts[1][1]], [lerp(pts[3][0], pts[4][0], .2), pts[3][1] - 4], [lerp(pts[3][0], pts[4][0], .8), pts[4][1] - 4]], c.apron);
      g.fillStyle = c.apron; const n = 9; for (let i = 0; i <= n; i++) { const x = lerp(pts[4][0], pts[3][0], i / n), y = lerp(pts[4][1], pts[3][1], i / n); g.beginPath(); g.arc(x, y + 1.5, 2.4, 0, TAU); g.fill(); }
      hem(.18, '#ffffff', 1.2);
    } else if (m.skirt === 'long') {
      // Black side panels and the orange sash ribbon.
      g.fillStyle = c.panel; g.beginPath(); g.moveTo(pts[1][0], pts[1][1]); g.lineTo(pts[2][0], pts[2][1]); g.lineTo(pts[3][0], pts[3][1]); g.lineTo(lerp(pts[3][0], pts[4][0], .22), lerp(pts[3][1], pts[4][1], .22)); g.lineTo(lerp(pts[1][0], pts[0][0], .2), pts[1][1]); g.closePath(); g.fill();
      g.strokeStyle = c.sash; g.lineWidth = 4.5; g.beginPath(); g.moveTo(lerp(pts[0][0], pts[1][0], .62), pts[0][1]); g.quadraticCurveTo(lerp(pts[2][0], pts[5][0], .4) + sway * .4, lerp(pts[2][1], pts[5][1], .5), lerp(pts[3][0], pts[4][0], .38) + sway, pts[3][1] + 4); g.stroke();
      hem(.06, '#e8a060', 1.2);
    } else if (m.skirt === 'gown') {
      // Layered translucent ruffles.
      g.globalAlpha = .5; g.fillStyle = '#ffffff'; for (let k = 1; k <= 3; k++) { const t = k / 4; g.beginPath(); g.moveTo(lerp(pts[5][0], pts[4][0], t), lerp(pts[5][1], pts[4][1], t)); g.quadraticCurveTo(lerp(waist[0], waist[0] + sway, t), lerp(pts[5][1], pts[4][1], t) + 3, lerp(pts[2][0], pts[3][0], t), lerp(pts[2][1], pts[3][1], t)); g.lineTo(lerp(pts[2][0], pts[3][0], t), lerp(pts[2][1], pts[3][1], t) + 2); g.lineTo(lerp(pts[5][0], pts[4][0], t), lerp(pts[5][1], pts[4][1], t) + 2); g.fill(); }
      g.globalAlpha = 1; hem(.04, c.cuff, 1);
    } else {
      // Qwen: white dress panel down the middle + gold robe trim + tassels.
      shape(g, [[lerp(pts[0][0], pts[1][0], .3), pts[0][1]], [lerp(pts[0][0], pts[1][0], .7), pts[1][1]], [lerp(pts[3][0], pts[4][0], .3), pts[3][1]], [lerp(pts[3][0], pts[4][0], .7), pts[4][1]]], c.skirt, null, false);
      hem(.05, c.gold, 1.4);
      for (const k of [.12, .88]) { const x = lerp(pts[4][0], pts[3][0], k), y = lerp(pts[4][1], pts[3][1], k); g.strokeStyle = c.accent; g.lineWidth = 1.6; g.beginPath(); g.moveTo(x, y); g.lineTo(x + sway * .2, y + 8); g.stroke(); }
    }
  }
  // Long back hair: tapered sheet hanging from the scalp, tips driven by a spring.
  function drawBackHair(g, m, j, sp, time) {
    const c = m.c, h = j.head, L = m.hairLen, W = m.hairW, sx = sp.hairX, sy = sp.hairY;
    // Volume: widest just below the shoulders, tapering to the tips; wavy hair ripples along both edges.
    const left = [h[0] - W * .55, h[1] - 8], right = [h[0] + W * .5, h[1] - 8];
    const pts = [left];
    const n = 7, prof = t => Math.sin(Math.min(1, t * 1.6 + .25) * Math.PI * .5) * (1 - t * .35);
    for (let i = 1; i <= n; i++) { const t = i / n, wav = m.wavy ? Math.sin(t * 8 + time * 2.4) * 3.2 : Math.sin(t * 3 + time * 1.6) * .9; pts.push([h[0] - W * prof(t) - 2 + sx * t * t + wav, h[1] + L * t + sy * t * t]); }
    for (let i = n; i >= 1; i--) { const t = i / n, wav = m.wavy ? Math.sin(t * 8 + time * 2.4 + 1.3) * 3.2 : Math.sin(t * 3 + time * 1.6 + 1) * .9; pts.push([h[0] + W * prof(t) * .75 + sx * t * t + wav - t * 3, h[1] + L * t + sy * t * t - 3]); }
    pts.push(right);
    const grad = FLAT ? null : g.createLinearGradient(0, h[1], 0, h[1] + L);
    if (grad) { grad.addColorStop(0, c.hairS); grad.addColorStop(.55, c.hair); grad.addColorStop(1, c.hairTip); }
    g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) { const p = pts[i], q = pts[Math.min(pts.length - 1, i + 1)]; g.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2); }
    g.closePath(); g.fillStyle = FLAT || grad; g.fill();
    if (FLAT) return;
    g.strokeStyle = OUT; g.lineWidth = 1.1; g.stroke();
    // Strand lines.
    g.strokeStyle = c.hairS; g.lineWidth = .8; for (let k = 0; k < 4; k++) { const off = (k - 1.5) * W * .35; g.beginPath(); g.moveTo(h[0] + off * .5, h[1]); g.quadraticCurveTo(h[0] + off + sx * .3, h[1] + L * .5, h[0] + off + sx * .8 - 2, h[1] + L * .85 + sy * .6); g.stroke(); }
    if (m.weapon === 'fan') {
      // Qwen's twin braids hang in front later; here just a ribbon tie.
      g.fillStyle = c.accent; g.beginPath(); g.arc(h[0] - W * .4 + sx * .2, h[1] + L * .55, 2.2, 0, TAU); g.fill();
    }
  }
  function drawHead(g, m, j, sp, time, blink) {
    const c = m.c;
    local(g, j.head, j.headA + Math.PI / 2, s => {
      s.scale(1.12, 1.12); // slightly larger anime head keeps the face readable at gameplay scale
      // Accessories behind the head.
      if (m.weapon === 'great') {
        // Ram horns curling back.
        for (const [x, k] of [[-7, -1], [6, 1]]) { s.beginPath(); s.moveTo(x, -8); s.bezierCurveTo(x - 6 * k * -1 + (k < 0 ? -8 : 8), -18, x + (k < 0 ? -14 : 12), -22, x + (k < 0 ? -10 : 9), -12); s.bezierCurveTo(x + (k < 0 ? -9 : 7), -16, x + (k < 0 ? -4 : 4), -14, x + (k < 0 ? 2 : -1), -9); s.closePath(); s.fillStyle = fillC(c.horn); s.fill(); if (!FLAT) { s.strokeStyle = OUT; s.lineWidth = 1; s.stroke(); s.strokeStyle = c.hornS; s.lineWidth = .7; for (let t = 0; t < 3; t++) { s.beginPath(); s.arc(x + (k < 0 ? -6 : 5), -14, 3 + t * 1.6, 0, Math.PI); s.stroke(); } } }
      }
      // Hair cap behind face.
      s.beginPath(); s.ellipse(-.5, -1.5, 13, 13.5, 0, 0, TAU); s.fillStyle = fillC(c.hair); s.fill(); if (!FLAT) { s.strokeStyle = OUT; s.lineWidth = 1.1; s.stroke(); }
      // Face (3/4 view toward +x).
      s.beginPath(); s.moveTo(-10, -1); s.bezierCurveTo(-10, 6, -6, 11, 1.5, 12.8); s.bezierCurveTo(6, 11, 10, 6, 10.5, -1); s.bezierCurveTo(10, -9, -10, -9, -10, -1); s.closePath();
      s.fillStyle = fillC(c.skin); s.fill(); if (FLAT) return;
      s.strokeStyle = OUT; s.lineWidth = 1; s.stroke();
      s.fillStyle = c.skinS; s.beginPath(); s.moveTo(-10, 0); s.bezierCurveTo(-9.5, 6, -6, 10, -1, 12.3); s.bezierCurveTo(-5, 8, -7, 4, -7, -1); s.closePath(); s.fill();
      if (m.weapon === 'great') { s.fillStyle = c.skin; s.beginPath(); s.moveTo(9.5, 1); s.lineTo(16, -4); s.lineTo(10.5, 4); s.closePath(); s.fill(); s.strokeStyle = OUT; s.lineWidth = .8; s.stroke(); }
      // Eyes: large anime irises with highlights; the far eye is foreshortened.
      for (const [ex, k] of [[4.6, 1], [-3.6, .72]]) {
        s.save(); s.translate(ex, 2.6); s.scale(k, 1);
        if (blink) { s.strokeStyle = '#2a1a3a'; s.lineWidth = 1.3; s.beginPath(); s.arc(0, -.5, 2.6, .2, Math.PI - .2); s.stroke(); }
        else {
          s.fillStyle = '#ffffff'; s.beginPath(); s.ellipse(0, .2, 2.7, 3.4, 0, 0, TAU); s.fill();
          const ig = s.createLinearGradient(0, -3, 0, 3.4); ig.addColorStop(0, '#1d1638'); ig.addColorStop(.45, c.eye); ig.addColorStop(1, c.eyeL);
          s.fillStyle = ig; s.beginPath(); s.ellipse(.3, .5, 2.2, 3, 0, 0, TAU); s.fill();
          s.fillStyle = '#120c22'; s.beginPath(); s.ellipse(.4, .2, 1, 1.5, 0, 0, TAU); s.fill();
          s.fillStyle = '#ffffff'; s.beginPath(); s.arc(-.6, -1, .95, 0, TAU); s.fill(); s.beginPath(); s.arc(1, 1.8, .45, 0, TAU); s.fill();
          s.strokeStyle = '#1d1430'; s.lineWidth = 1.5; s.beginPath(); s.moveTo(-3.1, -2.4); s.quadraticCurveTo(0, -4.4, 3.2, -2.8); s.stroke();
          s.lineWidth = .9; s.beginPath(); s.moveTo(3.1, -2.8); s.lineTo(3.9, -3.6); s.stroke();
        }
        s.restore();
      }
      // Mouth and blush.
      s.strokeStyle = '#a24c62'; s.lineWidth = .8; s.beginPath(); s.moveTo(1.8, 8.6); s.quadraticCurveTo(3, 9.4, 4.2, 8.5); s.stroke();
      s.fillStyle = '#ff9fb033'; s.beginPath(); s.ellipse(6.5, 6, 2.4, 1.1, 0, 0, TAU); s.ellipse(-5, 6, 2, 1, 0, 0, TAU); s.fill();
      // Bangs: jagged fringe over the forehead, side locks framing the face.
      const hs = sp.hairX * .08;
      s.fillStyle = c.hair; s.beginPath(); s.moveTo(-12.5, -3); s.lineTo(-13, -10); s.quadraticCurveTo(0, -18, 12.5, -9);
      const fringe = [[11.5, -2.5], [9, -6], [7.5, .2], [4.5, -5.2], [2.5, -.4], [0, -5.6], [-2.6, -.8], [-4.8, -5.4], [-7, -.6], [-9.4, -5], [-11.5, -1]];
      for (const [x, y] of fringe) s.lineTo(x + hs, y); s.closePath(); s.fill(); s.strokeStyle = OUT; s.lineWidth = 1; s.stroke();
      s.fillStyle = c.hairS; s.beginPath(); s.moveTo(-12, -5); s.quadraticCurveTo(-6, -15, 6, -14); s.quadraticCurveTo(-4, -11, -9, -2); s.closePath(); s.fill();
      s.fillStyle = '#ffffff55'; s.beginPath(); s.ellipse(-3, -11, 5, 1.4, -.25, 0, TAU); s.fill();
      for (const [x0, k] of [[10.5, 1], [-11.5, -1]]) { s.fillStyle = c.hair; s.beginPath(); s.moveTo(x0, -4); s.quadraticCurveTo(x0 + k * 2.5 + hs * 2, 8, x0 + k * .5 + hs * 4, 17); s.lineTo(x0 - k * 2.5 + hs * 3, 9); s.quadraticCurveTo(x0 - k * 2, 2, x0 - k * 2, -4); s.closePath(); s.fill(); s.strokeStyle = OUT; s.lineWidth = .9; s.stroke(); }
      // Character accessories.
      if (m.skirt === 'maid') {
        s.fillStyle = '#ffffff'; s.beginPath(); s.moveTo(-11, -11); s.quadraticCurveTo(0, -18.5, 11, -11); s.lineTo(10, -9); s.quadraticCurveTo(0, -16, -10, -9); s.closePath(); s.fill(); s.strokeStyle = OUT; s.lineWidth = .8; s.stroke();
        for (let x = -9; x <= 9; x += 3) { s.beginPath(); s.arc(x, -13.2 - Math.cos(x / 9) * 2.2, 1.4, Math.PI, 0); s.fill(); }
        s.fillStyle = c.accent; s.beginPath(); s.moveTo(9, -8); s.lineTo(14, -12); s.lineTo(14, -5); s.closePath(); s.fill(); s.beginPath(); s.moveTo(9, -8); s.lineTo(12, -2); s.lineTo(7, -3); s.closePath(); s.fill();
        s.fillStyle = c.hairS; s.beginPath(); s.moveTo(-10, -4); s.lineTo(-19, -1); s.lineTo(-11, 3); s.closePath(); s.fill(); s.strokeStyle = OUT; s.stroke();
        s.strokeStyle = c.hair; s.lineWidth = 1.4; s.beginPath(); s.moveTo(1, -14); s.quadraticCurveTo(4 + hs * 3, -22, 0 + hs * 4, -24); s.stroke();
      } else if (m.skirt === 'long') {
        for (let i = 0; i < 6; i++) { const a = i * TAU / 6; s.fillStyle = c.accent; s.beginPath(); s.ellipse(10 + Math.cos(a) * 2.6, -9 + Math.sin(a) * 2.6, 2, 1.1, a, 0, TAU); s.fill(); }
        s.fillStyle = '#ffd257'; s.beginPath(); s.arc(10, -9, 1.4, 0, TAU); s.fill(); s.fillStyle = c.corset; s.beginPath(); s.moveTo(10, -6); s.lineTo(8 + hs * 3, 2); s.lineTo(11 + hs * 3, 2); s.closePath(); s.fill();
      } else if (m.skirt === 'robe') {
        s.fillStyle = c.hat; s.beginPath(); s.ellipse(-2, -14, 8.5, 4, -.15, 0, TAU); s.fill(); s.fillRect(-9, -18, 13, 4); s.strokeStyle = OUT; s.lineWidth = .9; s.stroke();
        s.fillStyle = '#ffffff'; s.beginPath(); s.ellipse(-2.5, -12, 9.5, 1.6, -.15, 0, TAU); s.fill(); s.fillStyle = c.gold; s.beginPath(); s.arc(-1, -16, 1.6, 0, TAU); s.fill();
        s.strokeStyle = c.accent; s.lineWidth = 1.4; s.beginPath(); s.moveTo(-10, -13); s.lineTo(-12 + hs * 3, -4); s.stroke();
        // Twin braids in front of the shoulders.
        for (const x0 of [9, -10]) { for (let k = 0; k < 6; k++) { s.fillStyle = k % 2 ? c.hair : c.hairS; s.beginPath(); s.ellipse(x0 + hs * (k + 1) * .8, 10 + k * 4, 2.3, 2.4, 0, 0, TAU); s.fill(); } s.fillStyle = c.accent; s.beginPath(); s.arc(x0 + hs * 6, 34, 1.8, 0, TAU); s.fill(); }
      }
    });
  }
  function drawWings(g, m, j, sp, time, flap) {
    // Dragon wings: a jointed arm bone with three finger bones; the membrane hangs between them in scallops.
    const c = m.c, base = add(j.chest, j.up, -2);
    for (const k of [-1, 1]) {
      const far = k < 0, sp = 1 + flap * .3, lift = flap * 16;
      const wrist = [base[0] - 22 * sp + (far ? -4 : 6), base[1] - 26 - lift + (far ? 0 : 4)];
      const tips = [[wrist[0] + 4, wrist[1] - 22 - lift * .4], [wrist[0] - 26 * sp, wrist[1] - 6], [wrist[0] - 30 * sp, wrist[1] + 22], [wrist[0] - 14 * sp, wrist[1] + 40]];
      g.beginPath(); g.moveTo(base[0], base[1]); g.lineTo(wrist[0], wrist[1]);
      for (let i = 0; i < tips.length; i++) { const t = tips[i], prev = i ? tips[i - 1] : tips[0]; if (i) g.quadraticCurveTo((prev[0] + t[0]) / 2 + 6, (prev[1] + t[1]) / 2 + 6, t[0], t[1]); else g.lineTo(t[0], t[1]); }
      g.quadraticCurveTo(base[0] - 8, base[1] + 30, base[0], base[1] + 8); g.closePath();
      g.globalAlpha *= .9; g.fillStyle = fillC(far ? c.wingS : c.wing); g.fill(); g.globalAlpha /= .9;
      if (FLAT) continue;
      g.strokeStyle = OUT; g.lineWidth = 1; g.stroke();
      g.strokeStyle = far ? '#9a90c0' : c.hornS; g.lineWidth = 2.2; g.beginPath(); g.moveTo(base[0], base[1]); g.lineTo(wrist[0], wrist[1]); g.stroke();
      g.lineWidth = 1.2; for (const t of tips) { g.beginPath(); g.moveTo(wrist[0], wrist[1]); g.lineTo(t[0], t[1]); g.stroke(); }
      g.fillStyle = c.horn; g.beginPath(); g.arc(wrist[0], wrist[1], 2, 0, TAU); g.fill();
    }
  }
  function drawTail(g, m, j, sp, time) {
    const c = m.c, b = j.pelvis; let x = b[0] - 6, y = b[1] + 4;
    g.lineCap = 'round';
    for (let i = 0; i < 9; i++) {
      const t = i / 9, nx = x - 6 + Math.sin(time * 3 + t * 4) * 1.5 + sp.hairX * .08 * t, ny = y + 6 - t * 4 + Math.cos(time * 2.6 + t * 3) * 1.4;
      g.strokeStyle = fillC(i % 3 === 2 ? c.wingS : c.wing); g.lineWidth = 6 - t * 4.5; g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke(); x = nx; y = ny;
    }
    g.fillStyle = fillC(c.wingS); g.beginPath(); g.moveTo(x, y - 4); g.lineTo(x - 7, y); g.lineTo(x, y + 4); g.closePath(); g.fill();
  }
  /* ---------- Weapons ---------- */
  function drawWeapon(g, m, j, time, energy) {
    const c = m.c;
    local(g, j.haN, j.weaponA, s => {
      if (m.weapon === 'tide') {
        // Tide blade: curved, translucent cyan edge, whale-tail guard.
        s.fillStyle = fillC('#1f2c78'); s.fillRect(-9, -1.6, 10, 3.2);
        s.fillStyle = fillC(c.accent); s.beginPath(); s.moveTo(1, 0); s.lineTo(4, -6); s.lineTo(6, -1); s.lineTo(6, 1); s.lineTo(4, 6); s.closePath(); s.fill();
        const bg = FLAT ? null : s.createLinearGradient(0, -4, 0, 4); if (bg) { bg.addColorStop(0, '#ffffff'); bg.addColorStop(.5, c.blade); bg.addColorStop(1, c.edge); }
        s.beginPath(); s.moveTo(6, -2.6); s.quadraticCurveTo(36, -9, 64, -4); s.lineTo(68, 0); s.quadraticCurveTo(38, -2, 6, 2.6); s.closePath(); s.fillStyle = FLAT || bg; s.fill();
        if (!FLAT) { s.strokeStyle = OUT; s.lineWidth = .9; s.stroke(); s.strokeStyle = '#ffffffcc'; s.lineWidth = .8; s.beginPath(); s.moveTo(8, -1.6); s.quadraticCurveTo(36, -6.5, 62, -3.4); s.stroke(); }
      } else if (m.weapon === 'sabre') {
        s.fillStyle = fillC(c.corset); s.fillRect(-8, -1.5, 9, 3);
        for (let i = 0; i < 5; i++) { const a = i * TAU / 5; s.fillStyle = fillC(c.accent); s.beginPath(); s.ellipse(2 + Math.cos(a) * 2.6, Math.sin(a) * 2.6, 2.2, 1.2, a, 0, TAU); s.fill(); }
        const bg = FLAT ? null : s.createLinearGradient(0, -3, 0, 3); if (bg) { bg.addColorStop(0, '#ffffff'); bg.addColorStop(1, '#f4c48a'); }
        s.beginPath(); s.moveTo(4, -1.8); s.quadraticCurveTo(32, -5.5, 56, -1.5); s.lineTo(60, 1); s.quadraticCurveTo(30, 0, 4, 1.8); s.closePath(); s.fillStyle = FLAT || bg; s.fill();
        if (!FLAT) { s.strokeStyle = OUT; s.lineWidth = .8; s.stroke(); s.strokeStyle = c.edge; s.lineWidth = 1; s.beginPath(); s.moveTo(6, -1.4); s.quadraticCurveTo(32, -4.8, 56, -1.3); s.stroke(); }
      } else if (m.weapon === 'great') {
        // Dragon-bone greatsword: broad bone-white blade with violet runes.
        s.fillStyle = fillC('#5a4d86'); s.fillRect(-12, -2.2, 13, 4.4);
        s.fillStyle = fillC(c.hornS); s.beginPath(); s.moveTo(1, -9); s.quadraticCurveTo(5, -4, 4, 0); s.quadraticCurveTo(5, 4, 1, 9); s.lineTo(6, 0); s.closePath(); s.fill();
        const bg = FLAT ? null : s.createLinearGradient(0, -7, 0, 7); if (bg) { bg.addColorStop(0, '#ffffff'); bg.addColorStop(.6, c.blade); bg.addColorStop(1, '#bdb2dc'); }
        s.beginPath(); s.moveTo(5, -6.5); s.lineTo(74, -5); s.lineTo(86, 0); s.lineTo(74, 5); s.lineTo(5, 6.5); s.closePath(); s.fillStyle = FLAT || bg; s.fill();
        if (!FLAT) { s.strokeStyle = OUT; s.lineWidth = 1; s.stroke(); s.fillStyle = c.edge; for (let x = 16; x < 68; x += 12) { s.beginPath(); s.moveTo(x, 0); s.lineTo(x + 3, -2.5); s.lineTo(x + 6, 0); s.lineTo(x + 3, 2.5); s.closePath(); s.fill(); } s.strokeStyle = '#ffffff'; s.lineWidth = .8; s.beginPath(); s.moveTo(6, -5); s.lineTo(76, -4); s.stroke(); }
      } else {
        // Talisman fan: open sector with ribs, blue sky panels and a gold rim.
        s.fillStyle = fillC('#2a3270'); s.fillRect(-4, -1.2, 6, 2.4);
        s.save(); s.translate(2, 0);
        s.beginPath(); s.moveTo(0, 0); s.arc(0, 0, 21, -1.15, 1.15); s.closePath(); s.fillStyle = fillC('#f4f2fb'); s.fill();
        if (!FLAT) {
          for (let i = 0; i < 6; i++) { const a0 = -1.15 + i * 2.3 / 6; s.beginPath(); s.moveTo(0, 0); s.arc(0, 0, 21, a0, a0 + 2.3 / 12); s.closePath(); s.fillStyle = '#c8d6ff'; s.fill(); }
          s.strokeStyle = c.gold; s.lineWidth = 1.4; s.beginPath(); s.arc(0, 0, 21, -1.15, 1.15); s.stroke();
          s.strokeStyle = '#2a3270'; s.lineWidth = .7; for (let i = 0; i <= 12; i++) { const a = -1.15 + i * 2.3 / 12; s.beginPath(); s.moveTo(0, 0); s.lineTo(Math.cos(a) * 21, Math.sin(a) * 21); s.stroke(); }
          s.fillStyle = c.accent; s.beginPath(); s.arc(14, 0, 2.6, 0, TAU); s.fill();
          s.strokeStyle = OUT; s.lineWidth = .9; s.beginPath(); s.moveTo(0, 0); s.arc(0, 0, 21, -1.15, 1.15); s.closePath(); s.stroke();
        }
        s.restore();
      }
    });
  }
  function drawTalismans(g, m, j, time) {
    // Qwen: three paper charms orbit behind and in front of her.
    for (let i = 0; i < 3; i++) {
      const a = time * 1.8 + i * TAU / 3, x = j.chest[0] + Math.cos(a) * 26, y = j.chest[1] + Math.sin(a) * 9 - 6;
      local(g, [x, y], Math.sin(time * 3 + i) * .3, s => { s.fillStyle = fillC('#fff3c4'); s.fillRect(-3.5, -7, 7, 14); if (!FLAT) { s.strokeStyle = '#e8c26a'; s.lineWidth = .8; s.strokeRect(-3.5, -7, 7, 14); s.fillStyle = '#c0304a'; s.fillRect(-1, -5, 2, 9); s.fillRect(-2.5, -2, 5, 1.2); } });
    }
  }

  /* ---------- State, springs and the public draw ---------- */
  const states = new Map();
  function stateFor(key) {
    let st = states.get(key);
    if (!st) { st = { last: -1, hairX: 0, hairY: 0, vX: 0, vY: 0, skirt: 0, vS: 0, from: null, fromAt: 0, key: '', pose: null }; states.set(key, st); }
    return st;
  }
  function blendPose(a, b, k) { const o = {}; for (const f of FIELDS) o[f] = lerp(a[f], b[f], k); return o; }
  function drawHero(ctx, s) {
    const id = MODELS[s.id] ? s.id : 'deepseek', m = MODELS[id];
    const time = Number(s.time) || 0, action = String(s.action || 'idle'), phase = clamp(Number(s.phase) || 0, 0, 1);
    const ghost = s.ghost === true;
    const st = stateFor(id + (ghost ? ':g' : ''));
    // Target pose: keyframed action, or locomotion/idle loops.
    let pose = ACTIONS[action] && !['jump', 'fall', 'hurt'].includes(action) ? sampleAction(action, phase)
      : action === 'jump' || action === 'fall' || action === 'hurt' ? sampleAction(action, clamp((time - (st.loopStart || 0)) * 3, 0, 1)) : locomotion(action, time, s.vx);
    // Cross-fade 90ms whenever the action changes.
    const key = action + ':' + (s.actionSerial || 0);
    if (key !== st.key) { if (st.pose) { st.from = st.pose; st.fromAt = time; } st.key = key; st.loopStart = time; }
    if (st.from) { const k = clamp((time - st.fromAt) / .09, 0, 1); pose = blendPose(st.from, pose, ease(k)); if (k >= 1) st.from = null; }
    st.pose = pose;
    // Springs: hair and skirt trail velocity; impulses from lean changes.
    const dt = st.last < 0 ? 0 : clamp(time - st.last, 0, .05); st.last = time;
    if (!ghost && dt > 0) {
      const vx = Number(s.vx) || 0, vy = Number(s.vy) || 0, airborne = s.grounded === false;
      const tx = clamp(-vx * .045 - pose.lean * 14, -26, 26) + (airborne ? 0 : Math.sin(time * 1.7) * 1.5), ty = clamp(-vy * .02, -18, 12) + (airborne && vy < 0 ? 6 : 0);
      st.vX += (tx - st.hairX) * 60 * dt; st.vX *= Math.exp(-dt * 7); st.hairX += st.vX * dt;
      st.vY += (ty - st.hairY) * 60 * dt; st.vY *= Math.exp(-dt * 7); st.hairY += st.vY * dt;
      const ts = clamp(-vx * .03 - pose.lean * 8, -14, 14);
      st.vS += (ts - st.skirt) * 90 * dt; st.vS *= Math.exp(-dt * 6); st.skirt += st.vS * dt;
    }
    const j = solve(pose), sp = { hairX: st.hairX, hairY: st.hairY, skirt: st.skirt };
    const scale = (Number(s.height) || 150) / 150, blink = (time % 3.9) < .12 && !ghost;
    ctx.save();
    ctx.globalAlpha *= s.alpha === undefined ? 1 : clamp(Number(s.alpha) || 0, 0, 1);
    ctx.translate(Number(s.x) || 0, Number(s.y) || 0); ctx.scale((s.face === -1 ? -1 : 1) * scale, scale);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    const paint = () => {
      const c = m.c;
      if (m.weapon === 'great') { drawWings(ctx, m, j, sp, time, Math.sin(time * (action === 'run' ? 9 : 2.4)) * .5 + (['skill', 'ultimate', 'jump'].includes(action) ? .8 : 0)); drawTail(ctx, m, j, sp, time); }
      drawBackHair(ctx, m, j, sp, time);
      drawArm(ctx, m, j.shF, j.elF, j.haF, j.uF, j.fF, false);
      drawLeg(ctx, m, j.hipF, j.kF, j.aF, j.sF, false);
      drawLeg(ctx, m, j.hipN, j.kN, j.aN, j.sN, true);
      if (m.skirt === 'long' || m.skirt === 'gown' || m.skirt === 'robe') drawTorso(ctx, m, j, time);
      drawSkirt(ctx, m, j, sp, time);
      if (m.skirt === 'maid') drawTorso(ctx, m, j, time);
      // Neck.
      limb(ctx, j.chest, j.neck, 2.6, 2.6, c.skin, c.skinS, false);
      drawHead(ctx, m, j, sp, time, blink);
      if (m.weapon === 'fan') drawTalismans(ctx, m, j, time);
      drawWeapon(ctx, m, j, time);
      drawArm(ctx, m, j.shN, j.elN, j.haN, j.uN, j.fN, true);
    };
    if (ghost) {
      // Colored afterimage silhouette.
      FLAT = /^#[0-9a-f]{6}$/i.test(String(s.color)) ? s.color : m.c.glow; ctx.globalCompositeOperation = 'lighter'; paint(); FLAT = null;
    } else {
      // Rim light: a character-coloured silhouette slightly larger than the body, behind it.
      // Back-light rim: additive silhouette, slightly enlarged and pushed behind the character.
      const a0 = ctx.globalAlpha; ctx.save(); ctx.translate(-2.5, -75.5); ctx.scale(1.05, 1.03); ctx.translate(0, 75);
      ctx.globalAlpha = a0 * .7; ctx.globalCompositeOperation = 'lighter'; FLAT = m.c.glow; paint(); FLAT = null; ctx.restore(); ctx.globalAlpha = a0;
      paint();
      if (s.hurt && Number(s.hurt) > 0) { ctx.globalAlpha *= .55; FLAT = '#ffffff'; paint(); FLAT = null; }
    }
    ctx.restore();
    return true;
  }
  // Exposed for the weapon trail: where the blade tip is for the current pose.
  function bladeTip(id, s) { const st = states.get((MODELS[id] ? id : 'deepseek')); if (!st || !st.pose) return null; const j = solve(st.pose), L = { tide: 66, sabre: 58, great: 84, fan: 22 }[MODELS[id].weapon]; return add(j.haN, dir(j.weaponA), L); }
  window.ChaosRig = Object.freeze({ drawHero, bladeTip, models: Object.keys(MODELS) });
})();
