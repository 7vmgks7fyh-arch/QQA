import test from 'node:test';
import assert from 'node:assert/strict';
import { createAttentionState, ensureAttentionState, attentionDecision, settleAttention, attentionSnapshot } from './life-attention.mjs';

const MINUTE = 60_000;
const T = 1_800_000_000_000;
const active = (overrides = {}) => ({ id: 'reading-1', status: 'active', startedAt: T - MINUTE, updatedAt: T, elapsedMs: MINUTE, durationMs: 60 * MINUTE, ...overrides });
const decide = (state, overrides = {}) => attentionDecision(state, { now: T, text: '窗边的光很好看', messageIds: ['m1'], activity: active(), ...overrides });

test('helpers are persistent, simulated and snapshots are detached', () => {
  const state = {};
  assert.equal(createAttentionState().sourceKind, 'role-simulated');
  assert.equal(ensureAttentionState(state), state.lifeAttention);
  decide(state);
  const snapshot = attentionSnapshot(state);
  assert.equal(snapshot.pendingCount, 1);
  assert.equal(snapshot.source, 'emotion-life.lifeAttention');
  snapshot.receipts[0].deadline = 0;
  assert.notEqual(state.lifeAttention.receipts[0].deadline, 0);
  assert.equal(attentionSnapshot({}), null);
});

test('default deadline and focus survive serialized restart without extension', () => {
  const state = {};
  const first = decide(state);
  assert.equal(first.status, 'deferred');
  assert.equal(first.deferUntil, T + 10 * MINUTE);
  assert.equal(first.hostUnread, true);
  assert.equal(first.shouldMarkRead, false);
  const restored = JSON.parse(JSON.stringify(state));
  const second = decide(restored, { now: T + 4 * MINUTE, messageIds: ['m1', 'm2'] });
  assert.equal(second.deferUntil, first.deferUntil);
  assert.equal(restored.lifeAttention.receipts[0].firstReceivedAt, T);
  assert.equal(restored.lifeAttention.receipts.length, 2);
  const due = decide(restored, { now: T + 10 * MINUTE, messageIds: ['m3'] });
  assert.equal(due.status, 'ready');
  assert.equal(due.reason, 'deadline-due');
  assert.deepEqual(due.pendingMessageIds, ['m1', 'm2', 'm3']);
});

test('later input and config increases never extend original deadline', () => {
  const state = {};
  const first = decide(state, { config: { maxDelay: 2 * MINUTE } });
  const later = decide(state, { now: T + MINUTE, messageIds: ['m2'], config: { maxDelay: 30 * MINUTE } });
  assert.equal(later.deferUntil, first.deferUntil);
  assert.equal(state.lifeAttention.receipts[0].deadline, T + 2 * MINUTE);
  assert.equal(decide(state, { now: T + 2 * MINUTE, config: { maxDelay: 30 * MINUTE } }).status, 'ready');
});

test('urgent and explicit requests interrupt and never re-gate the same focus', () => {
  for (const input of [{ urgent: true }, { text: '紧急，马上回复' }, { text: '你漏回我的消息了' }, { text: '帮我查一下天气' }, { text: 'Please help me fix this' }, { text: '我很难过' }]) {
    const state = {};
    decide(state);
    assert.equal(decide(state, { now: T + MINUTE, messageIds: ['m2'], ...input }).status, 'ready');
    assert.ok(state.lifeAttention.focus.releasedAt);
    settleAttention(state, { now: T + MINUTE, status: 'delivered', messageIds: ['m1', 'm2'] });
    assert.equal(decide(state, { now: T + 2 * MINUTE, messageIds: ['m3'] }).status, 'ready');
  }
});

test('active conversations bypass only inside the five-minute interval', () => {
  assert.equal(decide({}, { lastReplyAt: T - 5 * MINUTE + 1 }).reason, 'active-conversation');
  assert.equal(decide({}, { lastReplyAt: T - 5 * MINUTE }).status, 'deferred');
  assert.equal(decide({}, { lastReplyAt: T + 1 }).status, 'deferred');
});

test('missing, paused, completed, future and expired activity are immediate', () => {
  for (const activity of [null, {}, active({ status: 'paused' }), active({ status: 'completed' }), active({ startedAt: T + 1 }), active({ durationMs: MINUTE }), active({ elapsedMs: 60 * MINUTE }), active({ updatedAt: T + 1 })]) {
    assert.equal(decide({}, { activity }).reason, 'no-current-focus');
  }
});

test('focus segment ends even when decisions keep refreshing activity progress', () => {
  const state = {};
  const first = decide(state, { activity: active({ durationMs: 3 * MINUTE }) });
  assert.equal(first.deferUntil, T + 2 * MINUTE);
  // A refreshed or stretched source may shorten the gate but cannot extend it.
  assert.equal(decide(state, { now: T + MINUTE, activity: active({ updatedAt: T + MINUTE, durationMs: 60 * MINUTE }) }).deferUntil, first.deferUntil);
  const end = decide(state, { now: T + 2 * MINUTE, activity: active({ updatedAt: T + 2 * MINUTE, durationMs: 60 * MINUTE }) });
  assert.equal(end.status, 'ready');
  assert.equal(end.reason, 'focus-ended');
});

