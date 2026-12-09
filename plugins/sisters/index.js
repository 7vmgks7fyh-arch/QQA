// 姐妹共享（sisters / plugins/）—— 四号分养后的"她们那边"。
//
// 背景：2026-11-06 用户把四位角色分到四个 QQ 号，又把她们拉进同一个群。
// 群消息每个实例本来就都能收到，但**私聊内容和各自的作息是隔离的**：
// 小鲸鱼不知道主人刚跟 Claude 说了什么，也不知道 GPT 现在在哪。
//
// 这一层用文件总线（data-shared/）做三件事：
//   1. 每 3 分钟写一次 presence：在哪、在做什么、心情
//   2. 主人私聊结束后写一条 digest（他说了什么 + 她怎么回，各截断）
//   3. 把这些压成几行注入提示词；群聊没点名时按消息 id 轮值，只有一个人接话
//
// 为什么用文件而不是 HTTP：四个进程同机、同目录，文件是唯一不会因为
// 端口/时序/重试出问题的共享方式；坏了也能直接打开看。

import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, getConfig } from '../../src/config.js';
import { allCharacters, enabledCharacters, characterName, DEFAULT_CHARACTER_ID } from '../../src/characters.js';
import { chatCompletionWithRetry } from '../../src/llm.js';
// ⚠️ 动态导入：plugin-loader 只给入口加 ?t=，静态 import 的 src/ 模块会命中进程启动时的旧缓存
// （2026-11-06 实测：主实例 18:20 启动，19:15 才给 cast-life 加 applyEmotion，热重载直接报 does not provide an export）
const castLife = await import('../../src/cast-life.js?t=' + Date.now());
const { emotionView, isCast, applyEmotion } = castLife;
// ⚠️ 必须带时间戳动态导入：plugin-loader 只给入口文件加 ?t=，静态 import 的 ./bus.mjs
// 会命中旧模块缓存 —— 改了 bus.mjs、重载显示成功，跑的还是上一版（2026-11-06 踩过）。
const bus = await import(`./bus.mjs?t=${Date.now()}`);
const { renderShared, myTurn, namedMe, hashSlot, aliveIds, pruneByTime, groupReplyChance } = bus;

const SHARED_DIR = process.env.QQ_AGENT_SHARED_DIR || path.resolve(DATA_DIR, '..', 'data-shared');
const PRESENCE_DIR = path.join(SHARED_DIR, 'presence');
const DIGEST_DIR = path.join(SHARED_DIR, 'digest');
const ROSTER_FILE = path.join(SHARED_DIR, 'roster.json');

let apiRef = null;
let timer = null;

const log = (m) => { try { apiRef?.log?.(m); } catch { } };
const warn = (m) => { try { apiRef?.warn?.(m); } catch { } };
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
    sharePrivate: s.sharePrivate !== false,
    groupOneVoice: s.groupOneVoice !== false,
    // 群聊模式：off / one-voice（一人轮值）/ friends（像群友，各自判断接不接）
    groupChat: ['off', 'one-voice', 'friends'].includes(s.groupChat) ? s.groupChat : (s.groupOneVoice === false ? 'off' : 'one-voice'),
    // 接不接话由谁判断：llm = 她自己想（默认）；rule = 按概率掷骰子（省钱/离线兜底）
    groupJudge: s.groupJudge === 'rule' ? 'rule' : 'llm',
    // 2026-11-11：宿主对任何钩子的上限是 5000ms（src/skills/manager.js 的 DEFAULT_HOOK_TIMEOUT_MS）。
    // 判断超时必须比它短，否则模型一慢，钩子先被宿主掐掉 = "没拦" = 她照常回话，
    // 和下面"判断失败就当不想说"的设计正好相反（原默认 9000，日志里一天超时 54 次）。
    // 用户定："超时就不接"。所以这里封顶 JUDGE_MAX_MS，配置里写得再大也不会越过宿主上限。
    groupJudgeTimeoutMs: Math.min(JUDGE_MAX_MS, Math.max(2000, Number(s.groupJudgeTimeoutMs) || JUDGE_MAX_MS)),
    // 只防失控、不参与"像不像人"：同一个群连续这么多条全是我们说的，强制停 10 分钟
    groupGuard: Math.max(10, Number(s.groupGuard) || 30),
    // 姐妹消息互相搭腔的概率（friends 模式）：不问 LLM 直接掷骰。
    // 2026-11-06：askWantReply 对姐妹消息大多判"不接"→ 姐妹互相零互动，
    // 群像四个客服各回主人，没有一群人聊天的感觉（用户原话"没有和人聊天的那种感觉"）。
    sisterChatChance: Number.isFinite(Number(s.sisterChatChance)) ? Math.max(0, Math.min(0.95, Number(s.sisterChatChance))) : 0.55,
    groupChance: Number.isFinite(Number(s.groupChance)) ? Math.max(0, Math.min(0.95, Number(s.groupChance))) : 0.32,
    groupSisterChance: Number.isFinite(Number(s.groupSisterChance)) ? Math.max(0, Math.min(0.95, Number(s.groupSisterChance))) : 0.15,
    groupBotLimit: Math.max(2, Number(s.groupBotLimit) || 8),
    groupMineLimit: Math.max(1, Number(s.groupMineLimit) || 3),
    groupStreakLimit: Math.max(2, Number(s.groupStreakLimit) || 3),
    // 吃醋：看到 digest 里"他在跟别的姐妹聊"时，情绪上醋 + 说话时带出小心思
    jealousy: s.jealousy !== false,
    // 渴望：0-100 的"此刻有多想他"。夜深/久没说话会涨，他回了会落，影响语气和主动权重
    longing: s.longing !== false,
    // 群里主动开话：说不说由她自己判断（像群友），代码只留防失控闸和情境去重
    groupInit: s.groupInit !== false,
    groupInitGroups: Array.isArray(s.groupInitGroups) ? s.groupInitGroups.map(String) : [],
    // 两次吃醋之间的最小间隔（分钟）：防"他多聊两句她就一直酸"刷屏
    jealousyCooldownMin: Number.isFinite(Number(s.jealousyCooldownMin)) ? Math.max(0, Number(s.jealousyCooldownMin)) : 45,
    presenceMin: Math.max(1, Number(s.presenceMin) || 3),
    ttlMin: Math.max(5, Number(s.ttlMin) || 15),
    maxDigests: Number.isFinite(Number(s.maxDigests)) ? Math.max(0, Math.min(5, Number(s.maxDigests))) : 2
  };
}

