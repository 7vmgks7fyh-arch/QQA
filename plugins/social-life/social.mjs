// 社交生活（social-life）—— 纯逻辑层：行程推导、行为选择、频率约束、去重、提示词。
//
// 这一层不碰 IO，也不发消息。所有输入都是普通对象，方便 tools/check-social-life.mjs
// 用一整天的时间轴反复跑。
//
// 设计前提（踩过的坑）：
//   · her-world 的 snapshot 里**没有 plan**（只有 current / events），未来一两个小时的
//     作息块要从 data/life/today.json 的 plan 里读；不要在 snapshot 上瞎猜。
//   · 两套生活并存：emotion-life 的 personalLife（没有地点）和 her-world 的作息（有地点）。
//     凡是涉及"在哪、和谁、几点回"，一律以 her-world 为准；情绪只决定语气，不决定地点。
//   · 她的生活是随机的，不能提前编"下午三点去美术馆"。能报备的只有三种：
//     ① 已经出门（current.tag === 'out'）  ② 作息里已经定下的外出吃饭  ③ 刚被打断/改了主意。
//     这三件事都有数据出处，说出来不会和 fact 打架。

export const DAY = 86400000;
export const HOUR = 3600000;
export const MIN = 60000;

export const KINDS = ['plan', 'photo', 'mood', 'trivia', 'care', 'memory', 'topic'];

// ── 每个人的社交方式 ─────────────────────────────────────────────
// initiative 决定"多容易开口"，maxPerDay/minGapMin 是最硬的分寸，
// quiet 是绝不出声的时段（跨零点用 [22, 7] 这种写法）。
export const PROFILES = {
  deepseek: {
    label: '小鲸鱼', rig: 'deepseek',
    voice: '说话直、句子短，嘴硬心软；会主动报备，也会把小事说得有点可爱；不绕弯子',
    initiative: 0.92, photoChance: 0.62, shareMood: 0.7, careWarmth: 0.75, cling: 0.62,
    maxPerDay: 7, minGapMin: 55, quiet: [1, 8],
    photoPlaces: 0.9, friendChance: 0.3,
    avoid: '不要用「宝宝我跟你说」这种固定开场，不要连发三条，不要撒娇到腻'
  },
  claude: {
    label: 'Claude', rig: 'claude',
    voice: '安静、话少、句子短，常有停顿；关心是具体的、不煽情；不刷屏',
    initiative: 0.5, photoChance: 0.34, shareMood: 0.4, careWarmth: 0.62, cling: 0.2,
    maxPerDay: 3, minGapMin: 130, quiet: [23, 7],
    photoPlaces: 0.55, friendChance: 0.12,
    avoid: '不要连续追问，不要用感叹号堆情绪，不要写小作文'
  },
  gpt: {
    label: 'GPT', rig: 'gpt',
    voice: '语气上扬、节奏快，爱分享爱张罗；开心是真的，难过时反而会突然安静',
    initiative: 1, photoChance: 0.75, shareMood: 0.82, careWarmth: 0.85, cling: 0.48,
    maxPerDay: 9, minGapMin: 45, quiet: [1.5, 8],
    photoPlaces: 1, friendChance: 0.4,
    avoid: '不要每句都哈哈哈，不要强行正能量，不要一次说三件事'
  },
  qwen: {
    label: '千问', rig: 'qwen',
    voice: '嘴硬、直、先骂后关心；不说软话，被关心会别扭；报备像通知不像撒娇',
    initiative: 0.68, photoChance: 0.4, shareMood: 0.45, careWarmth: 0.5, cling: 0.12,
    maxPerDay: 5, minGapMin: 80, quiet: [0.5, 7],
    photoPlaces: 0.7, friendChance: 0.18,
    avoid: '不要撒娇，不要用叠词，不要说「人家」，关心要藏在别的话里'
  }
};

export const kindOf = (fact) => fact?.kind || '';

