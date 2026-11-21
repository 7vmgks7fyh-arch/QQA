// 会话：机器人每一次"思考"的完整留档。
// 列表给节奏感（谁、什么时候、成没成），详情给证据（提示词、思考、工具、实际发出的话）。
import { req } from '../api.js';
import { app } from '../state.js';
import { avatarHTML, bindAvatars, peerOf, peerCtx } from '../avatar.js';
import {
  icon, esc, toast, fmtTime, fmtDay, fmtAgo, fmtNum, fmtDur, fmtStamp,
  sessionStatus, clip, reloadView, reloadViewSoon, confirmSheet, copyText, haptic
} from '../ui.js';

/* ── 列表 ────────────────────────────────────────────────────────────── */
async function listView(params) {
  const filter = params[0] || 'all';
  const [data, chatData] = await Promise.all([
    req('/sessions?limit=200').catch(() => ({ sessions: [] })),
    req('/chats').catch(() => ({ chats: [] }))
  ]);

  const nameOf = buildNameMap(chatData?.chats || []);
  let list = data?.sessions || [];

  if (filter === 'running') list = list.filter((s) => s.status === 'running' || s.status === 'waiting');
  if (filter === 'error') list = list.filter((s) => s.status === 'error');

  const counts = {
    all: (data?.sessions || []).length,
    running: (data?.sessions || []).filter((s) => s.status === 'running' || s.status === 'waiting').length,
    error: (data?.sessions || []).filter((s) => s.status === 'error').length
  };

  const html = `
    <div class="page">
      <div class="seg" style="margin:0 0 8px">
        <button class="${filter === 'all' ? 'on' : ''}" data-f="all">全部 ${counts.all}</button>
        <button class="${filter === 'running' ? 'on' : ''}" data-f="running">运行中 ${counts.running}</button>
        <button class="${filter === 'error' ? 'on' : ''}" data-f="error">失败 ${counts.error}</button>
      </div>

      ${list.length ? `<div class="list">${list.map((s) => row(s, nameOf)).join('')}</div>`
        : `<div class="empty">
            <div class="empty-icon">${icon('list', 22)}</div>
            <div class="empty-title">${filter === 'all' ? '还没有会话' : '这一类是空的'}</div>
            <div class="empty-desc">${filter === 'all' ? '机器人每次处理消息都会留一条记录' : '换个筛选看看'}</div>
          </div>`}

      ${counts.all > 0 ? `<button class="btn btn-soft btn-block" data-clear>清空已结束的会话</button>` : ''}
    </div>`;

  return {
    title: '会话',
    sub: counts.running ? `${counts.running} 个正在运行` : `${counts.all} 条记录`,
    action: counts.all ? { label: '刷新', onClick: () => reloadView() } : null,
    html,
    mount(root) {
      bindAvatars(root);
      root.querySelectorAll('[data-f]').forEach((b) => {
        b.onclick = () => { location.hash = `#/sessions${b.dataset.f === 'all' ? '' : `/${b.dataset.f}`}`; };
      });
      root.querySelectorAll('[data-sess]').forEach((b) => {
        b.onclick = () => { location.hash = `#/sessions/detail/${b.dataset.sess}`; };
      });
      const clearBtn = root.querySelector('[data-clear]');
      if (clearBtn) clearBtn.onclick = async () => {
        const ok = await confirmSheet('清空已结束的会话？', '只删记录，不影响聊天存档和记忆。正在运行的不动。', '清空', true);
        if (!ok) return;
        try {
          const r = await req('/sessions/clear-finished', { method: 'POST' });
          toast(`清掉了 ${r?.removed ?? 0} 条`, 'success');
          reloadView();
        } catch (e) { toast(e?.message || '清空失败', 'error'); }
      };
    },
    onEvent(evt) {
      if (/^session-/.test(evt.event)) reloadViewSoon(500);
    }
  };
}

function row(s, nameOf) {
  const st = sessionStatus(s.status);
  const peer = peerOf(s.chatKey, peerCtx(nameOf(s.chatKey)));
  const label = peer.name;
  const tokens = Number(s.usage?.totalTokens) || 0;
  const dur = s.endedAt && s.startedAt ? s.endedAt - s.startedAt : 0;

  return `<button class="sess" data-sess="${esc(s.id)}">
    <span class="sess-av">
      ${avatarHTML(peer.avatar, label, 'sess-mark')}
      ${(st.cls === 'run' || st.cls === 'err') ? `<i class="st-dot ${st.cls}"></i>` : ''}
    </span>
    <div class="sess-body">
      <div class="sess-top">
        <span class="sess-name">${esc(label)}</span>
        <span class="sess-time">${esc(fmtAgo(s.startedAt))}</span>
      </div>
      <div class="sess-meta">
        <span>${esc(st.text)}</span>
        <span class="sep">·</span>
        <span class="truncate">${esc(s.model || '—')}</span>
        ${tokens ? `<span class="sep">·</span><span class="mono">${fmtNum(tokens)}</span>` : ''}
        ${dur ? `<span class="sep">·</span><span>${esc(fmtDur(dur))}</span>` : ''}
      </div>
      <div class="sess-snippet">${esc(clip(s.trigger || s.triggerSummary || '（没有触发内容）', 70))}</div>
    </div>
  </button>`;
}

