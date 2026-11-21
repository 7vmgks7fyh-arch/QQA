import assert from 'node:assert/strict';
import { isOutboundMonologue, providers } from './plugins/reply-safety/index.js';
import { imageFollowupHint } from './src/prompt.js';
const leak='发了句轻的，问一下他发这个表情的意思，等看他怎么接。';
assert.equal(isOutboundMonologue(leak),true);
for(const text of ['发个表情干嘛呀','我刚才问了他一句，结果他笑了','等你怎么接呀','你老婆呀']) assert.equal(isOutboundMonologue(text),false,text);
for(const messages of [leak,[leak],['发个表情干嘛呀',leak]]) {
 const result={message:{tool_calls:[{function:{name:'send_message',arguments:JSON.stringify({messages})}}]}};
 providers['llm.response']({result});
 assert.equal(JSON.stringify(result).includes(leak),false);
 if(Array.isArray(messages)&&messages.length===2) assert.deepEqual(JSON.parse(result.message.tool_calls[0].function.arguments).messages,['发个表情干嘛呀']);
}
// ── 2026-11-06 泄漏：追问把「要不要补话」的判断当成品真发到了主人 QQ ──────────
// 原文：「没话要补了，先等她回。」（02:09:36，长度还刚好卡在提示词的 5~18 字里）
const talkLeak = '没话要补了，先等她回。';
assert.equal(isOutboundMonologue(talkLeak), true, 'talk leak 必须被拦');
assert.equal(providers['reply.is-talk-decision']({ text: talkLeak }).decision, true);
// 窄口径判据绝不能误杀真实发言：第三人称 + 内部术语「补」才是信号
for (const text of ['我等你回我呀', '我没话说了', '我没什么好说的', '我同学到现在还没回我消息', '等她回我消息再说', '不催你了，你忙吧']) {
  assert.equal(providers['reply.is-talk-decision']({ text }).decision, false, text);
}
// 真实路径复现：主回复第 3 轮单独发这句 → 整条 tool_call 应被丢掉（本轮不说话）
{
  const result = { message: { tool_calls: [{ function: { name: 'send_message', arguments: JSON.stringify({ messages: talkLeak }) } }] } };
  providers['llm.response']({ result });
  assert.equal(result.message.tool_calls.length, 0, '决策句必须让本轮闭嘴');
}
// 混在一批里 → 只剔这一条，成品照发
{
  const keep = '睡不着就别硬躺了……我陪你聊会儿';
  const result = { message: { tool_calls: [{ function: { name: 'send_message', arguments: JSON.stringify({ messages: [keep, talkLeak] }) } }] } };
  providers['llm.response']({ result });
  assert.deepEqual(JSON.parse(result.message.tool_calls[0].function.arguments).messages, [keep]);
}

const now=Date.now();
const history=[{text:'[图片]',mid:123,ts:now-120000,self:false}];
assert.match(imageFollowupHint([{text:'6呢'}],history,now),/#123/);
assert.match(imageFollowupHint([{text:'只有这一个吗'}],history,now),/get_message_images/);
assert.equal(imageFollowupHint([{text:'晚饭吃什么'}],history,now),'');
assert.equal(imageFollowupHint([{text:'6呢'}],[{...history[0],ts:now-3600000}],now),'');
assert.equal(imageFollowupHint([{text:'6呢'}],[{...history[0],self:true}],now),'');
console.log('PASS: outbound leak filtering and image followup locality');