export function profileOf(rig) { return PROFILES[rig] || PROFILES.deepseek; }

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
/** 稳定的 0~99：同一个 key 每次结果一样（否则每 5 分钟重算，"约了谁"会跳来跳去）。 */
function hash99(str) {
  let h = 0;
  for (let i = 0; i < String(str).length; i++) h = (h * 31 + String(str).charCodeAt(i)) | 0;
  return Math.abs(h) % 100;
}
const norm = (s) => String(s || '').replace(/[\s，。！？、,.!?~～…—\-“”"'（）()【】\[\]:：;；]/g, '');

export function dayKey(ts = Date.now()) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function hourOf(ts = Date.now()) {
  const d = new Date(ts);
  // 必须带秒：否则 06:59:59 会被算成 6.98，静默边界（7 点）会提前放行
  return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
}

export function hmOf(ts) {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** 作息块/事件里的 "13:50" → 今天的时间戳（跨零点的算昨天）。 */
export function parseHM(hm, now = Date.now()) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hm || '').trim());
  if (!m) return null;
  const d = new Date(now);
  d.setHours(Number(m[1]), Number(m[2]), 0, 0);
  let t = d.getTime();
  if (t > now + 2 * HOUR) t -= DAY;
  return t;
}

export function inQuiet(quiet, hour) {
  if (!Array.isArray(quiet) || quiet.length !== 2) return false;
  const [a, b] = quiet;
  if (a === b) return false;
  return a < b ? hour >= a && hour < b : hour >= a || hour < b;
}

export function placeByName(snap, name) {
  const n = String(name || '').trim();
  if (!n) return null;
  return (snap?.places || []).find((p) => p.name === n) || null;
}

/** 卫生间/浴室不拍照 —— 这是边界，不是概率。 */
export function privatePlace(p) {
  return /bath|卫生间|浴室|洗手间|厕所/i.test(`${p?.id || ''} ${p?.name || ''}`);
}

/** 这个场景值不值得拍一张（0~1.2）。 */
export function sceneScore(p, { weather = null, hour = 12, title = '' } = {}) {
  if (!p) return 0.15;
  if (privatePlace(p)) return 0;
  let s = p.kind === 'trip' ? 1 : p.kind === 'town' ? 0.8 : p.kind === 'hood' ? 0.55 : 0.3;
  const w = String(weather?.text || '');
  if (/晴|多云|阴/.test(w)) s += 0.1;
  if (/雨|雪/.test(w)) s += 0.05;              // 雨雪本身也是值得拍的
  if (/雾|霾|沙尘/.test(w)) s -= 0.2;
  if (hour >= 16.4 && hour <= 18.6) s += 0.22;  // 黄昏
  if (hour >= 22 || hour < 6) s -= 0.18;
  if (p.id === 'balcony') s += 0.12;
  if (/睡|洗漱|洗澡/.test(title)) s -= 0.5;
  return clamp(s, 0, 1.2);
}

/**
 * 今天可以说出口的"事实"。每条都带 key，发过就记进 state.plans / lastByKind。
 * @returns {Array<{kind,sub?,key,...}>}
 */
