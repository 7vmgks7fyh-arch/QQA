// 姐妹共享（sisters）—— 纯逻辑层：名单、群聊轮值、共享内容渲染。
//
// 四号分养后，四个人各在一个进程里，互相看不见对方的私聊和作息。
// 这一层只做两件事：
//   1. 共享"她们那边"：在哪、在做什么、心情，以及主人最近跟谁说了什么（摘要）
//   2. 群聊里只有一个人接话（没点名时按消息 id 轮值），避免四个号一起回
//
// 这里不碰 IO，方便 tools/check-sisters.mjs 直接跑。

export const DEFAULT_TTL = 15 * 60000;

/** 稳定哈希：四个进程必须算出同一个槽位，不能用 Math.random。 */
export function hashSlot(str, n) {
  if (!n) return 0;
  let h = 2166136261;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h) % n;
}

/** 消息是不是在叫我：名字 / 别名 / @。 */
export function namedMe(text, names = [], atNames = []) {
  const t = String(text || '');
  const at = (atNames || []).map(String);
  for (const n of names) {
    const name = String(n || '').trim();
    if (!name) continue;
    if (at.includes(name)) return true;
    if (/^[A-Za-z0-9 _.-]+$/.test(name)) {
      // 英文名要词边界：ClaudeGPT 不算在叫 Claude
      if (new RegExp(`(^|[^A-Za-z0-9])${escapeRe(name)}([^A-Za-z0-9]|$)`, 'i').test(t)) return true;
    } else if (t.includes(name)) {
      // 中文名直接看出现：叫"克劳德"不会写成"@克劳德"，也不必前后有空格
      return true;
    }
  }
  return false;
}

function escapeRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

/** 还活着的姐妹（最近 TTL 内写过 presence），加上自己；按 id 排序保证各进程一致。 */
export function aliveIds(presences = {}, selfId, now = Date.now(), ttl = DEFAULT_TTL) {
  const ids = new Set([selfId]);
  for (const [id, p] of Object.entries(presences || {})) {
    if (id === selfId) continue;
    if (p && now - Number(p.at || 0) <= ttl) ids.add(id);
  }
  return [...ids].filter(Boolean).sort();
}

/**
 * 这条群消息该谁接。
 * 点名 → 被点的人；姐妹发的 → 不回（除非点名）；否则按 msgId 在"活着的人"里轮值。
 * 返回 true 表示"轮到我"。
 */
export function myTurn({ chatId, mid, selfId, presences, now = Date.now(), ttl = DEFAULT_TTL }) {
  const alive = aliveIds(presences, selfId, now, ttl);
  if (alive.length <= 1) return true;
  return alive[hashSlot(`${chatId}:${mid}`, alive.length)] === selfId;
}

