import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { classifyRelationshipEvent, advanceRelationshipContext, relationshipPrompt, RELATIONSHIP_TTL_MS } from './relationship-events.mjs';
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'emotion-relationship-'));
process.env.QQ_AGENT_DATA_DIR = temp;
let mod;
let passed = 0;
function check(name, fn) { fn(); passed++; console.log('PASS', name); }
try {
  const now = Date.now();
  const original = '宝宝，有人要把我从你身边抢走';
  for (const text of [original, '有人想抢走我', '别人想挖你墙脚', '有人向我表白']) check(`识别 ${text}`, () => assert.equal(classifyRelationshipEvent(text, null, now)?.kind, 'threat'));
  for (const text of ['没人要把我抢走', '没有人要把我从你身边抢走', '有人不会把我从你身边抢走', '翻译：有人要把我从你身边抢走', '小说里有人要把我从你身边抢走', '有人把我的手机抢走', '我把你的零食抢走', '今天的抢购活动', '你好呀']) check(`不误判 ${text}`, () => assert.equal(classifyRelationshipEvent(text, null, now), null));
  const event = classifyRelationshipEvent(original, null, now);
  const context = advanceRelationshipContext(null, event, original, now);
  check('后续保留情境但不重复加值', () => assert.deepEqual(classifyRelationshipEvent('你把那个人杀了吧', context, now + 1000)?.delta, {}));
  check('过期情境失效', () => assert.equal(classifyRelationshipEvent('那个人呢', context, now + RELATIONSHIP_TTL_MS), null));
  check('三轮后不再延续', () => assert.equal(classifyRelationshipEvent('那个人呢', {...context, turns: 3}, now + 1000), null));
  check('安抚降低不安', () => assert.equal(classifyRelationshipEvent('逗你的，我只喜欢你', context, now + 1000)?.kind, 'reassurance'));
  check('切换话题清除焦点', () => assert.equal(advanceRelationshipContext(context, null, '今天吃什么', now), null));
  check('提示包含非伤害表达和原话', () => { const text = relationshipPrompt(context, now); assert.ok(text.includes('不实施伤害')); assert.ok(text.includes(original)); });
  mod = await import('./index.js');
  mod.setup({config: () => ({enabled: true, injectContext: true, adultStateEnabled: false, proactiveEnabled: false}), registerTool(){}, log(){}, warn(){}});
  const key = 'private:relationship-test';
  const state = mod.internals.ensureState(key);
  async function turn(text, id, chatKey = key) {
    const messages = [{role: 'system', content: '日常聊天。'}, {role: 'user', content: text}];
    await mod.hooks['before-llm-messages']({kind: 'private', chatKey, userId: 'relationship-test', messageId: id, messages});
    return messages[0].content;
  }
  let prompt = await turn(original, 'one');
  check('真实钩子写入事件与数值', () => { assert.ok(state.values['吃醋'] > 20); assert.equal(state.relationshipContext.phase, 'concerned'); assert.ok(state.conversation.lastEvent.includes('关系不安')); assert.ok(prompt.includes('本轮关系情境')); });
  const jealousy = state.values['吃醋'];
  await turn(original, 'one');
  check('重复消息不叠加', () => { assert.equal(state.values['吃醋'], jealousy); assert.equal(state.relationshipContext.turns, 0); });
  prompt = await turn('你把那个人杀了吧', 'two');
  check('真实后续不丢失情境或加醋', () => { assert.equal(state.relationshipContext.phase, 'following'); assert.equal(state.values['吃醋'], jealousy); assert.ok(prompt.includes('不是陌生的新话题')); assert.ok(prompt.includes('不实施伤害')); });
  prompt = await turn('逗你的，我只喜欢你', 'three');
  check('真实安抚回落且提示同步', () => { assert.ok(state.values['吃醋'] < jealousy); assert.equal(state.relationshipContext.phase, 'reassured'); assert.ok(prompt.includes('自然放松')); });
  await turn('今天吃什么', 'four');
  check('换话题清理上下文', () => assert.equal(state.relationshipContext, null));
  prompt = await turn('你好呀', 'other-one', 'private:other-test');
  check('聊天隔离且低吃醋无冷脸模板', () => { assert.ok(!prompt.includes('【本轮关系情境')); assert.ok(!prompt.includes('【吃醋的表达')); });
  console.log(`PASS ${passed} relationship checks; isolated data only.`);
} finally { mod?.dispose(); fs.rmSync(temp, {recursive: true, force: true}); }