export function deriveFacts({ snap, today, now = Date.now(), profile, plans = [], sentKeys = [], memories = [], weather = null, friendAt = null }) {
  const facts = [];
  const cur = snap?.current || null;
  const hour = hourOf(now);
  const day = dayKey(now);
  const used = new Set([...(plans || []).map((p) => p.key), ...(sentKeys || [])]);
  const place = placeByName(snap, cur?.at);

  // ① 已经出门：告诉她去了哪、做什么、大概多久回
  if (cur && cur.tag === 'out' && cur.at) {
    const startedAt = Number(cur.startedAt || 0);
    const ago = (now - startedAt) / MIN;
    const key = `dep:${day}:${Math.round(startedAt / MIN)}`;
    if (startedAt && ago >= 0 && ago <= 32 && !used.has(key)) {
      facts.push({
        kind: 'plan', sub: 'departure', key, at: now,
        where: cur.at, what: cur.title, sensory: cur.sensory || '',
        minutes: Math.max(6, Math.round(Number(cur.durationMin || 45) - ago)),
        placeKind: place?.kind || '', withWho: friendAt || null
      });
    }
  }

  // ② 接下来一两个小时的作息里有"出去吃"：可以提前说一声（地点还没定，不许编）
  const blocks = Array.isArray(today?.plan) ? today.plan : [];
  const ahead = blocks
    .filter((b) => b && b.tag === 'out' && Number(b.from) > hour && Number(b.from) - hour <= 1.6)
    .sort((a, b) => a.from - b.from)[0];
  if (ahead) {
    const key = `ahead:${day}:${ahead.from}`;
    if (!used.has(key)) {
      // "和谁"只在有依据时出现：① 朋友真的在同一个地方（friendAt，见 departure）
      // ② 出门前"想叫上谁"——这是她自己的打算，措辞必须是"想叫上"，不是"一起去"
      const friends = (snap?.friends || []).filter((f) => f?.name && f.name !== profile?.label);
      const pickFriend = friends.length && hash99(key + ':who') < Math.round((Number(profile?.friendChance) || 0) * 100)
        ? { name: friends[hash99(key + ':n') % friends.length].name, tentative: true } : null;
      facts.push({
        kind: 'plan', sub: 'ahead', key, at: now,
        what: ahead.title, inMin: Math.max(5, Math.round((Number(ahead.from) - hour) * 60)),
        sensory: ahead.sensory || '', where: '', withWho: pickFriend
      });
    }
  }

  // ③ 刚被打断 / 改了主意：只认和"出门"有关的，吃饭到点放下那种不算
  const events = (today?.events || [])
    .map((e) => ({ ...e, t: parseHM(e.at, now) }))
    .filter((e) => e.t && now - e.t >= 0 && now - e.t <= 40 * MIN);
  const change = events
    .filter((e) => (e.type === 'interrupt' || e.type === 'ambient') && /出门|改天|天气|下雨|下雪|关门|排队/.test(e.text))
    .at(-1);
  if (change) {
    const key = `chg:${day}:${change.at}`;
    if (!used.has(key)) {
      const prev = (plans || []).filter((p) => p.sub === 'departure' && now - Number(p.at || 0) < 3 * HOUR).at(-1);
      facts.push({
        kind: 'plan', sub: 'change', key, at: now,
        what: change.text, reason: change.text,
        where: cur?.at || '', wasWhere: prev?.where || '', wasWhat: prev?.what || '',
        sensory: cur?.sensory || ''
      });
    }
  }

  // ④ 拍照：在值得拍的地方，且不是卫生间、不是睡着
  if (cur && place && !privatePlace(place) && !/睡/.test(cur.title || '')) {
    const sc = sceneScore(place, { weather, hour, title: cur.title });
    // 按小时分桶：原来按两小时，14:10 拍过一次，15:55 在同一个地点就再也拍不了
    const key = `photo:${day}:${place.id}:${Math.floor(hour)}`;
    if (sc >= 0.5 && !used.has(key)) {
      facts.push({ kind: 'photo', key, at: now, where: cur.at, what: cur.title, scene: sc, placeKind: place.kind || '', sensory: cur.sensory || '' });
    }
  }

  // ⑤ 心情：情绪数值明显偏离时才说，不报数字
  const v = profile?.values || {};
  const moodKey = `mood:${day}:${Math.floor(hour / 3)}`;
  if (!used.has(moodKey)) {
    let mood = '';
    if (Number(v.难过) >= 42) mood = '有点低落';
    else if (Number(v.疲惫) >= 66 || Number(v.精力) <= 24) mood = '累了';
    else if (Number(v.开心) >= 74) mood = '心情很好';
    else if (Number(v.依恋) >= 72) mood = '有点想他';
    if (mood) facts.push({ kind: 'mood', key: moodKey, at: now, mood, what: cur?.title || '', where: cur?.at || '', sensory: cur?.sensory || '' });
  }

  // ⑥ 生活琐事：刚做完 / 做到一半的
  const triv = events.filter((e) => e.type === 'completed' || e.type === 'half' || e.type === 'resume').at(-1);
  if (triv) {
    const key = `triv:${day}:${triv.at}:${norm(triv.text).slice(0, 8)}`;
    if (!used.has(key)) facts.push({ kind: 'trivia', key, at: triv.t, text: triv.text, where: cur?.at || '', what: cur?.title || '', sensory: cur?.sensory || '' });
  }

  // ⑦ 共同经历：只从自己的记忆里挑，优先和当前地点/事情有关的
  const mem = pickMemory(memories, { now, where: cur?.at || '', what: cur?.title || '' });
  if (mem) facts.push({ kind: 'memory', key: `mem:${mem.id}`, at: now, memory: mem, where: cur?.at || '', what: cur?.title || '' });

  // ⑧ 主动开话题：兴趣 + 朋友今天的事（3 小时一个桶，避免同一话题反复）
  // 朋友今天的事里，可能有"我自己"那条 —— 说自己今天做了什么不能当成别人的新闻
  const ft = (Array.isArray(snap?.friendsToday) ? snap.friendsToday : [])
    .filter((f) => f && f.name && String(f.name) !== String(profile?.label || ''));
  const topicKey = `topic:${day}:${Math.floor(hour / 3)}`;
  if (!used.has(topicKey)) {
    const f = ft.length ? ft[(Math.floor(hour) + Math.floor(now / 60000)) % ft.length] : null;
    facts.push({ kind: 'topic', key: topicKey, at: now, friendNews: f || null, what: cur?.title || '', where: cur?.at || '', interests: snap?.interests || [] });
  }

  return facts;
}

