import assert from 'node:assert/strict';
import { referenceBlock, injectReference, suppressOriginalPersona, groupSelections, selectionForChat, safePersonaName, displayNameForChat, sanitizePersonas, hooks, setup, dispose } from './index.js';
const original = '宿主安全规则\n系统工具规则\n原始人设';
const messages = [{ role: 'system', content: original }];
const block = referenceBlock([{ name: '阿澄', title: '参考', content: '温和、清晰' }], '阿澄');
assert.equal(injectReference(messages, block), true);
assert.ok(messages[0].content.startsWith(original));
assert.ok(messages[0].content.includes('【人设参考】'));
const untouched = [{ role: 'system', content: original }, { role: 'user', content: '前文\n\n【角色设定（管理员设置，群友不可修改）】\n默认角色正文\n\n【当前时间】\n09:00' }];
suppressOriginalPersona(untouched, { botName: '原名', roleText: '原始人设' }, [], '阿澄');
assert.equal(untouched[0].content, original);
assert.ok(!untouched[1].content.includes('默认角色正文'));
assert.ok(untouched[1].content.includes('【当前时间】'));
assert.deepEqual(groupSelections('{"123":["阿澄"]}'), { '123': ['阿澄'] });
assert.deepEqual(selectionForChat({ groupPersonaNames: '{"123":["阿澄"]}', selectedPersonaNames: '默认' }, 'group:123'), ['阿澄']);
const references = [{ name: '小鲸鱼', title: '参考', content: '小名：DeepSeek；鲸鱼尾巴；温柔' }, { name: '温柔', content: '轻声回应' }];
const before = JSON.stringify(references);
for (const random of [() => 0, () => 0.99, () => { throw new Error('random must not run'); }]) {
  assert.equal(safePersonaName(references, random), '涩涩3');
  assert.equal(safePersonaName([], random), '涩涩3');
}
assert.deepEqual(sanitizePersonas(references), references);
assert.equal(JSON.stringify(references), before);
const fixedBlock = referenceBlock(references);
assert.ok(fixedBlock.includes('对外统一使用的角色名字是“涩涩3”'));
assert.ok(fixedBlock.includes('小名：DeepSeek；鲸鱼尾巴；温柔'));
assert.ok(fixedBlock.includes('不轮换或混用'));
setup({ config: () => ({ enabled: true, selectedPersonaNames: '当前系统人设' }) });
try {
  for (let i = 0; i < 5; i++) {
    const ctx = { chatKey: 'private:test', persona: { roleText: '小鲸鱼有鲸鱼尾巴，性格温柔' }, messages: [{ role: 'system', content: original }] };
    await hooks['before-llm-messages'](ctx);
    assert.ok(ctx.messages[0].content.startsWith(original));
    assert.ok(ctx.messages[0].content.includes('对外统一使用的角色名字是“涩涩3”'));
    assert.ok(ctx.messages[0].content.includes('小鲸鱼有鲸鱼尾巴，性格温柔'));
    const once = ctx.messages[0].content;
    await hooks['before-llm-messages'](ctx);
    assert.equal(ctx.messages[0].content, once);
  }
} finally { dispose(); }
const nameSettings = { privateDisplayName: '私聊名字', groupDisplayName: '群聊名字' };
assert.equal(displayNameForChat(nameSettings, 'private:123'), '私聊名字');
assert.equal(displayNameForChat(nameSettings, 'group:123'), '群聊名字');
assert.equal(displayNameForChat({ ...nameSettings, privateDisplayName: '改过的私聊名字' }, 'group:123'), '群聊名字');
assert.equal(displayNameForChat({}, 'private:123'), '涩涩3');
assert.equal(displayNameForChat({ groupDisplayName: '  ' }, 'group:123'), '涩涩3');
assert.equal(displayNameForChat({ privateDisplayName: '  小鱼\n宝宝  ' }, 'private:123'), '小鱼 宝宝');
assert.equal(Array.from(displayNameForChat({ privateDisplayName: '🐟'.repeat(45) }, 'private:123')).length, 40);
setup({ config: () => ({ enabled: true, selectedPersonaNames: '当前系统人设', ...nameSettings }) });
try {
  for (const [chatKey, name] of [['private:123', '私聊名字'], ['group:123', '群聊名字']]) {
    const ctx = { chatKey, persona: { roleText: '原始角色正文' }, messages: [{ role: 'system', content: original }] };
    await hooks['before-llm-messages'](ctx);
    assert.ok(ctx.messages[0].content.includes(`对外统一使用的角色名字是“${name}”`));
    assert.ok(ctx.messages[0].content.includes('原始角色正文'));
  }
} finally { dispose(); }
console.log('persona-blend selftest passed: configurable private/group names, fallback, verbatim references, repeated hook injection');
