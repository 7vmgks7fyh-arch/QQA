// 回归：拿全部历史真实发言跑「对话状态决策句」判据，命中即人工复核
// 用法：QQA_CORPUS_DIR=D:\QQAgent\data node test-talk-decision-corpus.mjs
// （只读语料；不设时默认读 <程序目录>/data。语料目录不存在就跳过，不算失败）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { providers } from './plugins/reply-safety/index.js';

const judge = providers['reply.is-talk-decision'];
// 以前写死 C:/Users/Administrator/Desktop/QQAgent/data，换了安装位置就必挂
const ROOT = process.env.QQA_CORPUS_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), 'data');
if (!fs.existsSync(path.join(ROOT, 'sessions')) && !fs.existsSync(path.join(ROOT, 'messages'))) {
  console.log(`跳过：语料目录 ${ROOT} 下没有 sessions/ 或 messages/（设 QQA_CORPUS_DIR 指向真实数据目录再跑）`);
  process.exit(0);
}

const texts = new Map();   // text -> 次数
function add(t) {
  const s = String(t || '').trim();
  if (!s) return;
  texts.set(s, (texts.get(s) || 0) + 1);
}

// ① 会话存档里的 sent（她真正发出去的）
const sesDir = path.join(ROOT, 'sessions');
for (const f of fs.existsSync(sesDir) ? fs.readdirSync(sesDir) : []) {
  if (!f.endsWith('.json')) continue;
  try {
    const s = JSON.parse(fs.readFileSync(path.join(sesDir, f), 'utf8'));
    for (const item of s.sent || []) add(item?.text);
    for (const m of s.messages || []) if (m?.self) add(m.text);
  } catch { /* 坏文件跳过 */ }
}

// ② 聊天存档里的 self 消息
const msgDir = path.join(ROOT, 'messages');
for (const f of fs.existsSync(msgDir) ? fs.readdirSync(msgDir) : []) {
  if (!f.endsWith('.json')) continue;
  try {
    const d = JSON.parse(fs.readFileSync(path.join(msgDir, f), 'utf8'));
    for (const m of d.messages || []) if (m?.self) add(m.text);
  } catch { /* ignore */ }
}

let total = 0, hits = 0;
const hitList = [];
for (const [t, n] of texts) {
  total += n;
  if (judge({ text: t }).decision) { hits += n; hitList.push([t, n]); }
}

console.log(`语料：${texts.size} 条去重 / ${total} 条发言`);
console.log(`命中：${hitList.length} 条去重 / ${hits} 条发言\n`);
for (const [t, n] of hitList) console.log(`x${n}  ${JSON.stringify(t)}`);