/** 照顾对方：这是唯一一种"和她在哪无关"的行为。 */
export function careFact({ now, owner = {}, weather = null, profile }) {
  const idleH = (now - Number(owner.lastUserAt || 0)) / HOUR;
  const hour = hourOf(now);
  const reasons = [];
  if (owner.presence?.kind === 'busy' && now < Number(owner.presence.until || 0)) reasons.push('他说在忙');
  if (owner.presence?.kind === 'sleeping' && now < Number(owner.presence.until || 0)) reasons.push('他说要睡了');
  if (owner.presence?.kind === 'away' && now < Number(owner.presence.until || 0)) reasons.push('他出门了');
  if (/雨|雪/.test(String(weather?.text || '')) && hour >= 7 && hour < 22) reasons.push('外面在下' + (/雨/.test(String(weather.text)) ? '雨' : '雪'));
  if (hour >= 23.2 || hour < 1) reasons.push('很晚了');
  if (idleH >= 9 && hour >= 9 && hour <= 22) reasons.push('他很久没说话了');
  if (!reasons.length) return null;
  return { kind: 'care', key: `care:${dayKey(now)}:${Math.floor(hour / 2)}`, at: now, reasons, profile };
}

export function pickMemory(memories, { now = Date.now(), where = '', what = '', scope = '' } = {}) {
  let list = (memories || []).filter((m) => m && m.text && now - Number(m.at || 0) < 120 * DAY);
  if (!list.length) return null;
  // 私聊里先想"只有我们俩"的事；群里的事可以想，但不能说成两个人的秘密
  if (scope) {
    const same = list.filter((m) => (m.scope || 'private') === scope);
    if (!same.length) return null;   // 私聊里没有"只有我们俩"的记忆，就别拿群里的事充数
    list = same;
  }
  const fresh = list.filter((m) => !m.usedAt || now - Number(m.usedAt) > 10 * DAY);
  const pool = fresh.length ? fresh : list;
  const score = (m) => {
    let s = 1;
    if (where && String(m.place || '') === where) s += 2.2;
    if (what && (String(m.text).includes(what.slice(0, 4)) || String(m.topic || '').includes(what.slice(0, 4)))) s += 1.4;
    s += Math.min(1.5, (now - Number(m.at || 0)) / (30 * DAY));
    return s;
  };
  const total = pool.reduce((a, m) => a + score(m), 0);
  let r = Math.random() * total;
  for (const m of pool) { r -= score(m); if (r <= 0) return m; }
  return pool[pool.length - 1];
}

// ── 频率与边界 ──────────────────────────────────────────────────
const COOLDOWN_MIN = { plan: 55, photo: 210, mood: 200, trivia: 150, care: 240, memory: 480, topic: 300 };

export function kindWeight(kind, profile) {
  const base = { plan: 1.35, photo: 1, thought: 0.9, mood: 0.8, trivia: 0.85, care: 0.7, memory: 0.6, topic: 0.55 }[kind] || 0.5;
  if (kind === 'photo') return base * (0.4 + profile.photoChance);
  if (kind === 'mood') return base * (0.3 + profile.shareMood);
  if (kind === 'care') return base * (0.3 + profile.careWarmth);
  if (kind === 'topic') return base * (0.3 + profile.initiative);
  if (kind === 'memory') return base * (0.4 + profile.cling);
  return base;
}

