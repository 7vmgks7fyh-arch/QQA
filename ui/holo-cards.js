/* 闪光卡（2026-11-03）：层次视差 + 镭射 + 闪粉 + 人物破框。样式见 holo-cards.css。
   · HoloCard.inner({ rig, no, top, plaque }) 生成卡片内部结构（全是 span，可以放进 <button>）。
   · HoloCard.bind(container, selector) 给容器里的卡片接上指针倾斜；重新渲染后调用返回值的 refresh()。
   · 每帧只写 CSS 变量：--nx/--ny 倾斜与视差，--px/--py 镭射相位，--hyp 离中心距离，--lift 悬停。 */
(() => {
'use strict';

const POSE = { deepseek: '01-wave', claude: '41-hold-book', gpt: '39-peace-sign', qwen: '43-tea-cup' };
const WORD = { deepseek: 'Little Whale', claude: 'The Scholar', gpt: 'White Dragon', qwen: 'Blue Porcelain' };
const rigOf = (rig) => (POSE[rig] ? rig : 'deepseek');
const poseUrl = (rig) => `/assets/workspace-characters/${rigOf(rig)}/${POSE[rigOf(rig)]}.webp`;
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');

/* 去绿边：立绘抠图残留的绿色发丝，一次性把 G 压到不超过 max(R,B)，结果按原地址缓存成 blob:；失败就用原图 */
const clean = new Map();   // 原地址 → blob 地址（已完成）
const pending = new Map(); // 原地址 → Promise
function despill(src) {
  if (clean.has(src)) return Promise.resolve(clean.get(src));
  if (pending.has(src)) return pending.get(src);
  const job = new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      try {
        const cv = document.createElement('canvas');
        cv.width = img.naturalWidth; cv.height = img.naturalHeight;
        const ctx = cv.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0);
        const px = ctx.getImageData(0, 0, cv.width, cv.height), d = px.data;
        for (let i = 0; i < d.length; i += 4) {
          const cap = d[i] > d[i + 2] ? d[i] : d[i + 2];
          if (d[i + 1] > cap) d[i + 1] = cap;
        }
        ctx.putImageData(px, 0, 0);
        // 先解码好再换上，否则换 src 的那一下人物会空一两秒
        cv.toBlob((b) => {
          const url = b ? URL.createObjectURL(b) : src;
          const probe = new Image();
          probe.src = url;
          const done = () => { clean.set(src, url); resolve(url); };
          probe.decode().then(done, done);
        }, 'image/webp', 0.92);
      } catch { clean.set(src, src); resolve(src); }
    };
    img.onerror = () => { clean.set(src, src); resolve(src); };
    img.src = src;
  });
  pending.set(src, job);
  return job;
}

function inner({ rig, no = '', top = '', plaque = '' }) {
  const src = poseUrl(rig);
  return `<span class="hc-tilt">
      <span class="hc-shadow"></span>
      <span class="hc-plate"><span class="hc-bg"><span class="hc-word">${WORD[rigOf(rig)]}</span></span><span class="hc-holo"></span><span class="hc-glitter"></span></span>
      <span class="hc-frame"><i class="hc-corner tl"></i><i class="hc-corner tr"></i><i class="hc-corner bl"></i><i class="hc-corner br"></i></span>
      <span class="hc-figure"><span class="hc-fig"><img src="${clean.get(src) || src}" data-hc-src="${src}" alt="" draggable="false" decoding="async"><span class="hc-fig-foil"></span></span></span>
      <span class="hc-ink"><span class="hc-top">${no ? `<span class="hc-no">No.${no}</span>` : ''}${top}</span><span class="hc-plaque">${plaque}</span></span>
      <span class="hc-glare"></span>
    </span>`;
}
const figStyle = (rig) => `--fig:url('${poseUrl(rig)}')`;

