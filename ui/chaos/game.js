/* 熵核回廊 / original offline side-scrolling action roguelite. */
(() => {
  'use strict';
  const cv = document.getElementById('cv'), ctx = cv.getContext('2d', {alpha:false,desynchronized:true});
  const ui = document.getElementById('ui'), bubble = document.getElementById('bubble');
  const art = window.ChaosPixelArt || window.ChaosArt, actionKit = window.ChaosCombat, visualKit = window.ChaosVFX;
  if (!art || !actionKit || !visualKit) { ui.textContent = '战斗资源加载失败，请刷新游戏。'; return; }
  const W = 960, H = 540, WORLD = 1840, GROUND = 470, GRAVITY = 1550;
  const META_KEY = 'qq-chaos-meta-v1', HISTORY_KEY = 'qq-chaos-history-v1';
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const rnd = (lo, hi) => lo + Math.random() * (hi - lo);
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const shuffle = a => a.slice().sort(() => Math.random() - .5);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const number = (v, fallback = 0) => Number.isFinite(Number(v)) ? Number(v) : fallback;
  const clock = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
  let storageOK = true;
  function read(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } }
  function write(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { storageOK = false; return false; } }
  const raw = read(META_KEY, {});
  const meta = { crystals: clamp(number(raw.crystals), 0, 1e7), vitality: clamp(Math.floor(number(raw.vitality)), 0, 6), power: clamp(Math.floor(number(raw.power)), 0, 6), recovery: clamp(Math.floor(number(raw.recovery)), 0, 6), best: clamp(number(raw.best), 0, 15), wins: Math.max(0, number(raw.wins)), sound: raw.sound !== false, ai: raw.ai === true };
  const heroes = {
    deepseek: { name: '小鲸鱼', title: '潮汐剑使', weapon: '鲸潮四连斩', skill: '鲸落 · 贯穿潮汐', ultimate: '深海回响', desc: '潮刃四连斩与挑空追击。闪避、空中和连段可派生不同潮汐技能。', hp: 118, atk: 21, speed: 278, interval: .24, cd: 7, color: '#46d4f0' },
    claude: { name: 'Claude', title: '落日花剑', weapon: '花刃回旋', skill: '向日花舞 · 回旋刃', ultimate: '盛放时刻', desc: '快速多段花刃，轻巧突进。连段派生连续盛放，擅长贴身追击。', hp: 102, atk: 18, speed: 302, interval: .18, cd: 6, color: '#ff9a3c' },
    gpt: { name: 'GPT', title: '白龙破阵者', weapon: '龙骨重刃', skill: '龙息 · 烈焰冲击', ultimate: '苍白龙临', desc: '高生命重剑，四段断岳。重击挑空，派生龙息在前方连续爆发。', hp: 145, atk: 29, speed: 251, interval: .34, cd: 8, color: '#d9c8ff' },
    qwen: { name: '千问', title: '雷符行者', weapon: '千灯灵符', skill: '千灯符阵 · 雷链', ultimate: '万象归一', desc: '远程灵符，空中齐射。闪避与连段可派生追影符阵和连环雷狱。', hp: 94, atk: 15, speed: 288, interval: .28, cd: 7, color: '#ffd257' }
  };
  const order = ['deepseek', 'claude', 'gpt', 'qwen'];
  const floors = [
    { name: '雨幕旧城', color: '#46d4f0', dark: '#091621', boss: '铁幕守卫', kind: 'warden' },
    { name: '镜渊实验场', color: '#bc86ff', dark: '#160e28', boss: '棱镜织者', kind: 'weaver' },
    { name: '熵核中枢', color: '#ff7857', dark: '#24101c', boss: '零号熵核', kind: 'core' }
  ];
  const blessings = [
    { id: 'edge', name: '锋刃回路', tag: '强袭', color: '#ff9a3c', icon: '✦', desc: '所有伤害提高 18%。', apply: p => { p.power *= 1.18; } },
    { id: 'haste', name: '超频指令', tag: '迅捷', color: '#46d4f0', icon: '»', desc: '攻击速度提高 15%，移动速度提高 6%。', apply: p => { p.interval *= .85; p.speed *= 1.06; } },
    { id: 'heart', name: '生命增幅', tag: '守护', color: '#7be3b2', icon: '♥', desc: '生命上限 +25，立即恢复 25 点生命。', apply: p => { p.maxHp += 25; p.hp = Math.min(p.maxHp, p.hp + 25); } },
    { id: 'crit', name: '破绽解析', tag: '强袭', color: '#ff9a3c', icon: '◇', desc: '暴击率 +12%；暴击造成双倍伤害。', apply: p => { p.crit = Math.min(.8, p.crit + .12); } },
    { id: 'ember', name: '余烬刀锋', tag: '灼烧', color: '#ff6b65', icon: '火', desc: '命中附加 3 秒灼烧；重复获得提高灼烧伤害。', apply: p => { p.burn += 5; } },
    { id: 'frost', name: '冻结协议', tag: '寒霜', color: '#7ddcff', icon: '霜', desc: '命中减速 35%，持续 2 秒；对减速敌人伤害 +10%。', apply: p => { p.frost += 1; } },
    { id: 'chain', name: '电弧联结', tag: '雷鸣', color: '#ffd257', icon: '雷', desc: '每第 4 次命中，向附近另一名敌人弹射雷电。', apply: p => { p.chain += 1; } },
    { id: 'leech', name: '生命回收', tag: '守护', color: '#7be3b2', icon: '+', desc: '击败敌人恢复 3 点生命。', apply: p => { p.leech += 3; } },
    { id: 'dash', name: '残影锋线', tag: '迅捷', color: '#46d4f0', icon: '↠', desc: '闪避穿过敌人造成伤害，闪避冷却减少 15%。', apply: p => { p.dashPower += .65; p.dashMax *= .85; } },
    { id: 'cool', name: '冷却重构', tag: '灵能', color: '#bc86ff', icon: '⌁', desc: '技能冷却缩短 20%，立即刷新技能。', apply: p => { p.skillMax *= .8; p.skillCd = 0; } },
    { id: 'energy', name: '熵能汲取', tag: '灵能', color: '#bc86ff', icon: '◎', desc: '终结技充能速度 +35%，立即获得 25 点能量。', apply: p => { p.energyGain += .35; p.energy = Math.min(100, p.energy + 25); } },
    { id: 'armor', name: '相位装甲', tag: '守护', color: '#7be3b2', icon: '▣', desc: '受到的伤害降低 12%（最多降低 55%）。', apply: p => { p.armor = Math.min(.55, p.armor + .12); } },
    { id: 'wing', name: '轻羽跃迁', tag: '迅捷', color: '#46d4f0', icon: '↑', desc: '额外增加一次空中跳跃，空中攻击伤害 +15%。', apply: p => { p.maxJumps += 1; p.airPower += .15; } },
    { id: 'shield', name: '入场护盾', tag: '守护', color: '#7be3b2', icon: '⬡', desc: '每个房间获得 20 点护盾，立即补充护盾。', apply: p => { p.roomShield += 20; p.shield += 20; } },
    { id: 'echo', name: '剑气余波', tag: '强袭', color: '#ff9a3c', icon: '〰', desc: '近战终结击额外发射剑气；千问的灵符伤害 +20%。', apply: p => { p.echo += 1; } },
    { id: 'gold', name: '赏金回路', tag: '富饶', color: '#ffd257', icon: '◆', desc: '后续金币掉落提高 35%，立即获得 30 金币。', apply: p => { p.goldGain += .35; run.gold += 30; } },
    { id: 'pulse', name: '冲击共鸣', tag: '灵能', color: '#bc86ff', icon: '◉', desc: '技能伤害提高 30%，施放时获得短暂无敌。', apply: p => { p.skillPower += .3; } },
    { id: 'heal', name: '应急修复', tag: '修复', color: '#7be3b2', icon: '✚', desc: '立即恢复 45% 最大生命，并永久增加 5 点生命上限。', apply: p => { p.maxHp += 5; p.hp = Math.min(p.maxHp, p.hp + p.maxHp * .45); } }
  ];
  let mode = 'home', selected = 'deepseek', run = null, p = null;
  let enemies = [], shots = [], fx = [], texts = [], platforms = [], waves = 0, waveWait = 0;
  let camera = 0, shake = 0, hitstop = 0, bgTime = 0, last = performance.now(), accumulator = 0;
  // Cinematic camera: a closer default framing, vertical follow and punch-in zoom for skills and finishers.
  const BASE_ZOOM = 1.18, SIGNATURE = { deepseek: 'crystal', qwen: 'storm', gpt: 'inferno', claude: 'blossom' };
  let zoom = BASE_ZOOM, camY = GROUND - (H - 56) / BASE_ZOOM, punch = 0, impactFrame = 0;
  let pausedFrom = 'combat', soundCtx = null, bubbleUntil = 0, lineSerial = 0, lineBusy = false;
  let offers = [], doors = [], shopStock = [], held = new Set(), pressed = new Set(), mouseHeld = false;
  let uid = 0, combat = null;
  const visuals = visualKit.create({ width: W, height: H });
  const dpr = art.style === 'detailed-pixel' ? 1 : Math.min(1.5, window.devicePixelRatio || 1);
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  function beep(freq = 240, duration = .06, type = 'triangle', gain = .035) {
    if (!meta.sound) return;
    try {
      if (!soundCtx) soundCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (soundCtx.state === 'suspended') soundCtx.resume().catch(() => {});
      const oscillator = soundCtx.createOscillator(), volume = soundCtx.createGain();
      oscillator.type = type; oscillator.frequency.setValueAtTime(freq, soundCtx.currentTime);
      oscillator.frequency.exponentialRampToValueAtTime(Math.max(40, freq * .45), soundCtx.currentTime + duration);
      volume.gain.setValueAtTime(gain, soundCtx.currentTime); volume.gain.exponentialRampToValueAtTime(.001, soundCtx.currentTime + duration);
      oscillator.connect(volume); volume.connect(soundCtx.destination); oscillator.start(); oscillator.stop(soundCtx.currentTime + duration);
    } catch { /* 静音设备不影响游戏。 */ }
  }
  function controls() {
    return '<div class="cx-help"><kbd>A D</kbd> / <kbd>← →</kbd> 移动　<kbd>Space</kbd> 二段跳　<kbd>J</kbd> / 鼠标左键 轻击　<kbd>U</kbd> 重击　<kbd>W / S + U</kbd> 挑空 / 震地<br><kbd>K</kbd> / <kbd>Shift</kbd> 闪避　<kbd>L</kbd> / <kbd>Q</kbd> 技能　<kbd>I</kbd> / <kbd>R</kbd> 终结技　<kbd>E</kbd> 下一扇门　<kbd>Tab</kbd> 构筑　<kbd>Esc</kbd> 暂停</div>';
  }
  function menu(html, cls = '') {
    cv.tabIndex = -1; ui.className = 'on ' + cls; ui.innerHTML = html;
    held.clear(); pressed.clear(); mouseHeld = false;
  }
  function hideMenu() { cv.tabIndex = 0; ui.className = ''; ui.replaceChildren(); cv.focus({ preventScroll: true }); }
  function tags() { return run?.blessings.length ? '<div class="cx-tags">' + run.blessings.map(id => { const b = blessings.find(x => x.id === id); return '<span style="--c:' + b.color + '">' + b.name + '</span>'; }).join('') + '</div>' : '<p class="cx-p">暂未获得祝福</p>'; }
  function home() {
    combat?.reset(); visuals.clear();
    mode = 'home'; run = null; p = null; enemies = []; shots = []; fx = []; texts = []; bubble.hidden = true;
    const upgrade = (id, name, detail) => {
      const lv = meta[id], cost = 25 + lv * 20;
      return '<button class="cx-up" data-up="' + id + '" ' + (lv >= 6 || meta.crystals < cost ? 'disabled' : '') + '><b>' + name + ' · ' + lv + '/6</b><small>' + detail + '</small><i>' + (lv >= 6 ? '已满级' : cost + ' 晶核') + '</i></button>';
    };
    menu('<section class="cx-box"><p class="cx-eyebrow">SIDE-SCROLLING ACTION / ROGUELITE</p><h1 class="cx-title">熵核回廊</h1><p class="cx-sub">ENTROPY CORRIDOR</p><p class="cx-p">高清立绘动作 · 四段连击 · 浮空追击 · 技能派生 · 必杀演出<br>穿过三层失控的城市，把每一次倒下变成下一次的力量。</p><div class="cx-row">' + order.map(id => {
      const h = heroes[id]; return '<button class="cx-card ' + (selected === id ? 'sel' : '') + '" style="--c:' + h.color + '" data-hero="' + id + '" aria-pressed="' + (selected === id) + '"><canvas width="300" height="380" data-sprite="' + id + '" aria-hidden="true"></canvas><h3>' + h.name + '<small>' + h.title + '</small></h3><p>' + h.desc + '</p><p><b>HP ' + (h.hp + meta.vitality * 10) + '</b> · ' + h.weapon + '</p></button>';
    }).join('') + '</div><button class="cx-btn" data-action="start">进入回廊 →</button><button class="cx-btn ghost" data-action="manual">连招手册</button><button class="cx-btn ghost" data-action="exit">返回游戏厅</button><div class="cx-meta-info">晶核 <b class="cx-crys">' + meta.crystals + '</b>　最深进度 ' + Math.floor(meta.best / 5) + ' 层 ' + meta.best % 5 + ' 间　通关 ' + meta.wins + ' 次</div><div class="cx-meta">' + upgrade('vitality', '生命强化', '每级永久生命 +10') + upgrade('power', '武装强化', '每级永久攻击 +5%') + upgrade('recovery', '回收强化', '每级清房恢复 +2') + '</div><div class="cx-options"><button data-action="sound">音效：' + (meta.sound ? '开' : '关') + '</button><button data-action="ai">伙伴台词：' + (meta.ai ? 'AI 模型' : '离线') + '</button><span>AI 台词可选，战斗无需模型与网络</span></div>' + controls() + (!storageOK ? '<p class="cx-warning">浏览器存储不可用，本次进度无法保存。</p>' : '') + '</section>');
    ui.querySelectorAll('[data-sprite]').forEach(el => art.drawPortrait(el, el.dataset.sprite));
  }
  function start() {
    const h = heroes[selected];
    run = { id: 'cx-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7), hero: selected, floor: 1, room: 1, type: 'combat', gold: 0, kills: 0, cleared: 0, crystals: 0, time: 0, damage: 0, bestCombo: 0, blessings: [], settled: false, roomDone: false, hurtSaid: false };
    p = { x: 160, y: GROUND, vx: 0, vy: 0, w: 34, h: 104, face: 1, hp: h.hp + meta.vitality * 10, maxHp: h.hp + meta.vitality * 10, power: h.atk * (1 + meta.power * .05), speed: h.speed, interval: h.interval, crit: .08, armor: 0, jumps: 0, maxJumps: 2, grounded: true, attackCd: 0, combo: 0, comboTime: 0, streak: 0, streakTime: 0, skillCd: 0, skillMax: h.cd, skillPower: 1, dashCd: 0, dashMax: .85, dashTime: 0, dashPower: 0, dashHits: new Set(), invul: 1, energy: 0, energyGain: 1, burn: 0, frost: 0, chain: 0, leech: 0, echo: 0, airPower: 0, shield: 0, roomShield: 0, goldGain: 1, hits: 0, swing: 0 };
    p.coyote = .1; p.jumpBuffer = 0; p.hurtTime = 0; p.animTime = 0; p.attackFace = 1; p.prevX = p.x; p.prevY = p.y; p.lastMove = '';
    createCombat(); enterRoom('combat'); speak('start'); beep(460, .16);
  }
  function enterRoom(type) {
    mode = 'combat'; run.type = type; run.roomDone = false; run.hurtSaid = false;
    combat?.reset(); visuals.clear();
    enemies = []; shots = []; fx = []; texts = []; hitstop = 0; shake = 0; camera = 0;
    p.landingHit = null;
    p.x = 150; p.y = GROUND; p.vx = p.vy = 0; p.invul = 1; p.grounded = true; p.jumps = 0; p.dashTime = 0; p.shield = p.roomShield; p.prevX = p.x; p.prevY = p.y; p.coyote = .1; p.jumpBuffer = 0;
    platforms = [{ x: 340, y: 362, w: 210 }, { x: 740, y: 308, w: 210 }, { x: 1130, y: 370, w: 220 }];
    hideMenu(); float(p.x, p.y - 88, floors[run.floor - 1].name + ' · ' + run.room + '/5', floors[run.floor - 1].color, 2.5);
    if (type === 'rest') {
      const healed = Math.min(p.maxHp - p.hp, Math.ceil(p.maxHp * .4)); p.hp += healed;
      mode = 'rest'; menu('<section class="cx-box"><p class="cx-sub">SAFE ROOM</p><h2 class="cx-h">片刻安宁</h2><p class="cx-p">修复舱恢复了 ' + Math.round(healed) + ' 点生命。下一扇门，仍在等你。</p><button class="cx-btn" data-action="utility-leave">继续探索 →</button></section>', 'clear');
    } else if (type === 'shop') {
      mode = 'shop'; shopStock = shuffle(blessings.filter(b => b.id !== 'gold')).slice(0, 3).map((b, i) => ({ id: b.id, cost: 45 + i * 15, sold: false })); showShop();
    } else if (type === 'boss') { waves = 0; enemies.push(makeEnemy(floors[run.floor - 1].kind, 1320, true)); speak('floor'); }
    else { waves = type === 'elite' ? 3 : 2; spawnWave(); }
  }
  function makeEnemy(type, x, boss = false) {
    const elite = run.type === 'elite' && !boss;
    const stats = boss ? [800 + run.floor * 220, 18 + run.floor * 3, 74] : ({ hunter: [55, 9, 32], gunner: [43, 8, 30], drone: [36, 8, 24], brute: [115, 15, 48] }[type] || [55, 9, 32]);
    const maxHp = stats[0] * (boss ? 1 : 1 + (run.floor - 1) * .38) * (elite ? 1.55 : 1);
    return { id: ++uid, type, boss, elite, x, y: type === 'drone' ? GROUND - rnd(90, 170) : GROUND, vy: 0, vx: 0, w: stats[2], h: boss ? 146 : type === 'drone' ? 60 : type === 'brute' ? 112 : 92, hp: maxHp, maxHp, damage: stats[1], speed: boss ? 125 : type === 'brute' ? 80 : rnd(95, 135), cd: boss ? 1.2 : rnd(.5, 1.7), hitstun: 0, launched: false, grounded: type !== 'drone', wind: 0, intent: '', aim: 1, hit: 0, burn: 0, burnTime: 0, frost: 0, attackN: 0, t: rnd(0, 6) };
  }
  function spawnWave() {
    if (!run || waves <= 0) return;
    waves--; waveWait = 0;
    const count = 3 + run.floor + (run.type === 'elite' ? 1 : 0);
    for (let i = 0; i < count; i++) {
      const type = run.floor === 1 && run.room === 1 ? (i % 3 === 0 ? 'gunner' : 'hunter') : pick(['hunter', 'hunter', 'gunner', 'drone', 'brute']);
      let x = clamp(p.x + (i % 2 ? -1 : 1) * rnd(340, 700), 90, WORLD - 90);
      if (Math.abs(x - p.x) < 200) x = p.x < WORLD / 2 ? WORLD - 180 : 180;
      enemies.push(makeEnemy(type, x)); particles(x, GROUND - 30, '#bc86ff', 12);
    }
    float(p.x, p.y - 120, waves ? '敌群接近' : '最后一波', '#bc86ff', 1.6);
  }
  function particles(x, y, color, n = 10, force = 160) {
    for (let i = 0; i < n && fx.length < 340; i++) fx.push({ kind: 'spark', x, y, vx: rnd(-force, force), vy: rnd(-force, force), life: rnd(.18, .5), max: .5, color, size: rnd(2, 5) });
  }
  function ring(x, y, color, radius = 100, life = .35) { fx.push({ kind: 'ring', x, y, r: radius, life, max: life, color }); }
  function float(x, y, text, color = '#fff', life = .7) { if (texts.length < 90) texts.push({ x, y, text: String(text), color, life, max: life }); }
  function shoot(x, y, vx, vy, damage, friendly, opts = {}) {
    if (shots.length > 240) return;
    shots.push({ x, y, vx, vy, damage, friendly, r: friendly ? 7 : 8, ttl: 2.5, color: friendly ? heroes[selected].color : '#ff5e83', pierce: 0, hit: new Set(), ...opts });
  }
  function hurtEnemy(e, base, opts = {}) {
    if (e.hp <= 0 || run?.settled) return;
    let amount = base, critical = !opts.dot && Math.random() < p.crit;
    if (critical) amount *= 2;
    if (!opts.dot) {
      if (e.frost > 0) amount *= 1 + p.frost * .1;
      if (!p.grounded) amount *= 1 + p.airPower;
      if (p.burn > 0) { e.burn = p.burn; e.burnTime = 3; }
      if (p.frost > 0) e.frost = 2;
      p.hits++; p.energy = Math.min(100, p.energy + 1.6 * p.energyGain); p.streak++; p.streakTime = 2.3;
      run.bestCombo = Math.max(run.bestCombo, p.streak); e.hit = .13;
      const direction = opts.direction || p.attackFace || p.face;
      e.vx = direction * (opts.knockback || 90) * (e.boss ? .18 : 1);
      e.hitstun = Math.max(e.hitstun || 0, (opts.hitstun || .16) * (e.boss ? .25 : 1));
      if (!e.boss && opts.launch > 0) { e.vy = -opts.launch; e.grounded = false; e.launched = true; }
      if (!e.boss) { e.wind = 0; e.chargeTime = 0; }
      visuals.emit('impact', { x: e.x, y: e.y - e.h * .55, color: critical ? '#ffd257' : heroes[selected].color, dir: direction, radius: critical ? 90 : 58 });
      if (critical || opts.finisher) visuals.emit('flare', { x: e.x + rnd(-10, 10), y: e.y - e.h * .55 + rnd(-12, 8), color: critical ? '#ffd257' : heroes[selected].color, dir: direction, radius: critical ? 120 : 95 });
      particles(e.x, e.y - e.h / 2, critical ? '#ffd257' : heroes[selected].color, critical ? 11 : 5);
      hitstop = Math.max(hitstop, critical ? .045 : .018);
      if (p.chain && p.hits % 4 === 0 && !opts.chain) {
        const other = enemies.find(x => x.id !== e.id && x.hp > 0 && Math.abs(x.x - e.x) < 340);
        if (other) { fx.push({ kind: 'line', x: e.x, y: e.y - 30, x2: other.x, y2: other.y - 30, color: '#ffd257', life: .16, max: .16 }); hurtEnemy(other, p.power * .6 * p.chain, { chain: true }); }
      }
    }
    amount = Math.max(1, amount); e.hp = Math.max(0, e.hp - amount); run.damage += amount;
    if (!opts.dot) float(e.x, e.y - e.h - 12, (critical ? '暴击 ' : '') + Math.round(amount), critical ? '#ffd257' : '#fff');
    if (e.hp <= 0) {
      run.kills++; run.gold += Math.round((e.boss ? 55 : e.elite ? 9 : 5) * p.goldGain);
      p.hp = Math.min(p.maxHp, p.hp + p.leech); p.energy = Math.min(100, p.energy + (e.boss ? 20 : 5) * p.energyGain);
      particles(e.x, e.y - e.h / 2, e.boss ? '#ffd257' : '#ff5e83', e.boss ? 40 : 15, 230);
      if (e.boss) { shake = 15; beep(180, .35, 'sawtooth'); } else beep(330, .045);
    }
  }
  function hurtPlayer(amount, fromX) {
    if (p.invul > 0 || p.dashTime > 0 || mode !== 'combat' || run.settled) return;
    let damage = Math.max(1, amount * (1 - p.armor));
    const absorbed = Math.min(p.shield, damage); p.shield -= absorbed; damage -= absorbed;
    p.hp = Math.max(0, p.hp - damage); p.invul = .85; p.streak = 0; p.hurtTime = .22; p.landingHit = null; combat?.cancel('hurt');
    p.vx = (p.x >= fromX ? 1 : -1) * 190; p.vy = -180; p.grounded = false; shake = 8;
    float(p.x, p.y - 75, '-' + Math.ceil(damage), '#ff5e83'); particles(p.x, p.y - 25, '#ff5e83', 12); beep(100, .12, 'sawtooth');
    if (!run.hurtSaid && p.hp / p.maxHp < .28 && p.hp > 0) { run.hurtSaid = true; speak('hurt'); }
    if (p.hp <= 0) finish(false);
  }
  function actionContext() {
    return { grounded: p.grounded, up: held.has('KeyW') || held.has('ArrowUp'), down: held.has('KeyS') || held.has('ArrowDown'),
      moving: held.has('KeyA') || held.has('KeyD') || held.has('ArrowLeft') || held.has('ArrowRight'),
      energy: p.energy, skillCd: p.skillCd, dashCd: p.dashCd };
  }
  function createCombat() {
    combat = actionKit.create(selected, {
      onStart(move) {
        p.attackFace = p.face; p.lastMove = move.name; p.combo = move.comboIndex; p.comboTime = .75;
        p.swing = move.duration; p.actionFlash = .24;
        if (move.skillCost) p.skillCd = p.skillMax;
        if (move.ultimateCost) { p.energy = 0; shots = shots.filter(s => s.friendly); shake = 9; }
        p.invul = Math.max(p.invul, move.invul || 0);
        if (move.verticalImpulse) { p.vy = move.verticalImpulse; p.grounded = false; }
        if (move.dash) {
          p.dashTime = .20; p.dashCd = p.dashMax; p.dashHits.clear(); p.vy = 0;
          visuals.emit('dash', { x: p.x, y: p.y - 60, dir: p.face, color: heroes[selected].color, radius: 130 });
        }
        if (move.kind === 'ultimate') {
          visuals.emit('ultimate', { x: p.x, y: p.y - 65, dir: p.face, color: heroes[selected].color, radius: 430 });
          visuals.emit(SIGNATURE[selected], { x: p.x + p.face * 30, y: p.y - 70, ground: GROUND, dir: p.face, color: heroes[selected].color, radius: 360 });
          punch = .34; impactFrame = .07; shake = Math.max(shake, 12);
          float(p.x, p.y - 170, move.name, heroes[selected].color, 1.4);
        } else if (move.kind === 'skill') {
          visuals.emit(SIGNATURE[selected], { x: p.x + p.face * 30, y: p.y - 70, ground: GROUND, dir: p.face, color: heroes[selected].color, radius: 210 });
          punch = Math.max(punch, .14);
          float(p.x, p.y - 158, move.name, heroes[selected].color, 1);
        }
        beep(move.dash ? 540 : move.kind === 'heavy' ? 180 : move.skillCost ? 710 : 380, move.skillCost ? .13 : .045, 'triangle', .02);
      },
      onHit(hit, move) { resolveActionHit(hit, move); },
      onEnd(move) { if (move.dash) p.dashTime = 0; }
    });
  }
  function resolveActionHit(hit, move) {
    if (!p || mode !== 'combat') return;
    if (move.id.endsWith(':dive') && hit.finisher && !p.grounded) { p.landingHit = { hit, move, ttl: 1.2 }; return; }
    const dir = p.attackFace, color = heroes[selected].color, y = p.y + hit.offsetY;
    const damage = p.power * hit.power * (hit.skill ? p.skillPower : 1) * (selected === 'qwen' && !hit.skill ? 1 + p.echo * .2 : 1);
    const opts = { x: p.x, y, dir, color, radius: Math.min(360, hit.radius || hit.range), heavy: !!hit.finisher, hero: selected };
    visuals.emit(hit.effect, opts);
    if (!hit.projectile && hit.effect !== 'slash') visuals.emit('slash', { ...opts, radius: Math.min(180, hit.range) });
    if (hit.launch > 300) visuals.emit('launch', { ...opts, radius: 140 });
    if (hit.projectile) {
      const count = hit.count || 1;
      const speed=hit.skill?760:650,spread=hit.spread || .095;
      for(let i=0;i<count;i++){const angle=(i-(count-1)/2)*spread;shoot(p.x+dir*34,y,dir*speed*Math.cos(angle),speed*Math.sin(angle),damage,true,
        {r:hit.radius||7,pierce:hit.pierce||0,ttl:Math.min(2.6,hit.range/speed+.25),effect:hit.effect,combatHit:hit,face:dir});}
      return;
    }
    let targets = enemies.filter(e => e.hp > 0 && Math.abs((e.y - e.h / 2) - y) < hit.height / 2 + e.h / 2 &&
      (hit.radius > 0 ? Math.abs(e.x - p.x) < Math.max(hit.radius, hit.range) + e.w / 2 :
        (e.x - p.x) * dir > -e.w / 2 - 20 && (e.x - p.x) * dir < hit.range + e.w / 2));
    if (selected === 'qwen' && hit.skill && move.kind !== 'ultimate') targets = targets.sort((a,b) => Math.abs(a.x-p.x)-Math.abs(b.x-p.x)).slice(0,hit.count || 3);
    for (const e of targets) {
      hurtEnemy(e, damage, { ...hit, direction: dir });
      if (hit.effect === 'thunder') visuals.emit('thunder', { ...opts, x: p.x, y: p.y - 85, targetX: e.x, targetY: e.y - e.h / 2, radius: 100 });
    }
    if (hit.finisher && targets.length) { shake = Math.max(shake, move.kind === 'ultimate' ? 11 : 5); hitstop = Math.max(hitstop, .05); punch = Math.max(punch, move.kind === 'ultimate' ? .3 : .08); }
    if (!hit.skill && hit.finisher && (selected === 'deepseek' || p.echo > 0)) shoot(p.x + dir * 40, y, dir * 700, 0, p.power * (.7 + p.echo * .45), true, {r: 15, pierce: 8, ttl: .9, effect: 'wave'});
  }
  function attack() { return combat?.request('light', actionContext()); }
  function heavy() { return combat?.request('heavy', actionContext()); }
  function dash() { return combat?.request('dash', actionContext()); }
  function skill(ultimate = false) { return combat?.request(ultimate ? 'ultimate' : 'skill', actionContext()); }
  function moveBody(body, dt, gravity = true) {
    const oldY = body.y; body.x = clamp(body.x + body.vx * dt, body.w / 2 + 12, WORLD - body.w / 2 - 12);
    if (gravity) body.vy += GRAVITY * dt;
    body.y += body.vy * dt; body.grounded = false;
    if (body.vy >= 0) {
      let landing = GROUND;
      for (const platform of platforms) if (body.x + body.w / 2 > platform.x && body.x - body.w / 2 < platform.x + platform.w && oldY <= platform.y + 1 && body.y >= platform.y) landing = Math.min(landing, platform.y);
      if (body.y >= landing) { body.y = landing; body.vy = 0; body.grounded = true; if (body === p) body.jumps = 0; }
    }
  }
  function enemyAttack(e) {
    const dx = p.x - e.x, dy = p.y - 25 - (e.y - e.h / 2), dir = Math.sign(dx) || 1;
    if (e.boss) {
      const enraged = e.hp < e.maxHp * .45;
      if (e.intent === 'charge') { e.vx = e.aim * (enraged ? 850 : 650); e.chargeTime = .55; }
      else if (e.intent === 'slam') {
        ring(e.targetX, GROUND, '#ff5e83', 160, .6); shake = 8;
        if (Math.abs(p.x - e.targetX) < 155 && p.y > GROUND - 100) hurtPlayer(e.damage * 1.5, e.targetX);
        for (const d of [-1, 1]) shoot(e.targetX, GROUND - 14, d * 310, 0, e.damage, false, { r: 14, ttl: 4 });
      } else {
        const angle = Math.atan2(dy, dx), count = e.type === 'weaver' ? 7 : 5;
        for (let i = 0; i < count; i++) { const a = angle + (i - (count - 1) / 2) * .19; shoot(e.x, e.y - 56, Math.cos(a) * (enraged ? 340 : 270), Math.sin(a) * 270, e.damage, false, { ttl: 5 }); }
        if (e.type === 'core' && enemies.filter(x => !x.boss && x.hp > 0).length < 3) enemies.push(makeEnemy('drone', clamp(e.x + rnd(-200, 200), 90, WORLD - 90)));
      }
      e.cd = enraged ? 1.05 : 1.6;
    } else if (e.type === 'gunner' || e.type === 'drone') {
      const angle = Math.atan2(dy, dx); shoot(e.x, e.y - e.h / 2, Math.cos(angle) * 290, Math.sin(angle) * 290, e.damage, false, { ttl: 5 }); e.cd = 1.8;
    } else { if (Math.abs(dx) < (e.type === 'brute' ? 112 : 85) && Math.abs(dy) < 65) hurtPlayer(e.damage, e.x); ring(e.x + e.aim * 40, e.y - 25, '#ff5e83', e.type === 'brute' ? 85 : 48, .17); e.cd = e.type === 'brute' ? 1.6 : 1; }
    e.wind = 0;
  }
  function updateEnemy(e, dt) {
    if (e.hp <= 0) return;
    e.t += dt; e.hit = Math.max(0, e.hit - dt); e.frost = Math.max(0, e.frost - dt);
    if (e.burnTime > 0) { e.burnTime -= dt; hurtEnemy(e, e.burn * dt, { dot: true }); if (e.hp <= 0) return; }
    e.cd -= dt; const dx = p.x - e.x, dir = Math.sign(dx) || 1;
    if (e.hitstun > 0 || e.launched) {
      e.hitstun = Math.max(0, e.hitstun - dt); e.vx *= Math.exp(-dt * 5);
      moveBody(e, dt);
      if (e.grounded) e.launched = false;
      return;
    }
    if (e.chargeTime > 0) {
      e.chargeTime -= dt; e.x = clamp(e.x + e.vx * dt, 45, WORLD - 45);
      if (Math.abs(dx) < e.w / 2 + 23 && Math.abs(p.y - e.y) < 95) hurtPlayer(e.damage * 1.2, e.x);
      if (e.chargeTime <= 0) e.vx = 0;
      return;
    }
    if (e.wind > 0) { e.wind -= dt; e.vx = 0; if (e.wind <= 0) enemyAttack(e); return; }
    const ranged = e.type === 'gunner' || e.type === 'drone';
    const desired = e.boss ? 260 : ranged ? 400 : 47;
    e.vx = Math.abs(dx) > desired ? dir * e.speed * (e.frost > 0 ? .65 : 1) : ranged && Math.abs(dx) < 200 ? -dir * 85 : 0;
    if (e.type === 'drone') { e.x = clamp(e.x + e.vx * dt, 45, WORLD - 45); e.y = GROUND - 110 + Math.sin(e.t * 2) * 38; }
    else {
      if (!e.boss && e.grounded && p.y < e.y - 70 && Math.abs(dx) < 350 && e.cd < .4) e.vy = -570;
      moveBody(e, dt);
    }
    const canAttack = e.boss || ranged ? Math.abs(dx) < 850 : Math.abs(dx) < 100 && Math.abs(p.y - e.y) < 80;
    if (e.cd <= 0 && canAttack) {
      e.wind = e.boss ? .8 : e.type === 'brute' ? .65 : .48; e.aim = dir; e.targetX = p.x; e.attackN++;
      e.intent = e.boss ? e.type === 'warden' ? (e.attackN % 3 ? 'charge' : 'slam') : e.type === 'weaver' ? (e.attackN % 3 ? 'volley' : 'slam') : ['charge', 'volley', 'slam'][e.attackN % 3] : 'attack';
    }
  }
  function update(dt) {
    if (!run || !p || !['combat', 'exit'].includes(mode)) return;
    run.time += dt;
    p.invul = Math.max(0, p.invul - dt); p.attackCd = Math.max(0, p.attackCd - dt); p.skillCd = Math.max(0, p.skillCd - dt); p.dashCd = Math.max(0, p.dashCd - dt); p.comboTime = Math.max(0, p.comboTime - dt); p.swing = Math.max(0, p.swing - dt);
    p.streakTime -= dt; if (p.streakTime <= 0) p.streak = 0;
    p.prevX = p.x; p.prevY = p.y; p.animTime += dt; p.hurtTime = Math.max(0,p.hurtTime-dt);
    p.actionFlash = Math.max(0,(p.actionFlash || 0)-dt);
    const axis = Number(held.has('KeyD') || held.has('ArrowRight')) - Number(held.has('KeyA') || held.has('ArrowLeft'));
    let action = combat.snapshot();
    if (axis && (!action.active || action.canCancel)) p.face = axis;
    p.coyote = p.grounded ? .10 : Math.max(0,p.coyote-dt);
    p.jumpBuffer = Math.max(0,p.jumpBuffer-dt);
    if (pressed.has('Space')) p.jumpBuffer = .14;
    if (p.jumpBuffer > 0 && (p.coyote > 0 || p.jumps < p.maxJumps) && action.canJumpCancel && p.hurtTime <= 0) {
      combat.cancel('jump'); p.vy = -590; if (p.coyote <= 0 && p.jumps === 0) p.jumps = 1;
      p.grounded = false; p.jumps++; p.jumpBuffer = 0; p.coyote = 0;
      visuals.emit('launch', {x:p.x,y:p.y-6,dir:p.face,color:heroes[selected].color,radius:65}); beep(480,.06);
    }
    if (p.hurtTime <= 0) {
      if (pressed.has('KeyK') || pressed.has('ShiftLeft') || pressed.has('ShiftRight')) dash();
      if (pressed.has('KeyL') || pressed.has('KeyQ')) skill();
      if (pressed.has('KeyI') || pressed.has('KeyR')) skill(true);
      if (pressed.has('KeyU')) heavy();
      if (held.has('KeyJ') || mouseHeld) attack();
    }
    combat.step(dt * (heroes[selected].interval / p.interval), actionContext());
    action = combat.snapshot();
    if (p.dashTime > 0) {
      p.dashTime = Math.max(0,p.dashTime-dt); p.vx = p.attackFace * 820; p.vy = 0;
      if (fx.filter(f=>f.kind==='ghost').length<3 && Math.random() < .26) fx.push({kind:'ghost',x:p.x,y:p.y,face:p.attackFace,life:.16,max:.16,color:heroes[selected].color});
      if (p.dashPower) for (const e of enemies) if (e.hp>0 && !p.dashHits.has(e.id) && Math.abs(e.x-p.x)<75 && Math.abs(e.y-p.y)<110) {p.dashHits.add(e.id);hurtEnemy(e,p.power*p.dashPower);}
    } else if (p.hurtTime <= 0) {
      const target = axis*p.speed*action.moveScale + p.attackFace*action.forwardSpeed;
      const response = p.grounded ? (axis || action.active ? 18 : 24) : 8;
      p.vx += (target-p.vx)*(1-Math.exp(-response*dt));
    }
    moveBody(p, dt);
    if(p.landingHit){p.landingHit.ttl-=dt;if(p.grounded){const landing=p.landingHit;p.landingHit=null;resolveActionHit(landing.hit,landing.move);}else if(p.landingHit.ttl<=0)p.landingHit=null;}
    if (mode === 'exit' && (pressed.has('KeyE') || pressed.has('KeyF'))) showDoors();
    if (mode !== 'combat') { pressed.clear(); return; }
    for (const e of enemies) { updateEnemy(e, dt); if (run.settled) return; }
    for (const s of shots) {
      s.ttl -= dt; s.x += s.vx * dt; s.y += s.vy * dt;
      if (s.boomerang) { s.age += dt; if (!s.returned && s.age > .42) { s.returned = true; s.hit.clear(); s.vx *= -1; } }
      if (s.friendly) {
        for (const e of enemies) if (e.hp > 0 && !s.hit.has(e.id) && Math.abs(s.x - e.x) < s.r + e.w / 2 && s.y + s.r > e.y - e.h && s.y - s.r < e.y) {
          s.hit.add(e.id); hurtEnemy(e, s.damage, { ...(s.combatHit || {}), direction: s.face || Math.sign(s.vx) }); if (s.hit.size > s.pierce) { s.ttl = 0; break; }
        }
      } else if (Math.abs(s.x - p.x) < s.r + p.w / 2 && s.y + s.r > p.y - p.h && s.y - s.r < p.y) { hurtPlayer(s.damage, s.x); s.ttl = 0; if (run.settled) return; }
    }
    shots = shots.filter(s => s.ttl > 0 && s.x > -90 && s.x < WORLD + 90 && s.y > -100 && s.y < H + 90);
    enemies = enemies.filter(e => e.hp > 0);
    if (!enemies.length) {
      if (waves > 0) { waveWait += dt; if (waveWait > 1.1) spawnWave(); }
      else clearRoom();
    }
    pressed.clear();
  }
  function clearRoom() {
    if (run.roomDone || run.settled) return;
    run.roomDone = true; run.cleared++; run.crystals += run.type === 'boss' ? 30 : run.type === 'elite' ? 10 : 5;
    p.hp = Math.min(p.maxHp, p.hp + meta.recovery * 2); shots = [];
    speak(run.type === 'boss' ? 'boss' : run.type === 'elite' ? 'elite' : 'clear'); beep(660, .2);
    offers = shuffle(blessings.filter(b => run.blessings.filter(id => id === b.id).length < 4)).slice(0, 3);
    mode = 'reward';
    menu('<section class="cx-box"><p class="cx-sub">ROOM CLEAR / CHOOSE A BLESSING</p><h2 class="cx-h">' + (run.type === 'boss' ? floors[run.floor - 1].boss + ' · 已击破' : '突破完成') + '</h2><p class="cx-p">三选一，改变这一局的战斗方式。相同祝福可以叠加。</p><div class="cx-row">' + offers.map(b => blessingCard(b, 'bless')).join('') + '</div><p class="cx-p cx-reward-info">生命 ' + Math.ceil(p.hp) + '/' + p.maxHp + '　金币 ' + run.gold + '　已获晶核 ' + run.crystals + '</p></section>', 'clear');
  }
  function blessingCard(b, action, extra = '') {
    return '<button class="cx-card bless" style="--c:' + b.color + '" data-' + action + '="' + b.id + '" ' + extra + '><span class="cx-rar">' + b.tag + '</span><div class="cx-ico">' + b.icon + '</div><h3>' + b.name + '</h3><p>' + b.desc + '</p></button>';
  }
  function applyBlessing(id) { const b = blessings.find(x => x.id === id); if (!b) return; run.blessings.push(id); b.apply(p); beep(780, .1); }
  function afterReward() {
    if (run.floor === 3 && run.room === 5) { finish(true); return; }
    mode = 'exit';
    menu('<section class="cx-clear-strip"><b>回廊已净空</b><span>按 E 或选择传送门，继续探索。</span><button class="cx-btn" data-action="doors">选择下一扇门 →</button></section>', 'pass'); cv.focus({ preventScroll: true });
  }
  function showDoors() {
    if (!run || run.settled) return;
    mode = 'doors';
    doors = run.room === 5 ? [{ type: 'combat', name: '深入下一层', icon: '↘', desc: '前往 ' + floors[run.floor]?.name, color: '#bc86ff' }] : run.room === 4 ? [{ type: 'boss', name: '首领之门', icon: '王', desc: '迎战 ' + floors[run.floor - 1].boss, color: '#ff5e83' }] : run.room === 3 ? [{ type: 'elite', name: '精英试炼', icon: '刃', desc: '三波强化敌人，更多晶核与金币。', color: '#ff9a3c' }] : [
      { type: 'combat', name: '战斗回廊', icon: '刃', desc: '清除两波敌人，获得三选一祝福。', color: '#46d4f0' },
      run.room === 1 ? { type: 'elite', name: '危险捷径', icon: '!', desc: '敌人更强，晶核奖励翻倍。', color: '#ff9a3c' } : { type: 'shop', name: '流浪商站', icon: '◆', desc: '用本局金币购买祝福与修复。', color: '#ffd257' },
      { type: 'rest', name: '静息修复舱', icon: '+', desc: '恢复 40% 最大生命，放弃本房战斗祝福。', color: '#7be3b2' }
    ];
    menu('<section class="cx-box"><p class="cx-sub">CHOOSE YOUR PATH</p><h2 class="cx-h">下一扇门</h2><p class="cx-p">第 ' + (run.room === 5 ? run.floor + 1 : run.floor) + ' 层 · 第 ' + (run.room === 5 ? 1 : run.room + 1) + ' 间</p><div class="cx-row">' + doors.map(d => '<button class="cx-card bless cx-door" style="--c:' + d.color + '" data-door="' + d.type + '"><div class="cx-ico">' + d.icon + '</div><h3>' + d.name + '</h3><p>' + d.desc + '</p></button>').join('') + '</div>' + tags() + '</section>', 'clear');
  }
  function nextRoom(type) {
    if (!doors.some(d => d.type === type)) return;
    if (run.room === 5) { run.floor++; run.room = 1; speak('floor'); } else run.room++;
    enterRoom(type);
  }
  function leaveUtility() { if (!run.roomDone) { run.roomDone = true; run.cleared++; run.crystals += 1; } showDoors(); }
  function showShop() {
    menu('<section class="cx-box"><p class="cx-sub">TRAVELLER / EXCHANGE</p><h2 class="cx-h">流浪商站</h2><p class="cx-p">金币只在本局使用。余额 <b class="cx-gold">' + run.gold + '</b></p><div class="cx-row">' + shopStock.map(s => { const b = blessings.find(x => x.id === s.id); return blessingCard({ ...b, desc: s.sold ? '已购买' : b.desc + '　价格 ' + s.cost + ' 金币' }, 'buy', s.sold || run.gold < s.cost ? 'disabled' : ''); }).join('') + '</div><button class="cx-btn ghost" data-action="shop-heal" ' + (run.gold < 25 || p.hp >= p.maxHp ? 'disabled' : '') + '>25 金币 · 恢复 35 生命</button><button class="cx-btn" data-action="utility-leave">继续探索 →</button></section>', 'clear');
  }
  function pause(build = false) {
    if (!run || run.settled || !['combat', 'exit'].includes(mode)) return;
    pausedFrom = mode; mode = build ? 'build' : 'pause';
    menu('<section class="cx-box"><p class="cx-sub">' + (build ? 'CURRENT BUILD' : 'SIMULATION PAUSED') + '</p><h2 class="cx-h">' + (build ? '本局构筑' : '回廊暂停') + '</h2><p class="cx-p">' + heroes[selected].name + ' · 第 ' + run.floor + ' 层第 ' + run.room + ' 间 · ' + clock(run.time) + '</p><div class="cx-stats"><div><b>' + Math.ceil(p.hp) + '/' + p.maxHp + '</b><small>生命</small></div><div><b>' + Math.round(p.power) + '</b><small>基础攻击</small></div><div><b>' + Math.round(p.crit * 100) + '%</b><small>暴击率</small></div><div><b>' + Math.round(p.armor * 100) + '%</b><small>伤害减免</small></div></div>' + tags() + controls() + '<button class="cx-btn" data-action="resume">继续战斗</button><button class="cx-btn ghost" data-action="retire">结束本局并结算</button></section>');
  }
  function resume() { if (!['pause', 'build'].includes(mode)) return; mode = pausedFrom; if (mode === 'exit') afterReward(); else hideMenu(); }
  function settle(won, abandoned = false) {
    if (!run || run.settled) return;
    run.settled = true;
    const earned = run.crystals + Math.floor(run.kills / 5) + (won ? 50 : 0);
    meta.crystals += earned; meta.best = Math.max(meta.best, run.cleared); if (won) meta.wins++;
    write(META_KEY, meta);
    const result = { id: run.id, at: Date.now(), hero: selected, name: heroes[selected].name, won, abandoned, floor: run.floor, room: run.room, cleared: run.cleared, kills: run.kills, time: Math.round(run.time), crystals: earned, blessings: run.blessings.slice() };
    const previous = read(HISTORY_KEY, []); write(HISTORY_KEY, [result, ...(Array.isArray(previous) ? previous : []).filter(x => x?.id !== run.id)].slice(0, 40));
    try { if (parent !== window) parent.postMessage({ type: 'chaos:history' }, location.origin); } catch { /* 可独立打开 */ }
    run.result = result;
  }
  function finish(won, abandoned = false) {
    if (!run || run.settled) return;
    settle(won, abandoned); mode = 'over'; speak(won ? 'win' : 'death');
    const result = run.result;
    menu('<section class="cx-box"><p class="cx-sub">' + (won ? 'CORRIDOR STABILIZED' : abandoned ? 'SIMULATION ENDED' : 'SIGNAL LOST / TRY AGAIN') + '</p><h2 class="cx-title">' + (won ? '熵核已平息' : abandoned ? '撤离完成' : '下次，再向前一步') + '</h2><p class="cx-p">' + (won ? '三层首领全部击破。城市终于等到一次黎明。' : '带回的晶核可以在出发前强化角色。每一步都算数。') + '</p><div class="cx-stats"><div><b>' + run.cleared + '/15</b><small>突破房间</small></div><div><b>' + run.kills + '</b><small>击败敌人</small></div><div><b>' + clock(run.time) + '</b><small>战斗时间</small></div><div><b>+' + result.crystals + '</b><small>永久晶核</small></div></div><p class="cx-p">最高连击 ' + run.bestCombo + ' · 总伤害 ' + Math.round(run.damage).toLocaleString() + '</p>' + tags() + '<button class="cx-btn" data-action="home">返回准备室</button><button class="cx-btn ghost" data-action="manual">连招手册</button><button class="cx-btn ghost" data-action="exit">返回游戏厅</button>' + (!storageOK ? '<p class="cx-warning">存储不可用，进度未能保存。</p>' : '') + '</section>', 'clear');
  }
  const localLines = { start: '走吧，我会看着你的背后。', clear: '清干净了。看看下一扇门吧。', elite: '挺漂亮的一场。别忘了挑个祝福。', boss: '首领倒下了！喘口气，再往前走。', floor: '这一层不太一样，小心。', hurt: '先躲一下！别硬扛！', death: '我们把晶核带回来了。下次会更远。', win: '真的走到最后了。我们做到了。' };
  async function speak(event) {
    if (!run) return;
    const token = ++lineSerial, runId = run.id, speaker = order[(order.indexOf(selected) + 1 + run.floor % 3) % 4];
    const show = (name, rig, text) => {
      if (token !== lineSerial || run?.id !== runId) return;
      bubble.querySelector('b').textContent = name; bubble.querySelector('p').textContent = text;
      bubble.style.setProperty('--c', heroes[rig]?.color || '#46d4f0');
      bubble.querySelector('img').src = art.portraitSrc ? art.portraitSrc(rig,'full') : '/assets/workspace-characters/' + rig + '/' + (event === 'win' || event === 'boss' ? '27-cheer.webp' : event === 'hurt' ? '32-surprise.webp' : '01-wave.webp');
      bubble.hidden = false; bubbleUntil = performance.now() + 5000;
    };
    show(heroes[speaker].name, speaker, localLines[event] || localLines.clear);
    if (!meta.ai || lineBusy) return;
    lineBusy = true;
    try {
      const response = await fetch('/api/chaos/line', { method: 'POST', headers: { 'content-type': 'application/json', 'x-console-token': 'qq-agent-console' }, body: JSON.stringify({ hero: selected, speaker, event, floor: run.floor, room: run.room, hp: p.hp / p.maxHp * 100, boss: floors[run.floor - 1].boss, blessings: run.blessings.map(id => blessings.find(x => x.id === id).name) }), signal: AbortSignal.timeout(10000) });
      if (response.ok) { const data = await response.json(); if (data.text && heroes[data.who?.rig]) show(String(data.who.name || heroes[data.who.rig].name), data.who.rig, String(data.text).slice(0, 100)); }
    } catch { /* 台词服务离线时沿用本地台词，不阻塞战斗。 */ } finally { lineBusy = false; }
  }

  // Render at a fixed logical resolution; the canvas scales as a single surface.
  function rect(x, y, w, h, color) { ctx.fillStyle = color; ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); }
  function label(text, x, y, color = '#eeeaff', size = 14, align = 'left') { ctx.font = '700 ' + size + 'px "Microsoft YaHei", sans-serif'; ctx.textAlign = align; ctx.fillStyle = color; ctx.fillText(String(text), x, y); }
  const textCache = new Map();
  function textSprite(text, color, size) {
    const key = text + '|' + color + '|' + size;
    let c = textCache.get(key); if (c) return c;
    const font = 'italic 900 ' + size * 2 + 'px "Microsoft YaHei", sans-serif', m = document.createElement('canvas').getContext('2d');
    m.font = font; const w = Math.ceil(m.measureText(text).width + size * 2), h = Math.ceil(size * 2 * 1.5);
    c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
    g.font = font; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.lineJoin = 'round';
    g.strokeStyle = '#0a0614'; g.lineWidth = 10; g.strokeText(text, w / 2, h * .72); g.fillStyle = color; g.fillText(text, w / 2, h * .72);
    if (textCache.size > 220) textCache.delete(textCache.keys().next().value);
    textCache.set(key, c); return c;
  }
  function bar(x, y, w, h, value, color, bg = '#221b38') { rect(x, y, w, h, bg); rect(x, y, w * clamp(value, 0, 1), h, color); }
  function background() {
    const floor = floors[(run?.floor || 1)-1];
    visualKit.drawBackground(ctx,{width:W,height:H,ground:GROUND,camera,time:bgTime,floor:run?.floor || 1,color:floor.color,room:run?.room || 1});
  }
  function drawSprite(id,x,y,face,moving,alpha=1,hurt=false,ghost=false) {
    const action = combat?.snapshot();
    art.drawHero(ctx,{id,x,y,face,time:p?.animTime || bgTime,action:ghost?'dash':hurt && p?.hurtTime>0?'hurt':action?.active?(action.animation==='slam'?'heavy':action.animation):!p?.grounded?(p?.vy<0?'jump':'fall'):moving?'run':'idle',
      ghost,phase:action?.phase || 0,duration:action?.duration || 0,actionId:action?.id || 'idle',actionSerial:action?.serial || 0,vx:p?.vx || 0,vy:p?.vy || 0,grounded:p?.grounded !== false,hurt,alpha,height:166,color:heroes[id]?.color});
  }
  function drawEnemy(e) {
    const color = e.hit > 0 ? '#ffffff' : e.boss ? floors[run.floor-1].color : e.elite ? '#ffb56b' : '#f46a8a';
    if (e.x < camera-180 || e.x > camera+W+180) return;
    if (art.drawEnemy) art.drawEnemy(ctx,{...e,time:bgTime,face:p.x>e.x?1:-1,color,height:e.h,action:e.hitstun>0?'hurt':e.wind>0?'attack':Math.abs(e.vx)>20?'run':'idle'});
    if (e.wind>0) {ctx.save();ctx.strokeStyle='#ff5e83aa';ctx.lineWidth=1.5;ctx.beginPath();ctx.ellipse(e.x,e.y-3,e.w*.8,8,0,0,Math.PI*2);ctx.stroke();label('!',e.x,e.y-e.h-16,'#ff8eaa',20,'center');ctx.restore();}
    if (!e.boss) bar(e.x-25,e.y-e.h-10,50,3,e.hp/e.maxHp,color,'#0c1423');
  }
  function drawFX(f) {
    const progress = 1 - f.life / f.max; ctx.save(); ctx.globalAlpha = clamp(f.life / f.max, 0, 1); ctx.strokeStyle = f.color; ctx.fillStyle = f.color;
    if (f.kind === 'spark') {ctx.beginPath();ctx.arc(f.x,f.y,f.size*.45,0,Math.PI*2);ctx.fill();}
    else if (f.kind === 'ring') { ctx.lineWidth = 5 * (1 - progress) + 1; ctx.beginPath(); ctx.ellipse(f.x, f.y, f.r * progress, Math.max(3, f.r * progress * .65), 0, 0, Math.PI * 2); ctx.stroke(); }
    else if (f.kind === 'line') { ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.lineTo((f.x + f.x2) / 2 + 15, (f.y + f.y2) / 2); ctx.lineTo(f.x2, f.y2); ctx.stroke(); }
    else if (f.kind === 'slash') { ctx.translate(f.x, f.y); ctx.scale(f.dir, 1); ctx.lineWidth = f.heavy ? 13 : 8; ctx.beginPath(); ctx.arc(0, 0, f.r * .78, -.95 + progress * .4, .95 + progress * .4); ctx.stroke(); ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.stroke(); }
    else if (f.kind === 'ghost') drawSprite(selected, f.x, f.y, f.face, true, .45 * clamp(f.life / f.max, 0, 1) + .1,false,true);
    ctx.restore();
  }
  function render() {
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; ctx.clearRect(0, 0, W, H);
    const screenGround = (GROUND - camY) * zoom, sceneState = { width: W, height: H, ground: GROUND, camera: camera * zoom, cameraY: GROUND - screenGround, time: bgTime, floor: run?.floor || 1 };
    visualKit.drawBackground(ctx, sceneState);
    if (!p || !run) return;
    ctx.save(); ctx.scale(zoom, zoom); ctx.translate(-camera + (shake ? rnd(-shake, shake) : 0), -camY + (shake ? rnd(-shake / 2, shake / 2) : 0));
    for (const platform of platforms) {
      // Floating stone ledges with a lit rune edge.
      const c = floors[run.floor - 1].color, g = ctx.createLinearGradient(0, platform.y, 0, platform.y + 22);
      g.addColorStop(0, '#2a3152'); g.addColorStop(1, '#0c0f1e'); ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(platform.x - 6, platform.y); ctx.lineTo(platform.x + platform.w + 6, platform.y); ctx.lineTo(platform.x + platform.w - 10, platform.y + 22); ctx.lineTo(platform.x + 10, platform.y + 22); ctx.closePath(); ctx.fill();
      rect(platform.x - 6, platform.y, platform.w + 12, 2, c); ctx.globalAlpha = .25; rect(platform.x - 6, platform.y + 2, platform.w + 12, 5, c); ctx.globalAlpha = 1;
      rect(platform.x + 14, platform.y + 22, 6, GROUND - platform.y - 22, '#0b0e1c'); rect(platform.x + platform.w - 20, platform.y + 22, 6, GROUND - platform.y - 22, '#0b0e1c');
    }
    if (run.roomDone && mode !== 'over') { ctx.globalAlpha = .5 + Math.sin(bgTime * 4) * .15; rect(WORLD - 135, GROUND - 150, 70, 150, '#46d4f0'); ctx.globalAlpha = 1; rect(WORLD - 130, GROUND - 146, 60, 140, '#132d40'); label('下一扇门 E', WORLD - 100, GROUND - 166, '#46d4f0', 13, 'center'); }
    for (const e of enemies) if (e.hp > 0 && e.wind > 0 && e.boss) {
      ctx.globalAlpha = .16 + Math.sin(bgTime * 28) * .08;
      if (e.intent === 'slam') rect(e.targetX - 155, GROUND - 105, 310, 105, '#ff5e83');
      else if (e.intent === 'charge') rect(e.aim > 0 ? e.x : Math.max(0, e.x - 550), GROUND - 80, 550, 80, '#ff5e83');
      ctx.globalAlpha = 1;
    }
    for (const e of enemies) if (e.hp > 0) drawEnemy(e);
    for (const s of shots) {
      ctx.save(); ctx.translate(s.x,s.y);ctx.rotate(Math.atan2(s.vy,s.vx));ctx.globalCompositeOperation='lighter';
      const glow=ctx.createLinearGradient(-s.r*3,0,s.r,0);glow.addColorStop(0,s.color+'00');glow.addColorStop(1,s.color);ctx.fillStyle=glow;
      ctx.beginPath();ctx.ellipse(-s.r*.65,0,s.r*2.4,s.r*.65,0,0,Math.PI*2);ctx.fill();ctx.fillStyle='#efffff';ctx.beginPath();ctx.ellipse(0,0,s.r*.8,s.r*.24,0,0,Math.PI*2);ctx.fill();ctx.restore();
    }
    for (const f of fx) if (f.kind==='ghost') drawFX(f);
    const mix=clamp(accumulator*120,0,1),rx=p.prevX+(p.x-p.prevX)*mix,ry=p.prevY+(p.y-p.prevY)*mix;
    drawSprite(selected,rx,ry,p.face,Math.abs(p.vx)>25,p.invul>.3 && Math.floor(bgTime*18)%2===0?.72:1,p.hurtTime>0);
    const action=combat.snapshot();
    if(action.active) visualKit.drawWeaponTrail(ctx,{id:selected,x:rx,y:ry,face:p.attackFace,time:bgTime,action:action.animation==='slam'?'heavy':action.animation,phase:action.phase,color:heroes[selected].color,height:166});
    if(p.shield>0){ctx.save();ctx.strokeStyle='#7be3b288';ctx.lineWidth=1.5;ctx.beginPath();ctx.ellipse(rx,ry-65,40,68,0,0,Math.PI*2);ctx.stroke();ctx.restore();}
    for (const f of fx) if (f.kind!=='ghost') drawFX(f);
    visuals.draw(ctx);
    // Damage numbers: heavy italic with a dark outline; they pop in large and settle.
    // Each label is rasterized once and reused, since outlined glyphs are costly to redraw every frame.
    for (const t of texts) {
      const age = t.max - t.life, pop = age < .08 ? 1.5 - age / .08 * .5 : 1, crit = t.color === '#ffd257';
      const img = textSprite(t.text, t.color, t.max > 1 ? 20 : crit ? 26 : 19), w = img.width / 2 * pop, h = img.height / 2 * pop;
      ctx.globalAlpha = Math.min(1, t.life * 3); ctx.drawImage(img, t.x - w / 2, t.y - h * .72, w, h);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
    visualKit.drawForeground(ctx, sceneState);
    if (impactFrame > 0) {
      // Impact frame: one or two inverted frames when an ultimate lands.
      ctx.save(); ctx.globalCompositeOperation = 'difference'; ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H); ctx.restore();
    }
    updateHUD();
  }
  const hud=document.createElement('div');hud.className='cx-combat-hud';hud.hidden=true;
  hud.innerHTML='<div class="cx-hud-pilot"><div class="cx-hud-portrait"><img alt="" /></div><header><b></b><small></small></header><div class="cx-hud-meter"><i></i></div><div class="cx-hud-meter energy"><i></i></div><div class="cx-hud-values"><span></span><span></span></div></div><div class="cx-hud-stage"><b></b><small></small></div><div class="cx-hud-combo"><b></b><small>HIT</small><span></span></div><div class="cx-hud-route"></div><div class="cx-hud-keys"><div><kbd>J</kbd>轻击</div><div><kbd>U</kbd>重击</div><div data-hud="dash"><kbd>K</kbd><span></span></div><div data-hud="skill"><kbd>L</kbd><span></span></div><div data-hud="ultimate"><kbd>I</kbd><span></span></div></div><div class="cx-boss-ui" hidden><span class="cx-boss-num"></span><div class="cx-hud-meter"><u></u><i></i></div><b></b></div>';
  document.getElementById('stage').appendChild(hud);
  const he={name:hud.querySelector('header b'),title:hud.querySelector('header small'),portrait:hud.querySelector('img'),hp:hud.querySelector('.cx-hud-meter i'),energy:hud.querySelector('.energy i'),values:hud.querySelectorAll('.cx-hud-values span'),stage:hud.querySelector('.cx-hud-stage b'),detail:hud.querySelector('.cx-hud-stage small'),combo:hud.querySelector('.cx-hud-combo'),count:hud.querySelector('.cx-hud-combo b'),move:hud.querySelector('.cx-hud-combo span'),route:hud.querySelector('.cx-hud-route'),boss:hud.querySelector('.cx-boss-ui'),bossName:hud.querySelector('.cx-boss-ui b'),bossHp:hud.querySelector('.cx-boss-ui i'),bossLag:hud.querySelector('.cx-boss-ui u'),bossNum:hud.querySelector('.cx-boss-num')};
  function setText(el,text){if(el.textContent!==String(text))el.textContent=String(text);}
  function updateHUD(){
    hud.hidden=!p||!run||!['combat','exit'].includes(mode);if(hud.hidden)return;
    if(he.portrait.dataset.hero!==selected){he.portrait.src=art.portraitSrc?art.portraitSrc(selected):'/assets/workspace-characters/'+selected+'/01-wave.webp';he.portrait.dataset.hero=selected;}
    setText(he.name,heroes[selected].name);setText(he.title,heroes[selected].title);he.hp.style.width=clamp(p.hp/p.maxHp*100,0,100)+'%';he.energy.style.width=p.energy+'%';
    setText(he.values[0],Math.ceil(p.hp)+' / '+p.maxHp+(p.shield?' +'+Math.round(p.shield):''));setText(he.values[1],'熵能 '+Math.floor(p.energy)+'% · '+run.gold+' G');
    setText(he.stage,floors[run.floor-1].name+' · '+run.floor+'—'+run.room);setText(he.detail,(run.type==='boss'?'首领':run.type==='elite'?'精英':'回廊')+' / '+clock(run.time)+' / 击破 '+run.kills);
    const action=combat.snapshot();he.combo.hidden=p.streak<2&&!action.active;setText(he.count,p.streak>1?p.streak:'');setText(he.move,action.active?action.name:p.lastMove);setText(he.route,action.active?action.hint:'J → J → U 挑空　/　K → L 闪避派生　/　Space 跳跃');
    for(const [key,ready,value] of [['dash',p.dashCd<=0,p.dashCd>0?p.dashCd.toFixed(1)+'s':'闪避'],['skill',p.skillCd<=0,p.skillCd>0?p.skillCd.toFixed(1)+'s':'派生'],['ultimate',p.energy>=100,p.energy>=100?'终结':Math.floor(p.energy)+'%']]){const el=hud.querySelector('[data-hud="'+key+'"]');el.classList.toggle('ready',ready);setText(el.querySelector('span'),value);}
    const boss=enemies.find(e=>e.boss&&e.hp>0);he.boss.hidden=!boss;if(boss){setText(he.bossName,floors[run.floor-1].boss+(boss.hp<boss.maxHp*.45?' · 超载':''));he.bossHp.style.width=boss.hp/boss.maxHp*100+'%';he.bossLag.style.width=boss.hp/boss.maxHp*100+'%';setText(he.bossNum,Math.ceil(boss.hp*100)+' / '+Math.round(boss.maxHp*100));}
  }
  function manual(){
    mode='manual';menu('<section class="cx-box"><p class="cx-sub">COMBAT / BRANCHING ACTIONS</p><h2 class="cx-h">'+heroes[selected].name+' · 连招手册</h2><p class="cx-p">攻击存在起手、命中与收招。提前 0.2 秒输入下一招，可在窗口衔接；K 可取消动作。</p><div class="cx-route-grid">'+actionKit.routes(selected).map(r=>'<div class="cx-route"><b>'+esc(r.label)+'</b><kbd>'+esc(r.keys)+'</kbd><p>'+esc(r.description)+'</p></div>').join('')+'</div><button class="cx-btn" data-action="manual-back">返回角色选择</button>'+controls()+'</section>');
  }
  function frame(now) {
    const dt = Math.min(.08, Math.max(0, (now - last) / 1000)); last = now; bgTime += dt;
    if (!document.hidden) {
      if (hitstop > 0) { hitstop -= dt; accumulator = 0; } else if (['combat', 'exit'].includes(mode)) { accumulator = Math.min(accumulator + dt, .12); while (accumulator >= 1 / 120 && ['combat', 'exit'].includes(mode)) { update(1 / 120); accumulator -= 1 / 120; } } else accumulator = 0;
      const animated = ['combat', 'exit'].includes(mode);
      if (p && animated) {
        punch = Math.max(0, punch - dt * .55); impactFrame = Math.max(0, impactFrame - dt);
        zoom += (BASE_ZOOM + punch - zoom) * Math.min(1, dt * (punch > zoom - BASE_ZOOM ? 14 : 4));
        const viewW = W / zoom;
        camera += (clamp(p.x - viewW * .42, 0, WORLD - viewW) - camera) * Math.min(1, dt * 7);
        camera = clamp(camera, 0, WORLD - viewW);
        const camYT = Math.min(GROUND - (H - 56) / zoom, p.y - 300 / zoom);
        camY += (camYT - camY) * Math.min(1, dt * 6);
        shake = Math.max(0, shake - dt * 35);
      }
      for (const f of fx) { f.life -= dt; if (f.kind === 'spark') { f.x += f.vx * dt; f.y += f.vy * dt; f.vy += 420 * dt; } } fx = fx.filter(f => f.life > 0);
      for (const t of texts) { t.life -= dt; t.y -= dt * 32; } texts = texts.filter(t => t.life > 0);
      if (!bubble.hidden && now > bubbleUntil) bubble.hidden = true;
      if (['combat','exit'].includes(mode)) visuals.update(dt);
      render(); if (!p || !run) hud.hidden = true;
    }
    requestAnimationFrame(frame);
  }
  ui.addEventListener('click', event => {
    const button = event.target.closest('button'); if (!button || button.disabled) return;
    if (button.dataset.hero && mode === 'home') { selected = button.dataset.hero; home(); return; }
    if (button.dataset.up && mode === 'home') { const id = button.dataset.up, cost = 25 + meta[id] * 20; if (['vitality', 'power', 'recovery'].includes(id) && meta[id] < 6 && meta.crystals >= cost) { meta.crystals -= cost; meta[id]++; write(META_KEY, meta); home(); } return; }
    if (button.dataset.bless && mode === 'reward' && offers.some(b => b.id === button.dataset.bless)) { applyBlessing(button.dataset.bless); offers = []; afterReward(); return; }
    if (button.dataset.door && mode === 'doors') { nextRoom(button.dataset.door); return; }
    if (button.dataset.buy && mode === 'shop') { const stock = shopStock.find(s => s.id === button.dataset.buy); if (stock && !stock.sold && run.gold >= stock.cost) { run.gold -= stock.cost; stock.sold = true; applyBlessing(stock.id); showShop(); } return; }
    const action = button.dataset.action;
    if (action === 'start' && mode === 'home') start();
    else if (action === 'home' && mode === 'over') home();
    else if (action === 'manual' && mode === 'home') manual();
    else if (action === 'manual-back' && mode === 'manual') home();
    else if (action === 'sound' && mode === 'home') { meta.sound = !meta.sound; write(META_KEY, meta); home(); }
    else if (action === 'ai' && mode === 'home') { meta.ai = !meta.ai; write(META_KEY, meta); home(); }
    else if (action === 'resume') resume();
    else if (action === 'retire' && ['pause', 'build'].includes(mode)) finish(false, true);
    else if (action === 'doors' && mode === 'exit') showDoors();
    else if (action === 'utility-leave' && ['rest', 'shop'].includes(mode)) leaveUtility();
    else if (action === 'shop-heal' && mode === 'shop' && run.gold >= 25 && p.hp < p.maxHp) { run.gold -= 25; p.hp = Math.min(p.maxHp, p.hp + 35); showShop(); }
    else if (action === 'exit') { settle(false, true); if (parent !== window) parent.postMessage({ type: 'chaos:close' }, location.origin); else home(); }
  });
  const handled = new Set(['KeyA', 'KeyD', 'KeyW', 'KeyS', 'KeyU', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'Space', 'KeyJ', 'KeyK', 'KeyL', 'KeyQ', 'KeyI', 'KeyR', 'ShiftLeft', 'ShiftRight', 'KeyE', 'KeyF', 'Tab', 'Escape']);
  window.addEventListener('keydown', event => {
    if (!handled.has(event.code) || event.target.closest?.('input,textarea,select')) return;
    if (event.code === 'Tab' && !['combat', 'exit', 'build'].includes(mode)) return;
    if (event.code === 'Space' && event.target.closest?.('button') && !['combat', 'exit'].includes(mode)) return;
    event.preventDefault();
    if (event.repeat) return;
    if (event.code === 'Escape') { if (['pause', 'build'].includes(mode)) resume(); else pause(); return; }
    if (event.code === 'Tab') { if (mode === 'build') resume(); else pause(true); return; }
    if (['combat', 'exit'].includes(mode)) { held.add(event.code); pressed.add(event.code); }
  });
  window.addEventListener('keyup', event => { held.delete(event.code); });
  cv.addEventListener('pointerdown', event => { if (event.button === 0 && ['combat', 'exit'].includes(mode)) { cv.focus(); mouseHeld = true; } });
  window.addEventListener('pointerup', () => { mouseHeld = false; });
  cv.addEventListener('contextmenu', event => event.preventDefault());
  window.addEventListener('blur', () => { held.clear(); pressed.clear(); mouseHeld = false; pause(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { held.clear(); pressed.clear(); pause(); } last = performance.now(); });
  window.addEventListener('message', event => { if (event.origin !== location.origin || event.source !== parent) return; if (event.data?.type === 'chaos:pause') pause(); if (event.data?.type === 'chaos:settle') settle(false, true); });
  window.addEventListener('pagehide', () => settle(false, true));
  // Read-only status is useful for accessibility, diagnostics and smoke tests.
  window.ChaosCorridor = Object.freeze({ snapshot: () => ({ mode, hero: selected, floor: run?.floor || 0, room: run?.room || 0, roomType: run?.type || '', hp: p ? Math.ceil(p.hp) : 0, maxHp: p?.maxHp || 0, energy: Math.floor(p?.energy || 0), x: Math.round(p?.x || 0), y: Math.round(p?.y || 0), enemies: enemies.filter(e => e.hp > 0).length, blessings: run?.blessings.slice() || [], cleared: run?.cleared || 0, settled: !!run?.settled, crystals: meta.crystals, action: combat?.snapshot() || null, effects: visuals.stats() }), pause });
  ui.textContent='正在准备角色动作与战斗资源…';
  // Test-only hooks for local screenshot checks; absent unless the page is opened with ?cxtest=1.
  if (/[?&]cxtest=1\b/.test(location.search)) window.__chaosTest = Object.freeze({
    god() { if (p) { p.maxHp = p.hp = 99999; } }, energy() { if (p) p.energy = 100; },
    go(floor, type) { if (!run) return; run.floor = floor; enterRoom(type || 'combat'); }, snapshot: () => ({ mode, zoom, camera, camY, enemies: enemies.length, fx: visuals.stats() })
  });
  art.ready.then(() => { home(); last=performance.now(); if(parent!==window)parent.postMessage({type:'chaos:ready'},location.origin);requestAnimationFrame(frame); }).catch(error => {ui.textContent='角色素材加载失败，请刷新重试。';console.error(error);});
})();