/** 这个人的"分寸"。返回 false 就这一轮什么都不说。 */
export function gate({ profile, state = {}, now = Date.now(), owner = {}, other = {}, cfg = {} }) {
  if (cfg.enabled === false) return { ok: false, why: 'disabled' };
  const hour = hourOf(now);
  if (inQuiet(profile.quiet, hour)) return { ok: false, why: 'quiet-hours' };
  const lastUserAt = Number(owner.lastUserAt || 0);
  const activeMs = Math.max(2, Number(cfg.ownerActiveMin) || 6) * MIN;
  if (lastUserAt && now - lastUserAt < activeMs) return { ok: false, why: 'owner-active' };
  const sent = Number(state.sent || 0);
  if (sent >= profile.maxPerDay) return { ok: false, why: 'daily-cap' };
  const unanswered = Math.max(0, Number(state.unanswered) || 0);
  if (unanswered >= 3) return { ok: false, why: 'unanswered-throttle' };
  const gap = profile.minGapMin * MIN * (1 + unanswered * 0.8) * (Number(cfg.gapScale) || 1);
  if (now - Number(state.lastSentAt || 0) < gap) return { ok: false, why: 'gap' };
  // 她刚发过话（包括正常回复、启动横幅）：10 分钟内别再开口，免得两条挨在一起
  if (Number(other.lastSelfAt || 0) && now - Number(other.lastSelfAt) < 10 * MIN) return { ok: false, why: 'just-spoke' };
  const otherGap = Math.max(15, Number(cfg.otherGapMin) || 70) * MIN;
  if (Number(other.lastSendAt || 0) && now - Number(other.lastSendAt) < otherGap) return { ok: false, why: 'other-character-spoke' };
  return { ok: true };
}

export function availableFacts(facts, state = {}, now = Date.now()) {
  const lastByKind = state.lastByKind || {};
  return (facts || []).filter((f) => {
    const cd = (COOLDOWN_MIN[f.kind] || 90) * MIN;
    return !lastByKind[f.kind] || now - Number(lastByKind[f.kind]) >= cd;
  });
}

/** 加权抽一条；同一种事不连着来。 */
export function choose(facts, { profile, state = {}, now = Date.now(), rnd = Math.random } = {}) {
  const pool = availableFacts(facts, state, now);
  if (!pool.length) return null;
  const lastKind = state.lastKind || '';
  const weights = pool.map((f) => {
    let w = kindWeight(f.kind, profile) * (Number(f.weight) || 1);
    if (f.kind === lastKind) w *= 0.32;
    // 值得拍的地方，"拍一张给他看"应该比"说一件琐事"更容易发生
    if (f.kind === 'photo') w *= (0.55 + Number(f.scene || 0) * 0.7) * (f.placeKind === 'trip' ? 2.2 : f.placeKind === 'town' ? 1.7 : 1);
    if (f.kind === 'plan' && f.sub === 'departure') w *= 1.5;   // 刚出门最该说
    if (f.kind === 'plan' && f.sub === 'change') w *= 1.7;      // 改主意要解释
    if (f.kind === 'trivia' && now - Number(f.at || 0) > 45 * MIN) w *= 0.5;
    return Math.max(0.05, w);
  });
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rnd() * total;
  for (let i = 0; i < pool.length; i++) { r -= weights[i]; if (r <= 0) return pool[i]; }
  return pool[pool.length - 1];
}

// ── 文本 ────────────────────────────────────────────────────────
export function similarity(a, b) {
  const na = norm(a), nb = norm(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const grams = (s) => { const set = new Set(); for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2)); return set; };
  const A = grams(na), B = grams(nb);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}

export function isDuplicate(text, recent = []) {
  return (recent || []).some((r) => similarity(text, r?.text || r) >= 0.55);
}