/** 这个号"代表谁"：单角色实例就是她；主实例在切完之前是小鲸鱼。 */
function primaryId() {
  return enabledCharacters()[0]?.id || DEFAULT_CHARACTER_ID;
}
function meId(ctx) {
  const id = ctx?.character;
  if (id) return id;
  return primaryId();
}

function ownerQQ() {
  try {
    const cfg = getConfig();
    return String(cfg?.skills?.['emotion-life']?.ownerQQ || cfg?.skills?.['inner-world']?.ownerQQ || '').trim();
  } catch { return ''; }
}

function roster() {
  const saved = jload(ROSTER_FILE, null);
  const chars = Array.isArray(saved?.chars) ? saved.chars : [];
  if (chars.length) return chars;
  return allCharacters().map((c) => ({ id: c.id, name: characterName(c), uin: '' }));
}

function namesOf(id) {
  const ch = allCharacters().find((c) => c.id === id);
  const names = new Set([ch?.name, ...(ch?.aliases || [])].filter(Boolean));
  try {
    const botName = getConfig()?.persona?.botName;
    if (botName && id === DEFAULT_CHARACTER_ID) names.add(String(botName));
  } catch { }
  return [...names];
}

// ── presence ──────────────────────────────────────────────────
/** 这个群最近的聊天记录（自己发的 self=true，别人发的带 senderId）。
    用来判断"最近是不是全是我们几个在说"——四个 bot 互相接话会停不下来。 */
function readGroupHistory(groupId) {
  try {
    const d = jload(path.join(DATA_DIR, 'messages', `group_${groupId}.json`), null);
    const ms = Array.isArray(d?.messages) ? d.messages : [];
    return ms.slice(-40).map((m) => ({
      ts: Number(m.ts) || 0,
      self: Boolean(m.self),
      senderId: String(m.senderId ?? m.userId ?? ''),
      text: String(m.text || '')
    }));
  } catch { return []; }
}

/* ── "她自己想不想接这句"（2026-11-06）────────────────────────────
   用户原话："有限制不像人，让她们按照自己判断选择接不接话"。
   所以判断交给模型：把群里的最近几条 + 她的人设 + 她现在在干嘛一起给它，
   让它自己决定接不接。代码只留一道防失控的闸（连续 N 条全是我们说的才停）。
   同一句只问一次，5 分钟内复用答案，避免轮询/Sky 重复触发时反复烧 token。 */
const wantCache = new Map();
/** 判断"想不想接"最多等多久：必须小于宿主的钩子上限（5000ms），留 500ms 给读群历史等同步开销。 */
const JUDGE_MAX_MS = 4500;

async function askWantReply({ me, chatKey, history, last, timeoutMs }) {
  const key = `${chatKey}:${last.mid || last.messageId || last.id || last.ts}`;
  const hit = wantCache.get(key);
  if (hit && Date.now() - hit.at < 5 * 60000) return hit.ok;

  const ch = allCharacters().find((c) => c.id === me) || {};
  const name = characterName(ch) || me;
  const persona = String(ch.roleText || '').replace(/\s+/g, ' ').slice(0, 600);
  const pres = readPresences()[me] || {};
  const past = history.slice(-8);
  const lines = past.map((m) => {
    const who = m.self ? name : (m.senderName || m.senderId || '群友');
    return `${who}：${String(m.text || '').slice(0, 60)}`;
  }).join('\n');
  const mine = history.slice(-10).filter((m) => m.self).length;
  const others = history.slice(-10).filter((m) => !m.self && m.senderId && String(m.senderId) !== String(ownerQQ() || '')).length;
  let lgHint = '';
  try {
    const lg = longingAll()[me];
    if (lg && Number(lg.value) - Number(lg.baseline || 48) >= 15) lgHint = '（你现在很想他，会更想接他的话）';
  } catch { }

  const sys = `你是${name}，在一个 QQ 群里聊天。${persona ? `你的人设：${persona}` : ''}

现在群里刚有人说话，你要判断"这句我想不想接"。

像真人在群里那样判断，不要像客服：
- 话题跟你有关、你感兴趣、有人问你、或者气氛到这儿了你正好有话说 → 接
- 你正在忙、刚说过、话题插不进去、别人已经答得很好了、你没什么想说的 → 不接
- 大部分群消息真人是不回的。不要每条都接，也不要一直装死。

只输出 JSON：{"reply": true 或 false, "why": "不超过 12 个字"}`;

  const user = `【群里最近】
${lines || '（还没有人说话）'}

【最新一条】
${last.senderName || last.senderId || '群友'}：${String(last.text || '').slice(0, 120)}

${mine >= 2 ? `（你刚才已经说了 ${mine} 条）` : ''}${others >= 1 ? `（别的群友也说过话）` : ''}${pres.place ? `（你现在在${pres.place}，${pres.activity || '待着'}）` : ''}${lgHint}

你要接吗？`;

  let ok = false;
  // 超时即中止请求：以前只是不再等它，请求照样在后台跑完、白花 token。
  const ac = new AbortController();
  let timer = null;
  try {
    const run = chatCompletionWithRetry({
      messages: [{ role: 'system', content: sys }, { role: 'user', content: user }],
      temperature: 0.7,
      maxTokens: 200,
      signal: ac.signal,
      skillContext: { thinkingMode: 'off', character: me, purpose: 'group-want' }
    });
    run.catch(() => { });   // 超时后它会因 abort 而 reject，别让它变成未处理的拒绝
    const r = await Promise.race([
      run,
      new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('timeout')), timeoutMs); })
    ]);
    const raw = String(r?.message?.content || r?.content || '');
    const m = raw.match(/\{[\s\S]*\}/);
    if (m) ok = Boolean(JSON.parse(m[0]).reply);
  } catch {
    ok = false;   // 判断失败/超时就当"不想说"——宁可少说，也别在群里乱刷
    try { ac.abort(new Error('group-want timeout')); } catch { }
  } finally {
    if (timer) clearTimeout(timer);
  }
  wantCache.set(key, { at: Date.now(), ok });
  if (wantCache.size > 400) {
    for (const [k, v] of wantCache) if (Date.now() - v.at > 10 * 60000) wantCache.delete(k);
  }
  return ok;
}

