import '../../test-support/isolated-data-dir.mjs';   // 必须第一条：隔离数据目录，防止覆盖真实状态
// inner-world v1.3.1 防重复与质量检查测试

import { internals } from './index.js';
const { getState, setState, blankState, buildSharePrompt, commitSend } = internals;

function nowMs() { return Date.now(); }

console.log('开始 inner-world v1.3.1 防重复与质量检查测试...\n');

// ========== 测试1：加强的防重复提示（检查最近3条share，前40字符） ==========
{
  console.log('测试1: 加强的防重复提示');
  const state = blankState();
  state.recent = [
    { text: '(在厨房) 我刚做了午饭，炒了点青菜和鸡蛋，想跟你一起吃', at: nowMs() - 3600000, trigger: 'share' },
    { text: '(窝在沙发上) 今天外面下雨了，听着雨声有点困', at: nowMs() - 1800000, trigger: 'share' },
    { text: '(在阳台浇花) 我这边天气挺好的，阳光洒进来暖暖的', at: nowMs() - 600000, trigger: 'share' }
  ];
  setState(state);
  
  const prompt = buildSharePrompt({}, {});
  const hasRecentWarning = prompt.includes('【别重复】');
  const mentions3items = (prompt.match(/「[^」]+」/g) || []).length >= 3;
  const hasTopicWarning = prompt.includes('不要重复相同的场景、动作或话题');
  
  console.assert(hasRecentWarning, '应该有防重复提示');
  console.assert(mentions3items, '应该列出最近3条内容');
  console.assert(hasTopicWarning, '应该明确提示不要重复场景/动作/话题');
  console.log('✓ 通过: 防重复提示正确，包含最近3条内容，明确禁止重复话题\n');
}

// ========== 测试2：质量检查拦截语法错误 ==========
{
  console.log('测试2: 质量检查拦截语法错误');
  const state = blankState();
  setState(state);
  
  // 模拟有语法错误的生成结果
  const badTexts = [
    '我最近这边做着饭呢，上顿饭的是自己已经了7杯水喝',
    '身体好点了吗？是自己已经吃了药',
    '今天的是自己洗了衣服'
  ];
  
  let blocked = 0;
  for (const bad of badTexts) {
    const beforeCount = getState().count;
    console.log(`  测试文本: "${bad}"`);
    commitSend(bad, 'share');
    const afterCount = getState().count;
    console.log(`  beforeCount=${beforeCount}, afterCount=${afterCount}`);
    if (afterCount === beforeCount) blocked++;
  }
  
  if (blocked !== badTexts.length) {
    throw new Error(`应该拦截所有${badTexts.length}条错误文本，实际拦截: ${blocked}`);
  }
  console.log(`✓ 通过: 质量检查成功拦截${blocked}条语法错误的文本\n`);
}

// ========== 测试3：质量检查不误伤正常文本 ==========
{
  console.log('测试3: 质量检查不误伤正常文本');
  const state = blankState();
  setState(state);
  
  const goodTexts = [
    '(在厨房) 我做了晚饭，炒了几个菜',
    '今天喝了好几杯水，感觉好多了',
    '昨天的事我已经处理完了'
  ];
  
  let passed = 0;
  for (const good of goodTexts) {
    const beforeCount = getState().count;
    commitSend(good, 'share');
    const afterCount = getState().count;
    if (afterCount > beforeCount) passed++;
  }
  
  if (passed !== goodTexts.length) {
    throw new Error(`应该通过所有${goodTexts.length}条正常文本，实际通过: ${passed}`);
  }
  console.log(`✓ 通过: 质量检查正确放行${passed}条正常文本\n`);
}

// ========== 测试4：防重复覆盖最近3次share（不是所有触发） ==========
{
  console.log('测试4: 防重复只检查share触发，不误包含其他触发');
  const state = blankState();
  state.recent = [
    { text: '心里想着他...', at: nowMs() - 7200000, trigger: 'idle' },
    { text: '(在看书) 刚看到一段有意思的', at: nowMs() - 3600000, trigger: 'share' },
    { text: '你在干嘛呢？', at: nowMs() - 1800000, trigger: 'care' },
    { text: '(在听歌) 这首歌让我想起你', at: nowMs() - 600000, trigger: 'share' }
  ];
  setState(state);
  
  const prompt = buildSharePrompt({}, {});
  const items = (prompt.match(/「[^」]+」/g) || []).length;
  
  // 应该只包含2条share，不包含idle和care
  if (items !== 2) {
    throw new Error(`应该只列出2条share，实际: ${items}`);
  }
  console.log('✓ 通过: 防重复正确过滤，只检查share触发\n');
}

console.log('inner-world v1.3.1 防重复与质量检查测试全部通过！');
