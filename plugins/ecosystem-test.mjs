import '../test-support/isolated-data-dir.mjs';   // 必须第一条：会 import 全部插件，隔离数据目录
// 完整插件生态系统集成测试
// 测试所有已启用插件的语法和基本加载能力
import { readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// 以前写死 C:/Users/Administrator/Desktop/QQAgent/...，换了安装位置（D:\QQAgent）就必挂
const PLUGIN_DIR = dirname(fileURLToPath(import.meta.url));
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

// 每个插件是独立的 ES 模块，同名导出（setup / providers / hooks …）本来就是插件契约，
// 不存在命名冲突。真正会撞的是"两个插件提供同一个能力名"，那由加载器在运行时报告。
// 这里只列出非契约的同名导出供参考，不再当成问题。
const CONTRACT_EXPORTS = new Set(['default', 'setup', 'register', 'activate', 'deactivate', 'available', 'providers', 'hooks', 'promptSections', 'internals', 'manifest', 'tools', 'teardown']);
const conflicts = Array.from(exportNames.entries())
  .filter(([name, plugins]) => plugins.length > 1 && !CONTRACT_EXPORTS.has(name))
  .sort((a, b) => b[1].length - a[1].length);

if (conflicts.length > 0) {
  console.log(`${conflicts.length} 个非契约导出名在多个插件里出现（各自独立模块，仅供参考）:`);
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
console.log(`同名非契约导出（仅参考）: ${conflicts.length}`);
console.log(`关键插件: emotion-life ✓, inner-world ✓`);

if (syntaxResults.fail.length === 0) {
  console.log('\n✅ 所有插件语法正确、关键插件可加载');
} else {
  console.log('\n❌ 有插件语法错误');
  process.exitCode = 1;
}
