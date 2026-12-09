// 主动消息"送达不确定"的闸门：先挡住避免重复，超过 6 小时自动放行（node test-proactive-uncertain.mjs）
import assert from 'node:assert/strict';
import net from 'node:net';
const { coordinatedSend, proactiveAvailable, isDefiniteSendFailure, PROACTIVE_UNCERTAIN_TTL_MS } = await import('./src/proactive-coordinator.mjs');
const key = 'private:ttl-test';
const r = await coordinatedSend(key, {}, async () => { throw new Error('network timeout'); });
assert.equal(r.uncertain, true);
assert.equal(proactiveAvailable(key).why, 'delivery-reconciliation', '刚发生时挡住，避免重复发');
assert.equal(proactiveAvailable(key, { now: Date.now() + PROACTIVE_UNCERTAIN_TTL_MS - 60000 }).why, 'delivery-reconciliation');
assert.notEqual(proactiveAvailable(key, { now: Date.now() + PROACTIVE_UNCERTAIN_TTL_MS + 1000 }).why, 'delivery-reconciliation', '超过 6 小时自动放行');
assert.notEqual(proactiveAvailable(key).why, 'delivery-reconciliation', '放行后不再回到卡住状态');

// QQ 连接（OneBot）没启动：连接被拒，请求根本没到 QQ → 明确失败，不挡后面的主动消息
const port = await new Promise(r => { const srv = net.createServer().listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => r(p)); }); });
const key2 = 'private:refused-test';
const refused = await coordinatedSend(key2, {}, () => fetch(`http://127.0.0.1:${port}/send_private_msg`, { method: 'POST', body: '{}' }));
assert.equal(refused.sent, false);
assert.equal(refused.uncertain, false, '连不上不算"不确定"');
assert.notEqual(proactiveAvailable(key2).why, 'delivery-reconciliation');
// 普通超时（可能已经送到）仍按不确定处理
assert.equal(isDefiniteSendFailure(new Error('模型请求超时')), false);
assert.equal(isDefiniteSendFailure(Object.assign(new Error('fetch failed'), { cause: Object.assign(new Error('x'), { code: 'ECONNRESET' }) })), false);
console.log('test-proactive-uncertain: all passed');
