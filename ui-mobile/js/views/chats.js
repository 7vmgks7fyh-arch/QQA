// 聊天：列表 + 一对一对话。
//
// 两种会话走同一套界面：
//   · local:self —— 本机对话（不接 QQ），消息直接进存档，她回在这里
//   · group:/private: —— QQ 存档，发出去的话会经她转到 QQ
// 差别只在"取消息 / 发消息"两个端点，其余（气泡、表情、收藏、删除）完全共用。
import { req, store, baseURL } from '../api.js';
import { app } from '../state.js';
import { avatarHTML, userAvatar, bindAvatars, peerOf, peerCtx, LOCAL_CHAT } from '../avatar.js';
import {
  icon, esc, toast, fmtTime, fmtDay, fmtAgo, clip, haptic, reloadView, reloadViewSoon,
  sheet, formSheet, confirmSheet, copyText
} from '../ui.js';

const MSG_LIMIT = 300;

/* ── 列表 ────────────────────────────────────────────────────────────── */
async function listView() {
  const [data, pinData] = await Promise.all([
    req('/chats').catch(() => ({ chats: [] })),
    req('/pins').catch(() => ({ pins: {} }))
  ]);

  const pins = pinData?.pins || {};
  const chats = (data?.chats || []).slice();

  // 本机对话永远排第一：这是"不接 QQ 也能用"的入口，不该被 QQ 存档淹没
  const localExists = chats.some((c) => c.key === LOCAL_CHAT);
  const rows = chats.map((c) => ({ ...c, pinnedAt: Number(pins[c.key]) || 0 }));
  if (!localExists) rows.unshift({ key: LOCAL_CHAT, lastTs: 0, lastText: '', unread: 0, pinnedAt: Date.now() });

  rows.sort((a, b) => {
    if (a.key === LOCAL_CHAT) return -1;
    if (b.key === LOCAL_CHAT) return 1;
    if (a.pinnedAt && b.pinnedAt) return b.pinnedAt - a.pinnedAt;
    if (a.pinnedAt) return -1;
    if (b.pinnedAt) return 1;
    return (b.lastTs || 0) - (a.lastTs || 0);
  });

  const unreadTotal = rows.reduce((n, c) => n + (Number(c.unread) || 0), 0);

  const html = `
    <div class="page">
      ${rows.length ? `<div class="list">${rows.map((c) => row(c, pins)).join('')}</div>` : ''}
      <p class="tiny faint" style="padding:14px 16px 0;line-height:1.7">
        ${app.overview?.standalone
          ? '当前是<b>本机模式</b>：和她说话不需要 QQ，消息只留在手机和这台电脑上。'
          : '点最上面那条可以直接和她聊天；下面是 QQ 里的聊天存档。'}
      </p>
    </div>`;

  return {
    title: '聊天',
    sub: unreadTotal ? `${unreadTotal} 条未读` : `${rows.length} 个会话`,
    action: { label: '刷新', onClick: () => reloadView() },
    html,
    mount(root) {
      bindAvatars(root);
      root.querySelectorAll('[data-key]').forEach((b) => {
        const key = b.dataset.key;
        // 长按弹菜单，短按进会话。
        // ⚠️ 不能用"timer 是否为 null"来判断有没有长按过 —— 鼠标点击根本不会触发
        //    touchstart，timer 一直是 null，于是第一次点击被直接吞掉（"点一次没反应"）。
        let timer = null;
        let longPressed = false;
        const start = () => {
          longPressed = false;
          clearTimeout(timer);
          timer = setTimeout(() => {
            longPressed = true;
            haptic();
            openChatActions(key);
          }, 480);
        };
        const cancel = () => { clearTimeout(timer); };
        b.addEventListener('touchstart', start, { passive: true });
        b.addEventListener('touchend', cancel, { passive: true });
        b.addEventListener('touchmove', cancel, { passive: true });
        b.addEventListener('contextmenu', (e) => { e.preventDefault(); openChatActions(key); });
        b.onclick = () => {
          if (longPressed) { longPressed = false; return; }
          haptic();
          location.hash = `#/chats/detail/${encodeURIComponent(key)}`;
        };
      });
    },
    onEvent(evt) {
      if (evt.event === 'chat-update') reloadViewSoon(500);
      if (evt.event === 'reconnect') reloadViewSoon(0);
    }
  };
}

