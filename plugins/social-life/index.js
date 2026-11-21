// 社交生活（social-life / plugins/）—— 让"她们"像真人一样报备、分享、惦记、改主意。
//
// 为什么另起一个插件，而不是塞进 inner-world：
//   · inner-world 是**单角色**的（ownerQQ + 一份 state），而且它的生活素材来自
//     emotion-life 的 personalLife —— 那套没有地点、没有"出门/回来"。
//     四个角色里只有小鲸鱼在那边有声音，Claude / GPT / 千问 从来不会主动说话。
//   · her-world 有全街区、作息、照片，但它是"生活引擎"，不做社交判断，也不发消息。
//   这一层只做三件事：**判断此刻有没有值得说的事 → 用她的语气写出来 → 按分寸发出去**。
//
// 行为边界（写死在代码里，不交给模型"自由发挥"）：
//   · 只报备有数据出处的事：已经出门（current.tag=out）、作息里定下的外出吃饭、
//     刚被打断/改主意。不提前编"下午三点去美术馆"。
//   · 卫生间/浴室不拍照、不描述。
//   · 深夜静默、每人每天上限、同一类事冷却、连着两条没被回就降频。
//   · 和小鲸鱼的 inner-world 共用一个发送闸（proactive-coordinator），
//     并额外避开对方刚发过的 70 分钟，免得两个人格同时刷屏。
//
// 与其它模块的联动：
//   · 读 her-world：地点、正在做什么、天色、朋友 → 一切"在哪/和谁"以它为准
//   · 读 cast-life / emotion-life：心情 → 只改语气，不改事实
//   · 读 inner-world state：对方的去向、最后一条消息时间、其它人格刚发过没有
//   · 只让这个 QQ 号自己的角色主动发言，不再改写 config.characters.byChat（2026-11-12 用户："不要值班"）

import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, getConfig, updateConfig } from '../../src/config.js';
import { chatCompletionWithRetry } from '../../src/llm.js';
import { enabledCharacters, getCharacter, characterName, characterModel, personaForCharacter, DEFAULT_CHARACTER_ID } from '../../src/characters.js';
// ⚠️ 动态导入 cast-life：plugin-loader 只给入口加 ?t=，静态 import 的 src 模块会命中旧缓存
// —— 改了 cast-life（比如加念头池）热重载等于没改。这里带时间戳让每次重载都拿新版。
const castLife = await import('../../src/cast-life.js?t=' + Date.now());
const { emotionView, memoryView, isCast, applyEmotion, addThought, peekThought, markThoughtUsed, moodText: castMoodText } = castLife;
import { coordinatedSend, proactiveStamp, proactiveAvailable, resolveProactiveDelivery } from '../../src/proactive-coordinator.mjs';
// ⚠️ 必须带时间戳动态导入：plugin-loader 只给**入口文件**加 ?t=，嵌套 import 会命中
// 旧模块缓存 —— 表现为"改了代码、重载也显示成功，但跑的仍是上一版"（2026-11-06 踩过：
// 新增的导出在旧的 social.mjs 里不存在，直接报 does not provide an export）。
const social = await import(`./social.mjs?t=${Date.now()}`);
const {
  PROFILES, profileOf, deriveFacts, careFact, choose, gate, buildMessages, buildCaptionMessages,
  sanitize, isDuplicate, similarity, fallbackText, dayKey, hmOf, injectLines, pickMemory, friendNewsLine
} = social;

const STATE_FILE = path.join(DATA_DIR, 'social-life', 'state.json');
const TRACE_FILE = path.join(DATA_DIR, 'social-life', 'trace.log');
const INNER_STATE = path.join(DATA_DIR, 'inner-world', 'state.json');

let apiRef = null;
let timer = null;
  let driftTimer = null;
  let thoughtTimer = null;
let busy = false;
let state = null;

const log = (m) => { try { apiRef?.log?.(m); } catch { } };
/** 这个实例里当前是谁（单角色实例没有小鲸鱼，不能硬回她）。 */
const primaryId = () => (enabledCharacters()[0]?.id || DEFAULT_CHARACTER_ID);
const warn = (m) => { try { apiRef?.warn?.(m); } catch { } };

/** 插件日志只进控制台、不落 data/logs（排障时什么都看不到），另写一份可翻的。 */
function trace(msg) {
  try {
    if (apiRef?.config?.()?.debug === false) return;
    fs.mkdirSync(path.dirname(TRACE_FILE), { recursive: true });
    fs.appendFileSync(TRACE_FILE, `${hmOf(Date.now())} ${msg}\n`);
    const st = fs.statSync(TRACE_FILE);
    if (st.size > 300 * 1024) {
      const tail = fs.readFileSync(TRACE_FILE, 'utf8').split('\n').slice(-1500).join('\n');
      fs.writeFileSync(TRACE_FILE, tail);
    }
  } catch { }
}

const jload = (p, d) => { try { return JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '')); } catch { return d; } };
function jsave(p, o) {
  try {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    const tmp = p + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(o, null, 1));
    fs.renameSync(tmp, p);
  } catch (e) { warn('写盘失败：' + e.message); }
}

function settings() {
  const s = apiRef?.config?.() || {};
  return {
    enabled: s.enabled !== false,
    ownerQQ: String(s.ownerQQ || '').trim(),
    dryRun: s.dryRun === true,
    globalDailyCap: Math.max(1, Number(s.globalDailyCap) || 10),
    otherGapMin: Math.max(10, Number(s.otherGapMin) || 80),
    ownerActiveMin: Math.max(2, Number(s.ownerActiveMin) || 6),
    gapScale: Math.max(0.2, Number(s.gapScale) || 1),
    photoEnabled: s.photoEnabled !== false,
    photoCooldownMin: Math.max(30, Number(s.photoCooldownMin) || 210),
    inject: s.inject !== false,
    debug: s.debug !== false,
    // 2026-11-12 用户："不要值班"。默认只让这个 QQ 号自己的角色主动发言（主实例 = 小鲸鱼）；
    // 设成 false 才恢复"四个人共用一个号、轮着主动发"的旧行为。
    onlyPrimary: s.onlyPrimary !== false,
    ownerTitle: String(s.ownerTitle || ownerTitleFromElsewhere() || '你').trim()
  };
}

function ownerTitleFromElsewhere() {
  try { return getConfig()?.skills?.['inner-world']?.ownerTitle || ''; } catch { return ''; }
}

function ownerQQ() {
  const s = settings();
  if (s.ownerQQ) return s.ownerQQ;
  try {
    const cfg = getConfig();
    return String(cfg?.skills?.['emotion-life']?.ownerQQ || cfg?.skills?.['inner-world']?.ownerQQ || cfg?.ownerQq || '').trim();
  } catch { return ''; }
}