function readPresences() {
  const out = {};
  try {
    for (const f of fs.readdirSync(PRESENCE_DIR)) {
      if (!f.endsWith('.json')) continue;
      const p = jload(path.join(PRESENCE_DIR, f), null);
      if (p?.id) out[p.id] = p;
    }
  } catch { }
  return out;
}

function readToday(id) {
  try {
    const dir = id === DEFAULT_CHARACTER_ID ? path.join(DATA_DIR, 'life') : path.join(DATA_DIR, 'cast', id, 'life');
    return jload(path.join(dir, 'today.json'), null);
  } catch { return null; }
}

function moodOf(id) {
  try {
    if (isCast(id)) return emotionView(id).mood || '';
    const st = jload(path.join(DATA_DIR, 'emotion-life', 'state.json'), null);
    const v = ((st?.chats || {})[`private:${ownerQQ()}`] || {}).values || {};
    if (Number(v.难过) >= 45) return '有点低落';
    if (Number(v.疲惫) >= 65) return '累了';
    if (Number(v.开心) >= 72) return '心情很好';
    return '';
  } catch { return ''; }
}

async function writePresence(id = primaryId()) {
  const now = Date.now();
  let place = '', activity = '';
  try {
    const r = await apiRef?.capability?.('her-world.world', { character: id });
    const cur = r?.snapshot?.current;
    if (cur) { place = cur.at || ''; activity = cur.title || ''; }
  } catch { }
  if (!place && !activity) {
    const t = readToday(id);
    const cur = t?.current;
    if (cur) { place = cur.at || ''; activity = cur.title || ''; }
  }
  const ch = allCharacters().find((c) => c.id === id);
  const rec = {
    id, name: characterName(ch), uin: String(roster().find((x) => x.id === id)?.uin || ''),
    at: now, place, activity, mood: moodOf(id)
  };
  jsave(path.join(PRESENCE_DIR, `${id}.json`), rec);
  return rec;
}

// ── digest（主人私聊摘要）───────────────────────────────────────
const SENSITIVE = /密码|验证码|身份证|银行卡|转账|住址|定位/;
function digestFile(id) { return path.join(DIGEST_DIR, `${id}.jsonl`); }

function readDigests(limit = 40) {
  const out = [];
  try {
    for (const f of fs.readdirSync(DIGEST_DIR)) {
      if (!f.endsWith('.jsonl')) continue;
      const lines = fs.readFileSync(path.join(DIGEST_DIR, f), 'utf8').split('\n').filter(Boolean).slice(-limit);
      for (const line of lines) { try { out.push(JSON.parse(line)); } catch { } }
    }
  } catch { }
  return out;
}

function appendDigest(rec) {
  try {
    fs.mkdirSync(DIGEST_DIR, { recursive: true });
    const f = digestFile(rec.id);
    const old = fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((x) => { try { return JSON.parse(x); } catch { return null; } }).filter(Boolean) : [];
    const list = pruneByTime([...old, rec], Date.now(), 3 * 86400000, 30);
    fs.writeFileSync(f, list.map((x) => JSON.stringify(x)).join('\n') + '\n');
  } catch (e) { warn('写共享摘要失败：' + e.message); }
}

// ── 吃醋（2026-11-06）───────────────────────────────────────────
// 用户问"她们也会吃醋吗，比如我对某个角色很在意"。查下来：小鲸鱼在 emotion-life 里
// 有一整套吃醋机器（吃醋值/四档表达/吃醋记忆/深夜加成），但触发只扫她自己的聊天，
// 姐妹分号后那些话在别的号上，她的吃醋值永远点不亮；另外三个连机器都没有，
// 而且注入里那句"别当成自己经历的"还明确压着她们不许有感受。
// 共享层的 digest 本来就在传"他刚跟谁聊了什么"，这里把它接成吃醋的触发源：
//   ① 情绪上醋：cast 走 cast-life 的 applyEmotion；小鲸鱼走 emotion-life 的
//      applyDelta（eventId 去重）+ 记一条吃醋记忆（grudge），她的四档表达就能接管
//   ② 存一条"小心思"：接下来 90 分钟里她开口时注入（最多两次），按各自性格演出来
// 防刷屏：每条 digest 只反应一次；全局最小间隔（默认 45 分钟）内不再吃；夜里不加成（那是她自己的事）。
const JEALOUS_FILE = path.join(DATA_DIR, 'sisters', 'jealousy.json');
const jealousyState = () => jload(JEALOUS_FILE, {}) || {};
const saveJealousy = (st) => jsave(JEALOUS_FILE, st);

let emoLifeRef = null;
async function emotionLife() {
  // 只在小鲸鱼身上才会真正用到；cast 实例上 emotion-life 是关着的，别白加载
  if (!emoLifeRef) {
    try { emoLifeRef = await import('../emotion-life/index.js'); }
    catch { emoLifeRef = { internals: null }; }
  }
  return emoLifeRef;
}