/* ── 详情 ────────────────────────────────────────────────────────────── */
async function detailView(params) {
  const id = params[1];
  if (!id) return listView([]);

  let s = null;
  try {
    s = await req(`/sessions/${encodeURIComponent(id)}`);
  } catch (error) {
    return {
      title: '会话详情', back: true, backTo: '#/sessions',
      html: `<div class="empty">
        <div class="empty-icon">${icon('alert', 22)}</div>
        <div class="empty-title">读不到这条会话</div>
        <div class="empty-desc">${esc(error?.message || '可能已经被清理了')}</div>
      </div>`
    };
  }

  const st = sessionStatus(s.status);
  const usage = s.usage || {};
  const dur = s.endedAt && s.startedAt ? s.endedAt - s.startedAt : (s.status === 'running' ? Date.now() - s.startedAt : 0);

  const thoughts = [];
  const toolCalls = [];
  for (const m of s.messages || []) {
    const raw = m?.raw?.choices?.[0]?.message;
    if (raw?.reasoning_content) thoughts.push(String(raw.reasoning_content));
    if (m?.content && String(m.content).trim() && !m.tool_calls?.length) thoughts.push(String(m.content));
    for (const tc of m?.tool_calls || []) {
      toolCalls.push({
        name: tc?.function?.name || '?',
        args: tc?.function?.arguments || ''
      });
    }
  }

  const sent = s.sent || [];
  const triggerText = s.triggerText
    || (Array.isArray(s.trigger) ? s.trigger.map((t) => t?.text || '').join('\n') : String(s.trigger || ''));

  const html = `
    <div class="page">
      <div class="card card-pad">
        <div class="flex items-center gap-8">
          <span class="chip ${st.cls === 'ok' ? 'ok' : st.cls === 'err' ? 'bad' : st.cls === 'run' ? 'accent' : ''}">${esc(st.text)}</span>
          <span class="tiny faint">${esc(fmtStamp(s.startedAt))}</span>
          ${s.status === 'running' ? '<span class="spinner" style="margin-left:auto"></span>' : ''}
        </div>
        <div class="kv mt-12">
          <div class="kv-row"><span class="kv-k">会话</span><span class="kv-v mono small">${esc(s.chatKey || '—')}</span></div>
          <div class="kv-row"><span class="kv-k">模型</span><span class="kv-v">${esc(s.model || '—')}</span></div>
          <div class="kv-row"><span class="kv-k">耗时</span><span class="kv-v mono">${esc(fmtDur(dur))}</span></div>
          <div class="kv-row"><span class="kv-k">轮次</span><span class="kv-v mono">${Number(s.rounds || 0)} 轮</span></div>
          <div class="kv-row"><span class="kv-k">Tokens</span><span class="kv-v mono">${fmtNum(usage.totalTokens || 0)}</span></div>
          <div class="kv-row"><span class="kv-k">缓存</span><span class="kv-v mono">${fmtNum(usage.cachedTokens || 0)}</span></div>
          ${s.webSearchCount ? `<div class="kv-row"><span class="kv-k">联网</span><span class="kv-v">${s.webSearchCount} 次</span></div>` : ''}
        </div>
      </div>

      ${s.error ? `<section class="section">
        <div class="card card-pad" style="border-left:3px solid var(--red)">
          <div class="small bold" style="color:var(--red)">出错了</div>
          <div class="small muted mt-8" style="word-break:break-word">${esc(s.error)}</div>
        </div>
      </section>` : ''}

      <section class="section">
        <div class="section-head"><span class="section-title">触发</span></div>
        <div class="card card-pad">
          <div class="small" style="white-space:pre-wrap;word-break:break-word">${esc(clip(triggerText, 600) || '（无）')}</div>
          ${s.contextReason ? `<div class="tiny faint mt-8">上下文：${esc(s.contextReason)}${s.contextLimit ? ` · 最多 ${s.contextLimit} 条` : ''}</div>` : ''}
        </div>
      </section>

      ${sent.length ? `<section class="section">
        <div class="section-head"><span class="section-title">实际发出</span><span class="section-aside">${sent.length} 条</span></div>
        <div class="card card-pad col gap-8">
          ${sent.map((m) => `<div class="flex gap-8" style="align-items:flex-start">
            <span class="chip accent" style="flex:0 0 auto">${esc(m.type || 'text')}</span>
            <div class="small" style="flex:1 1 auto;word-break:break-word">${esc(m.text || m.url || '')}</div>
            <span class="tiny faint nowrap">${esc(m.at || '')}</span>
          </div>`).join('')}
        </div>
      </section>` : (s.status === 'done' ? `<section class="section">
        <div class="card card-pad small muted">这次没有发言（模型判断不需要说话）。</div>
      </section>` : '')}

      ${toolCalls.length ? `<section class="section">
        <div class="section-head"><span class="section-title">工具调用</span><span class="section-aside">${toolCalls.length} 次</span></div>
        <div class="card">
          ${toolCalls.map((t) => `<details class="disclosure">
            <summary><span class="mono small">${esc(t.name)}</span></summary>
            <div class="disclosure-body"><div class="pre">${esc(prettyJSON(t.args))}</div></div>
          </details>`).join('')}
        </div>
      </section>` : ''}

      ${thoughts.length ? `<section class="section">
        <div class="section-head"><span class="section-title">思考过程</span></div>
        <div class="card">
          <details class="disclosure">
            <summary><span class="small">展开 ${thoughts.length} 段</span></summary>
            <div class="disclosure-body col gap-10">
              ${thoughts.map((t) => `<div class="pre">${esc(clip(t, 4000))}</div>`).join('')}
            </div>
          </details>
        </div>
      </section>` : ''}

      <section class="section">
        <div class="section-head"><span class="section-title">提示词</span><span class="section-aside">${fmtNum(s.promptChars || 0)} 字</span></div>
        <div class="card">
          <details class="disclosure">
            <summary><span class="small">系统提示（人设与规则）</span></summary>
            <div class="disclosure-body"><div class="pre">${esc(clip(s.systemPrompt || '（无）', 12000))}</div></div>
          </details>
          <details class="disclosure">
            <summary><span class="small">用户提示（上下文与消息）</span></summary>
            <div class="disclosure-body"><div class="pre">${esc(clip(s.userPrompt || '（无）', 12000))}</div></div>
          </details>
        </div>
      </section>

      <section class="section">
        <div class="btn-row">
          ${s.status === 'running' || s.status === 'waiting'
            ? `<button class="btn btn-soft" data-abort>中止</button>`
            : `<button class="btn btn-soft" data-copy>复制触发</button>
               <button class="btn btn-danger" data-del>删除</button>`}
        </div>
      </section>
    </div>`;

  return {
    title: shortKey(s.chatKey),
    sub: `${fmtDay(s.startedAt)} ${fmtTime(s.startedAt)}`,
    back: true,
    backTo: '#/sessions',
    html,
    mount(root) {
      root.querySelector('[data-abort]')?.addEventListener('click', async () => {
        const ok = await confirmSheet('中止这次运行？', '模型会在下一轮请求前收尾，已经发出的消息不会撤回。', '中止', true);
        if (!ok) return;
        try { await req(`/sessions/${encodeURIComponent(id)}/abort`, { method: 'POST' }); toast('已中止', 'success'); reloadView(); }
        catch (e) { toast(e?.message || '中止失败', 'error'); }
      });
      root.querySelector('[data-copy]')?.addEventListener('click', () => copyText(triggerText));
      root.querySelector('[data-del]')?.addEventListener('click', async () => {
        const ok = await confirmSheet('删除这条会话记录？', '只删记录，聊天存档和记忆不受影响。', '删除', true);
        if (!ok) return;
        try { await req(`/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }); toast('已删除', 'success'); location.hash = '#/sessions'; }
        catch (e) { toast(e?.message || '删除失败', 'error'); }
      });
    },
    onEvent(evt) {
      if (evt.event === 'session-update' && evt.data?.sessionId === id) reloadView();
      if (evt.event === 'session-end' && evt.data?.sessionId === id) reloadView();
      if (evt.event === 'reconnect') reloadView();
    }
  };
}

/* ── 工具 ────────────────────────────────────────────────────────────── */
function buildNameMap(chats) {
  const map = new Map();
  for (const c of chats) {
    const key = c.key || c.chatKey;
    if (!key) continue;
    map.set(key, c.chatName || '');
  }
  return (key) => map.get(key) || '';
}

function shortKey(key) {
  const k = String(key || '');
  const m = /^(group|private):(\d+)$/.exec(k);
  if (!m) return k || '—';
  return m[1] === 'group' ? `群 ${m[2]}` : `私聊 ${m[2]}`;
}

function prettyJSON(text) {
  try { return JSON.stringify(JSON.parse(text), null, 2); } catch { return String(text || ''); }
}

export default async function sessions(ctx) {
  const params = ctx.params || [];
  if (params[0] === 'detail') return detailView(params);
  return listView(params);
}
