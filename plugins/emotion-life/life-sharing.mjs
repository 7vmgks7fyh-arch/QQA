// Pure state-only sharing outbox. Persist state.lifeSharing BEFORE sending a claimed item.
// Feed registered life events, not proposed activities or model-generated delivery results.
// inner-world owns send policy/transport; this module never sends, schedules, or invents text.
const HOUR = 60 * 60 * 1000;
const DEFAULT_MAX_AGE = 6 * HOUR;
const DEFAULT_CLAIM_TTL = 5 * 60 * 1000;
const DEFAULT_MAX_ATTEMPTS = 3;
const clone = value => JSON.parse(JSON.stringify(value));
const owns = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
const put = (object, key, value) => Object.defineProperty(object, key, { value, enumerable: true, configurable: true, writable: true });
const duration = (value, fallback) => Number.isFinite(value) && value >= 0 ? value : fallback;
function clock(now) {
  if (!Number.isFinite(now)) throw new TypeError('now must be a finite epoch millisecond number');
  return now;
}
function ensure(state) {
  if (!state || typeof state !== 'object') throw new TypeError('state must be an object');
  const sharing = state.lifeSharing ||= { schema: 1, queue: [], receipts: {} };
  sharing.queue ||= [];
  sharing.receipts ||= {};
  return sharing;
}
function receipt(sharing, item, now) {
  // Never prune these event IDs: replaying the upstream event log must remain idempotent.
  put(sharing.receipts, item.eventId, {
    id: item.id, eventId: item.eventId, status: item.status, attempts: item.attempts,
    at: now, sentAt: item.sentAt ?? null, error: item.error ?? null,
    reason: item.reason ?? null, uncertainAt: item.uncertainAt ?? null,
  });
}
function importance(event) {
  const kind = event.type.toLowerCase().split(/[.:/_-]/).at(-1);
  const base = ({ result: 90, outcome: 90, completed: 85, blocked: 80, recovered: 75,
    progress: 50, resumed: 35, paused: 30, started: 10 })[kind] ?? 20;
  const affect = typeof event.affect === 'number' ? [event.affect]
    : event.affect && typeof event.affect === 'object' ? Object.values(event.affect) : [];
  const magnitude = Math.max(0, ...affect.filter(Number.isFinite).map(Math.abs));
  return Math.min(100, base + Math.min(20, magnitude));
}
function validEvent(event) {
  return event && typeof event.id === 'string' && event.id.trim() && Number.isFinite(event.at)
    && typeof event.type === 'string' && event.type.trim() && typeof event.text === 'string'
    && event.text.trim() && typeof event.simulated === 'boolean';
}
function ageQueue(sharing, now, maxAge = DEFAULT_MAX_AGE) {
  for (const item of sharing.queue) {
    if (item.status === 'claimed' && now >= item.claimExpiresAt) {
      item.status = 'uncertain'; item.uncertainAt = now; item.reason = 'claim-expired';
      receipt(sharing, item, now);
    }
    // Claims/uncertain delivery must survive expiry for eventual reconciliation.
    if (['pending', 'failed'].includes(item.status) && !item.terminal
      && now > Math.min(item.expiresAt, item.event.at + maxAge)) {
      item.status = 'failed'; item.terminal = true; item.reason = 'stale';
      receipt(sharing, item, now);
    }
  }
}

/** Append exact event snapshots once. All times/durations are epoch milliseconds/ms. */
export function enqueueLifeShares(state, events, { now = Date.now() } = {}) {
  clock(now);
  const sharing = ensure(state), enqueued = [], duplicates = [], ignored = [];
  if (!Array.isArray(events)) throw new TypeError('events must be an array');
  const known = new Set(sharing.queue.map(item => item.eventId));
  for (const event of events) {
    if (!validEvent(event)) { ignored.push(event?.id ?? null); continue; }
    if (known.has(event.id) || owns(sharing.receipts, event.id)) { duplicates.push(event.id); continue; }
    const saved = clone(event);
    const item = { id: `life-share:${event.id}`, eventId: event.id, source: 'emotion-life.life-event',
      event: saved, text: saved.text, simulated: saved.simulated,
      status: 'pending', salience: importance(saved), attempts: 0, maxAttempts: DEFAULT_MAX_ATTEMPTS,
      enqueuedAt: now, expiresAt: saved.at + DEFAULT_MAX_AGE, nextAttemptAt: now, terminal: false };
    sharing.queue.push(item); known.add(event.id); receipt(sharing, item, now);
    enqueued.push(item.id);
  }
  ageQueue(sharing, now);
  return { enqueued, duplicates, ignored };
}

/** Claim one eligible item, or null. Save the claim before handing it to transport.
 * maxAge can shorten freshness, never revive an expired event. Set minSalience explicitly
 * to opt into mundane starts. Failed attempts use bounded backoff; uncertainty never retries.
 */
