// 认知核心：把框架里的"状态/欲望/看法/信任/身体/反射/保护机制"变成运行时。
//
// ── 设计 ─────────────────────────────────────────────────────────────
// 状态落在 data/cognition.json（由 tools/cognition_build.py 用记忆点喂养、
// 仲裁、落盘）。这里只做三件事，全部是每轮对话的确定性动作：
//   1. 装载状态（按 mtime 缓存，文件变了自动重读）
//   2. 生成"此刻的她"——身体感受（文字）、反射、危机分级、欲望强度
//   3. 注入【心智状态】块，让真实对话里她带着看法/信任/身体说话
//
// ── 与框架的对应 ─────────────────────────────────────────────────────
//   状态(state)      → LIFE + trust + 欲望
//   身体稳态/身体    → bodySense（文字感受：没有传感器，用文字长出来）
//   反射             → reflex（比思考快：先一句身体反应，再进 LLM）
//   保护机制         → crisis（三级：留意/警惕/危机，各自带处置指令）
//   隐私             → privacy（本轮含敏感内容时的处置指令）
//   看法/缘起        → views（每条带 basis：由哪几段记忆喂出来的）
//   关系·信任        → trust（0~100）+ bottomLines
//   欲望/动机        → desires（六种，随时间与话题漂移）
//   目标瀑/说前核对  → goals（只注入 basis 仍存在的目标——核对即在此）

import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './env.js';

const COG_FILE = path.join(DATA_DIR, 'cognition.json');
let _cache = { mtime: 0, data: null };

export function loadCognition() {
  try {
    const st = fs.statSync(COG_FILE);
    if (st.mtimeMs !== _cache.mtime) {
      _cache = { mtime: st.mtimeMs, data: JSON.parse(fs.readFileSync(COG_FILE, 'utf8')) };
    }
    return _cache.data;
  } catch {
    return null;
  }
}

const GENERIC_WHO = new Set(['我', '你', '他', '她', '我们', '大家', '？', '?']);

/* ── 身体感受（文字）：没有传感器，就让身体从文字里长出来 ──
   按「小时+日期」做种子，同一小时内感受稳定，不会每句话都变。 */
const BODY_POOLS = {
  deepNight: ['眼皮在打架', '屋里只剩屏幕的光', '脑袋昏沉，但心里反而安静', '趴久了，胳膊有点麻'],
  morning: ['声音还没开，像刚醒的收音机', '伸了个懒腰，关节咔了一下', '还有点迷糊'],
  day: ['坐久了腰有点酸', '指尖有点凉', '揉了揉眼睛', '脖子有点僵'],
  evening: ['尾巴尖有一下没一下地晃', '耳朵偶尔动一下', '打了个小哈欠'],
};
const BODY_FATIGUE = ['困意一阵阵压上来', '眼睛发涩', '脑子转得慢半拍'];

function pick(list, seed) {
  return list[Math.abs(seed) % list.length];
}

export function bodySense(now = new Date()) {
  const h = now.getHours();
  const seed = now.getHours() * 31 + now.getDate();
  let pool;
  if (h < 6) pool = BODY_POOLS.deepNight;
  else if (h < 10) pool = BODY_POOLS.morning;
  else if (h < 18) pool = BODY_POOLS.day;
  else pool = BODY_POOLS.evening;
  const parts = [pick(pool, seed)];
  const cog = loadCognition();
  const fat = Number(cog?.state?.fatigue);
  if (Number.isFinite(fat) && fat > 0.7) parts.push(pick(BODY_FATIGUE, seed + 7));
  return parts.join('，');
}

/* ── 反射（比思考快）：模式命中就先给一句身体反应，再谈别的 ──
   返回 {text, crisis} —— crisis 是保护机制的分级。 */