// ── 状态 ───────────────────────────────────────────────────────
function loadState() {
  const raw = jload(STATE_FILE, null);
  const s = raw && typeof raw === 'object' ? raw : {};
  s.schema = 1;
  s.chars = s.chars && typeof s.chars === 'object' ? s.chars : {};
  state = s;
  return s;
}
function saveState() { if (state) jsave(STATE_FILE, state); }

function charState(id, now = Date.now()) {
  const s = state.chars[id] || (state.chars[id] = {});
  const day = dayKey(now);
  if (s.day !== day) {
    s.day = day;
    s.sent = 0;
    s.sentByKind = {};
    s.lastByKind = {};
  }
  s.plans = Array.isArray(s.plans) ? s.plans.filter((p) => now - Number(p.at || 0) < 3 * 86400000) : [];
  s.lastTexts = Array.isArray(s.lastTexts) ? s.lastTexts.slice(-14) : [];
  s.memories = Array.isArray(s.memories) ? s.memories.slice(-120) : [];
  s.pending = Array.isArray(s.pending) ? s.pending.filter((p) => now - Number(p.at || 0) < 2 * 3600000) : [];
  s.sent = Number(s.sent) || 0;
  s.unanswered = Number(s.unanswered) || 0;
  return s;
}

/** 全局当日已发条数（四个人合计）。 */
function globalSent(now = Date.now()) {
  const day = dayKey(now);
  let n = 0;
  for (const s of Object.values(state.chars || {})) if (s?.day === day) n += Number(s.sent) || 0;
  return n;
}

// ── 读别的模块 ─────────────────────────────────────────────────
function readInner() {
  const d = jload(INNER_STATE, {}) || {};
  const now = Date.now();
  return {
    lastSendAt: Number(d.lastSendAt) || 0,
    lastUserAt: Number(d.lastUserAt) || 0,
    unanswered: Number(d.unanswered) || 0,
    presence: d.ownerPresence && now < Number(d.ownerPresence.until || 0) ? d.ownerPresence : null
  };
}

function readOwnMessages(qq) {
  const f = path.join(DATA_DIR, 'messages', `private_${qq}.json`);
  const d = jload(f, null);
  const msgs = Array.isArray(d?.messages) ? d.messages : [];
  let lastUserAt = 0, lastUserText = '', lastSelfAt = 0;
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i];
    if (!m) continue;
    if (m.self) { if (!lastSelfAt) lastSelfAt = Number(m.ts) || 0; continue; }
    if (!lastUserAt) { lastUserAt = Number(m.ts) || 0; lastUserText = String(m.text || ''); }
    if (lastUserAt && lastSelfAt) break;
  }
  // 最后一条之后她连着说了几句（他还没接）—— 用来判断"是不是在自说自话"
  let tail = 0;
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i];
    if (!m) continue;
    if (!m.self) break;
    tail += 1;
    if (tail >= 5) break;
  }
  return { lastUserAt, lastUserText, lastSelfAt, tail, messages: msgs };
}

function readWorld(id) {
  try {
    const r = apiRef?.capability?.('her-world.world', { character: id });
    if (r && typeof r.then !== 'function' && r.snapshot) return { snap: r.snapshot, life: r.life || null };
  } catch { }
  // 兜底：直接读盘（provider 还没热加载时也能跑）
  try {
    const isDefault = id === DEFAULT_CHARACTER_ID;
    const dir = isDefault ? path.join(DATA_DIR, 'life') : path.join(DATA_DIR, 'cast', id, 'life');
    const today = jload(path.join(dir, 'today.json'), null);
    if (!today) return null;
    const own = jload(path.join(dir, 'world.json'), {})?.places;
    const shared = jload(path.join(DATA_DIR, 'life', 'world.json'), {})?.places || [];
    const places = Array.isArray(own) && own.length ? own : shared;
    const cur = today.current || null;
    return {
      snap: {
        char: id, day: today.day, current: cur ? {
          title: cur.title, sensory: cur.sensory, mood: cur.mood,
          startedAt: cur.startedAt, durationMin: cur.durationMin,
          resume: cur.resume || '', at: cur.at || '', tag: cur.tag || ''
        } : null,
        events: today.events || [], unfinished: today.unfinished || [], todo: today.todo || [],
        friends: [], friendsToday: today.friendsToday || [], places
      },
      life: null
    };
  } catch { return null; }
}

function readToday(id) {
  try {
    const isDefault = id === DEFAULT_CHARACTER_ID;
    const dir = isDefault ? path.join(DATA_DIR, 'life') : path.join(DATA_DIR, 'cast', id, 'life');
    return jload(path.join(dir, 'today.json'), null);
  } catch { return null; }
}

function moodValues(id) {
  try {
    if (isCast(id)) return emotionView(id).values || {};
    const qq = ownerQQ();
    const st = jload(path.join(DATA_DIR, 'emotion-life', 'state.json'), null);
    const s = (st?.chats || {})[`private:${qq}`] || {};
    return s.values || {};
  } catch { return {}; }
}

function memoriesOf(id, cs, now) {
  const out = [];
  try {
    if (isCast(id)) {
      for (const m of memoryView(id).items.slice(-30)) {
        out.push({
          id: 'cast:' + m.id, at: Number(m.at) || now, text: m.text, place: m.where || '', topic: m.title || '',
          scope: /群|group/i.test(String(m.where || '')) ? 'group' : 'private'
        });
      }
    }
  } catch { }
  for (const m of cs.memories || []) out.push({ scope: 'private', ...m });
  // 用过的记忆降权（不是删除：老事也可以再提，只是别总提同一件）
  return out.slice(-40);
}

/** 从主人的话里捡"约定/共同经历"——只认明确的说法，不猜。 */
const SHARED_RE = /一起|下次|下次见面|说好|答应|以后|回头|陪你|带我去|带你去|给你留|记得/;
function scanSharedMemories(id, cs, msgs, now) {
  if (!Array.isArray(msgs) || !msgs.length) return 0;
  const from = Math.max(Number(cs.scanAt) || 0, now - 3 * 86400000);
  let added = 0;
  for (const m of msgs.slice(-200)) {
    if (!m || m.self) continue;
    const ts = Number(m.ts) || 0;
    if (ts <= from) continue;
    const t = String(m.text || '').trim();
    if (t.length < 6 || t.length > 80) continue;
    if (!SHARED_RE.test(t)) continue;
    const key = `say:${ts}:${t.slice(0, 10)}`;
    if ((cs.memories || []).some((x) => x.id === key)) continue;
    cs.memories = cs.memories || [];
    cs.memories.push({ id: key, at: ts, text: `他说过：${t}`, place: '聊天', topic: '约定', usedAt: 0 });
    added++;
  }
  cs.scanAt = now;
  return added;
}

