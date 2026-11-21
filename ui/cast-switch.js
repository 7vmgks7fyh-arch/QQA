/* 角色切换条（2026-10-31）：情绪 / 日程表 / 小屋 / 记忆 / 识海 顶部一排头像，选谁就看谁的。
   · 小鲸鱼：原来的页面原样显示（她用的是完整的 emotion-life / 记忆 / 识海系统）
   · Claude / GPT / 千问：
       日程表、小屋、识海 → iframe 换成 ?char=<id>（见 cast-pick.js）
       情绪、记忆 → 原内容先藏起来，换成她自己的情绪面板 / 记忆列表（GET /api/cast?id=，后端 src/cast-life.js）
   选中的角色在这几个页签之间共用，并记在本机。 */
(() => {
'use strict';
if (typeof api !== 'function') return;
const DEFAULT = 'xiaojingyu';
const RIGS = ['deepseek', 'claude', 'gpt', 'qwen'];
const FRAMES = { schedule: ['schedule-frame', '/schedule.html'], house: ['house-frame', '/house.html'], shihai: ['shihai-frame', '/shihai.html'] };
const PANELS = ['emotion', 'memory'];
const TABS = [...Object.keys(FRAMES), ...PANELS];
const h = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const face = (rig, cls = '') => `<span class="cs-ava ${cls}" style="--ava:url('/assets/workspace-characters/${RIGS.includes(rig) ? rig : 'deepseek'}/01-wave.webp')"></span>`;

let roster = [];
let current = (() => { try { return localStorage.getItem('cast-view') || DEFAULT; } catch { return DEFAULT; } })();
let timer = null;
const who = () => roster.find((c) => c.id === current) || roster[0];

function bar(tab) {
  const view = document.getElementById('view-' + tab);
  if (!view) return null;
  let el = view.querySelector(':scope > .cs-bar');
  if (!el) {
    el = document.createElement('nav');
    el.className = 'cs-bar';
    el.setAttribute('aria-label', '选择角色');
    view.prepend(el);
    view.classList.add('cs-on');
    el.addEventListener('click', (e) => {
      const id = e.target.closest('[data-cast]')?.dataset.cast;
      if (id && id !== current) pick(id);
      else if (id) focusHer(tab);   // 再点一下已经选中的头像：重新找她
    });
  }
  return el;
}

function paintBars() {
  for (const tab of TABS) {
    const el = bar(tab);
    if (!el) continue;
    const label = { emotion: '的情绪', schedule: '的一天', house: '的家', memory: '的记忆', shihai: '的识海' }[tab];
    el.innerHTML = `<span class="cs-label">看谁${label}</span>` + roster.map((c) => `<button type="button" class="cs-chip${c.id === current ? ' on' : ''}" data-cast="${h(c.id)}" aria-pressed="${c.id === current}">${face(c.rig)}<b>${h(c.displayName)}</b></button>`).join('');
  }
}

/* ── 日程 / 小屋 / 识海：每位角色一个 iframe，加载过的留着，切换时淡入淡出 ──
   以前是改同一个 iframe 的 src：一换人整页白一下、重新加载、重新画，很卡。
   现在：第一次看谁就给谁开一个 iframe，加载好、画完第一帧再淡进来，旧的淡出后藏起来（display:none，动画自动停）；
   再切回来就是现成的，直接淡入。当前页签看完一会儿后，顺手把其他几位的也在后台预载好。 */
const pools = {};   // tab → { 角色 id → iframe }
const seq = {};     // tab → 切换序号（连点几下只认最后一次）
let zTop = 1;       // 最新显示的 iframe 叠在最上面
// rig 一起带上：她的数据文件万一还没生成，页面也知道该画谁（见 cast-pick.js 的占位）
const frameUrl = (tab, id) => FRAMES[tab][1] + (id === DEFAULT ? '' : `?char=${encodeURIComponent(id)}&rig=${encodeURIComponent(roster.find((c) => c.id === id)?.rig || '')}`);
function stageOf(tab) {
  const view = document.getElementById('view-' + tab);
  if (!view) return null;
  let st = view.querySelector(':scope > .cs-stage');
  if (!st) {
    const f0 = document.getElementById(FRAMES[tab][0]);
    if (!f0) return null;
    st = document.createElement('div');
    st.className = 'cs-stage';
    f0.before(st);
    st.append(f0);
    f0.classList.add('cs-frame', 'on', 'show');
    f0.dataset.ready = '1';
    pools[tab] = { [DEFAULT]: f0 };
  }
  return st;
}
function makeFrame(tab, id, st) {
  const tpl = document.getElementById(FRAMES[tab][0]);
  const f = document.createElement('iframe');
  f.className = 'cs-frame';
  f.title = tpl?.title || '';
  if (tpl?.getAttribute('allow')) f.setAttribute('allow', tpl.getAttribute('allow'));
  f.style.visibility = 'hidden';   // 先在看不见的地方加载、量好尺寸
  f.addEventListener('load', () => { setTimeout(() => { f.dataset.ready = '1'; f.dispatchEvent(new Event('cs-ready')); }, 380); }, { once: true });
  f.src = frameUrl(tab, id);
  pools[tab][id] = f;
  st.append(f);
  return f;
}
function park(f) {   // 藏起来：不占画面、不跑动画
  f.classList.remove('on', 'show');
  f.style.visibility = '';
  f.style.display = 'none';
}
function showFrame(tab, id) {
  const st = stageOf(tab);
  if (!st) return;
  const pool = pools[tab];
  // 正在显示的 = 亮着的里面叠得最高的那张
  const cur = [...st.querySelectorAll('.cs-frame.on')].sort((a, b) => (+b.style.zIndex || 0) - (+a.style.zIndex || 0))[0];
  const f = pool[id] || makeFrame(tab, id, st);
  if (f === cur) { if (tab === activeTab()) focusHer(tab); return; }
  const tk = seq[tab] = (seq[tab] || 0) + 1;
  const reveal = () => {
    if (tk !== seq[tab]) return;
    loadingChip(tab, null);
    // 新的盖在最上面淡入；旧的一直保持不透明垫在底下，等新的完全显示出来才藏 —— 中间不会露出空白
    f.classList.remove('show');
    f.style.display = ''; f.style.visibility = '';
    f.style.zIndex = String((zTop = (zTop || 1) + 1));
    f.classList.add('on');
    setTimeout(() => f.classList.add('show'), 60);   // 不用 rAF：窗口在后台时 rAF 会停，页面就一直是透明的
    // 淡入结束后，把除了它以外还亮着的都藏掉（连点好几下时，中间那几张也一起收走）
    let done = false;
    const finish = () => {
      if (done || tk !== seq[tab]) return;
      done = true;
      st.querySelectorAll('.cs-frame.on').forEach((x) => { if (x !== f) park(x); });
    };
    f.addEventListener('transitionend', finish, { once: true });
    setTimeout(finish, 800);
    focusHer(tab, f);
  };
  if (f.dataset.ready) reveal();
  else { f.style.display = ''; loadingChip(tab, id); f.addEventListener('cs-ready', reveal, { once: true }); }
}
// 小屋：切到她 / 点她头像时，镜头跳到她在的地方并跟着她（house.js 的 __houseFocus）
function focusHer(tab, f) {
  if (tab !== 'house') return;
  f = f || [...(stageOf(tab)?.querySelectorAll('.cs-frame.on') || [])].sort((a, b) => (+b.style.zIndex || 0) - (+a.style.zIndex || 0))[0];
  try { f?.contentWindow?.__houseFocus?.({ keepWorld: true }); } catch { /* 页面还没好 */ }
}
function loadingChip(tab, id) {
  const bar = document.getElementById('view-' + tab)?.querySelector(':scope > .cs-bar');
  bar?.querySelectorAll('.cs-chip').forEach((c) => c.classList.toggle('loading', c.dataset.cast === id));
}
// 后台预载：当前页签停留 2.5 秒后，一个一个把其他角色的页面也加载好（加载完就藏起来）
let warmTimer = null;
function warm(tab) {
  clearTimeout(warmTimer);
  warmTimer = setTimeout(function next() {
    const st = stageOf(tab);
    if (!st || activeTab() !== tab) return;
    const todo = roster.map((c) => c.id).find((id) => !pools[tab][id]);
    if (!todo) return;
    const f = makeFrame(tab, todo, st);
    f.addEventListener('cs-ready', () => { if (!f.classList.contains('on')) park(f); warmTimer = setTimeout(next, 800); }, { once: true });
  }, 2500);
}
function applyFrames() {
  const tab = activeTab();
  if (FRAMES[tab]) showFrame(tab, current);
}

/* ── 情绪 / 记忆：她自己的面板 ── */
function panel(tab) {
  const view = document.getElementById('view-' + tab);
  if (!view) return null;
  let el = view.querySelector(':scope > .cs-panel');
  if (!el) {
    el = document.createElement('section');
    el.className = 'cs-panel cs-' + tab;
    view.append(el);
    el.addEventListener('click', onPanelClick);
    el.addEventListener('submit', onPanelSubmit);
  }
  return el;
}
function showOriginal(tab, on) {
  const view = document.getElementById('view-' + tab);
  if (!view) return;
  view.classList.toggle('cs-cast', !on);
  const p = view.querySelector(':scope > .cs-panel');
  if (p) p.hidden = on;
}

const ORDER = [['开心', '情绪', '#7fd6a0'], ['安心', '情绪', '#7fd0c8'], ['精力', '身心', '#8fb8ff'], ['依恋', '情绪', '#f29ac0'], ['难过', '情绪', '#a8b4c4'], ['疲惫', '身心', '#ffc27a']];
function ring(v, color) {
  const r = 26, c = 2 * Math.PI * r, off = c * (1 - Math.max(0, Math.min(100, v)) / 100);
  return `<svg viewBox="0 0 64 64" class="cs-ring" aria-hidden="true"><circle cx="32" cy="32" r="${r}" class="bg"/><circle cx="32" cy="32" r="${r}" class="fg" style="stroke:${color};stroke-dasharray:${c.toFixed(1)};stroke-dashoffset:${off.toFixed(1)}"/></svg><b>${Math.round(v * 10) / 10}</b>`;
}
function ago(t) {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return '刚刚';
  if (s < 3600) return Math.floor(s / 60) + ' 分钟前';
  if (s < 86400) return Math.floor(s / 3600) + ' 小时前';
  const d = new Date(t); return `${d.getMonth() + 1}月${d.getDate()}日`;
}

async function renderEmotion() {
  const el = panel('emotion');
  const c = who();
  try {
    const d = await api('/api/cast?id=' + encodeURIComponent(current));
    const e = d.emotion;
    el.innerHTML = `
      <header class="cs-head"><small>COMPANION / ${h(c.displayName.toUpperCase())}</small><h1>${h(c.displayName)}的情绪</h1><p>她自己的心情，和小鲸鱼的分开记。群聊、私聊、游戏、QQ 里她说的和听到的都会影响它。</p></header>
      <section class="cs-mood" data-rig="${h(c.rig)}">${face(c.rig, 'xl')}<div><small>TODAY'S MOOD</small><b>${h(e.mood)}</b><span>${h(e.sub)}</span></div></section>
      <div class="cs-live"><i></i>实时状态 <em>每个人有自己的性格基线，时间久了会慢慢回到基线</em></div>
      <section class="cs-grid">${ORDER.map(([k, tag, color]) => {
        const v = e.values[k] ?? 0, b = e.base[k] ?? 0;
        return `<article class="cs-stat"><div class="cs-ring-wrap">${ring(v, color)}</div><div class="cs-stat-main"><p><b>${k}</b><em>${tag}</em></p><span class="cs-bar-track"><i style="width:${v}%;background:${color}"></i><u style="left:${b}%" title="她的基线 ${b}"></u></span><small>基线 ${b}</small></div></article>`;
      }).join('')}</section>
      <section class="cs-hist"><h3>情绪变化，轻轻看见</h3>${e.history.length ? `<ul>${e.history.map((x) => `<li><time>${ago(x.at)}</time><span>${h(x.why)}</span><em>${Object.entries(x.delta).map(([k, d]) => `${k} ${d > 0 ? '+' : ''}${d}`).join(' · ')}</em></li>`).join('')}</ul>` : '<p class="cs-empty">还没有起伏。去「消息」里和她聊几句吧。</p>'}</section>`;
  } catch (err) { el.innerHTML = `<p class="cs-empty">读取失败：${h(err.message)}</p>`; }
}

async function renderMemory() {
  const el = panel('memory');
  const c = who();
  try {
    const d = await api('/api/cast?id=' + encodeURIComponent(current));
    const m = d.memory;
    const typing = el.querySelector('.cs-mem-add input')?.value;
    el.innerHTML = `
      <header class="cs-head"><small>MEMORY / ${h(c.displayName.toUpperCase())}</small><h1>${h(c.displayName)}的记忆</h1><p>她自己记住的事，只有她知道。聊天攒够几句，她会用自己的模型整理一次；这些也会出现在她的「识海」里。</p></header>
      <form class="cs-mem-add"><input name="title" maxlength="16" placeholder="小标题，比如：主人怕冷" aria-label="小标题"><input name="text" maxlength="120" placeholder="想让她记住什么…" aria-label="记忆内容"><button type="submit" class="cs-btn primary">让她记住</button></form>
      <p class="cs-meta">共 ${m.items.length} 条${m.pending ? ` · 还有 ${m.pending} 句对话等她整理` : ''}</p>
      ${m.items.length ? `<section class="cs-mems">${m.items.map((x) => `<article class="cs-mem"><header><b>${h(x.title)}</b><em class="mood">${h(x.mood)}</em><button type="button" class="cs-x" data-del="${h(x.id)}" title="忘掉这条" aria-label="删除">✕</button></header><p>${h(x.text)}</p><footer><span>${h(x.where)}</span><time>${ago(x.at)}</time></footer></article>`).join('')}</section>`
        : `<div class="cs-empty big">${face(c.rig, 'xl')}<p>她还什么都没记住。<br>在「消息」里和她聊聊，或者在上面直接告诉她一件事。</p></div>`}`;
    if (typing) el.querySelector('.cs-mem-add input').value = typing;
  } catch (err) { el.innerHTML = `<p class="cs-empty">读取失败：${h(err.message)}</p>`; }
}

async function onPanelClick(e) {
  const del = e.target.closest('[data-del]')?.dataset.del;
  if (del && confirm('让她忘掉这条记忆？')) {
    await api('/api/cast', { method: 'POST', body: JSON.stringify({ id: current, action: 'del-memory', memId: del }) }).catch((err) => alert(err.message));
    renderMemory();
  }
}
async function onPanelSubmit(e) {
  if (!e.target.closest('.cs-mem-add')) return;
  e.preventDefault();
  const f = e.target;
  try {
    await api('/api/cast', { method: 'POST', body: JSON.stringify({ id: current, action: 'add-memory', title: f.title.value, text: f.text.value }) });
    f.reset();
    renderMemory();
  } catch (err) { alert(err.message); }
}

function activeTab() { return TABS.find((t) => document.getElementById('view-' + t)?.classList.contains('active')) || ''; }
function refreshActive() {
  const tab = activeTab();
  clearInterval(timer); timer = null;
  // 日程 / 小屋 / 识海：切到这个页签时才换成选中的那位（页面自己每分钟刷新数据，不用整页重载）
  if (FRAMES[tab]) { showFrame(tab, current); warm(tab); }
  if (!PANELS.includes(tab)) return;
  const cast = current !== DEFAULT;
  showOriginal(tab, !cast);
  if (!cast) return;
  (tab === 'emotion' ? renderEmotion : renderMemory)();
  timer = setInterval(() => { if (!document.hidden) (activeTab() === 'emotion' ? renderEmotion : renderMemory)(); }, 20000);
}

function pick(id) {
  current = id;
  try { localStorage.setItem('cast-view', id); } catch { /* 隐私模式 */ }
  paintBars();
  for (const t of PANELS) {
    showOriginal(t, current === DEFAULT);
    // 情绪 / 记忆面板换人时轻轻淡入，不是一下子跳过去
    const v = document.getElementById('view-' + t);
    if (v) { v.classList.remove('cs-swap'); void v.offsetWidth; v.classList.add('cs-swap'); }
  }
  refreshActive();
}

async function init() {
  try {
    const d = await api('/api/characters');
    roster = d.list.filter((c) => c.enabled);
    if (!roster.some((c) => c.id === current)) current = DEFAULT;
    paintBars();
    for (const t of PANELS) showOriginal(t, current === DEFAULT);
    refreshActive();
  } catch { setTimeout(init, 4000); }
}
document.addEventListener('workspace-tabchange', (e) => { if (TABS.includes(e.detail)) { if (!roster.length) init(); else refreshActive(); } else { clearInterval(timer); timer = null; } });
init();
})();
