/* Shellcore: original pixel artwork and gameplay. No remote assets.
   The world is drawn into a low-resolution buffer (1 px = PIX world units) and scaled up with
   nearest-neighbour filtering; additive effects go to a separate layer that feeds a cheap bloom. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const canvas = $('scene'), ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx || !window.ShellPixel) { $('error').hidden = false; return; }
  const PXK = window.ShellPixel, PIX = PXK.PIX, CH = window.ShellChibi;
  let chosenChar = 'deepseek', pending = [];
  const charOf = () => CH.roster[chosenChar];
  const TAU = Math.PI * 2, W = 2400, H = 1800, MARGIN = 75;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const length = (x, y) => Math.hypot(x, y);
  const rand = (a, b) => a + Math.random() * (b - a);
  const dist = (a, b) => length(a.x - b.x, a.y - b.y);
  const formatTime = t => String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(Math.floor(t % 60)).padStart(2, '0');
  const keys = new Set(), pointer = { x: 0, y: 0, down: false, active: false };
  let vw = innerWidth, vh = innerHeight, dpr = 1, scale = 1, bw = 320, bh = 200;
  let mode = 'title', chosenWeapon = 'bubble', autoFire = false, soundOn = false;
  let forge = null, juice = null, dashBuffer = 0;
  let clock = 0, elapsed = 0, kills = 0, level = 1, xp = 0, xpNeed = 8;
  let wave = 1, spawnTimer = .5, fireTimer = 0, regenTimer = 0, droneTimer = 0;
  let enemies = [], bullets = [], hostile = [], drops = [], particles = [], texts = [], rings = [], hazards = [];
  let boss = null, bossSpawned = false, deathCount = 0, comboTimer = 0, combo = 0, bestCombo = 0, shake = 0, hitstop = 0;
  let hudTimer = 0, menuEnemies = [], menuShots = [], menuFire = 0, menuTarget = 0, lastTs = 0, resultWin = false, shownCombo = -1, perfElapsed = 0, perfFrames = 0, perfWork = 0;
  const camera = { x: 1130, y: 960 }, kick = { x: 0, y: 0 };
  const player = { x: 1430, y: 970, r: 19, hp: 100, maxHP: 100, speed: 238, damage: 23, rate: 1, shots: 1, pierce: 0, magnet: 140, regen: 0, drones: 0, dash: 0, dashTime: 0, dashX: 1, dashY: 0, inv: 0, hurt: 0, skill: 0, skillCD: 12, angle: -.6, moving: 0, recoil: 0, breath: 0, breathTick: 0 };
  const weaponData = {
    pulse: { name: '脉冲步枪', glyph: '⌁', interval: .19, speed: 840, range: 1.02, color: '#b2f6ec', spread: .035, damage: 1 },
    scatter: { name: '裂片霰弹', glyph: '⋔', interval: .68, speed: 690, range: .49, color: '#ffd69a', spread: .14, damage: .72 },
    arc: { name: '电弧线圈', glyph: 'ϟ', interval: .48, speed: 1000, range: .92, color: '#b7cfff', spread: .018, damage: 1.6 }
  };
  const stats = { shots: 0, collected: 0, upgrades: 0, damageTaken: 0, dashes: 0, skills: 0 };
  const obstacles = [
    { x: 310, y: 330, w: 240, h: 115, kind: 'crate' },
    { x: 1810, y: 320, w: 235, h: 210, kind: 'reactor' },
    { x: 535, y: 650, w: 175, h: 112, kind: 'crate' },
    { x: 1640, y: 1180, w: 230, h: 155, kind: 'fan' },
    { x: 600, y: 1280, w: 220, h: 110, kind: 'console' },
    { x: 2020, y: 970, w: 155, h: 240, kind: 'server' },
    { x: 270, y: 1080, w: 145, h: 160, kind: 'crate' },
    { x: 1110, y: 330, w: 155, h: 100, kind: 'console' }
  ];
  const arena = PXK.paintArena(obstacles, W, H);

  // Shared vector helpers (world units). Effects use them on the additive layer.
  function rect(g, x, y, w, h, fill, stroke) { g.fillStyle = fill; g.fillRect(x, y, w, h); if (stroke) { g.strokeStyle = stroke; g.lineWidth = PIX; g.strokeRect(x, y, w, h); } }
  function line(g, pts, color, width = PIX) { g.strokeStyle = color; g.lineWidth = Math.max(PIX * .8, width); g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); g.stroke(); }
  function circle(g, x, y, r, fill, stroke) { g.beginPath(); g.arc(x, y, Math.max(.5, r), 0, TAU); if (fill) { g.fillStyle = fill; g.fill(); } if (stroke) { g.strokeStyle = stroke; g.lineWidth = PIX; g.stroke(); } }
  const glowCache = new Map();
  function glow(g, x, y, r, color) {
    if (!(r > 0)) return;
    let sprite = glowCache.get(color);
    if (!sprite) {
      sprite = document.createElement('canvas'); sprite.width = sprite.height = 64;
      const gc = sprite.getContext('2d'), gr = gc.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, color); gr.addColorStop(.45, color.length === 9 ? color.slice(0, 7) + Math.round(parseInt(color.slice(7), 16) * .35).toString(16).padStart(2, '0') : color + '55'); gr.addColorStop(1, 'transparent');
      gc.fillStyle = gr; gc.fillRect(0, 0, 64, 64);
      if (glowCache.size >= 96) glowCache.delete(glowCache.keys().next().value);
      glowCache.set(color, sprite);
    }
    g.drawImage(sprite, x - r, y - r, r * 2, r * 2);
  }
  function poly(g, pts, fill, stroke) { g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); g.closePath(); if (fill) { g.fillStyle = fill; g.fill(); } if (stroke) { g.strokeStyle = stroke; g.lineWidth = PIX; g.stroke(); } }
  function hex(g, x, y, r, fill, stroke, a = 0) { poly(g, Array.from({ length: 6 }, (_, i) => [x + Math.cos(i * TAU / 6 + a) * r, y + Math.sin(i * TAU / 6 + a) * r]), fill, stroke); }
  function label(g, text, x, y, size = 10, color = '#80969a', align = 'left') { g.font = size + 'px Consolas,monospace'; g.fillStyle = color; g.textAlign = align; g.fillText(text, x, y); }
  // Pixel-snapped sprite blit: (x, y) is the sprite's bottom-centre anchor in world units.
  const snap = v => Math.round(v / PIX) * PIX;
  function blit(g, img, x, y, sx = 1, sy = 1, flip = false) {
    const w = img.width * PIX, h = img.height * PIX;
    if (sx === 1 && sy === 1 && !flip) { g.drawImage(img, snap(x) - snap(w / 2), snap(y) - h, w, h); return; }
    g.save(); g.translate(snap(x), snap(y)); g.scale(flip ? -sx : sx, sy); g.drawImage(img, -snap(w / 2), -h, w, h); g.restore();
  }
  const shotSprite = PXK.sprite(['.rr.', 'rWWr', 'rWWr', '.rr.'], { r: '#ff4f6d', W: '#fff2f4' }, { emit: ['r', 'W'] });

  function solid(x, y, r) {
    if (x < MARGIN + r || y < MARGIN + r || x > W - MARGIN - r || y > H - MARGIN - r) return true;
    return obstacles.some(o => length(x - clamp(x, o.x, o.x + o.w), y - clamp(y, o.y, o.y + o.h)) < r + 3);
  }
  function move(e, dx, dy) {
    const ox = e.x, oy = e.y;
    if (!solid(e.x + dx, e.y, e.r)) e.x += dx;
    if (!solid(e.x, e.y + dy, e.r)) e.y += dy;
    return length(e.x - ox, e.y - oy);
  }
  function pathMove(e, dx, dy, dt) {
    if (move(e, dx, dy) < length(dx, dy) * .2) {
      if (!e.steer) e.steer = Math.random() > .5 ? 1 : -1;
      move(e, -dy * e.steer, dx * e.steer);
    } else e.steer = 0;
  }
  function resetGame() {
    elapsed = kills = xp = 0; level = 1; xpNeed = 8; wave = 1;
    spawnTimer = .2; fireTimer = regenTimer = droneTimer = dashBuffer = 0;
    if (juice) juice.reset();
    enemies = []; bullets = []; hostile = []; drops = []; particles = []; texts = []; rings = []; hazards = []; menuShots = []; pending = [];
    boss = null; bossSpawned = false; combo = comboTimer = bestCombo = 0; shake = hitstop = 0; deathCount = 0;
    const ch = charOf(); chosenWeapon = ch.weapon;
    Object.assign(player, { x: 1160, y: 970, hp: ch.hp, maxHP: ch.hp, speed: ch.speed, damage: 23, rate: 1, shots: 1, pierce: 0, magnet: 140, regen: 0, drones: 0, dash: 0, dashTime: 0, inv: 1.2, hurt: 0, skill: 0, skillCD: ch.cd, angle: -Math.PI / 2, moving: 0, recoil: 0, breath: 0, breathTick: 0 });
    $('skill-name').textContent = ch.skill; $('pilot-name').textContent = ch.name; drawAvatar();
    Object.keys(stats).forEach(k => stats[k] = 0);
    autoFire = false; $('auto').textContent = '自动射击 关'; $('auto').setAttribute('aria-pressed', 'false');
    if (forge) forge.init();
    camera.x = player.x; camera.y = player.y; kick.x = kick.y = 0;
    setMode('playing'); updateHUD(); announce('RELAY STATION / 07', '第一波 · 接触信号');
    for (let i = 0; i < 7; i++) spawn(i % 3 ? 'drone' : 'crawler');
    if (soundOn) startAudio();
  }
  function setMode(next) {
    mode = next;
    if (next === 'title' && juice) juice.reset();
    $('title-screen').hidden = next !== 'title';
    $('pause-screen').hidden = next !== 'paused';
    $('upgrade-screen').hidden = next !== 'upgrade';
    $('result-screen').hidden = next !== 'result';
    $('hud').hidden = next === 'title'; $('combat-ui').hidden = next === 'title' || next === 'result';
    $('boss-hud').hidden = !boss || boss.hp <= 0 || next === 'title' || next === 'result';
    canvas.style.cursor = next === 'playing' ? 'none' : 'default';
    pointer.down = false; keys.clear(); dashBuffer = 0;
    if (next === 'playing') canvas.focus({ preventScroll: true });
    if (next === 'title') {
      player.x = 1430; player.y = 970; player.hp = 100; player.inv = 0; player.angle = -.7; player.moving = 0;
      camera.x = 1130; camera.y = 960; boss = null; enemies = []; bullets = []; hostile = []; particles = []; rings = []; drops = []; hazards = []; texts = []; menuShots = [];
    }
    $('game').dataset.state = next;
    if (forge) forge.modeChanged(next);
  }
  let announceTimeout = 0, toastTimeout = 0;
  function announce(a, b) { const el = $('announcement'); el.replaceChildren(); const small = document.createElement('small'), big = document.createElement('b'); small.textContent = a; big.textContent = b; el.append(small, big); el.classList.remove('visible'); void el.offsetWidth; el.classList.add('visible'); clearTimeout(announceTimeout); announceTimeout = setTimeout(() => el.classList.remove('visible'), 2600); }
  function toast(msg) { $('toast').textContent = msg; $('toast').classList.add('visible'); clearTimeout(toastTimeout); toastTimeout = setTimeout(() => $('toast').classList.remove('visible'), 1900); }
  function spawn(type, pos) {
    if (enemies.length >= 88) return;
    let x, y, tries = 0;
    do {
      const a = rand(0, TAU), radius = rand(550, 730);
      x = pos ? pos.x : clamp(player.x + Math.cos(a) * radius, 110, W - 110);
      y = pos ? pos.y : clamp(player.y + Math.sin(a) * radius, 110, H - 110);
      tries++;
    } while ((solid(x, y, 25) || length(x - player.x, y - player.y) < 330) && tries < 35 && !pos);
    if (solid(x, y, 25)) return;
    const data = type === 'crawler' ? { hp: 36 + wave * 8, speed: 114 + wave * 8, r: 22, value: 2, damage: 9 } : type === 'gunner' ? { hp: 100 + wave * 15, speed: 64, r: 27, value: 4, damage: 15 } : { hp: 52 + wave * 11, speed: 77 + wave * 7, r: 22, value: 2, damage: 12 };
    enemies.push({ ...data, maxHP: data.hp, x, y, type, hit: 0, slow: 0, squash: 0, spawnT: .35, attack: rand(.7, 2), angle: 0, phase: rand(0, TAU), id: ++deathCount, elite: wave >= 2 && Math.random() < .09 });
    const e = enemies[enemies.length - 1]; if (e.elite) { e.hp *= 2.2; e.maxHP = e.hp; e.r *= 1.15; e.value *= 2; }
  }
  function spawnBoss() {
    bossSpawned = true;
    const positions = [{ x: 1230, y: 510 }, { x: 1250, y: 1400 }, { x: 700, y: 950 }, { x: 1720, y: 720 }];
    positions.sort((a, b) => dist(b, player) - dist(a, player));
    const p = positions.find(p => !solid(p.x, p.y, 67));
    boss = { x: p.x, y: p.y, r: 65, hp: 2300, maxHP: 2300, phase: 1, attack: 2, volley: 0, hit: 0, angle: 0, squash: 0 };
    $('boss-hud').hidden = false; shake = 12; hitstop = .12; announce('CHESS PROTOCOL / FINAL', '棋核白后已唤醒');
    toast('红色区域即将轰击，保持移动'); playSound('boss');
  }
  function burst(x, y, color, n = 12, force = 150) {
    for (let i = 0; i < n && particles.length < 420; i++) { const a = rand(0, TAU), v = rand(25, force); particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rand(.18, .55), max: .55, color, size: Math.random() < .3 ? 2 : 1, drag: 3 }); }
  }
  // Damage numbers pop large, settle, then float up.
  function floating(x, y, value, color = '#ffffff', size = 13) { if (texts.length < 70) texts.push({ x: x + rand(-12, 12), y: y - 30, value: String(value), color, big: size >= 16, life: .8, max: .8, vy: -60 - Math.random() * 30, vx: rand(-25, 25) }); }
  function targetNearest(x = player.x, y = player.y, range = 760) {
    let best = boss && boss.hp > 0 && length(boss.x - x, boss.y - y) < range ? boss : null, d = best ? length(best.x - x, best.y - y) : range;
    for (const e of enemies) { if (e.hp <= 0) continue; const dd = length(e.x - x, e.y - y); if (dd < d) { d = dd; best = e; } }
    return best;
  }
  function aimFromPointer() { return Math.atan2(pointer.y - vh / 2 - (player.y - camera.y) * scale, pointer.x - vw / 2 - (player.x - camera.x) * scale); }
  function shoot() {
    const wp = weaponData[chosenWeapon], target = autoFire && !pointer.down ? targetNearest() : null;
    if (!pointer.down && (!autoFire || !target)) return;
    const angle = target ? Math.atan2(target.y - player.y, target.x - player.x) : aimFromPointer();
    player.angle = angle;
    if (!forge.fire(angle)) return;
    const interval = wp.interval / player.rate; fireTimer = (fireTimer < -interval ? 0 : Math.min(0, fireTimer)) + interval; player.recoil = 1; stats.shots++; playSound(chosenWeapon);
    const k = chosenWeapon === 'arc' ? 10 : chosenWeapon === 'scatter' ? 7 : 5;
    kick.x -= Math.cos(angle) * k; kick.y -= Math.sin(angle) * k; shake = Math.max(shake, chosenWeapon === 'pulse' ? .8 : 1.6);
    if (juice) juice.shot(player, angle, chosenWeapon);
  }
  function hitEnemy(e, damage, source, arc) {
    if (e.hp <= 0) return;
    const crit = Math.random() < .12; if (crit) damage *= 1.8;
    e.hp -= damage; e.hit = .1; e.slow = Math.max(e.slow || 0, .12);
    const tick = source === 'field' || source === 'orbit' || source === 'breath' || source === 'splash';
    e.squash = Math.max(e.squash || 0, tick ? .35 : 1);
    if (e !== boss && !tick) { const d = dist(e, player) || 1, push = source === 'explosion' ? 16 : crit ? 12 : 7; move(e, (e.x - player.x) / d * push, (e.y - player.y) / d * push); }
    if (juice) juice.hit(e, source, crit);
    if (forge) forge.onDamage(e, source);
    const color = crit ? '#ffd257' : source === 'chain' ? '#8ff8ff' : source === 'explosion' ? '#ffb347' : source === 'splash' ? '#9ff6ff' : source === 'skill' ? '#ff9ad0' : tick ? '#d9c8ff' : '#ffffff';
    floating(e.x, e.y, Math.round(damage), color, crit ? 18 : 12);
    if (crit) hitstop = Math.max(hitstop, .025);
  }
  function damagePlayer(damage) {
    if (player.inv > 0 || mode !== 'playing') return;
    player.hp = Math.max(0, player.hp - damage); stats.damageTaken += damage; player.inv = .75; player.hurt = .35; shake = 9; hitstop = Math.max(hitstop, .06);
    if (forge) forge.interrupt();
    if (juice) juice.hurt(player);
    burst(player.x, player.y, '#ff5e8a', 14, 220); playSound('hurt');
    floating(player.x, player.y - 10, '-' + Math.round(damage), '#ff5e8a', 14);
    if (player.hp <= 0) finish(false);
  }
  function killEnemy(e) {
    kills++; combo++; comboTimer = 2.6; bestCombo = Math.max(bestCombo, combo);
    if (forge) forge.onDeath(e);
    if (juice) juice.death(e);
    shake = Math.max(shake, e.elite ? 7 : 2.2);
    if (e.elite) { hitstop = Math.max(hitstop, .07); playSound('elite'); } else if (combo % 10 === 0) hitstop = Math.max(hitstop, .035);
    burst(e.x, e.y, e.type === 'crawler' ? '#59d68a' : e.type === 'gunner' ? '#e0607a' : '#9b8fcb', e.elite ? 23 : 12, e.elite ? 260 : 170);
    drops.push({ x: e.x, y: e.y, value: e.value, life: 55, type: Math.random() < .055 ? 'heal' : 'xp', phase: rand(0, TAU), vx: rand(-90, 90), vy: rand(-90, 90) });
    if (drops.length > 170) { const old = drops.shift(); gainXP(old.type === 'xp' ? old.value : 0); }
  }
  const upgradePool = [
    { id: 'damage', name: '高压弹芯', icon: '⌁', type: '火力强化', desc: '所有武器伤害 +25%，让每一次命中更有分量。', apply: () => player.damage *= 1.25 },
    { id: 'rate', name: '超频供能', icon: '↯', type: '射速强化', desc: '开火速度 +20%，缩短火力间隙。', apply: () => player.rate *= 1.2 },
    { id: 'shots', name: '分裂协议', icon: '⋔', type: '弹道强化', desc: '每次射击增加一枚弹体，可叠加至 5 次。', apply: () => player.shots++, available: () => player.shots < 6 },
    { id: 'pierce', name: '相位弹道', icon: '⇢', type: '弹道强化', desc: '弹体额外穿透一个目标，专为密集敌群准备。', apply: () => player.pierce++ },
    { id: 'health', name: '复合装甲', icon: '◇', type: '生存强化', desc: '生命上限 +30，立即恢复 45 点生命。', apply: () => { player.maxHP += 30; player.hp = Math.min(player.maxHP, player.hp + 45); } },
    { id: 'speed', name: '轻量骨架', icon: '»', type: '机动强化', desc: '移动速度 +15%，冲刺恢复速度同步提升。', apply: () => { player.speed *= 1.15; player.dash = 0; } },
    { id: 'drone', name: '伴飞核心', icon: '⊙', type: '支援装置', desc: '增加一台环绕无人机，自动攻击附近目标。', apply: () => player.drones++, available: () => player.drones < 3 },
    { id: 'regen', name: '自愈回路', icon: '+', type: '生存强化', desc: '每 8 秒恢复 8 点生命，可重复叠加。', apply: () => { player.regen += 8; player.hp = Math.min(player.maxHP, player.hp + 12); } },
    { id: 'magnet', name: '引力拾取', icon: '◎', type: '采集强化', desc: '能量拾取半径 +80，立即吸收全场能量。', apply: () => { player.magnet += 80; drops.forEach(d => d.attract = true); } },
    { id: 'skill', name: '谐振震荡', icon: '◉', type: '技能强化', desc: '脉冲爆发冷却 -20%，立即重置技能冷却。', apply: () => { player.skillCD *= .8; player.skill = 0; } }
  ];
  const rarity = { '模块强化': 'epic', '构筑变更': 'epic', '生存补给': 'rare', '火力强化': 'rare', '射速强化': 'rare', '弹道强化': 'rare', '支援装置': 'epic', '生存强化': 'common', '机动强化': 'common', '采集强化': 'common', '技能强化': 'rare' };
  function gainXP(value) {
    xp += value; stats.collected += value;
    while (xp >= xpNeed) { xp -= xpNeed; level++; xpNeed = 8 + (level - 1) * 7; player.damage += 1.5; floating(player.x, player.y - 25, 'Lv' + level, '#d9c8ff', 18); if (juice) juice.levelUp(player); }
  }
  function upgrade() {
    const pool = upgradePool.filter(u => !u.available || u.available());
    const choices = forge ? forge.choices(pool) : pool.sort(() => Math.random() - .5).slice(0, 3);
    $('upgrade-level').textContent = '第 ' + wave + ' 波清除 / 下一波补给'; $('upgrades').replaceChildren();
    choices.forEach((u, i) => {
      const card = document.createElement('button'); card.className = 'upgrade-card'; card.dataset.upgrade = u.id; card.dataset.rarity = rarity[u.type] || 'common';
      const tag = document.createElement('small'); tag.textContent = u.type; const key = document.createElement('kbd'); key.textContent = i + 1; tag.append(key);
      const icon = document.createElement('span'); icon.className = 'upgrade-icon'; const glyph = document.createElement('i'); glyph.textContent = u.icon; icon.append(glyph);
      const title = document.createElement('b'); title.textContent = u.name;
      const desc = document.createElement('p'); desc.textContent = u.desc;
      const foot = document.createElement('span'); foot.className = 'choose'; foot.textContent = '按 ' + (i + 1) + ' 或点击选择';
      card.append(tag, icon, title, desc, foot);
      card.onclick = () => { if (mode !== 'upgrade') return; u.apply(); stats.upgrades++; playSound('upgrade'); if (forge) forge.advanceWave(); else setMode('playing'); updateHUD(); };
      $('upgrades').append(card);
    });
    setMode('upgrade'); updateHUD(); playSound('level');
  }
  function dash() {
    if (mode !== 'playing') return;
    if (player.dash > 0) { dashBuffer = .12; return; }
    dashBuffer = 0;
    if (forge) forge.interrupt();
    let x = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
    let y = (keys.has('s') || keys.has('arrowdown') ? 1 : 0) - (keys.has('w') || keys.has('arrowup') ? 1 : 0);
    if (!x && !y) { x = Math.cos(player.angle); y = Math.sin(player.angle); }
    const len = length(x, y); player.dashX = x / len; player.dashY = y / len;
    player.dashTime = .17; player.dash = 1.8 * 238 / player.speed; player.inv = Math.max(player.inv, .32); stats.dashes++;
    kick.x += player.dashX * 14; kick.y += player.dashY * 14;
    if (juice) juice.dash(player, player.dashX, player.dashY);
    playSound('dash');
  }
  function skill() {
    if (mode !== 'playing') return;
    if (player.skill > 0) { toast('脉冲爆发正在充能'); return; }
    player.skill = player.skillCD; stats.skills++; playSound('skill');
    const id = chosenChar; cutIn();
    if (id === 'deepseek') {
      // 鲸落: a whale drops onto the cursor after a short telegraph.
      let tx = player.x + Math.cos(player.angle) * 260, ty = player.y + Math.sin(player.angle) * 260;
      if (pointer.active) { tx = player.x + (pointer.x - vw / 2) / scale - (player.x - camera.x); ty = player.y + (pointer.y - vh / 2) / scale - (player.y - camera.y); }
      const d = length(tx - player.x, ty - player.y); if (d > 460) { tx = player.x + (tx - player.x) / d * 460; ty = player.y + (ty - player.y) / d * 460; }
      tx = clamp(tx, 120, W - 120); ty = clamp(ty, 120, H - 120);
      pending.push({ kind: 'whale', x: tx, y: ty, t: .45 }); if (juice) juice.whaleCall(tx, ty, .45);
      player.inv = Math.max(player.inv, .25);
    } else if (id === 'qwen') {
      forge.volley(18, ['homing', 'shock']); shake = 7; hitstop = Math.max(hitstop, .05);
      hostile = hostile.filter(b => dist(b, player) > 220); player.inv = Math.max(player.inv, .35);
      if (juice) juice.skill(player, id);
    } else if (id === 'gpt') {
      player.breath = 1.15; player.breathTick = 0; shake = 6; if (juice) juice.skill(player, id);
    } else {
      shake = 12; hitstop = Math.max(hitstop, .08);
      if (juice) juice.skill(player, id);
      for (const e of enemies) if (dist(e, player) < 330) { hitEnemy(e, 100 + level * 8, 'skill'); e.slow = 2; const d = dist(e, player) || 1; move(e, (e.x - player.x) / d * 55, (e.y - player.y) / d * 55); }
      if (boss && dist(boss, player) < 390) hitEnemy(boss, 150 + level * 10, 'skill');
      hostile = hostile.filter(b => dist(b, player) > 360); player.inv = Math.max(player.inv, .45);
      pending.push({ kind: 'petal', x: player.x, y: player.y, t: .22, k: 1 }, { kind: 'petal', x: player.x, y: player.y, t: .44, k: 2 });
    }
  }
  // Anime-style cut-in: the caster's portrait and skill name sweep across the screen, time slows briefly.
  let slowmo = 0;
  function cutIn() {
    const ch = charOf(), el = $('cutin'); if (!el) return;
    $('cutin-skill').textContent = ch.skill; $('cutin-name').textContent = ch.name + ' · ' + ch.title; $('cutin-en').textContent = 'SKILL / ' + ch.en;
    const c = $('cutin-art'), g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.clearRect(0, 0, c.width, c.height); g.drawImage(CH.frames(chosenChar).idle[0].c, 0, 0);
    el.style.setProperty('--cc', ch.color); el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
    clearTimeout(cutIn.timer); cutIn.timer = setTimeout(() => el.classList.remove('on'), 950);
    slowmo = juice && juice.isReduced() ? 0 : .38;
  }
  function updateSkills(dt) {
    for (const s of pending) {
      s.t -= dt; if (s.t > 0 || s.done) continue; s.done = true;
      if (s.kind === 'whale') {
        shake = 15; hitstop = Math.max(hitstop, .1); if (juice) juice.whaleSplash(s.x, s.y);
        for (const e of enemies) { const d = length(e.x - s.x, e.y - s.y) || 1; if (d < 240) { hitEnemy(e, 150 + level * 10, 'skill'); e.slow = 2.2; move(e, (e.x - s.x) / d * 80, (e.y - s.y) / d * 80); } }
        if (boss && length(boss.x - s.x, boss.y - s.y) < 280) hitEnemy(boss, 190 + level * 10, 'skill');
        hostile = hostile.filter(b => length(b.x - s.x, b.y - s.y) > 270);
      } else if (s.kind === 'petal') {
        // 向日花舞 follow-up waves: 35% damage each, centred on the cast position.
        shake = Math.max(shake, 7); if (juice) juice.petalWave(s.x, s.y, s.k);
        for (const e of enemies) if (length(e.x - s.x, e.y - s.y) < 340) hitEnemy(e, (100 + level * 8) * .35, 'skill');
        if (boss && length(boss.x - s.x, boss.y - s.y) < 390) hitEnemy(boss, (150 + level * 10) * .35, 'skill');
      }
    }
    pending = pending.filter(s => !s.done);
    if (player.breath > 0) {
      // 龙息: a channelled cone of white flame that follows the aim.
      player.breath -= dt; player.breathTick -= dt;
      const a = player.angle, mx = player.x + Math.cos(a) * 30, my = player.y - 6 + Math.sin(a) * 30;
      if (juice) { juice.breath(mx, my, a); if (player.breath <= 0) { juice.breathEnd(mx, my, a); shake = 10; hitstop = Math.max(hitstop, .06); } }
      if (player.breathTick <= 0) {
        player.breathTick = .08; shake = Math.max(shake, 2);
        const hitCone = e => { const dx = e.x - mx, dy = e.y - my, d = length(dx, dy); if (d > 420 + e.r) return false; const diff = Math.abs(Math.atan2(Math.sin(Math.atan2(dy, dx) - a), Math.cos(Math.atan2(dy, dx) - a))); return diff < .48 || d < e.r + 20; };
        for (const e of enemies) if (e.hp > 0 && hitCone(e)) { hitEnemy(e, 16 + level * 1.6, 'breath'); move(e, Math.cos(a) * 6, Math.sin(a) * 6); }
        if (boss && boss.hp > 0 && hitCone(boss)) hitEnemy(boss, 20 + level * 2, 'breath');
        hostile = hostile.filter(b => { const dx = b.x - mx, dy = b.y - my; return length(dx, dy) > 300 || Math.abs(Math.atan2(Math.sin(Math.atan2(dy, dx) - a), Math.cos(Math.atan2(dy, dx) - a))) > .5; });
      }
    }
  }
  function aimLead() {
    if (!pointer.active || mode !== 'playing') return { x: 0, y: 0 };
    return { x: clamp((pointer.x - vw / 2) / scale * .2, -130, 130), y: clamp((pointer.y - vh / 2) / scale * .2, -90, 90) };
  }
  function update(dt) {
    elapsed += dt; fireTimer -= dt; player.dash = Math.max(0, player.dash - dt); player.skill = Math.max(0, player.skill - dt); player.inv = Math.max(0, player.inv - dt); player.recoil = Math.max(0, player.recoil - dt * 10);
    if (dashBuffer > 0) { if (player.dash <= 0) dash(); else dashBuffer = Math.max(0, dashBuffer - dt); }
    let dx = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
    let dy = (keys.has('s') || keys.has('arrowdown') ? 1 : 0) - (keys.has('w') || keys.has('arrowup') ? 1 : 0);
    const l = length(dx, dy); if (l > 1) { dx /= l; dy /= l; }
    player.moving = l > .1 ? 1 : 0;
    if (forge) forge.updateFocus(dt, keys.has('r'), l > .1);
    if (player.dashTime > 0) {
      const dashStep = Math.min(dt, player.dashTime); player.dashTime = Math.max(0, player.dashTime - dt);
      // Small collision substeps prevent crossing thin obstacles during a dash.
      for (let i = 0; i < 4; i++) move(player, player.dashX * 1150 * dashStep / 4, player.dashY * 1150 * dashStep / 4);
      if (dt > dashStep) move(player, dx * player.speed * (dt - dashStep), dy * player.speed * (dt - dashStep));
    } else move(player, dx * player.speed * dt, dy * player.speed * dt);
    const lead = aimLead(), follow = 1 - Math.exp(-9 * dt);
    camera.x += (player.x + lead.x - camera.x) * follow; camera.y += (player.y + lead.y - camera.y) * follow;
    if (pointer.active && (!autoFire || pointer.down)) player.angle = aimFromPointer();
    updateSkills(dt);
    if (fireTimer <= 0 && player.breath <= 0) shoot();
    regenTimer += dt;
    if (regenTimer >= 8) { regenTimer -= 8; if (player.regen && player.hp < player.maxHP) { player.hp = Math.min(player.maxHP, player.hp + player.regen); floating(player.x, player.y, '+' + player.regen, '#7dffb2', 15); } }
    spawnTimer -= dt;
    if (spawnTimer <= 0 && (!forge || forge.canSpawn())) {
      spawnTimer = Math.max(.3, .92 - wave * .12);
      const count = Math.min(4, wave + 1);
      for (let i = 0; i < count; i++) spawn(elapsed < 15 ? 'drone' : Math.random() < .2 + wave * .04 ? 'gunner' : Math.random() < .48 ? 'crawler' : 'drone');
    }
    if (elapsed >= 300) { player.inv = 0; damagePlayer(9999); return; }
    for (const e of enemies) {
      if (e.hp <= 0) continue;
      e.hit = Math.max(0, e.hit - dt); e.slow = Math.max(0, e.slow - dt); e.attack -= dt; e.spawnT = Math.max(0, (e.spawnT || 0) - dt);
      const d = dist(e, player) || 1; e.angle = Math.atan2(player.y - e.y, player.x - e.x);
      let speed = e.speed * (e.slow > 0 ? .45 : 1) * (e.elite ? 1.14 : 1);
      if (e.type === 'gunner' && d < 320) speed *= d < 180 ? -.4 : .04;
      pathMove(e, Math.cos(e.angle) * speed * dt, Math.sin(e.angle) * speed * dt, dt);
      if (e.type === 'gunner' && e.attack <= 0 && d < 700) {
        e.attack = 2.8 - wave * .2; e.squash = .7;
        for (let i = -1; i <= 1; i++) { const a = e.angle + i * .18; hostile.push({ x: e.x, y: e.y, vx: Math.cos(a) * 205, vy: Math.sin(a) * 205, r: 6, life: 4, damage: 13 }); }
      }
      if (d < e.r + player.r) damagePlayer(e.damage);
      if (mode !== 'playing') return;
    }
    // Light separation prevents an unreadable pile of enemies.
    for (let i = 0; i < enemies.length; i++) for (let j = i + 1; j < enemies.length; j++) {
      const a = enemies[i], b = enemies[j], dx2 = a.x - b.x, dy2 = a.y - b.y, dd2 = dx2 * dx2 + dy2 * dy2, rr = a.r + b.r - 9;
      if (dd2 > 0 && dd2 < rr * rr) { const dd = Math.sqrt(dd2), f = Math.min(2, (rr - dd) * .08); move(a, dx2 / dd * f, dy2 / dd * f); move(b, -dx2 / dd * f, -dy2 / dd * f); }
    }
    if (boss && boss.hp > 0) forge.updateBoss(dt);
    if (mode !== 'playing') return;
    for (const b of bullets) {
      if (forge) forge.guide(b, dt);
      b.px = b.x; b.py = b.y; b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
      if (solid(b.x, b.y, 2)) { if (!forge || !forge.wallHit(b)) { b.life = 0; burst(b.x, b.y, '#cfc6e6', 4, 90); if (juice) juice.spark(b.x, b.y, b.color); continue; } }
      const candidates = boss && boss.hp > 0 ? [...enemies, boss] : enemies;
      for (const e of candidates) {
        if (e.hp <= 0 || b.hit.has(e)) continue;
        // Swept segment test keeps high-speed projectiles from tunneling.
        const vx = b.x - b.px, vy = b.y - b.py, ll = vx * vx + vy * vy;
        const t = ll ? clamp(((e.x - b.px) * vx + (e.y - b.py) * vy) / ll, 0, 1) : 0;
        const ex = e.x - b.px - t * vx, ey = e.y - b.py - t * vy, radius = e.r + b.r;
        if (ex * ex + ey * ey < radius * radius) {
          hitEnemy(e, b.damage, 'bullet', b.arc); b.hit.add(e); b.pierce--;
          if (forge) forge.onHit(e, b);
          if (b.pierce < 0) { b.life = 0; break; }
        }
      }
    }
    bullets = bullets.filter(b => b.life > 0);
    for (const b of hostile) { b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt; if (dist(b, player) < b.r + player.r) { damagePlayer(b.damage); b.life = 0; } if (solid(b.x, b.y, 2)) b.life = 0; }
    hostile = hostile.filter(b => b.life > 0);
    if (mode !== 'playing') return;
    hazards = hazards.filter(h => h.life > -.3);
    if (forge) forge.update(dt, clock);
    if (mode !== 'playing') return;
    // Process deaths from both direct and chained damage.
    enemies = enemies.filter(e => { if (e.hp <= 0) { killEnemy(e); return false; } return true; });
    if (boss && boss.hp <= 0) { burst(boss.x, boss.y, '#f4eefc', 80, 450); if (juice) juice.death({ x: boss.x, y: boss.y, elite: true, boss: true }); kills++; boss.hp = 0; hitstop = .25; shake = 16; finish(true); return; }
    for (const d of drops) {
      d.life -= dt; const dd = dist(d, player);
      if (d.vx) { d.x += d.vx * dt; d.y += d.vy * dt; const f = Math.exp(-dt * 6); d.vx *= f; d.vy *= f; if (Math.abs(d.vx) < 2) d.vx = d.vy = 0; }
      if (dd < player.magnet || d.attract) { d.attract = true; const s = Math.min(1, dt * (5 + 240 / Math.max(dd, 1))); d.x += (player.x - d.x) * s; d.y += (player.y - d.y) * s; }
      if (dd < 23) { d.life = 0; if (juice) juice.pickup(player, d.type); if (d.type === 'heal') { player.hp = Math.min(player.maxHP, player.hp + 22); floating(player.x, player.y, '+22', '#7dffb2', 16); } else gainXP(d.value); }
    }
    drops = drops.filter(d => d.life > 0);
    if (forge && mode === 'playing') forge.updateWave(dt);
    droneTimer -= dt;
    if (player.drones > 0 && droneTimer <= 0) {
      droneTimer = .7 / player.rate;
      for (let i = 0; i < player.drones; i++) {
        const a = clock * 1.5 + i * TAU / player.drones, x = player.x + Math.cos(a) * 70, y = player.y + Math.sin(a) * 70;
        const e = targetNearest(x, y, 550); if (!e) continue;
        const aa = Math.atan2(e.y - y, e.x - x); bullets.push({ x, y, px: x, py: y, vx: Math.cos(aa) * 700, vy: Math.sin(aa) * 700, damage: player.damage * .65, pierce: 0, r: 3, life: .8, color: '#aacbff', hit: new Set() });
      }
    }
    comboTimer = Math.max(0, comboTimer - dt); if (!comboTimer) combo = 0;
    hudTimer -= dt; if (hudTimer <= 0) { hudTimer = .08; updateHUD(); }
  }
  // Attract mode: the title screen plays a short looping skirmish with real effects.
  function titleSim(dt) {
    player.moving = 0; player.recoil = Math.max(0, player.recoil - dt * 10);
    const cx = player.x, cy = player.y;
    menuEnemies.forEach((e, i) => {
      e.orbit += dt * (.16 + i * .03); e.hit = Math.max(0, e.hit - dt); e.squash = Math.max(0, (e.squash || 0) - dt * 6); e.spawnT = Math.max(0, (e.spawnT || 0) - dt);
      const rr = 190 + (i % 2) * 80; e.x = cx + Math.cos(e.orbit) * rr; e.y = cy + Math.sin(e.orbit) * rr * .6;
    });
    menuFire -= dt;
    const t = menuEnemies[menuTarget % menuEnemies.length];
    const aim = Math.atan2(t.y - player.y, t.x - player.x); player.angle += Math.atan2(Math.sin(aim - player.angle), Math.cos(aim - player.angle)) * Math.min(1, dt * 14);
    if (menuFire <= 0) {
      menuFire = { pulse: .26, scatter: .5, arc: .62, bubble: .2 }[chosenWeapon];
      const kind = { pulse: 'star', scatter: 'blade', arc: 'void', bubble: 'bubble' }[chosenWeapon], speed = kind === 'star' ? 900 : kind === 'bubble' ? 620 : 520;
      const spread = kind === 'star' ? [-.12, 0, .12] : kind === 'bubble' ? [-.08 + Math.random() * .16] : [0];
      spread.forEach(s => menuShots.push({ x: player.x + Math.cos(player.angle) * 30, y: player.y - 6 + Math.sin(player.angle) * 30, vx: Math.cos(player.angle + s) * speed, vy: Math.sin(player.angle + s) * speed, kind, color: weaponData[chosenWeapon].color, trail: [], spin: 0, age: 0, wob: Math.random() * 6, life: 1.2, r: 12, target: t }));
      player.recoil = 1; kick.x -= Math.cos(player.angle) * 5; kick.y -= Math.sin(player.angle) * 5;
      if (juice) juice.shot(player, player.angle, chosenWeapon);
    }
    for (const s of menuShots) {
      s.age += dt; s.spin += dt * 13; s.trail.push({ x: s.x, y: s.y }); if (s.trail.length > 7) s.trail.shift();
      const e = s.target;
      // Attract-mode shots home in so every volley lands on screen.
      const ta = Math.atan2(e.y - s.y, e.x - s.x), sp = length(s.vx, s.vy); s.vx += (Math.cos(ta) * sp - s.vx) * Math.min(1, dt * 8); s.vy += (Math.sin(ta) * sp - s.vy) * Math.min(1, dt * 8);
      s.x += s.vx * dt; s.y += s.vy * dt; s.life -= dt;
      if (length(s.x - e.x, s.y - e.y) < 26) {
        s.life = 0; const crit = Math.random() < .2, dmg = Math.round((crit ? 41 : 23) + Math.random() * 6);
        e.hit = .1; e.squash = 1; e.hp -= dmg; floating(e.x, e.y, dmg, crit ? '#ffd257' : '#ffffff', crit ? 18 : 12);
        if (juice) juice.hit(e, 'bullet', crit);
        if (e.hp <= 0) { if (juice) juice.death(e); shake = 3; e.hp = 100; e.orbit += 2.4; e.spawnT = .35; menuTarget++; }
      }
    }
    menuShots = menuShots.filter(s => s.life > 0);
    // Show off the selected character's skill every few seconds.
    menuSkill -= dt;
    if (menuSkill <= 0 && juice) {
      menuSkill = 5.5;
      if (chosenChar === 'deepseek') { const tx = t.x, ty = t.y; juice.whaleCall(tx, ty, .45); menuPending.push({ t: .45, x: tx, y: ty }); }
      else if (chosenChar === 'gpt') { menuBreath = 1; juice.skill(player, 'gpt'); }
      else juice.skill(player, chosenChar);
    }
    for (const s of menuPending) { s.t -= dt; if (s.t <= 0 && !s.done) { s.done = true; juice.whaleSplash(s.x, s.y); shake = 8; menuEnemies.forEach(e => { if (length(e.x - s.x, e.y - s.y) < 240) { e.hit = .1; e.squash = 1; floating(e.x, e.y, 160 + Math.round(Math.random() * 20), '#ff9ad0', 18); } }); } }
    menuPending = menuPending.filter(s => !s.done);
    if (menuBreath > 0) { menuBreath -= dt; juice.breath(player.x + Math.cos(player.angle) * 30, player.y - 6 + Math.sin(player.angle) * 30, player.angle); }
  }
  let menuSkill = 2.5, menuPending = [], menuBreath = 0;
  function selectChar(id) {
    if (!CH.roster[id]) return;
    chosenChar = id; chosenWeapon = CH.roster[id].weapon; menuShots = []; menuSkill = 1.2; menuBreath = 0;
    document.querySelectorAll('#loadouts [data-char]').forEach(x => { const on = x.dataset.char === id; x.classList.toggle('selected', on); x.setAttribute('aria-pressed', String(on)); });
    $('game').dataset.char = id;
    if (forge) forge.preview();
  }
  function buildRoster() {
    const box = $('loadouts'); box.replaceChildren();
    CH.order.forEach((id, i) => {
      const ch = CH.roster[id], b = document.createElement('button'), c = document.createElement('canvas'), name = document.createElement('b'), sub = document.createElement('small'), key = document.createElement('kbd');
      b.type = 'button'; b.dataset.char = id; b.style.setProperty('--char', ch.color); b.setAttribute('aria-label', ch.name + '：' + ch.weaponName + '，技能' + ch.skill);
      c.width = CH.W + 2; c.height = CH.H + 2; c.className = 'card-chibi';
      name.textContent = ch.name; sub.textContent = ch.weaponName; key.textContent = i + 1;
      b.append(key, c, name, sub); b.onclick = () => selectChar(id); box.append(b);
    });
  }
  function drawFrame(canvas, spr) { if (!canvas) return; const g = canvas.getContext('2d'); g.imageSmoothingEnabled = false; g.clearRect(0, 0, canvas.width, canvas.height); g.drawImage(spr.c, 0, 0); }
  function animatePortraits() {
    drawFrame($('showcase-chibi'), CH.pick(chosenChar, clock, Math.sin(clock * .7) > .55, 0, (clock % 3.1) < .12, false));
    document.querySelectorAll('#loadouts [data-char]').forEach((b, i) => { const id = b.dataset.char; drawFrame(b.querySelector('canvas'), CH.pick(id, clock + i * .37, id === chosenChar && Math.sin(clock * 1.3 + i) > .6, 0, ((clock + i) % 3.4) < .12, false)); });
  }
  function drawAvatar() {
    const c = $('hud-avatar'); if (!c) return; const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.clearRect(0, 0, c.width, c.height);
    g.drawImage(CH.frames(chosenChar).idle[0].c, 4, 0, c.width, c.height, 0, 0, c.width, c.height);
  }
  function updateEffects(dt) {
    if (juice) juice.update(dt, player);
    for (const p of particles) { p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 1 - Math.min(.8, dt * p.drag); p.vy *= 1 - Math.min(.8, dt * p.drag); }
    particles = particles.filter(p => p.life > 0);
    for (const t of texts) { t.life -= dt; t.x += t.vx * dt; t.y += t.vy * dt; t.vy += dt * 90; t.vx *= 1 - dt * 3; }
    texts = texts.filter(t => t.life > 0);
    rings.forEach(r => { r.life -= dt; if (r.maxR) r.r = r.maxR * (1 - r.life / r.max); }); rings = rings.filter(r => r.life > 0);
    for (const e of enemies) e.squash = Math.max(0, (e.squash || 0) - dt * 6);
    if (boss) boss.squash = Math.max(0, (boss.squash || 0) - dt * 5);
    player.hurt = Math.max(0, player.hurt - dt);
    const f = Math.exp(-dt * 16); kick.x *= f; kick.y *= f;
    shake = Math.max(0, shake - dt * 22);
  }
  function finish(win) {
    if (mode === 'result') return;
    resultWin = win;
    setMode('result');
    $('result-label').textContent = win ? 'CHECKMATE / 白后已关闭' : elapsed >= 300 ? 'TIME LIMIT / 试验超时' : 'SIGNAL LOST / 试验结束';
    $('result-title').textContent = win ? '协议仍在运行。' : '这次，先到这里。';
    $('result-copy').textContent = win ? '四波试炼完成。换一组模块，再试一条构筑路线。' : elapsed >= 300 ? '试验时限结束。试着用分裂、雷链或引力场提高清场效率。' : '试试翻滚穿过弹幕，利用敌群空隙站定回血。';
    $('result-time').textContent = formatTime(elapsed); $('result-kills').textContent = kills; $('result-level').textContent = String(level).padStart(2, '0');
    $('result-combo').textContent = bestCombo;
    $('game').dataset.result = win ? 'win' : 'lose';
    if (win) playSound('win'); else playSound('lose');
    updateHUD();
  }
  const hpCells = [];
  function updateHUD() {
    const hpRatio = player.hp / player.maxHP;
    $('health-text').textContent = Math.ceil(player.hp) + '/' + player.maxHP;
    $('health-bar').style.width = (hpRatio * 100) + '%';
    $('game').classList.toggle('low-hp', mode === 'playing' && hpRatio < .3);
    $('xp-bar').style.width = Math.min(100, xp / xpNeed * 100) + '%';
    $('xp-text').textContent = xp + '/' + xpNeed; $('level').textContent = 'LV ' + String(level).padStart(2, '0');
    $('timer').textContent = formatTime(Math.max(0, 300 - elapsed)); $('kills').textContent = String(kills).padStart(3, '0'); $('wave').textContent = wave;
    $('weapon-name').textContent = weaponData[chosenWeapon].name; $('weapon-symbol').dataset.weapon = chosenWeapon;
    $('weapon-detail').textContent = autoFire ? 'F 自动射击 · 左键手动瞄准' : '左键射击 · F 自动射击';
    const dashMax = 1.8 * 238 / player.speed;
    $('dash-time').textContent = player.dash > 0 ? player.dash.toFixed(1) : '';
    $('skill-time').textContent = player.skill > 0 ? Math.ceil(player.skill) : '';
    $('dash').style.setProperty('--p', (1 - player.dash / dashMax).toFixed(3)); $('dash').classList.toggle('ready', player.dash <= 0);
    $('skill').style.setProperty('--p', (1 - player.skill / player.skillCD).toFixed(3)); $('skill').classList.toggle('ready', player.skill <= 0);
    if (shownCombo !== combo) {
      const grew = combo > shownCombo; shownCombo = combo; const el = $('combo');
      if (combo >= 3) {
        const tier = combo >= 60 ? ['狂热', 's'] : combo >= 30 ? ['精彩', 'a'] : combo >= 12 ? ['漂亮', 'b'] : ['连击', 'c'];
        el.dataset.tier = tier[1]; $('combo-count').textContent = combo; $('combo-rank').textContent = tier[0];
        $('combo-bonus').textContent = 'BEST ' + bestCombo; el.hidden = false;
        if (grew) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
      } else el.hidden = true;
    }
    $('combo-timer').style.width = (comboTimer / 2.6 * 100) + '%';
    $('objective').textContent = boss ? '躲开白后的落子，完成四波试炼' : '清除敌群，进入波间补给';
    if (boss) { $('boss-bar').style.width = Math.max(0, boss.hp / boss.maxHP * 100) + '%'; $('boss-phase').textContent = 'PHASE 0' + boss.phase; }
    // Read-only diagnostics for local automated verification and future integration.
    $('game').dataset.level = level; $('game').dataset.kills = kills; $('game').dataset.time = elapsed.toFixed(1);
    if (forge) forge.hud();
  }

  /* ---------- Rendering ---------- */
  const fxCanvas = document.createElement('canvas'), fxc = fxCanvas.getContext('2d');
  const bloomA = document.createElement('canvas'), bloomB = document.createElement('canvas'), bloomC = document.createElement('canvas');
  const bA = bloomA.getContext('2d'), bB = bloomB.getContext('2d'), bC = bloomC.getContext('2d');
  let vignette = null, hurtVignette = null, titleShade = null, view = { x0: 0, y0: 0, x1: W, y1: H }, ox = 0, oy = 0;
  const inView = (x, y, pad = 60) => x > view.x0 - pad && x < view.x1 + pad && y > view.y0 - pad && y < view.y1 + pad;
  function shadeCanvas(paint) { const c = document.createElement('canvas'); c.width = bw; c.height = bh; paint(c.getContext('2d')); return c; }
  function drawArenaLive(g, fx) {
    for (const f of arena.fans) {
      if (!inView(f.x, f.y)) continue;
      g.save(); g.translate(f.x, f.y); g.rotate(clock * 7);
      for (let i = 0; i < 5; i++) { g.rotate(TAU / 5); g.fillStyle = i % 2 ? '#4f4680' : '#5a5190'; g.fillRect(-PIX, -f.r, PIX * 3, f.r - PIX * 2); }
      g.restore(); g.fillStyle = '#8f84b8'; g.fillRect(snap(f.x) - PIX * 2, snap(f.y) - PIX * 2, PIX * 4, PIX * 4);
    }
    for (const l of arena.lights) {
      if (!inView(l.x, l.y, 140)) continue;
      if (l.kind === 'lamp') { glow(fx, l.x, l.y + 18, 75, l.color + '30'); glow(fx, l.x, l.y, 22, l.color + 'aa'); }
      else if (l.kind === 'bulb') { const on = .6 + .4 * Math.sin(clock * 3 + l.x * .01); fx.globalAlpha = on; fx.fillStyle = l.color; fx.fillRect(snap(l.x), snap(l.y), PIX, PIX); glow(fx, l.x, l.y, 14, l.color + '88'); fx.globalAlpha = 1; }
      else if (l.kind === 'tank') { const p = .75 + .25 * Math.sin(clock * 2.3 + l.x); glow(fx, l.x, l.y, 70 * p, '#3fe39a55'); }
      else if (l.kind === 'screen') { fx.globalAlpha = .18 + .08 * Math.sin(clock * 9) + (Math.random() < .02 ? .3 : 0); fx.fillStyle = '#3df0ff'; fx.fillRect(l.x - l.w / 2, l.y - l.h / 2, l.w, l.h); fx.globalAlpha = 1; fx.fillStyle = '#9ff6ff'; fx.fillRect(snap(l.x - l.w / 2 + 12), snap(l.y - l.h / 2 + 6 + ((clock * 30) % (l.h - 12))), PIX * 2, PIX); }
      else if (l.kind === 'led') { if (Math.sin(clock * 5 + l.phase) > -.2) { fx.fillStyle = l.color; fx.fillRect(snap(l.x), snap(l.y), PIX * 2, PIX); glow(fx, l.x, l.y, 12, l.color + '77'); } }
      else if (l.kind === 'pad') {
        const p = .5 + .5 * Math.sin(clock * 2); glow(fx, l.x, l.y, 120, '#3df0ff' + Math.round(20 + p * 26).toString(16));
        fx.save(); fx.translate(l.x, l.y); fx.rotate(clock * .6); fx.strokeStyle = '#3df0ff66'; fx.lineWidth = PIX;
        for (let i = 0; i < 3; i++) { fx.beginPath(); fx.arc(0, 0, 175, i * TAU / 3, i * TAU / 3 + .9); fx.stroke(); }
        fx.rotate(-clock * 1.4); fx.strokeStyle = '#ffd25755'; for (let i = 0; i < 4; i++) { fx.beginPath(); fx.arc(0, 0, 100, i * TAU / 4, i * TAU / 4 + .5); fx.stroke(); }
        fx.restore();
      }
    }
  }
  function drawEnemy(g, fx, e) {
    const set = (e.elite ? PXK.elite : PXK.enemy)[e.type] || PXK.enemy.drone;
    const frame = set[Math.floor(clock * 9 + e.phase * 3) % set.length];
    const img = frame.c, hgt = img.height * PIX;
    const bob = e.type === 'drone' ? (Math.sin(clock * 4 + e.phase) > 0 ? PIX : 0) : e.type === 'gunner' ? (Math.sin(clock * 7 + e.phase) > .5 ? PIX : 0) : 0;
    const sq = e.squash || 0, sx = 1 + sq * .32, sy = 1 - sq * .24, spawnScale = 1 - (e.spawnT || 0) / .35;
    const footY = e.y + hgt * .42, flip = player.x < e.x, big = e.elite ? 1.15 : 1;
    g.drawImage(PXK.shadow(img.width * .8), snap(e.x) - snap(img.width * .4 * PIX), snap(footY) - PIX * 2, img.width * .8 * PIX, Math.round(img.width * .8 * .38) * PIX);
    if (e.elite) glow(fx, e.x, e.y, 70, '#ffd25733');
    blit(g, img, e.x, footY - bob, sx * spawnScale * big, sy * spawnScale * big, flip);
    if (frame.glow) blit(fx, frame.glow, e.x, footY - bob, sx * spawnScale * big, sy * spawnScale * big, flip);
    if (e.hit > 0) { g.globalAlpha = Math.min(1, e.hit * 12); blit(g, frame.white, e.x, footY - bob, sx * big, sy * big, flip); g.globalAlpha = 1; }
    if (e.slow > .2) { fx.globalAlpha = .3; blit(fx, frame.white, e.x, footY - bob, sx * big, sy * big, flip); fx.globalAlpha = 1; }
    if (e.elite) blit(g, PXK.crown.c, e.x, footY - hgt * big - PIX * 2 - bob);
    if (e.hp < e.maxHP) {
      const bwid = (e.elite ? 16 : 12) * PIX, x0 = snap(e.x - bwid / 2), y0 = snap(footY - hgt * big - PIX * (e.elite ? 7 : 3));
      g.fillStyle = '#120e22'; g.fillRect(x0 - PIX, y0 - PIX, bwid + PIX * 2, PIX * 3);
      g.fillStyle = e.elite ? '#ffd257' : '#ff4f6d'; g.fillRect(x0, y0, snap(bwid * Math.max(0, e.hp / e.maxHP)), PIX);
    }
  }
  function drawDrops(g, fx) {
    for (const d of drops) {
      if (!inView(d.x, d.y)) continue;
      const s = d.type === 'heal' ? PXK.heart : PXK.gem, bob = Math.sin(clock * 5 + d.phase) > 0 ? PIX : 0, blink = d.life < 6 && Math.sin(clock * 20) > 0;
      if (blink) continue;
      g.drawImage(PXK.shadow(5), snap(d.x) - PIX * 3, snap(d.y) + PIX * 3, PIX * 5, PIX * 2);
      blit(g, s.c, d.x, d.y + PIX * 3 - bob); blit(fx, s.glow, d.x, d.y + PIX * 3 - bob);
      glow(fx, d.x, d.y, 22, d.type === 'heal' ? '#ff5e8a44' : '#3fd8ff44');
    }
  }
  function drawNumbers() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (const t of texts) {
      const age = t.max - t.life, pop = age < .08 ? 1.6 - age / .08 * .6 : 1;
      const img = PXK.number(t.value, t.color, t.big ? 2 : 1);
      const w = Math.round(img.width * pop), h = Math.round(img.height * pop);
      const x = Math.round(t.x / PIX + ox - w / 2), y = Math.round(t.y / PIX + oy - h / 2);
      ctx.globalAlpha = Math.min(1, t.life * 4); ctx.drawImage(img, x, y, w, h);
    }
    ctx.globalAlpha = 1;
  }
  function drawCrosshair() {
    const x = Math.round(pointer.x / vw * bw), y = Math.round(pointer.y / vh * bh), gap = 2 + Math.round(player.recoil * 2);
    ctx.fillStyle = '#120e22'; [[-gap - 4, -1, 5, 3], [gap, -1, 5, 3], [-1, -gap - 4, 3, 5], [-1, gap, 3, 5]].forEach(r => ctx.fillRect(x + r[0], y + r[1], r[2], r[3]));
    ctx.fillStyle = '#ffffff'; [[-gap - 3, 0, 3, 1], [gap + 1, 0, 3, 1], [0, -gap - 3, 1, 3], [0, gap + 1, 1, 3]].forEach(r => ctx.fillRect(x + r[0], y + r[1], r[2], r[3]));
    ctx.fillStyle = '#ff5e8a'; ctx.fillRect(x, y, 1, 1);
  }
  function bloom() {
    const w2 = bloomA.width, h2 = bloomA.height;
    bA.clearRect(0, 0, w2, h2); bA.drawImage(fxCanvas, 0, 0, w2, h2);
    bB.clearRect(0, 0, bloomB.width, bloomB.height); bB.drawImage(bloomA, 0, 0, bloomB.width, bloomB.height);
    bC.clearRect(0, 0, bloomC.width, bloomC.height); bC.drawImage(bloomB, 0, 0, bloomC.width, bloomC.height);
    ctx.imageSmoothingEnabled = true; ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = juice && juice.isReduced() ? .5 : .75; ctx.drawImage(bloomB, 0, 0, bw, bh);
    ctx.globalAlpha = juice && juice.isReduced() ? .4 : .8; ctx.drawImage(bloomC, 0, 0, bw, bh);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.imageSmoothingEnabled = false;
  }
  function render() {
    const k = 1 / PIX, menu = mode === 'title';
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.imageSmoothingEnabled = false; ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#0b0818'; ctx.fillRect(0, 0, bw, bh);
    fxc.setTransform(1, 0, 0, 1, 0, 0); fxc.clearRect(0, 0, bw, bh); fxc.imageSmoothingEnabled = false; fxc.globalAlpha = 1; fxc.globalCompositeOperation = 'source-over';
    const intensity = Math.min(5, shake * .55) * (juice && juice.isReduced() ? .4 : 1);
    const jx = (Math.sin(clock * 91) + Math.sin(clock * 57) * .6) * intensity * PIX * .5, jy = (Math.cos(clock * 79) + Math.sin(clock * 43) * .6) * intensity * PIX * .5;
    ox = Math.round(bw / 2 - (camera.x + kick.x + jx) * k); oy = Math.round(bh / 2 - (camera.y + kick.y + jy) * k);
    view = { x0: -ox * PIX, y0: -oy * PIX, x1: (bw - ox) * PIX, y1: (bh - oy) * PIX };
    ctx.drawImage(arena.canvas, ox, oy);
    ctx.setTransform(k, 0, 0, k, ox, oy); fxc.setTransform(k, 0, 0, k, ox, oy);
    drawArenaLive(ctx, fxc);
    forge.drawUnder(ctx, clock, menu);
    if (juice) juice.under(ctx, fxc, clock, menu);
    drawDrops(ctx, fxc);
    for (const b of (menu ? menuShots : bullets)) {
      if (!inView(b.x, b.y)) continue;
      if (forge.drawBullet(fxc, b, clock)) continue;
      line(fxc, [[b.x - b.vx * .03, b.y - b.vy * .03], [b.x, b.y]], b.color, PIX * 2); glow(fxc, b.x, b.y, 18, b.color + '66');
    }
    // Actors are depth-sorted by their feet.
    const actors = (menu ? menuEnemies : enemies).filter(e => inView(e.x, e.y)).map(e => ({ y: e.y, enemy: e }));
    actors.push({ y: player.y, player: true }); if (boss && !menu) actors.push({ y: boss.y, boss: true }); actors.sort((a, b) => a.y - b.y);
    actors.forEach(a => a.player ? forge.drawPlayer(ctx, player, clock, menu) : a.boss ? forge.drawBoss(ctx, clock) : drawEnemy(ctx, fxc, a.enemy));
    // Skill spotlight: dim the world, then redraw the caster on top so she and the effects pop.
    const dimA = juice && !menu ? juice.dim() : 0;
    if (dimA > 0) { ctx.fillStyle = 'rgba(8,4,22,' + Math.min(.55, dimA * .6).toFixed(3) + ')'; ctx.fillRect(view.x0, view.y0, view.x1 - view.x0, view.y1 - view.y0); forge.drawPlayer(ctx, player, clock, menu); }
    if (juice) juice.solid(ctx);
    if (!menu) for (let i = 0; i < player.drones; i++) {
      const a = clock * 1.5 + i * TAU / player.drones, x = player.x + Math.cos(a) * 70, y = player.y + Math.sin(a) * 70;
      glow(fxc, x, y, 26, '#8ebadf55'); hex(ctx, snap(x), snap(y), 9, '#2d2a5a', '#cfc6e6', Math.PI / 6); fxc.fillStyle = '#86fbff'; fxc.fillRect(snap(x) - PIX, snap(y) - PIX, PIX * 2, PIX * 2);
    }
    for (const b of hostile) {
      if (!inView(b.x, b.y)) continue;
      glow(fxc, b.x, b.y, 26, '#ff4f6d66'); blit(ctx, shotSprite.c, b.x, b.y + PIX * 3); blit(fxc, shotSprite.glow, b.x, b.y + PIX * 3);
    }
    fxc.globalCompositeOperation = 'lighter';
    for (const r of rings) {
      fxc.globalAlpha = Math.max(0, r.life / r.max);
      if (r.kind === 'arc') line(fxc, [[r.x, r.y], [(r.x + r.tx) / 2 + 12, (r.y + r.ty) / 2 - 12], [r.tx, r.ty]], '#b8d4ff', PIX * 2);
      else { fxc.lineWidth = PIX * 2; circle(fxc, r.x, r.y, Math.max(1, r.r), null, r.kind === 'danger' ? '#ff6f8f' : '#8ff8ff'); }
    }
    for (const p of particles) { if (!inView(p.x, p.y, 0)) continue; fxc.globalAlpha = Math.max(0, p.life / p.max); fxc.fillStyle = p.color; fxc.fillRect(snap(p.x), snap(p.y), PIX * p.size, PIX * p.size); }
    fxc.globalAlpha = 1; fxc.globalCompositeOperation = 'source-over';
    forge.drawOver(fxc, clock, menu);
    if (juice) juice.over(fxc, clock, menu);
    // Composite the additive layer, then bloom it.
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(fxCanvas, 0, 0); ctx.globalCompositeOperation = 'source-over';
    bloom();
    if (menu && titleShade) ctx.drawImage(titleShade, 0, 0);
    if (vignette) ctx.drawImage(vignette, 0, 0);
    drawNumbers();
    if (juice) juice.screen(ctx, bw, bh, mode, clock);
    if (mode === 'playing' && (player.hp < player.maxHP * .3 || player.hurt > 0) && hurtVignette) { ctx.globalAlpha = Math.max(player.hurt > 0 ? Math.min(.55, player.hurt * 2) : 0, player.hp < player.maxHP * .3 ? .3 + Math.sin(clock * 6) * .15 : 0); ctx.drawImage(hurtVignette, 0, 0); ctx.globalAlpha = 1; }
    if (mode === 'playing' && pointer.active) drawCrosshair();
  }
  function resize() {
    const host = $('game');
    const cw = host.clientWidth || innerWidth, ch = host.clientHeight || innerHeight;
    dpr = devicePixelRatio || 1;
    // Integer device pixels per buffer pixel keeps every art pixel square.
    const px = Math.max(1, Math.round(Math.min(cw * dpr / 540, ch * dpr / 320)));
    bw = Math.ceil(cw * dpr / px); bh = Math.ceil(ch * dpr / px);
    canvas.width = bw; canvas.height = bh;
    vw = bw * px / dpr; vh = bh * px / dpr; canvas.style.width = vw + 'px'; canvas.style.height = vh + 'px';
    scale = px / dpr / PIX;
    for (const c of [fxCanvas]) { c.width = bw; c.height = bh; }
    bloomA.width = Math.ceil(bw / 2); bloomA.height = Math.ceil(bh / 2); bloomB.width = Math.ceil(bw / 4); bloomB.height = Math.ceil(bh / 4); bloomC.width = Math.ceil(bw / 8); bloomC.height = Math.ceil(bh / 8);
    for (const g of [bA, bB, bC]) g.imageSmoothingEnabled = true;
    vignette = shadeCanvas(g => { const gr = g.createRadialGradient(bw * .5, bh * .5, bh * .25, bw * .5, bh * .5, Math.max(bw, bh) * .72); gr.addColorStop(0, 'transparent'); gr.addColorStop(.75, '#0b081833'); gr.addColorStop(1, '#0b0818c8'); g.fillStyle = gr; g.fillRect(0, 0, bw, bh); });
    hurtVignette = shadeCanvas(g => { const gr = g.createRadialGradient(bw * .5, bh * .5, bh * .42, bw * .5, bh * .5, Math.max(bw, bh) * .66); gr.addColorStop(0, 'transparent'); gr.addColorStop(.6, '#ff2a5a22'); gr.addColorStop(1, '#ff2a5aaa'); g.fillStyle = gr; g.fillRect(0, 0, bw, bh); });
    titleShade = shadeCanvas(g => { const gr = g.createLinearGradient(0, 0, bw, 0); gr.addColorStop(0, '#0b0818f0'); gr.addColorStop(.32, '#0b0818c0'); gr.addColorStop(.55, '#0b081830'); gr.addColorStop(1, '#0b081800'); g.fillStyle = gr; g.fillRect(0, 0, bw, bh); });
    host.style.setProperty('--px', px / dpr + 'px');
  }
  function loop(ts) {
    const rawDt = lastTs ? Math.max(0, (ts - lastTs) / 1000) : 1 / 60, dt = Math.min(.08, rawDt); lastTs = ts;
    if (!document.hidden) {
      clock += dt;
      if (mode === 'playing') {
        if (hitstop > 0) hitstop = Math.max(0, hitstop - dt);
        else { let remaining = slowmo > 0 ? dt * .3 : dt; while (remaining > 1e-7 && mode === 'playing') { const step = Math.min(1 / 60, remaining); update(step); remaining -= step; } }
        slowmo = Math.max(0, slowmo - dt);
      } else if (mode === 'title') {
        titleSim(dt); camera.x += (player.x - bw * PIX * .07 - camera.x) * Math.min(1, dt * 4);
      }
      if (mode === 'playing' || mode === 'result' || mode === 'title') updateEffects(hitstop > 0 ? dt * .25 : slowmo > 0 && mode === 'playing' ? dt * .3 : dt);
      const began = performance.now(); render(); if (mode === 'title' && perfFrames % 2 === 0) animatePortraits(); perfWork += performance.now() - began; perfFrames++;
      perfElapsed += rawDt;
      if (perfElapsed >= .75) { const fps = Math.round(perfFrames / perfElapsed); $('perf').textContent = fps + ' FPS'; $('perf').title = '平均绘制 ' + (perfWork / Math.max(1, perfFrames)).toFixed(1) + ' ms · 当前帧间隔 ' + (rawDt * 1000).toFixed(0) + ' ms · 缓冲 ' + bw + '×' + bh; $('game').dataset.fps = fps; $('game').dataset.draw = (perfWork / Math.max(1, perfFrames)).toFixed(2); perfElapsed = perfFrames = perfWork = 0; }
    }
    requestAnimationFrame(loop);
  }

  let audioCtx = null, master = null;
  function startAudio() {
    try { if (!audioCtx) { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); master = audioCtx.createGain(); master.gain.value = .12; master.connect(audioCtx.destination); } if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {}); } catch (_) { soundOn = false; $('sound').textContent = '声音不可用'; }
  }
  function playSound(type) {
    if (!soundOn || !audioCtx || audioCtx.state !== 'running') return;
    const data = { bubble: [520, 900, .06, 'sine'], pulse: [360, 90, .055, 'square'], scatter: [130, 35, .12, 'sawtooth'], arc: [840, 210, .1, 'triangle'], dash: [230, 650, .12, 'sine'], skill: [180, 35, .38, 'triangle'], hurt: [120, 55, .16, 'sawtooth'], level: [480, 960, .3, 'square'], upgrade: [660, 1100, .16, 'square'], boss: [100, 30, .65, 'triangle'], bossShot: [160, 65, .2, 'triangle'], elite: [180, 40, .2, 'square'], win: [440, 880, .7, 'square'], lose: [180, 40, .7, 'triangle'] }[type];
    if (!data) return;
    const osc = audioCtx.createOscillator(), gain = audioCtx.createGain(), t = audioCtx.currentTime;
    osc.type = data[3]; osc.frequency.setValueAtTime(data[0], t); osc.frequency.exponentialRampToValueAtTime(data[1], t + data[2]);
    gain.gain.setValueAtTime(type === 'pulse' ? .18 : .4, t); gain.gain.exponentialRampToValueAtTime(.001, t + data[2]);
    osc.connect(gain); gain.connect(master); osc.start(t); osc.stop(t + data[2] + .02);
  }
  $('start').onclick = resetGame;
  $('play-again').onclick = resetGame;
  $('restart').onclick = resetGame;
  $('resume').onclick = () => setMode('playing');
  $('back').onclick = $('result-back').onclick = () => setMode('title');
  $('brand').onclick = e => { e.preventDefault(); if (mode === 'playing') setMode('paused'); else if (mode === 'result') setMode('title'); };
  $('pause').onclick = () => { if (mode === 'playing') setMode('paused'); else if (mode === 'paused') setMode('playing'); };
  $('dash').onclick = dash; $('skill').onclick = skill;
  $('auto').onclick = () => { autoFire = !autoFire; $('auto').textContent = '自动射击 ' + (autoFire ? '开' : '关'); $('auto').setAttribute('aria-pressed', String(autoFire)); updateHUD(); };
  $('sound').onclick = () => { soundOn = !soundOn; if (soundOn) { startAudio(); playSound('upgrade'); } $('sound').textContent = '声音 ' + (soundOn ? '开' : '关'); $('sound').setAttribute('aria-pressed', String(soundOn)); };
  $('fullscreen').onclick = () => { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else if ($('game').requestFullscreen) $('game').requestFullscreen().catch(() => toast('当前预览不支持全屏')); else toast('当前浏览器不支持全屏'); };
  buildRoster();
  $('effects').onclick = () => { if (!juice) return; const reduced = juice.setReduced(!juice.snapshot().reduced); $('effects').textContent = '光效 ' + (reduced ? '精简' : '高'); $('effects').setAttribute('aria-pressed', String(reduced)); $('game').dataset.effects = reduced ? 'reduced' : 'high'; };
  addEventListener('keydown', e => {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) return;
    const k = e.key.toLowerCase();
    if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) e.preventDefault();
    if (k === 'tab' && ['playing', 'paused', 'upgrade', 'bench'].includes(mode)) { e.preventDefault(); if (!e.repeat && forge) { if (mode === 'bench') forge.close(); else forge.open(); } return; }
    if (e.repeat && [' ', 'q', 'escape'].includes(k)) return;
    if (mode === 'upgrade' && ['1', '2', '3'].includes(k)) { const b = $('upgrades').children[Number(k) - 1]; if (b) b.click(); return; }
    if (mode === 'title' && ['1', '2', '3', '4'].includes(k)) { selectChar(CH.order[Number(k) - 1]); return; }
    if (mode === 'title' && k === 'enter') { resetGame(); return; }
    if (k === 'escape') { if (mode === 'bench' && forge) forge.close(); else if (mode === 'playing') setMode('paused'); else if (mode === 'paused') setMode('playing'); return; }
    if (mode !== 'playing') return;
    keys.add(k); if (k === ' ') dash(); if (k === 'q') skill();
    if (k === 'f' && !e.repeat) $('auto').click();
  });
  addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
  canvas.addEventListener('pointermove', e => { const r = canvas.getBoundingClientRect(); pointer.x = e.clientX - r.left; pointer.y = e.clientY - r.top; pointer.active = true; });
  canvas.addEventListener('pointerdown', e => { if (e.button !== 0 || mode !== 'playing') return; e.preventDefault(); pointer.down = true; pointer.active = true; const r = canvas.getBoundingClientRect(); pointer.x = e.clientX - r.left; pointer.y = e.clientY - r.top; canvas.focus({ preventScroll: true }); if (canvas.setPointerCapture && e.pointerId !== undefined) canvas.setPointerCapture(e.pointerId); if (fireTimer <= 0) shoot(); });
  addEventListener('pointerup', () => pointer.down = false);
  addEventListener('pointercancel', () => pointer.down = false);
  canvas.addEventListener('lostpointercapture', () => pointer.down = false);
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  function clearInputs() { keys.clear(); pointer.down = false; }
  addEventListener('blur', () => { clearInputs(); if (mode === 'playing') setMode('paused'); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'playing') setMode('paused'); lastTs = 0; });
  // The host pauses this isolated game when another workspace tab is selected.
  addEventListener('message', e => {
    if (parent === window || e.source !== parent || e.origin !== location.origin || e.data?.type !== 'shellcore:pause') return;
    clearInputs();
    if (mode === 'playing') setMode('paused');
    lastTs = 0;
  });
  addEventListener('resize', resize);

  forge = window.createShellcoreForge({
    player, weaponData, rect, circle, line, poly, glow, hex, label, clamp, rand, dist, blit, snap, PIX, char: charOf,
    mode: () => mode, weapon: () => chosenWeapon, wave: () => wave, setWave: v => { wave = v; },
    enemies: () => enemies, boss: () => boss, bullets: () => bullets, hostile: () => hostile, drops: () => drops, fx: () => fxc,
    setMode, spawn, spawnBoss, hitEnemy, damagePlayer, move, pathMove, solid, burst, floating, announce, upgrade,
    clearEnemyShots: () => { hostile = []; hazards = []; },
    sound: playSound, shake: value => { shake = Math.max(shake, value); }, hitstop: v => { hitstop = Math.max(hitstop, v); }, reduced: () => !!juice && juice.isReduced()
  });
  if (window.createShellcoreEffects) juice = window.createShellcoreEffects({ player, rect, circle, line, poly, glow, rand, clamp, blit, snap, PIX, char: charOf, camera: () => camera, scale: () => scale, viewport: () => ({ w: vw, h: vh }) });
  if (juice) { const reduced = juice.snapshot().reduced; $('effects').textContent = '光效 ' + (reduced ? '精简' : '高'); $('effects').setAttribute('aria-pressed', String(reduced)); $('game').dataset.effects = reduced ? 'reduced' : 'high'; }
  menuEnemies = ['drone', 'crawler', 'gunner', 'drone', 'crawler'].map((type, i) => ({ x: 0, y: 0, orbit: i * TAU / 5, r: 22, type, hp: 100, maxHP: 100, phase: i, hit: 0, squash: 0, elite: i === 2 }));
  resize(); setMode('title'); selectChar(chosenChar); render(); requestAnimationFrame(loop);
  // Test-only hooks for local screenshot checks; absent unless the page is opened with ?sctest=1.
  if (/[?&]sctest=1\b/.test(location.search)) window.__shellcoreTest = Object.freeze({
    god() { player.maxHP = player.hp = 99999; },
    supply() { if (mode === 'playing') upgrade(); },
    boss() { if (mode !== 'playing') return; enemies = []; wave = 3; forge.advanceWave(); },
    combo(n) { combo = bestCombo = n; comboTimer = 2.6; updateHUD(); }
  });
  // This surface is intentionally read-only; it does not mutate a running game.
  window.shellcore = Object.freeze({
    snapshot: () => ({ mode, elapsed, kills, level, xp, xpNeed, wave, weapon: chosenWeapon, autoFire, combo, bestCombo, player: { x: player.x, y: player.y, hp: player.hp, maxHP: player.maxHP, damage: player.damage, shots: player.shots, inv: player.inv, dash: player.dash, skill: player.skill }, enemies: enemies.length, projectiles: bullets.length, pickups: drops.length, boss: boss ? { hp: boss.hp, phase: boss.phase } : null, build: forge.snapshot(), stats: { ...stats }, buffer: [bw, bh] })
  });
})();
