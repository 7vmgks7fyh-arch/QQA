import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// 先建临时数据目录再动态加载插件，避免读写真实 data/
process.env.QQ_AGENT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'emotion-life-qzone-'));
const { internals } = await import('./index.js');
const { QZONE_TEMPLATES } = internals;

console.log('开始测试 QQ 空间功能...\n');

// 测试1：模板完整性（当前格式：每个模板是 { mood?/activity?/daily?, content } 条目数组）
console.log('测试1：检查模板定义');
const templateTypes = ['heartfelt', 'funny', 'warm', 'activity'];
assert.ok(QZONE_TEMPLATES && typeof QZONE_TEMPLATES === 'object', 'QZONE_TEMPLATES 不存在');
for (const type of templateTypes) {
  const list = QZONE_TEMPLATES[type];
  assert.ok(Array.isArray(list), `${type} 条目列表不存在`);
  assert.ok(list.length > 0, `${type} 条目列表为空`);
  for (const item of list) {
    assert.ok(item && typeof item.content === 'string' && item.content.trim(), `${type} 含空文案`);
    if (item.mood !== undefined) assert.ok(Array.isArray(item.mood) && item.mood.length, `${type} 的 mood 应为非空数组`);
    if (item.activity !== undefined) assert.ok(Array.isArray(item.activity) && item.activity.length, `${type} 的 activity 应为非空数组`);
  }
  const texts = list.map((x) => x.content);
  assert.equal(new Set(texts).size, texts.length, `${type} 有重复文案`);
}
console.log('✓ 通过：所有模板定义正确\n');

// 测试2：模板内容示例
console.log('测试2：显示模板内容示例');
for (const type of templateTypes) console.log(`  [${type}] ${QZONE_TEMPLATES[type].length} 条，例：${QZONE_TEMPLATES[type][0].content}`);
console.log('\n所有测试通过！✅');
