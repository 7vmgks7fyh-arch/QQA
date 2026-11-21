#!/usr/bin/env node
// 统一测试入口：npm test（= node test-support/run-tests.mjs）
//
// · 自动找测试：*.test.mjs、selftest.mjs、*-test.mjs、test-*.mjs、test/ 目录下的 .mjs
// · 每个测试一个全新的临时数据目录（QQ_AGENT_DATA_DIR），绝不碰真实 data/
// · 需要外部条件的测试默认跳过，加 --all 强制全跑：
//     - 浏览器测试：要 QQA_BROWSER_PATH 或本机装了 Chrome / Edge
//     - voice/selftest.mjs：要 voice/config.json（真 API Key，会花钱）
//     - test-talk-decision-corpus.mjs：要 QQA_CORPUS_DIR 指向聊天记录
// · 用法：
//     node test-support/run-tests.mjs                 # 全部（按上面规则跳过）
//     node test-support/run-tests.mjs emotion-life    # 只跑路径里含 emotion-life 的
//     node test-support/run-tests.mjs --all           # 不跳过
//     QQA_TEST_TIMEOUT=300 QQA_TEST_JOBS=2 node test-support/run-tests.mjs

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const runAll = args.includes('--all');
const filters = args.filter(a => !a.startsWith('--'));
const TIMEOUT_MS = (Number(process.env.QQA_TEST_TIMEOUT) || 120) * 1000;
const JOBS = Math.max(1, Number(process.env.QQA_TEST_JOBS) || Math.min(4, os.cpus().length || 1));

const SKIP_DIRS = new Set(['node_modules', '.git', 'snowluma', 'data', 'generated-art']);
const isTestFile = (rel, name) =>
  /\.test\.m?js$/.test(name) ||
  name === 'selftest.mjs' ||
  /-test\.mjs$/.test(name) ||
  /^test-.*\.mjs$/.test(name) ||
  (/(^|\/)test\/[^/]+\.mjs$/.test(rel));

function walk(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name.startsWith('.') || ent.name.startsWith('_')) continue;
    if (/^data(-\d+)?$/.test(ent.name) || SKIP_DIRS.has(ent.name)) continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(full, out);
    else if (ent.isFile()) {
      const rel = path.relative(ROOT, full).split(path.sep).join('/');
      if (rel.startsWith('test-support/')) continue;
      if (isTestFile(rel, ent.name)) out.push(rel);
    }
  }
  return out;
}

const BROWSER_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'
];
const hasBrowser = () => !!process.env.QQA_BROWSER_PATH || BROWSER_CANDIDATES.some(p => fs.existsSync(p));

function skipReason(rel) {
  if (runAll) return '';
  if (/-browser\.test\.mjs$/.test(rel) && !hasBrowser()) return '没有浏览器（设 QQA_BROWSER_PATH）';
  if (rel === 'voice/selftest.mjs') {
    return fs.existsSync(path.join(ROOT, 'voice', 'config.json'))
      ? '会调用真实语音 API（--all 才跑）'
      : '没有 voice/config.json';
  }
  if (rel === 'test-talk-decision-corpus.mjs' && !process.env.QQA_CORPUS_DIR) return '没有 QQA_CORPUS_DIR（真实聊天语料）';
  return '';
}

function runOne(rel) {
  return new Promise(resolve => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qqa-test-'));
    const started = Date.now();
    const child = spawn(process.execPath, [path.join(ROOT, rel)], {
      cwd: path.dirname(path.join(ROOT, rel)),
      env: { ...process.env, QQ_AGENT_DATA_DIR: dataDir, QQ_AGENT_SOBER_FULL_AUTOSTART: '0' },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let output = '';
    const keep = d => { output += d; if (output.length > 200_000) output = output.slice(-100_000); };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, TIMEOUT_MS);
    child.on('close', code => {
      clearTimeout(timer);
      try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch {}
      resolve({ rel, code, timedOut, output, ms: Date.now() - started });
    });
  });
}

const all = walk(ROOT).sort();
const selected = filters.length ? all.filter(rel => filters.some(f => rel.includes(f))) : all;
const queue = [];
const skipped = [];
for (const rel of selected) {
  const why = skipReason(rel);
  if (why) skipped.push({ rel, why }); else queue.push(rel);
}

console.log(`发现 ${selected.length} 个测试，运行 ${queue.length} 个，跳过 ${skipped.length} 个（并发 ${JOBS}，单个超时 ${TIMEOUT_MS / 1000}s）\n`);

const results = [];
let next = 0;
async function worker() {
  while (next < queue.length) {
    const rel = queue[next++];
    const r = await runOne(rel);
    results.push(r);
    const ok = r.code === 0 && !r.timedOut;
    console.log(`${ok ? '✓' : '✗'} ${rel}  (${(r.ms / 1000).toFixed(1)}s)${r.timedOut ? '  超时' : ok ? '' : `  退出码 ${r.code}`}`);
  }
}
await Promise.all(Array.from({ length: Math.min(JOBS, queue.length) }, worker));

const failed = results.filter(r => r.code !== 0 || r.timedOut);
for (const f of failed) {
  console.log(`\n──── ${f.rel} 输出（末尾）────`);
  console.log(f.output.trim().split('\n').slice(-40).join('\n'));
}
if (skipped.length) {
  console.log('\n跳过：');
  for (const s of skipped) console.log(`  - ${s.rel}：${s.why}`);
}
console.log(`\n通过 ${results.length - failed.length} / ${results.length}，失败 ${failed.length}，跳过 ${skipped.length}`);
process.exitCode = failed.length ? 1 : 0;