function row(c, pins) {
  const key = String(c.key || '');
  const peer = peerOf(key, peerCtx(c.chatName));
  const name = peer.name;
  const unread = Number(c.unread) || 0;
  const pinned = Boolean(pins?.[key]) || key === LOCAL_CHAT;
  return `<button class="row" data-key="${esc(key)}" style="min-height:64px;padding-top:10px;padding-bottom:10px">
    ${avatarHTML(peer.avatar, name, 'sess-mark')}
    <div class="row-main">
      <div class="flex between items-center gap-8">
        <span class="row-title" style="flex:1 1 auto;min-width:0">
          ${esc(name)}${key === LOCAL_CHAT ? '<span class="chip accent" style="margin-left:6px">本机</span>' : ''}
        </span>
        <span class="tiny faint nowrap">${c.lastTs ? esc(fmtAgo(c.lastTs)) : ''}</span>
      </div>
      <div class="row-desc" style="margin-top:2px">${esc(clip(c.lastText || (key === LOCAL_CHAT ? '点这里直接和她说话' : '（没有文字内容）'), 34))}</div>
    </div>
    ${pinned && key !== LOCAL_CHAT ? '<span class="pin-dot"></span>' : ''}
    ${unread > 0 ? `<span class="chip bad" style="height:18px;min-width:18px;justify-content:center;border-radius:9px">${unread > 99 ? '99+' : unread}</span>` : ''}
  </button>`;
}

