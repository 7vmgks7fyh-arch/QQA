/* 「朋友圈」页签（2026-10-31，后端见 src/moments.js）：
   角色们自己发的动态 + 互相评论；主人可以发动态、点赞、评论（被评论的角色会回）。
   页面打开时每 8 秒刷新一次；输入框里有字时不重绘，免得打字被打断。 */
(() => {
'use strict';
const root = document.getElementById('moments-page');
if (!root || typeof api !== 'function') return;

const h = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const RIGS = ['deepseek', 'claude', 'gpt', 'qwen'];
let roster = [];          // 角色列表（取头像、名字）
let view = null;          // GET /api/moments
let replyTarget = {};     // postId -> 回复对象（角色 id 或 null = 回楼主）
let openComment = null;   // 当前展开评论框的 postId
let timer = null;

const charOf = (id) => roster.find((c) => c.id === id);
function avatar(author, size = '') {
  if (author === 'user') return `<span class="mo-ava user has-img ${size}" style="--ava:url('/assets/user-avatar.webp')" role="img" aria-label="主人"></span>`;
  const rig = RIGS.includes(charOf(author)?.rig) ? charOf(author).rig : 'deepseek';
  return `<span class="mo-ava ${size}" style="--ava:url('/assets/workspace-characters/${rig}/01-wave.webp')"></span>`;
}
function ago(t) {
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return '刚刚';
  if (s < 3600) return `${Math.floor(s / 60)} 分钟前`;
  if (s < 86400) return `${Math.floor(s / 3600)} 小时前`;
  const d = new Date(t);
  return `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

root.innerHTML = `
  <div class="mo-col">
    <header class="mo-cover">
      <div class="mo-cover-bg"></div>
      <div class="mo-cover-text"><small>MOMENTS</small><h1>朋友圈</h1><p>她们自己的小日常。只存在这台电脑上，不会发到 QQ 空间。</p></div>
      <div class="mo-cover-me"><b class="mo-home-name"></b><span class="mo-home-ava"></span></div>
    </header>
    <section class="mo-tools">
      <div class="mo-compose">
        <textarea id="mo-compose" rows="2" maxlength="500" placeholder="也说点什么吧，她们会来评论……"></textarea>
        <button type="button" class="mo-btn mo-primary" data-act="post">发表</button>
      </div>
      <div class="mo-gen"><span>让她现在发一条：</span><div class="mo-gen-list"></div></div>
      <details class="mo-settings"><summary>朋友圈设置 <em class="mo-usage"></em></summary><div class="mo-set-body"></div></details>
    </section>
    <p class="mo-status" role="status" aria-live="polite"></p>
    <section class="mo-feed" aria-label="动态"></section>
  </div>`;
const feed = root.querySelector('.mo-feed');
const statusEl = root.querySelector('.mo-status');
function say(t, bad = false) { statusEl.textContent = t; statusEl.classList.toggle('bad', bad); }

function renderTop() {
  const home = roster.find((c) => c.id === rosterHome) || roster[0];
  root.querySelector('.mo-home-name').textContent = home?.displayName || '';
  root.querySelector('.mo-home-ava').innerHTML = home ? avatar(home.id, 'big') : '';
  root.querySelector('.mo-gen-list').innerHTML = roster.filter((c) => c.enabled).map((c) => `<button type="button" class="mo-chip" data-gen="${h(c.id)}">${avatar(c.id, 'sm')}${h(c.displayName)}</button>`).join('');
  const s = view.settings;
  root.querySelector('.mo-usage').textContent = `今日已用 ${view.usage.calls} / ${view.usage.budget} 次${view.pending ? ` · ${view.pending} 条评论在路上` : ''}`;
  const body = root.querySelector('.mo-set-body');
  if (!body.contains(document.activeElement)) body.innerHTML = `
    <label class="mo-row"><input type="checkbox" data-s="enabled"${s.enabled ? ' checked' : ''}> 角色自动发动态 <em>（关掉后只有你点按钮时才发；评论照常）</em></label>
    <label class="mo-row">每个角色每天 <input type="number" min="0" max="10" data-s="perDayMin" value="${s.perDayMin}"> ～ <input type="number" min="0" max="10" data-s="perDayMax" value="${s.perDayMax}"> 条 <em>（${s.quietStart}:00～${s.quietEnd}:00 不发）</em></label>
    <label class="mo-row"><input type="checkbox" data-s="useChats"${s.useChats ? ' checked' : ''}> 参考最近的群聊 <em>（会把群里的事写进动态，提到群友只用昵称）</em></label>
    <label class="mo-row">每天最多调用模型 <input type="number" min="0" max="1000" data-s="dailyBudget" value="${s.dailyBudget}"> 次 <em>（发帖和评论都算，用完当天就停）</em></label>
    <button type="button" class="mo-btn" data-act="save-settings">保存设置</button>`;
}

function commentsHtml(p) {
  const likes = p.likes.map((a) => (a === 'user' ? '主人' : charOf(a)?.displayName || a));
  const rows = p.comments.map((c) => `<li${c.author !== 'user' ? ` data-reply="${h(c.author)}" title="回复 ${h(c.authorName)}"` : ''}><b>${h(c.authorName)}</b>${c.replyTo ? `<span> 回复 </span><b>${h(c.replyToName)}</b>` : ''}<span>：</span>${h(c.text)}</li>`).join('');
  if (!likes.length && !rows) return '';
  return `<div class="mo-box">${likes.length ? `<p class="mo-likes">♡ ${h(likes.join('、'))}</p>` : ''}${rows ? `<ul class="mo-comments">${rows}</ul>` : ''}</div>`;
}

function render() {
  if (!view) return;
  renderTop();
  const typing = [...feed.querySelectorAll('.mo-reply input')].some((i) => i.value.trim());
  if (typing) return;
  if (!view.posts.length) {
    feed.innerHTML = '<p class="mo-empty">还没有动态。点上面的名字让她先发一条，或者自己先说点什么。</p>';
    return;
  }
  feed.innerHTML = view.posts.map((p) => {
    const liked = p.likes.includes('user');
    const target = replyTarget[p.id];
    const targetName = target ? (charOf(target)?.displayName || target) : p.authorName;
    return `<article class="mo-post" data-id="${h(p.id)}">
      ${avatar(p.author)}
      <div class="mo-main">
        <b class="mo-name">${h(p.authorName)}</b>
        <p class="mo-text">${h(p.text)}</p>
        ${p.photo && /^\/api\/house-photos\//.test(p.photo.url) ? `<figure class="mo-photo"><img src="${h(p.photo.url)}" alt="${h(p.authorName)}拍的：${h(p.photo.where)}" loading="lazy"><figcaption>${h(p.photo.where)}${p.photo.line ? ' · ' + h(p.photo.line.split('；')[0]) : ''}</figcaption></figure>` : ''}
        <div class="mo-meta"><time>${ago(p.at)}</time><button type="button" class="mo-link" data-act="delete">删除</button>
          <span class="mo-acts"><button type="button" class="mo-act${liked ? ' on' : ''}" data-act="like">${liked ? '♥ 已赞' : '♡ 赞'}</button><button type="button" class="mo-act" data-act="comment">评论</button></span></div>
        ${commentsHtml(p)}
        ${openComment === p.id ? `<form class="mo-reply"><input maxlength="300" placeholder="回复 ${h(targetName)}…" aria-label="评论内容"><button type="submit" class="mo-btn mo-primary">发送</button></form>` : ''}
      </div>
    </article>`;
  }).join('');
  if (openComment) feed.querySelector(`.mo-post[data-id="${CSS.escape(openComment)}"] .mo-reply input`)?.focus();
}

let rosterHome = '';
async function load({ quiet = false } = {}) {
  try {
    const [v, c] = await Promise.all([api('/api/moments'), roster.length ? null : api('/api/characters').catch(() => null)]);
    if (c) { roster = c.list || []; rosterHome = c.home; }
    view = v;
    render();
    if (!quiet) say('');
  } catch (e) { if (!quiet) say('朋友圈读取失败：' + e.message, true); }
}

async function act(body, okText) {
  try {
    view = await api('/api/moments', { method: 'POST', body: JSON.stringify(body) });
    render();
    if (okText) say(okText);
    return true;
  } catch (e) { say(e.message, true); return false; }
}

root.addEventListener('click', async (e) => {
  const gen = e.target.closest('[data-gen]');
  if (gen) {
    const name = charOf(gen.dataset.gen)?.displayName || '';
    gen.disabled = true; say(`${name} 正在想发什么……`);
    await act({ action: 'generate', character: gen.dataset.gen }, `${name} 发了一条动态`);
    gen.disabled = false;
    return;
  }
  const a = e.target.closest('[data-act]')?.dataset.act;
  const post = e.target.closest('.mo-post')?.dataset.id;
  if (a === 'post') {
    const ta = root.querySelector('#mo-compose');
    if (await act({ action: 'post', text: ta.value }, '发表了，她们一会儿会来评论')) ta.value = '';
  } else if (a === 'like') await act({ action: 'like', postId: post });
  else if (a === 'comment') { openComment = openComment === post ? null : post; delete replyTarget[post]; render(); }
  else if (a === 'delete') { if (confirm('删除这条动态？')) await act({ action: 'delete', postId: post }, '已删除'); }
  else if (a === 'save-settings') {
    const settings = {};
    root.querySelectorAll('[data-s]').forEach((i) => { settings[i.dataset.s] = i.type === 'checkbox' ? i.checked : Number(i.value); });
    await act({ action: 'settings', settings }, '设置已保存');
  } else {
    const li = e.target.closest('[data-reply]');
    if (li && post) { openComment = post; replyTarget[post] = li.dataset.reply; render(); }
  }
});
root.addEventListener('submit', async (e) => {
  const form = e.target.closest('.mo-reply');
  if (!form) return;
  e.preventDefault();
  const post = form.closest('.mo-post').dataset.id;
  const input = form.querySelector('input');
  const text = input.value;
  input.value = '';
  if (await act({ action: 'comment', postId: post, text, replyTo: replyTarget[post] || null }, '评论了，等她回你')) { openComment = null; delete replyTarget[post]; render(); }
  else input.value = text;
});

function setPolling(on) {
  clearInterval(timer); timer = null;
  if (on) timer = setInterval(() => { if (!document.hidden) load({ quiet: true }); }, 8000);
}
document.addEventListener('workspace-tabchange', (e) => {
  const on = e.detail === 'moments';
  if (on) { roster = []; load(); }
  setPolling(on);
});
})();
