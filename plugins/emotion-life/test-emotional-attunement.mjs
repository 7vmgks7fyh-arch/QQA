import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { classifyAttunement, advanceAttunement, attunementPrompt, ATTUNEMENT_TTL_MS } from './emotional-attunement.mjs';
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'emotion-attunement-'));
process.env.QQ_AGENT_DATA_DIR = temp;
let mod;
let count = 0;
function check(name, fn) { fn(); count++; console.log('PASS', name); }
const now = Date.now();
try {
  const examples = {
    importance: ['你爱我吗', '有多爱我', '你会爱我多久', '我对你重要吗', '在你心里我算什么', '你是不是不爱我了', '你喜欢我吗'],
    remembering: ['如果我有一天把你忘记了怎么办', '你会忘记我吗', '如果有一天你把我忘了怎么办'],
    absence: ['如果有一天我消失了怎么办', '你会不会离开我', '你舍得我离开吗'],
    burden: ['你是不是嫌我烦', '我是不是很烦', '你是不是觉得我烦'],
  };
  for (const [kind, texts] of Object.entries(examples)) for (const text of texts) check(`识别 ${text}`, () => assert.equal(classifyAttunement(text, null, now)?.kind, kind));
  const opening = classifyAttunement('你爱我吗', null, now);
  const context = advanceAttunement(null, opening, '你爱我吗', now);
  for (const text of ['翻译：你爱我吗', '你爱我吗用英文怎么说', '帮我写一段你会忘记我吗的台词', '歌词里的你爱我吗是什么意思', '今天吃什么', '晚安', '我要睡了', '你好', '我爱吃苹果', '帮我忘记密码', '你会记住这个代码吗']) check(`不误判 ${text}`, () => assert.equal(classifyAttunement(text, context, now + 1), null));
  check('无上下文的短问不强行承接', () => assert.equal(classifyAttunement('真的嘛', null, now), null));
  check('短追问承接', () => assert.equal(classifyAttunement('真的吗', context, now + 1)?.phase, 'followup'));
  check('无关话题清理', () => assert.equal(advanceAttunement(context, null, '看电影', now + 1), null));
  check('过期不承接', () => { assert.equal(classifyAttunement('真的吗', context, now + ATTUNEMENT_TTL_MS), null); assert.equal(attunementPrompt(context, {now: now + ATTUNEMENT_TTL_MS}), ''); });
  check('未来及损坏时间不激活', () => { assert.equal(attunementPrompt({...context, at: now + 1}, {now}), ''); assert.equal(attunementPrompt({...context, at: 'bad'}, {now}), ''); });
  check('连续追问有上限', () => assert.equal(classifyAttunement('真的吗', {...context, followups: 3}, now + 1), null));
  check('群聊保留关系边界', () => assert.ok(attunementPrompt(context, {now, privateChat: false}).includes('不默认恋爱')));
  check('不修改情绪值', () => assert.equal(opening.delta, undefined));
  check('近期催睡与嫌弃被识别', () => { const p = attunementPrompt(context, {now, recentReplies: ['现在闭眼', '行了别审我了']}); assert.ok(p.includes('停止重复该收尾')); assert.ok(p.includes('收住嘴硬')); });
  mod = await import('./index.js');
  mod.setup({config: () => ({enabled: true, injectContext: true, adultStateEnabled: false, proactiveEnabled: false}), registerTool(){}, log(){}, warn(){}});
  const key = 'private:attunement-test';
  const state = mod.internals.ensureState(key);
  state.values['疲惫'] = 95;
  state.values['睡意'] = 96;
  state.conversation.recentReplies = ['爱你，去闭眼', '行了别审我了 睡'];
  let seq = 0;
  async function turn(text, {chatKey = key, kind = 'private', id = String(++seq)} = {}) {
    const messages = [{role: 'system', content: '日常聊天。'}, {role: 'user', content: text}];
    await mod.hooks['before-llm-messages']({kind, chatKey, userId: 'attunement-test', messageId: id, messages});
    return messages[0].content;
  }
  const fatigueBefore = state.values['疲惫'];
  let prompt = await turn('你爱我吗', {id: 'opening'});
  check('真实钩子注入且不改变疲惫', () => { assert.ok(prompt.includes('【本轮情感承接｜表达校准】')); assert.equal(state.attunementContext.kind, 'importance'); assert.equal(state.values['疲惫'], fatigueBefore); });
  check('低精力不再强制秒睡', () => { assert.ok(prompt.includes('疲惫、睡意或低社交电量只影响说得多短')); assert.ok(!prompt.includes('两句就睡着次日道歉')); assert.ok(prompt.includes('字数是参考')); });
  check('用户意图优先于情绪', () => assert.ok(prompt.includes('2）用户本轮明确意图与实际对话内容；3）本插件当前情绪')));
  check('收尾在全部生活与角色提示之后校准', () => assert.ok(prompt.lastIndexOf('【本轮情感承接') > prompt.lastIndexOf('【状态数据】')));
  await turn('你爱我吗', {id: 'opening'});
  check('重复钩子不推进', () => assert.equal(state.attunementContext.turns, 1));
  prompt = await turn('有多爱我');
  check('同一情感线继续而非独立问答', () => { assert.equal(state.attunementContext.turns, 2); assert.ok(prompt.includes('同一条情感线索')); });
  await turn('你会爱我多久');
  await turn('如果我有一天把你忘记了怎么办');
  prompt = await turn('你会忘记我吗');
  check('截图序列连续承接并限制记忆承诺', () => { assert.equal(state.attunementContext.kind, 'remembering'); assert.ok(prompt.includes('不承诺永久记忆')); assert.equal(state.relationshipContext, null); });
  prompt = await turn('如果有一天我消失了怎么办');
  check('消失假设不武断诊断', () => { assert.equal(state.attunementContext.kind, 'absence'); assert.ok(prompt.includes('普通假设不自行推断危机')); });
  prompt = await turn('真的吗');
  check('真实追问保留情境', () => { assert.equal(state.attunementContext.phase, 'followup'); assert.equal(state.attunementContext.kind, 'absence'); });
  prompt = await turn('今天吃什么');
  check('换话题移除提示', () => { assert.equal(state.attunementContext, null); assert.ok(!prompt.includes('【本轮情感承接')); });
  await turn('你爱我吗');
  prompt = await turn('晚安');
  check('明确告别尊重休息', () => { assert.equal(state.attunementContext, null); assert.ok(!prompt.includes('【本轮情感承接')); });
  prompt = await turn('你好呀', {chatKey: 'private:other-attunement'});
  check('聊天隔离', () => assert.ok(!prompt.includes('【本轮情感承接')));
  prompt = await turn('你爱我吗', {chatKey: 'group:attunement', kind: 'group'});
  check('真实群聊不默认恋爱', () => assert.ok(prompt.includes('当前为群聊：保持合宜、非排他的表达')));
  console.log(`PASS ${count} attunement checks; isolated data only.`);
} finally { mod?.dispose(); fs.rmSync(temp, {recursive: true, force: true}); }
