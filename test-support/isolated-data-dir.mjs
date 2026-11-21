// 测试专用：把 QQ_AGENT_DATA_DIR 指到一个全新的临时目录，进程退出时删掉。
//
// 用法：在测试文件里作为**第一条** import（必须排在任何插件 / src 模块之前）：
//   import '../../test-support/isolated-data-dir.mjs';
// ES 模块按 import 声明的顺序求值，所以它会先于 src/config.js 计算 DATA_DIR。
//
// 为什么需要：inner-world / emotion-life 的测试会 setState(blankState()) 再写盘，
// 不隔离就直接覆盖真实的 data/inner-world/state.json（日记、对话记忆全没）。
// 这里**无条件**覆盖已有的 QQ_AGENT_DATA_DIR —— 测试永远不该碰真实数据。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const TEST_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'qqa-test-data-'));
process.env.QQ_AGENT_DATA_DIR = TEST_DATA_DIR;

process.on('exit', () => {
  try { fs.rmSync(TEST_DATA_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
});
