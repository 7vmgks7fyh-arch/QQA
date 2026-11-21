/* 深海舞台皮肤（2026-11-03）：样式见 home-abyss.css。只加图层 / 换角色小卡 / 挪「更多」弹层，
   原有元素的 id、事件、数据刷新一律不动。首页情绪卡片选项行里的「皮肤 · 深海 / 经典」可以随时切回 D 方案原样。 */
(() => {
'use strict';
const body = document.body;
if (!body.classList.contains('home-d')) return;
const $ = (s, root = document) => root.querySelector(s);
const SKIN = 'qqa-home-skin';
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
let on = true;
try { on = localStorage.getItem(SKIN) !== 'classic'; } catch {}

/* ── 舞台图层：色调（跟角色走）、静态水光、光束、气泡 ── */
const scene = $('#workspace-scene'), bg = $('.workspace-bg'), shade = $('.workspace-shade');
const layer = (cls, html = '') => { const el = document.createElement('div'); el.className = 'ab-layer ' + cls; el.setAttribute('aria-hidden', 'true'); el.innerHTML = html; return el; };
const tint = layer('ab-tint'), caustic = layer('ab-caustic'), beams = layer('ab-beams', '<i></i><i></i><i></i>'), bubbles = layer('ab-bubbles');
for (let i = 0; i < 14; i++) {
  const s = document.createElement('span'), size = 4 + Math.random() * 11;
  s.style.cssText = `left:${(28 + Math.random() * 50).toFixed(1)}%;width:${size.toFixed(1)}px;height:${size.toFixed(1)}px;--dur:${(10 + Math.random() * 12).toFixed(1)}s;--delay:${(-Math.random() * 22).toFixed(1)}s;--sway:${Math.round(Math.random() * 60 - 30)}px;--op:${(0.3 + Math.random() * 0.45).toFixed(2)}`;
  bubbles.append(s);
}
if (scene && bg) {
  bg.after(tint, caustic);
  (shade || caustic).after(beams, bubbles);
}
const syncScene = (key) => body.classList.toggle('ab-aqua', (key || (bg?.classList.contains('aquarium') ? 'aquarium' : '')) === 'aquarium');
document.addEventListener('workspace-scenechange', (e) => syncScene(e.detail?.scene));
syncScene();

/* ── 角色切换：头像换成闪光小卡 ── */
const picker = $('#workspace-character-select');
let holo = null;
function cards() {
  const H = window.HoloCard;
  if (!picker || !H) return;
  let added = false;
  picker.querySelectorAll('[data-character-id]').forEach((btn) => {
    if (btn.querySelector('.hc')) return;
    const id = btn.dataset.characterId;
    const card = document.createElement('span');
    card.className = 'hc';
    card.dataset.rig = id;
    card.setAttribute('style', H.figStyle(id));
    card.innerHTML = H.inner({ rig: id });
    btn.prepend(card);
    added = true;
  });
  syncOn();
  if (added) (holo ||= H.bind(picker, '.hc')).refresh();
}
// 选中态在按钮的 aria-pressed 上；HoloCard 看 .hc 自己的 on 来决定要不要轻摆
const syncOn = () => picker?.querySelectorAll('[data-character-id]').forEach((b) => b.querySelector('.hc')?.classList.toggle('on', on && b.getAttribute('aria-pressed') === 'true'));
if (picker) new MutationObserver((list) => {
  if (list.some((m) => m.type === 'childList')) cards(); else syncOn();
}).observe(picker, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-pressed'] });

/* ── 侧栏「更多」：hd-more 挪成弹层（#tabs 会把溢出裁掉，所以放到 body 下） ── */
const nav = $('#tabs'), foot = $('.hd-foot', nav || document), more = $('.hd-more');
const moreHome = more?.parentElement || null;
const moreBtn = document.createElement('button');
moreBtn.type = 'button';
moreBtn.className = 'ab-more-btn';
moreBtn.title = '更多：市场、人设广场、配对手机…';
moreBtn.setAttribute('aria-label', '更多');
moreBtn.setAttribute('aria-expanded', 'false');
const closeMore = () => { if (!more) return; more.hidden = true; moreBtn.setAttribute('aria-expanded', 'false'); };
moreBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  if (!more) return;
  more.hidden = !more.hidden;
  moreBtn.setAttribute('aria-expanded', String(!more.hidden));
  if (!more.hidden) more.querySelector('.nav-btn')?.focus();
});
document.addEventListener('pointerdown', (e) => { if (more && !more.hidden && !more.contains(e.target) && e.target !== moreBtn) closeMore(); });
more?.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeMore(); moreBtn.focus(); } });
more?.addEventListener('click', (e) => { if (e.target.closest('.nav-btn')) closeMore(); });
// 图标轨道里文字被藏了，给按钮补上悬停提示
nav?.querySelectorAll('.tab[data-tab], .hd-comm .nav-btn').forEach((b) => { if (!b.title) b.title = b.textContent.trim(); });

/* ── 音乐播放条并进对话框顶行；切回经典皮肤时放回右栏原位 ── */
const player = $('.music-player'), dockHost = $('#rainy-switch');
const playerHome = player?.parentElement || null;
let playerNext = player?.nextSibling || null;
function dock(inside) {
  if (!player || !dockHost || !playerHome) return;
  if (inside) {
    if (player.parentElement !== dockHost) { playerNext = player.nextSibling; dockHost.append(player); }
  } else if (player.parentElement !== playerHome) {
    playerHome.insertBefore(player, playerNext && playerNext.parentNode === playerHome ? playerNext : null);
  }
  player.classList.toggle('dock', inside);
}

/* ── 开关 ── */
const skinBtn = document.createElement('button');
skinBtn.type = 'button';
skinBtn.className = 'ab-skin-btn';
function apply(next) {
  on = next;
  body.classList.toggle('abyss', on);
  skinBtn.textContent = on ? '◐ 皮肤 · 深海' : '◐ 皮肤 · 经典';
  skinBtn.setAttribute('aria-pressed', String(on));
  if (more) {
    if (on) { more.classList.add('ab-pop'); more.hidden = true; body.append(more); if (foot && !moreBtn.isConnected) foot.append(moreBtn); }
    else { more.classList.remove('ab-pop'); more.hidden = false; moreHome?.append(more); moreBtn.remove(); }
  }
  dock(on);
  syncOn();
}
skinBtn.addEventListener('click', () => {
  apply(!on);
  try { localStorage.setItem(SKIN, on ? 'abyss' : 'classic'); } catch {}
});
const options = $('#home-options');
if (options) options.append(skinBtn);

// 第一次换上深海皮肤时，场景切到「深海回廊」（之后以用户自己选的为准）
function firstScene() {
  try {
    if (localStorage.getItem('qqa-abyss-scene-init')) return;
    localStorage.setItem('qqa-abyss-scene-init', '1');
  } catch { return; }
  const toggle = $('#workspace-scene-toggle');
  for (let i = 0; i < 3 && toggle && !bg?.classList.contains('aquarium'); i++) toggle.click();
}

apply(on);
cards();
if (on) firstScene();
// HoloCard 和角色按钮可能比这里晚就绪：补一次
if (!picker?.querySelector('.hc')) setTimeout(cards, 600);
reduce.addEventListener?.('change', syncOn);

window.HomeAbyss = { get on() { return on; }, set: (v) => { apply(!!v); try { localStorage.setItem(SKIN, on ? 'abyss' : 'classic'); } catch {} } };
})();