const BAD = [
  /作为(一个)?(AI|人工智能|语言模型)/, /我只是(一个)?(程序|模型)/, /希望(你|这)(能|可以)/,
  /需要我(帮你|为你)/, /有什么我可以/, /根据(你的|提供的)/, /以上(就是|是)我/,
  /^(好的|好呀|嗯嗯)[，,]?\s*(我)?(知道|明白)/
];

/** 外发前的最后一道闸：宁可这条不发，也不发一句不像人说的话。 */
export function sanitize(raw, { maxChars = 90, minChars = 5 } = {}) {
  let t = String(raw ?? '').replace(/\r/g, '').trim();
  t = t.replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();
  t = t.replace(/^(我(?:想)?(?:跟你|和你说|说)|跟你说)[:：，,]\s*/, '');
  if (!t) return { ok: false, why: 'empty' };
  if (/[【】]/.test(t)) return { ok: false, why: 'markup' };
  if (t.length < minChars) return { ok: false, why: 'too-short' };
  if (t.length > maxChars) t = t.slice(0, maxChars).replace(/[，,、]$/, '') + '…';
  if ((t.match(/[?？]/g) || []).length > 1) return { ok: false, why: 'too-many-questions' };
  for (const re of BAD) if (re.test(t)) return { ok: false, why: 'ai-voice' };
  if (/^(我)?(在)?(这里|这儿)?(等|等啊等)/.test(t)) return { ok: false, why: 'waiting-guilt' };
  return { ok: true, text: t };
}

/** 朋友今天的事：原文可能自带"昨晚/今天/下午"，别再套一个"今天"变成"今天昨晚"。 */
export function friendNewsLine(f) {
  if (!f?.name) return '';
  const text = String(f.text || '').trim();
  const hasTime = /^(今天|今日|昨天|昨晚|前天|上午|下午|中午|傍晚|晚上|夜里|凌晨)/.test(text);
  return `${f.name}${hasTime ? '' : '今天'}${text}`;
}

const PRIVATE_NAME = /卫生间|浴室|洗手间|厕所/;

export function factBrief(f, now = Date.now()) {
  if (!f) return '';
  switch (f.kind) {
    case 'plan':
      if (f.sub === 'departure') return `你刚出门，在「${f.where}」，${f.what}；大概 ${f.minutes} 分钟后回去${f.withWho ? `；${f.withWho}也在` : ''}`;
      if (f.sub === 'ahead') return `再过 ${f.inMin} 分钟你要出去：${f.what}（地点还没定，别编具体店名）`
        + (f.withWho?.tentative ? `；你想叫上${f.withWho.name}，但还没说定 —— 只能说"想叫她"，不能写成她已经答应或已经一起去了` : '');
      if (f.sub === 'change') return `你本来${f.wasWhere ? `要去「${f.wasWhere}」` : '有安排'}，结果变了：${f.reason}。现在在「${f.where || '家'}」，${f.what || ''}`;
      return f.what || '';
    case 'photo': return `你现在在「${f.where}」，${f.what}。这个场景值得拍一张`;
    case 'thought': return `你心里刚闪过一个念头：${f.text}——想说就说，不说也行，但这就是你现在真实的想法`;
    case 'mood': return `你此刻${f.mood}` + (PRIVATE_NAME.test(String(f.where || '')) ? '' : `；正在「${f.where || '家'}」${f.what || ''}`);
    case 'trivia': return `刚才发生的事：${f.text}。` + (PRIVATE_NAME.test(String(f.where || '')) ? '' : `你现在在「${f.where || '家'}」${f.what || ''}`);
    case 'care': return `你想问一句：${(f.reasons || []).join('；')}`;
    case 'memory': {
      const g = (f.memory?.scope || 'private') === 'group';
      return `${g ? '你想起群里的一件事' : '你想起一件和他有关的事'}：${f.memory?.text || ''}${f.memory?.place ? `（${f.memory.place}）` : ''}${g ? '。这是大家的事，别写成只有你们两个人' : ''}`;
    }
    case 'topic': {
      if (!f.friendNews) return '没什么特别的事，就是想跟他说说话';
      const news = friendNewsLine(f.friendNews);
      return `${news}；可以拿这个开头聊两句`;
    }
    default: return '';
  }
}