test('config clamps delay to thirty minutes and supports immediate zero', () => {
  assert.equal(decide({}, { config: { maxDelay: 99 * MINUTE } }).deferUntil, T + 30 * MINUTE);
  assert.equal(decide({}, { config: { maxDelayMs: 3 * MINUTE } }).deferUntil, T + 3 * MINUTE);
  assert.equal(decide({}, { config: { maxDelay: 0 } }).status, 'ready');
  const state = {};
  decide(state);
  assert.equal(decide(state, { now: T + MINUTE, config: { maxDelay: MINUTE } }).reason, 'deadline-due');
});

test('separate per-chat states isolate focus, receipts and settlements', () => {
  const chatA = {}, chatB = {};
  decide(chatA);
  decide(chatB);
  settleAttention(chatA, { messageIds: ['m1'], status: 'error', now: T + 1 });
  assert.equal(chatA.lifeAttention.receipts[0].status, 'retry');
  assert.equal(chatB.lifeAttention.receipts[0].status, 'deferred');
  assert.equal(decide(chatB, { now: T + MINUTE }).status, 'deferred');
});

test('partial delivery retains unmatched unread receipts and releases remaining work', () => {
  const state = {};
  decide(state, { messageIds: ['m1', 'm2', 'm2', 3] });
  const settled = settleAttention(state, { messageIds: ['m1'], status: 'sent', now: T + MINUTE });
  assert.equal(settled.changed, 1);
  assert.deepEqual(settled.pendingMessageIds, ['m2', '3']);
  assert.equal(state.lifeAttention.receipts[0].status, 'delivered');
  assert.equal(state.lifeAttention.receipts[1].status, 'ready');
  assert.equal(decide(state, { messageIds: ['m2'], now: T + 2 * MINUTE }).status, 'ready');
  assert.equal(settleAttention(state, { messageIds: ['m1'], status: 'delivered', now: T + 2 * MINUTE }).changed, 0);
});

test('technical errors release focus for host retry and never count as delivered', () => {
  for (const status of ['error', 'failed', 'retry', 'technical-error', 'released']) {
    const state = {};
    decide(state, { messageIds: ['m1', 'm2'] });
    settleAttention(state, { messageIds: ['m1'], status, now: T + 1 });
    assert.equal(state.lifeAttention.receipts[0].status, 'retry');
    assert.equal(state.lifeAttention.receipts[1].status, 'ready');
    assert.equal(decide(state, { now: T + 2 }).status, 'ready');
    assert.equal(state.lifeAttention.receipts.some(r => r.status === 'delivered'), false);
  }
});

test('disabled releases existing focus, preserving all unresolved receipts', () => {
  const state = {};
  decide(state);
  const disabled = decide(state, { now: T + 1, messageIds: ['m2'], config: { enabled: false } });
  assert.equal(disabled.reason, 'disabled');
  assert.equal(disabled.deferUntil, null);
  assert.deepEqual(disabled.pendingMessageIds, ['m1', 'm2']);
  assert.equal(decide(state, { now: T + 2 }).status, 'ready');
});

test('hot history is bounded while unresolved receipts are never pruned', () => {
  const state = {};
  for (let i = 0; i < 8; i++) {
    decide(state, { now: T + i, messageIds: [`done-${i}`], config: { historyLimit: 2, enabled: false } });
    settleAttention(state, { now: T + i, messageIds: [`done-${i}`], status: 'delivered' });
  }
  assert.equal(state.lifeAttention.receipts.length, 2);
  decide(state, { now: T + 10, messageIds: ['pending-a', 'pending-b', 'pending-c'], config: { historyLimit: 0 } });
  assert.deepEqual(state.lifeAttention.receipts.map(r => r.messageId), ['pending-a', 'pending-b', 'pending-c']);
  settleAttention(state, { now: T + 11, messageIds: ['pending-a'], status: 'delivered' });
  assert.deepEqual(state.lifeAttention.receipts.map(r => r.messageId), ['pending-b', 'pending-c']);
});

test('backwards clock releases rather than extending a persisted deadline', () => {
  const state = {};
  decide(state);
  const result = decide(JSON.parse(JSON.stringify(state)), { now: T - 1 });
  assert.equal(result.reason, 'clock-regression');
  assert.equal(result.status, 'ready');
});

test('invalid settlement cannot discard receipts; missing ids never create anonymous gates', () => {
  const state = {};
  decide(state);
  assert.throws(() => settleAttention(state, { now: T, status: 'dropped', messageIds: ['m1'] }), /status must/);
  assert.equal(state.lifeAttention.receipts[0].status, 'deferred');
  assert.equal(decide({}, { messageIds: [] }).reason, 'no-message-ids');
  assert.throws(() => decide({}, { now: NaN }), /now must/);
});