/* ── 详情 ────────────────────────────────────────────────────────────── */
async function detailView(params) {
  const key = decodeURIComponent(params[1] || '');
  const isLocal = key === LOCAL_CHAT;
  if (!isLocal && !/^(group|private):\d+$/.test(key)) return listView();

  const flat = key.replace(':', '_');
  const [chatData, msgData, pinData] = await Promise.all([
    req('/chats').catch(() => ({ chats: [] })),
    isLocal
      ? req(`/local/messages?limit=${MSG_LIMIT}`).catch(() => ({ messages: [] }))
      : req(`/chats/${flat}/messages?limit=${MSG_LIMIT}`).catch(() => ({ messages: [] })),
    req('/pins').catch(() => ({ pins: {} }))
  ]);

  const meta = (chatData?.chats || []).find((c) => c.key === key) || {};
  const peer = peerOf(key, peerCtx(meta.chatName));
  const name = peer.name;
  const messages = msgData?.messages || [];
  const pinned = Boolean(pinData?.pins?.[key]);

  const html = `
    <div class="page" style="padding-bottom:0">
      <div class="msgs" id="msgs">${renderMessages(messages, key.startsWith('group:'))}
        <div class="msg typing" id="typing" hidden>
          ${avatarHTML(userAvatar(app?.overview?.selfId), name, 'msg-avatar')}
          <div class="msg-col"><div class="bubble typing-bubble"><i></i><i></i><i></i></div></div>
        </div>
      </div>
      ${messages.length === 0 ? `<div class="empty">
        <div class="empty-icon">${icon('chat', 22)}</div>
        <div class="empty-title">${isLocal ? '说句话开始吧' : '这里还很安静'}</div>
        <div class="empty-desc">${isLocal
          ? '不需要 QQ，直接在这儿和她聊。<br>她的人设、记忆都还在。'
          : '在下面说一句，她会用这个人设回你'}</div>
      </div>` : ''}
    </div>
    <div class="composer">
      <button class="composer-emoji" id="attach" aria-label="更多">${icon('plus', 22)}</button>
      <textarea id="composer" rows="1" placeholder="${isLocal ? '和她说点什么…' : '对她说点什么…'}" enterkeyhint="send"></textarea>
      <button class="composer-send" id="send" disabled aria-label="发送">${icon('sendUp', 19)}</button>
    </div>`;

  return {
    title: name,
    sub: isLocal ? '本机对话' : (key.startsWith('group:') ? '群聊' : (peer.isBot ? '机器人' : '私聊')),
    back: true,
    backTo: '#/chats',
    hideTab: true,
    destroy() { showTypingGlobal = () => {}; refreshGlobal = () => {}; },
    action: { label: '更多', onClick: () => openChatActions(key) },
    html,
    mount(root) {
      const ta = root.querySelector('#composer');
      const sendBtn = root.querySelector('#send');
      const msgsEl = document.getElementById('msgs');

      const syncBtn = () => { sendBtn.disabled = !ta.value.trim(); };
      ta.addEventListener('input', () => {
        syncBtn();
        ta.style.height = 'auto';
        ta.style.height = `${Math.min(120, ta.scrollHeight)}px`;
      });
      ta.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
      });
      sendBtn.onclick = send;
      root.querySelector('#attach').onclick = () => { haptic(); openAttachSheet(key, sendMedia); };

      let typingTimer = null;

      function showTyping(on) {
        const t = document.getElementById('typing');
        if (!t) return;
        clearTimeout(typingTimer);
        t.hidden = !on;
        if (on) {
          scrollToBottom();
          typingTimer = setTimeout(() => { t.hidden = true; }, 90000);
        }
      }

      function makeTypingNode() {
        const wrap = document.createElement('div');
        wrap.className = 'msg typing';
        wrap.id = 'typing';
        wrap.innerHTML = `${avatarHTML(userAvatar(app?.overview?.selfId), name, 'msg-avatar')}
          <div class="msg-col"><div class="bubble typing-bubble"><i></i><i></i><i></i></div></div>`;
        return wrap;
      }

      async function refresh() {
        try {
          const d = isLocal
            ? await req(`/local/messages?limit=${MSG_LIMIT}`)
            : await req(`/chats/${flat}/messages?limit=${MSG_LIMIT}`);
          const box = document.getElementById('msgs');
          if (!box || !d?.messages) return;
          const typing = document.getElementById('typing');
          const wasTyping = typing ? !typing.hidden : false;
          const view = document.getElementById('view');
          const atBottom = isNearBottom();
          const keepTop = view ? view.scrollTop : 0;
          box.innerHTML = renderMessages(d.messages, key.startsWith('group:'));
          if (wasTyping) box.appendChild(makeTypingNode());
          bindAvatars(box);
          // 在底部就跟着新消息走；翻着旧记录时保持原位，别把人拽走
          if (atBottom) scrollToBottom(false);
          else if (view) view.scrollTop = keepTop;
        } catch { /* ignore */ }
      }

      async function send() {
        const text = ta.value.trim();
        if (!text) return;
        sendBtn.disabled = true;
        ta.value = '';
        ta.style.height = 'auto';
        haptic();
        optimistic({ senderId: isLocal ? 'me' : app?.overview?.ownerQQ, senderName: '我', text });
        showTyping(true);
        try {
          if (isLocal) await req('/local/send', { method: 'POST', body: { text } });
          else await req('/say', { method: 'POST', body: { chatKey: key, text } });
          setTimeout(refresh, 600);
        } catch (error) {
          toast(error?.message || '发送失败', 'error');
          showTyping(false);
          sendBtn.disabled = false;
          ta.value = text;
        }
      }

      /** 先把这条画上去，不等服务器往返 */
      function optimistic(msg) {
        const box = document.getElementById('msgs');
        if (!box) return;
        const holder = document.createElement('div');
        holder.innerHTML = bubble({ self: false, ts: Date.now(), ...msg }, false);
        const node = holder.firstElementChild;
        if (node) { box.appendChild(node); bindAvatars(node); }
        scrollToBottom();
      }

      /** 发媒体：上传 → 发送 → 刷新 */
      async function sendMedia(file, kindHint) {
        if (!file) return;
        if (file.size > 16 * 1024 * 1024) { toast('文件太大（上限 16MB）', 'error'); return; }
        toast('正在上传…');
        try {
          const dataUrl = await readAsDataURL(file);
          const up = await req('/upload', { method: 'POST', body: { data: dataUrl }, timeout: 90000 });
          const media = [{ kind: kindHint || up.kind, url: up.url, file: up.name }];
          optimistic({ senderId: isLocal ? 'me' : app?.overview?.ownerQQ, senderName: '我', text: '', media });
          showTyping(true);
          if (isLocal) await req('/local/send', { method: 'POST', body: { text: '', media } });
          else await req('/say', { method: 'POST', body: { chatKey: key, text: '', media } });
          setTimeout(refresh, 800);
        } catch (error) {
          toast(error?.message || '发送失败', 'error');
        }
      }

      showTypingGlobal = showTyping;
      refreshGlobal = refresh;

      // 图片加载完会把内容撑高，补一次贴底（只在刚进来的几秒内）
      const mountedAt = Date.now();
      msgsEl?.addEventListener('load', () => {
        if (Date.now() - mountedAt < 5000) scrollToBottom(false);
      }, true);

      // 图片点一下：收藏成表情
      msgsEl?.addEventListener('click', (e) => {
        const img = e.target.closest?.('img');
        if (!img) return;
        if (img.dataset.sticker) { toast('这已经是你的表情了'); return; }
        const url = img.dataset.imgUrl || img.getAttribute('src') || '';
        if (url) openImageActions(url, img.dataset.imgFile || '');
      });

      // 长按气泡：复制 / 收藏 / 删除
      let pressTimer = null;
      const startPress = (e) => {
        const bubbleEl = e.target.closest?.('.bubble');
        if (!bubbleEl || e.target.closest('img,video,audio')) return;
        clearTimeout(pressTimer);
        pressTimer = setTimeout(() => {
          pressTimer = null;
          haptic();
          openMessageActions(bubbleEl, key);
        }, 480);
      };
      const cancelPress = () => clearTimeout(pressTimer);
      msgsEl?.addEventListener('touchstart', startPress, { passive: true });
      ['touchend', 'touchmove', 'touchcancel'].forEach((ev) => msgsEl?.addEventListener(ev, cancelPress, { passive: true }));
      msgsEl?.addEventListener('contextmenu', (e) => {
        const bubbleEl = e.target.closest?.('.bubble');
        if (!bubbleEl) return;
        e.preventDefault();
        openMessageActions(bubbleEl, key);
      });

      bindAvatars(root);
      requestAnimationFrame(() => scrollToBottom(false));
      if (Number(meta.unread) > 0 && !isLocal) {
        req(`/chats/${flat}/mark-read`, { method: 'POST' }).catch(() => {});
      }
    },
    onEvent(evt) {
      // 服务端已统一发对象，这里再宽容一层：万一是老格式的字符串也不至于判断失效
      const evtKey = typeof evt.data === 'string' ? evt.data : evt.data?.chatKey;
      const sameChat = evtKey === key;
      if (evt.event === 'session-start' && sameChat) { showTypingGlobal(true); return; }
      if (evt.event === 'session-end' && sameChat) { showTypingGlobal(false); refreshGlobal(); return; }
      if (evt.event === 'chat-update' && (!evt.data?.chatKey || sameChat)) { refreshGlobal(); return; }
      if (evt.event === 'reconnect') reloadView();
    }
  };
}