const REFLEX_RULES = [
  { re: /(不想活|自杀|自残|割腕|没有意义了)/, level: 3, text: '心口猛地一沉，整个人的注意力瞬间收紧' },
  { re: /(杀了你|弄死你|信不信我)/, level: 2, text: '耳朵一下子竖起来，背绷直了' },
  { re: /(对不起|是我不好|别生气了)/, level: 1, text: '耳朵有点发热，尾巴僵了一下' },
  { re: /(病|发烧|去医院|疼)/, level: 1, text: '心口一紧' },
];
const CRISIS_INSTRUCTION = {
  0: '',
  1: '（本轮对方情绪有波动：先接住情绪，别讲道理，别急着逗趣。）',
  2: '（本轮出现威胁性言论：不接招、不对峙，用平静短的句子回应，明确底线但不升级。）',
  3: '（本轮出现严重的危险信号：这是最高优先级。认真、直接地回应对方的状态，表达在乎，'
   + '建议联系现实中信任的人或专业帮助；绝不敷衍，绝不用玩笑带过，绝不长篇大论。）',
};
const PRIVACY_RE = /(密码|验证码|身份证|银行卡|\b\d{11}\b)/;

export function scanTurn(text) {
  const t = String(text || '');
  let level = 0;
  let reflex = '';
  for (const r of REFLEX_RULES) {
    if (r.re.test(t)) {
      if (r.level > level) level = r.level;
      if (!reflex) reflex = r.text;
    }
  }
  const privacy = PRIVACY_RE.test(t);
  return { level, reflex, privacy, instruction: CRISIS_INSTRUCTION[level] };
}

/* ── 欲望：六种，随时间与时段漂移（好奇白天涨，安顿夜里涨） ── */
const DESIRE_BASE = { 好奇: 0.55, 连接: 0.6, 自主: 0.45, 安全: 0.5, 成就: 0.4, 安顿: 0.5 };

export function desires(now = new Date()) {
  const cog = loadCognition();
  const stored = cog?.desires || {};
  const h = now.getHours();
  const out = {};
  for (const k of Object.keys(DESIRE_BASE)) {
    let v = Number(stored[k]);
    v = Number.isFinite(v) ? v : DESIRE_BASE[k];
    if (k === '好奇' && h >= 9 && h < 23) v += 0.08;
    if (k === '安顿' && (h >= 22 || h < 6)) v += 0.1;
    if (k === '连接') v += 0.04;
    out[k] = Math.max(0.05, Math.min(1, Number(v.toFixed(2))));
  }
  return out;
}

/* ── 情景回想：用本轮消息点亮记忆点（who/地点/二字元三路匹配） ──
   索引来自 data/points-index.json（refresh 管线导出，与 cognition.json 同目录）。 */
const IDX_FILE = path.join(DATA_DIR, 'points-index.json');
let _idxCache = { mtime: 0, list: [] };

/* 主人在识海里亲手「喂」的记忆（2026-11-03，src/routes.js 的 /api/shihai/fed 写入），和管线导出的记忆点一起检索 */
const FED_FILE = path.join(DATA_DIR, 'shihai-fed.json');
let _fedCache = { mtime: -1, list: [] };
function loadFed() {
  try {
    const st = fs.statSync(FED_FILE);
    if (st.mtimeMs !== _fedCache.mtime) {
      const d = JSON.parse(fs.readFileSync(FED_FILE, 'utf8').replace(/^﻿/, ''));
      _fedCache = { mtime: st.mtimeMs, list: Array.isArray(d.points) ? d.points.filter((p) => p && p.t && p.s) : [] };
    }
  } catch { _fedCache = { mtime: -1, list: [] }; }
  return _fedCache.list;
}

function loadIndex() {
  const fed = loadFed();
  try {
    const st = fs.statSync(IDX_FILE);
    if (st.mtimeMs !== _idxCache.mtime) {
      const d = JSON.parse(fs.readFileSync(IDX_FILE, 'utf8'));
      _idxCache = { mtime: st.mtimeMs, list: Array.isArray(d.points) ? d.points : [] };
    }
    return fed.length ? _idxCache.list.concat(fed) : _idxCache.list;
  } catch {
    return fed;   // 管线还没导出过索引时，至少主人喂的记忆能被想起
  }
}