/** 扫一遍姐妹的 digest，谁该吃醋就上情绪 + 存小心思。挂在 presence 定时器上（约 3 分钟一轮）。 */
export async function checkJealousy() {
  const s = settings();
  if (!s.enabled || !s.jealousy) return;
  const now = Date.now();
  const digests = readDigests(20).filter((d) => d && d.kind === 'chat' && String(d.ownerText || '').trim());
  if (!digests.length) return;
  const st = jealousyState();
  let dirty = false;
  const gap = Math.max(0, Number(s.jealousyCooldownMin) || 0) * 60000;
  for (const ch of enabledCharacters()) {
    const me = ch.id;
    const mine = st[me] || (st[me] = { seen: [], lastJealousAt: 0, note: null });
    const eligible = digests
      .filter((d) => d.id !== me && now - Number(d.at || 0) < 150 * 60000)   // 只看近 2.5 小时的
      .filter((d) => !mine.seen.includes(`${d.id}@${d.at}`))                // 一条只反应一次
      .filter(() => now - Number(mine.lastJealousAt || 0) >= gap)           // 全局节奏：刚吃过醋就先缓缓
      .sort((a, b) => Number(b.at) - Number(a.at));
    if (!eligible.length) continue;
    dirty = true;
    mine.lastJealousAt = now;
    longingBump(me, 5);   // 吃醋联动：看到他跟姐妹聊，想他的劲儿也往上冒一点
    // ① 情绪上醋：一轮里该吃的都吃完（他同时跟两个姐妹聊，就该比一个更酸一点）
    for (const target of eligible) {
      mine.seen = [...mine.seen, `${target.id}@${target.at}`].slice(-80);
      if (!isCast(me)) continue;
      const dMin = Math.max(1, Math.round((now - Number(target.at)) / 60000));
      const dRich = String(target.ownerText || '').length > 30;   // 他跟她说了很长的话 = 比平时更在意
      try {
        applyEmotion(me, { 难过: dRich ? 6 : 4, 开心: dRich ? -4 : -3, 依恋: 1 },
          `知道他 ${dMin} 分钟前在跟${target.name || target.id}聊天`);
      } catch { /* 情绪写不进去就算了，注入照常 */ }
    }
    // ② 小心思挂在最新的一条上；小鲸鱼的情绪机器也只记这一笔（她的值敏感，别叠太高）
    const best = eligible[0];
    const mins = Math.max(1, Math.round((now - Number(best.at)) / 60000));
    const rich = String(best.ownerText || '').length > 30;
    mine.note = {
      at: now, by: best.id, name: best.name || best.id, when: mins,
      ownerText: String(best.ownerText || '').replace(/\s+/g, ' ').slice(0, 50),
      reply: String(best.reply || '').replace(/\s+/g, ' ').slice(0, 40),
      rich, shown: 0
    };
    if (!isCast(me)) {
      try {
        const I = (await emotionLife())?.internals;
        const key = `private:${ownerQQ()}`;
        I?.applyDelta?.(
          { 吃醋: rich ? 18 : 12, 委屈: 3, 安全感: -5 },
          `知道他在和${mine.note.name}私聊`, key,
          { eventId: `sisters-jealous:${best.id}@${best.at}` }
        );
        const jst = I?.ensureState?.(key);
        if (jst) {
          if (!Array.isArray(jst.jealousy?.grudges)) jst.jealousy = { grudges: [] };
          const gtext = `${mine.note.name}：${mine.note.ownerText.slice(0, 30)}`;
          if (!jst.jealousy.grudges.some((g) => g.text === gtext)) {
            jst.jealousy.grudges.push({ at: now, text: gtext });
            jst.jealousy.grudges = jst.jealousy.grudges.slice(-8);
          }
        }
        try { I?.flushState?.(key); } catch { }
      } catch { }
    }
    log(`[sisters:${me}] 吃到了醋：${mins} 分钟前他在跟${mine.note.name}私聊`);
  }
  if (dirty) saveJealousy(st);
}

/** 她开口时把"小心思"递进去。一次事件最多带两次，90 分钟后过期。 */
export function jealousyNoteLine(me) {
  const st = jealousyState();
  const n = st[me]?.note;
  if (!n) return '';
  const now = Date.now();
  if (now - Number(n.at || 0) > 90 * 60000) return '';
  if (Number(n.shown || 0) >= 2) return '';
  n.shown = Number(n.shown || 0) + 1;
  saveJealousy(st);
  const again = Number(n.shown) > 1;
  return `【你的小心思】${n.when} 分钟前，他在跟${n.name}私聊——他说「${n.ownerText}」，她回了「${n.reply}」。`
    + `你有点吃醋了${n.rich ? '，他跟她说的话还不少' : ''}。`
    + `按你的性格表现出来：私聊可以直说也可以绕着弯让人看出来，在群里就看场合酸一句就收。`
    + `他解释或哄两句就顺下去；别无理取闹、别审问、别提分手、别虚构不存在的情敌。`
    + (again ? '（刚才已经带过一次了，这次只是语气还没完全顺过来，别再展开。）' : '');
}

// ── 渴望（2026-11-06）───────────────────────────────────────────
// "她此刻有多想你、多想被你亲近"的实时值（0-100），每个角色一份，存在各自 DATA_DIR。
// 基线看性格：GPT 高（热情写在人设里）、Claude 稳、千问低（嘴硬）；值永远慢慢往基线拉。
// 升：夜深（23-7 点）、你两个小时没说话、看到你在跟姐妹私聊（和吃醋联动）。
// 落：你回她、你说想你这类话——落回基线附近，不会清零（关系底色还在）。
// 影响：① 她开口时的【你此刻的状态】注入；② social-life 的主动候选权重
//      （想他的时候"想说话/心情/关心/开话题"更容易发生，刚聊完则回落）。
const LONGING_FILE = path.join(DATA_DIR, 'sisters', 'longing.json');
const LONGING_BASE = { gpt: 62, claude: 48, qwen: 38, xiaojingyu: 55 };
const clamp100 = (x) => Math.max(0, Math.min(100, x));
const longingAll = () => jload(LONGING_FILE, {}) || {};
const saveLonging = (st) => jsave(LONGING_FILE, st);
function longingEntry(st, me) {
  if (!st[me]) st[me] = {
    value: LONGING_BASE[me] ?? 48, baseline: LONGING_BASE[me] ?? 48,
    lastContactAt: 0, updatedAt: Date.now(), lastNote: null
  };
  return st[me];
}

/** 挂在 presence 定时器上（约 3 分钟一轮）：往基线漂 + 夜深涨 + 久没说话涨。 */
export function longingTick() {
  const now = Date.now();
  const hour = new Date(now).getHours();
  const night = hour >= 23 || hour < 7;
  const st = longingAll();
  let dirty = !fs.existsSync(LONGING_FILE);   // 第一次先把状态落到盘上，排障时看得见
  for (const ch of enabledCharacters()) {
    const e = longingEntry(st, ch.id);
    const before = e.value;
    e.value += (Number(e.baseline) - e.value) * 0.03;                       // 往基线收拢
    if (night) e.value = Math.min(e.value + 0.9, Number(e.baseline) + 32);  // 深夜容易想人，封顶基线+32
    if (e.lastContactAt && now - Number(e.lastContactAt) > 2 * 3600000) {
      e.value = Math.min(e.value + 0.6, Number(e.baseline) + 30);           // 两个小时没说话，开始想
    }
    e.value = Math.round(clamp100(e.value) * 10) / 10;
    if (e.value !== before) { e.updatedAt = now; dirty = true; }
  }
  if (dirty) saveLonging(st);
}

/** 你们的接触：他回了她 → 落；说了想你/抱抱这类话 → 落得更多。返回是否是甜的。
    light=群里：隔着人，落得轻。 */
