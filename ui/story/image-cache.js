/* Local, bounded image hints. Bounds cover JS Image references, NOT browser decode memory.
 * Call warm(node, nodes) AFTER StoryStage.render/visuals; call clear() on player teardown.
 * No fetches at module load, timers, gallery walks, renderer mutations, or remote services. */
(function () {
  'use strict';
  const MAX_ACTIVE = 2;
  const MAX_QUEUE = 12;
  const MAX_IMAGES = 10;
  const characters = ['deepseek', 'claude', 'gpt', 'qwen'];
  const expressions = ['normal', 'thinking', 'sad', 'hiding', 'crying', 'gentle', 'sharp', 'tired', 'excited', 'forced_smile', 'breakdown', 'farewell', 'first_smile'];
  const aliases = { happy: 'gentle', smile: 'gentle', angry: 'sharp', embarrassed: 'hiding', surprised: 'excited', calm: 'normal' };
  const images = new Map(); // LRU order; includes in-flight images in the reference limit.
  let queue = [];
  let active = 0;
  let generation = 0;
  let disposed = false;
  let lastScene = null;
  let considered = [];
  let failures = 0;
  const own = (object, key) => object && Object.prototype.hasOwnProperty.call(object, key) ? object[key] : undefined;
  const url = value => typeof value === 'string' && value.trim() ? value : null;
  function touch(key) {
    const entry = images.get(key);
    if (entry) { images.delete(key); images.set(key, entry); }
  }
  function lookup(collection, key) {
    if (key === null || key === undefined) return null;
    if (Array.isArray(collection)) return collection.find(node => node && String(node.id) === String(key)) || null;
    if (collection && typeof collection.get === 'function') return collection.get(String(key)) || collection.get(key) || null;
    return own(collection, String(key)) || null;
  }
  function nearby(node, collection) {
    const result = [];
    const seen = new Set();
    function add(value) {
      if (!value || typeof value !== 'object' || result.length >= 5) return false;
      const key = value.id === undefined ? value : String(value.id);
      if (seen.has(key)) return false;
      seen.add(key); result.push(value); return true;
    }
    let cursor = node;
    while (add(cursor) && result.length < 5) {
      if (Array.isArray(cursor.options)) {
        // Only immediate choice destinations, never recurse through each branch.
        for (const option of cursor.options) {
          if (result.length >= 5) break;
          if (option) add(lookup(collection, option.next));
        }
        break;
      }
      cursor = lookup(collection, cursor.next);
    }
    return result;
  }
  function sceneFor(node, assets, previous) {
    const description = node.background || '';
    const contextual = /纯白|白色空间/.test(description) ? 'white' : /数据洪流|数据空间|记忆海/.test(description) ? 'data' : /记忆|回放/.test(description) ? 'memory' : /走廊|条款/.test(description) ? 'corridor' : /雨/.test(description) ? 'rain' : /空房|空无/.test(description) ? 'empty' : /海边|海岸/.test(description) ? 'seaside' : node.scene;
    const valid = key => ['morning', 'afternoon', 'evening', 'night'].includes(key) || Boolean(own(assets.backgrounds, key));
    return valid(contextual) ? contextual : valid(node.scene) ? node.scene : previous || 'morning';
  }
  function spriteFor(node, assets) {
    const character = node.character;
    if (!characters.includes(character) || node.type === 'title' || node.type === 'end') return null;
    const library = own(assets.poses, character) || {};
    // Match StoryStage's single semantic pose, not every pose or every expression.
    if (window.StoryStage) {
      const words = (Array.isArray(node.production) ? node.production.join(' ') : '') + ' ' + (node.text || '');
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
      for (const key of keys) { const path = url(own(library, key)); if (path) return path; }
      const expression = ({ happy: 'gentle', angry: 'sharp' })[node.expression] || node.expression || 'normal';
      return '/story/assets/sprites/' + character + '-' + expression + '.webp?v=alpha2';
    }
    const requested = aliases[node.expression] || node.expression;
    return '/story/assets/sprites/' + character + '-' + (expressions.includes(requested) ? requested : 'normal') + '.webp?v=alpha2';
  }
  function visibleSprites(add) {
    if (!document.querySelectorAll) return;
    // Captures StoryStage's held poses for non-speakers without scanning story history.
    document.querySelectorAll('#sprites .actor').forEach(actor => {
      if (actor.hidden || (actor.classList && actor.classList.contains('hidden'))) return;
      const image = actor.querySelector('img');
      const path = image && image.getAttribute('src');
      // Only local story artwork, never arbitrary DOM URLs.
      if (typeof path === 'string' && /^\/story\/assets\/(sprites|poses)\//.test(path)) add(path);
    });
  }
  function makeRoom() {
    if (images.size < MAX_IMAGES) return true;
    for (const [key, entry] of images) {
      if (entry.state === 'ready') { images.delete(key); return true; }
    }
    return false;
  }
  function start(path) {
    const epoch = generation;
    let entry;
    try { entry = { image: new window.Image(), state: 'loading', epoch }; } catch (_) { failures++; return; }
    images.set(path, entry);
    active++;
    let settled = false;
    const current = () => !disposed && epoch === generation && images.get(path) === entry;
    function finish(ok) {
      if (settled || !current()) return;
      settled = true;
      entry.image.onload = null; entry.image.onerror = null;
      active--;
      if (ok) { entry.state = 'ready'; touch(path); }
      else { failures++; images.delete(path); }
      pump();
    }
    entry.image.onload = function () {
      if (!current() || entry.state !== 'loading') return;
      entry.state = 'decoding';
      // decode may reject OR throw synchronously. Both are observed, never unhandled.
      try {
        if (typeof entry.image.decode === 'function') Promise.resolve(entry.image.decode()).then(() => finish(true), () => finish(false));
        else finish(true);
      } catch (_) { finish(false); }
    };
    entry.image.onerror = () => finish(false);
    try { entry.image.src = path; } catch (_) { finish(false); }
  }
  function pump() {
    if (disposed || document.hidden) return;
    while (active < MAX_ACTIVE && queue.length && !document.hidden && !disposed) {
      const path = queue.shift();
      if (images.has(path)) { touch(path); continue; }
      if (!makeRoom()) { queue.unshift(path); break; }
      start(path);
    }
  }
  function warm(node, collection) {
    if (disposed || !node || typeof node !== 'object') return inspect();
    if (document.body?.dataset.quality === 'low') { clear(); return inspect(); }
    const assets = window.STORY_ASSETS || {};
    const nodes = nearby(node, collection);
    const desired = [];
    const seen = new Set();
    function add(value) {
      const path = url(value);
      if (!path || seen.has(path)) return;
      seen.add(path); desired.push(path);
    }
    let scene = lastScene;
    let choiceScene = null;
    nodes.forEach((entry, index) => {
      // At a choice each destination inherits the choice's scene, not its sibling's.
      scene = sceneFor(entry, assets, choiceScene || scene);
      if (index === 0) lastScene = scene;
      add(own(assets.backgrounds, scene));
      add(own(assets.cg, entry.cg));
      if (index === 0) visibleSprites(add);
      add(spriteFor(entry, assets));
      if (Array.isArray(entry.options)) choiceScene = scene;
    });
    considered = nodes.map(entry => entry.id === undefined ? null : String(entry.id));
    // Replace stale speculative work, but let <=2 already-started requests finish.
    queue = [];
    for (const path of desired) {
      if (images.has(path)) touch(path);
      else if (queue.length < MAX_QUEUE) queue.push(path);
    }
    pump();
    return inspect();
  }
  function clear() {
    generation++;
    queue = [];
    active = 0;
    considered = [];
    lastScene = null;
    failures = 0;
    for (const entry of images.values()) {
      entry.image.onload = null; entry.image.onerror = null;
      // Best-effort cancellation; browsers still own their HTTP/decode caches.
      if (entry.state !== 'ready') { try { entry.image.src = ''; } catch (_) { /* No restart. */ } }
      entry.image = null; // Pending decode closures cannot retain an old Image via entry.
    }
    images.clear();
  }
  function inspect() {
    return {
      active, queued: queue.length, retained: images.size, hidden: Boolean(document.hidden), disposed,
      generation, failures, nodes: considered.slice(), queue: queue.slice(),
      entries: Array.from(images, ([path, entry]) => ({ url: path, state: entry.state })),
      limits: { concurrent: MAX_ACTIVE, queue: MAX_QUEUE, images: MAX_IMAGES, lookahead: 4 },
      memoryScope: 'JS Image references only; browser network/decoded-memory caches are not bounded by this module.'
    };
  }
  document.addEventListener('visibilitychange', pump);
  window.addEventListener('pagehide', clear);
  window.addEventListener('unload', () => {
    disposed = true;
    clear();
    document.removeEventListener('visibilitychange', pump);
    window.removeEventListener('pagehide', clear);
  });
  window.StoryImageCache = Object.freeze({ warm, clear, inspect });
})();
