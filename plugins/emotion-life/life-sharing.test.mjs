import test from 'node:test';
import assert from 'node:assert/strict';
import { enqueueLifeShares, nextLifeShare, settleLifeShare, sharingSnapshot, recoverLifeShares } from './life-sharing.mjs';

const HOUR = 3600000, NOW = 1792854000000;
const event = (id = 'p:progress:1', type = 'progress', at = NOW, extra = {}) => ({
  id, at, type, activityId: 'activity-1', projectId: 'project-1',
  text: '完成草稿的一半，余下部分尚未完成', simulated: true, affect: { 满足: 2 }, ...extra,
});
const restore = state => JSON.parse(JSON.stringify(state));

test('registered events retain exact source text, provenance and optional evidence', () => {
  const state = {}, e = event('result-1', 'result', NOW, { simulated: false, evidence: { artifact: 'registered-result' } });
  assert.deepEqual(enqueueLifeShares(state, [e], { now: NOW }).enqueued, ['life-share:result-1']);
  const claim = nextLifeShare(state, { now: NOW });
  assert.deepEqual(claim.event, e);
  assert.equal(claim.text, e.text); assert.equal(claim.simulated, false);
  e.text = 'changed after enqueue'; claim.event.text = 'changed by caller';
  assert.equal(state.lifeSharing.queue[0].event.text, '完成草稿的一半，余下部分尚未完成');
  assert.equal(state.lifeSharing.queue[0].status, 'claimed');
  assert.equal(nextLifeShare(state, { now: NOW }), null);
});

test('progress/outcome/blocked/recovered/result are prioritized above routine starts', () => {
  const state = {};
  enqueueLifeShares(state, ['started', 'progress', 'recovered', 'blocked', 'outcome', 'result'].map(type => event(type, type)), { now: NOW });
  for (const expected of ['outcome', 'result', 'blocked', 'recovered', 'progress']) {
    const claim = nextLifeShare(state, { now: NOW });
    assert.equal(claim.event.type, expected);
    settleLifeShare(state, claim.id, { sent: true, now: NOW });
  }
  assert.equal(nextLifeShare(state, { now: NOW }), null);
  assert.equal(nextLifeShare(state, { now: NOW, minSalience: 0 }).event.type, 'started');
});

test('salience uses actual affect, rather than auto-sharing every start', () => {
  const state = {};
  enqueueLifeShares(state, [event('quiet', 'progress', NOW, { affect: {} }), event('strong', 'progress', NOW, { affect: { 开心: 10 } })], { now: NOW });
  assert.equal(nextLifeShare(state, { now: NOW }).eventId, 'strong');
});

test('event ID dedup survives JSON restart, stale events, and completed queue archival', () => {
  let state = {};
  enqueueLifeShares(state, [event(), event()], { now: NOW });
  assert.equal(state.lifeSharing.queue.length, 1);
  const claim = nextLifeShare(state, { now: NOW });
  settleLifeShare(state, claim.id, { sent: true, now: NOW + 1 });
  state = restore(state);
  // A caller may archive resolved queue entries, but must retain delivery receipts forever.
  state.lifeSharing.queue = [];
  assert.deepEqual(enqueueLifeShares(state, [event()], { now: NOW + 20 * HOUR }).duplicates, ['p:progress:1']);
  enqueueLifeShares(state, [event('__proto__'), event('constructor')], { now: NOW });
  state = restore(state);
  assert.equal(enqueueLifeShares(state, [event('__proto__'), event('constructor')], { now: NOW }).duplicates.length, 2);
});

test('multi-hour offline aging expires source time, not newly observed time', () => {
  const state = {};
  enqueueLifeShares(state, [event('old', 'result', NOW - 9 * HOUR)], { now: NOW });
  assert.equal(state.lifeSharing.queue[0].status, 'failed');
  assert.equal(state.lifeSharing.queue[0].reason, 'stale');
  assert.equal(nextLifeShare(state, { now: NOW }), null);
  assert.equal(enqueueLifeShares(state, [event('old', 'result')], { now: NOW }).duplicates.length, 1);
  enqueueLifeShares(state, [event('young', 'result')], { now: NOW });
  assert.equal(nextLifeShare(state, { now: NOW + 3 * HOUR, maxAge: HOUR }), null);
  assert.equal(state.lifeSharing.queue[1].terminal, true);
});

test('failed transport retries with bounded exponential backoff', () => {
  const state = {}; enqueueLifeShares(state, [event()], { now: NOW });
  let at = NOW;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const claim = nextLifeShare(state, { now: at }); assert.equal(claim.attempts, attempt);
    const failed = settleLifeShare(state, claim.id, { now: at, error: 'confirmed transport rejection', retryDelay: 10 });
    assert.equal(failed.status, 'failed');
    assert.equal(failed.terminal, attempt === 3);
    assert.equal(nextLifeShare(state, { now: at + 1 }), null);
    assert.deepEqual(settleLifeShare(state, claim.id, { now: at + 1, retryDelay: 10 }), failed);
    at = failed.nextAttemptAt;
  }
  assert.equal(nextLifeShare(state, { now: at }), null);
  assert.equal(state.lifeSharing.queue[0].reason, 'attempts-exhausted');
});

