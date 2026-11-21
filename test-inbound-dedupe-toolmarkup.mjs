// 回归测试（2026-11-10）：入站去重 + 工具调用标记外泄。
// 只依赖两个纯模块，不加载配置、不碰数据目录。
// 运行：ELECTRON_RUN_AS_NODE=1 "QQ Agent.exe" resources/app/test-inbound-dedupe-toolmarkup.mjs
import assert from 'node:assert/strict';
import { createInboundDedupe } from './src/inbound-dedupe.js';
import { looksLikeToolMarkup, parseNamedParamBlock } from './src/tool-markup.js';

// ── 1. 入站去重 ──────────────────────────────────────────────────────────────
{
  // 存档里的真实事故：同一个 mid 在同一秒被推了 4 遍
  const dup = createInboundDedupe();
  const chat = 'private:10001';
  const results = [1, 2, 3, 4].map(() => dup(chat, 1469837704, '10001', 1_000));
  assert.deepEqual(results, [false, true, true, true], '同一条消息只放行第一次');

  // 不同 mid、不同会话、不同发送人互不影响
  assert.equal(dup(chat, -1069682168, '10001', 1_000), false);
  assert.equal(dup('group:20002', 1469837704, '10001', 1_000), false);
  assert.equal(dup(chat, 1469837704, '30003', 1_000), false);

  // 用户真的连发两条一样的话：mid 不同，必须都收下
  assert.equal(dup(chat, 111, '10001', 2_000), false);
  assert.equal(dup(chat, 112, '10001', 2_000), false);

  // 没有 id / id 为 0 的合成事件不参与去重
  for (const mid of [null, undefined, '', 0, '0']) {
    assert.equal(dup(chat, mid, '10001', 3_000), false);
    assert.equal(dup(chat, mid, '10001', 3_000), false);
  }

  // 负数 mid（QQ 的 message_id 常为负）与字符串形式视为同一条
  assert.equal(dup(chat, -1278205978, '10001', 4_000), false);
  assert.equal(dup(chat, '-1278205978', '10001', 4_000), true);
}
{
  // 过期后同 id 视为新消息
  const dup = createInboundDedupe({ ttlMs: 1000 });
  assert.equal(dup('private:1', 5, 'a', 0), false);
  assert.equal(dup('private:1', 5, 'a', 999), true);
  assert.equal(dup('private:1', 5, 'a', 1000), false);
}
{
  // 记账条数有上限，且淘汰的是最旧的
  const dup = createInboundDedupe({ ttlMs: 1e9, max: 3 });
  for (const mid of [1, 2, 3, 4]) assert.equal(dup('private:1', mid, 'a', mid), false);
  assert.equal(dup('private:1', 4, 'a', 10), true, '最新的还记得');
  assert.equal(dup('private:1', 1, 'a', 10), false, '最旧的已被淘汰');
}

// ── 2. 工具调用标记 ──────────────────────────────────────────────────────────
// 2026-11-08 18:51 实际发到主人 QQ 的三行
const leaked = [
  '<tool_call>',
  '<parameter name="messages">["没有不让刷呀","就是别刷到三点，我可不想明早又看见你顶着熊猫眼"]</parameter>',
  '</tool_call>'
];
for (const line of leaked) assert.equal(looksLikeToolMarkup(line), true, line);
for (const text of [
  '<tool_calls>', '前面有字 </tool_call>', '<function_call>',
  '<parameter=messages>你好</parameter>', '<invoke name="send_message">', '</invoke>',
  '<function=send_message>', '<function name="send_message">', '</function>',
  '<｜DSML｜invoke name="send_message">', '<|DSML|tool_calls>'
]) assert.equal(looksLikeToolMarkup(text), true, text);
// 正常聊天绝不能误杀
for (const text of [
  '没有不让刷呀', '就是别刷到三点', '嗯', '', '   ', '<3', '1 < 2 > 0', '>_<',
  '你那个 function 写错了吧', 'parameter 是参数的意思', '这个工具调用我不会', '[图片]'
]) assert.equal(looksLikeToolMarkup(text), false, text);
assert.equal(looksLikeToolMarkup(null), false);
assert.equal(looksLikeToolMarkup(undefined), false);

// 解析：与 orchestrator.parseInlineToolCalls 相同的取块方式
const blockRe = /<tool_call\b[^>]*>([\s\S]*?)<\/tool_call>/i;
{
  const block = leaked.join('\n').match(blockRe)[1].trim();
  assert.deepEqual(parseNamedParamBlock(block), {
    name: 'send_message',
    args: { messages: ['没有不让刷呀', '就是别刷到三点，我可不想明早又看见你顶着熊猫眼'] }
  }, '那两句本来要说的话应该被还原成一次 send_message');
}
// 带函数名的写法
assert.deepEqual(
  parseNamedParamBlock('<invoke name="send_sticker"><parameter name="stickerId">12</parameter></invoke>'),
  { name: 'send_sticker', args: { stickerId: 12 } }
);
assert.deepEqual(
  parseNamedParamBlock("<function name='send_message'>\n<parameter name='messages'>在呢</parameter>\n</function>"),
  { name: 'send_message', args: { messages: '在呢' } }
);
// 没函数名、参数里也没有 messages：不猜
assert.equal(parseNamedParamBlock('<parameter name="query">天气</parameter>'), null);
// 根本没有 name= 写法的参数：交还给别的解析分支
assert.equal(parseNamedParamBlock('<function=send_message><parameter=messages>hi</parameter></function>'), null);
assert.equal(parseNamedParamBlock('{"name":"send_message","arguments":{"messages":"hi"}}'), null);
assert.equal(parseNamedParamBlock(''), null);

console.log('ok: inbound dedupe + tool markup');