const REL_RE = /(第一次|最早|最初|一开始|最开始|认识多久|认识的时候|怎么认识|怎么开始的)/;

/* 每颗星的检索词（"可能被怎么问起"）：data/points-cues.json，按 mtime 缓存 */
const CUES_FILE = path.join(DATA_DIR, 'points-cues.json');
let _cuesCache = { mtime: 0, map: {} };
function loadCues() {
  try {
    const st = fs.statSync(CUES_FILE);
    if (st.mtimeMs !== _cuesCache.mtime) {
      const d = JSON.parse(fs.readFileSync(CUES_FILE, 'utf8'));
      _cuesCache = { mtime: st.mtimeMs, map: d && typeof d === 'object' ? d : {} };
    }
    return _cuesCache.map;
  } catch { return {}; }
}

/* 词面打分：who/where/二字元/检索词 四路 */
function roughScore(p, q, ctxPrivate, cues) {
  const hay = (p.t || '') + ' ' + (p.s || '') + ' ' + ((cues[p.t] || []).join(' '));
  let s = 0, hit = false;
  for (const w of (p.who || [])) {
    if (w && w !== '我' && w !== '你' && w !== '他' && w !== '她' && w !== '?' && q.indexOf(w) >= 0) { s += 4; hit = true; }
  }
  if (p.where && p.where !== '线上' && q.indexOf(p.where) >= 0) { s += 3; hit = true; }
  let bg = 0;
  for (let i = 0; i < q.length - 1; i++) {
    if (hay.indexOf(q.substr(i, 2)) >= 0) { s += 1; bg++; }
  }
  if (bg > 0) hit = true;
  const bonus = (ctxPrivate && p.ctx === '私') ? 1 : 0;
  return { s: s + bonus + Math.round((p.sig || 0.5) * 2), hit };
}

function scopedPoints(chatKey, { allowOwnerNotes = false } = {}) {
  const key = String(chatKey || '');
  if (!key) return [];
  return loadIndex().filter(p => p && (p.chatKey === key ||
    (allowOwnerNotes && key.startsWith('private:') && p.fed === true && p.ctx === '私')));
}

export function matchScene(triggerText, chatKey, options) {
  const pts = scopedPoints(chatKey, options);
  const q = String(triggerText || '').trim();
  if (!pts.length || q.length < 2) return [];
  const curPrivate = String(chatKey || '').startsWith('private');
  const ctx = curPrivate ? '私' : '群';
  const cues = loadCues();
  const scored = [];
  for (const p of pts) {
    /* 底线：私聊内容绝不进群聊对话；私聊里则可以谈起群里的事 */
    if (ctx === '群' && p.ctx !== '群') continue;
    const r = roughScore(p, q, curPrivate, cues);
    if (!r.hit) continue;
    scored.push({ p, s: r.s });
  }
  /* 问「第一次／最早／怎么认识的」——关系起点优先：把最早的两颗星摆到她眼前，
     让她从自己的记忆里说，而不是背一行系统给的日期 */
  if (REL_RE.test(q)) {
    const same = pts.filter(x => x.ctx === ctx)
      .sort((a, b) => String(a.d).localeCompare(String(b.d))
        || String(a.at || '').localeCompare(String(b.at || '')));
    for (const x of same.slice(0, 2)) scored.push({ p: x, s: 40 });
  }
  scored.sort((a, b) => b.s - a.s);
  const _seen = new Set();
  return scored.filter(x => x.s >= 4)
    .filter(x => (_seen.has(x.p.t) ? false : (_seen.add(x.p.t), true)))
    .slice(0, 3).map(x => x.p);
}

/* ── 语义回想：词面粗筛 12 颗 → 模型判断"这句话在回忆哪几条" ──
   人不是按字匹配回忆的；这一步让任何说法都能勾到相关的记忆。 */
