/* Entropy Corridor: deterministic action timeline, buffered inputs and combo routes.
   No physics, drawing, DOM, network or resource consumption lives in this module.
   Hit.launch is an UPWARD velocity magnitude. move.verticalImpulse is world-space vy. */
(() => {
  'use strict';
  const scope = typeof window === 'undefined' ? globalThis : window;
  const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
  const EPSILON = 1e-8;
  const BUFFER_SECONDS = .2;
  const CHAIN_SECONDS = .66;
  const PRIORITY = { light: 1, heavy: 3, skill: 4, ultimate: 5, dash: 6 };
  const HEROES = {
    deepseek: {
      tempo: 1, effect: 'wave', reach: 126,
      light: ['潮起', '回浪', '逆流斩', '鲸潮断空'],
      air: ['浮潮斩', '空潮回旋', '逆浪落刃'],
      heavy: '破浪重斩', advance: '逐浪突刺', launcher: '鲸跃挑空', slam: '断潮震地', dive: '深潜坠击',
      skill: ['鲸落 · 潮汐穿刺', '逐浪 · 闪潮回斩', '海渊 · 空潮轮舞', '逆流 · 鲸刃连涌'],
      ultimate: '深海回响'
    },
    claude: {
      tempo: .84, effect: 'petals', reach: 116,
      light: ['初绽', '拂花', '花间回旋', '落日终舞'],
      air: ['飞花', '风中双刃', '落花斩'],
      heavy: '花刃重绽', advance: '踏花追影', launcher: '升华花轮', slam: '落日花葬', dive: '飞花坠星',
      skill: ['向日花舞 · 回旋刃', '惊鸿 · 踏影返刃', '浮光 · 空中花轮', '盛放 · 连环花葬'],
      ultimate: '盛放时刻'
    },
    gpt: {
      tempo: 1.16, effect: 'dragon', reach: 148,
      light: ['龙牙', '破阵', '逆鳞', '苍龙断岳'],
      air: ['腾龙斩', '白翼回击', '龙陨斩'],
      heavy: '龙骨崩山', advance: '破阵龙突', launcher: '逆鳞升龙', slam: '断岳震击', dive: '苍龙坠临',
      skill: ['龙息 · 烈焰冲击', '龙闪 · 破阵爆炎', '天翼 · 空中龙息', '逆鳞 · 连爆龙牙'],
      ultimate: '苍白龙临'
    },
    qwen: {
      tempo: .94, effect: 'thunder', reach: 132,
      light: ['引雷符', '双星符', '流光三叠', '千灯齐鸣'],
      air: ['浮灯符', '空华双符', '落雷符'],
      heavy: '雷印重封', advance: '逐电符冲', launcher: '天雷引升', slam: '镇地雷印', dive: '惊雷坠印',
      skill: ['千灯符阵 · 雷链', '瞬雷 · 追影符阵', '天灯 · 空中雷雨', '万象 · 连环雷狱'],
      ultimate: '万象归一'
    }
  };

  function normalizeContext(context = {}) {
    return {
      grounded: context.grounded !== false,
      up: context.up === true,
      down: context.down === true,
      moving: context.moving === true,
      energy: Number.isFinite(Number(context.energy)) ? Number(context.energy) : 0,
      skillCd: Number.isFinite(Number(context.skillCd)) ? Number(context.skillCd) : 0,
      dashCd: Number.isFinite(Number(context.dashCd)) ? Number(context.dashCd) : 0
    };
  }

  function routes(hero = 'deepseek') {
    const h = HEROES[hero] || HEROES.deepseek;
    return [
      { keys: 'J → J → J → J', label: h.light[3], description: '四段地面连击，最后一段击退并可接技能。', kind: 'light' },
      { keys: 'J → U', label: h.advance, description: '普攻后接重击，向前追击并切入敌群。', kind: 'heavy' },
      { keys: 'J → J → U', label: h.launcher, description: '二段普攻后重击挑空，跳跃可继续空中追击。', kind: 'launcher' },
      { keys: 'W + U', label: h.launcher, description: '直接上挑；技能和普攻可追击浮空目标。', kind: 'launcher' },
      { keys: 'S + U', label: h.slam, description: '地面重击，制造近身范围冲击。', kind: 'slam' },
      { keys: '空中 J → J → U', label: h.dive, description: '空中连击后俯冲，命中产生落地冲击。', kind: 'dive' },
      { keys: 'K → L', label: h.skill[1], description: '闪避后接技能，派生突进反击。', kind: 'skill' },
      { keys: '空中 L', label: h.skill[2], description: '空中施放技能，派生滞空攻击。', kind: 'skill' },
      { keys: 'J → J → L', label: h.skill[3], description: '连段中施放技能，派生多段终结。', kind: 'skill' },
      { keys: 'I / R', label: h.ultimate, description: '熵能满 100 时释放终结技。', kind: 'ultimate' }
    ];
  }

  function create(hero = 'deepseek', callbacks = {}) {
    if (!HEROES[hero]) hero = 'deepseek';
    const h = HEROES[hero];
    const invoke = (name, ...args) => { if (typeof callbacks[name] === 'function') callbacks[name](...args); };
    let active = null, buffered = null, clock = 0, previous = null, previousUntil = 0, serial = 0;
    let lastContext = normalizeContext();

    function hit(power, extra = {}) {
      return { power, range: h.reach, height: 118, offsetY: -56, launch: 0, knockback: 110,
        hitstun: .2, effect: h.effect, projectile: false, pierce: 0, count: 1, spread: 0,
        radius: 0, skill: false, finisher: false, ...extra };
    }
    function recentMove() { return active?.move || (clock <= previousUntil ? previous : null); }
    function resolve(kind, context) {
      const prev = recentMove();
      const grounded = context.grounded;
      let key = kind, name, animation = kind, duration = .4, cancel = .25, dashCancel = .13;
      let comboIndex = 0, route = '', forwardSpeed = 0, moveScale = .5, verticalImpulse = 0, invul = 0;
      let hits = [];

      if (kind === 'light') {
        if (!grounded) {
          comboIndex = prev?.kind === 'light' && prev.airborne ? prev.comboIndex % 3 + 1 : 1;
          key = 'air' + comboIndex; name = h.air[comboIndex - 1]; animation = 'light' + Math.min(3, comboIndex);
          duration = .34 + comboIndex * .025; cancel = .21 + comboIndex * .015; moveScale = .65;
          verticalImpulse = comboIndex < 3 ? -95 : 0;
          hits = [{ at: .105, hit: hit(.8 + comboIndex * .13, { launch: 155, knockback: 45 }) }];
          route = '空中连段 ' + comboIndex + '/3';
        } else {
          comboIndex = prev?.kind === 'light' && !prev.airborne ? prev.comboIndex % 4 + 1 : 1;
          key = 'light' + comboIndex; name = h.light[comboIndex - 1]; animation = comboIndex === 4 ? 'heavy' : key;
          duration = [.34, .38, .43, .61][comboIndex - 1];
          cancel = [.20, .23, .27, .44][comboIndex - 1];
          forwardSpeed = [75, 95, 65, 145][comboIndex - 1]; moveScale = .42;
          hits = [{ at: [.095, .11, .13, .19][comboIndex - 1], hit: hit([.86, 1.0, 1.12, 1.85][comboIndex - 1], {
            range: h.reach + (comboIndex === 4 ? 40 : 0), knockback: comboIndex === 4 ? 265 : 95,
            launch: comboIndex === 4 ? 160 : 0, hitstun: comboIndex === 4 ? .37 : .19, finisher: comboIndex === 4
          }) }];
          route = '地面连段 ' + comboIndex + '/4';
          if (hero === 'claude' && comboIndex >= 3) {
            hits[0].hit.power *= .62;
            hits.push({ at: hits[0].at + .075, hit: hit(comboIndex === 4 ? 1.15 : .6, { finisher: comboIndex === 4, knockback: comboIndex === 4 ? 260 : 75 }) });
          }
        }
        if (hero === 'qwen') for (const entry of hits) Object.assign(entry.hit, {
          projectile: true, count: comboIndex === 4 ? 5 : comboIndex === 3 ? 3 : comboIndex === 2 ? 2 : 1,
          spread: comboIndex >= 3 ? .14 : .08, range: 700, pierce: comboIndex === 4 ? 2 : 0,
          power: entry.hit.power * (comboIndex >= 3 ? .6 : .8)
        });
      } else if (kind === 'heavy') {
        const chained = prev?.kind === 'light' ? prev.comboIndex : 0;
        key = !grounded ? 'dive' : context.down ? 'slam' : context.up || chained >= 2 ? 'launcher' : chained === 1 || context.moving ? 'advance' : 'heavy';
        name = h[key]; animation = key === 'advance' ? 'heavy' : key;
        duration = key === 'launcher' ? .66 : key === 'dive' ? .58 : .68;
        cancel = .47; dashCancel = .3; moveScale = .2;
        if (key === 'launcher') {
          forwardSpeed = 145; verticalImpulse = -420; route = '挑空派生';
          hits = [{ at: .17, hit: hit(1.85, { range: h.reach + 18, height: 185, offsetY: -85, launch: 650, knockback: 38, hitstun: .72, finisher: true }) }];
        } else if (key === 'advance') {
          forwardSpeed = 420; route = '突进派生';
          hits = [{ at: .16, hit: hit(1.8, { range: h.reach + 45, knockback: 280, hitstun: .4, finisher: true }) }];
        } else if (key === 'dive') {
          forwardSpeed = 180; verticalImpulse = 690; route = '空中俯冲';
          hits = [{ at: .12, hit: hit(1.35, { height: 170, offsetY: 0, knockback: 80, effect: 'slash' }) },
            { at: .31, hit: hit(1.75, { range: 185, radius: 155, height: 150, offsetY: -30, launch: 220, effect: 'burst', finisher: true }) }];
        } else if (key === 'slam') {
          route = '震地派生';
          hits = [{ at: .26, hit: hit(2.3, { range: 195, radius: 175, offsetY: -20, height: 130, launch: 230, knockback: 245, hitstun: .6, effect: 'burst', finisher: true }) }];
        } else {
          forwardSpeed = 95; route = '蓄势重击';
          hits = [{ at: .23, hit: hit(2.15, { range: h.reach + 45, launch: 90, knockback: 285, hitstun: .45, finisher: true }) }];
        }
      } else if (kind === 'skill') {
        const branch = !grounded ? 2 : prev?.dash || prev?.route === '闪避派生' ? 1 : prev?.kind === 'light' && prev.comboIndex >= 2 ? 3 : 0;
        key = ['skill', 'dashSkill', 'airSkill', 'comboSkill'][branch];
        name = h.skill[branch]; animation = 'skill'; duration = [ .84, .71, .87, 1.02 ][branch];
        cancel = duration - .17; dashCancel = branch === 3 ? .55 : .35; invul = branch === 1 ? .38 : .18;
        route = ['基础技能', '闪避派生', '空中派生', '连段派生'][branch]; moveScale = .3;
        if (branch === 1) forwardSpeed = 460;
        if (branch === 2) verticalImpulse = -185;
        const special = { skill: true, range: h.reach + 80, hitstun: .42, knockback: 110, launch: branch === 2 ? 160 : 0 };
        if (hero === 'deepseek') {
          if (branch === 0 || branch === 1) hits = [{ at: .16, hit: hit(branch === 1 ? 3.3 : 3.9, { ...special, projectile: true, range: 950, pierce: 30, radius: 34, effect: 'wave' }) }];
          else hits = (branch === 2 ? [.14, .30, .46] : [.13, .27, .42, .58]).map((at, i) => ({ at, hit: hit(branch === 2 ? 1.13 : 1.15, { ...special, radius: branch === 2 ? 170 : 0, launch: i === 3 ? 310 : special.launch, finisher: i === 3 }) }));
        } else if (hero === 'claude') {
          hits = [ .12, .24, .36, ...(branch === 3 ? [.49, .64] : []) ].map((at, i) => ({ at, hit: hit(branch === 3 ? .95 : 1.0, { ...special, radius: branch === 2 ? 165 : 0, count: branch === 1 ? 2 : 1, effect: 'petals', knockback: i === 3 ? 240 : 65, finisher: i >= 3 }) }));
        } else if (hero === 'gpt') {
          hits = [ .20, .38, ...(branch === 3 ? [.58, .74] : []) ].map((at, i) => ({ at, hit: hit(branch === 3 ? 1.55 : 1.85, { ...special, range: 260 + i * 55, radius: branch === 2 ? 180 : 120, effect: 'dragon', launch: 155, knockback: i === 1 ? 250 : 90, finisher: i >= 1 }) }));
        } else {
          hits = [ .13, .30, .47, ...(branch === 3 ? [.66, .81] : []) ].map((at, i) => ({ at, hit: hit(branch === 3 ? .95 : 1.15, { ...special, range: branch === 1 ? 660 : 780, radius: branch === 2 ? 230 : 0, count: branch === 2 ? 5 : 3, effect: 'thunder', launch: branch === 3 && i === 4 ? 290 : 60, finisher: i === 4 }) }));
        }
      } else if (kind === 'ultimate') {
        key = 'ultimate'; name = h.ultimate; animation = 'ultimate'; duration = 1.35;
        cancel = duration; dashCancel = duration; route = '熵能终结'; moveScale = .08; invul = 1.25;
        hits = [{ at: .24, hit: hit(2.0, { range: 850, radius: 800, height: 600, offsetY: -90, skill: true, effect: h.effect, launch: 210, knockback: 0, hitstun: .8 }) },
          { at: .56, hit: hit(2.5, { range: 850, radius: 800, height: 600, offsetY: -90, skill: true, effect: h.effect, launch: 100, knockback: 0, hitstun: .8 }) },
          { at: .91, hit: hit(4.6, { range: 850, radius: 800, height: 600, offsetY: -90, skill: true, effect: 'burst', launch: 390, knockback: 320, hitstun: .9, finisher: true }) }];
      } else {
        key = 'dash'; name = '相位闪避'; animation = 'dash'; duration = .30; cancel = .11; dashCancel = duration;
        route = '闪避'; moveScale = 0; invul = .24; forwardSpeed = 0;
      }

      const tempo = kind === 'dash' || kind === 'ultimate' ? 1 : h.tempo;
      duration *= tempo; cancel *= tempo; dashCancel *= tempo;
      hits = hits.map(entry => ({ at: entry.at * tempo, hit: { ...entry.hit } }));
      return {
        id: hero + ':' + key, hero, name, kind, animation, duration, comboIndex, route, forwardSpeed,
        moveScale, verticalImpulse, invul, skillCost: kind === 'skill', ultimateCost: kind === 'ultimate',
        dash: kind === 'dash', airborne: !grounded, cancelAt: cancel, dashCancelAt: dashCancel,
        jumpCancelAt: ['light', 'heavy'].includes(kind) ? Math.min(duration, .17 * tempo) : duration,
        hits
      };
    }

    function allowed(kind, context) {
      return kind === 'skill' ? context.skillCd <= EPSILON : kind === 'ultimate' ? context.energy >= 100 - EPSILON : kind === 'dash' ? context.dashCd <= EPSILON : true;
    }
    function canCancel(kind) {
      if (!active) return true;
      return active.elapsed + EPSILON >= (kind === 'dash' ? active.move.dashCancelAt : active.move.cancelAt);
    }
    function end(reason) {
      const ended = active;
      if (!ended) return;
      active = null; previous = ended.move; previousUntil = clock + CHAIN_SECONDS;
      invoke('onEnd', { ...ended.move, cancelled: reason !== 'complete', endReason: reason });
    }
    function begin(kind, context) {
      if (!allowed(kind, context)) return false;
      // Resolve before ending: the outgoing action provides combo and skill ancestry.
      const move = resolve(kind, context);
      if (active) end('cancel:' + kind);
      const instance = { move: { ...move, serial: ++serial }, elapsed: 0, nextHit: 0 };
      active = instance; buffered = null;
      invoke('onStart', instance.move);
      return true;
    }
    function inputContext(entry, current) {
      return { ...current, up: entry.context.up, down: entry.context.down, moving: entry.context.moving };
    }
    function flushBuffer(context) {
      if (!buffered) return false;
      if (clock - buffered.at > BUFFER_SECONDS + EPSILON) { buffered = null; return false; }
      if (!canCancel(buffered.kind)) return false;
      const entry = buffered; buffered = null;
      // Cooldown and energy can change during a buffered action; never spend early.
      return begin(entry.kind, inputContext(entry, context));
    }
    function request(kind, context = lastContext) {
      if (!Object.prototype.hasOwnProperty.call(PRIORITY, kind)) return false;
      context = normalizeContext(context); lastContext = context;
      if (!allowed(kind, context)) return false;
      // A low-priority held light attack must not jump ahead of a heavy/skill input.
      if (buffered && PRIORITY[buffered.kind] > PRIORITY[kind]) return false;
      if (canCancel(kind)) return begin(kind, context);
      buffered = { kind, context, at: clock };
      return true;
    }
    function step(dt, context = lastContext) {
      if (!Number.isFinite(dt) || dt <= 0) return;
      context = normalizeContext(context); lastContext = context;
      let remaining = Math.min(dt, 10), guard = 0;
      while (remaining > EPSILON && guard++ < 500) {
        if (flushBuffer(context)) continue;
        if (!active) {
          clock += remaining; remaining = 0;
          if (buffered && clock - buffered.at > BUFFER_SECONDS) buffered = null;
          break;
        }
        const current = active;
        const nextEntry = current.move.hits[current.nextHit];
        let eventAt = current.move.duration;
        if (nextEntry) eventAt = Math.min(eventAt, nextEntry.at);
        if (buffered) {
          const cancelAt = buffered.kind === 'dash' ? current.move.dashCancelAt : current.move.cancelAt;
          if (cancelAt > current.elapsed + EPSILON) eventAt = Math.min(eventAt, cancelAt);
        }
        const advance = Math.min(remaining, Math.max(0, eventAt - current.elapsed));
        current.elapsed += advance; clock += advance; remaining -= advance;
        let fired = false;
        while (active === current && current.nextHit < current.move.hits.length && current.move.hits[current.nextHit].at <= current.elapsed + EPSILON) {
          const entry = current.move.hits[current.nextHit++];
          fired = true; invoke('onHit', { ...entry.hit, index: current.nextHit - 1, at: entry.at }, current.move);
        }
        if (active !== current) continue;
        if (current.elapsed >= current.move.duration - EPSILON) { end('complete'); flushBuffer(context); continue; }
        // A frame ending exactly on a cancel window must launch its queued move
        // immediately rather than waiting an extra render/update frame.
        if (flushBuffer(context)) continue;
        if (advance <= EPSILON && !fired && !flushBuffer(context)) {
          // Floating-point guard; never repeatedly emit an event at its boundary.
          const tiny = Math.min(remaining, 1e-6); current.elapsed += tiny; clock += tiny; remaining -= tiny;
        }
      }
    }
    function snapshot() {
      if (!active) return {
        id: 'idle', name: '', kind: 'idle', animation: 'idle', phase: 0, elapsed: 0, duration: 0,
        comboIndex: 0, route: '', hint: 'J → J → U 挑空 / K → L 闪避派生', moveScale: 1,
        forwardSpeed: 0, verticalImpulse: 0, active: false, canJumpCancel: true,
        buffered: buffered?.kind || null, canCancel: true
      };
      const move = active.move;
      return {
        id: move.id, serial: move.serial, name: move.name, kind: move.kind, animation: move.animation,
        phase: clamp(active.elapsed / move.duration, 0, 1), elapsed: active.elapsed, duration: move.duration,
        comboIndex: move.comboIndex, route: move.route,
        hint: move.kind === 'ultimate' ? '终结技释放中 · 多段爆发' : move.dash ? 'L 闪避派生' : move.kind === 'light' ? move.airborne ? 'J 空中连击 / U 俯冲 / L 空中派生' : move.comboIndex >= 2 ? 'U 挑空 / L 连段派生 / K 取消' : 'J 连击 / U 突进 / K 取消' : 'K 闪避取消 / J 追击',
        moveScale: move.moveScale,
        // Forward drive eases out instead of stopping abruptly on recovery.
        forwardSpeed: move.forwardSpeed * Math.pow(Math.max(0, 1 - active.elapsed / move.duration), .65),
        verticalImpulse: move.verticalImpulse, active: true, canJumpCancel: active.elapsed + EPSILON >= move.jumpCancelAt,
        buffered: buffered?.kind || null, canCancel: active.elapsed + EPSILON >= move.cancelAt,
        airborne: move.airborne, dash: move.dash
      };
    }
    function cancel(reason = 'external') {
      if (!active) return true;
      if (reason === 'jump' && active.elapsed + EPSILON < active.move.jumpCancelAt) return false;
      end(reason); buffered = null; return true;
    }
    function reset() { active = null; buffered = null; previous = null; previousUntil = 0; clock = 0; }
    return Object.freeze({ request, step, snapshot, cancel, reset });
  }

  scope.ChaosCombat = Object.freeze({ create, routes, heroes: Object.freeze(Object.keys(HEROES)), bufferSeconds: BUFFER_SECONDS });
})();
