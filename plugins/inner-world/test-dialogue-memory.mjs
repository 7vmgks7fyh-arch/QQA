import '../../test-support/isolated-data-dir.mjs';   // 必须第一条：隔离数据目录，防止覆盖真实状态
// inner-world v1.3.0 对话记忆功能测试
import assert from 'node:assert';
import { internals } from './index.js';

const { recordDialogue, dialogueMemorySection, blankState, getState, setState } = internals;

console.log('测试 1: recordDialogue 记录双方对话');
{
  // 设置空状态
  setState(blankState());
  
  // 记录几条对话
  recordDialogue('他', '今天天气真好');
  recordDialogue('她', '是啊，要不要出去走走');
  recordDialogue('他', '好啊，去哪里');
  recordDialogue('她', '去公园吧，上次你说想看樱花');
  
  const state = getState();
  assert(Array.isArray(state.dialogue), 'dialogue 应该是数组');
  assert.strictEqual(state.dialogue.length, 4, '应该记录了4条对话');
  assert.strictEqual(state.dialogue[0].who, '他', '第1条是他说的');
  assert.strictEqual(state.dialogue[1].who, '她', '第2条是她说的');
  assert(state.dialogue[0].text.includes('天气'), '第1条内容应该包含"天气"');
  console.log('✓ 通过: 对话记录正确');
}

console.log('\n测试 2: dialogueMemorySection 生成提示词片段（最近对话）');
{
  setState(blankState());
  
  // 记录10条以内的对话
  for (let i = 0; i < 8; i++) {
    recordDialogue(i % 2 === 0 ? '他' : '她', `第${i+1}条测试消息`);
  }
  
  const section = dialogueMemorySection('');
  assert(section.includes('【你们最近的对话】'), '应该包含最近对话标题');
  assert(section.includes('第1条'), '应该包含第1条');
  assert(section.includes('第8条'), '应该包含第8条');
  console.log('✓ 通过: 最近对话片段生成正确');
}

console.log('\n测试 3: dialogueMemorySection 关键词检索旧对话');
{
  setState(blankState());
  
  // 记录一些旧对话（含关键词"樱花"）
  recordDialogue('他', '上周看到樱花开了');
  recordDialogue('她', '樱花真的很美，我拍了照片');
  recordDialogue('他', '照片给我看看');
  
  // 等一会儿，记录一些新对话（不含关键词）
  for (let i = 0; i < 12; i++) {
    recordDialogue(i % 2 === 0 ? '他' : '她', `无关的消息${i}`);
  }
  
  // 现在用户问到"樱花"，应该检索出旧对话
  const section = dialogueMemorySection('你还记得樱花的事吗');
  assert(section.includes('【以前聊到过相关的】'), '应该有旧对话检索部分');
  assert(section.includes('樱花'), '检索结果应该包含"樱花"');
  console.log('✓ 通过: 关键词检索旧对话正确');
}

console.log('\n测试 4: 对话数量超过100条时自动裁剪');
{
  setState(blankState());
  
  // 记录150条
  for (let i = 0; i < 150; i++) {
    recordDialogue(i % 2 === 0 ? '他' : '她', `消息${i}`);
  }
  
  const state = getState();
  assert(state.dialogue.length <= 100, `对话数量应该≤100，实际: ${state.dialogue.length}`);
  // 第100条触发裁剪到50条，但后面又记录了50条，最后应该在50-100之间
  assert(state.dialogue.length >= 50 && state.dialogue.length <= 100, `裁剪后应该在50-100之间，实际: ${state.dialogue.length}`);
  // 最后一条应该是149号
  assert(state.dialogue[state.dialogue.length - 1].text.includes('149'), '最后一条应该是消息149');
  console.log('✓ 通过: 自动裁剪正确');
}

console.log('\n测试 5: 过短或空文本不记录');
{
  setState(blankState());
  
  recordDialogue('他', '');
  recordDialogue('她', ' ');
  recordDialogue('他', 'a');  // 单字符
  recordDialogue('她', '好的');  // 正常
  
  const state = getState();
  assert.strictEqual(state.dialogue.length, 1, '只有"好的"应该被记录');
  assert.strictEqual(state.dialogue[0].text, '好的', '记录内容应该是"好的"');
  console.log('✓ 通过: 过短文本过滤正确');
}

console.log('\n✅ inner-world v1.3.0 对话记忆功能测试全部通过！');
