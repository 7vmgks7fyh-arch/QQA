// 2026-11-12 回归：模型把 send_message 的数组写成"半截 JSON 字符串"时，不能原样发出去。
// 实测 11-12 00:38 群里收到了 `["洗完澡了，头发还没干透，突然想找你`。
import assert from 'node:assert/strict';
import { normalizeMessageList, salvageStringArray } from './src/util.js';

assert.deepEqual(normalizeMessageList('["洗完澡了，头发还没干透，突然想找你'), ['洗完澡了，头发还没干透，突然想找你']);
assert.deepEqual(normalizeMessageList('["第一句", "第二句"'), ['第一句', '第二句']);
assert.deepEqual(normalizeMessageList('["a\\"b", "c"]'), ['a"b', 'c']);
assert.deepEqual(normalizeMessageList('["好", "嗯"]'), ['好', '嗯']);
// 正常文本里的方括号不动
assert.deepEqual(normalizeMessageList('[狗头]你好'), ['[狗头]你好']);
assert.deepEqual(normalizeMessageList('[图片]'), ['[图片]']);
assert.deepEqual(normalizeMessageList(['数组', '两条']), ['数组', '两条']);
assert.equal(salvageStringArray('[狗头]'), null);
assert.equal(salvageStringArray('普通'), null);
console.log('ok: message salvage');