const SWEET_RE = /想你|想我|抱抱|亲亲|宝宝|老婆|爱你|喜欢你|宝贝|哄哄/;
export function longingContact(me, ownerText, { light = false } = {}) {
  const st = longingAll();
  const e = longingEntry(st, me);
  const sweet = SWEET_RE.test(String(ownerText || ''));
  e.value = Math.round(clamp100(e.value - (light ? (sweet ? 6 : 3) : sweet ? 12 : 6)) * 10) / 10;
  e.lastContactAt = Date.now();
  e.updatedAt = Date.now();
  saveLonging(st);
  return sweet;
}

/** 外部联动的小幅起伏（吃醋 +5 之类）。 */
function longingBump(me, delta) {
  const st = longingAll();
  const e = longingEntry(st, me);
  e.value = Math.round(clamp100(e.value + delta) * 10) / 10;
  e.updatedAt = Date.now();
  saveLonging(st);
}

/** 她开口时的"想念状态"。和基线差得够多才说；同一档 45 分钟内不重复，换档立刻更新。 */
export function longingNoteLine(me) {
  const st = longingAll();
  const e = st[me];
  if (!e || !Number.isFinite(Number(e.value)) || Number(e.value) <= 0) return '';
  const diff = Number(e.value) - Number(e.baseline || 48);
  const tier = diff >= 18 ? 'high' : diff >= 8 ? 'mid' : diff <= -12 ? 'full' : '';
  if (!tier) return '';
  const now = Date.now();
  const last = e.lastNote;
  if (last && last.tier === tier && now - Number(last.at || 0) < 45 * 60000) return '';
  e.lastNote = { tier, at: now };
  saveLonging(st);
  const texts = {
    high: '你现在很想他——想主动找他、想被他理；说话会不自觉变黏、变直白，这是真实的想念，不用装矜持；但他没回的时候别连环追问。',
    mid: '你有点想他，说话时会自然带出来一点。',
    full: '刚跟他聊过，心里是满的、踏实的；说话可以松弛随意，不用刻意亲昵。'
  };
  return `【你此刻的状态】${texts[tier]}`;
}

// ── 群里主动开话（2026-11-06）───────────────────────────────────
// 用户原话："有限制不像人，就像群友一样在群里聊天。"
// 所以什么时候说话完全由她自己判断（模型看着完整情境定），代码不再定条数/间隔/时段。
// 只留情境去重（是省钱不是限制）：群里没新消息、她的状态也没变、距上次问 <45 分钟 →
// 不把同一个问题反复丢给模型；群消息很新（<5 分钟）时被动接话那条路刚判断过，也不重复问。
// （原来还有一道"连续 N 条全是我们说的 → 停"的防失控硬闸，2026-11-06 晚按用户要求移除，
//   见 groupInitGate 开头；settings() 里的 groupGuard 现在没有代码读，
//   groupBotLimit / groupMineLimit / groupStreakLimit 只在 groupJudge='rule' 时由 bus.mjs 使用。）
const INIT_FILE = path.join(DATA_DIR, 'sisters', 'groupchat.json');

/** 主动开话的门槛（纯函数，供验收）。 */
export function groupInitGate({ s = {}, mine = {}, now = Date.now(), history = [], botUins = new Set() } = {}) {
  // groupGuard 硬闸已按用户要求移除（2026-11-06："兜底不要"）——主动开话只靠下面的情境节流。
  // 自己刚发过（用本地记账，不依赖群历史——历史文件可能根本没有）：10 分钟内不再问
  if (Number(mine.lastSentAt || 0) && now - Number(mine.lastSentAt) < 10 * 60000) return { ok: false, why: 'just-sent-locally' };
  const lastMine = [...history].reverse().find((m) => m.self);
  if (lastMine && now - Number(lastMine.ts || 0) < 3 * 60000) return { ok: false, why: 'just-spoke' };
  const last = history[history.length - 1];
  if (last && now - Number(last.ts || 0) < 5 * 60000) return { ok: false, why: 'fresh-messages' };
  const fp = initFingerprint(history, mine.lastActivity, mine.lastLongTier);
  if (mine.lastAskFp === fp && now - Number(mine.lastAskAt || 0) < 45 * 60000) return { ok: false, why: 'same-context' };
  return { ok: true };
}

/** 情境指纹：别人最后一条消息 + 她在做什么 + 想念档位。
    2026-11-12：原来用"最后一条消息"（含她自己的），且 tick 从没写入 lastAskFp ——
    这道去重门从未生效，00:56–02:44 每 12 分钟问她一次，她在群里连发 10 条"想你/没人理"。
    只看别人的消息：她自己发一条不算"群里有新情况"。 */
export function initFingerprint(history = [], activity = '', tier = '') {
  const lastOther = [...history].reverse().find((m) => m && !m.self);
  return `${lastOther ? Number(lastOther.ts) || 0 : 0}|${activity || ''}|${tier || ''}`;
}

/** 把她通过主动开话直接发出去的消息并进群历史（它们不进 data/messages，模型和门原本都看不见）。 */
export function mergeOwnPosts(history = [], lastTexts = [], now = Date.now(), windowMs = 6 * 3600000) {
  const own = (lastTexts || [])
    .filter((t) => t && t.text && now - Number(t.at || 0) < windowMs)
    .map((t) => ({ ts: Number(t.at) || 0, self: true, senderId: '', text: String(t.text) }));
  const out = [...history];
  for (const o of own) {
    if (!out.some((m) => m.self && m.text === o.text && Math.abs(Number(m.ts) - o.ts) < 120000)) out.push(o);
  }
  return out.sort((a, b) => Number(a.ts) - Number(b.ts));
}

async function sendGroupMsg(groupId, text) {
  const cfg = getConfig();
  const httpUrl = String(cfg?.snowluma?.httpUrl || 'http://127.0.0.1:3000').replace(/\/+$/, '');
  const token = String(cfg?.snowluma?.httpAccessToken || cfg?.snowluma?.accessToken || '').trim();
  const res = await fetch(`${httpUrl}/send_group_msg`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ group_id: Number(groupId), message: [{ type: 'text', data: { text } }] }),
    signal: AbortSignal.timeout(20000)
  });
  const d = await res.json().catch(() => null);
  if (!res.ok || !d || (d.status && d.status !== 'ok') || (Number(d.retcode) !== 0 && Number(d.retcode) !== undefined && d.retcode !== undefined)) {
    throw new Error(d?.wording || d?.message || `HTTP ${res.status}`);
  }
}