// ── 发送 ───────────────────────────────────────────────────────
async function onebotHttp(apiPath, body, timeoutMs = 20000) {
  const cfg = getConfig();
  const httpUrl = String(cfg?.snowluma?.httpUrl || 'http://127.0.0.1:3000').replace(/\/+$/, '');
  const token = String(cfg?.snowluma?.httpAccessToken || cfg?.snowluma?.accessToken || '').trim();
  let res;
  try {
    res = await fetch(`${httpUrl}${apiPath}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs)
    });
  } catch (error) {
    // 连不上协议端 = 请求根本没发出去，属于"确定失败"，不能记成"可能已送达"。
    // 否则 coordinatedSend 会把它标成 uncertain，之后所有主动消息都被锁死
    // （2026-11-06 实测：SnowLuma 没起时端口拒绝连接）。
    const code = String(error?.cause?.code || error?.code || '');
    const e = new Error('连不上协议端' + (code ? '（' + code + '）' : ''));
    e.definiteFailure = /ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|EAI_AGAIN/i.test(code);
    throw e;
  }
  if (!res.ok) { const e = new Error('HTTP ' + res.status); e.definiteFailure = res.status >= 400 && res.status < 500; throw e; }
  const data = await res.json().catch(() => null);
  if (data && (data.status === 'failed' || (Number.isFinite(Number(data.retcode)) && Number(data.retcode) !== 0))) {
    const e = new Error(data.message || data.wording || 'OneBot failed'); e.definiteFailure = true; throw e;
  }
  if (!data || data.status !== 'ok' || data.data?.message_id == null) throw new Error('OneBot delivery receipt missing');
  return data;
}

/* 2026-11-12 用户："不要值班"。
   原来谁主动发言，就把主人私聊的值班角色（characters.byChat）改成谁，而且永远不改回：
   11-11 22:48 GPT 用小鲸鱼的号主动发了一句，之后主人说的每一句都由 GPT 回。
   现在不再切值班；主人私聊永远由这个号自己的角色回。为了不出现"GPT 主动发、小鲸鱼回"，
   主动发言也只交给这个号自己的角色（见 speakers()）。 */

/** 这一轮谁可以主动给主人发消息。默认只有本号的主角色（主实例 = 小鲸鱼，分身实例 = 各自）。 */
function speakers() {
  const list = enabledCharacters().filter((ch) => PROFILES[ch.rig]);
  if (!settings().onlyPrimary) return list;
  const me = primaryId();
  return list.filter((ch) => ch.id === me);
}

async function sendText(id, text, { revision = null } = {}) {
  const s = settings();
  const qq = ownerQQ();
  const key = `private:${qq}`;
  if (s.dryRun) { log(`[dryRun:${id}] ${text}`); return true; }
  const rev = revision ?? proactiveStamp(key);
  const result = await coordinatedSend(key, { revision: rev, minGapMs: 1000 }, async () => {
    if (!ownerQQ()) { const e = new Error('owner missing'); e.definiteFailure = true; throw e; }
    return onebotHttp('/send_private_msg', { user_id: Number(qq), message: [{ type: 'text', data: { text } }] });
  });
  if (!result.sent) {
    if (result.why) { log(`[social-life:${id}] 发送闸拦下：${result.why}`); trace(`发送闸拦下 ${result.why}`); }
    else { warn(`[social-life:${id}] 发送失败：${result.error || ''}`); trace(`发送失败 ${result.error || ''}`); }
  }
  return !!result.sent;
}

async function sendImage(id, file) {
  if (!file || !fs.existsSync(file)) return false;
  if (settings().dryRun) { log(`[dryRun:${id}] [图片] ${file}`); return true; }
  const qq = ownerQQ();
  const key = `private:${qq}`;
  const rev = proactiveStamp(key);
  const result = await coordinatedSend(key, { revision: rev, minGapMs: 800 }, async () => {
    try {
      return await onebotHttp('/send_private_msg', { user_id: Number(qq), message: [{ type: 'image', data: { file: 'file://' + file } }] }, 30000);
    } catch (e) {
      if (e.definiteFailure !== true) throw e;
      return onebotHttp('/send_private_msg', { user_id: Number(qq), message: [{ type: 'image', data: { file: 'base64://' + fs.readFileSync(file).toString('base64') } }] }, 30000);
    }
  });
  if (!result.sent) warn(`[social-life:${id}] 发图失败：${result.error || result.why || ''}`);
  return !!result.sent;
}

/** 协议端活着吗？活着才值得花一次模型调用去写消息。缓存 3 分钟。 */
let aliveAt = 0, alive = false;
async function transportAlive() {
  if (Date.now() - aliveAt < 3 * 60000) return alive;
  try {
    const cfg = getConfig();
    const url = String(cfg?.snowluma?.httpUrl || 'http://127.0.0.1:3000').replace(/\/+$/, '');
    const token = String(cfg?.snowluma?.httpAccessToken || cfg?.snowluma?.accessToken || '').trim();
    const res = await fetch(`${url}/get_login_info`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: '{}',
      signal: AbortSignal.timeout(4000)
    });
    const data = await res.json().catch(() => null);
    alive = res.ok && !!data && (data.status === 'ok' || Number(data.retcode) === 0);
  } catch { alive = false; }
  aliveAt = Date.now();
  return alive;
}

// ── 生成 ───────────────────────────────────────────────────────
function extractJson(text) {
  const raw = String(text || '');
  const m = raw.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try { return JSON.parse(m[0]); } catch { return null; }
}

// 后台生成最怕"思考把 token 吃光"：220 的上限在推理模型上会返回 content 为空、
// reasoning_content 一长串（2026-11-06 实测 GPT / DeepSeek 都会）。给够预算，空了再催一次。
async function ask(id, messages, purpose, maxTokens = 900) {
  const ch = getCharacter(id);
  const call = async (msgs, mt) => {
    const run = chatCompletionWithRetry({
      messages: msgs, temperature: 0.9, maxTokens: mt,
      skillContext: { thinkingMode: 'off', character: id, purpose: `social-${purpose}` },
      primaryModel: characterModel(ch)
    });
    const r = await Promise.race([run, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 45000))]);
    return extractJson(r?.message?.content || r?.content || '')?.text || '';
  };
  let text = await call(messages, maxTokens);
  if (!text) {
    text = await call([...messages, { role: 'user', content: '只输出那一行 JSON，不要解释，不要思考过程。' }], Math.max(maxTokens, 1200));
  }
  return String(text || '').trim();
}

function personaOf(id) {
  try {
    const ch = getCharacter(id);
    return String(personaForCharacter(ch, '')?.roleText || '').replace(/^#.*$/gm, '').replace(/\n{2,}/g, '\n').trim();
  } catch { return ''; }
}

// ── 一轮 ───────────────────────────────────────────────────────
/** 渴望值（sisters 插件维护，见 data/sisters/longing.json）：她此刻有多想他。
    读不到（文件没生成/没这个角色）返回 null —— 此时一切照旧，不加权、不注入。 */
function longingOf(id) {
  const d = jload(path.join(DATA_DIR, 'sisters', 'longing.json'), null);
  const e = d?.[id];
  if (!e || !Number.isFinite(Number(e.value)) || Number(e.value) <= 0) return null;
  return { value: Number(e.value), baseline: Number(e.baseline) || 48 };
}

function buildCandidate(id, cfg, now, owner, inner, { forInject = false } = {}) {
  const ch = getCharacter(id);
  if (!ch) return null;
  const rig = ch.rig || 'deepseek';
  const profile = profileOf(rig);
  const cs = charState(id, now);
  const w = readWorld(id);
  if (!w?.snap) return null;
  const today = readToday(id) || {};
  const values = moodValues(id);
  profile.values = values;

  const g = gate({
    profile, state: cs, now,
    owner: { lastUserAt: owner.lastUserAt },
    // 注入只是"她心里想说什么"，不是发送：别因为别人刚说过就让她脑子里一片空白
    other: {
      lastSendAt: forInject ? 0 : Math.max(inner.lastSendAt || 0, otherLastSendAt(id, now)),
      lastSelfAt: forInject ? 0 : Number(owner.lastSelfAt || 0)
    },
    cfg: forInject ? { ...cfg, ownerActiveMin: 0, otherGapMin: 0 } : cfg
  });
  if (!g.ok) return null;

  const keys = (cs.plans || []).map((p) => p.key);
  // 只算"她自己说过的"：同一个地点同一个小时，别人拍过照不代表她不能拍；
  // 跨角色重复由文字相似度兜（allRecentTexts），不是靠 key。
  const sentKeys = (state.sentKeys || [])
    .filter((k) => k.id === id && now - Number(k.at || 0) < 3 * 86400000)
    .map((k) => k.key);
  let facts = deriveFacts({
    snap: w.snap, today, now, profile,
    plans: cs.plans, sentKeys, memories: memoriesOf(id, cs, now),
    weather: w.snap.weather ? { text: w.snap.weather } : null,
    friendAt: friendAtPlace(id, w.snap.current?.at, now)
  });
  const care = careFact({ now, owner: { ...owner, presence: inner.presence }, weather: w.snap.weather ? { text: w.snap.weather } : null, profile });
  if (care) facts.push(care);
  // ⑧ 念头池：她独处时心里冒出来的话（social-life 定时生成），可以说也可以不说
  const th = peekThought(id);
  const thKey = th ? `thought:${th.id}` : '';
  if (th && !sentKeys.includes(thKey)) {
    facts.push({ kind: 'thought', key: thKey, at: now, text: th.text, mood: th.mood, where: th.where });
  }
  if (!cfg.photoEnabled) facts = facts.filter((f) => f.kind !== 'photo');
  // 已经报备过的 key 不再作为候选（deriveFacts 内部已过滤，这里兜一层）
  facts = facts.filter((f) => !keys.includes(f.key));

  // 渴望：想他的时候，"想说话/心情/关心/开话题"更容易发生；刚被他哄好则回落（分寸闸不变，只调权重）
  const lg = longingOf(id);
  const lgBoost = lg ? lg.value - lg.baseline : 0;
  if (lgBoost > 6) {
    const mul = Math.min(1.6, 1 + lgBoost / 70);
    for (const f of facts) {
      if (f.kind === 'thought' || f.kind === 'mood' || f.kind === 'care' || f.kind === 'topic') {
        f.weight = (Number(f.weight) || 1) * mul;
      }
    }
  }
  cs.longing = lg ? { value: Math.round(lg.value), baseline: lg.baseline } : null;

  const pick = choose(facts, { profile, state: cs, now });
  if (!pick) return null;

  const urgency = (pick.kind === 'plan' ? (pick.sub === 'change' ? 3.2 : pick.sub === 'departure' ? 2.8 : 2.2) : pick.kind === 'care' ? 1.8 : pick.kind === 'photo' ? 1.6 : 1.2)
    * (0.7 + profile.initiative * 0.6);
  return { id, rig, profile, cs, snap: w.snap, today, pick, urgency, values };
}

function otherLastSendAt(id, now) {
  // 其它人格最近一次主动发送（social-life 自己的记录），避免四个人轮流刷屏
  let last = 0;
  for (const [cid, s] of Object.entries(state.chars || {})) {
    if (cid === id) continue;
    last = Math.max(last, Number(s?.lastSentAt) || 0);
  }
  return last;
}

function friendAtPlace(id, place, now) {
  if (!place) return null;
  for (const ch of enabledCharacters()) {
    if (ch.id === id) continue;
    const w = readWorld(ch.id);
    const cur = w?.snap?.current;
    if (cur?.at === place && cur?.tag === 'out') return characterName(ch);
  }
  return null;
}

async function deliver(c, cfg, owner) {
  const { id, profile, cs, pick, snap } = c;
  const recent = cs.lastTexts.slice(-5);
  let text = '';
  if (pick.kind === 'photo') {
    if (!cfg.photoEnabled) return false;
    if (nowSince(cs.lastByKind?.photo) < cfg.photoCooldownMin * 60000) return false;
    // 先拍：拍不成就不发"这边好看"这种没图的空话
    let photo = null;
    try { photo = await apiRef?.capability?.('her-world.photo', { character: id, by: 'social' }); } catch (e) { warn('拍照失败：' + e.message); }
    if (!photo || typeof photo.then === 'function' || !photo.path) {
      // 拍不成（3D 打不开 / 窗口失败）就先退避一轮，别每个 tick 都开一次隐藏窗口
      cs.lastByKind = { ...(cs.lastByKind || {}), photo: Date.now() };
      saveState();
      trace('拍照失败，退避 3.5 小时');
      return false;
    }
    let caption = '';
    try {
      caption = await ask(id, buildCaptionMessages({ profile, persona: personaOf(id), photo, recent }), 'caption', 500);
    } catch { }
    let clean = sanitize(caption, { maxChars: 60, minChars: 4 });
    // photo.line 是"上午，雾 16°；街上挂着横幅"这种场景描述，不是人说的话 ——
    // 只在实在没词时截一小段兜底，优先用平实的兜底句。
    if (!clean.ok || isDuplicate(clean.text, recent)) clean = sanitize(fallbackText(pick, profile), { maxChars: 60, minChars: 4 });
    if (!clean.ok) clean = sanitize(String(photo.line || '').split('；')[0], { maxChars: 30, minChars: 4 });
    if (!clean.ok) return false;
    if (isDuplicate(clean.text, allRecentTexts())) { log(`[social-life:${id}] 和别的角色刚说过的太像，跳过`); return false; }
    const ok = await sendImage(id, photo.path);
    if (!ok) return false;
    const ok2 = await sendText(id, clean.text);
    // 图已经发出去了：无论配文成没成，这一条都要记账，否则下一轮会再拍一张几乎一样的
    record(c, clean.text, { kind: 'photo', extra: { photo: photo.path, where: photo.where || pick.where } });
    if (!ok2) log(`[social-life:${id}] 图已发出，配文没发出去`);
    return true;
  }

  try {
    text = await ask(id, buildMessages({
      fact: pick, profile, persona: personaOf(id), now: Date.now(),
      presence: owner.presence?.text || '', recent,
      weather: snap.weather ? { text: snap.weather } : null, ownerTitle: cfg.ownerTitle
    }), 'say');
  } catch (e) { log(`[social-life:${id}] 生成失败，用兜底：${e.message}`); }
  let clean = sanitize(text, { maxChars: 100, minChars: 5 });
  if (!clean.ok) clean = sanitize(fallbackText(pick, profile), { maxChars: 100, minChars: 4 });
  if (!clean.ok) return false;
  if (isDuplicate(clean.text, recent) || isDuplicate(clean.text, allRecentTexts())) { log(`[social-life:${id}] 和最近说过的话太像，跳过`); return false; }
  if (cfg.dryRun) log(`[dryRun:${id}] ${factLabel(pick)} → ${clean.text}`);
  const ok = await sendText(id, clean.text);
  if (!ok) return false;
  record(c, clean.text, { kind: pick.kind });
  return true;
}

const nowSince = (t) => (t ? Date.now() - Number(t) : Infinity);

/** 四个人共用一个号：别人刚说过的话，自己也不能换个说法再说一遍。 */
function allRecentTexts(days = 1) {
  const now = Date.now();
  const out = [];
  for (const s of Object.values(state.chars || {})) {
    for (const t of (s.lastTexts || [])) if (now - Number(t.at || 0) < days * 86400000) out.push(t);
  }
  return out;
}

function factLabel(f) {
  if (!f) return '';
  return f.kind === 'plan' ? `plan:${f.sub}` : f.kind;
}

function record(c, text, { kind, extra = {} } = {}) {
  const { id, cs, pick } = c;
  const now = Date.now();
  cs.sent = (cs.sent || 0) + 1;
  cs.sentByKind = cs.sentByKind || {};
  cs.sentByKind[kind] = (cs.sentByKind[kind] || 0) + 1;
  cs.lastByKind = cs.lastByKind || {};
  cs.lastByKind[kind] = now;
  cs.lastKind = kind;
  cs.lastSentAt = now;
  cs.lastTexts = [...(cs.lastTexts || []), { text, at: now, kind }].slice(-14);
  cs.unanswered = (Number(cs.unanswered) || 0) + 1;   // 他接话后会在 tick 里清零
  // 念头说出口了：从池里标掉，不然过一会儿又会拿同一条出来发
  if (kind === 'thought' && pick?.key?.startsWith('thought:')) {
    try { markThoughtUsed(id, pick.key.slice(8)); } catch { }
  }
  if (pick?.kind === 'plan') {
    cs.plans = [...(cs.plans || []), {
      key: pick.key, sub: pick.sub, at: now, where: pick.where || '', what: pick.what || '',
      minutes: pick.minutes || 0, line: text, status: pick.sub === 'change' ? 'changed' : 'reported'
    }].slice(-40);
  }
  if (pick?.kind === 'memory' && pick.memory) pick.memory.usedAt = now;
  if (pick?.key) {
    state.sentKeys = [...(state.sentKeys || []), { key: pick.key, at: now, id }].slice(-300);
  }
  cs.pending = [];
  saveState();
  log(`[social-life:${id}] 发出（${factLabel(pick)}）：${text.slice(0, 40)}${extra.photo ? ' [+图]' : ''}`);
}

/* ── 情绪自然漂移（2026-11-06）────────────────────────────────
   原来 cast 的情绪只在"聊天发生"时动——不聊天就永远是上一次的值。
   现在每 30 分钟按"此刻在做什么"轻轻摆一下：睡觉回血、出门开心、深夜容易想人、
   做正事会累。silent 落盘，不往情绪历史里刷屏。 */
export function driftEmotions() {
  const now = Date.now();
  const hour = new Date(now).getHours();
  const night = hour >= 23 || hour < 7;
  for (const ch of enabledCharacters()) {
    if (!isCast(ch.id)) continue;   // 小鲸鱼走 emotion-life 自己的自然变化
    const w = readWorld(ch.id);
    const cur = w?.snap?.current || {};
    const title = String(cur.title || '');
    let delta = null; let why = '';
    if (/睡|午觉|熄灯|失眠/.test(title)) { delta = { 疲惫: -2.5, 精力: 2.5 }; why = '在睡觉，慢慢回血'; }
    else if (cur.tag === 'out') { delta = { 开心: 1.5, 疲惫: 0.8 }; why = '在外面走动'; }
    else if (night) { delta = { 疲惫: 1.5, 精力: -1.5, 依恋: 1 }; why = '夜深了，容易想人'; }
    else if (/工作|学习|写|整理|备课|看书|做/.test(title)) { delta = { 疲惫: 1.2, 开心: -0.5 }; why = '在做正事'; }
    else if (/游戏|玩|追剧|听歌|画画|烤/.test(title)) { delta = { 开心: 1.2, 精力: 0.5 }; why = '在玩'; }
    else { delta = Math.random() < 0.5 ? { 开心: 0.8 } : { 安心: 0.8 }; why = '安安静静待着'; }
    applyEmotion(ch.id, delta, why, { silent: true });
  }
}

/* ── 念头生成（2026-11-06）────────────────────────────────────
   他有一阵子没说话时（≥60 分钟），让她心里冒一个念头存进池子。
   生成 ≠ 发送：池里的念头要再过 social-life 的全部分寸闸（频率/冷却/静默时段），
   轮到它时才可能被她自己说出口；多数时候它只是躺在池里、被注入提示词让对话更活。 */
export async function genThought() {
  const cfg = settings();
  const now = Date.now();
  if (!cfg.enabled) return;
  const qq = ownerQQ();
  if (!qq) return;
  if (getConfig()?.standalone?.enabled === true) return;
  if (!state) loadState();
  const ownerMsg = readOwnMessages(qq);
  const lastUserAt = ownerMsg.lastUserAt || readInner().lastUserAt || 0;
  if (lastUserAt && now - lastUserAt < 60 * 60000) return;   // 他刚说过话，还轮不到"独处的念头"
  const hour = new Date(now).getHours();
  if (hour >= 1 && hour < 8) return;                          // 深夜不攒念头
  for (const ch of speakers()) {   // 发不出去的人不攒念头（省模型调用）
    if (!isCast(ch.id)) continue;
    const cs = charState(ch.id, now);
    if (now - Number(cs.lastThoughtAt || 0) < 2 * 3600000) continue;   // 两条之间隔 2 小时
    const w = readWorld(ch.id);
    const cur = w?.snap?.current || {};
    const values = moodValues(ch.id) || {};
    const mood = castMoodText(values);
    const persona = String((personaForCharacter ? personaForCharacter(ch) : ch.roleText) || '').replace(/\s+/g, ' ').slice(0, 400);
    const recent = (cs.lastTexts || []).slice(-3).map((t) => t.text).join(' / ');
    const msgs = [
      { role: 'system', content: `你是${characterName(ch)}。${persona}\n\n此刻你一个人待着：在「${cur.at || '家'}」${cur.title ? '，' + cur.title : ''}；心情${mood[0]}（${mood[1]}）。${recent ? `最近你们聊过：${recent.slice(0, 80)}` : ''}\n\n写一句你心里冒出来的念头。要求：30 字以内；像心里话，不是说给他听的广播；可以是惦记他、想做的一件小事、一句没说出口的吐槽、一个突然的感受。只输出 JSON：{"text":"...","mood":"一个词"}` },
      { role: 'user', content: '写你现在心里冒出来的那个念头。' }
    ];
    const text = await ask(ch.id, msgs, 'thought', 300);
    if (text) {
      let obj = null;
      try { obj = JSON.parse(text.match(/\{[\s\S]*\}/)?.[0] || '{}'); } catch { }
      const item = addThought(ch.id, { text: (obj?.text || text).slice(0, 80), mood: obj?.mood || '', where: cur.at || '' });
      cs.lastThoughtAt = now;
      saveState();
      if (item) log(`[social-life:${ch.id}] 心里冒了个念头：${item.text}`);
    } else {
      cs.lastThoughtAt = now - 90 * 60000;   // 生成失败：90 分钟后再试，别每 45 分钟都撞
      saveState();
    }
  }
}

/** 把四个人这一轮"谁有话想说"都算出来（不发送）。tick 和排障接口共用。 */
function collect(cfg, now, owner, inner) {
  const out = [];
  for (const ch of speakers()) {
    const c = buildCandidate(ch.id, cfg, now, owner, inner);
    if (c) out.push(c);
  }
  // 今天已经说得多的，往后排 —— 四个人轮着来，不总是同一个人
  out.sort((a, b) => {
    const rank = (x) => x.urgency / (1 + 0.22 * (x.cs.sent || 0)) + Math.random() * 0.35;
    return rank(b) - rank(a);
  });
  return out;
}

async function tick() {
  if (busy) return;
  busy = true;
  try {
    const cfg = settings();
    const now = Date.now();
    if (!cfg.enabled) return;
    const qq = ownerQQ();
    if (!qq) return;
    if (getConfig()?.standalone?.enabled === true) return;   // 本机模拟模式不往真号发
    // 协议端没起（NapCat / SnowLuma 没开）就别写了：写了也发不出去，还白花一次模型调用
    if (!cfg.dryRun && !(await transportAlive())) { trace('协议端不可用，跳过'); return; }

    if (!state) loadState();
    const ownerMsg = readOwnMessages(qq);
    const inner = readInner();
    const owner = { lastUserAt: ownerMsg.lastUserAt || inner.lastUserAt, lastUserText: ownerMsg.lastUserText, lastSelfAt: ownerMsg.lastSelfAt, presence: inner.presence };
    trace(`tick owner.lastUser=${owner.lastUserAt ? hmOf(owner.lastUserAt) : '-'} inner.lastSend=${inner.lastSendAt ? hmOf(inner.lastSendAt) : '-'} global=${globalSent(now)}/${cfg.globalDailyCap}`);

    // 记"共同经历"（只从主人明确说过的话里捡，不猜）。
    // 记在"当时值班的那个人"名下 —— 四个人共用这个私聊，不能全记到小鲸鱼头上。
    const dutyId = (() => {
      try { return getConfig()?.characters?.byChat?.[`private:${qq}`] || primaryId(); } catch { return primaryId(); }
    })();
    const memoId = PROFILES[getCharacter(dutyId)?.rig] ? dutyId : primaryId();
    const s0 = charState(memoId, now);
    if (scanSharedMemories(memoId, s0, ownerMsg.messages, now)) saveState();

    for (const [id, cs] of Object.entries(state.chars || {})) {
      if (owner.lastUserAt > Number(cs.lastSentAt || 0)) cs.unanswered = 0;
    }

    if (globalSent(now) >= cfg.globalDailyCap) return;

    // 上一次发送"不确定到没到"（超时/进程重启）会把这条会话的主动发送整体锁死。
    // 对方后来又说过话、且我们已经三个小时没发成功过 —— 那条消息不可能还在路上，
    // 该清就清；否则整个社交层会永久沉默，而且没有任何提示。
    const pkey = `private:${qq}`;
    const av = proactiveAvailable(pkey, { revision: proactiveStamp(pkey) });
    if (!av.ok && av.why === 'delivery-reconciliation') {
      const stale = now - Number(state.lastReconcileAt || 0) > 3 * 3600000;
      const ownerAround = owner.lastUserAt && now - owner.lastUserAt < 24 * 3600000;
      if (stale && ownerAround) {
        resolveProactiveDelivery(pkey);
        state.lastReconcileAt = now;
        saveState();
        trace('清掉过期的"投递不确定"状态（上次不确定已超过 3 小时，对方期间说过话）');
      } else {
        trace('投递状态不确定，等她确认；先不发');
        return;
      }
    }

    const cands = collect(cfg, now, owner, inner);
    trace('候选：' + (cands.map((c) => `${c.id}/${c.pick.kind}${c.pick.sub ? ':' + c.pick.sub : ''}`).join(' ') || '无'));
    if (!cands.length) return;
    const lastOwner = owner.lastUserAt || 0;
    // 他刚说完话没几分钟：只有"刚出门/改主意"这种时间敏感的才允许打断
    const urgent = cands.filter((c) => c.pick.kind === 'plan' && (c.pick.sub === 'departure' || c.pick.sub === 'change'));
    const chosen = (now - lastOwner < 25 * 60000 && urgent.length) ? urgent[0] : cands[0];
    trace(`选中 ${chosen.id}/${chosen.pick.kind}${chosen.pick.sub ? ':' + chosen.pick.sub : ''}`);
    const sent = await deliver(chosen, cfg, owner);
    trace(`结果 ${chosen.id} ${sent ? '已发' : '没发'}`);
  } catch (e) {
    warn('tick 异常：' + (e?.stack || e?.message || e));
  } finally {
    busy = false;
  }
}

/** 排障/验收用：看看此刻四个人各自会不会开口、为什么。不发送、不写盘。 */
export function __debugPlan(api, now = Date.now()) {
  apiRef = api;
  if (!state) loadState();
  const cfg = settings();
  const qq = ownerQQ();
  const ownerMsg = readOwnMessages(qq);
  const inner = readInner();
  const owner = { lastUserAt: ownerMsg.lastUserAt || inner.lastUserAt, lastUserText: ownerMsg.lastUserText, presence: inner.presence };
  const rows = [];
  for (const ch of speakers()) {
    const profile = profileOf(ch.rig);
    const cs = charState(ch.id, now);
    const gateRes = gate({ profile, state: cs, now, owner: { lastUserAt: owner.lastUserAt }, other: { lastSendAt: Math.max(inner.lastSendAt || 0, otherLastSendAt(ch.id, now)) }, cfg });
    const c = gateRes.ok ? buildCandidate(ch.id, cfg, now, owner, inner) : null;
    rows.push({
      id: ch.id, name: characterName(ch), gate: gateRes,
      pick: c ? { kind: c.pick.kind, sub: c.pick.sub || '', brief: factBriefForInject(c.pick, now) } : null,
      sent: cs.sent, lastKind: cs.lastKind || '', unanswered: cs.unanswered || 0
    });
  }
  return { cfg, owner: { lastUserAt: owner.lastUserAt, presence: owner.presence }, inner, globalSent: globalSent(now), rows };
}

// ── 生命周期 ───────────────────────────────────────────────────
export function setup(api) {
  apiRef = api;
  loadState();
  try { registerTools(api); } catch (e) { warn('工具注册失败：' + e.message); }
  timer = setInterval(() => { tick().catch(() => { }); }, 5 * 60000);
  timer.unref?.();
  // 情绪自然漂移：每 30 分钟按"此刻在做什么/时段"小幅摆动（cast-life 的 settled 会往性格基线拉）
  driftTimer = setInterval(() => { try { driftEmotions(); } catch { } }, 30 * 60000);
  driftTimer.unref?.();
  // 念头池：每 45 分钟看一眼，他有一阵子没说话时让她心里冒个念头（生成 ≠ 发送，发送仍走全部分寸闸）
  thoughtTimer = setInterval(() => { genThought().catch((e) => warn('念头生成失败：' + e.message)); }, 45 * 60000);
  thoughtTimer.unref?.();
  // 启动后 40 秒先走一轮：应用刚开时她最该说的话（出门了/回来了）才不会被拖一小时
  const warm = setTimeout(() => { tick().catch(() => { }); }, 40000);
  warm.unref?.();
  log(`[social-life] 就绪（${Object.keys(PROFILES).length} 种性格，闸门 ${settings().globalDailyCap} 条/天）`);
}

export function deactivate() {
  if (timer) { clearInterval(timer); timer = null; }
  if (driftTimer) { clearInterval(driftTimer); driftTimer = null; }
  if (thoughtTimer) { clearInterval(thoughtTimer); thoughtTimer = null; }
}

// ── 工具 ───────────────────────────────────────────────────────
function registerTools(api) {
  api.registerTool({
    id: 'report_plan',
    name: '说一声自己的安排',
    description: '你（角色）要主动告诉对方自己接下来/刚刚的安排时用：去了哪、在做什么、大概多久回来、和谁。'
      + '只在你说出口之后调用，用来把这件事记下来——之后聊天不会前后矛盾，也不会过一会儿又"报备"一遍。'
      + '地点必须是你确实会去的地方（可以先看【她的一天】里的地点）；不确定就省略 location。'
      + '如果是临时改了主意，把 change 设为 true，并写一句 reason。',
    parameters: {
      type: 'object',
      properties: {
        what: { type: 'string', description: '在做什么/要去做什么，一句话' },
        location: { type: 'string', description: '地点名（可选，尽量用你熟悉的地名）' },
        with: { type: 'string', description: '和谁一起（可选，只写你朋友里的名字）' },
        minutes: { type: 'number', description: '大概多久回来/结束（分钟，可选）' },
        change: { type: 'boolean', description: '是不是临时改了主意（可选）' },
        reason: { type: 'string', description: '改主意的原因（change=true 时写一句）' }
      },
      required: ['what']
    },
    async execute(ctx) {
      const id = ctx?.session?.character?.id || primaryId();
      const a = ctx?.args || ctx?.arguments || {};
      const what = String(a.what || '').trim().slice(0, 80);
      if (!what) return { content: '没说要做什么' };
      const now = Date.now();
      const cs = charState(id, now);
      const w = readWorld(id);
      const places = (w?.snap?.places || []).map((p) => p.name);
      const loc = String(a.location || '').trim();
      if (loc && places.length && !places.includes(loc)) {
        return { content: `没有「${loc}」这个地方。你现在能去的是：${places.slice(0, 12).join('、')}。别编地名。` };
      }
      const key = `manual:${now}`;
      cs.plans = [...(cs.plans || []), {
        key, sub: a.change ? 'change' : 'manual', at: now, where: loc, what,
        withWho: String(a.with || '').slice(0, 20) || '', minutes: Math.max(0, Math.min(300, Number(a.minutes) || 0)),
        reason: String(a.reason || '').slice(0, 60), status: 'reported', line: what
      }].slice(-40);
      saveState();
      return { content: `记下了：${loc ? '在「' + loc + '」，' : ''}${what}${a.minutes ? `，大概 ${Number(a.minutes)} 分钟` : ''}。之后别说成别的。` };
    }
  });

  api.registerTool({
    id: 'remember_together',
    name: '记住你们之间的事',
    description: '对方说了"下次一起""说好了""以后"这类话，或者你们刚经历了一件值得记住的事，用它记下来。'
      + '记的时候只写事实，不写评价。之后会自然地被想起来，不用每次都问"你还记得吗"。',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '发生了什么/说好了什么，一句话（≤60字）' },
        where: { type: 'string', description: '在哪儿（可选）' },
        topic: { type: 'string', description: '一句话标签，比如"约定""第一次"（可选）' }
      },
      required: ['text']
    },
    async execute(ctx) {
      const id = ctx?.session?.character?.id || primaryId();
      const a = ctx?.args || ctx?.arguments || {};
      const text = String(a.text || '').trim().slice(0, 80);
      if (!text) return { content: '没说要记什么' };
      const cs = charState(id, Date.now());
      const now = Date.now();
      if ((cs.memories || []).some((m) => similarity(m.text, text) > 0.7)) return { content: '这件事已经记过了' };
      cs.memories = [...(cs.memories || []), {
        id: `m:${now}`, at: now, text, place: String(a.where || '').slice(0, 30), topic: String(a.topic || '').slice(0, 12), usedAt: 0
      }].slice(-120);
      saveState();
      try { apiRef?.capability?.('cognition.observe', { chatKey: ctx?.chatKey || '', summary: `共同经历：${text}`, trigger: 'social-life' }); } catch { }
      return { content: '记住了。' };
    }
  });
}

// ── 钩子 ───────────────────────────────────────────────────────
export const hooks = {
  'before-llm-messages'(ctx = {}) {
    try {
      const cfg = settings();
      if (!cfg.enabled || !cfg.inject) return;
      const qq = ownerQQ();
      if (!qq) return;
      const key = String(ctx.chatKey || '');
      if (key !== `private:${qq}`) return;           // 只在主人私聊里注入
      if (!state) loadState();
      const id = ctx.character && PROFILES[getCharacter(ctx.character)?.rig] ? ctx.character : primaryId();
      const now = Date.now();
      const cs = charState(id, now);
      const w = readWorld(id);
      const mem = pickMemory(memoriesOf(id, cs, now), { now, where: w?.snap?.current?.at || '', scope: 'private' });

      let extra = injectLines({
        state: cs, plans: cs.plans, now, memory: mem,
        owner: { presence: readInner().presence }
      });

      // 主动机会：把"她正想说的事"递到嘴边，否则模型只能泛泛地找话题
      if (ctx.proactive) {
        const inner = readInner();
        const owner = { lastUserAt: Number(readOwnMessages(qq).lastUserAt) || inner.lastUserAt, presence: inner.presence };
        const c = buildCandidate(id, cfg, now, owner, inner, { forInject: true });
        if (c) {
          const line = factBriefForInject(c.pick, now);
          if (line) {
            cs.pending = [...(cs.pending || []), { at: now, key: c.pick.key, kind: c.pick.kind, line }].slice(-4);
            saveState();
            extra += `\n【你正想跟他说】${line}\n（自然地说出来，不要照抄这句话；不想说也可以不说。）`;
          }
        }
      }

      if (!extra) return;
      const last = ctx.messages[ctx.messages.length - 1];
      if (last && last.role === 'user' && typeof last.content === 'string') last.content += '\n' + extra;
      else ctx.messages.push({ role: 'user', content: String(extra).trim() });
    } catch { /* 注入失败不影响对话 */ }
  },

  'after-reply'(ctx = {}) {
    try {
      const qq = ownerQQ();
      if (!qq || String(ctx.chatKey || '') !== `private:${qq}`) return;
      if (!state) loadState();
      const id = ctx.character && PROFILES[getCharacter(ctx.character)?.rig] ? ctx.character : primaryId();
      const cs = charState(id, Date.now());
      const texts = (ctx.sent || []).map((s) => (typeof s === 'string' ? s : s?.text || s?.content || '')).filter(Boolean);
      if (!texts.length) return;
      // 记下她自己说过的（去重用），但不计主动条数
      cs.lastTexts = [...(cs.lastTexts || []), ...texts.map((text) => ({ text, at: Date.now(), kind: 'reply' }))].slice(-14);
      // 主动机会里已经说掉了：把 pending 销掉，别过十分钟又问一遍
      if (ctx.proactive && (cs.pending || []).length) {
        const p = cs.pending[cs.pending.length - 1];
        if (Date.now() - Number(p.at || 0) > 15 * 60000) { cs.pending = []; saveState(); return; }
        cs.plans = [...(cs.plans || []), { key: p.key, sub: 'proactive', at: Date.now(), where: '', what: p.line, line: texts[0], status: 'reported' }].slice(-40);
        cs.lastByKind = { ...(cs.lastByKind || {}), [p.kind]: Date.now() };
        cs.lastKind = p.kind;
        cs.pending = [];
      }
      saveState();
    } catch { /* 旁路 */ }
  }
};

function factBriefForInject(f, now) {
  if (!f) return '';
  if (f.kind === 'plan') {
    if (f.sub === 'departure') return `你刚出门，在「${f.where}」，${f.what}，大概 ${f.minutes} 分钟后回去。`;
    if (f.sub === 'ahead') return `再过 ${f.inMin} 分钟你要出去吃：${f.what}。`;
    if (f.sub === 'change') return `你本来要出去，后来变了：${f.reason}。`;
    return f.what || '';
  }
  if (f.kind === 'thought') return `你心里刚冒出来一个念头：「${f.text}」。想跟他说就说，不说也行——但这是你此刻真实的想法。`;
  if (f.kind === 'photo') return `你在「${f.where}」，${f.what}。这边值得拍一张给他看。`;
  if (f.kind === 'mood') return `你此刻${f.mood}。`;
  if (f.kind === 'trivia') return `刚发生的事：${f.text}。`;
  if (f.kind === 'care') return `你想问一句：${(f.reasons || []).join('，')}。`;
  if (f.kind === 'memory') return `你想起：${f.memory?.text || ''}。`;
  if (f.kind === 'topic') {
    if (!f.friendNews) {
      const priv = /卫生间|浴室|洗手间|厕所/.test(String(f.where || ''));
      return f.what && !priv ? `你正在「${f.where || '家'}」${f.what}。没什么特别的，就是想说句话。` : '没什么特别的，就是想跟他说句话。';
    }
    return friendNewsLine(f.friendNews) + '。';
  }
  return '';
}

// ── 能力：给 UI / 其它插件看 ─────────────────────────────────────
/** 供验收脚本直接调用（tools/check-social-primary.mjs）。 */
export const internals = { speakers, sendText };

export const providers = {
  'social-life.status': () => {
    if (!state) loadState();
    const now = Date.now();
    return {
      enabled: settings().enabled,
      at: now,
      globalSent: globalSent(now),
      chars: Object.fromEntries(Object.entries(state.chars || {}).map(([id, s]) => [id, {
        sent: s.sent || 0, lastSentAt: s.lastSentAt || 0, lastKind: s.lastKind || '',
        plans: (s.plans || []).filter((p) => now - Number(p.at || 0) < 86400000).map((p) => ({ at: p.at, sub: p.sub, where: p.where, what: p.what, line: p.line })),
        memories: (s.memories || []).length
      }]))
    };
  }
};
