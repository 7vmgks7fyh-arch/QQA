// 主动消息"送达不确定"的闸门：先挡住避免重复，超过 6 小时自动放行（node test-proactive-uncertain.mjs）
import assert from 'node:assert/strict';
const { coordinatedSend, proactiveAvailable, PROACTIVE_UNCERTAIN_TTL_MS } = await import('./src/proactive-coordinator.mjs');
const key = 'private:ttl-test';
const r = await coordinatedSend(key, {}, async () => { throw new Error('network timeout'); });
assert.equal(r.uncertain, true);
assert.equal(proactiveAvailable(key).why, 'delivery-reconciliation', '刚发生时挡住，避免重复发');
assert.equal(proactiveAvailable(key, { now: Date.now() + PROACTIVE_UNCERTAIN_TTL_MS - 60000 }).why, 'delivery-reconciliation');
assert.notEqual(proactiveAvailable(key, { now: Date.now() + PROACTIVE_UNCERTAIN_TTL_MS + 1000 }).why, 'delivery-reconciliation', '超过 6 小时自动放行');
assert.notEqual(proactiveAvailable(key).why, 'delivery-reconciliation', '放行后不再回到卡住状态');
console.log('test-proactive-uncertain: all passed');
