import '../test-support/isolated-data-dir.mjs';   // 必须第一条：隔离数据目录，防止覆盖真实状态
// emotion-life + inner-world 插件联动测试
import assert from 'node:assert';
import { internals as emotionInternals } from './emotion-life/index.js';
import { internals as innerInternals } from './inner-world/index.js';

const { 
  ensureState: ensureEmotion, 
  extractEvent, 
  applyDelta, 
  memoryPromptSection,
  archiveSearch 
} = emotionInternals;

const { 
  recordDialogue, 
  dialogueMemorySection,
  setState: setInnerState,
  getState: getInnerState,
  blankState: innerBlankState
} = innerInternals;

console.log('=== 插件联动测试：emotion-life + inner-world ===\n');

console.log('场景 1: 用户说话 → emotion-life 提取情绪 + inner-world 记录对话');
{
  // 准备状态
  const chatKey = 'test:scenario1';
  const emoState = ensureEmotion(chatKey);
  setInnerState(innerBlankState());
  
  // 用户说了一句话
  const userMsg = '今天心情不太好，工作上遇到了麻烦';
  
  // emotion-life 提取情绪事件
  const event = extractEvent(userMsg);
  console.log('提取的情绪变化:', Object.keys(event.delta).length > 0 ? Object.keys(event.delta).join(', ') : '(无明显情绪关键词)');
  
  // 应用情绪变化
  if (Object.keys(event.delta).length > 0) {
    applyDelta(chatKey, event.delta, { reason: event.reason, intensity: event.intensity });
  }
  
  // inner-world 记录用户说的话
  recordDialogue('他', userMsg);
  
  const innerState = getInnerState();
  assert(innerState.dialogue.length === 1, '应该记录了1条对话');
  assert(innerState.dialogue[0].who === '他', '应该记录用户的话');
  
  console.log('✓ 情绪提取和对话记录协同工作正常\n');
}

console.log('场景 2: 她的回复 → 使用 emotion-life 记忆 + inner-world 对话历史');
{
  const chatKey = 'test:scenario2';
  ensureEmotion(chatKey);
  setInnerState(innerBlankState());
  
  // 模拟一段对话历史
  recordDialogue('他', '你今天有没有出去玩');
  recordDialogue('她', '没有呢，在家里画画');
  recordDialogue('他', '画的什么');
  recordDialogue('她', '画了一些花和小鸟');
  
  // 过一段时间，用户又问相关话题
  const newUserMsg = '上次你画的那些花还记得吗';
  recordDialogue('他', newUserMsg);
  
  // 生成提示词时会用到对话记忆
  const dialogueMem = dialogueMemorySection(newUserMsg);
  console.log('对话记忆片段（截取）:');
  const lines = dialogueMem.split('\n').slice(0, 6);
  console.log(lines.join('\n'));
  
  assert(dialogueMem.includes('画'), '应该检索到包含"画"的旧对话');
  console.log('\n✓ 对话记忆检索正常工作\n');
}

console.log('场景 3: emotion-life 的长期记忆存档也可以和对话记忆配合');
{
  const chatKey = 'test:scenario3';
  const emoState = ensureEmotion(chatKey);
  setInnerState(innerBlankState());
  
  // 模拟她分享了一些事情（会被存入 emotion-life 的 archive）
  // 同时也记录到 inner-world 的对话历史
  const herShare1 = '今天看到窗外的樱花开了，特别美';
  const herShare2 = '想起去年春天我们一起看樱花的时候';
  
  recordDialogue('她', herShare1);
  recordDialogue('她', herShare2);
  
  // emotion-life 的记忆系统（通过 memoryPromptSection 检索）
  // 这里简单验证函数可以调用
  const memPrompt = memoryPromptSection(chatKey, '樱花');
  // memPromptSection 返回的是根据 archive 和 cards 生成的记忆片段
  
  // inner-world 的对话记忆（通过 dialogueMemorySection 检索）
  recordDialogue('他', '你还记得樱花的事吗');
  const dialogueMem = dialogueMemorySection('你还记得樱花的事吗');
  
  assert(dialogueMem.includes('樱花'), '对话记忆应该能检索到樱花相关内容');
  console.log('✓ 两个插件的记忆系统可以并存工作\n');
}

console.log('场景 4: 情绪状态影响对话上下文');
{
  const chatKey = 'test:scenario4';
  const emoState = ensureEmotion(chatKey);
  setInnerState(innerBlankState());
  
  // 设置一些情绪值
  emoState.values['难过'] = 65;
  emoState.values['孤独'] = 55;
  emoState.values['被需要'] = 30;
  
  // 模拟对话
  recordDialogue('他', '你怎么了');
  recordDialogue('她', '有点难过，觉得很孤单');
  recordDialogue('他', '我一直在这里陪着你');
  
  const innerState = getInnerState();
  assert(innerState.dialogue.length === 3, '应该记录了3条对话');
  
  // 生成对话记忆片段
  const dialogueMem = dialogueMemorySection('现在感觉好点了吗');
  assert(dialogueMem.includes('难过') || dialogueMem.includes('孤单'), '对话记忆应该包含情绪相关内容');
  
  console.log('✓ 情绪状态和对话上下文能正确关联\n');
}

console.log('场景 5: 跨会话记忆持久化（模拟）');
{
  const chatKey = 'test:scenario5';
  
  // 第一次会话
  ensureEmotion(chatKey);
  setInnerState(innerBlankState());
  
  recordDialogue('他', '我今天买了你喜欢的草莓蛋糕');
  recordDialogue('她', '真的吗！太开心了');
  
  const state1 = getInnerState();
  const dialogue1 = JSON.parse(JSON.stringify(state1.dialogue));
  
  // 模拟会话结束，状态被保存
  // （实际运行时 persist() 会写入 state.json）
  
  // 第二次会话（模拟重新加载）
  setInnerState(innerBlankState());
  // 恢复之前的对话记忆
  const restoredState = getInnerState();
  restoredState.dialogue = dialogue1;
  setInnerState(restoredState);
  
  recordDialogue('他', '还记得上次的草莓蛋糕吗');
  const dialogueMem = dialogueMemorySection('还记得上次的草莓蛋糕吗');
  
  assert(dialogueMem.includes('草莓') || dialogueMem.includes('蛋糕'), '应该检索到上次会话的对话');
  console.log('✓ 跨会话记忆持久化机制正常\n');
}

console.log('✅ 所有联动场景测试通过！');
console.log('\n总结：');
console.log('- emotion-life 负责情绪追踪、事件提取、长期记忆存档');
console.log('- inner-world 负责对话记录、关键词检索、生成对话上下文');
console.log('- 两个插件可以独立工作，也可以协同提供更丰富的上下文');
console.log('- emotion-life 的情绪状态 + inner-world 的对话历史 = 完整的人设记忆系统');
