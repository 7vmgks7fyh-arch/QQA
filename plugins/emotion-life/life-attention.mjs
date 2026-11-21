// Pure persisted per-chat policy; the caller owns storage, owner scoping and host unread/retry handling.
// maxDelay/maxDelayMs are milliseconds. No IO, timers, random choice, emotion punishment or send side effects.
// This gate only prioritizes replies; it does not replace the restored conversation classifier.
function explicitTask(text=''){
 const t=String(text).trim();
 if(/^(?:请你|给我|帮我|替我)?(?:抱抱|亲亲|抱一下|亲一下|摸摸|撒娇|陪我聊聊|陪我聊天|哄哄我|陪陪我)[呀啊吧嘛呢~～！!。\s]*$/.test(t))return false;
 return /(?:帮我|请你|替我|麻烦你|给我).{0,30}(?:查|搜|分析|整理|制定|计划|写|做|设置|提醒|记录|记住|修改|修复|创建|生成|打开|发送|下载|找|算)|^(?:请)?(?:实现|修复|修改|创建|执行|设置|生成|下载|搜索|查一下|整理|分析|制定|写一|做一|提醒我)|(?:记住|提醒我|以后记得|到时候记得)|(?:帮我|给我|替我)(?!.*(?:抱抱|亲亲|抱一下|亲一下|摸摸|撒娇))/.test(t);
}

const MINUTE = 60_000;
const DEFAULT_DELAY = 10 * MINUTE;
const MAX_DELAY = 30 * MINUTE;
const SOURCE = 'emotion-life.lifeAttention';
const finite = x => typeof x === 'number' && Number.isFinite(x);
const clone = x => JSON.parse(JSON.stringify(x));
const idsOf = ids => [...new Set((Array.isArray(ids) ? ids : []).filter(x => typeof x === 'string' || finite(x)).map(String).filter(Boolean))];
const unresolved = receipt => receipt.status !== 'delivered';
function clock(now) {
  if (!finite(now) || now < 0) throw new TypeError('now must be a non-negative finite timestamp in milliseconds');
  return now;
}
function options(config = {}) {
  const raw = config.maxDelayMs ?? config.maxDelay;
  return {
    enabled: config.enabled !== false,
    maxDelay: finite(raw) ? Math.max(0, Math.min(MAX_DELAY, raw)) : DEFAULT_DELAY,
    historyLimit: finite(config.historyLimit) ? Math.max(0, Math.min(512, Math.floor(config.historyLimit))) : 128
  };
}

export function createAttentionState() {
  return { schema: 1, source: SOURCE, simulated: true, sourceKind: 'role-simulated', receipts: [], focus: null, lastAt: null, historyLimit: 128 };
}

export function ensureAttentionState(state) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) throw new TypeError('state must be a per-chat object');
  const attention = state.lifeAttention ??= createAttentionState();
  if (!Array.isArray(attention.receipts)) attention.receipts = [];
  attention.schema = 1;
  attention.source = SOURCE;
  attention.simulated = true;
  attention.sourceKind = 'role-simulated';
  attention.focus ??= null;
  attention.historyLimit ??= 128;
  return attention;
}

