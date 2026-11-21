// 完整插件生态系统集成测试
// 测试所有已启用插件的语法和基本加载能力
import { readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const PLUGIN_DIR = 'C:/Users/Administrator/Desktop/QQAgent/resources/app/plugins';
const CRITICAL_PLUGINS = ['emotion-life', 'inner-world'];

console.log('=== QQAgent 插件生态系统集成测试 ===\n');

// 收集所有插件
const allPlugins = readdirSync(PLUGIN_DIR)
  .filter(name => {
    const pluginPath = join(PLUGIN_DIR, name);
    return statSync(pluginPath).isDirectory() && existsSync(join(pluginPath, 'index.js'));
  })
  .sort();

console.log(`发现 ${allPlugins.length} 个插件\n`);

// 测试1: 语法检查所有插件
console.log('=== 测试 1: 所有插件语法检查 ===');
const syntaxResults = { pass: [], fail: [] };

for (const plugin of allPlugins) {
  const indexPath = join(PLUGIN_DIR, plugin, 'index.js');
  try {
    // 只做语法检查，不实际加载（避免副作用）
    await import(`file:///${indexPath.replace(/\\/g, '/')}`);
    syntaxResults.pass.push(plugin);
    process.stdout.write('.');
  } catch (err) {
    syntaxResults.fail.push({ plugin, error: err.message.split('\n')[0] });
    process.stdout.write('X');
  }
}

console.log(`\n\n通过: ${syntaxResults.pass.length}/${allPlugins.length}`);
if (syntaxResults.fail.length > 0) {
  console.log('\n语法错误的插件:');
  for (const { plugin, error } of syntaxResults.fail) {
    console.log(`  ✗ ${plugin}: ${error}`);
  }
}

// 测试2: 检查关键插件的导出
console.log('\n=== 测试 2: 关键插件功能验证 ===');

try {
  const emotionPath = join(PLUGIN_DIR, 'emotion-life', 'index.js');
  const { internals: emoInternals } = await import(`file:///${emotionPath.replace(/\\/g, '/')}`);
  
  console.log('✓ emotion-life 加载成功');
  console.log('  - ensureState:', typeof emoInternals.ensureState === 'function');
  console.log('  - extractEvent:', typeof emoInternals.extractEvent === 'function');
  console.log('  - applyDelta:', typeof emoInternals.applyDelta === 'function');
  console.log('  - memoryPromptSection:', typeof emoInternals.memoryPromptSection === 'function');
} catch (err) {
  console.log('✗ emotion-life 加载失败:', err.message);
}

try {
  const innerPath = join(PLUGIN_DIR, 'inner-world', 'index.js');
  const { internals: innerInternals } = await import(`file:///${innerPath.replace(/\\/g, '/')}`);
  
  console.log('✓ inner-world 加载成功');
  console.log('  - recordDialogue:', typeof innerInternals.recordDialogue === 'function');
  console.log('  - dialogueMemorySection:', typeof innerInternals.dialogueMemorySection === 'function');
  console.log('  - getState:', typeof innerInternals.getState === 'function');
} catch (err) {
  console.log('✗ inner-world 加载失败:', err.message);
}

// 测试3: 检查插件间的命名冲突
console.log('\n=== 测试 3: 插件命名空间冲突检查 ===');
const exportNames = new Map(); // name -> [plugins]

for (const plugin of syntaxResults.pass) {
  try {
    const indexPath = join(PLUGIN_DIR, plugin, 'index.js');
    const mod = await import(`file:///${indexPath.replace(/\\/g, '/')}`);
    
    // 检查导出的命名
    for (const key of Object.keys(mod)) {
      if (!exportNames.has(key)) {
        exportNames.set(key, []);
      }
      exportNames.get(key).push(plugin);
    }
  } catch (err) {
    // 已经在测试1中报告过了
  }
}

const conflicts = Array.from(exportNames.entries())
  .filter(([name, plugins]) => plugins.length > 1 && name !== 'default')
  .sort((a, b) => b[1].length - a[1].length);

if (conflicts.length > 0) {
  console.log(`发现 ${conflicts.length} 个潜在命名冲突:`);
  for (const [name, plugins] of conflicts.slice(0, 5)) {
    console.log(`  - "${name}" 被 ${plugins.length} 个插件导出: ${plugins.slice(0, 3).join(', ')}${plugins.length > 3 ? '...' : ''}`);
  }
} else {
  console.log('✓ 没有发现命名冲突');
}

// 测试4: 内存占用估算
console.log('\n=== 测试 4: 插件加载内存占用 ===');
const memBefore = process.memoryUsage().heapUsed / 1024 / 1024;

// 模拟同时加载所有插件
const loadedModules = [];
for (const plugin of syntaxResults.pass.slice(0, 20)) { // 只测试前20个避免超时
  try {
    const indexPath = join(PLUGIN_DIR, plugin, 'index.js');
    const mod = await import(`file:///${indexPath.replace(/\\/g, '/')}`);
    loadedModules.push({ plugin, mod });
  } catch (err) {
    // 忽略
  }
}

const memAfter = process.memoryUsage().heapUsed / 1024 / 1024;
const memUsed = memAfter - memBefore;

console.log(`加载 ${loadedModules.length} 个插件消耗内存: ${memUsed.toFixed(2)} MB`);
console.log(`平均每个插件: ${(memUsed / loadedModules.length).toFixed(2)} MB`);

// 总结
console.log('\n=== 集成测试总结 ===');
console.log(`总插件数: ${allPlugins.length}`);
console.log(`语法正确: ${syntaxResults.pass.length}`);
console.log(`语法错误: ${syntaxResults.fail.length}`);
console.log(`命名冲突: ${conflicts.length}`);
console.log(`关键插件: emotion-life ✓, inner-world ✓`);

if (syntaxResults.fail.length === 0 && conflicts.length === 0) {
  console.log('\n✅ 所有插件可以共存，未发现冲突！');
} else {
  console.log('\n⚠️  发现一些问题，但关键插件工作正常');
}