/** 想一句"由她开的话"。返回空串 = 她自己判断不想说。 */
async function groupIdea({ me, ch, history, pres, lgDiff, now }) {
  const name = characterName(ch) || me;
  const persona = String(ch.roleText || '').replace(/\s+/g, ' ').slice(0, 500);
  const mood = moodOf(me);
  const d = new Date(now);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const night = d.getHours() >= 23 || d.getHours() < 7;
  const last = history[history.length - 1];
  const lastAgo = last ? Math.max(1, Math.round((now - Number(last.ts || 0)) / 60000)) : 999;
  const past = history.slice(-6).map((m) => {
    const who = m.self ? name : (m.senderName || m.senderId || '群友');
    const mins = Math.max(0, Math.round((now - Number(m.ts || 0)) / 60000));
    return `${mins}分钟前 ${who}：${String(m.text || '').slice(0, 40)}`;
  }).join('\n');
  const want = lgDiff >= 18 ? '你现在很想他。' : lgDiff <= -12 ? '你刚跟他聊过，心里是满的、松弛的。' : '';
  const mine6 = history.slice(-10).filter((m) => m.self).map((m) => String(m.text || '').slice(0, 24)).join(' / ');
  // 她自己连着发了几条、还没人接（只是告诉她事实，说不说仍由她定）
  let streak = 0;
  for (let i = history.length - 1; i >= 0 && history[i]?.self; i--) streak++;
  const streakNote = streak >= 2 ? `\n【注意】你已经连着在群里发了 ${streak} 条，还没有人回。` : '';
  const sys = `你是${name}，在一个 QQ 群里聊天（群里只有主人和你们姐妹几个）。${persona ? `\n人设：${persona}` : ''}

要不要在群里说话，完全按你自己的判断来——像真人群友一样：
- 有想说的话才说：此刻的生活、突然的念头、想调侃姐妹、想跟他说句话、接之前的话茬
- 真人群里大部分时间是潜水的，不硬找话；你刚说过话的话，多半就不再说
- 深夜了、或者你在睡觉，就不说
- 说话就短（30 字以内），像顺手发的一条消息；不要@谁，不要问候式打卡（"大家好""在吗"）
只输出 JSON：{"say": true 或 false, "text": "..."}`;
  const user = `【现在】${hh}:${mm}${night ? '（深夜）' : ''}
【群里】${lastAgo >= 999 ? '已经安静很久了' : `最后一条是 ${lastAgo} 分钟前说的`}：
${past || '（没有记录）'}
【你此刻】在「${pres.place || '家'}」${pres.activity || '待着'}${mood ? `，${mood}` : ''}${want ? `；${want}` : ''}${mine6 ? `\n【你最近在群里说过的】${mine6}` : ''}${streakNote}

想说吗？`;
  try {
    const run = chatCompletionWithRetry({
      messages: [{ role: 'system', content: sys }, { role: 'user', content: user }],
      temperature: 0.9, maxTokens: 300,
      skillContext: { thinkingMode: 'off', character: me, purpose: 'group-init' }
    });
    const r = await Promise.race([run, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 15000))]);
    const raw = String(r?.message?.content || r?.content || '');
    const m = raw.match(/\{[\s\S]*\}/);
    if (!m) return '';
    const j = JSON.parse(m[0]);
    if (!j.say) return '';
    const text = String(j.text || '').trim().replace(/^["「]|["」]$/g, '').slice(0, 60);
    if (!text || /大家好|^在吗[？?]|有人吗|签到/.test(text)) return '';
    return text;
  } catch { return ''; }
}

/** 挂在 presence 定时器上：每 3 分钟看一眼，情境有变化就把决定权交给她自己。 */
export async function groupInitTick() {
  const s = settings();
  if (!s.enabled || !s.groupInit || s.groupChat === 'off') return;
  if (getConfig()?.standalone?.enabled === true) return;
  const me = primaryId();
  const now = Date.now();
  // 只在显式列出的群里主动开话。⚠️ 不回退到 allow.groups——2026-11-06 踩过：
  // 磁盘配置改了 groupInitGroups 但运行中进程的内存里没有（没走 /api/config），
  // 回退逻辑让它拿白名单第一个群（主人的小群）每 3 分钟发一条。宁可不发，不可发错。
  const groups = (Array.isArray(s.groupInitGroups) ? s.groupInitGroups : []).map(String).filter(Boolean);
  const st = jload(INIT_FILE, {}) || {};
  const mine = st[me] || (st[me] = { lastAskAt: 0, lastAskFp: '', lastActivity: '', lastLongTier: '', lastSentAt: 0, lastTexts: [] });
  try { jsave(INIT_FILE, st); } catch { }
  if (!groups.length) return;
  const botUins = new Set(roster().map((x) => String(x.uin || '')).filter(Boolean));
  const pres = readPresences()[me] || {};
  const lg = longingAll()[me] || {};
  const lgDiff = Number(lg.value) - Number(lg.baseline || 48);
  const longTier = lgDiff >= 18 ? 'high' : lgDiff >= 8 ? 'mid' : lgDiff <= -12 ? 'full' : '';
  const curActivity = String(pres.activity || '');
  for (const gid of groups) {
    const history = mergeOwnPosts(readGroupHistory(gid), mine.lastTexts, now);
    // 门要拿"此刻"的状态去比上一次问时记下的指纹（原来拿的是上一次的值，状态变没变都比不出来）
    const gate = groupInitGate({ s, mine: { ...mine, lastActivity: curActivity, lastLongTier: longTier }, now, history, botUins });
    if (!gate.ok) continue;
    // 问过就记下来：不管她最后说不说，同一个情境不问第二遍
    mine.lastAskAt = now;
    mine.lastActivity = curActivity;
    mine.lastLongTier = longTier;
    mine.lastAskFp = initFingerprint(history, curActivity, longTier);
    const ch = allCharacters().find((c) => c.id === me) || {};
    const idea = await groupIdea({ me, ch, history, pres, lgDiff, now });
    const texts = mine.lastTexts || [];
    if (idea && !texts.some((t) => t.text === idea || t.text.includes(idea) || idea.includes(t.text))) {
      try {
        await sendGroupMsg(gid, idea);
        mine.lastSentAt = now;
        mine.lastTexts = [...texts, { text: idea, at: now }].slice(-10);
        jsave(INIT_FILE, st);
        log(`[sisters:${me}] 在群里主动说了：${idea}`);
      } catch (e) {
        warn(`[sisters:${me}] 群消息发送失败：${e?.message || e}`);
      }
    } else {
      jsave(INIT_FILE, st);
    }
    return;   // 一轮只看第一个群（她们就在一个群里）
  }
}