function bind(container, selector) {
  const states = new Map(); // 卡片元素 → 动画状态
  let hoverEl = null, running = false, t0 = performance.now();

  const visible = () => !document.hidden && container.offsetParent !== null;
  const st = (el) => {
    let s = states.get(el);
    if (!s) { s = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5, lift: 0, hover: false, phase: states.size * 1.7 }; states.set(el, s); }
    return s;
  };

  function aim(el, e) {
    const r = el.getBoundingClientRect(), s = st(el);
    s.hover = true;
    s.tx = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    s.ty = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
  }
  function release(el) { const s = el && states.get(el); if (s) s.hover = false; }

  container.addEventListener('pointermove', (e) => {
    const el = e.target.closest(selector);
    if (el !== hoverEl) { release(hoverEl); hoverEl = el; }
    if (el) { aim(el, e); start(); }
  });
  container.addEventListener('pointerleave', () => { release(hoverEl); hoverEl = null; start(); });
  container.addEventListener('focusin', (e) => { const el = e.target.closest(selector); if (el) { const s = st(el); s.hover = true; s.tx = 0.68; s.ty = 0.32; start(); } });
  container.addEventListener('focusout', (e) => { release(e.target.closest(selector)); start(); });

  function frame(now) {
    if (!visible()) { running = false; return; }
    const sec = (now - t0) / 1000;
    let busy = false;
    for (const [el, s] of states) {
      if (!el.isConnected) { states.delete(el); continue; }
      // 选中的卡片没被指着时轻轻自己摆，其余回正
      const idle = !s.hover && el.classList.contains('on') && !reduce.matches;
      if (!s.hover) {
        s.tx = idle ? 0.5 + Math.sin(sec * 0.55 + s.phase) * 0.3 : 0.5;
        s.ty = idle ? 0.5 + Math.cos(sec * 0.42 + s.phase * 1.3) * 0.22 : 0.5;
      }
      const k = s.hover ? 0.16 : 0.06;
      s.x += (s.tx - s.x) * k;
      s.y += (s.ty - s.y) * k;
      s.lift += ((s.hover ? 1 : 0) - s.lift) * 0.12;
      const moving = Math.abs(s.tx - s.x) + Math.abs(s.ty - s.y) + Math.abs((s.hover ? 1 : 0) - s.lift) > 0.002;
      if (!moving && !s.hover && !idle) { s.x = s.tx; s.y = s.ty; s.lift = 0; }
      busy = busy || moving || s.hover || idle;
      const nx = (s.x - 0.5) * 2, ny = (s.y - 0.5) * 2, css = el.style;
      css.setProperty('--nx', nx.toFixed(4));
      css.setProperty('--ny', ny.toFixed(4));
      css.setProperty('--px', (s.x * 100).toFixed(2) + '%');
      css.setProperty('--py', (s.y * 100).toFixed(2) + '%');
      css.setProperty('--hyp', Math.min(1, Math.hypot(nx, ny)).toFixed(4));
      css.setProperty('--lift', s.lift.toFixed(4));
    }
    if (busy) requestAnimationFrame(frame); else running = false;
  }
  function start() { if (!running && visible()) { running = true; requestAnimationFrame(frame); } }

  function refresh() {
    hoverEl = null;
    // 重新渲染后元素都是新的：按顺序把旧状态的相位接过去，避免摆动跳一下
    const old = [...states.values()];
    states.clear();
    container.querySelectorAll(selector).forEach((el, i) => {
      const s = st(el);
      if (old[i]) Object.assign(s, old[i], { hover: false });
    });
    container.querySelectorAll('img[data-hc-src]').forEach((img) => {
      const src = img.dataset.hcSrc;
      if (clean.has(src)) { if (img.getAttribute('src') !== clean.get(src)) img.src = clean.get(src); return; }
      despill(src).then((url) => { if (img.isConnected && url !== src) img.src = url; });
    });
    start();
  }

  document.addEventListener('visibilitychange', start);
  document.addEventListener('workspace-tabchange', () => setTimeout(start, 0));
  refresh();
  return { refresh };
}

window.HoloCard = { inner, bind, figStyle, poseUrl };
})();
