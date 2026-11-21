// 角色各自的情绪和记忆（2026-10-31）：Claude / GPT / 千问 各有一份，互不相通。
// 小鲸鱼仍然用原来那套完整系统（emotion-life / conversation-memory / 识海），这里不碰她。
//
// · 情绪：开心 / 安心 / 精力 / 依恋 / 难过 / 疲惫 六项 0~100。
//   她说的、别人对她说的话按关键词推一下；随时间慢慢回到她自己的性格基线（GPT 天生更开心、千问更不安心……）；
//   夜里精力回升、疲惫消退。存 data/cast/<id>/emotion.json。
// · 记忆：她参与的对话攒够几句，就让她用自己的模型写 0~2 条「记住的事」；模型不可用时，
//   主人直接对她说的、像是值得记的话按原话记一条。存 data/cast/<id>/memory.json。
// · 识海：记忆按来源分簇，导出成 ui/cast-data/shihai-<id>.js（和小鲸鱼的 shihai-data.js 同一格式）。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DATA_DIR } from './config.js';
import { chatCompletionWithRetry } from './llm.js';
import { getCharacter, characterName, characterModel, personaForCharacter, DEFAULT_CHARACTER_ID } from './characters.js';

const UI_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'ui');
export const CAST_DIR = path.join(DATA_DIR, 'cast');
export const CAST_UI_DIR = path.join(UI_DIR, 'cast-data');
export const KEYS = ['开心', '安心', '精力', '依恋', '难过', '疲惫'];
const BASE = {
  deepseek: { 开心: 58, 安心: 62, 精力: 70, 依恋: 50, 难过: 12, 疲惫: 25 },
  claude: { 开心: 55, 安心: 72, 精力: 60, 依恋: 48, 难过: 14, 疲惫: 28 },
  gpt: { 开心: 74, 安心: 58, 精力: 82, 依恋: 52, 难过: 10, 疲惫: 20 },
  qwen: { 开心: 48, 安心: 50, 精力: 68, 依恋: 40, 难过: 12, 疲惫: 24 }
};
const MAX_MEM = 200;
const newId = () => crypto.randomBytes(5).toString('hex');
const clamp = (x) => Math.max(0, Math.min(100, Math.round(x * 10) / 10));
const dayKey = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const jload = (p, d) => { try { return JSON.parse(fs.readFileSync(p, 'utf8').replace(/^﻿/, '')); } catch { return d; } };
function jsave(p, o) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = p + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(o, null, 1));
  fs.renameSync(tmp, p);
}
export const isCast = (id) => !!id && id !== DEFAULT_CHARACTER_ID && !!getCharacter(id) && getCharacter(id).id === id;
const charDir = (id) => path.join(CAST_DIR, id);

/* ───────────── 情绪 ───────────── */

const RULES = [
  { re: /哈哈|嘿嘿|好耶|开心|太好了|好棒|喜欢|爱你|最好了|笑死|❤|♥|好可爱/, d: { 开心: 4, 安心: 1.5 }, why: '被逗开心了' },
  { re: /谢谢|辛苦了|多亏|靠谱|厉害|夸/, d: { 开心: 3, 安心: 2, 依恋: 1.5 }, why: '被夸了一句' },
  { re: /抱抱|贴贴|摸摸|想你|陪我|晚安|早安/, d: { 依恋: 4, 安心: 3, 开心: 2 }, why: '被惦记着' },
  { re: /难过|伤心|哭|委屈|呜呜|心疼|孤单|寂寞/, d: { 难过: 5, 开心: -3 }, why: '有点难过' },
  { re: /烦|生气|讨厌|滚|闭嘴|笨|蠢|吵死/, d: { 难过: 3, 安心: -4, 开心: -2 }, why: '被呛了一下' },
  { re: /累|困|熬夜|加班|没睡|好晚/, d: { 疲惫: 4, 精力: -3 }, why: '跟着累了' },
  { re: /吃饭|好吃|奶茶|零食|火锅|甜/, d: { 开心: 2, 精力: 2 }, why: '聊到吃的' },
  { re: /输了|出局|卧底是我|被投/, d: { 难过: 3, 开心: -2 }, why: '游戏输了' },
  { re: /赢了|获胜|猜对/, d: { 开心: 5, 精力: 1 }, why: '游戏赢了' }
];