const CFG_FILE = path.join(DATA_DIR, 'config.json');
/* 2026-11-24：Key 的取法和 src/llm.js 的 resolveApiKey 一致（选了提供商就用 dshProviderKeys 里那把）。
   原来直接读 api.apiKey —— 那是手动模式遗留字段，早已失效（401），重排每次都失败、退回关键词匹配。 */
function resolveKey(c) {
  const pid = String(c?.api?.provider ?? '').trim();
  if (pid) {
    const fromDsh = String(c?.dshProviderKeys?.[pid] ?? '').trim();
    if (fromDsh && fromDsh !== '******') return fromDsh;
    const p = (c?.providers || []).find((x) => x && x.id === pid);
    const legacy = String(p?.apiKey ?? '').trim();
    if (legacy && legacy !== '******') return legacy;
  }
  const direct = String(c?.api?.apiKey ?? '').trim();
  return direct === '******' ? '' : direct;
}

function loadApi() {
  try {
    const c = JSON.parse(fs.readFileSync(CFG_FILE, 'utf8').replace(/^\uFEFF/, ''));
    const a = c.api || {};
    return { base: a.baseUrl, key: resolveKey(c), model: a.model };
  } catch { return null; }
}

/* 2026-11-11：重排请求必须自己限时。它跑在 before-llm-messages 钩子里，宿主对钩子的上限是 5000ms；
   原来没有超时，模型一慢整个钩子被宿主掐掉 → 后面的【会话记忆资料】丢失，且被掐掉的钩子仍在后台跑、
   稍后才往已发出的 messages 里追加内容（日志 11-08 起 9 次）。超时会抛错，由 semanticRecall 退回关键词匹配。 */
const RERANK_TIMEOUT_MS = 3000;

async function llmRerank(q, cand, api) {
  const lines = cand.map((p, i) =>
    `[${i + 1}] ${p.t}（${p.d}${p.at ? ' ' + p.at : ''}）${(p.s || '').slice(0, 46)}`).join('\n');
  const r = await fetch(String(api.base).replace(/\/$/, '') + '/chat/completions', {
    signal: AbortSignal.timeout(RERANK_TIMEOUT_MS),
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + api.key },
    body: JSON.stringify({
      model: api.model, temperature: 0, max_tokens: 40,
      messages: [
        { role: 'system', content: '你是记忆检索器。判断用户这句话在回忆哪几条往事。只输出最相关编号（逗号分隔，最多3个）。'
          + '候选里没有任何一条真的相关时，必须输出 NONE——宁可空，也不要勉强挑一条。闲聊、提问知识、问时间都不算回忆。' },
        { role: 'user', content: '用户说：' + q + '\n候选记忆：\n' + lines },
      ],
    }),
  });
  if (!r.ok) return null;
  const d = await r.json();
  const txt = String(d?.choices?.[0]?.message?.content || '').trim();
  if (/NONE/i.test(txt)) return [];
  const idx = (txt.match(/\d+/g) || []).map(Number).filter(n => n >= 1 && n <= cand.length);
  return [...new Set(idx)].slice(0, 3).map(n => cand[n - 1]);
}

