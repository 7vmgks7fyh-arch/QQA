/* 主界面「活起来」（2026-11-01）：入场错落、鼠标视差、圆环数值滚动、眉标 / 标题的小装饰。样式见 home-alive.css。
   立绘的呼吸、发梢摆动、头部微动和视线跟随在 workspace-rig.js；光尘 / 光斑 / 星芒在 workspace-lobby.js。
   只在 body.home-d 下生效；「动态 · 关」（body.wl-motion-off）或系统减少动态效果时什么都不做。 */
(() => {
'use strict';
const body = document.body;
if (!body.classList.contains('home-d')) return;
const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const moving = () => !reduced.matches && !body.classList.contains('wl-motion-off');
const onHome = () => !body.classList.contains('workspace-panel-open') && !document.hidden;

/* ── 小装饰：眉标前的 ◆ 单独包一层（好让它转）；标题第二行记下文字给扫光层用 ── */
const eyebrow = $('#view-lobby .wl-intro .wl-eyebrow');
if (eyebrow && !eyebrow.querySelector('.ha-diamond')) {
  const t = eyebrow.firstChild;
  if (t && t.nodeType === 3 && /^\s*◆/.test(t.nodeValue)) {
    t.nodeValue = t.nodeValue.replace(/^\s*◆\s*/, '');
    const d = document.createElement('span');
    d.className = 'ha-diamond';
    d.setAttribute('aria-hidden', 'true');
    d.textContent = '◆';
    eyebrow.prepend(d);
  }
}
const title = $('#view-lobby .wl-intro h1 span');
if (title) title.dataset.haText = title.textContent;

/* ── 入场：左侧文字自上而下、右栏卡片自右向左错落出现，圆环从 0 扫到当前值 ── */
function mark() {
  let i = 0;
  for (const el of $$('#view-lobby .wl-intro > *')) { el.dataset.haIn = 'rise'; el.style.setProperty('--ha-i', i++); }
  const composer = $('#view-lobby .companion-composer');
  if (composer) { composer.dataset.haIn = 'rise'; composer.style.setProperty('--ha-i', i + 1); }
  let j = 0;
  for (const el of $$('#hd-right > *')) {
    const parts = el.classList.contains('hd-tiles') ? $$('.hd-tile', el) : [el];
    for (const p of parts) { p.dataset.haIn = 'slide'; p.style.setProperty('--ha-i', j++); }
  }
}
const fmt = (v) => String(Number(v.toFixed(1)));
function countUp() {
  for (const el of $$('#home-emotion .home-metric strong')) {
    const target = Number(el.textContent);
    if (!Number.isFinite(target) || target === 0) continue;
    let start = 0, written = '';
    const step = (now) => {
      if (written && el.textContent !== written) return; // home-glass.js 刚写了新值，让给它
      start ||= now;
      const t = Math.min(1, (now - start) / 1000);
      written = fmt(target * (1 - Math.pow(1 - t, 3)));
      el.textContent = t < 1 ? written : fmt(target);
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
}
let enterTimer = 0, ringTimer = 0;
function enter() {
  if (!moving() || !onHome()) return;
  mark();
  clearTimeout(enterTimer); clearTimeout(ringTimer);
  body.classList.remove('ha-enter', 'ha-enter-ring');
  void body.offsetWidth; // 让动画从头播
  body.classList.add('ha-enter', 'ha-enter-ring');
  body.classList.remove('ha-pre');
  ringTimer = setTimeout(() => { body.classList.remove('ha-enter-ring'); countUp(); }, 650);
  enterTimer = setTimeout(() => body.classList.remove('ha-enter'), 1800);
}
// 启动遮罩还在时等它开始淡出（is-complete 后约 0.7 秒）再入场，免得动画全演在遮罩底下
const overlay = $('#loading-overlay');
if (overlay && overlay.isConnected && !overlay.classList.contains('is-complete')) {
  const mo = new MutationObserver(() => {
    if (!overlay.classList.contains('is-complete') && overlay.isConnected) return;
    mo.disconnect();
    // 遮罩淡出时底下的内容会透出来：先把要入场的块藏起来
    if (moving()) { mark(); body.classList.add('ha-pre'); setTimeout(() => body.classList.remove('ha-pre'), 4000); }
    setTimeout(enter, overlay.isConnected ? 600 : 0);
  });
  mo.observe(overlay, { attributes: true, attributeFilter: ['class'] });
  setTimeout(() => mo.disconnect(), 60000);
} else {
  enter();
}
document.addEventListener('workspace-tabchange', (e) => { if (e.detail === 'lobby') requestAnimationFrame(enter); });

/* ── 鼠标视差：背景最远、光束其次、立绘最近；约 30fps，停稳就不再跑 ── */
const layers = [['.workspace-bg', -8, -5], ['.workspace-rays', -16, -8], ['#workspace-character', -11, -4]]
  .map(([s, x, y]) => [$(s), x, y]).filter((l) => l[0]);
let tx = 0, ty = 0, cx = 0, cy = 0, raf = 0, lastT = 0;
function apply() {
  for (const [el, x, y] of layers) el.style.translate = `${(cx * x).toFixed(2)}px ${(cy * y).toFixed(2)}px`;
}
function step(t) {
  raf = 0;
  if (!moving() || !onHome()) { lastT = 0; return; }
  if (lastT && t - lastT < 30) { raf = requestAnimationFrame(step); return; }
  const dt = lastT ? Math.min((t - lastT) / 1000, .1) : .016;
  lastT = t;
  const k = 1 - Math.exp(-dt * 3.5);
  cx += (tx - cx) * k; cy += (ty - cy) * k;
  apply();
  if (Math.abs(tx - cx) > .002 || Math.abs(ty - cy) > .002) raf = requestAnimationFrame(step);
  else lastT = 0;
}
function kick() { if (!raf && moving() && onHome()) raf = requestAnimationFrame(step); }
addEventListener('pointermove', (e) => { tx = e.clientX / innerWidth * 2 - 1; ty = e.clientY / innerHeight * 2 - 1; kick(); }, { passive: true });
document.documentElement.addEventListener('pointerleave', () => { tx = 0; ty = 0; kick(); });
// 关掉动态时把视差归零
new MutationObserver(() => {
  if (moving()) return;
  cx = cy = tx = ty = 0;
  for (const [el] of layers) el.style.translate = '';
}).observe(body, { attributes: true, attributeFilter: ['class'] });

window.HomeAlive = {
  enter,
  inspect: () => ({ moving: moving(), entering: body.classList.contains('ha-enter'), parallax: [+cx.toFixed(3), +cy.toFixed(3)], rigLife: window.WorkspaceRig?.life?.() ?? null })
};
})();