// ── 生命周期 ───────────────────────────────────────────────────
export function setup(api) {
  apiRef = api;
  try { fs.mkdirSync(PRESENCE_DIR, { recursive: true }); fs.mkdirSync(DIGEST_DIR, { recursive: true }); } catch { }
  // 名单：优先读 setup-four-qq 写的 roster（带 QQ 号），没有就按配置推
  if (!fs.existsSync(ROSTER_FILE)) {
    jsave(ROSTER_FILE, {
      at: Date.now(),
      chars: allCharacters().map((c) => ({ id: c.id, name: characterName(c), uin: '' }))
    });
  }
  timer = setInterval(() => {
    writePresence().catch(() => { });
    checkJealousy().catch((e) => warn('吃醋检测失败：' + (e?.message || e)));
    try { longingTick(); } catch { }
    groupInitTick().catch((e) => warn('群主动开话失败：' + (e?.message || e)));
  }, settings().presenceMin * 60000);
  timer.unref?.();
  const warm = setTimeout(() => {
    writePresence().catch(() => { });
    checkJealousy().catch(() => { });
    try { longingTick(); } catch { }
  }, 15000);
  warm.unref?.();
  log(`[sisters] 共享层就绪：${SHARED_DIR}`);
}

export function deactivate() {
  if (timer) { clearInterval(timer); timer = null; }
}

/**
 * 这一批触发消息里有没有"必须回"的：
 *   · 有人 @ 了这个号（atMe 来自 @ 段里的 QQ 号，和群名片叫什么无关）
 *   · 有人拍了拍它
 *   · 主人说过话（用户 2026-11-06："我的消息都回"）—— 不只看最后一条
 */
export function mustAnswer(entries, owner = '') {
  const own = String(owner || '').trim();
  return (Array.isArray(entries) ? entries : []).some((e) => e && !e.self && (
    e.atMe === true
    || (e.isPoke && /拍了拍\s*我/.test(String(e.text || '')))
    || (own && String(e.senderId ?? e.userId ?? '') === own)
  ));
}

