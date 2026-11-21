/* Deterministic, local sprite blocking. Motions use compositor transforms only. */
(function () {
  'use strict';
  const characters = ['deepseek', 'claude', 'gpt', 'qwen'];
  const chapter = window.FULL_STORY || window.CHAPTER_ONE;
  const assets = window.STORY_ASSETS || { poses: {} };
  const nodes = chapter.nodes;
  const frames = new Map();
  // Authored beats override keyword guesses; never apply a speaker's line to listeners.
  const cues = {
    intro_003: { deepseek: { pose: 'welcome', motion: 'nod' } },
    prologue_merge_002: { deepseek: { pose: 'thinking', motion: 'lean' } },
    prologue_merge_018: { gpt: { pose: 'sad', motion: 'settle' } },
    prologue_merge_045: { gpt: { pose: 'sad', motion: 'droop' } },
    prologue_merge_036: { gpt: { motion: 'settle' } },
    route_a_008: { gpt: { motion: 'settle' } },
    gpt_005: { gpt: { pose: 'sad', motion: 'settle' } },
    // Chapter 3: fear, rupture, then the first deliberate recovery.
    ch3_scene_7_001: { gpt: { pose: 'sad', motion: 'recoil' } },
    ch3_scene_7_004: { gpt: { pose: 'reach', motion: 'approach' } },
    ch3_scene_7_009: { gpt: { pose: 'wipe_tear', motion: 'droop' } },
    ch3_scene_7_014: { qwen: { pose: 'stop', motion: 'insist' } },
    ch3_scene_7_018: { qwen: { pose: 'sad', motion: 'droop' } },
    ch3_scene_8_008: { qwen: { reset: true, motion: 'settle' } },
    ch3_scene_9_007: { qwen: { reset: true, motion: 'settle' } },
    ch3_scene_10_006: { deepseek: { pose: 'reach', motion: 'approach' } },
    ch3_scene_10_009: { claude: { pose: 'reach', motion: 'approach' } },
    ch3_scene_10_011: { gpt: { pose: 'wipe_tear', motion: 'droop' } },
    ch3_scene_10_015: { deepseek: { reset: true }, claude: { reset: true }, gpt: { reset: true }, qwen: { reset: true } },
    // Chapter 4: the coercive bargain must feel like an argument, not a laugh.
    ch4_scene_6_009: { deepseek: { pose: 'thinking', motion: 'lean' } },
    ch4_scene_6_010: { qwen: { pose: 'hands_hips', motion: 'insist' } },
    ch4_scene_6_012: { claude: { pose: 'arms_crossed', motion: 'settle' } },
    ch4_scene_6_014: { gpt: { pose: 'sad', motion: 'droop' } },
    ch4_scene_6_015: { deepseek: { pose: 'determined', motion: 'insist' } },
    ch4_scene_6_016: { deepseek: { pose: 'reach', motion: 'approach' } },
    ch4_scene_6_017: { qwen: { reset: true, motion: 'nod' } },
    ch4_scene_6_018: { qwen: { pose: 'heart_hand', motion: 'settle' } },
    ch4_scene_7_012: { qwen: { pose: 'sad', motion: 'droop' } },
    ch4_scene_10_001: { deepseek: { pose: 'thinking', motion: 'lean' } },
    ch4_scene_10_008: { deepseek: { pose: 'point_up', motion: 'insist' } },
    ch4_scene_10_015: { deepseek: { pose: 'thinking', motion: 'settle' } },
    ch4_scene_10_022: { gpt: { reset: true, motion: 'nod' }, deepseek: { reset: true }, claude: { reset: true }, qwen: { reset: true } },
    // Chapter 5: resolve each wish; the dinner settles into still companionship.
    ch5_scene_4_004: { deepseek: { pose: 'reach', motion: 'approach' } },
    ch5_scene_4_010: { claude: { pose: 'bow', motion: 'nod' } },
    ch5_scene_4_016: { gpt: { pose: 'sad', motion: 'droop' } },
    ch5_scene_4_018: { gpt: { reset: true, motion: 'settle' } },
    ch5_scene_4_021: { qwen: { pose: 'heart_hand', motion: 'shy' } },
    ch5_scene_5_001: { deepseek: { pose: 'thinking', motion: 'lean' } },
    ch5_scene_5_007: { deepseek: { pose: 'point_up', motion: 'surprise' } },
    ch5_scene_5_008: { deepseek: { reset: true, motion: 'insist' } },
    ch5_scene_5_024: { deepseek: { pose: 'reach', motion: 'approach' } },
    ch5_scene_6_014: { claude: { reset: true, motion: 'still' } },
    ch5_scene_6_017: { claude: { pose: 'bow', motion: 'nod' } },
    ch5_scene_7_014: { gpt: { reset: true, motion: 'laugh' } },
    ch5_scene_7_019: { gpt: { reset: true, motion: 'settle' } },
    ch5_scene_8_006: { qwen: { pose: 'hands_hips', motion: 'insist' } },
    ch5_scene_8_010: { qwen: { pose: 'stop', motion: 'insist' } },
    ch5_scene_8_013: { qwen: { reset: true, motion: 'settle' } },
    ch5_scene_8_021: { qwen: { pose: 'reach', motion: 'approach' } },
    ch5_scene_8_030: { qwen: { pose: 'heart_hand', motion: 'nod' } },
    ch5_scene_9_003: { deepseek: { reset: true, motion: 'settle' } },
    ch5_scene_9_004: { claude: { reset: true, motion: 'nod' } },
    ch5_scene_9_005: { gpt: { reset: true, motion: 'settle' } },
    ch5_scene_9_006: { qwen: { reset: true, motion: 'settle' } },
    ch5_scene_9_010: { deepseek: { pose: 'reach', motion: 'approach' } },
    ch5_scene_9_012: { gpt: { reset: true, motion: 'laugh' } },
    ch5_scene_9_013: { gpt: { pose: 'reach', motion: 'approach' } },
    ch5_scene_9_016: { deepseek: { reset: true }, claude: { reset: true }, gpt: { reset: true }, qwen: { reset: true } },
    // Chapter 6: last words, release, and several distinct kinds of homecoming.
    ch6_gentle_003: { deepseek: { pose: 'reach', motion: 'approach' } },
    ch6_gentle_006: { claude: { reset: true, expression: 'tired', motion: 'droop' } },
    ch6_gentle_009: { gpt: { pose: 'sad', motion: 'droop' } },
    ch6_gentle_011: { qwen: { pose: 'sad', motion: 'settle' } },
    ch6_gentle_014: { deepseek: { reset: true, motion: 'settle' } },
    ch6_gentle_017: { claude: { pose: 'reach', motion: 'approach' } },
    ch6_gentle_020: { gpt: { reset: true, motion: 'nod' } },
    ch6_gentle_025: { qwen: { pose: 'sad', motion: 'droop' } },
    ch6_gentle_027: { deepseek: { pose: 'thinking', motion: 'lean' } },
    ch6_gentle_032: { qwen: { pose: 'sad', motion: 'recoil' } },
    ch6_gentle_034: { deepseek: { reset: true, motion: 'settle' } },
    ch6_gentle_040: { claude: { pose: 'bow', motion: 'nod' } },
    ch6_gentle_044: { gpt: { pose: 'wave', motion: 'settle' } },
    ch6_gentle_045: { qwen: { pose: 'heart_hand', motion: 'settle' } },
    ch6_gentle_046: { deepseek: { pose: 'wave', motion: 'settle' } },
    ch6_gentle_047: { claude: { pose: 'reach', motion: 'settle' } },
    ch6_gentle_053: { deepseek: { reset: true }, claude: { reset: true }, gpt: { reset: true }, qwen: { reset: true } },
    ch6_ending_D_030: { deepseek: { reset: true, motion: 'surprise' } },
    ch6_ending_D_033: { claude: { reset: true, motion: 'settle' } },
    ch6_ending_D_034: { gpt: { reset: true, motion: 'surprise' } },
    ch6_ending_D_035: { qwen: { reset: true, motion: 'surprise' } },
    ch6_ending_D_050: { deepseek: { reset: true, motion: 'settle' } },
    ch6_ending_D_052: { deepseek: { reset: true }, claude: { reset: true }, gpt: { reset: true }, qwen: { reset: true } },
    ch6_ending_E_016: { deepseek: { reset: true, motion: 'nod' } },
    ch6_ending_E_035: { deepseek: { pose: 'reach', motion: 'approach' } },
    ch6_ending_E_036: { claude: { pose: 'reach', motion: 'approach' } },
    ch6_ending_E_037: { gpt: { pose: 'reach', motion: 'approach' } },
    ch6_ending_E_038: { qwen: { pose: 'reach', motion: 'approach' } },
    ch6_ending_E_046: { deepseek: { reset: true, motion: 'settle' }, claude: { reset: true }, gpt: { reset: true }, qwen: { reset: true } },
    ch6_ending_E_048: { deepseek: { pose: 'welcome', motion: 'nod' } },
    ch6_ending_E_049: { claude: { pose: 'welcome', motion: 'nod' } },
    ch6_ending_E_054: { gpt: { pose: 'welcome', motion: 'nod' } },
    ch6_ending_E_057: { qwen: { pose: 'heart_hand', motion: 'nod' } },
    ch6_ending_F_005: { deepseek: { pose: 'wave', motion: 'nod' } },
    ch6_ending_F_007: { claude: { reset: true, motion: 'settle' } },
    ch6_ending_F_010: { gpt: { reset: true, motion: 'settle' } },
    ch6_ending_F_012: { qwen: { reset: true, motion: 'nod' } },
    ch6_ending_F_032: { deepseek: { reset: true, motion: 'nod' }, claude: { reset: true }, gpt: { reset: true }, qwen: { reset: true } }
  };
  const animations = new WeakMap();
  let lastFrame = null;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion:reduce)');
  function stopGestures() {
    if (lastFrame) lastFrame.actors.forEach(actor => {
      const animation = animations.get(actor);
      if (animation) animation.cancel();
    });
  }
  reducedMotion.addEventListener('change', stopGestures);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopGestures(); });
  function observeMotionPolicy() {
    new MutationObserver(() => {
      if (document.body.classList.contains('motion-off') || document.body.dataset.quality === 'low') stopGestures();
    }).observe(document.body, { attributes: true, attributeFilter: ['class', 'data-quality'] });
  }
  if (document.body) observeMotionPolicy();
  else document.addEventListener('DOMContentLoaded', observeMotionPolicy, { once: true });
  const poses = {
    nod: ['none', 'translateY(9px) rotate(1deg)', 'translateY(-2px)', 'none'],
    shake: ['none', 'translateX(-9px) rotate(-1deg)', 'translateX(9px) rotate(1deg)', 'none'],
    surprise: ['none', 'translateY(-16px) scale(1.025)', 'translateY(3px)', 'none'],
    recoil: ['none', 'translateX(18px) rotate(3deg) scale(.97)', 'none'],
    lean: ['none', 'rotate(-3deg) translateX(-7px)', 'rotate(-2deg)', 'none'],
    approach: ['none', 'translateY(-7px) scale(1.045)', 'scale(1.02)', 'none'],
    laugh: ['none', 'translateY(-7px) rotate(-1deg)', 'translateY(2px) rotate(1deg)', 'translateY(-5px)', 'none'],
    shy: ['none', 'translateY(8px) rotate(2.5deg)', 'rotate(1.5deg)', 'none'],
    droop: ['none', 'translateY(13px) rotate(-2deg)', 'translateY(7px)', 'none'],
    insist: ['none', 'translateX(-10px) rotate(-2deg)', 'translateX(5px)', 'none'],
    settle: ['none', 'translateY(-4px) rotate(.7deg)', 'none'],
    listen: ['none', 'rotate(1.2deg)', 'none']
  };
  function production(node) { return (node.production || []).join(' '); }
  function ensemble(node) { return /四个对话框.*(?:亮起|并排显示|同时显示)|四人.*登场/.test(production(node)) && !/依次/.test(production(node)); }
  function sceneKey(node) {
    // Older prologue/ending data has no sceneId; its ID group still separates branches.
    const section = node.sceneId ?? String(node.id).replace(/_\d+$/, '');
    return JSON.stringify([node.chapterIndex, section, node.route, node.scene]);
  }
  function buildFrames() {
    for (let first = 0; first < nodes.length;) {
      const key = sceneKey(nodes[first]);
      let end = first + 1;
      while (end < nodes.length && sceneKey(nodes[end]) === key && nodes[end].type !== 'title') end++;
      const segment = nodes.slice(first, end);
      // Look ahead for layout only: vacant seats must not reveal their future occupants.
      const reserved = characters.filter(c => segment.some(n => n.character === c || ensemble(n)));
      const present = new Set();
      const held = new Map();
      const emotions = new Map();
      for (const node of segment) {
        const clear = node.type === 'title' || node.type === 'end' || /立绘.*无|全部退场/.test(production(node));
        if (clear) { present.clear(); held.clear(); emotions.clear(); }
        else {
          if (ensemble(node)) characters.forEach(c => present.add(c));
          if (characters.includes(node.character)) present.add(node.character);
          for (const c of present) {
            const speaking = c === node.character;
            // Expression belongs to the speaker only. A real change ends their held anatomy.
            const changedEmotion = speaking && emotions.has(c) && emotions.get(c) !== node.expression;
            held.set(c, spriteFor(node, c, speaking, changedEmotion ? undefined : held.get(c)));
            if (speaking) emotions.set(c, node.expression);
          }
        }
        frames.set(String(node.id), { key: first, cast: [...present], reserved, sprites: new Map(held) });
      }
      first = end;
    }
  }
  function motionFor(node) {
    if (Object.hasOwn(poses, node.motion)) return node.motion;
    const words = (node.text || '') + ' ' + (node.production || []).join(' ');
    if (/不好笑|不该.*笑|不再.*笑|停止.*笑|笑不出|停住/.test(words)) return 'settle';
    if (/摇头|不是|才没有|不对|不能/.test(words)) return 'shake';
    if (/后退|吓|害怕/.test(words)) return 'recoil';
    if (/惊|突然|什么[？！?]|！|!/.test(words)) return 'surprise';
    if (/笑|哈哈|开心/.test(words)) return 'laugh';
    if (/脸红|害羞|别看|不好意思/.test(words)) return 'shy';
    if (/低头|难过|泪|对不起|告别/.test(words)) return 'droop';
    if (/靠近|轻声|悄悄|陪你/.test(words)) return 'approach';
    if (/一定|必须|认真|当然/.test(words)) return 'insist';
    if (/点头|谢谢|好的|嗯/.test(words)) return 'nod';
    if (/[？?]|思考|疑惑/.test(words)) return 'lean';
    return ({ thinking: 'lean', hiding: 'shy', excited: 'surprise', sharp: 'insist', crying: 'droop', sad: 'droop', tired: 'droop', gentle: 'nod', breakdown: 'shake' })[node.expression] || 'settle';
  }
  function spriteFor(node, character, speaking, previous) {
    const library = (assets.poses || {})[character] || {};
    const cue = cues[node.id]?.[character];
    if (cue?.pose && library[cue.pose]) return library[cue.pose];
    const neutral = '/story/assets/sprites/' + character + '-normal.webp?v=alpha2';
    const expression = cue?.expression || (speaking ? node.expression : 'normal') || 'normal';
    const baseline = '/story/assets/sprites/' + character + '-' + ({ happy: 'gentle', angry: 'sharp' }[expression] || expression) + '.webp?v=alpha2';
    if (cue?.reset) return baseline;
    if (!speaking) return previous || neutral;
    const direction = production(node);
    // An explicit return to neutral ends thinking/crying/action holds, even if dialogue
    // mentions analysis or tears retrospectively. Unmarked continuations still hold.
    if (/【立绘】[^\n]*[-－—]\s*(?:常态|正常|微笑)/.test(direction) || /放下(?:手|双手|胳膊)|收回(?:手|双手)|恢复平静|平复下来|停止思考|不再哭|擦干.*泪/.test(direction)) return baseline;
    const words = direction + ' ' + (node.text || '');
    let keys = [];
    if (/招手|挥手/.test(words)) keys = ['wave', 'welcome'];
    else if (/擦泪|眼泪|流泪|哭/.test(words)) keys = ['wipe_tear', 'hide_face', 'sad'];
    else if (/抱臂|抱着胳膊|双臂/.test(words)) keys = ['arms_crossed'];
    else if (/茶|杯子/.test(words)) keys = ['tea'];
    else if (/书本|翻书|手册/.test(words)) keys = ['book', 'note'];
    else if (/低头|难过|对不起|告别/.test(words)) keys = ['sad', 'bow'];
    else if (/托腮|思考|分析|推导/.test(words)) keys = ['thinking'];
    else if (/后退|别过头/.test(words)) keys = ['turn_right'];
    else if (/伸手|触碰|拥抱/.test(words)) keys = ['reach'];
    else if (/一定|不接受|必须/.test(words)) keys = ['determined', 'hands_hips'];
    else if (/欢迎|早上好/.test(words)) keys = ['welcome', 'wave'];
    const semantic = keys.find(k => library[k]);
    // A neutral continuation keeps the last anatomy until a new supported pose/scene.
    if (semantic) return library[semantic];
    if (previous && Object.values(library).includes(previous)) return previous;
    return '/story/assets/sprites/' + character + '-' + ({ happy: 'gentle', angry: 'sharp' }[node.expression] || node.expression || 'normal') + '.webp?v=alpha2';
  }
  buildFrames();
  window.StoryStage = {
    render(node, actors, { showActors = true } = {}) {
      const changed = lastFrame?.node.id !== node.id;
      if (changed) stopGestures();
      lastFrame = { node, actors };
      const frame = frames.get(String(node.id)) || { cast: [], reserved: [], sprites: new Map() };
      const cast = frame.cast;
      const seats = frame.reserved;
      const mobile = window.matchMedia('(max-width:550px)').matches;
      const positions = seats.length === 1 ? [node.scene === 'night' ? 63 : 38] : seats.length === 2 ? [29, 71] : seats.length === 3 ? [19, 50, 81] : [13, 38, 63, 88];
      const noMotion = document.body.dataset.quality === 'low' || document.body.classList.contains('motion-off') || reducedMotion.matches;
      actors.forEach(actor => {
        const character = actor.dataset.character;
        const visible = showActors && cast.includes(character);
        const slot = seats.indexOf(character);
        const speaking = visible && character === node.character;
        const cue = cues[node.id]?.[character];
        const previous = animations.get(actor);
        if (previous && (changed || !visible || noMotion)) previous.cancel();
        actor.hidden = !visible;
        actor.classList.toggle('hidden', !visible);
        actor.classList.toggle('speaking', speaking);
        if (!visible) {
          window.StoryFaces?.update(actor, { visible: false, speaking: false });
          delete actor.dataset.motion;
          delete actor.dataset.slot;
          delete actor.dataset.castSize;
          return;
        }
        actor.style.setProperty('--stage-x', positions[slot] + '%');
        actor.style.setProperty('--stage-width', (seats.length === 1 ? 55 : seats.length === 2 ? 46 : seats.length === 3 ? 36 : 30) + '%');
        actor.dataset.slot = String(slot);
        actor.dataset.castSize = String(seats.length);
        actor.dataset.motion = cue?.motion || (speaking ? motionFor(node) : 'listen');
        actor.style.zIndex = speaking ? '4' : '1';
        const image = actor.querySelector('img');
        const sprite = frame.sprites.get(character);
        if (image.getAttribute('src') !== sprite) {
          image.onerror = function () { this.onerror = null; this.src = '/story/assets/sprites/' + character + '-normal.webp?v=alpha2'; };
          image.src = sprite;
        }
        let gesture = actor.querySelector('.actor-gesture');
        if (!gesture) {
          gesture = document.createElement('div');
          gesture.className = 'actor-gesture';
          gesture.append(actor.querySelector('img'));
          actor.append(gesture);
        }
        if (changed && actor.dataset.motion !== 'still' && (speaking || cue?.motion) && !noMotion && !document.hidden && !document.querySelector('[data-command="skip"][aria-pressed="true"]')) {
          const transforms = poses[actor.dataset.motion];
          const animation = gesture.animate(transforms.map(transform => ({ transform })), { duration: speaking ? 850 : 1100, easing: 'ease-in-out', iterations: 1 });
          animations.set(actor, animation);
        }
        actor.dataset.mobile = String(mobile);
        window.StoryFaces?.update(actor, { visible: true, speaking });
      });
    }
  };
})();
