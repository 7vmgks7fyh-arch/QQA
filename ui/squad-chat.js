/* 「消息」页签（2026-10-31，后端见 src/squad.js）：
   左边会话列表（「智械危机」群 + 每位角色的私聊），右边聊天窗。
   群里角色会自己互相接话；点头像弹资料卡。页面打开时轮询：有人在输入时 1.5 秒一次，平时 5 秒。 */
(() => {
'use strict';
const root = document.getElementById('squad-chat');
if (!root || typeof api !== 'function' || !window.Squad) return;
const { h, ava, nameOf, clock } = window.Squad;

let view = null;
let active = 'group';
let timer = null;
let seen = JSON.parse(localStorageGet('squad-seen') || '{}');
function localStorageGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function localStorageSet(k, v) { try { localStorage.setItem(k, v); } catch { /* 隐私模式 */ } }

root.innerHTML = `
  <header class="sq-head">
    <div><small>MESSAGES</small><h1>消息</h1><p>她们几个的小群和私聊。只在这台电脑上，不会发到 QQ。</p></div>
    <span class="sq-usage"></span>
  </header>
  <div class="sq-msg">
    <aside class="sq-list" aria-label="会话列表"></aside>
    <section class="sq-pane" aria-label="聊天窗">
      <header class="sq-pane-head"></header>
      <div class="sq-flow" aria-live="polite"></div>
      <p class="sq-typing" hidden></p>
      <form class="sq-compose">
        <textarea rows="1" maxlength="400" placeholder="说点什么… Enter 发送，@名字 可以点她" aria-label="消息内容"></textarea>
        <button type="submit" class="sq-btn sq-primary">发送</button>
      </form>
      <p class="sq-status" role="status"></p>
    </section>
  </div>`;
const listEl = root.querySelector('.sq-list');
const headEl = root.querySelector('.sq-pane-head');
const flow = root.querySelector('.sq-flow');
const typingEl = root.querySelector('.sq-typing');
const input = root.querySelector('.sq-compose textarea');
const statusEl = root.querySelector('.sq-status');
const say = (t, bad = false) => { statusEl.textContent = t; statusEl.classList.toggle('bad', bad); };

const threadOf = (id) => view?.threads.find((t) => t.id === id);
function lastText(t) {
  const m = t.msgs[t.msgs.length - 1];
  if (!m) return t.kind === 'group' ? '大家都在，说点什么吧' : '还没聊过';
  return (t.kind === 'group' && m.from !== 'system' ? nameOf(m.from) + '：' : '') + m.text;
}

function renderList() {
  listEl.innerHTML = view.threads.map((t) => {
    const unread = t.count - (seen[t.id] ?? t.count);
    const face = t.kind === 'group'
      ? `<span class="sq-group-ava">${t.members.slice(0, 4).map((id) => ava(id, 'mini')).join('')}</span>`
      : ava(t.members[0]);
    const last = t.msgs[t.msgs.length - 1];
    return `<button type="button" class="sq-item${t.id === active ? ' on' : ''}" data-thread="${h(t.id)}">
      ${face}
      <span class="sq-item-main"><b>${h(t.title)}${t.kind === 'group' ? `<em>（${t.members.length + 1}）</em>` : ''}</b><small>${h(lastText(t))}</small></span>
      <span class="sq-item-side">${last ? `<time>${clock(last.at)}</time>` : ''}${unread > 0 && t.id !== active ? `<i>${unread > 99 ? '99+' : unread}</i>` : ''}</span>
    </button>`;
  }).join('');
}

function renderHead(t) {
  const group = t.kind === 'group';
  headEl.innerHTML = `
    <div class="sq-pane-title">${group ? '' : ava(t.members[0])}<div><b>${h(t.title)}${group ? `<em>（${t.members.length + 1}）</em>` : ''}</b>
      <small>${group ? t.members.map((id) => h(nameOf(id))).join('、') + '、主人' : h(window.Squad.profile(t.members[0])?.title || '')}</small></div></div>
    <div class="sq-pane-acts">
      ${group ? `<span class="sq-members">${t.members.map((id) => ava(id, 'sm')).join('')}</span><button type="button" class="sq-btn" data-act="chatter">✦ 让她们聊聊</button>` : ''}
      ${view.busy ? '<button type="button" class="sq-btn" data-act="stop">停一下</button>' : ''}
      <button type="button" class="sq-btn ghost" data-act="clear" title="清空这个会话的记录">清空</button>
    </div>`;
}

function renderFlow(t) {
  const nearBottom = flow.scrollHeight - flow.scrollTop - flow.clientHeight < 80;
  let prevDay = '';
  flow.innerHTML = t.msgs.length ? t.msgs.map((m) => {
    const day = new Date(m.at).toDateString();
    const stamp = day !== prevDay ? `<p class="sq-day">${new Date(m.at).toLocaleDateString('zh-CN', { month: 'long', day: 'numeric' })} ${clock(m.at)}</p>` : '';
    prevDay = day;
    if (m.from === 'system') return `${stamp}<p class="sq-sys">${h(m.text)}</p>`;
    const mine = m.from === 'user';
    return `${stamp}<div class="sq-row${mine ? ' mine' : ''}">
      ${ava(m.from)}
      <div class="sq-bub-wrap">${mine || t.kind !== 'group' ? '' : `<b class="sq-who">${h(nameOf(m.from))}</b>`}<p class="sq-bub" data-rig="${h(window.Squad.profile(m.from)?.rig || '')}">${h(m.text)}</p></div>
    </div>`;
  }).join('') : `<div class="sq-empty">${t.kind === 'group'
    ? `<span class="sq-group-ava big">${t.members.map((id) => ava(id, 'mini')).join('')}</span><b>「${h(t.title)}」</b><p>她们四个都在。打个招呼，或者点右上角「让她们聊聊」看她们自己聊。</p>`
    : `${ava(t.members[0], 'xl')}<b>${h(t.title)}</b><p>和她单独说说话吧。</p>`}</div>`;
  if (nearBottom || flow.dataset.thread !== t.id) flow.scrollTop = flow.scrollHeight;
  flow.dataset.thread = t.id;
}

function render() {
  if (!view) return;
  if (!threadOf(active)) active = 'group';
  const t = threadOf(active);
  seen[active] = t.count;
  localStorageSet('squad-seen', JSON.stringify(seen));
  root.querySelector('.sq-usage').textContent = `今日模型调用 ${view.usage.calls} / ${view.usage.budget}`;
  renderList();
  renderHead(t);
  const sig = t.id + ':' + t.count + ':' + (t.msgs[t.msgs.length - 1]?.id || '');
  if (flow.dataset.sig !== sig) { renderFlow(t); flow.dataset.sig = sig; }
  const ty = view.typing && view.typing.thread === active ? view.typing.who : null;
  typingEl.hidden = !ty;
  if (ty) typingEl.innerHTML = `${ava(ty, 'sm')}<span>${h(nameOf(ty))} 正在输入</span><i></i><i></i><i></i>`;
  input.placeholder = t.kind === 'group' ? '说点什么… Enter 发送，@名字 可以点她' : `和 ${t.title} 说点什么… Enter 发送`;
}

async function load({ quiet = false } = {}) {
  try {
    view = await api('/api/squad');
    window.Squad.setProfiles(view.profiles);
    render();
  } catch (e) { if (!quiet) say('读取失败：' + e.message, true); }
  schedule();
}
async function act(body, ok = '') {
  try { view = await api('/api/squad', { method: 'POST', body: JSON.stringify(body) }); render(); say(ok); schedule(); return true; }
  catch (e) { say(e.message, true); return false; }
}
function schedule() {
  clearTimeout(timer);
  if (!root.closest('.view')?.classList.contains('active')) return;
  timer = setTimeout(() => { if (!document.hidden) load({ quiet: true }); else schedule(); }, view?.busy || view?.typing ? 1500 : 5000);
}

listEl.addEventListener('click', (e) => {
  const id = e.target.closest('[data-thread]')?.dataset.thread;
  if (!id) return;
  active = id; flow.dataset.sig = ''; render(); input.focus();
});
headEl.addEventListener('click', async (e) => {
  const a = e.target.closest('[data-act]')?.dataset.act;
  if (a === 'chatter') {
    const topic = prompt('想让她们聊什么？（留空就随便聊）', '');
    if (topic === null) return;
    await act({ action: 'chatter', topic }, '她们开始聊了……');
  } else if (a === 'stop') await act({ action: 'stop' }, '好，先停下');
  else if (a === 'clear') { if (confirm(`清空「${threadOf(active)?.title}」的聊天记录？`)) { await act({ action: 'clear', thread: active }, '已清空'); flow.dataset.sig = ''; render(); } }
});
root.querySelector('.sq-compose').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = input.value.trim();
  if (!text) return;
  input.value = '';
  if (!(await act({ action: 'send', thread: active, text }))) input.value = text;
  flow.scrollTop = flow.scrollHeight;
});
input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); root.querySelector('.sq-compose').requestSubmit(); }
});
document.addEventListener('squad-open-dm', (e) => { active = 'dm:' + e.detail; flow.dataset.sig = ''; render(); });
document.addEventListener('workspace-tabchange', (e) => { if (e.detail === 'messages') load(); else clearTimeout(timer); });
})();