function emotionFile(id) { return path.join(charDir(id), 'emotion.json'); }
function baseOf(id) { return BASE[getCharacter(id)?.rig] || BASE.deepseek; }

/** 读情绪并把时间推到现在（向基线回归 + 昼夜节律），不落盘。 */
function settled(id) {
  const base = baseOf(id);
  const st = jload(emotionFile(id), null) || { values: { ...base }, updatedAt: Date.now(), history: [] };
  const h = Math.max(0, Math.min(48, (Date.now() - (st.updatedAt || Date.now())) / 3600000));
  if (h > 0.02) {
    const k = 1 - Math.pow(0.9, h);   // 每小时往基线回 10%
    for (const key of KEYS) st.values[key] = clamp((st.values[key] ?? base[key]) + (base[key] - (st.values[key] ?? base[key])) * k);
    const hour = new Date().getHours();
    const night = hour >= 23 || hour < 7;
    st.values.精力 = clamp(st.values.精力 + (night ? 4 : -1.2) * h);
    st.values.疲惫 = clamp(st.values.疲惫 + (night ? -4 : 1) * h);
    st.updatedAt = Date.now();
  }
  return st;
}

export function moodText(v) {
  if (v.难过 >= 45) return ['有点低落', '心里压着点事，不太想说话。'];
  if (v.疲惫 >= 65 || v.精力 <= 25) return ['累了，想歇会儿', '精力见底了，反应会慢一点。'];
  if (v.开心 >= 72 && v.安心 >= 60) return ['心情很好', '开心写在脸上，话也多了。'];
  if (v.依恋 >= 70) return ['有点黏人', '想多待在一起一会儿。'];
  if (v.安心 < 40) return ['有点不安', '说不上为什么，心里不太踏实。'];
  if (v.开心 >= 55) return ['平静，挺开心的', '精力还不错，状态在线。'];
  return ['平静', '没什么特别的起伏。'];
}

export function applyEmotion(id, delta, why, { silent = false } = {}) {
  const st = settled(id);
  const changed = {};
  for (const [k, d] of Object.entries(delta)) {
    const before = st.values[k];
    st.values[k] = clamp(before + d);
    if (st.values[k] !== before) changed[k] = Math.round((st.values[k] - before) * 10) / 10;
  }
  if (!Object.keys(changed).length) return;
  // silent=true：定时漂移用，不往情绪历史里刷屏（那 60 条留给真正让她动心的事）
  if (!silent) st.history = [...(st.history || []), { at: Date.now(), why, delta: changed }].slice(-60);
  st.updatedAt = Date.now();
  jsave(emotionFile(id), st);
  exportShihai(id);
}

export function emotionView(id) {
  const st = settled(id);
  const [mood, sub] = moodText(st.values);
  return { values: st.values, base: baseOf(id), mood, sub, history: (st.history || []).slice(-20).reverse(), updatedAt: st.updatedAt };
}

/** 给她的提示词用的一行：现在的心情。 */
export function emotionLine(id) {
  const v = settled(id).values;
  const [mood] = moodText(v);
  return `【${characterName(getCharacter(id))}此刻的心情】${mood}（开心 ${Math.round(v.开心)} · 安心 ${Math.round(v.安心)} · 精力 ${Math.round(v.精力)} · 难过 ${Math.round(v.难过)} · 疲惫 ${Math.round(v.疲惫)}）——自然流露就好，不要报数字。`;
}

/* ───────────── 记忆 ───────────── */

function memoryFile(id) { return path.join(charDir(id), 'memory.json'); }
function memState(id) { return jload(memoryFile(id), null) || { items: [], pending: [], lastExtractAt: 0, usage: { day: dayKey(), calls: 0 } }; }

export function memoryView(id) {
  const m = memState(id);
  return { items: [...m.items].reverse(), pending: m.pending.length };
}

export function addMemory(id, { title, text, mood = '平静', where = '手动添加' }) {
  const m = memState(id);
  const t = String(title || '').trim().slice(0, 16);
  const body = String(text || '').trim().slice(0, 120);
  if (!t && !body) throw new Error('写点内容吧');
  m.items.push({ id: newId(), at: Date.now(), title: t || body.slice(0, 10), text: body || t, mood: String(mood).slice(0, 4), where });
  m.items = m.items.slice(-MAX_MEM);
  jsave(memoryFile(id), m);
  exportShihai(id);
}

