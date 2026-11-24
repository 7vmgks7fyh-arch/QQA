// qzone-publisher：activate 时拿不到 OneBot 也没关系，发布时从宿主取（node plugins/qzone-publisher/test-lazy-onebot.mjs）
import assert from 'node:assert/strict';
const mod = await import('./index.js');
const logs = [];
mod.setup({ log: m => logs.push(m), warn: m => logs.push(m), error: m => logs.push(m) });
mod.activate({});   // 宿主启动时不传 onebot
delete globalThis.__qqAgentOnebot;
await assert.rejects(() => mod.providers['qzone.publish']({ content: '测试' }), /未连接/, '宿主也没有时照旧报未连接');
const calls = [];
globalThis.__qqAgentOnebot = { connected: true, call: async (action, params) => { calls.push([action, params]); return { tid: 'T1', time: 1 }; } };
const r = await mod.providers['qzone.publish']({ content: ' 今天画了云 ' });
assert.deepEqual(calls, [['send_qzone_msg', { content: '今天画了云' }]]);
assert.equal(r.success, true); assert.equal(r.postId, 'T1');
delete globalThis.__qqAgentOnebot;
console.log('PASS qzone-publisher 发布时再取 OneBot 客户端');