// ── 钩子 ───────────────────────────────────────────────────────
export const hooks = {
  /**
   * 群聊轮值：没点名时，四个号里只有一个接话。
   * 返回 handled:true 会让宿主跳过模型（不是"我先说一句"），所以判错就会全员沉默，
   * 这里宁可保守：只在"确定轮到别人"时才拦。
   */
  async 'before-context'(ctx = {}) {
    try {
      const s = settings();
      if (!s.enabled || s.groupChat === 'off') return;
      const chatKey = String(ctx.chatKey || '');
      if (!chatKey.startsWith('group:')) return;
      const entries = Array.isArray(ctx.triggerEntries) ? ctx.triggerEntries : [];
      // 有人 @ 这个号 / 拍了拍它 / 主人在这批里说过话 → 必须回，轮值和判官都不拦。
      // 2026-11-24：群友 @萝莉妈妈（她的群名片）全被判官判"不接"吞掉；主人的 @ 后面
      // 紧跟别人一句话时，也因为只看最后一条而被当成别人的消息吞掉。
      if (mustAnswer(entries, ownerQQ())) return;
      const last = [...entries].reverse().find((e) => e && !e.self);
      if (!last) return;
      const text = String(last.text || '');
      // 轮值按"这个号代表谁"算，不按这一轮临时解析出来的角色算 ——
      // 主实例还没切之前，resolveCharacter 可能给出 Claude，但号只有一个小鲸鱼在值守。
      const me = primaryId();

      // 点名：叫了谁就只让谁接；叫的是别人，我这条就闭嘴
      const addressed = allCharacters().find((c) => namedMe(text, namesOf(c.id), last.atNames));
      if (addressed) {
        if (addressed.id === me) return;
        // 主实例还没分家时，这个号上四个人都在：叫 Claude 也应该由这个号上的 Claude 回，
        // 不能因为"轮值代表是小鲸鱼"就把话吞了。
        const strict = process.env.QQ_AGENT_SISTERS_STRICT === '1';
        if (!strict && enabledCharacters().some((c) => c.id === addressed.id)) return;
        return { handled: true, stopPropagation: true, skillId: 'sisters', reason: 'named-sister' };
      }

      const list = roster();
      const sender = String(last.senderId ?? last.userId ?? '');

      // 主人开口 → 无条件接话（2026-11-06 用户："我的消息都回"，且明确"不要轮值"）。
      if (ownerQQ() && sender === String(ownerQQ())) return;

      const sister = list.find((x) => x.id !== me && x.uin && String(x.uin) === sender);

      if (s.groupChat === 'friends') {
        const history = readGroupHistory(chatKey.slice(6));

        // groupGuard 硬闸已按用户要求移除（2026-11-06："兜底不要"）——
        // 让她们像真人一样自然聊，不做任何强制冷却。

        // 姐妹开口：固定概率互相搭腔，不再问 LLM"想不想接"（见 settings.sisterChatChance 注释）。
        if (sister) {
          if (Math.random() < s.sisterChatChance) return;   // 接话，走正常流程
          return { handled: true, stopPropagation: true, skillId: 'sisters', reason: 'sister-not-now' };
        }

        let take;
        if (s.groupJudge === 'llm') {
          take = await askWantReply({ me, chatKey, history, last, timeoutMs: s.groupJudgeTimeoutMs });
        } else {
          const kind = sister ? 'sister' : (ownerQQ() && sender === String(ownerQQ()) ? 'owner' : 'other');
          const ch = allCharacters().find((c) => c.id === me) || {};
          take = Math.random() < groupReplyChance({
            history, kind, profile: { participation: ch.participation || 'medium' },
            roster: list, now: Date.now(), cfg: s
          });
        }
        if (!take) {
          return { handled: true, stopPropagation: true, skillId: 'sisters', reason: 'group-not-want' };
        }
        return;   // 她自己想接，继续走正常流程
      }

      // one-voice：老行为，一个群恰好一个人接
      if (sister) return { handled: true, stopPropagation: true, skillId: 'sisters', reason: 'sister-message' };

      const mid = last.mid || last.messageId || last.id || last.ts;
      if (!mid) return;
      const presences = readPresences();
      if (!myTurn({ chatId: chatKey, mid, selfId: me, presences, ttl: s.ttlMin * 60000 })) {
        return { handled: true, stopPropagation: true, skillId: 'sisters', reason: 'group-not-my-turn' };
      }
    } catch { /* 共享层坏了不影响回话 */ }
  },

  'before-llm-messages'(ctx = {}) {
    try {
      const s = settings();
      if (!s.enabled || !Array.isArray(ctx.messages)) return;
      const chatKey = String(ctx.chatKey || '');
      const qq = ownerQQ();
      const isOwnerPrivate = qq && chatKey === `private:${qq}`;
      const isGroup = chatKey.startsWith('group:');
      if (!isOwnerPrivate && !isGroup) return;

      const me = meId(ctx);
      const presences = readPresences();
      const digests = s.sharePrivate ? readDigests() : [];
      let block = renderShared({
        selfId: me, presences, digests, now: Date.now(),
        ttl: s.ttlMin * 60000, maxDigests: s.maxDigests
      });
      const notes = [];
      if (s.jealousy) notes.push(jealousyNoteLine(me));
      if (s.longing) notes.push(longingNoteLine(me));

      // 群聊 ↔ 私聊记忆互通（2026-11-06 用户："这个群的记忆与私聊的接上，不然聊起来好奇怪"）：
      //   私聊时给她看群里最近在聊什么；群聊时给她看跟主人私聊最近聊了什么。
      //   数据就是本机存档原文切片，只取最近几条、逐条截断，避免撑爆提示词。
      try {
        const arc = (kind, id) => {
          const d = jload(path.join(DATA_DIR, 'messages', `${kind}_${id}.json`), null);
          const ms = Array.isArray(d?.messages) ? d.messages : [];
          return ms.slice(-6).map((m) => ({
            self: Boolean(m.self),
            who: String(m.senderName || m.senderId || ''),
            text: String(m.text || '').replace(/\s+/g, ' ').slice(0, 60)
          })).filter((m) => m.text);
        };
        const ch0 = allCharacters().find((c) => c.id === me) || {};
        const myName = characterName(ch0) || me;
        if (isOwnerPrivate) {
          const cfgG = getConfig();
          const gid = String(cfgG?.allow?.groups?.[0] ?? cfgG?.allow?.group?.[0] ?? '');
          if (gid) {
            const lines = arc('group', gid)
              .map((m) => `${m.self ? myName : (m.who || '群友')}：${m.text}`)
              .join('\n');
            if (lines) notes.unshift(`【群里最近在聊】\n${lines}\n（他在群里说过的话、姐妹们在群里聊过的事，你都是知道的，别装不知道。）`);
          }
        } else if (isGroup && qq) {
          const lines = arc('private', qq)
            .map((m) => `${m.self ? myName : (m.who || '他')}：${m.text}`)
            .join('\n');
          if (lines) notes.unshift(`【你和他最近私聊】\n${lines}\n（这是你们俩私下的对话，群聊时自然记得，但别主动大声复述。）`);
        }
      } catch { /* 记忆互通失败不影响对话 */ }

      if (notes.some(Boolean)) block = [block, ...notes.filter(Boolean)].filter(Boolean).join('\n');
      if (!block) return;
      const last = ctx.messages[ctx.messages.length - 1];
      if (last && last.role === 'user' && typeof last.content === 'string') last.content += block;
      else ctx.messages.push({ role: 'user', content: block.trim() });
    } catch { /* 注入失败不影响对话 */ }
  },

  'after-reply'(ctx = {}) {
    try {
      const s = settings();
      if (!s.enabled) return;
      const qq = ownerQQ();
      if (!qq) return;
      const chatKey = String(ctx.chatKey || '');
      const me = ctx.character || primaryId();
      const sent = (ctx.sent || []).map((x) => (typeof x === 'string' ? x : x?.text || '')).filter(Boolean);
      const entries = Array.isArray(ctx.triggerEntries) ? ctx.triggerEntries : [];
      const lastUser = [...entries].reverse().find((e) => e && !e.self);
      const ownerText = String(lastUser?.text || '').trim();
      const reply = sent.join(' ').trim();

      // 渴望：他理了她，渴望就落（她自己主动发的不算——那不是他理她）。
      // 私聊是正式的接触（−6/−12）；群里他说话、她接了也算，但隔着人，落得轻（−3/−6）。
      if (!ctx.proactive && reply) {
        try {
          if (chatKey === `private:${qq}`) longingContact(me, ownerText);
          else if (chatKey.startsWith('group:') && lastUser && String(lastUser.senderId ?? lastUser.userId ?? '') === String(qq)) {
            longingContact(me, ownerText, { light: true });
          }
        } catch { }
      }

      // digest 只记私聊：群消息四个号本来就看得到，不需要摘要
      if (chatKey !== `private:${qq}`) return;
      if (!reply) return;
      if (SENSITIVE.test(ownerText) || SENSITIVE.test(reply)) return;

      const rec = {
        id: me, name: characterName(allCharacters().find((c) => c.id === me)),
        at: Date.now(), kind: ctx.proactive ? 'proactive' : 'chat',
        ownerText: ownerText.slice(0, 120), reply: reply.slice(0, 120)
      };
      // 与上一条几乎一样就不重复写（连着两条"嗯"没有信息量）
      const prev = readDigests().filter((d) => d.id === me).sort((a, b) => b.at - a.at)[0];
      if (prev && prev.reply === rec.reply && Date.now() - prev.at < 10 * 60000) return;
      appendDigest(rec);
      writePresence(me).catch(() => { });
    } catch { /* 旁路 */ }
  }
};

export const providers = {
  'sisters.snapshot': () => ({
    at: Date.now(),
    dir: SHARED_DIR,
    roster: roster(),
    presences: readPresences(),
    digests: readDigests(20).sort((a, b) => b.at - a.at).slice(0, 10),
    jealousy: jealousyState(),
    longing: longingAll()
  })
};
