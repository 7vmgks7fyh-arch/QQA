// 回归测试（2026-11-10）：提示词时间、拍照先于说话、接口拒绝语。只依赖纯模块。
// 运行：ELECTRON_RUN_AS_NODE=1 "QQ Agent.exe" resources/app/test-round3-time-photo-filter.mjs
import assert from 'node:assert/strict';
import { dayPeriod, formatPromptTime } from './src/util.js';
import { isSelfPhotoTool, photoFirst, photoSucceeded, unsentAfterPhotoFailure } from './src/photo-order.js';
import { isContentFiltered, looksLikeProviderRefusal, looksLikeToolMarkup } from './src/tool-markup.js';

// ── 1. 时间 ──────────────────────────────────────────────────────────────────
for (const [h, p] of [[0, '凌晨'], [4, '凌晨'], [5, '早上'], [7, '早上'], [8, '上午'], [10, '上午'], [11, '中午'], [12, '中午'],
  [13, '下午'], [16, '下午'], [17, '傍晚'], [18, '傍晚'], [19, '晚上'], [23, '晚上']]) assert.equal(dayPeriod(h), p, `hour ${h}`);

// 存档里的真实时刻：这条消息在东京时区的电脑上显示为 01:37，对上海的人来说是 00:37
const ts = 1794155862564;
process.env.TZ = 'Asia/Tokyo';
assert.equal(formatPromptTime(ts), '2026-11-09 01:37（周一，凌晨）');
process.env.TZ = 'Asia/Shanghai';
assert.equal(formatPromptTime(ts), '2026-11-09 00:37（周一，凌晨）');
assert.ok(!/\d\d:\d\d:\d\d/.test(formatPromptTime(ts)), '不带秒');
// 跨日：东京已经是第二天，上海还在前一天晚上
const lateTs = Date.UTC(2026, 10, 9, 15, 30);   // 上海 23:30，东京次日 00:30
assert.equal(formatPromptTime(lateTs), '2026-11-09 23:30（周一，晚上）');
process.env.TZ = 'Asia/Tokyo';
assert.equal(formatPromptTime(lateTs), '2026-11-10 00:30（周二，凌晨）');

// ── 2. 拍照先于说话 ──────────────────────────────────────────────────────────
const call = (name, id) => ({ id, type: 'function', function: { name, arguments: '{}' } });
assert.equal(isSelfPhotoTool('her-world__snap_where_i_am'), true);
assert.equal(isSelfPhotoTool('snap_where_i_am'), true);
for (const n of ['send_message', 'send_sticker', 'her-world__snap_where_i_am_x', 'resnap_where_i_am', '', null, undefined]) assert.equal(isSelfPhotoTool(n), false, String(n));

{
  // 事故现场的顺序：先说话、后拍照 → 调成先拍照
  const batch = [call('send_message', 'a'), call('send_message', 'b'), call('her-world__snap_where_i_am', 'c')];
  assert.deepEqual(photoFirst(batch).map((c) => c.id), ['c', 'a', 'b']);
  assert.deepEqual(batch.map((c) => c.id), ['a', 'b', 'c'], '不改原数组');
  // 其它工具的相对顺序不变
  const mixed = [call('send_message', 'a'), call('web_search', 'b'), call('her-world__snap_where_i_am', 'c'), call('finish', 'd')];
  assert.deepEqual(photoFirst(mixed).map((c) => c.id), ['c', 'a', 'b', 'd']);
}
// 不需要调整的情况：原样返回同一个数组
for (const batch of [
  [call('send_message', 'a'), call('finish', 'b')],
  [call('her-world__snap_where_i_am', 'a'), call('finish', 'b')],
  [call('her-world__snap_where_i_am', 'a')],
  []
]) assert.equal(photoFirst(batch), batch);
assert.equal(photoFirst(null), null);

assert.equal(photoSucceeded({ content: '照片已发出', _cardSent: true }), true);
for (const r of [{ content: '这会儿拍不了照（相机打不开）' }, { content: '刚拍过一张' }, { content: 'x', _cardSent: false }, { content: 'x', isError: true }, null, undefined]) assert.equal(photoSucceeded(r), false);
{
  const note = unsentAfterPhotoFailure({ content: '这会儿拍不了照（相机打不开）。用一句很短的话带过就行' });
  assert.ok(note.includes('没有发出去'));
  assert.ok(note.includes('相机打不开'), '把拍照工具的回执带给模型');
  assert.ok(unsentAfterPhotoFailure(null).includes('没有发出去'));
  assert.ok(unsentAfterPhotoFailure({ content: 'x'.repeat(5000) }).length < 600, '回执要截断');
}

// ── 3. 接口拒绝语 ────────────────────────────────────────────────────────────
// 2026-11-10 22:45 的真实响应形状
const refusal = 'The request was rejected because it was considered high risk';
assert.equal(isContentFiltered({ message: { content: refusal }, raw: { choices: [{ finish_reason: 'content_filter' }] } }), true);
assert.equal(isContentFiltered({ finishReason: 'CONTENT_FILTER' }), true);
for (const r of [{ raw: { choices: [{ finish_reason: 'stop' }] } }, { raw: { choices: [{ finish_reason: 'tool_calls' }] } }, { raw: null }, { raw: { choices: [] } }, {}, null, undefined]) assert.equal(isContentFiltered(r), false);
assert.equal(looksLikeProviderRefusal(refusal), true);
assert.equal(looksLikeProviderRefusal(`  ${refusal}.  `), true);
for (const t of ['在呢', '你这个请求我拒绝', 'the request', 'high risk 是什么意思', '', null]) assert.equal(looksLikeProviderRefusal(t), false, String(t));
assert.equal(looksLikeToolMarkup(refusal), false, '两类拦截互不混淆');

console.log('ok: prompt time + photo order + provider refusal');