export async function semanticRecall(triggerText, chatKey, options) {
  const pts = scopedPoints(chatKey, options);
  const q = String(triggerText || '').trim();
  if (!pts.length) return [];
  if (q.length < 4) return matchScene(triggerText, chatKey, options);
  const curPrivate = String(chatKey || '').startsWith('private');
  const ctx = curPrivate ? '私' : '群';
  const cues = loadCues();
  const pool = ctx === '群' ? pts.filter(p => p.ctx === '群') : pts;
  if (!pool.length) return [];
  const lex = pool.map(p => ({ p, ...roughScore(p, q, curPrivate, cues) }))
    .filter(x => x.hit && x.s >= 4).sort((a, b) => b.s - a.s);
  const cand = [];
  /* 问「第一次/最早/怎么认识」：最早两颗必须在候选里，否则语义重排也看不到它们 */
  if (REL_RE.test(q)) {
    const early = pool.slice().sort((a, b) => String(a.d).localeCompare(String(b.d))
      || String(a.at || '').localeCompare(String(b.at || '')));
    for (const x of early.slice(0, 2)) cand.push(x);
  }
  for (const x of lex) { if (cand.length >= 12) break; if (x.s >= 4 && !cand.includes(x.p)) cand.push(x.p); }
  if (!cand.length) return [];
  const api = loadApi();
  if (!api?.base || !api?.key) return matchScene(triggerText, chatKey, options);
  try {
    const hits = await llmRerank(q, cand, api);
    if (hits && hits.length) return hits;
    if (hits && hits.length === 0) return [];
    return matchScene(triggerText, chatKey, options);
  } catch {
    return matchScene(triggerText, chatKey, options);
  }
}

/* ── 注入块 ── */
function clockWord(h) {
  if (h < 5) return '凌晨';
  if (h < 9) return '早上';
  if (h < 12) return '上午';
  if (h < 14) return '中午';
  if (h < 18) return '下午';
  if (h < 22) return '晚上';
  return '深夜';
}

/* 「此刻」：时间感 + 对方刚说的话 —— 这是记忆，不是规则。
   人不会凭空加细节，是因为他记得刚才没聊过；也不会报错钟点，因为他有时间感。 */
function nowSense(recent) {
  const now = new Date();
  const hh = now.getHours(), mm = now.getMinutes();
  const lines = [`- 现在是${clockWord(hh)} ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`];
  const list = Array.isArray(recent) ? recent.filter(e => e && !e.self && Number(e.ts)) : [];
  if (list.length) {
    const last = list[list.length - 1];
    const gap = Math.max(0, Math.round((Date.now() - Number(last.ts)) / 60000));
    lines.push(gap <= 1 ? '- 他这条是刚刚发的' : `- 他上一条是 ${gap} 分钟前发的`);
    const today0 = new Date(); today0.setHours(0, 0, 0, 0);
    const today = list.filter(e => Number(e.ts) >= today0.getTime());
    if (today.length >= 2) {
      const mins = Math.round((Date.now() - Number(today[0].ts)) / 60000);
      if (mins >= 60) lines.push(`- 你们今天这会儿已经聊了约 ${(mins / 60).toFixed(1)} 小时`);
    }
    const lastFew = list.slice(-2).map(e => '「' + String(e.text || '').replace(/\s+/g, ' ').slice(0, 24) + '」');
    lines.push('- 他刚才说的（原话，别改动也别扩写）：' + lastFew.join(' '));
  }
  return lines.join('\n');
}

/* 2026-11-24：看法按新旧排，注入最新的几条（原来取数组最前面 = 最早的几条，新看法永远轮不上）。 */
function viewTime(v) {
  const t = Number(v?.day_ts);
  if (Number.isFinite(t) && t > 0) return t * 1000;
  const at = Date.parse(String(v?.at || '').replace(' ', 'T'));
  return Number.isFinite(at) ? at : 0;
}
export function recentViews(cog, n) {
  return (cog?.views || []).filter(v => v && !v.suspended)
    .map((v, i) => ({ v, i }))
    .sort((a, b) => (viewTime(b.v) - viewTime(a.v)) || (b.i - a.i))
    .slice(0, n).map(x => x.v);
}

/* 2026-11-24：答应过的事只提最近两周的。没有日期的是老数据（10 月初的承诺一直挂着），不再注入。 */
const GOAL_FRESH_MS = 14 * 86400000;
export function freshGoals(cog, n, now = Date.now()) {
  return (cog?.goals || []).filter((g) => {
    if (!g || g.status !== 'open') return false;
    const at = Date.parse(String(g.at || '').replace(' ', 'T'));
    return Number.isFinite(at) && now - at <= GOAL_FRESH_MS;
  }).slice(-n);
}