/* ── 附件面板 ────────────────────────────────────────────────────────── */
function readAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('读文件失败'));
    reader.readAsDataURL(file);
  });
}

function pickFile(accept, capture) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    if (capture) input.setAttribute('capture', capture);
    input.style.display = 'none';
    document.body.appendChild(input);
    input.onchange = () => {
      const f = input.files?.[0] || null;
      input.remove();
      resolve(f);
    };
    setTimeout(() => { try { input.remove(); } catch { /* ignore */ } }, 120000);
    input.click();
  });
}

async function openAttachSheet(chatKey, sendMedia) {
  const wrap = document.getElementById('sheet');
  if (!wrap) return;

  const items = [
    { v: 'sticker', icon: 'smile', label: '表情', tone: 'orange' },
    { v: 'album', icon: 'image', label: '相册', tone: 'blue' },
    { v: 'camera', icon: 'camera', label: '拍照', tone: 'green' },
    { v: 'video', icon: 'video', label: '视频', tone: 'purple' },
    { v: 'voice', icon: 'mic', label: '语音', tone: 'red' }
  ];

  wrap.innerHTML = `<div class="sheet">
    <div class="sheet-title">发点什么</div>
    <div class="attach-grid">
      ${items.map((it) => `<button class="attach-item" data-v="${it.v}">
        <span class="attach-ico ${it.tone}">${icon(it.icon, 22)}</span>
        <span>${it.label}</span>
      </button>`).join('')}
    </div>
  </div>`;
  wrap.hidden = false;

  const close = () => { wrap.hidden = true; wrap.innerHTML = ''; wrap.onclick = null; };
  wrap.onclick = (e) => { if (e.target === wrap) close(); };

  wrap.querySelectorAll('[data-v]').forEach((btn) => {
    btn.onclick = async () => {
      const v = btn.dataset.v;
      close();
      if (v === 'sticker') { openStickerPanel(chatKey); return; }
      if (v === 'album') { const f = await pickFile('image/*'); if (f) sendMedia(f, 'image'); return; }
      if (v === 'camera') { const f = await pickFile('image/*', 'environment'); if (f) sendMedia(f, 'image'); return; }
      if (v === 'video') { const f = await pickFile('video/*'); if (f) sendMedia(f, 'video'); return; }
      if (v === 'voice') { const f = await pickFile('audio/*'); if (f) sendMedia(f, 'voice'); }
    };
  });
}

