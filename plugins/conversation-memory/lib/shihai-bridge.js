// 识海数据桥：记忆沉淀完成后，异步刷新 ui/shihai-data.js。
//
// 设计原则：这是「旁路」——任何异常都吞掉，绝不阻塞或影响记忆主流程。
//   · 只在真的有新增（added > 0）时触发
//   · 60s 内不重复触发；已有实例在跑就跳过
//   · detached + unref，bot 退出不会等它
//   · 解释器依次尝试 SHIHAI_PYTHON → python → py

import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
// lib → conversation-memory → plugins → app → resources → QQAgent
const TOOL = path.resolve(HERE, '../../../../../tools/refresh_shihai.py');

const MIN_GAP_MS = 60 * 1000;

let running = false;
let lastAt = 0;
let warned = false;

function trySpawn(bins) {
  if (!bins.length) {
    if (!warned) {
      warned = true;
      console.warn('[shihai] 未找到 python，识海数据不会自动刷新（页面仍可用内联快照）');
    }
    running = false;
    return;
  }
  const bin = bins[0];
  let child;
  try {
    child = spawn(bin, [TOOL, '--if-changed', '--score', '--quiet'], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: process.env,
    });
  } catch {
    trySpawn(bins.slice(1));
    return;
  }
  child.on('error', () => {
    // ENOENT 等：换下一个解释器
    trySpawn(bins.slice(1));
  });
  child.on('exit', (code) => {
    running = false;
    if (code !== 0 && code !== null) {
      console.warn('[shihai] 刷新退出码', code);
    }
  });
  try { child.unref(); } catch { /* ignore */ }
}

export function maybeRefreshShihai(results) {
  try {
    const changed = Array.isArray(results)
      && results.some((r) => r && Number(r.added) > 0);
    if (!changed) return;
    if (running) return;
    if (Date.now() - lastAt < MIN_GAP_MS) return;

    running = true;
    lastAt = Date.now();

    const bins = [];
    if (process.env.SHIHAI_PYTHON) bins.push(process.env.SHIHAI_PYTHON);
    bins.push('python', 'py');
    trySpawn(bins);
  } catch {
    running = false;
  }
}
