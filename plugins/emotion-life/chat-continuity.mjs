const visible = entry => entry && !entry.recalled && !entry.isPoke;
const body = entry => [entry?.text, entry?.rawText].find(s => typeof s === 'string' && s.trim())?.trim() || '';
const entryKey = entry => entry.id != null ? 'id:' + entry.id : entry.mid != null ? 'mid:' + entry.mid : entry;

export function turnEntries(ctx) {
  if (ctx?.proactive || ctx?.session?.proactive) return [];
  const entries = ctx?.triggerEntries ?? ctx?.session?.trigger ?? ctx?.session?.triggerEntries;
  return Array.isArray(entries) ? entries.filter(e => visible(e) && !e.self) : null;
}

export function currentTurnText(ctx, plainInput = '') {
  const entries = turnEntries(ctx);
  if (entries !== null) return entries.map(body).filter(Boolean).at(-1) || '';
  // Direct hooks may supply a plain input, but never interpret the host's assembled prompt as speech.
  return !ctx?.session && typeof plainInput === 'string' && !/^【|\n【/.test(plainInput) ? plainInput.trim() : '';
}

export function captureChatContinuity(ctx, chatKey, accepts = () => true) {
  const incoming = (turnEntries(ctx) || []).filter(accepts);
  const triggered = new Set(incoming.map(entryKey));
  const history = ctx.store?.recent?.(chatKey, { limit: 40 }) || [];
  const recent = history.filter(e => visible(e) && accepts(e) && e.read !== false && !triggered.has(entryKey(e)) && body(e)).slice(-5);
  const trigger = incoming.filter(body).slice(-3);
  const ordered = [...recent, ...trigger].sort((a, b) => {
    return Number.isSafeInteger(a.id) && Number.isSafeInteger(b.id) ? a.id - b.id
      : a.ts && b.ts ? Number(a.ts) - Number(b.ts) : 0;
  });
  const lines = ordered.map(e => ({
    text: body(e).replace(/\s+/g, ' ').slice(0, e === trigger.at(-1) ? 260 : 140),
    ts: Number(e.ts) || 0, self: !!e.self, character: e.character || '',
    name: String(e.senderName || '').slice(0, 24), incoming: triggered.has(entryKey(e)),
  }));
  return { chatKey, character: ctx.character || '', lines };
}

export function renderChatContinuity(context, modeled = [], nameOf = id => id) {
  if (!context?.lines?.length && !modeled.length) return '';
  const lines = (context?.lines || []).map(e => {
    const label = e.self ? (e.character && e.character !== context.character ? `其他角色（${nameOf(e.character)}）` : e.character ? '你已发出' : '本账号已发出（旧记录无角色标签）')
      : e.incoming ? (context.chatKey.startsWith('group:') && e.name ? `本轮·${e.name}` : '对方本轮') : (context.chatKey.startsWith('group:') && e.name ? e.name : '对方');
    const at = e.ts > 0 ? new Date(e.ts) : null;
    const clock = at && Number.isFinite(at.getTime()) ? `（${at.getMonth() + 1}/${at.getDate()} ${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')}）` : '';
    return `${label}${clock}：${JSON.stringify(e.text)}`;
  });
  return [
    '【本会话最近的原话与当前状态】',
    '原话从旧到新。先承接对方本轮的意思和你已发出的上文：谁在做什么、还在做还是已经停下、刚纠正了什么。原话所说的事仍要分清事实、打算、引用、玩笑和虚构。其他角色的发言不算你的经历。',
    ...lines,
    ...(modeled.length ? ['当前已记录的角色状态（工具有新结果时以新结果为准）：', ...modeled] : []),
    '当前对话中明确的纠正、实际工具结果和已确认的场景优先于旧摘要、独白、旧计划及日程背景。若你刚说正在做某件事，先承接它；如有后续的可信变化，用一句交代什么时候、怎么变的。没依据就别另起活动、换地点、重开已经结束的事或猜测完成。与当前话题无关的私密状态不主动提起。',
  ].join('\n');
}