/* ── 消息操作 ────────────────────────────────────────────────────────── */
async function openMessageActions(bubbleEl, chatKey) {
  const id = Number(bubbleEl.dataset.mid) || 0;
  const text = bubbleEl.dataset.text || '';
  const ts = Number(bubbleEl.dataset.ts) || 0;
  const senderName = bubbleEl.dataset.name || '';

  const choice = await sheet({
    title: clip(text || '这条消息', 28),
    actions: [
      { label: '复制', value: 'copy' },
      { label: '收藏', value: 'star' },
      { label: '删除', type: 'danger', value: 'delete' }
    ]
  });
  if (!choice) return;

  if (choice === 'copy') { copyText(text); return; }

  if (choice === 'star') {
    try {
      await req('/message/star', { method: 'POST', body: { chatKey, messageId: id, text, senderName, ts } });
      toast('已收藏', 'success');
    } catch (e) { toast(e?.message || '收藏失败', 'error'); }
    return;
  }

  if (choice === 'delete') {
    const ok = await confirmSheet('删除这条消息？', '只删本地存档，QQ 里的记录不受影响。', '删除', true);
    if (!ok) return;
    try {
      await req('/message/delete', { method: 'POST', body: { chatKey, ids: [id] } });
      toast('已删除', 'success');
      reloadView();
    } catch (e) { toast(e?.message || '删除失败', 'error'); }
  }
}

/* ── 会话操作 ────────────────────────────────────────────────────────── */
async function openChatActions(chatKey) {
  const isLocal = chatKey === LOCAL_CHAT;
  const pins = (await req('/pins').catch(() => ({ pins: {} })))?.pins || {};
  const pinned = Boolean(pins[chatKey]);

  const choice = await sheet({
    title: peerOf(chatKey, peerCtx('')).name,
    actions: [
      { label: pinned ? '取消置顶' : '置顶会话', value: 'pin' },
      ...(isLocal ? [] : [{ label: '标为已读', value: 'read' }, { label: '清空聊天记录', value: 'clear' }]),
      { label: isLocal ? '清空本机对话' : '删除会话', type: 'danger', value: 'delete' }
    ]
  });
  if (!choice) return;

  try {
    if (choice === 'pin') {
      await req('/chat/pin', { method: 'POST', body: { chatKey, on: !pinned } });
      toast(pinned ? '已取消置顶' : '已置顶', 'success');
      reloadView();
    } else if (choice === 'read') {
      await req(`/chats/${chatKey.replace(':', '_')}/mark-read`, { method: 'POST' });
      toast('已标为已读', 'success');
      reloadView();
    } else if (choice === 'clear') {
      const ok = await confirmSheet('清空聊天记录？', '会删掉这个会话的全部本地存档，记忆不受影响。', '清空', true);
      if (!ok) return;
      await req(`/chats/${chatKey.replace(':', '_')}/clear`, { method: 'POST' });
      toast('已清空', 'success');
      reloadView();
    } else if (choice === 'delete') {
      const ok = await confirmSheet(
        isLocal ? '清空本机对话？' : '删除这个会话？',
        '消息、置顶、收藏记录都会一起删掉，不可恢复。',
        '删除', true
      );
      if (!ok) return;
      await req('/chat/delete', { method: 'POST', body: { chatKey } });
      toast('已删除', 'success');
      location.hash = '#/chats';
    }
  } catch (e) {
    toast(e?.message || '操作失败', 'error');
  }
}

/* ── 表情 ────────────────────────────────────────────────────────────── */
function stickerSrc(id) {
  return `${baseURL()}/api/m/stickers/${encodeURIComponent(id)}/image?mt=${encodeURIComponent(store.token)}`;
}

