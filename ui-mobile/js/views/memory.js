// 记忆：机器人对每个群友攒下来的长期印象。
// 这里不做"卡片瀑布"，只做一件事 —— 能翻、能改、能删，改完立刻生效。
import { req } from '../api.js';
import {
  icon, esc, toast, fmtAgo, clip, haptic, reloadView, reloadViewSoon, sheet, formSheet, confirmSheet
} from '../ui.js';
import { avatarHTML, userAvatar, bindAvatars, peerOf, peerCtx } from '../avatar.js';

/* ── 列表 ────────────────────────────────────────────────────────────── */
async function listView() {
  const [data, chatData] = await Promise.all([
    req('/memory-files').catch(() => ({ files: [] })),
    req('/chats').catch(() => ({ chats: [] }))
  ]);

  const nameMap = new Map((chatData?.chats || []).map((c) => [c.key, c.chatName || '']));
  const files = (data?.files || []).slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const totalMembers = files.reduce((n, f) => n + (Number(f.memberCount) || 0), 0);
  const totalImpressions = files.reduce((n, f) => n + (Number(f.impressionCount) || 0), 0);

  const html = `
    <div class="page">
      <div class="metrics" style="margin-bottom:16px">
        <div class="metric">
          <div class="metric-label">记住的人</div>
          <div class="metric-value">${totalMembers}</div>
          <div class="metric-sub">分布在 ${files.filter((f) => f.memberCount > 0).length} 个会话</div>
        </div>
        <div class="metric">
          <div class="metric-label">印象条目</div>
          <div class="metric-value">${totalImpressions}</div>
          <div class="metric-sub">每条都会进提示词</div>
        </div>
      </div>

      ${files.length ? `<div class="list">${files.map((f) => row(f, nameMap)).join('')}</div>`
        : `<div class="empty">
            <div class="empty-icon">${icon('memory', 22)}</div>
            <div class="empty-title">还没攒下什么印象</div>
            <div class="empty-desc">聊得多了，它会自己记住谁是什么风格</div>
          </div>`}
    </div>`;

  return {
    title: '记忆',
    sub: `${totalMembers} 个人`,
    action: { label: '刷新', onClick: () => reloadView() },
    html,
    mount(root) {
      bindAvatars(root);
      root.querySelectorAll('[data-key]').forEach((b) => {
        b.onclick = () => { haptic(); location.hash = `#/memory/detail/${encodeURIComponent(b.dataset.key)}`; };
      });
    },
    onEvent(evt) {
      if (evt.event === 'memory-update') reloadViewSoon(600);
      if (evt.event === 'reconnect') reloadView();
    }
  };
}

function row(f, nameMap) {
  const key = f.chatKey || '';
  const peer = peerOf(key, peerCtx(nameMap.get(key) || ''));
  const name = peer.name;
  const busy = Boolean(f.consolidating);
  return `<button class="row" data-key="${esc(key)}">
    <div class="row-main">
      <div class="row-title">${esc(name)}</div>
      <div class="row-desc">
        ${busy ? '正在整理…' : `${Number(f.memberCount) || 0} 个人 · ${Number(f.impressionCount) || 0} 条印象`}
        ${f.updatedAt ? ` · ${esc(fmtAgo(f.updatedAt))}` : ''}
      </div>
    </div>
    ${busy ? '<span class="spinner"></span>' : '<span class="row-chevron"></span>'}
  </button>`;
}