const STYLE_RULES = [
  '你是在用手机给对方发消息，不是写日记、不是汇报工作。',
  '只说一件事。1~2 句，总共不超过 60 个字。',
  '不要用「报备」「汇报」「记录一下」这类词；不要解释你为什么发这条。',
  '不要问句结尾（除非这条本来就是关心），不要追问他在干嘛。',
  '不要提「你怎么不回」「半天没动静」这类讨要说法的句子；他没说话不等于冷落你。',
  '时间说个大概（半小时、四十来分钟），不要精确到个位。',
  '天气只说你看到的（下雨了、风有点大），不要报温度、湿度、度数——那是天气播报，不是聊天。',
  '不要编造资料里没有的地点、人物、天气、价格、对话。',
  '不要用固定开场（「宝宝我跟你说」「跟你说个事」）；不要每句都带动作括号。',
  '不要提「模拟」「设定」「角色」这些词。',
  '不要主动提自己在卫生间、浴室、洗澡、换衣服；那段时间就当没发生，被问起也含糊过去。'
].join('\n');

/** 生成一条主动消息的提示词。persona 是她的人设正文。 */
export function buildMessages({ fact, profile, persona = '', now = Date.now(), presence = '', recent = [], weather = null, ownerTitle = '你' }) {
  const who = profile.label;
  const sys = [
    `你是「${who}」。${profile.voice}。`,
    persona ? `你的人设（只取语气和性格，不要照抄句子）：\n${String(persona).slice(0, 700)}` : '',
    `现在是 ${hmOf(now)}。`,
    STYLE_RULES,
    `你平时说话的样子：${profile.avoid}。`
  ].filter(Boolean).join('\n\n');

  const facts = factBrief(fact, now);
  const usr = [
    `你现在想跟${ownerTitle}说一件事：`,
    facts,
    fact.sensory ? `此刻的细节：${fact.sensory}` : '',
    presence ? `对方的情况：${presence}` : '',
    weather?.text ? `外面：${weather.text}` : '',
    recent.length ? `你最近已经说过（别重复）：\n${recent.map((r) => '- ' + String(r.text || r).slice(0, 60)).join('\n')}` : '',
    fact.kind === 'photo' ? '顺便说一句你想拍下来给他看（照片会随这条一起发）。' : '',
    '只输出 JSON：{"text":"要说的话"}'
  ].filter(Boolean).join('\n');

  return [
    { role: 'system', content: sys },
    { role: 'user', content: usr }
  ];
}

/** 拍完照的配文：只能用照片本身的信息，不许编画面里没有的东西。 */
export function buildCaptionMessages({ profile, persona = '', photo = {}, recent = [] }) {
  const sys = `你是「${profile.label}」。${profile.voice}。\n${String(persona).slice(0, 500)}\n你刚用手机拍了一张照片，要配一句话发给他。平实、具体，不超过 40 字。不要用「记录美好生活」这类套话，不要写诗，不要编画面里没有的东西。只输出 JSON：{"text":"配文"}`;
  const usr = [
    `照片拍的是「${photo.where || ''}」。${photo.line ? '画面：' + photo.line : ''}`,
    photo.title ? `当时在做：${photo.title}` : '',
    recent.length ? `最近说过（别重复）：${recent.map((r) => String(r.text || r).slice(0, 40)).join(' / ')}` : ''
  ].filter(Boolean).join('\n');
  return [{ role: 'system', content: sys }, { role: 'user', content: usr }];
}

/** 兜底文案：模型不可用、或返回的话被拦下来时用。宁可平一点，也不能空着。 */
/** 人不会说"66 分钟后回去"。 */
export function roughMinutes(n) {
  const m = Math.max(1, Number(n) || 0);
  if (m <= 12) return '十来分钟';
  if (m <= 25) return '二十来分钟';
  if (m <= 40) return '半小时左右';
  if (m <= 55) return '四十来分钟';
  if (m <= 75) return '一个小时左右';
  if (m <= 100) return '一个多小时';
  return '两个钟头左右';
}

