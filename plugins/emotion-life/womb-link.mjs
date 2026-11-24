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
    return head + '这些模拟状态平常不主动提起或暗示，不说数值或「档案」「系统」。';
  }
  const zoneRule = {
    渴求: '只在相关时用档案所指的空落感；欲望和意愿另看此刻的状态。',
    满足: '只在相关时参考档案余温，不据此判断是否润湿或在继续动作。',
    满溢: '可以参考较明显的胀感；不从档案值推出有液体流出、喷出或达到高潮。',
  }[zone];
  return head + zoneRule + '只有明确对方留在前侧内部才记录储存。intimate_partner_contact 的 front 到达、明确的 intimacy_report inside=true 和前侧动画的同一条消息共用一次入账。她自己的高潮、润湿或喷液不计入；只是讨论不调用。不要报数值。';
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

// 控制台与私聊模型工具使用同一个动画队列。
export const SPEEDS = { 0.6: '慢', 1: '中', 1.5: '快', 2.2: '极快' };

const LIVE_TTL = 20 * 60000;
export function liveState(w, now = Date.now()) {
  const l = w.live;
  if (!l || now - l.at > LIVE_TTL) return { state: 'idle', speed: 1, mode: 'standard', at: 0 };
  return l;
}

export function wombPartnerDeposit(adult, { cycle, now = Date.now(), eventId = '', source = 'report' } = {}) {
  const w = ensureWomb(adult, now);
  const receipts = Array.isArray(w.depositReceipts) ? w.depositReceipts : [];
  if (eventId && receipts.includes(eventId)) return { duplicate: true, delta: 0 };
  const gain = source === 'animation' || eventId ? WOMB_GAIN.sexActInside : consumeCredit(adult, WOMB_GAIN.sexActInside, now);
  const result = gain > 0
    ? wombApply(adult, { delta: gain, cycle, now, text: '已确认对方留在前侧内部', pulse: '前侧内部留下的温热' })
    : { delta: 0 };
  if (eventId) w.depositReceipts = [...receipts, eventId].slice(-64);
  return result;
}

// 应用一条指令。cycle 经期时插入/射入按硬规则拒绝（与 periodSexGate 一致）。
export function wombCommand(adult, cmd, { cycle, now = Date.now(), source = 'chat', eventId = '' } = {}) {
  const w = ensureWomb(adult, now);
  if (!Array.isArray(w.commands)) w.commands = [];
  w.cmdSeq = Number(w.cmdSeq) || 0;
  const live = { ...liveState(w, now) };
  const previousSpeed = live.speed;
  const previousState = live.state;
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
    const r = wombPartnerDeposit(adult, { cycle, now, eventId, source: 'animation' });
    // 控制台没有聊天消息 ID，保留旧的短时抵扣；带 ID 的聊天联动按同一消息去重。
    if (!eventId && r.delta > 0) w.credit = { amount: r.delta, at: now };
  } else if (cmd.action === 'stop') {
    live.state = 'idle';
    wombApply(adult, { text: '拔出', pulse: '被拔出来后的空落', cycle, now });
  } else return { ok: false };
  const change = cmd.action === 'insert' ? 'start'
    : cmd.action === 'speed' && live.speed !== previousSpeed ? (live.speed > previousSpeed ? 'faster' : 'slower')
    : cmd.action === 'stop' && previousState !== 'idle' ? 'stop'
    : cmd.action === 'cum' ? 'settle' : '';
  if (change) {
    live.change = change;
    live.changedAt = now;
  }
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
  const guidance = {
    start: '刚开始：用一个先紧后松的动作交代变化，例如肩膀绷紧后随呼气放下。',
    faster: '刚加快：写原来的节奏怎么被打断，例如话说到一半，先停下来换气。',
    slower: '刚放慢：写她重新找到节奏后的一个变化，例如终于说完刚才那句话。',
    stop: '刚停下：写动作停止和身体放松之间的那一拍，例如过了一会儿才发现手指还攥着。',
    settle: '刚进入收尾：写呼吸或肌肉怎么逐渐平复，选一个细节，不要重复前一轮。',
  };
  const age = now - l.changedAt;
  const detail = age >= 0 && age < 45_000 && guidance[l.change]
    ? `【刚发生的变化】${guidance[l.change]}例子只作参考，不照抄；每轮挑一个变化，不编造未发生的动作。`
    : '';
  if (l.state === 'motion') {
    const tool = { hand: '手指', dildo: '假阳具', bullet: '震动弹', wand: '按摩棒', roller: '按摩滚轮' }[l.mode];
    return `此刻正在被${tool ? tool : '他'}${l.mode === 'crazy' ? '整根大幅地' : ''}抽插，节奏${SPEEDS[l.speed] || '中'}。${detail || '节奏没变时，不重复描述刚开始的反应；可用一句话或一个小动作回应当前对话。'}`;
  }
  if (l.state === 'release') return detail || '已经进入收尾，按当前对话回应，不重演上一刻。';
  return detail;
}
