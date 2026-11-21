'use strict';
// 对话层只读真实存档；执行日志仍可展开查看。发送复用后端白名单检查，不自动重试。
const journalArchiveCache = new Map();
const journalArchiveRequests = new Map();
const journalDrafts = new Map();
const journalManualMessages = new Map();
let journalComposerChat = '';
let journalSending = false;
function journalChatPath(key) { const m = /^(private|group):(\d+)$/.exec(String(key || '')); return m ? `${m[1]}_${m[2]}` : null; }
function journalBubble(text, name, time, outgoing, note = '') {
  return `<article class="journal-msg ${outgoing ? 'journal-outgoing' : 'journal-incoming'}"><span class="journal-msg-avatar" aria-hidden="true">${outgoing ? '鲸' : esc(Array.from(name)[0] || '聊')}</span><div class="journal-msg-content"><div class="journal-msg-label">${esc(name)} <time>${esc(time || '')}</time></div><div class="journal-msg-bubble">${esc(text)}</div>${note ? `<div class="journal-msg-note">${esc(note)}</div>` : ''}</div></article>`;
}
function journalConversationHTML(s) {
  const cached = journalArchiveCache.get(s.id);
  const incoming = cached?.messages || [];
  const name = formatChatTitle(s.chatKey, chatNameOf(s.chatKey));
  const html = [`<div class="journal-timeline">${esc(new Date(s.startedAt).toLocaleString('zh-CN'))} · 本次会话</div>`];
  if (incoming.length) {
    for (const msg of incoming) html.push(journalBubble(msg.text || (msg.media?.length ? '［附件消息，请到存档查看］' : '［空文本］'), msg.senderName || name, fmtClock(msg.ts), false, '触发时间附近的真实存档 · 非逐条触发归因'));
  } else if (s.triggerSummary || s.trigger) {
    html.push(journalBubble(s.triggerSummary || s.trigger, name, fmtClock(s.startedAt), false, '触发摘要（非完整原文）'));
  } else html.push('<p class="journal-conversation-empty">此会话没有可显示的触发文本</p>');
  for (const sent of s.sent || []) html.push(journalBubble(sent.text || '［非文本消息］', '小鲸鱼', sent.at || '', true, '✓ 已发送到 QQ'));
  for (const msg of journalManualMessages.get(s.id) || []) html.push(journalBubble(msg.text, '手动回复 · 机器人身份', fmtClock(msg.ts), true, '✓ 服务端确认发送成功'));
  if (!(s.sent || []).length) html.push(`<p class="journal-conversation-empty">${['running','waiting'].includes(s.status) ? '正在等待机器人回复…' : '本次会话没有已发送回复'}</p>`);
  return `<div class="journal-conversation">${html.join('')}</div>`;
}
function loadJournalArchive(s) {
  if (!journalChatPath(s.chatKey) || journalArchiveCache.has(s.id) || journalArchiveRequests.has(s.id)) return;
  const request = api(`/api/chats/${journalChatPath(s.chatKey)}/messages?limit=3000`).then(data => {
    // 不把该联系人的其他日期消息混进当前运行，摘要仍作为无匹配时的回退。
    const start = Number(s.startedAt);
    const messages = (data.messages || []).filter(m => !m.self && Number(m.ts) >= start - 60000 && Number(m.ts) <= start).sort((a,b) => Number(a.ts) - Number(b.ts)).slice(-1);
    journalArchiveCache.set(s.id, { messages });
    if (state.currentSessionId === s.id && state.tab === 'sessions') { lastDetailFp = null; renderSessionDetail(state.sessionDetail || s); }
  }).catch(() => { journalArchiveCache.set(s.id, { messages: [] }); }).finally(() => journalArchiveRequests.delete(s.id));
  journalArchiveRequests.set(s.id, request);
}
function syncJournalComposer(s) {
  const form = $('#journal-composer'), input = $('#journal-message');
  if (!form || !input) return;
  if (journalComposerChat !== s.chatKey) {
    if (journalComposerChat) journalDrafts.set(journalComposerChat, input.value);
    journalComposerChat = s.chatKey || '';
    input.value = journalDrafts.get(journalComposerChat) || '';
    $('#journal-send-status').textContent = 'Ctrl / ⌘ + Enter 发送；发送前需确认收件人';
  }
  form.hidden = !journalChatPath(s.chatKey);
  $('#journal-send-target').textContent = `收件人：${formatChatTitle(s.chatKey, chatNameOf(s.chatKey))} · ${s.chatKey} · 机器人身份`;
  $('#journal-send-btn').disabled = journalSending;
}
$('#journal-message')?.addEventListener('input', e => journalDrafts.set(journalComposerChat, e.target.value));
$('#journal-message')?.addEventListener('keydown', e => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) { e.preventDefault(); $('#journal-composer').requestSubmit(); }
});
$('#journal-composer')?.addEventListener('submit', async event => {
  event.preventDefault();
  const s = state.sessionDetail, input = $('#journal-message'), status = $('#journal-send-status');
  if (journalSending || !s || s.id !== state.currentSessionId || !journalChatPath(s.chatKey)) return;
  const text = input.value.trim();
  if (!text) { status.textContent = '请先填写消息内容'; input.focus(); return; }
  const target = s.chatKey, sessionId = s.id;
  if (!confirm(`确认以机器人身份向 ${formatChatTitle(target, chatNameOf(target))}（${target}）发送这条消息？\n\n${text}\n\n这会真实发送到 QQ，不会触发模型。`)) return;
  journalSending = true; $('#journal-send-btn').disabled = true; status.textContent = '正在发送，请勿重复点击…';
  try {
    const result = await api(`/api/chats/${journalChatPath(target)}/test-send`, {method:'POST',body:JSON.stringify({text})});
    if (result.ok !== true) throw Error(result.error || '服务端未确认发送成功');
    const list = journalManualMessages.get(sessionId) || []; list.push({text,ts:Date.now()}); journalManualMessages.set(sessionId,list);
    if (journalDrafts.get(target)?.trim() === text) journalDrafts.delete(target);
    if (journalComposerChat === target) { if (input.value.trim() === text) input.value = ''; status.textContent = '已发送到 QQ · 不触发模型'; }
    if (state.currentSessionId === sessionId && state.tab === 'sessions') { lastDetailFp = null; renderSessionDetail(state.sessionDetail); }
  } catch (error) {
    if (journalComposerChat === target) status.textContent = `发送未确认：${error.message}。草稿已保留；请核实 QQ 记录后再决定是否重发。`;
  } finally { journalSending = false; $('#journal-send-btn').disabled = false; }
});
