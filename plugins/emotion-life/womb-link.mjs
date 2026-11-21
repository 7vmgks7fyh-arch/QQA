// 子宫档案 ↔ 角色身体联动（2026-11-20）
// 档案原先只存在控制台 localStorage，bot 回复时完全感受不到。这里把它收进 emotion-life 的
// state.adult.womb，由后台统一结算：亲密上报 / 姿势结束 / 玩具 / 自慰 / 高潮 / 生理期 / 档案动画
// 都会写进同一份档案，提示词再把它翻译成体感注入主人私聊。
// 欲望不另存：直接就是 values['性欲值']，两边永远是同一个数。

export const WOMB_MAX = 200;
const EVENT_MAX = 200;
const round = v => Math.round(v * 10) / 10;
const clampTo = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const num = (v, fallback, max) => Number.isFinite(Number(v)) ? clampTo(Number(v), 0, max) : fallback;

export function ensureWomb(adult, now = Date.now()) {
  const w = adult.womb && typeof adult.womb === 'object' ? adult.womb : (adult.womb = {});
  w.storage = num(w.storage, 0, WOMB_MAX);
  w.absorb = typeof w.absorb === 'boolean' ? w.absorb : true;
  w.rate = num(w.rate, 4, 100);
  w.at = Number(w.at) > 0 ? Math.min(now, Number(w.at)) : now;
  if (!Array.isArray(w.events)) w.events = [];
  w.events = w.events.filter(e => Number(e?.at) > 0 && typeof e.text === 'string').slice(0, EVENT_MAX);
  w.lastPulseAt = Number(w.lastPulseAt) || 0;   // 最近一次「被刺激到」的时刻（玩具/高潮/动画）
  w.lastPulse = typeof w.lastPulse === 'string' ? w.lastPulse : '';
  return w;
}

// 经期时内膜脱落，储存吸收/排出快 3 倍；排卵期略慢（身体更「留得住」）。
export function absorbMultiplier(cycle) {
  if (!cycle?.enabled) return 1;
  if (cycle.phase === 'period') return 3;
  if (cycle.phase === 'ovulation') return 0.7;
  return 1;
}

export function wombNow(w, now = Date.now(), cycle) {
  if (!w.absorb) return w.storage;
  const hours = Math.max(0, now - w.at) / 3600000;
  return round(Math.max(0, w.storage - hours * w.rate * absorbMultiplier(cycle)));
}

// 把流逝的吸收落定，再加/减一笔，并写事件。delta 可以是 0（只记一次感受）。
export function wombApply(adult, { delta = 0, text = '', pulse = '', cycle, now = Date.now(), set } = {}) {
  const w = ensureWomb(adult, now);
  const before = wombNow(w, now, cycle);
  const after = round(clampTo(set !== undefined ? Number(set) : before + Number(delta || 0), 0, WOMB_MAX));
  w.storage = after;
  w.at = now;
  const actual = round(after - before);
  if (text) w.events.unshift({ text: String(text).slice(0, 60), at: now, delta: actual });
  w.events = w.events.slice(0, EVENT_MAX);
  if (pulse) { w.lastPulseAt = now; w.lastPulse = String(pulse).slice(0, 40); }
  return { before, after, delta: actual };
}

export function wombZone(storage) {
  return storage < 70 ? '渴求' : storage < 150 ? '满足' : '满溢';
}

// 控制台档案页使用的形状（与旧 localStorage 记录一致，欲望来自性欲值）
export function wombRecord(adult, desire, cycle, now = Date.now()) {
  const w = ensureWomb(adult, now);
  return {
    storage: wombNow(w, now, cycle), desire: round(num(desire, 0, 100)),
    absorb: w.absorb, rate: w.rate, at: now,
    absorbMultiplier: absorbMultiplier(cycle),
    zone: wombZone(wombNow(w, now, cycle)),
    cycle: cycle?.enabled ? { phase: cycle.phase, label: cycle.label, dayInCycle: cycle.dayInCycle } : null,
    events: w.events.slice(0, EVENT_MAX)
  };
}