function trim(attention) {
  const completed = attention.receipts.filter(r => !unresolved(r));
  const keep = new Set((attention.historyLimit > 0 ? completed.slice(-attention.historyLimit) : []).map(r => r.messageId));
  // A zero hot-history limit still retains every unresolved receipt.
  attention.receipts = attention.receipts.filter(r => unresolved(r) || (attention.historyLimit > 0 && keep.has(r.messageId)));
}
function release(attention, now, reason) {
  if (attention.focus && attention.focus.releasedAt == null) {
    attention.focus.releasedAt = now;
    attention.focus.releaseReason = reason;
  }
  for (const receipt of attention.receipts) if (unresolved(receipt)) {
    receipt.status = 'ready';
    receipt.deferUntil = null;
    receipt.reason = reason;
    receipt.updatedAt = now;
  }
}
function activitySegment(activity, now) {
  if (!activity || activity.status !== 'active' || activity.id == null || String(activity.id) === '' || !finite(activity.startedAt) || activity.startedAt > now || !finite(activity.durationMs) || activity.durationMs <= 0) return null;
  const end = activity.startedAt + activity.durationMs;
  const elapsed = finite(activity.elapsedMs) ? Math.max(0, activity.elapsedMs) : now - activity.startedAt;
  const watermark = finite(activity.updatedAt) ? activity.updatedAt : now;
  if (watermark > now) return null;
  const remaining = activity.durationMs - elapsed - Math.max(0, now - watermark);
  const until = Math.min(end, now + remaining);
  return until > now ? { activityId: String(activity.id), startedAt: activity.startedAt, until } : null;
}
function immediateText(text) {
  const t = String(text ?? '').trim();
  if (/漏回|漏了.{0,3}(?:消息|回复)|没回我|没有回我|怎么不回|为什么不回|急事|紧急|马上|立刻|现在就|救命|urgent|asap|reply now|missed (?:my |the )?(?:message|reply)/iu.test(t)) return 'urgent-request';
  if (explicitTask(t) || /^(?:please\s+)?(?:help me|can you|could you|would you|write|fix|create|send|check|find|explain|remind me)\b/iu.test(t)) return 'explicit-request';
  if (/难过|伤心|委屈|焦虑|孤独|害怕|崩溃|不想活|很痛苦|i (?:feel|am|['’]m) (?:sad|scared|lonely|upset)/iu.test(t)) return 'support-request';
  return null;
}
function result(attention, { now, reason, status, deferUntil = null, messageIds = [] }) {
  const pending = attention.receipts.filter(unresolved);
  const deadline = pending.reduce((end, receipt) => Math.min(end, receipt.deadline), Infinity);
  return { status, reason, deferUntil, messageIds, pendingMessageIds: pending.map(r => r.messageId), deadline: deadline === Infinity ? null : deadline, hostUnread: true, shouldMarkRead: false, simulated: true, source: SOURCE, sourceKind: 'role-simulated', at: now };
}

/** Mutates only state.lifeAttention. Persist it before returning a deferred result to the host. */
export function attentionDecision(state, { now, text = '', messageIds = [], activity = null, urgent = false, lastReplyAt = null, config = {} } = {}) {
  clock(now);
  const attention = ensureAttentionState(state), cfg = options(config), ids = idsOf(messageIds);
  attention.historyLimit = cfg.historyLimit;
  // A backwards wall clock must never extend a persisted delay after restart.
  const backwards = finite(attention.lastAt) && now < attention.lastAt;
  attention.lastAt = Math.max(now, attention.lastAt ?? now);
  for (const messageId of ids) {
    let receipt = attention.receipts.find(r => r.messageId === messageId);
    if (!receipt) {
      receipt = { messageId, firstReceivedAt: now, deadline: now + cfg.maxDelay, status: 'pending', deferUntil: null, updatedAt: now, sourceKind: 'role-simulated' };
      attention.receipts.push(receipt);
    } else if (unresolved(receipt)) {
      // Lowering config shortens a deadline; increasing it never extends the original one.
      receipt.deadline = Math.min(receipt.deadline, receipt.firstReceivedAt + cfg.maxDelay);
    }
  }
  const pending = attention.receipts.filter(unresolved);
  let reason = !cfg.enabled ? 'disabled' : cfg.maxDelay === 0 ? 'zero-delay' : backwards ? 'clock-regression' : urgent ? 'urgent-request' : immediateText(text);
  if (!reason && finite(lastReplyAt) && lastReplyAt <= now && now - lastReplyAt < 5 * MINUTE) reason = 'active-conversation';
  if (!reason && pending.some(r => r.deadline <= now)) reason = 'deadline-due';
  if (!reason && pending.some(r => r.status === 'ready' || r.status === 'retry')) reason = 'pending-release';
  const segment = activitySegment(activity, now);
  if (!reason && !segment) reason = 'no-current-focus';
  if (!reason && !pending.length) reason = ids.length ? 'already-settled' : 'no-message-ids';
  if (reason) {
    release(attention, now, reason);
    trim(attention);
    return result(attention, { now, reason, status: reason === 'already-settled' ? 'settled' : 'ready', messageIds: ids });
  }
  if (!attention.focus || attention.focus.activityId !== segment.activityId) {
    attention.focus = { activityId: segment.activityId, startedAt: segment.startedAt, openedAt: now, until: Math.min(segment.until, now + cfg.maxDelay), releasedAt: null };
  }
  const focus = attention.focus;
  focus.until = Math.min(focus.until, segment.until, focus.openedAt + cfg.maxDelay);
  if (focus.releasedAt != null || focus.until <= now) {
    reason = focus.releasedAt != null ? 'focus-released' : 'focus-ended';
    release(attention, now, reason);
    trim(attention);
    return result(attention, { now, reason, status: 'ready', messageIds: ids });
  }
  const deferUntil = pending.reduce((until, receipt) => Math.min(until, receipt.deadline), focus.until);
  for (const receipt of pending) {
    receipt.status = 'deferred';
    receipt.deferUntil = deferUntil;
    receipt.reason = 'current-focus';
    receipt.updatedAt = now;
  }
  trim(attention);
  return result(attention, { now, reason: 'current-focus', status: 'deferred', deferUntil, messageIds: ids });
}

/** Only actual host delivery is terminal. Technical errors release all pending work for host retries. */
export function settleAttention(state, { messageIds = [], status, now } = {}) {
  clock(now);
  const delivered = ['delivered', 'sent', 'replied'].includes(status);
  const retry = ['error', 'failed', 'retry', 'technical-error', 'released'].includes(status);
  if (!delivered && !retry) throw new TypeError('status must be delivered/sent/replied or error/failed/retry/technical-error/released');
  const attention = ensureAttentionState(state), ids = idsOf(messageIds), wanted = new Set(ids);
  release(attention, now, retry ? 'technical-error' : 'reply-settled');
  let changed = 0;
  for (const receipt of attention.receipts) if (wanted.has(receipt.messageId) && unresolved(receipt)) {
    receipt.status = delivered ? 'delivered' : 'retry';
    receipt.updatedAt = now;
    if (delivered) receipt.settledAt = now;
    changed++;
  }
  attention.lastAt = Math.max(now, attention.lastAt ?? now);
  trim(attention);
  return { ...result(attention, { now, reason: retry ? 'technical-error' : 'reply-settled', status: retry ? 'ready' : 'settled', messageIds: ids }), changed };
}

export function attentionSnapshot(state) {
  const attention = state?.lifeAttention;
  return attention ? clone({ ...attention, pendingCount: attention.receipts.filter(unresolved).length, hostUnread: true, shouldMarkRead: false }) : null;
}