/* ── 详情 ────────────────────────────────────────────────────────────── */
async function detailView(params) {
  const key = decodeURIComponent(params[1] || '');
  if (!/^(group|private):\d+$/.test(key)) return listView();
  const flat = key.replace(':', '_');

  const [data, chatData] = await Promise.all([
    req(`/memory-files/${flat}`).catch(() => ({ members: [] })),
    req('/chats').catch(() => ({ chats: [] }))
  ]);

  const meta = (chatData?.chats || []).find((c) => c.key === key) || {};
  const members = data?.members || [];
  const name = meta.chatName || shortKey(key);

  const html = `
    <div class="page">
      ${members.length ? `<div class="list">
        ${members.map((m) => memberBlock(m, key)).join('')}
      </div>` : `<div class="empty">
        <div class="empty-icon">${icon('users', 22)}</div>
        <div class="empty-title">这个会话还没有记忆</div>
        <div class="empty-desc">聊几句，或者点下面的「整理记忆」让它自己总结</div>
      </div>`}

      <div class="btn-row" style="margin-top:18px">
        <button class="btn btn-soft" data-consolidate>整理记忆</button>
      </div>
      <p class="tiny faint center" style="margin-top:10px;line-height:1.6">
        整理会用模型把重复、过时的印象合并一遍，会产生少量 token。
      </p>
    </div>`;

  return {
    title: name,
    sub: `${members.length} 个人`,
    back: true,
    backTo: '#/memory',
    html,
    mount(root) {
      bindAvatars(root);
      root.querySelector('[data-consolidate]')?.addEventListener('click', async () => {
        const ok = await confirmSheet('整理这个会话的记忆？', '会让模型把重复、过时的印象合并。这一步会消耗 token。', '开始整理');
        if (!ok) return;
        try {
          await req('/memory-files/consolidate', { method: 'POST', body: { chatKey: key, force: true } });
          toast('已开始整理，稍等一会儿', 'success');
          reloadView();
        } catch (e) { toast(e?.message || '整理失败', 'error'); }
      });

      root.querySelectorAll('[data-edit]').forEach((b) => {
        b.onclick = () => openEditor(key, b.dataset.uid, b.dataset.name);
      });
    },
    onEvent(evt) {
      if (evt.event === 'memory-update' && (!evt.data?.chatKey || evt.data.chatKey === key)) reloadView();
      if (evt.event === 'reconnect') reloadView();
    }
  };
}

function memberBlock(m, chatKey) {
  const impressions = (m.impressions || []).slice().reverse();
  return `<div style="padding:14px 16px" class="mem-block">
    <div class="flex between items-center gap-8">
      <div class="flex items-center gap-8" style="min-width:0">
        ${avatarHTML(userAvatar(m.userId), m.name, 'msg-avatar', 'width:34px;height:34px;border-radius:8px;font-size:14px')}
        <div style="min-width:0">
          <div class="row-title">${esc(m.name || m.userId)}</div>
          <div class="tiny faint mono">${esc(m.userId || '')}</div>
        </div>
      </div>
      <button class="btn btn-sm btn-soft" data-edit data-uid="${esc(m.userId)}" data-name="${esc(m.name || '')}">编辑</button>
    </div>
    <div class="col gap-6" style="margin-top:10px">
      ${impressions.map((e) => `<div class="small muted" style="display:flex;gap:8px;line-height:1.5">
        <span style="color:var(--accent);flex:0 0 auto">·</span>
        <span style="word-break:break-word">${esc(e.content)}</span>
      </div>`).join('')}
      ${impressions.length === 0 ? '<div class="tiny faint">（没有条目）</div>' : ''}
    </div>
  </div>`;
}

/* ── 编辑 ────────────────────────────────────────────────────────────── */
async function openEditor(chatKey, userId, name) {
  const flat = chatKey.replace(':', '_');
  let member = null;
  try {
    const data = await req(`/memory-files/${flat}`);
    member = (data?.members || []).find((m) => String(m.userId) === String(userId));
  } catch { /* 拿不到就用空表单 */ }

  const current = (member?.impressions || []).map((e) => e.content).join('\n');

  const r = await formSheet({
    title: `编辑「${name || userId}」`,
    desc: '一行一条印象。删掉某行就是忘掉这件事。',
    body: `<div class="field">
        <label class="field-label">称呼</label>
        <input id="mem-name" class="input" value="${esc(name || '')}" placeholder="群里的昵称" />
      </div>
      <div class="field">
        <label class="field-label">印象（一行一条）</label>
        <textarea id="mem-body" class="input" style="min-height:170px">${esc(current)}</textarea>
      </div>`,
    actions: [
      { label: '取消', value: null },
      { label: '保存', type: 'primary', value: 'save' }
    ]
  });

  if (!r || r.action !== 'save') return;

  const newName = String(r.values?.['mem-name'] || name || '').trim();
  const lines = String(r.values?.['mem-body'] || '')
    .split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 20);

  try {
    await req(`/memory-files/${flat}/members/${encodeURIComponent(userId)}`, {
      method: 'PUT',
      body: { userId, name: newName, impressions: lines }
    });
    toast('已保存', 'success');
    reloadView();
  } catch (e) { toast(e?.message || '保存失败', 'error'); }
}

/* ── 工具 ────────────────────────────────────────────────────────────── */
function shortKey(key) {
  const m = /^(group|private):(\d+)$/.exec(String(key || ''));
  if (!m) return String(key || '—');
  return m[1] === 'group' ? `群 ${m[2]}` : `私聊 ${m[2]}`;
}

function initial(name) {
  return String(name || '?').trim().slice(0, 1).toUpperCase() || '?';
}

export default async function memory(ctx) {
  const params = ctx.params || [];
  if (params[0] === 'detail') return detailView(params);
  return listView();
}