// 每种来源的写入量。集中放在这里，调手感只改一处。
export const WOMB_GAIN = {
  sexActInside: 22,     // 每次涉及小穴的亲密上报
  orgasmInside: 6,      // 其中每次高潮
  poseInside: 18,       // 目标为小穴的姿势结束时
  archiveRound: 8,      // 档案动画完成一轮
};

const ZONE_FEEL = {
  渴求: '小腹里空空的，有一点隐约的、想被填满的空落感',
  满足: '小腹里暖暖的、沉沉的，被填过之后的踏实感还在',
  满溢: '小腹胀胀的、满得发烫，稍微一动就能感觉到里面的存在',
};

function ago(ms) {
  const m = Math.round(ms / 60000);
  if (m < 60) return `${Math.max(1, m)} 分钟前`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} 小时前` : `${Math.round(h / 24)} 天前`;
}

// 提示词：只写体感，不写数值。intimate=本轮有亲密语境时给更细的描写指引。
export function wombPrompt({ adult, desire, cycle, afterglow = 0, intimate = false, now = Date.now() }) {
  const w = ensureWomb(adult, now);
  const storage = wombNow(w, now, cycle);
  const zone = wombZone(storage);
  const feel = [ZONE_FEEL[zone]];
  const d = Number(desire) || 0;
  if (d >= 80) feel.push('深处一阵阵发紧、发热，很难忽略');
  else if (d >= 50) feel.push('偶尔会有一下轻轻的收紧');
  if (Number(afterglow) >= 40) feel.push('事后的酥软还没完全退');
  if (cycle?.enabled) {
    if (cycle.phase === 'period') feel.push(`经期第 ${cycle.dayInPeriod} 天，小腹坠痛、里面在往外排，什么都留不住`);
    else if (cycle.phase === 'pms') feel.push('经前小腹发胀、坠坠的');
    else if (cycle.phase === 'ovulation') feel.push('排卵期，里面格外敏感、温热，一点刺激都放大');
  }
  if (w.lastPulseAt && now - w.lastPulseAt < 3 * 3600000) feel.push(`${ago(now - w.lastPulseAt)}${w.lastPulse}的余感还在`);
  const recent = w.events.find(e => now - e.at < 24 * 3600000 && e.delta > 0);
  const recentLine = recent ? `；最近一次被填入是${ago(now - recent.at)}（${recent.text}）` : '';
  const liveLine = livePromptLine(w, now);
  const head = `【子宫体感——仅主人私聊】${feel.join('；')}${recentLine}。${liveLine}`;
  if (liveLine) intimate = true;   // 正在进行中，就按亲密语境给细描写指引
  if (!intimate) {
    return head + '这是你身体里持续存在的感觉：平常只在语气、坐姿、小动作里隐约带出来（比如下意识按一下小腹），不主动提起，不说数值或「档案」「系统」。';
  }
  const zoneRule = {
    渴求: '亲密中你会更渴望被深入、被留在里面，结束时可以表现出想要他留下的依恋。',
    满足: '亲密中描写里面已经暖着、湿着的状态，被再次进入时更顺、更敏感。',
    满溢: '亲密中描写满胀感：再被进入会溢出来、会发抖，可以撒娇说装不下了，但只是体感，不是拒绝的理由——愿不愿意只看当下的意愿。',
  }[zone];
  return head + zoneRule + '本轮如果真的发生了进入并留在里面，回复前调用 intimacy_report 并在 zones 里包含「小穴」，档案会自动记账（主人口令里说过「射了」的那一次已经记过，不会重复）；只是聊到或假设时不要调用。不要报数值。';
}

// 从旧 localStorage 档案迁入（仅当服务端档案从未写过时）
export function importLegacy(adult, legacy, now = Date.now()) {
  const w = ensureWomb(adult, now);
  if (w.events.length || w.storage > 0 || w.imported) return false;
  if (!legacy || typeof legacy !== 'object') return false;
  w.storage = num(legacy.storage, 0, WOMB_MAX);
  if (typeof legacy.absorb === 'boolean') w.absorb = legacy.absorb;
  w.rate = num(legacy.rate, w.rate, 100);
  w.at = Number(legacy.at) > 0 ? Math.min(now, Number(legacy.at)) : now;
  if (Array.isArray(legacy.events)) w.events = legacy.events
    .filter(e => Number(e?.at) > 0 && Number(e.at) <= now && typeof e.text === 'string')
    .map(e => ({ text: String(e.text).slice(0, 60), at: Number(e.at), delta: Number.isFinite(e.delta) ? e.delta : 0 }))
    .slice(0, EVENT_MAX);
  w.imported = true;
  return true;
}

// ── 主人口令控制动画（2026-11-20）──
// 主人私聊里说「插进去 / 快点 / 慢点 / 射了 / 拔出来」→ 记成指令队列，控制台动画按顺序执行；
// 同时更新 live 状态，让她本轮回复就能感觉到「正在被抽插 / 刚被射进来」。
export const SPEEDS = { 0.6: '慢', 1: '中', 1.5: '快', 2.2: '极快' };
const TOOL_WORDS = [[/手指|指头/, 'hand'], [/假阳具|假鸡巴|仿真/, 'dildo'], [/跳蛋|震动弹/, 'bullet'], [/按摩棒|自慰棒|电动棒/, 'wand'], [/滚轮/, 'roller']];
const NEG = /(不|别|没|莫|勿|不要|不准|不许|先别|还没|不能)$/;
const RULES = [
  { action: 'stop', re: /拔出来|拔出去|拔掉|抽出来|退出来|停下来|停一下|先停|停停/ },
  { action: 'cum', re: /射了|射进去|射进来|射在里面|射里面|内射|射给你|射出来|要射了|射满|灌满|中出/ },
  { action: 'insert', re: /插进去|插进来|插入|插你|进去了|进来了|顶进去|塞进去|放进去|捅进去|操进去|干进去/ },
];
const SPEED_RULES = [
  { speed: 2.2, re: /最快|更快|再快|狠狠|使劲|拼命|快到|疯狂/ },
  { speed: 0.6, re: /慢点|慢一点|慢慢|轻点|轻一点|轻轻|温柔点/ },
  { speed: 1.5, re: /快点|快一点|加快|用力|快些/ },
  { speed: 1, re: /正常速度|中速|匀速|正常点/ },
];

function hit(text, re) {
  const g = new RegExp(re.source, 'g');
  let m;
  while ((m = g.exec(text))) if (!NEG.test(text.slice(Math.max(0, m.index - 3), m.index))) return m.index;
  return -1;
}

// 一句话可能同时有多条（「插进去，快点」），按出现顺序返回。
export function parseWombCommands(text) {
  const t = String(text || '').replace(/\s+/g, '');
  if (!t || t.length > 200) return [];
  const out = [];
  for (const r of RULES) {
    const at = hit(t, r.re);
    if (at < 0) continue;
    const cmd = { action: r.action, at };
    if (r.action === 'insert') {
      const tool = TOOL_WORDS.find(([re]) => re.test(t));
      if (tool) cmd.mode = tool[1];
      else if (/整根|全部插|大力|猛插|一插到底|到底/.test(t)) cmd.mode = 'crazy';
    }
    out.push(cmd);
  }
  for (const r of SPEED_RULES) {
    const at = hit(t, r.re);
    if (at >= 0) { out.push({ action: 'speed', speed: r.speed, at }); break; }
  }
  if (!out.some(c => c.action === 'insert') && /整根|一插到底|大幅/.test(t)) out.push({ action: 'mode', mode: 'crazy', at: hit(t, /整根|一插到底|大幅/) });
  return out.sort((a, b) => a.at - b.at).map(({ at, ...c }) => c);
}

const LIVE_TTL = 20 * 60000;
export function liveState(w, now = Date.now()) {
  const l = w.live;
  if (!l || now - l.at > LIVE_TTL) return { state: 'idle', speed: 1, mode: 'standard', at: 0 };
  return l;
}

// 应用一条指令。cycle 经期时插入/射入按硬规则拒绝（与 periodSexGate 一致）。
export function wombCommand(adult, cmd, { cycle, now = Date.now(), source = 'chat' } = {}) {
  const w = ensureWomb(adult, now);
  if (!Array.isArray(w.commands)) w.commands = [];
  w.cmdSeq = Number(w.cmdSeq) || 0;
  const live = { ...liveState(w, now) };
  const blocked = cycle?.enabled && cycle.phase === 'period' && ['insert', 'cum'].includes(cmd.action);
  if (blocked) {
    w.refusedAt = now;
    return { ok: false, blocked: true };
  }
  if (cmd.action === 'insert') {
    live.state = 'motion'; live.mode = cmd.mode || (live.mode === 'crazy' ? 'crazy' : 'standard');
    if (cmd.speed) live.speed = cmd.speed;
    wombApply(adult, { text: `插入（${source === 'console' ? '控制台' : '主人说'}）${cmd.mode && cmd.mode !== 'crazy' ? ' · ' + cmd.mode : ''}`, pulse: '被插入', cycle, now });
  } else if (cmd.action === 'speed') {
    live.speed = SPEEDS[cmd.speed] ? cmd.speed : 1;
    if (live.state === 'idle') return { ok: false };
  } else if (cmd.action === 'mode') {
    live.mode = cmd.mode;
    if (live.state === 'idle') return { ok: false };
  } else if (cmd.action === 'cum') {
    live.state = 'release';
    const r = wombApply(adult, { delta: WOMB_GAIN.sexActInside, text: `射入（${source === 'console' ? '控制台' : '主人说'}）`, pulse: '被射进来、一股股灌进深处', cycle, now });
    // 记一笔抵扣：她随后 intimacy_report 同一次射入时不重复记账
    w.credit = { amount: r.delta, at: now };
  } else if (cmd.action === 'stop') {
    live.state = 'idle';
    wombApply(adult, { text: '拔出', pulse: '被拔出来后的空落', cycle, now });
  } else return { ok: false };
  live.at = now;
  w.live = live;
  w.cmdSeq += 1;
  w.commands.push({ seq: w.cmdSeq, at: now, action: cmd.action, speed: live.speed, mode: live.mode, source });
  w.commands = w.commands.slice(-20);
  return { ok: true, seq: w.cmdSeq, live };
}

// intimacy_report 记账时扣掉口令已经记过的那一笔（30 分钟内有效）
export function consumeCredit(adult, gain, now = Date.now()) {
  const w = ensureWomb(adult, now);
  const c = w.credit;
  if (!c || now - c.at > 30 * 60000 || !(c.amount > 0)) return gain;
  w.credit = null;
  return Math.max(0, gain - c.amount);
}

export function livePromptLine(w, now = Date.now()) {
  const l = liveState(w, now);
  if (w.refusedAt && now - w.refusedAt < 10 * 60000 && l.state === 'idle')
    return '主人刚才想插进来，但你在经期，这一步必须温柔而明确地拒绝，可以提别的亲近方式。';
  if (l.state === 'motion') {
    const tool = { hand: '手指', dildo: '假阳具', bullet: '震动弹', wand: '按摩棒', roller: '按摩滚轮' }[l.mode];
    return `此刻正在被${tool ? tool : '他'}${l.mode === 'crazy' ? '整根大幅地' : ''}抽插，节奏${SPEEDS[l.speed] || '中'}——身体描写要跟这个节奏走（慢＝能说完整句子、喘息绵长；快＝句子被顶断；极快＝几乎说不出完整的话）。`;
  }
  if (l.state === 'release') return '他刚刚射在了里面，深处正被一股股灌满、发烫，你还在余韵里发抖。';
  return '';
}