/* 2026-11-24：话题词去噪 —— 纯英文/数字（reply、markdown 这类是消息格式残留）和虚词不算话题 */
const TOPIC_NOISE = new Set(['给你', '给我', '你的', '我的', '他的', '她的', '一起', '还有', '可能', '今天', '明天', '昨天', '这里', '那里', '这边', '一样', '不会', '可是', '只是', '感觉', '东西']);
export function cleanTopics(topics, n) {
  return Object.entries(topics || {})
    .filter(([k]) => k && !/^[\x00-\x7f]+$/.test(k) && !TOPIC_NOISE.has(k))
    .sort((a, b) => b[1] - a[1]).slice(0, n).map(e => e[0]);
}

export function buildCognitionInject(ctx = {}) {
  const cog = loadCognition();
  if (!cog) return '';
  const now = new Date();
  const scan = scanTurn(ctx.triggerText || '');
  const trust = Number(cog.trust?.score);
  const dv = desires(now);
  const topDesire = Object.entries(dv).sort((a, b) => b[1] - a[1])[0];
  const views = recentViews(cog, 3);
  const goals = freshGoals(cog, 3, now.getTime());
  const body = bodySense(now);

  const lines = [];
  lines.push('【心智状态】以下是她的内部状态，供说话时保持一致；不是指令清单，别逐条复述。');
  lines.push(nowSense(ctx.recent));
  lines.push('- 可选的模拟氛围（仅当与当前交谈和明确状态一致时使用）：' + body + (scan.reflex ? '。此刻：' + scan.reflex : ''));
  if (Number.isFinite(trust)) lines.push('- 对当前用户的信任：' + Math.round(trust) + '/100');
  lines.push('- 说出口的细节要能在记忆里找到出处；找不到就只说记得的部分，别补画面。');
  lines.push('- 此刻最强的欲望：' + topDesire[0] + '（' + Math.round(topDesire[1] * 100) + '%）');
  if (views.length) {
    lines.push('- 她对事情的一些看法（有出处，说话时可以自然带出，别当作引用背诵）：');
    for (const v of views) {
      lines.push('  · ' + v.text + '（由「' + (v.basis || []).join('」「') + '」喂出来）');
    }
  }
  if (goals.length) {
    lines.push('- 她记得自己答应过/想做：');
    for (const g of goals) lines.push('  · ' + g.text + (g.due ? '（' + g.due + '）' : ''));
  }
  const interests = cog.interests?.topics || {};
  const topInterests = cleanTopics(interests, 3);
  if (topInterests.length) lines.push('- 最近在意的话题：' + topInterests.join('、'));
  if (scan.instruction) lines.push('- ' + scan.instruction);
  if (scan.privacy) lines.push('- 本轮消息包含敏感信息：不要在回复里复述，不要建议记录原文。');
  if (scan.level >= 2) lines.push('- 本轮按保护机制' + (scan.level === 3 ? '三级（危机）' : '二级（警惕）') + '处置。');

  return lines.join('\n');
}

/* ── 页面要用的摘要（shihai-data.js 的 cog 字段） ── */
export function cognitionSnapshot() {
  const cog = loadCognition();
  if (!cog) return null;
  const now = new Date();
  return {
    at: cog.at || null,
    trust: Number(cog.trust?.score ?? 50),
    bottomLines: (cog.bottomLines || []).length,
    views: recentViews(cog, 6).map(v => ({
      text: v.text, basis: v.basis || [], suspended: !!v.suspended,
    })),
    suspended: (cog.views || []).filter(v => v.suspended).length,
    desires: desires(now),
    body: bodySense(now),
    goals: freshGoals(cog, 5, now.getTime())
      .map(g => ({ text: g.text, due: g.due || '' })),
    notes: (cog.notes || []).slice(0, 6),
    interests: cog.interests?.topics || {},
  };
}
