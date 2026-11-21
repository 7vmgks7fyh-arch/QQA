/* Original modular combat system. All projectile behaviours are simulated locally. */
window.createShellcoreForge = function (api) {
  'use strict';
  const $ = id => document.getElementById(id), TAU = Math.PI * 2;
  const { player, rect, circle, line, poly, glow, hex, label, clamp, rand, dist } = api;
  const defs = {
    split: { name: '三重施放', glyph: '⋔', color: '#e9a5ee', desc: '每次多发射两枚弹体，伤害为原来的 72%。', result: '三枚弹体扇形齐射' },
    ricochet: { name: '折返弹射', glyph: '⤴', color: '#bda7f2', desc: '撞墙反射两次，命中后弹向另一目标。', result: '撞墙反射、命中转向' },
    shock: { name: '连锁闪电', glyph: 'ϟ', color: '#8de3f1', desc: '命中后向附近至多三个目标传导电弧。', result: '命中生成三段连锁雷电' },
    homing: { name: '追踪回路', glyph: '⌖', color: '#ead58c', desc: '弹体持续修正方向，追踪附近敌人。', result: '弹体追踪最近目标' },
    orbit: { name: '卫星刃环', glyph: '☽', color: '#e1b0ef', desc: '额外生成三枚环绕利刃，切割靠近的敌人。', result: '三枚贴身环绕刃持续切割' },
    nova: { name: '爆裂载荷', glyph: '✧', color: '#edbe7d', desc: '命中后引爆半径 95 的冲击波，弹体只引爆一次。', result: '命中产生范围爆炸' },
    frost: { name: '寒霜结晶', glyph: '❋', color: '#9fc7f7', desc: '命中减速 1.5 秒，虚空场附带冰霜。', result: '命中冻结、减速敌人' },
    siphon: { name: '灵能汲取', glyph: '◈', color: '#a8dfbe', desc: '命中获得的灵能翻倍，帮助找到下一次回血机会。', result: '命中汲取双倍灵能' }
  };
  const weaponArt = {
    pulse: '<g transform="translate(35 40) rotate(-10 130 35)"><path d="M31 26L70 8H163L182 24H249V54H177L155 64H98L87 96H58L69 55H31Z" fill="#4b4c6c" stroke="#bdb6dc" stroke-width="2"/><path d="M78 15H158L174 29H87Z" fill="#9f98bd"/><path d="M108 35H224V47H108Z" fill="#d6c8d9"/><path d="M181 25H245V33H181Z" fill="#837e9f"/><path d="M242 23H255V57H242Z" fill="#c6b7cb" stroke="#eee0ea"/><path d="M249 33H259V47H249Z" fill="#f0d68b"/><path d="M92 57L79 89H65L77 57Z" fill="#272f49"/><path d="M112 64V80H137L150 64" fill="none" stroke="#b3a4cb" stroke-width="3"/><path d="M135 8V1H158V8" fill="#8a82a3" stroke="#c5b9df"/><circle cx="65" cy="33" r="13" fill="#202b47" stroke="#a59ccd"/><circle cx="65" cy="33" r="6" fill="#ebcb8d"/><path d="M95 23V47M101 23V47M107 23V47" stroke="#383d5c" stroke-width="2"/><circle cx="151" cy="51" r="2" fill="#f2d7ec"/></g>',
    scatter: '<g transform="translate(160 75) rotate(-20)"><path d="M-113 30Q-59-64 31-60Q85-57 119-6Q64-35 21-16Q-14 4-47 60L-58 21L-90 23Z" fill="#8a80ae" stroke="#e8d4f4" stroke-width="2"/><path d="M-112 30Q-56-43 17-44Q70-47 117-7Q51-74-14-50Q-70-25-112 30Z" fill="#efdcf6"/><path d="M-44 9Q0-21 40-26L9 6L-47 60Z" fill="#4e507c"/><path d="M-83 17Q-36-27 18-30" fill="none" stroke="#ba9de9" stroke-width="2"/><circle cx="-25" cy="2" r="15" fill="#2b3553" stroke="#b5a4df" stroke-width="2"/><circle cx="-25" cy="2" r="7" fill="#cca9ed"/><path d="M-21-16L-11-32M-54 2L-67-5M5-26L13-40" stroke="#f6e4ff" stroke-width="2"/></g>',
    arc: '<g transform="rotate(-16 160 75)"><path d="M48 89L222 38L230 53L55 107Z" fill="#706783" stroke="#c8bad7" stroke-width="2"/><path d="M66 91L167 62L170 69L67 101Z" fill="#343c61"/><path d="M81 85L85 101M93 81L97 97M105 77L109 93" stroke="#b8a1cd" stroke-width="3"/><circle cx="234" cy="38" r="30" fill="#212b50" stroke="#b6abd9" stroke-width="3"/><path d="M211 61L202 22L225 6L252 11L270 36L255 63" fill="none" stroke="#9c86c5" stroke-width="5"/><circle cx="234" cy="38" r="15" fill="#8a8bd0" stroke="#dfc6fb" stroke-width="2"/><circle cx="230" cy="34" r="7" fill="#e3e8ff"/><path d="M215 24L225 16M249 21L257 31M251 51L242 59" stroke="#d9c6f5" stroke-width="2"/></g>'
  };
  Object.assign(api.weaponData.pulse, { name: '灵符折扇', glyph: '⌁', interval: .22, speed: 850, color: '#ffd257' });
  Object.assign(api.weaponData.scatter, { name: '向日花刃', glyph: '☽', interval: .63, speed: 430, color: '#ff9a3c' });
  Object.assign(api.weaponData.arc, { name: '龙息法杖', glyph: '◉', interval: .8, speed: 490, color: '#e4dcff' });
  api.weaponData.bubble = { name: '鲸潮泡泡枪', glyph: '○', interval: .16, speed: 560, range: 1, color: '#7fe8ff', spread: .05, damage: 1 };
  const P = window.ShellPixel, C = window.ShellChibi, PIX = api.PIX, snap = api.snap, blit = api.blit;
  const starter = { pulse: ['split', 'homing', 'shock'], scatter: ['orbit', 'homing', 'nova'], arc: ['homing', 'nova', 'frost'], bubble: ['split', 'frost', 'ricochet'] };
  // Pixel weapon art for DOM panels: a fresh copy of the sprite, scaled up by CSS.
  function weaponCanvas(weapon) {
    const src = P.weapons[weapon].c, c = P.canvasOf(src.width, src.height);
    c.getContext('2d').drawImage(src, 0, 0); c.className = 'pixel-weapon'; c.style.setProperty('--w', src.width); return c;
  }
  function moduleOrbit(ids) {
    const wrap = document.createElement('div'); wrap.className = 'mod-orbit';
    ids.forEach((id, i) => { const d = defs[id], m = document.createElement('span'); m.className = 'mod-hex'; m.style.setProperty('--mod-color', d.color); m.style.setProperty('--i', i); m.textContent = d.glyph; m.title = d.name; wrap.append(m); });
    return wrap;
  }
  let modules = ['split', 'ricochet', 'shock'], selected = 0, origin = 'playing';
  let soul = 45, focus = 0, focusing = false, focusHeld = false, left = 23, stage = 'combat';
  let fields = [], arcs = [], blasts = [], debris = [], marks = [], recoilStop = 0, power = 1, lastOrbit = 0, buildSignature = '';
  const has = id => modules.includes(id);
  const alive = () => [...api.enemies(), ...(api.boss() && api.boss().hp > 0 ? [api.boss()] : [])].filter(e => e.hp > 0);
  function init() {
    modules = starter[api.weapon()].slice();
    soul = 45; focus = 0; focusing = focusHeld = false; left = 23; stage = 'combat';
    fields = []; arcs = []; blasts = []; debris = []; marks = []; power = 1; recoilStop = lastOrbit = 0;
    selected = 0; hud(); preview();
  }
  // Title showcase: the selected character, her weapon, skill and three stat bars.
  function preview() {
    const ch = api.char(), weapon = ch.weapon, wp = api.weaponData[weapon], ids = starter[weapon];
    const art = $('title-weapon-art'), hero = P.canvasOf(C.W + 2, C.H + 2); hero.className = 'pixel-chibi'; hero.id = 'showcase-chibi';
    const badge = document.createElement('span'); badge.className = 'weapon-badge'; badge.append(weaponCanvas(weapon));
    art.replaceChildren(moduleOrbit(ids), hero, badge); art.dataset.char = ch.id; art.style.setProperty('--char', ch.color);
    art.classList.remove('swap'); void art.offsetWidth; art.classList.add('swap');
    $('title-weapon-name').textContent = ch.name; $('title-char-title').textContent = ch.title + ' · ' + ch.en;
    $('title-weapon-copy').textContent = wp.name + '：' + ch.blurb;
    $('title-skill-name').textContent = 'Q · ' + ch.skill; $('title-skill-desc').textContent = ch.skillDesc;
    $('title-weapon-tags').replaceChildren();
    ids.forEach(id => { const tag = document.createElement('span'); tag.textContent = defs[id].glyph + ' ' + defs[id].name; tag.style.setProperty('--mod-color', defs[id].color); $('title-weapon-tags').append(tag); });
    const stats = $('title-weapon-stats'), rate = { 90: 2, 100: 3, 110: 4, 120: 5 }, spd = { 228: 2, 238: 3, 248: 4, 252: 5 };
    stats.replaceChildren(); [['生命', rate[ch.hp] || 3], ['速度', spd[ch.speed] || 3], ['火力', ch.power]].forEach(([name, v]) => { const row = document.createElement('div'), label = document.createElement('small'), bar = document.createElement('i'); label.textContent = name; bar.style.setProperty('--v', v); row.append(label, bar); stats.append(row); });
  }
  // Ring of homing talismans for Qwen's skill.
  function volley(count, tags) {
    for (let i = 0; i < count; i++) { const a = i * TAU / count; const b = makeBullet(a, { tags: tags.slice(), kind: 'star', life: 2.1, damage: player.damage * 1.3, r: 6, orbitT: .5, orbitA: a, speed0: 760 }); b.x = player.x + Math.cos(a) * 26; b.y = player.y + Math.sin(a) * 26; }
  }
  function refreshBuild() {
    const signature = api.weapon() + ':' + modules.join(',');
    if (signature === buildSignature) return;
    buildSignature = signature;
    $('build-chips').replaceChildren();
    modules.forEach(id => { const e = document.createElement('em'); if (id) { e.textContent = defs[id].name; e.dataset.glyph = defs[id].glyph; e.style.setProperty('--mod-color', defs[id].color); } else { e.className = 'empty'; e.textContent = '空槽'; e.dataset.glyph = '+'; } $('build-chips').append(e); });
    $('weapon-symbol').replaceChildren(weaponCanvas(api.weapon()));
    $('build-name').textContent = modules.filter(Boolean).map(id => defs[id].name).join(' × ') || '原始弹道';
    $('build-description').textContent = ({ scatter: '向日花刃飞出后折返，可往返切割。', arc: '龙晶法球落地生成引力涡，吸附周围敌人。', bubble: '泡泡命中后溅起水花，波及身旁敌人。', pulse: '灵符精准飞射。' })[api.weapon()] + modules.filter(Boolean).map(id => defs[id].result + '。').join('');
  }
  function renderBench() {
    const wp = api.weaponData[api.weapon()]; $('bench-weapon').textContent = wp.name;
    $('bench-close').textContent = origin === 'upgrade' ? 'Esc / 返回补给 ×' : origin === 'paused' ? 'Esc / 返回暂停 ×' : 'Esc / 返回战斗 ×';
    const art = $('bench-glyph'); art.setAttribute('role', 'img'); art.setAttribute('aria-label', wp.name + '结构预览');
    art.replaceChildren(moduleOrbit(modules.filter(Boolean)), weaponCanvas(api.weapon()));
    $('module-slots').replaceChildren(); $('module-inventory').replaceChildren();
    modules.forEach((id, i) => {
      const b = document.createElement('button'); b.className = 'module-slot' + (i === selected ? ' selected' : '');
      b.setAttribute('aria-label', '模块槽 ' + (i + 1) + '：' + (id ? defs[id].name : '空'));
      b.dataset.slot = i;
      const n = document.createElement('small'); n.textContent = '0' + (i + 1);
      const glyph = document.createElement('span'); glyph.textContent = id ? defs[id].glyph : '+';
      const name = document.createElement('b'); name.textContent = id ? defs[id].name : '空模块';
      if (id) b.style.setProperty('--mod-color', defs[id].color);
      b.append(n, glyph, name); b.onclick = () => { selected = i; renderBench(); };
      b.addEventListener('dragover', e => e.preventDefault());
      b.addEventListener('drop', e => { e.preventDefault(); const id2 = e.dataTransfer.getData('text/plain'); if (defs[id2]) { selected = i; equip(id2); } });
      $('module-slots').append(b);
    });
    for (const [id, d] of Object.entries(defs)) {
      const b = document.createElement('button'); b.className = 'module-item' + (has(id) ? ' equipped' : '');
      b.setAttribute('aria-label', '装入' + d.name); b.dataset.module = id; b.draggable = true; b.style.setProperty('--mod-color', d.color);
      const glyph = document.createElement('span'); glyph.textContent = d.glyph;
      const name = document.createElement('b'); name.textContent = d.name;
      const description = document.createElement('small'); description.textContent = d.desc;
      b.append(glyph, name, description); b.onclick = () => equip(id);
      b.addEventListener('dragstart', e => e.dataTransfer.setData('text/plain', id));
      $('module-inventory').append(b);
    }
    refreshBuild();
  }
  function equip(id) {
    modules = modules.map((m, i) => m === id && i !== selected ? null : m); modules[selected] = id;
    selected = (selected + 1) % 3; api.sound('upgrade'); renderBench(); hud();
  }
  function open() {
    if (!['playing', 'paused', 'upgrade', 'title'].includes(api.mode())) return;
    origin = api.mode(); focusing = false; focus = 0; api.setMode('bench'); renderBench();
  }
  function close() { if (api.mode() === 'bench') api.setMode(origin); }
  function modeChanged(next) { $('bench-screen').hidden = next !== 'bench'; if (next !== 'playing') { focusHeld = false; focusing = false; focus = 0; } }
  function makeBullet(angle, options = {}) {
    const weapon = api.weapon(), wp = api.weaponData[weapon], blade = weapon === 'scatter', orb = weapon === 'arc', bub = weapon === 'bubble';
    const b = { x: player.x + Math.cos(angle) * 30, y: player.y + Math.sin(angle) * 30, px: player.x, py: player.y, vx: Math.cos(angle) * wp.speed, vy: Math.sin(angle) * wp.speed, life: blade ? 1.45 : orb ? 1.5 : bub ? 1.05 : 1.35, age: 0, color: wp.color, damage: player.damage * (blade ? 1.45 : orb ? 1.6 : bub ? .62 : 1) * (has('split') ? .72 : 1), pierce: player.pierce + (blade ? 8 : 0) + (has('ricochet') ? 2 : 0), hit: new Set(), arc: false, r: blade ? 16 : orb ? 11 : bub ? 9 : 4, kind: blade ? 'blade' : orb ? 'void' : bub ? 'bubble' : 'star', tags: modules.filter(Boolean).slice(), bounces: has('ricochet') ? 2 : bub ? 1 : 0, spin: rand(0, TAU), wob: rand(0, TAU), trail: [], ...options };
    if (api.bullets().length < 180) api.bullets().push(b);
    return b;
  }
  function fire(angle) {
    if (focusing) return false;
    const count = Math.min(7, player.shots + (has('split') ? 2 : 0));
    for (let i = 0; i < count; i++) makeBullet(angle + (i - (count - 1) / 2) * (api.weapon() === 'scatter' ? .23 : api.weapon() === 'bubble' ? .2 : .16) + (api.weapon() === 'bubble' ? rand(-.06, .06) : 0));
    if (api.weapon() === 'arc') api.shake(1.3);
    return true;
  }
  function guide(b, dt) {
    if (!b.kind) return;
    b.age += dt; b.spin += dt * 13; b.trail.push({ x: b.x, y: b.y }); if (b.trail.length > 7) b.trail.shift();
    if (b.orbitT > 0) {
      // Talismans wheel around the caster in a widening ring, then launch tangentially.
      b.orbitT -= dt; b.orbitA += dt * 7; const r = 34 + (.5 - b.orbitT) * 150;
      b.x = player.x + Math.cos(b.orbitA) * r; b.y = player.y - 6 + Math.sin(b.orbitA) * r * .8; b.vx = b.vy = 0;
      if (b.orbitT <= 0) { const la = b.orbitA + .6; b.vx = Math.cos(la) * b.speed0; b.vy = Math.sin(la) * b.speed0; }
      return;
    }
    let target = null;
    if (b.kind === 'blade' && b.age > .55) {
      if (!b.returned) { b.returned = true; b.hit.clear(); }
      target = player; if (dist(b, player) < 22 && b.age > .7) b.life = 0;
    } else if (b.tags.includes('homing')) {
      let near = 400;
      for (const e of alive()) { const d = dist(e, b); if (d < near && !b.hit.has(e)) { near = d; target = e; } }
    }
    if (target) {
      const a = Math.atan2(target.y - b.y, target.x - b.x), s = Math.hypot(b.vx, b.vy), f = Math.min(1, dt * (b.returned ? 11 : 6));
      b.vx += (Math.cos(a) * s - b.vx) * f; b.vy += (Math.sin(a) * s - b.vy) * f;
      const speed = Math.hypot(b.vx, b.vy) || 1; b.vx *= s / speed; b.vy *= s / speed;
    }
    if (b.kind === 'void' && b.life < .04 && !b.fieldMade) field(b);
    // Bubbles drift on a gentle sine and slow down as they age.
    if (b.kind === 'bubble') { const s = Math.sin(b.age * 14 + b.wob) * 70 * dt, sp = Math.hypot(b.vx, b.vy) || 1; b.x += -b.vy / sp * s; b.y += b.vx / sp * s; const d = Math.exp(-dt * .9); b.vx *= d; b.vy *= d; }
  }
  function field(b) {
    b.fieldMade = true;
    if (fields.length < 7) fields.push({ x: b.x, y: b.y, r: 120, life: 2.2, max: 2.2, tick: 0, frost: b.tags.includes('frost'), damage: b.damage * .34 });
  }
  function wallHit(b) {
    if (!b.kind) return false;
    if (b.kind === 'void' && !b.fieldMade) field(b);
    if (b.bounces <= 0) return false;
    if (api.solid(b.x, b.py, 2)) b.vx *= -1; else b.vy *= -1;
    b.x = b.px; b.y = b.py; b.bounces--; api.burst(b.x, b.y, '#c8b6ee', 5, 100);
    return true;
  }
  function detonate(x, y, radius, damage, skip) {
    blasts.push({ x, y, r: radius, life: .38, max: .38, color: '#ffb347' });
    api.shake(4); api.burst(x, y, '#ffd257', 18, 260);
    if (api.reduced && !api.reduced()) for (let i = 0; i < 9 && debris.length < 90; i++) { const a = rand(0, TAU), s = rand(30, 120); debris.push({ x: x + Math.cos(a) * 10, y: y + Math.sin(a) * 10, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 30, life: .7, max: .7, size: rand(18, 34) }); }
    alive().forEach(e => { if (e !== skip && dist(e, { x, y }) < radius + e.r) api.hitEnemy(e, damage, 'explosion'); });
  }
  function onHit(e, b) {
    if (!b.kind) return;
    if (b.tags.includes('frost')) e.slow = Math.max(e.slow || 0, 1.5);
    if (b.kind === 'void' && !b.fieldMade) field(b);
    if (b.kind === 'bubble' && !b.popped) {
      b.popped = true; blasts.push({ x: e.x, y: e.y, r: 58, life: .26, max: .26, color: '#7fe8ff' });
      alive().forEach(t => { if (t !== e && dist(t, e) < 58 + t.r) api.hitEnemy(t, b.damage * .45, 'splash'); });
    }
    if (b.tags.includes('nova') && !b.exploded) { b.exploded = true; detonate(e.x, e.y, 95 * power, b.damage * .65 * power, e); }
    if (b.tags.includes('shock')) {
      let prev = e, seen = new Set([e]);
      for (let i = 0; i < 3; i++) {
        const choices = alive().filter(t => !seen.has(t) && dist(t, prev) < 185).sort((a, c) => dist(a, prev) - dist(c, prev));
        if (!choices.length) break;
        const target = choices[0]; seen.add(target); arcs.push({ x: prev.x, y: prev.y, tx: target.x, ty: target.y, life: .18 });
        api.hitEnemy(target, b.damage * .55 * power, 'chain'); prev = target;
      }
    }
    if (b.tags.includes('ricochet') && b.bounces > 0) {
      const target = alive().filter(t => t !== e && !b.hit.has(t) && dist(t, b) < 360).sort((a, c) => dist(a, b) - dist(c, b))[0];
      if (target) { const a = Math.atan2(target.y - b.y, target.x - b.x), s = Math.hypot(b.vx, b.vy); b.vx = Math.cos(a) * s; b.vy = Math.sin(a) * s; b.bounces--; }
    }
  }
  function onDamage(e, source) { soul = Math.min(100, soul + (has('siphon') ? 3 : 1.5)); }
  function onDeath(e) {
    recoilStop = Math.max(recoilStop, e.elite ? .045 : .018);
  }
  function interrupt() { focusing = false; focus = 0; }
  function updateFocus(dt, held, moving) {
    focusing = (held || focusHeld) && !moving && !player.dashTime && player.hp < player.maxHP && soul >= 30;
    if (!focusing) { focus = 0; return; }
    focus += dt;
    if (focus >= .95) { focus -= .95; soul -= 30; player.hp = Math.min(player.maxHP, player.hp + 22); api.floating(player.x, player.y, '+22', '#c9dbe9', 18); api.sound('level'); blasts.push({ x: player.x, y: player.y, r: 60, life: .5, max: .5, color: '#bacff4' }); }
  }
  function advanceWave() {
    const next = api.wave() + 1; api.setWave(next); left = 23 + next * 2; stage = 'combat';
    api.setMode('playing'); fields = []; marks = []; api.clearEnemyShots();
    if (next === 4) { stage = 'boss'; api.spawnBoss(); api.announce('CHESS PROTOCOL / FINAL', '终局 · 棋核白后'); }
    else { api.announce('WAVE / 0' + next, next === 2 ? '第二波 · 猎群围场' : '第三波 · 重装潮汐'); for (let i = 0; i < 5 + next * 2; i++) api.spawn(i % 3 === 0 ? 'crawler' : 'drone'); }
    hud();
  }
  function updateWave(dt) {
    if (stage === 'combat') { left = Math.max(0, left - dt); if (!left) { stage = 'cleanup'; api.announce('LAST SIGNALS', '清除剩余敌人，领取补给'); } }
    if (stage === 'cleanup' && !api.enemies().some(e => e.hp > 0)) {
      stage = 'supply'; api.clearEnemyShots(); api.drops().forEach(d => d.attract = true);
      api.upgrade();
    }
  }
  function choices(pool) {
    const behavioural = [
      { id: 'forge-power', name: '共鸣放大器', icon: '✧', type: '模块强化', desc: '雷链、爆炸和引力场强度 +35%；爆炸半径同步扩大。', apply: () => power *= 1.35 },
      { id: 'forge-blades', name: '卫星协议', icon: '☽', type: '构筑变更', desc: '装配卫星刃环，立即获得近身持续切割能力。', apply: () => { if (!has('orbit')) modules[2] = 'orbit'; else power *= 1.3; refreshBuild(); } },
      { id: 'forge-heal', name: '急救与灵能', icon: '◈', type: '生存补给', desc: '立即恢复 35 点生命，并充满灵能，为下一波保留回血机会。', apply: () => { player.hp = Math.min(player.maxHP, player.hp + 35); soul = 100; } }
    ];
    return [behavioural[api.wave() % 3], ...pool.filter(p => !['regen', 'skill'].includes(p.id)).sort(() => Math.random() - .5).slice(0, 2)];
  }
  function update(dt, clock) {
    fields.forEach(f => {
      f.life -= dt; f.tick -= dt;
      alive().forEach(e => {
        const d = dist(e, f) || 1; if (d > f.r * 1.4) return;
        if (e !== api.boss()) api.move(e, (f.x - e.x) / d * 100 * dt, (f.y - e.y) / d * 100 * dt);
        if (f.frost) e.slow = Math.max(e.slow || 0, .3);
        if (f.tick <= 0) api.hitEnemy(e, f.damage * power, 'field');
      });
      if (f.tick <= 0) f.tick = .22;
    }); fields = fields.filter(f => f.life > 0);
    if (has('orbit') && clock - lastOrbit > .22) {
      lastOrbit = clock;
      for (let i = 0; i < 3; i++) { const a = clock * 2.8 + i * TAU / 3, p = { x: player.x + Math.cos(a) * 86, y: player.y + Math.sin(a) * 86 };
        alive().forEach(e => { if (dist(e, p) < e.r + 18) { api.hitEnemy(e, player.damage * .48 * power, 'orbit'); if (has('frost')) e.slow = Math.max(e.slow || 0, .8); } });
      }
    }
    marks.forEach(m => {
      m.time -= dt;
      if (m.time <= 0 && !m.done) {
        m.done = true; api.shake(5);
        const hit = m.shape === 'beam' ? Math.abs(player[m.axis] - m.pos) < m.width / 2 + player.r : Math.abs(player.x - m.x) < m.r + player.r && Math.abs(player.y - m.y) < m.r + player.r;
        if (hit) api.damagePlayer(22);
        if (m.shape !== 'beam') api.burst(m.x, m.y, '#dfb2dd', 20, 220);
      }
    }); marks = marks.filter(m => m.time > -.24);
    arcs.forEach(a => a.life -= dt); arcs = arcs.filter(a => a.life > 0);
    blasts.forEach(b => b.life -= dt); blasts = blasts.filter(b => b.life > 0);
    debris.forEach(d => { d.life -= dt; d.x += d.vx * dt; d.y += d.vy * dt; d.vx *= 1 - dt * 2; d.vy *= 1 - dt * 2; d.spin += dt * 7; }); debris = debris.filter(d => d.life > 0);
  }
  function updateBoss(dt) {
    const b = api.boss(); if (!b) return;
    b.hit = Math.max(0, b.hit - dt); b.angle += dt * .12; b.attack -= dt;
    const a = Math.atan2(player.y - b.y, player.x - b.x), d = dist(b, player);
    if (d > 235) api.pathMove(b, Math.cos(a) * 32 * dt, Math.sin(a) * 32 * dt, dt);
    if (d < b.r + player.r) api.damagePlayer(25);
    if (b.hp < b.maxHP * .5 && b.phase === 1) { b.phase = 2; b.attack = .8; api.announce('QUEEN / ENRAGED', '白后 · 双重落子'); }
    if (b.attack > 0) return;
    b.attack = b.phase === 1 ? 2.5 : 1.8; b.volley++;
    const pattern = b.volley % 3;
    if (pattern === 0) {
      api.announce('ROOK / CROSS', '车线 · 让开十字通道');
      marks.push({ shape: 'beam', axis: 'x', pos: player.x, width: 95, time: 1.15, max: 1.15 }, { shape: 'beam', axis: 'y', pos: player.y, width: 95, time: 1.15, max: 1.15 });
      if (b.phase === 2) marks.push({ shape: 'beam', axis: 'x', pos: player.x + 210, width: 80, time: 1.5, max: 1.5 });
    } else if (pattern === 1) {
      api.announce('KNIGHT / LANDING', '马步 · 预判落点');
      [[0, 0], [-140, -70], [140, 70], [70, -140], [-70, 140]].forEach(p => marks.push({ shape: 'landing', x: player.x + p[0], y: player.y + p[1], r: 55, time: 1.1 + Math.abs(p[0]) * .001, max: 1.4 }));
    } else {
      const n = b.phase === 1 ? 16 : 24;
      for (let i = 0; i < n; i++) { const aa = i * TAU / n + b.volley * .15; api.hostile().push({ x: b.x + Math.cos(aa) * 65, y: b.y + Math.sin(aa) * 65, vx: Math.cos(aa) * 185, vy: Math.sin(aa) * 185, r: 6, damage: 14, life: 5 }); }
      for (let i = 0; i < b.phase + 1; i++) api.spawn('crawler');
    }
    api.sound('bossShot');
  }
  function drawUnder(g, clock, menu) {
    const low = api.reduced && api.reduced(), fx = api.fx();
    for (const f of fields) {
      const a = Math.min(1, f.life * 2);
      g.save(); g.globalAlpha = a * .55; circle(g, f.x, f.y, f.r, '#1a0f3a'); g.restore();
      fx.save(); fx.globalAlpha = a; fx.globalCompositeOperation = 'lighter';
      glow(fx, f.x, f.y, f.r * (low ? 1.2 : 1.8), '#8459ff55'); glow(fx, f.x, f.y, f.r * .6, f.frost ? '#9ff6ff66' : '#d9b8ff55');
      fx.translate(f.x, f.y); fx.rotate(-clock * 3);
      for (let j = 0; j < (low ? 3 : 5); j++) {
        fx.save(); fx.rotate(j * TAU / (low ? 3 : 5)); fx.beginPath(); fx.moveTo(14, 0); fx.bezierCurveTo(40, 40, 85, 40, f.r, 6);
        fx.strokeStyle = j % 2 ? '#d9b8ff' : '#8ff8ff'; fx.lineWidth = PIX * 2; fx.stroke(); fx.restore();
      }
      fx.strokeStyle = '#b48cff'; fx.lineWidth = PIX; fx.setLineDash([PIX * 4, PIX * 3]); fx.beginPath(); fx.arc(0, 0, f.r * 1.05, 0, TAU); fx.stroke(); fx.setLineDash([]);
      fx.restore();
      g.save(); circle(g, f.x, f.y, 16, '#07051a'); g.restore();
    }
    for (const m of marks) {
      const active = m.time <= 0, warn = 1 - Math.max(0, m.time) / m.max, blink = Math.sin(clock * (10 + warn * 20)) > 0;
      g.save();
      if (m.shape === 'beam') {
        const w = m.width, full = 1660;
        g.globalAlpha = active ? .9 : .18 + warn * .22;
        if (m.axis === 'x') rect(g, m.pos - w / 2, 70, w, full, active ? '#ffe0ee' : '#ff2a5a'); else rect(g, 70, m.pos - w / 2, 2260, w, active ? '#ffe0ee' : '#ff2a5a');
        g.globalAlpha = blink || active ? .9 : .45; g.fillStyle = '#ff5e8a';
        if (m.axis === 'x') { g.fillRect(snap(m.pos - w / 2), 70, PIX, full); g.fillRect(snap(m.pos + w / 2) - PIX, 70, PIX, full); }
        else { g.fillRect(70, snap(m.pos - w / 2), 2260, PIX); g.fillRect(70, snap(m.pos + w / 2) - PIX, 2260, PIX); }
        if (active) { const fxx = api.fx(); fxx.globalAlpha = .8; if (m.axis === 'x') rect(fxx, m.pos - w * .3, 70, w * .6, full, '#ff8fc4'); else rect(fxx, 70, m.pos - w * .3, 2260, w * .6, '#ff8fc4'); fxx.globalAlpha = 1; }
      } else {
        const r = m.r; g.globalAlpha = active ? .85 : .25 + warn * .25;
        rect(g, m.x - r, m.y - r, r * 2, r * 2, active ? '#ffe0ee' : '#ff2a5a');
        g.globalAlpha = blink || active ? 1 : .5; g.strokeStyle = '#ff5e8a'; g.lineWidth = PIX; g.strokeRect(snap(m.x - r), snap(m.y - r), snap(r * 2), snap(r * 2));
        const q = r * Math.max(.08, warn); g.globalAlpha = .9; g.strokeStyle = '#ffe0ee'; g.strokeRect(snap(m.x - q), snap(m.y - q), snap(q * 2), snap(q * 2));
        if (!active) { g.fillStyle = '#ffe0ee'; g.fillRect(snap(m.x) - PIX, snap(m.y) - PIX * 4, PIX * 2, PIX * 5); g.fillRect(snap(m.x) - PIX, snap(m.y) + PIX * 2, PIX * 2, PIX * 2); }
      }
      g.restore();
    }
    if (focusing) {
      const fxx = api.fx(); glow(fxx, player.x, player.y, 100, '#7dffb233');
      fxx.save(); fxx.strokeStyle = '#7dffb2'; fxx.lineWidth = PIX * 2; fxx.beginPath(); fxx.arc(player.x, player.y, 48, -Math.PI / 2, -Math.PI / 2 + Math.min(1, focus / .95) * TAU); fxx.stroke();
      for (let i = 0; i < 4; i++) { const a = clock * 3 + i * TAU / 4; fxx.fillStyle = '#c8ffe6'; fxx.fillRect(snap(player.x + Math.cos(a) * 34), snap(player.y + Math.sin(a) * 34 - (clock * 60 + i * 20) % 40), PIX, PIX); }
      fxx.restore();
    }
  }
  function drawBullet(g, b, clock) {
    if (!b.kind) return false;
    g.save(); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round'; g.lineJoin = 'round';
    const low = api.reduced && api.reduced();
    if (b.trail.length > 1) {
      const points = b.trail.map(p => [p.x, p.y]); points.push([b.x, b.y]);
      if (!low) line(g, points, b.color + '55', b.kind === 'star' ? PIX * 3 : PIX * 5);
      line(g, points, b.color, b.kind === 'star' ? PIX : PIX * 2);
    }
    g.translate(b.x, b.y);
    if (b.kind === 'blade') {
      // Claude's sunflower blade: a spinning orange crescent with a petal halo.
      glow(g, 0, 0, 54, '#ff9a3c77'); g.rotate(b.spin);
      g.strokeStyle = '#ff9a3c'; g.lineWidth = PIX * 3; g.beginPath(); g.arc(0, 0, 22, -.5, 2.6); g.stroke();
      g.strokeStyle = '#fff1d6'; g.lineWidth = PIX; g.beginPath(); g.arc(0, 0, 22, .1, 2.2); g.stroke();
      g.fillStyle = '#ffd257'; for (let i = 0; i < 5; i++) { g.rotate(TAU / 5); g.fillRect(PIX * 2, -PIX / 2, PIX * 2, PIX * 2); }
      g.fillStyle = '#ffffff'; g.fillRect(-PIX, -PIX, PIX * 2, PIX * 2);
    } else if (b.kind === 'void') {
      // GPT's dragon-crystal orb: white core, lavender flame ring.
      glow(g, 0, 0, 66, '#b9a6ffaa'); glow(g, 0, 0, 30, '#ffffffaa');
      circle(g, 0, 0, 13, '#d9c8ff'); circle(g, 0, 0, 7, '#ffffff');
      g.rotate(b.spin); g.fillStyle = '#f3effc'; for (let i = 0; i < 4; i++) { g.rotate(TAU / 4); g.fillRect(15, -PIX / 2, PIX * 3, PIX); }
    } else if (b.kind === 'bubble') {
      // 小鲸鱼's bubble: thin ring, bright rim and a highlight that wobbles.
      const r = 10 + Math.sin(b.age * 18 + b.wob) * 1.5; glow(g, 0, 0, 30, '#46d4f077');
      g.fillStyle = '#46d4f033'; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill();
      g.strokeStyle = '#9ff6ff'; g.lineWidth = PIX; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.stroke();
      g.fillStyle = '#ffffff'; g.fillRect(snap(-r * .5), snap(-r * .55), PIX * 2, PIX); g.fillRect(snap(-r * .55), snap(-r * .25), PIX, PIX);
    } else {
      // Qwen's talisman: a gold paper slip with a blue seal, trailing light.
      g.rotate(Math.atan2(b.vy, b.vx)); glow(g, 0, 0, 34, '#ffd25788');
      g.fillStyle = '#ffd257'; g.fillRect(-12, -PIX * 2, 24, PIX * 4); g.fillStyle = '#fff3c4'; g.fillRect(-9, -PIX, 18, PIX * 2);
      g.fillStyle = '#3f6dff'; g.fillRect(-PIX, -PIX, PIX * 2, PIX * 2); g.fillStyle = '#ffffff'; g.fillRect(9, -PIX, PIX * 2, PIX * 2);
    }
    g.restore(); return true;
  }
  function drawOver(g, clock, menu) {
    if (has('orbit') && !menu) {
      g.save(); g.globalCompositeOperation = 'lighter'; g.strokeStyle = '#ff9a3c44'; g.lineWidth = PIX; g.setLineDash([PIX * 2, PIX * 4]); g.beginPath(); g.arc(player.x, player.y, 86, 0, TAU); g.stroke(); g.setLineDash([]); g.restore();
      for (let i = 0; i < 3; i++) { const a = clock * 2.8 + i * TAU / 3, x = player.x + Math.cos(a) * 86, y = player.y + Math.sin(a) * 86;
        drawBullet(g, { x, y, kind: 'blade', color: '#ff9a3c', r: 16, spin: -a * 2, trail: [] }, clock);
      }
    }
    arcs.forEach(a => {
      g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = Math.min(1, a.life * 9);
      const n = 8, pts = Array.from({ length: n + 1 }, (_, i) => [a.x + (a.tx - a.x) * i / n + (i && i < n ? Math.sin(i * 13 + clock * 60) * 14 : 0), a.y + (a.ty - a.y) * i / n + (i && i < n ? Math.cos(i * 11 + clock * 60) * 14 : 0)]);
      line(g, pts, '#3d7bff66', PIX * 5); line(g, pts, '#8ff8ff', PIX * 2); line(g, pts, '#ffffff', PIX);
      const mid = pts[4]; line(g, [mid, [mid[0] + Math.sin(clock * 40) * 30, mid[1] + Math.cos(clock * 37) * 30]], '#8ff8ff', PIX);
      glow(g, a.tx, a.ty, 44, '#8ff8ff88'); g.restore();
    });
    blasts.forEach(b => {
      const t = 1 - b.life / b.max, r = b.r * (1 - Math.pow(1 - t, 3));
      g.save(); g.globalCompositeOperation = 'lighter';
      g.globalAlpha = Math.max(0, 1 - t * 1.6); circle(g, b.x, b.y, Math.max(1, b.r * .55 * (1 - t)), '#fff4d0'); glow(g, b.x, b.y, b.r * 1.5, b.color + 'aa');
      g.globalAlpha = 1 - t; g.strokeStyle = b.color; g.lineWidth = PIX * Math.max(1, Math.round(4 * (1 - t))); g.beginPath(); g.arc(b.x, b.y, Math.max(1, r), 0, TAU); g.stroke();
      g.restore();
    });
    debris.forEach(d => { const t = 1 - d.life / d.max; g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = Math.max(0, 1 - t); glow(g, d.x, d.y, d.size * (1 + t), t < .4 ? '#ffd257aa' : '#ff5e3a66'); g.restore(); });
  }
  // The selected character as an animated chibi; the weapon pivots at her front hand.
  function drawPlayer(g, p, clock, menu) {
    const fx = api.fx(), ch = api.char(), cos = Math.cos(p.angle), sin = Math.sin(p.angle), flip = cos < 0;
    const spr = C.pick(ch.id, clock, p.moving, sin, (clock % 3.6) < .12, p.hurt > .15 && !menu);
    const dashing = p.dashTime > 0, sx = dashing ? 1.18 : 1, sy = dashing ? .84 : 1;
    const footY = p.y + 33, hurtBlink = p.inv > .1 && !menu && Math.sin(clock * 40) > 0;
    g.drawImage(P.shadow(16), snap(p.x) - PIX * 8, snap(p.y + 22), PIX * 16, PIX * 6);
    const back = sin < -.55, hx = p.x + (flip ? -14 : 14), hy = p.y - 6;
    const drawGun = () => {
      const w = P.weapons[ch.weapon], kick = p.recoil * PIX * 2;
      for (const [ctx, img] of [[g, w.c], [fx, w.glow]]) { if (!img) continue; ctx.save(); ctx.translate(snap(hx), snap(hy)); ctx.rotate(p.angle); if (flip) ctx.scale(1, -1); ctx.drawImage(img, -PIX * 2 - kick, -w.h * PIX / 2, w.w * PIX, w.h * PIX); ctx.restore(); }
    };
    if (back) drawGun();
    // Invulnerability flickers the sprite instead of hiding the character under a white silhouette.
    g.globalAlpha = hurtBlink ? .45 : 1; blit(g, spr.c, p.x, footY, sx, sy, flip); g.globalAlpha = 1;
    if (p.hurt > .25 && !menu) { g.globalAlpha = (p.hurt - .25) * 6; blit(g, spr.white, p.x, footY, sx, sy, flip); g.globalAlpha = 1; }
    if (!back) drawGun();
    if (p.recoil > .6 && !menu) glow(fx, p.x + cos * 52, p.y - 6 + sin * 52, 30, ch.color + '88');
  }
  function drawBoss(g, clock) {
    const b = api.boss(); if (!b) return;
    const fx = api.fx(), spr = P.queen[b.phase === 2 ? 1 : 0], footY = b.y + 52, float = Math.sin(clock * 2) > 0 ? PIX : 0;
    const sq = b.squash || 0, sx = 1 + sq * .12, sy = 1 - sq * .1;
    g.drawImage(P.shadow(40), snap(b.x) - PIX * 20, snap(footY) - PIX * 4, PIX * 40, PIX * 15);
    glow(fx, b.x, b.y, 170, b.phase === 2 ? '#ff5ea844' : '#b48cff33');
    fx.save(); fx.globalCompositeOperation = 'lighter'; fx.translate(b.x, b.y + 10); fx.rotate(clock * .5); fx.strokeStyle = b.phase === 2 ? '#ff5ea8aa' : '#d9b8ff88'; fx.lineWidth = PIX; fx.setLineDash([PIX * 5, PIX * 3]); fx.beginPath(); fx.arc(0, 0, 92, 0, TAU); fx.stroke(); fx.setLineDash([]); fx.restore();
    for (let i = 0; i < 4; i++) { const a = clock * (b.phase === 2 ? 1.4 : .8) + i * TAU / 4, x = b.x + Math.cos(a) * 118, y = b.y + Math.sin(a) * 70; blit(g, P.pawn.c, x, y + 10); }
    blit(g, spr.c, b.x, footY - float, sx, sy); blit(fx, spr.glow, b.x, footY - float, sx, sy);
    if (b.hit > 0) { g.globalAlpha = Math.min(1, b.hit * 10); blit(g, spr.white, b.x, footY - float, sx, sy); g.globalAlpha = 1; }
  }
  function hud() {
    $('soul-value').textContent = Math.floor(soul) + ' / 100'; $('soul-bar').style.width = soul + '%';
    $('focus-progress').style.width = Math.min(100, focus / .95 * 100) + '%';
    $('focus-status').textContent = focusing ? '修复中 · 松开或移动取消' : soul < 30 ? '灵能不足 · 命中积能' : '30 灵能 / 22 生命';
    $('wave-countdown').textContent = stage === 'combat' ? '本波增援 ' + Math.ceil(left) + 's · 之后清场' : stage === 'cleanup' ? '清场中 / 剩余 ' + api.enemies().filter(e => e.hp > 0).length : stage === 'boss' ? '最终波 / 棋核白后' : '补给与配装';
    $('wave').textContent = api.wave();
    $('objective').textContent = stage === 'boss' ? '躲开车线与马步，击败白后' : stage === 'cleanup' ? '清除剩余敌人，领取三选一补给' : '左键射击 / Tab 自由组合武器模块';
    refreshBuild();
    $('game').dataset.stage = stage; $('game').dataset.modules = modules.filter(Boolean).join(','); $('game').dataset.soul = soul.toFixed(0);
  }
  $('forge-toggle').onclick = open; $('supply-build').onclick = open; $('bench-close').onclick = close;
  $('module-remove').onclick = () => { modules[selected] = null; renderBench(); hud(); };
  $('focus').addEventListener('pointerdown', e => { e.preventDefault(); focusHeld = true; });
  window.addEventListener('pointerup', () => focusHeld = false);
  init();
  return { init, preview, fire, volley, guide, wallHit, onHit, onDamage, onDeath, interrupt, updateFocus, updateWave, update, updateBoss, drawUnder, drawOver, drawBullet, drawPlayer, drawBoss, open, close, modeChanged, hud, choices, advanceWave,
    canSpawn: () => stage === 'combat', isFocusing: () => focusing,
    hitStop(dt) { if (recoilStop <= 0) return false; recoilStop -= dt; return true; },
    snapshot: () => ({ modules: modules.slice(), soul, focus, stage, left, fields: fields.length, arcs: arcs.length, marks: marks.length, power })
  };
};