async function openStickerPanel(chatKey) {
  const wrap = document.getElementById('sheet');
  if (!wrap) return;
  wrap.innerHTML = `<div class="sheet">
    <div class="sheet-title">表情</div>
    <div class="sheet-desc">点一下，她就把这个表情发出来</div>
    <div class="sticker-grid" id="sticker-grid">
      <div class="empty" style="grid-column:1/-1;padding:34px 0">正在读表情库…</div>
    </div>
  </div>`;
  wrap.hidden = false;

  const close = () => { wrap.hidden = true; wrap.innerHTML = ''; wrap.onclick = null; };
  wrap.onclick = (e) => { if (e.target === wrap) close(); };

  const grid = wrap.querySelector('#sticker-grid');
  const data = await req('/stickers?limit=200').catch((e) => ({ error: e?.message }));
  const list = data?.stickers || [];

  if (!list.length) {
    grid.innerHTML = `<div class="empty" style="grid-column:1/-1;padding:30px 8px">
      <div class="empty-title">还没有能用的表情</div>
      <div class="empty-desc">${data?.error ? esc(data.error) : '在聊天里点一下图片，就能收藏成表情'}</div>
    </div>`;
    return;
  }

  grid.innerHTML = list.map((s) => `<button class="sticker-item" data-sid="${esc(s.id)}" title="${esc(s.desc || '')}">
      <img src="${esc(stickerSrc(s.id))}" alt="${esc(s.desc || '表情')}" loading="lazy" />
    </button>`).join('');

  const broken = Number(data?.total || 0) - list.length;
  if (broken > 0) {
    grid.insertAdjacentHTML('afterend', `<div class="tiny faint center" style="padding:0 16px 10px;line-height:1.6">
      表情库共 ${Number(data.total)} 个，其中 ${broken} 个的图片找不到了（数据目录搬过家）。<br>
      机器人连上 QQ 后会自动同步回来，也可以点聊天里的图片重新收藏。
    </div>`);
  }

  grid.querySelectorAll('[data-sid]').forEach((btn) => {
    btn.onclick = async () => {
      const sid = btn.dataset.sid;
      btn.style.opacity = '.35';
      try {
        await req('/stickers/send', { method: 'POST', body: { chatKey, stickerId: sid } });
        close();
        haptic();
      } catch (error) {
        btn.style.opacity = '';
        toast(error?.message || '发表情失败', 'error');
      }
    };
  });
}

async function openImageActions(url, file) {
  const r = await sheet({
    title: '这张图',
    desc: '收藏后就能在表情面板里直接发',
    body: url ? `<div style="padding:0 16px 8px"><img src="${esc(url)}" alt="" style="max-width:100%;border-radius:8px;display:block;margin:0 auto" referrerpolicy="no-referrer" /></div>` : '',
    actions: [
      { label: '取消', value: null },
      { label: '收藏成表情', type: 'primary', value: 'collect' }
    ]
  });
  if (r !== 'collect') return;

  const noteR = await formSheet({
    title: '给它起个名字',
    desc: '方便以后在表情库里找到（可留空）',
    body: `<div class="field"><input id="sticker-note" class="input" maxlength="20" placeholder="比如：猫脑过载" /></div>`,
    actions: [{ label: '跳过', value: 'skip' }, { label: '收藏', type: 'primary', value: 'ok' }]
  });
  if (!noteR) return;

  toast('正在收藏…');
  try {
    const res = await req('/stickers/collect', {
      method: 'POST',
      body: { url, file, note: String(noteR.values?.['sticker-note'] || '').trim() }
    });
    toast(res?.note || '已收藏', 'success');
  } catch (error) {
    toast(error?.message || '收藏失败', 'error');
  }
}

/* ── 渲染 ────────────────────────────────────────────────────────────── */
function renderMessages(list, showName = false) {
  let lastTs = 0;
  let lastDay = '';
  const out = [];
  for (const m of list) {
    const ts = Number(m.ts) || 0;
    const day = fmtDay(ts);
    const gap = ts - lastTs;
    if (day !== lastDay || gap > 5 * 60 * 1000) {
      out.push(`<div class="day-divider">${esc(day === lastDay ? fmtTime(ts) : `${day} ${fmtTime(ts)}`)}</div>`);
      lastDay = day;
    }
    lastTs = ts;
    out.push(bubble(m, showName));
  }
  return out.join('');
}