test('uncertain delivery cannot blindly resend, even long after TTL', () => {
  const state = {}; enqueueLifeShares(state, [event()], { now: NOW });
  const claim = nextLifeShare(state, { now: NOW });
  settleLifeShare(state, claim.id, { uncertain: true, now: NOW + 1, error: 'connection lost after write' });
  settleLifeShare(state, claim.id, { sent: false, now: NOW + 2 });
  assert.equal(state.lifeSharing.queue[0].status, 'uncertain');
  assert.equal(nextLifeShare(state, { now: NOW + 10 * HOUR }), null);
  assert.equal(state.lifeSharing.queue[0].status, 'uncertain');
  assert.equal(state.lifeSharing.queue.length, 1);
  const settled = settleLifeShare(state, claim.id, { sent: true, now: NOW + 11 * HOUR });
  assert.equal(settled.status, 'sent');
  assert.equal(settleLifeShare(state, claim.id, { sent: true, now: NOW + 12 * HOUR }).sentAt, NOW + 11 * HOUR);
  assert.equal(settleLifeShare(state, claim.id, { uncertain: true, now: NOW + 13 * HOUR }).status, 'sent');
  assert.equal(nextLifeShare(state, { now: NOW + 13 * HOUR }), null);
});

test('explicit not-delivered reconciliation permits bounded retry only while fresh', () => {
  const state = {}; enqueueLifeShares(state, [event()], { now: NOW });
  const first = nextLifeShare(state, { now: NOW });
  settleLifeShare(state, first.id, { uncertain: true, now: NOW + 1 });
  settleLifeShare(state, first.id, { reconciled: true, now: NOW + 2, retryDelay: 0 });
  assert.equal(nextLifeShare(state, { now: NOW + 3 }).attempts, 2);
  const restored = restore(state);
  recoverLifeShares(restored, { now: NOW + 8 * HOUR });
  settleLifeShare(restored, first.id, { reconciled: true, now: NOW + 8 * HOUR });
  assert.equal(restored.lifeSharing.queue[0].reason, 'stale');
  assert.equal(nextLifeShare(restored, { now: NOW + 8 * HOUR }), null);
});

test('restart claims and expired leases become uncertain, never automatically pending', () => {
  let state = {}; enqueueLifeShares(state, [event()], { now: NOW });
  const claim = nextLifeShare(state, { now: NOW, claimTtl: 100 });
  state = restore(state);
  assert.deepEqual(recoverLifeShares(state, { now: NOW + 1 }).recovered, [claim.id]);
  assert.equal(state.lifeSharing.queue[0].reason, 'restart-reconciliation-required');
  assert.equal(nextLifeShare(state, { now: NOW + 2 }), null);
  const other = {}; enqueueLifeShares(other, [event()], { now: NOW });
  nextLifeShare(other, { now: NOW, claimTtl: 10 });
  assert.equal(nextLifeShare(other, { now: NOW + 10 }), null);
  assert.equal(other.lifeSharing.queue[0].status, 'uncertain');
});

test('sent settlement is once, pending is not a fabricated successful receipt', () => {
  const state = {}; enqueueLifeShares(state, [event()], { now: NOW });
  const id = state.lifeSharing.queue[0].id;
  assert.equal(settleLifeShare(state, id, { sent: true, now: NOW }).status, 'pending');
  nextLifeShare(state, { now: NOW });
  const once = settleLifeShare(state, id, { sent: true, now: NOW + 1 });
  assert.deepEqual(settleLifeShare(state, id, { error: 'late failure', now: NOW + 2 }), once);
  assert.equal(state.lifeSharing.receipts[event().id].sentAt, NOW + 1);
});

test('snapshot is detached and read-only; unresolved entries are never sliced', () => {
  const empty = {}; sharingSnapshot(empty, { now: NOW }); assert.deepEqual(empty, {});
  const state = {}; enqueueLifeShares(state, Array.from({ length: 350 }, (_, i) => event(`e${i}`)), { now: NOW });
  const before = JSON.stringify(state), snapshot = sharingSnapshot(state, { now: NOW + 20 * HOUR });
  assert.equal(snapshot.queue.length, 350); assert.equal(snapshot.counts.pending, 350);
  assert.equal(JSON.stringify(state), before);
  snapshot.queue[0].event.text = 'mutated'; snapshot.receipts.e0.status = 'sent';
  assert.equal(JSON.stringify(state), before);
  recoverLifeShares(state, { now: NOW + 20 * HOUR });
  assert.equal(state.lifeSharing.queue.length, 350);
  assert.equal(Object.keys(state.lifeSharing.receipts).length, 350);
});

test('invalid events are ignored, future events wait, no caller input is modified', () => {
  const state = {}, future = event('future', 'result', NOW + HOUR), events = [null, {}, event('missing', 'result', NOW, { simulated: undefined }), future];
  assert.equal(enqueueLifeShares(state, events, { now: NOW }).ignored.length, 3);
  assert.equal(nextLifeShare(state, { now: NOW }), null);
  assert.equal(nextLifeShare(state, { now: NOW + HOUR }).eventId, 'future');
  assert.equal(future.status, undefined);
  assert.throws(() => nextLifeShare(state, { now: NaN }), /finite/);
});