export function removeMemory(id, memId) {
  const m = memState(id);
  m.items = m.items.filter((x) => x.id !== memId);
  jsave(memoryFile(id), m);
  exportShihai(id);
}

const WORTH = /我(喜欢|讨厌|害怕|想要|打算|明天|最近|生日|养了|在学|是)|记得|别忘|答应|以后|下次|生日|考试|面试|搬家|生病/;
const MOODS = ['开心', '平静', '安心', '好奇', '委屈', '难过', '烦躁', '期待'];

async function extract(id, chat) {
  const m = memState(id);
  if (!m.pending.length) return;
  const lines = m.pending.splice(0, m.pending.length);
  m.lastExtractAt = Date.now();
  if (m.usage.day !== dayKey()) m.usage = { day: dayKey(), calls: 0 };
  const ch = getCharacter(id);
  const name = characterName(ch);
  const where = lines[lines.length - 1].where;
  let items = [];
  if (m.usage.calls < 40) {
    m.usage.calls += 1;
    try {
      const r = await chat({
        messages: [
          { role: 'system', content: `你是「${name}」。${String(personaForCharacter(ch, '').roleText || '').split('\n').slice(0, 8).join(' ')}\n你在整理自己的记忆：从刚才的对话里挑出值得记住的事（关于主人、关于朋友们、或者让你有感触的瞬间）。没什么值得记的就返回空数组。` },
          { role: 'user', content: `对话（${where}）：\n${lines.map((l) => `${l.who}：${l.text}`).join('\n')}\n\n只输出 JSON 数组，0~2 条：[{"title":"≤10字的小标题","mood":"${MOODS.join('/')} 选一个","text":"≤50字，用第三人称写发生了什么、你怎么想"}]` }
        ],
        temperature: 0.7,
        maxTokens: 400,
        skillContext: { thinkingMode: 'off', character: id, purpose: 'cast-memory' },
        primaryModel: characterModel(ch)
      });
      const raw = String(r?.message?.content || '');
      const arr = raw.match(/\[[\s\S]*\]/);
      if (!arr) throw new Error('不是 JSON 数组');   // 答非所问 → 走下面的兜底
      const j = JSON.parse(arr[0]);
      items = (Array.isArray(j) ? j : []).slice(0, 2).filter((x) => x && (x.title || x.text));
    } catch { items = null; }
  } else items = null;
  if (items === null) {
    // 模型不可用：主人直接说的、像是值得记的话，按原话记下
    items = lines.filter((l) => l.fromUser && WORTH.test(l.text)).slice(-2)
      .map((l) => ({ title: l.text.replace(/\s+/g, '').slice(0, 10), mood: '平静', text: `主人说：「${l.text.slice(0, 60)}」` }));
  }
  for (const it of items) {
    m.items.push({ id: newId(), at: Date.now(), title: String(it.title || '').slice(0, 16), text: String(it.text || '').slice(0, 120), mood: MOODS.includes(it.mood) ? it.mood : '平静', where });
  }
  m.items = m.items.slice(-MAX_MEM);
  jsave(memoryFile(id), m);
  if (items.length) exportShihai(id);
}

/* ───────────── 识海导出 ───────────── */

const SPOTS = [[0, 0], [-0.6, -0.45], [0.58, -0.4], [0.52, 0.48], [-0.55, 0.5], [0.05, 0.75], [0.05, -0.8]];
export function exportShihai(id) {
  try {
    const m = memState(id);
    const groups = new Map();
    for (const it of m.items) {
      const k = it.where || '其他';
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(`${it.title}|${dayKey(it.at)}|${it.mood}|${it.text}`.replace(/\n/g, ' '));
    }
    const cl = [...groups.entries()].slice(0, SPOTS.length).map(([k, list], i) => [k, SPOTS[i][0], SPOTS[i][1], list.slice(-40)]);
    // life：识海右侧「此刻」面板用的身心数值（和小鲸鱼那份同一结构，取自她自己的情绪）
    const v = settled(id).values;
    const life = { energy: v.精力 / 100, fatigue: v.疲惫 / 100, load: 0.1, emotions: { 安心: v.安心 / 100, 开心: v.开心 / 100, 心动: v.依恋 / 100, 委屈: v.难过 / 100, 平静: Math.max(0, 1 - v.难过 / 100 - 0.3) } };
    const data = { cl, life, meta: { at: new Date().toISOString(), char: id, name: characterName(getCharacter(id)) } };
    fs.mkdirSync(CAST_UI_DIR, { recursive: true });
    fs.writeFileSync(path.join(CAST_UI_DIR, `shihai-${id}.js`), `/* 自动生成：${data.meta.name} 的识海（src/cast-life.js） */\nwindow.__SHIHAI_DATA=${JSON.stringify(data)};\n`);
  } catch { /* 导出失败不影响对话 */ }
}