const MIN = 60000;
function ago(ts, now) {
  const m = Math.max(0, Math.round((now - Number(ts || 0)) / MIN));
  if (m <= 1) return '刚刚';
  if (m < 60) return `${m} 分钟前`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} 小时前` : `${Math.round(h / 24)} 天前`;
}

/**
 * 渲染给提示词的「她们那边」。
 * 只给背景，不给流水账；明确"不是你经历的、别替她们回答"。
 */
export function renderShared({ selfId, presences = {}, digests = [], now = Date.now(), ttl = DEFAULT_TTL, maxPeople = 3, maxDigests = 2 } = {}) {
  const people = Object.entries(presences || {})
    .filter(([id, p]) => id !== selfId && p && now - Number(p.at || 0) <= ttl)
    .sort((a, b) => Number(b[1].at || 0) - Number(a[1].at || 0))
    .slice(0, maxPeople);
  const lines = [];
  if (people.length) {
    lines.push('【她们那边】（同一个世界里的其他人，不是你）');
    for (const [, p] of people) {
      const where = p.place ? `在「${p.place}」` : '在家';
      const what = p.activity ? p.activity : '待着';
      const mood = p.mood ? `，${p.mood}` : '';
      lines.push(`- ${p.name || '她'}：${where}${what}${mood}（${ago(p.at, now)}）`);
    }
  }
  const ds = (digests || [])
    .filter((d) => d && d.id !== selfId && now - Number(d.at || 0) < 3 * 3600000)
    .sort((a, b) => Number(b.at || 0) - Number(a.at || 0))
    .slice(0, maxDigests);
  if (ds.length) {
    lines.push('【主人最近跟她们说的】');
    for (const d of ds) {
      const who = d.name || '她';
      const said = String(d.ownerText || '').replace(/\s+/g, ' ').slice(0, 60);
      const back = String(d.reply || '').replace(/\s+/g, ' ').slice(0, 50);
      lines.push(`- ${ago(d.at, now)}，他对${who}说「${said}」${back ? `；${who}回「${back}」` : ''}`);
    }
  }
  if (!lines.length) return '';
  // 2026-11-06：原来写的是"别当成自己经历的"，把她们对这件事的感受也一起禁掉了 ——
  // 用户问"她们也会吃醋吗"，答案是不会：知道了也装不知道。改成：事情是背景，感受是自己的。
  lines.push('（事情本身是背景：说到了再提、别替她们回答；但你的感受是你自己的——看到这些心里是什么滋味，按你的性格来。）');
  return '\n' + lines.join('\n');
}

/** 按时间裁掉旧记录。 */
export function pruneByTime(list, now = Date.now(), maxAge = 3 * 86400000, max = 30) {
  return (list || []).filter((x) => x && now - Number(x.at || 0) <= maxAge).slice(-max);
}

/* ── 群聊"像群友"（2026-11-06）────────────────────────────────────
   原来的规则是"一个群恰好一个人接"：主人说一句，四个人里轮到一个回；
   姐妹号说话一律不接。结果是群里的四个人像四个客服，不像群友。

   这里换成概率模型：每个人都独立判断"这句我想不想接"。
   · 可能没人接（真人群里大多数消息就是没人理）
   · 可能有两个人同时接
   · 姐妹之间偶尔互相搭话
   但有硬闸，防止四个 bot 聊到天荒地老。 */

/** 最近 N 条里有多少是"我们自己人"（四个号里的任意一个，含自己）。 */
function botCount(list, botUins) {
  return list.filter((m) => m.self || (m.senderId && botUins.has(String(m.senderId)))).length;
}

/**
 * 我这句要不要接：返回 0~1 的概率。
 * @param {object} o
 * @param {Array}  o.history  群消息，按时间正序 [{ts, self, senderId, text}]
 * @param {string} o.kind     'owner'（主人）| 'sister'（另一个号）| 'other'（群里其他人）
 * @param {object} o.profile  这个角色的 { participation: high|medium|low }
 * @param {Array}  o.roster   [{id,name,uin}]
 * @param {object} o.cfg      { groupChance, groupSisterChance, groupBotLimit, groupMineLimit, groupStreakLimit }
 */
export function groupReplyChance({ history = [], kind = 'owner', profile = {}, roster = [], now = Date.now(), cfg = {} } = {}) {
  const userBase = Number(cfg.groupChance ?? 0.32);
  const sisterBase = Number(cfg.groupSisterChance ?? 0.15);
  const base = kind === 'sister' ? sisterBase : kind === 'other' ? userBase * 0.7 : userBase;
  const mult = { high: 1.2, medium: 1, low: 0.5 }[profile?.participation || 'medium'] || 1;
  const chance = Math.min(0.95, base * mult);

  const botUins = new Set((roster || []).map((r) => String(r.uin || '')).filter(Boolean));
  const recent = (history || []).filter((m) => now - Number(m.ts || 0) < 10 * 60000);

  // 硬闸 1：这个群最近 10 分钟已经被我们刷了太多条 —— 全员闭嘴，等真人
  const botLimit = Number(cfg.groupBotLimit ?? 8);
  if (botCount(recent, botUins) >= botLimit) return 0;

  // 硬闸 2：我自己最近 10 分钟说得够多了
  const mineLimit = Number(cfg.groupMineLimit ?? 3);
  if (recent.filter((m) => m.self).length >= mineLimit) return 0;

  // 硬闸 3：最近几条全是 bot —— 真人还没插话，不再往下接
  const streakLimit = Number(cfg.groupStreakLimit ?? 3);
  const tail = (history || []).slice(-streakLimit);
  if (tail.length >= streakLimit && botCount(tail, botUins) >= streakLimit) {
    // 留一线：偶尔补最后一嘴，但概率砍到三成
    return chance * 0.3;
  }

  // 自己刚说过：三分钟内不再开口（避免抢话/连发）
  const lastMine = [...(history || [])].reverse().find((m) => m.self);
  if (lastMine && now - Number(lastMine.ts || 0) < 3 * 60000) return chance * 0.2;

  return chance;
}