export function nextLifeShare(state, { now = Date.now(), maxAge = DEFAULT_MAX_AGE,
  minSalience = 40, claimTtl = DEFAULT_CLAIM_TTL, maxAttempts = DEFAULT_MAX_ATTEMPTS } = {}) {
  clock(now);
  const sharing = ensure(state);
  ageQueue(sharing, now, duration(maxAge, DEFAULT_MAX_AGE));
  if (sharing.queue.some(item => item.status === 'claimed')) return null;
  const limit = Number.isInteger(maxAttempts) && maxAttempts > 0 ? Math.min(maxAttempts, DEFAULT_MAX_ATTEMPTS) : DEFAULT_MAX_ATTEMPTS;
  const candidates = sharing.queue.filter(item => ['pending', 'failed'].includes(item.status)
    && !item.terminal && item.attempts < Math.min(limit, item.maxAttempts)
    && item.nextAttemptAt <= now && item.event.at <= now && item.salience >= minSalience);
  candidates.sort((a, b) => b.salience - a.salience || a.event.at - b.event.at || a.id.localeCompare(b.id));
  const item = candidates[0];
  if (!item) return null;
  item.status = 'claimed'; item.attempts += 1; item.claimedAt = now;
  item.maxAttempts = Math.min(limit, item.maxAttempts);
  item.claimExpiresAt = now + duration(claimTtl, DEFAULT_CLAIM_TTL);
  item.reason = null; item.error = null;
  receipt(sharing, item, now);
  return clone(item);
}

/** Settle only an attempted item. sent is a confirmed receipt, not generated narrative.
 * uncertain -> failed requires reconciled:true (confirmed NOT delivered), then bounded retry.
 * A confirmed sent receipt is monotonic/idempotent; repeated settlements never send twice.
 */
export function settleLifeShare(state, id, { sent = false, uncertain = false,
  now = Date.now(), error = null, reconciled = false, dismissed = false, retryDelay = 60 * 1000 } = {}) {
  clock(now);
  const sharing = ensure(state), item = sharing.queue.find(entry => entry.id === id);
  if (!item) return null;
  if (item.status === 'sent') return clone(item);
  if (!['claimed', 'uncertain', 'failed'].includes(item.status) || item.attempts === 0) return clone(item);
  if (dismissed && item.status === 'uncertain') {item.status='cancelled';item.terminal=true;item.reason='operator-dismiss-unknown';item.reconciledAt=now;receipt(sharing,item,now);return clone(item);}
  if (sent && uncertain) throw new TypeError('sent and uncertain are mutually exclusive');
  if (item.status === 'uncertain' && !sent && !uncertain && !reconciled) return clone(item);
  if (sent) {
    item.status = 'sent'; item.sentAt = now; item.terminal = true; item.reason = 'confirmed-sent'; item.error = null;
  } else if (uncertain) {
    item.status = 'uncertain'; item.uncertainAt ??= now; item.reason = 'delivery-uncertain';
    item.error = error == null ? null : String(error);
  } else {
    // Duplicate definitive failure receipts must not keep moving the retry window.
    if (item.status === 'failed') return clone(item);
    item.status = 'failed'; item.failedAt = now;
    item.error = error == null ? null : String(error);
    item.terminal = item.attempts >= item.maxAttempts || now > item.expiresAt;
    item.reason = now > item.expiresAt ? 'stale' : item.terminal ? 'attempts-exhausted' : 'delivery-failed';
    item.nextAttemptAt = now + duration(retryDelay, 60 * 1000) * 2 ** (item.attempts - 1);
    if (reconciled) item.reconciledAt = now;
  }
  receipt(sharing, item, now);
  return clone(item);
}

/** Explicit startup recovery: any pre-crash claim may have reached transport. */
export function recoverLifeShares(state, { now = Date.now() } = {}) {
  clock(now);
  const sharing = ensure(state), recovered = [];
  for (const item of sharing.queue) {
    if (item.status === 'claimed') {
      item.status = 'uncertain'; item.uncertainAt = now; item.reason = 'restart-reconciliation-required';
      receipt(sharing, item, now); recovered.push(item.id);
    }
  }
  ageQueue(sharing, now);
  return { recovered, snapshot: sharingSnapshot(state, { now }) };
}

/** Detached, read-only view. Does not initialize, expire, claim, or mutate state. */
export function sharingSnapshot(state, { now = Date.now() } = {}) {
  clock(now);
  const sharing = state?.lifeSharing, queue = sharing?.queue || [];
  const counts = { pending: 0, claimed: 0, sent: 0, uncertain: 0, failed: 0 };
  for (const item of queue) if (owns(counts, item.status)) counts[item.status] += 1;
  return { schema: 1, at: now, counts, queue: queue.map(item => ({ ...clone(item),
    ageMs: Math.max(0, now - item.event.at), stale: now > item.expiresAt })),
    receipts: clone(sharing?.receipts || {}),
    rule: 'Share registered source content only; simulated remains simulated. No questions debt or silence guilt. Persist claims before send; reconcile uncertain deliveries.' };
}