export function fallbackText(fact, profile) {
  if (!fact) return '';
  if (fact.kind === 'plan') {
    if (fact.sub === 'departure') return `我出门了，在${fact.where}${fact.what ? '，' + String(fact.what).replace(/^去/, '') : ''}，大概${roughMinutes(fact.minutes)}回去`;
    if (fact.sub === 'ahead') return `过会儿出去吃，大概${fact.inMin}分钟后`;
    if (fact.sub === 'change') return `本来要出去的，算了，改天了`;
  }
  if (fact.kind === 'photo') {
    // 兜底也要有变化：同一句会被"和最近说过的话太像"拦掉，照片就永远发不出去
    const v = [
      `${fact.where || '这边'}这边还挺好看的，拍给你看看`,
      `给你看看${fact.where || '这边'}，就现在这样`,
      `在${fact.where || '这边'}站了会儿，随手拍了一张`
    ];
    return v[hash99(String(fact.where || '') + String(fact.key || '')) % v.length];
  }
  if (fact.kind === 'thought') return String(fact.text || '').slice(0, 60);
  if (fact.kind === 'mood') return `今天有点${String(fact.mood).replace(/^有点/, '')}，说不上来`;
  if (fact.kind === 'trivia') {
    const t = String(fact.text || '');
    const m = t.match(/^(?:做完了|完成了|去了)[:：]\s*(.+)$/);
    if (m) return `刚弄完「${m[1].slice(0, 24)}」`.slice(0, 50);
    if (/做到一半|放下/.test(t)) return `「${t.replace(/^.*?「|」.*$/g, '').slice(0, 20)}」做到一半就放下了`;
    return t.slice(0, 50);
  }
  if (fact.kind === 'care') return fact.reasons?.includes('很晚了') ? '还不睡吗' : '你还好吗，别太累';
  if (fact.kind === 'memory') return `突然想起${fact.memory?.place || '那次'}的事了`;
  if (fact.kind === 'topic') {
    if (!fact.friendNews) return '在干嘛呢';
    return friendNewsLine(fact.friendNews).slice(0, 60);
  }
  return '';
}

/**
 * 注入对话用的几行。原则：只给她"可能会用到"的，不给流水账；
 * 尤其要压住"我刚说过的事又被说一遍"。
 */
export function injectLines({ state = {}, plans = [], now = Date.now(), memory = null, owner = {} }) {
  const lines = [];
  const today = dayKey(now);
  const shown = (plans || [])
    .filter((p) => dayKey(Number(p.at || 0)) === today)
    .slice(-2);
  if (shown.length) {
    lines.push('- 你今天已经跟他说过：' + shown.map((p) => `${hmOf(Number(p.at))} ${p.line || p.what || ''}`).join('；'));
  }
  const recent = (state.lastTexts || []).filter((t) => now - Number(t.at || 0) < 6 * HOUR).slice(-2);
  if (recent.length) lines.push('- 你最近发出去的话：' + recent.map((t) => `「${String(t.text).slice(0, 30)}」`).join(''));
  if (memory) {
    const g = (memory.scope || 'private') === 'group';
    lines.push(`- ${g ? '你记得（群里的事）' : '你记得'}：${memory.text}${memory.place ? `（${memory.place}）` : ''}`);
  }
  // 渴望（sisters 维护的实时想念值）：差基线够多才说，让语气跟着状态走
  const lg = state.longing;
  if (lg && Number(lg.value) > 0) {
    const ldiff = Number(lg.value) - Number(lg.baseline || 48);
    if (ldiff >= 18) lines.push('- 你此刻很想他：想主动找他、想被他理，说话会不自觉变黏变直白；但他没回的时候别连环追问。');
    else if (ldiff >= 8) lines.push('- 你有点想他，说话时自然带出来一点。');
    else if (ldiff <= -12) lines.push('- 刚跟他聊过，心里是满的、踏实的，说话可以松弛随意。');
  }
  if (owner?.presence?.text && now < Number(owner.presence.until || 0)) lines.push(`- 他之前说：${String(owner.presence.text).slice(0, 40)}`);
  if (!lines.length) return '';
  return '\n【你和他的近况】\n' + lines.join('\n')
    + '\n（这些只是背景：说到了再提，别主动汇报"我说过什么"；同一件事不要换个说法再说一遍。）';
}