/* ───────────── 对外：喂对话 ───────────── */

const busy = new Set();
/**
 * 她参与的一句话。who：说话人名字；fromUser：是不是主人说的；self：是不是她自己说的；where：哪个场合。
 */
export function observe(id, { who, text, fromUser = false, self = false, where = '聊天', toHer = false }, { chat = chatCompletionWithRetry } = {}) {
  if (!isCast(id)) return;
  const t = String(text || '').trim();
  if (!t) return;
  try {
    // 情绪：别人对她说的话影响更大；她自己说的只带一点（说出来的情绪会反过来影响自己）
    const k = self ? 0.4 : toHer || fromUser ? 1 : 0.6;
    const delta = {};
    let why = '';
    for (const r of RULES) if (r.re.test(t)) { for (const [kk, d] of Object.entries(r.d)) delta[kk] = (delta[kk] || 0) + d * k; why ||= r.why; }
    if (fromUser && toHer) { delta.依恋 = (delta.依恋 || 0) + 1.5; delta.安心 = (delta.安心 || 0) + 1; why ||= '主人找她说话'; }
    if (self) { delta.精力 = (delta.精力 || 0) - 0.4; delta.疲惫 = (delta.疲惫 || 0) + 0.3; }
    if (Object.keys(delta).length) applyEmotion(id, delta, `${why || '聊了几句'}（${where}）`);
    // 记忆：攒句子
    const m = memState(id);
    m.pending.push({ who, text: t.slice(0, 200), fromUser, where, at: Date.now() });
    m.pending = m.pending.slice(-30);
    jsave(memoryFile(id), m);
    const due = m.pending.length >= 12 || (m.pending.length >= 6 && Date.now() - (m.lastExtractAt || 0) > 10 * 60000);
    if (due && !busy.has(id)) {
      busy.add(id);
      extract(id, chat).catch(() => {}).finally(() => busy.delete(id));
    }
  } catch { /* 旁路：不影响对话 */ }
}

export function castLifeView(id) {
  return { id, name: characterName(getCharacter(id)), rig: getCharacter(id)?.rig, emotion: emotionView(id), memory: memoryView(id) };
}

/* ───────────── 念头池（2026-11-06）─────────────
   她独处时心里冒出来的话。由 social-life 定期生成（按人设+此刻作息+情绪），
   存在 cast/<id>/thoughts.json；一部分会被她自己说出口（social-life 择机发送），
   没说出口的留在池里。和情绪一样，四个人各一份，互不相通。 */
export function thoughtFile(id) { return path.join(charDir(id), 'thoughts.json'); }

export function addThought(id, { text, mood = '', where = '' }) {
  const t = String(text || '').trim();
  if (!t) return null;
  const list = jload(thoughtFile(id), []) || [];
  const item = { id: newId(), at: Date.now(), text: t.slice(0, 80), mood: String(mood || '').slice(0, 12), where: String(where || '').slice(0, 20) };
  jsave(thoughtFile(id), [...list, item].slice(-30));
  return item;
}

/** 取一条还没说出口的念头（最新的优先）。 */
export function peekThought(id) {
  const list = jload(thoughtFile(id), []) || [];
  return list.filter((x) => !x.usedAt).pop() || null;
}

export function markThoughtUsed(id, tid) {
  const list = jload(thoughtFile(id), []) || [];
  for (const x of list) if (x.id === tid) x.usedAt = Date.now();
  jsave(thoughtFile(id), list);
}

export function thoughtView(id) {
  return jload(thoughtFile(id), []) || [];
}