function bubble(m, showName = false) {
  const isBot = Boolean(m.self);
  const ownerQQ = String(app?.overview?.ownerQQ || '');
  // 本机对话里自己的消息 senderId 是 'me'；QQ 会话里则是主人 QQ 号
  const isMe = String(m.senderId) === 'me'
    ? true
    : (ownerQQ ? (!isBot && String(m.senderId) === ownerQQ) : isBot);

  const botName = app?.overview?.selfName || '她';
  const name = isBot ? botName : (m.senderName || m.senderId || '群友');
  const url = isBot ? userAvatar(app?.overview?.selfId)
    : userAvatar(String(m.senderId) === 'me' ? app?.overview?.ownerQQ : m.senderId);

  const media = Array.isArray(m.media) ? m.media : [];
  const images = media.filter((x) => x.kind === 'image' && x.url);
  const videos = media.filter((x) => x.kind === 'video' && x.url);
  const voices = media.filter((x) => x.kind === 'voice' && x.url);
  const stickers = media.filter((x) => x.kind === 'sticker' && x.stickerId);
  const others = media.filter((x) => !['image', 'video', 'voice', 'sticker'].includes(x.kind));

  const mediaHTML = [
    ...images.slice(0, 3).map((x) => `<img src="${esc(mediaUrl(x.url))}" alt="图片" loading="lazy" referrerpolicy="no-referrer"
      data-img-url="${esc(mediaUrl(x.url))}" data-img-file="${esc(x.file || '')}" />`),
    ...videos.slice(0, 1).map((x) => `<video src="${esc(mediaUrl(x.url))}" controls playsinline preload="metadata"></video>`),
    ...voices.slice(0, 1).map((x) => `<audio src="${esc(mediaUrl(x.url))}" controls preload="none"></audio>`),
    ...stickers.slice(0, 1).map((x) => `<img src="${esc(stickerSrc(x.stickerId))}" alt="表情" loading="lazy"
      data-sticker="${esc(x.stickerId)}" />`)
  ].join('');

  const otherHTML = others.length
    ? `<div class="tiny faint mt-4">${others.map((x) => `[${esc(x.kind)}]`).join(' ')}</div>`
    : '';

  const raw = String(m.text || '').trim();
  const placeholderOnly = /^(\[(图片|表情|视频|语音|文件|动画表情)\]\s*)+$/.test(raw);
  const stickerLabel = /^\[表情包:.*\]$/.test(raw);
  const text = ((images.length || videos.length || voices.length) && placeholderOnly) || (stickers.length && stickerLabel)
    ? '' : raw;

  const hasBubble = Boolean(text || mediaHTML);
  const id = Number(m.id) || 0;

  return `<div class="msg ${isMe ? 'self' : ''}">
    ${avatarHTML(url, name, 'msg-avatar')}
    <div class="msg-col">
      ${(!isMe && showName) ? `<div class="msg-name">${esc(name)}</div>` : ''}
      ${hasBubble ? `<div class="bubble" data-mid="${id}" data-text="${esc(raw)}" data-ts="${Number(m.ts) || 0}"
        data-name="${esc(name)}" data-self="${isMe ? '1' : '0'}">${esc(text)}${mediaHTML}${otherHTML}</div>` : ''}
    </div>
  </div>`;
}

/** 媒体地址：上传的走网关（带令牌），外链原样 */
function mediaUrl(u) {
  const s = String(u || '');
  if (s.startsWith('/api/m/')) return `${baseURL()}${s}?mt=${encodeURIComponent(store.token)}`;
  return s;
}

function scrollToBottom(smooth = true) {
  const v = document.getElementById('view');
  if (!v) return;
  v.scrollTo({ top: v.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
}

function isNearBottom() {
  const v = document.getElementById('view');
  if (!v) return true;
  return v.scrollHeight - v.scrollTop - v.clientHeight < 120;
}

/* 事件回调里拿不到 mount 的闭包，用模块级钩子转发到当前详情页 */
let showTypingGlobal = () => {};
let refreshGlobal = () => {};

export default async function chats(ctx) {
  const params = ctx.params || [];
  if (params[0] === 'detail') return detailView(params);
  return listView();
}
