// 身体系统引擎（2026-11-21）：器官与身体部位的不适度、生命体征、小毛病病程、照顾动作。
//
// 纯函数 + 一个可序列化的 body 对象，不读写文件、不碰插件状态；index.js 负责在定时变化、
// 聊天事件、提示词、状态卡里调用这里。所有随机都走 ctx.rng，测试里可以固定。
//
// ⚠️ 字段名不要出现 stamina / 体力：index.js 的 stripRetiredStamina 会在加载存档时
// 递归删掉这类键（历史遗留），耐力在这里叫 endurance。

import { ORGANS, ORGAN_BY_ID, SYSTEMS, DRIVERS, AILMENTS, AILMENT_BY_ID, CARE_ACTS, SHARED_EVENTS, SHARED_MARK, TOUCH_LINKS } from './body-catalog.mjs';

export { ORGANS, SYSTEMS, AILMENTS, CARE_ACTS };

const HOUR = 3600000;
const MIN = 60000;
const clamp = (v, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, Number.isFinite(Number(v)) ? Number(v) : lo));
const num = (v, d) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? d : Number(v));
const round1 = (v) => Math.round(Number(v) * 10) / 10;
const LEVEL_AT = [22, 45, 70];
const BLADDER_IDS = ['bladder', 'urethra']; // 关掉“膀胱”时一起不显示
const FREQ_PER_HOUR = { low: 1 / (42 * 24), normal: 1 / (21 * 24), high: 1 / (10 * 24) };

export const VITAL_DEFAULTS = {
  heartRate: 70, sys: 112, dia: 72, breathRate: 14, spo2: 98, bodyTemp: 36.6, bloodSugar: 5.2,
  immunity: 80, sleepDebt: 0, focus: 85, endurance: 85, thermal: 0, bladder: 20, fullness: 30,
  caffeine: 0, alcohol: 0, speech: 0, walk: 0,
};

export function createBody(now = Date.now()) {
  return {
    v: 1, lastTickAt: now,
    organs: Object.fromEntries(ORGANS.map((o) => [o.id, 0])),
    causes: {},
    vitals: { ...VITAL_DEFAULTS },
    events: { spicyAt: 0, oilyAt: 0, coldFoodAt: 0, exercise: [], warmUntil: 0, coolUntil: 0, restUntil: 0, medsUntil: 0, medsLog: [], hangoverAt: 0, lastCare: {} },
    ailments: [], history: [], recoveredAt: 0,
    wasAsleep: false, wokeAt: now - 2 * HOUR, lastHunger: null, lastThirst: null,
    notes: [], mentioned: {}, prefs: { illness: null },
  };
}

// 读存档时修补：缺什么补什么，旧版没有 body 时整块新建；新加的器官自动补 0。
export function normalizeBody(raw, now = Date.now()) {
  const b = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : createBody(now);
  const fresh = createBody(now);
  for (const k of Object.keys(fresh)) if (b[k] === undefined || b[k] === null && k !== 'lastHunger' && k !== 'lastThirst') b[k] = fresh[k];
  if (!b.organs || typeof b.organs !== 'object') b.organs = {};
  for (const o of ORGANS) b.organs[o.id] = clamp(num(b.organs[o.id], 0));
  for (const k of Object.keys(b.organs)) if (!ORGAN_BY_ID[k]) delete b.organs[k];
  if (!b.vitals || typeof b.vitals !== 'object') b.vitals = {};
  for (const [k, d] of Object.entries(VITAL_DEFAULTS)) b.vitals[k] = num(b.vitals[k], d);
  if (!b.events || typeof b.events !== 'object') b.events = {};
  for (const [k, d] of Object.entries(fresh.events)) if (b.events[k] === undefined || typeof b.events[k] !== typeof d) b.events[k] = d;
  if (!Array.isArray(b.events.exercise)) b.events.exercise = [];
  if (!Array.isArray(b.events.medsLog)) b.events.medsLog = [];
  if (!b.events.lastCare || typeof b.events.lastCare !== 'object' || Array.isArray(b.events.lastCare)) b.events.lastCare = {};
  if (!Array.isArray(b.ailments)) b.ailments = [];
  b.ailments = b.ailments.filter((a) => a && AILMENT_BY_ID[a.id] && Number.isFinite(Number(a.durationH)) && Number(a.durationH) > 0);
  if (!Array.isArray(b.history)) b.history = [];
  if (!Array.isArray(b.notes)) b.notes = [];
  if (!b.mentioned || typeof b.mentioned !== 'object' || Array.isArray(b.mentioned)) b.mentioned = {};
  if (!b.causes || typeof b.causes !== 'object' || Array.isArray(b.causes)) b.causes = {};
  if (!b.prefs || typeof b.prefs !== 'object') b.prefs = { illness: null };
  b.lastTickAt = num(b.lastTickAt, now);
  b.wokeAt = num(b.wokeAt, now - 2 * HOUR);
  return b;
}

// ── 病程 ──────────────────────────────────────────────────────────────
export function ailmentProgress(a) { return clamp(num(a.progressH, 0) / Math.max(0.1, num(a.durationH, 1)), 0, 1.5); }
export function ailmentStage(a) {
  const p = ailmentProgress(a);
  if (p >= 1) return { id: 'done', name: '好了' };
  if (p < 0.15) return { id: 'onset', name: '刚开始' };
  if (p < 0.5) return { id: 'peak', name: '最难受的时候' };
  return { id: 'recovery', name: '在恢复' };
}
export function ailmentIntensity(a) {
  const p = ailmentProgress(a);
  if (p >= 1) return 0;
  if (p < 0.15) return 0.35 + (p / 0.15) * 0.65;
  if (p < 0.5) return 1;
  return 1 - ((p - 0.5) / 0.5) * 0.85;
}

export function startAilment(body, id, { now = Date.now(), rng = Math.random, cause = '' } = {}) {
  const kind = AILMENT_BY_ID[id];
  if (!kind) return { ok: false, reason: 'unknown' };
  const busy = body.ailments.find((a) => AILMENT_BY_ID[a.id]?.slot === kind.slot);
  if (busy) return { ok: false, reason: 'busy', current: busy.id };
  const [lo, hi] = kind.hours;
  const ail = { id, startedAt: now, durationH: round1(lo + (hi - lo) * rng()), progressH: 0, fever: kind.fever ? (kind.feverChance ? rng() < kind.feverChance : true) : false, doctor: false, cause: cause || kind.cause };
  body.ailments.push(ail);
  return { ok: true, ailment: ail, name: kind.name };
}

function endAilment(body, ail, now) {
  body.ailments = body.ailments.filter((a) => a !== ail);
  const kind = AILMENT_BY_ID[ail.id];
  body.history.push({ id: ail.id, name: kind?.name || ail.id, startedAt: ail.startedAt, endedAt: now, cause: ail.cause || '' });
  body.history = body.history.slice(-20);
  if (kind?.slot === 'illness') body.recoveredAt = now;
}

// ── 驱动因素 ──────────────────────────────────────────────────────────
function domsCurve(h) {
  if (h < 0) return 0;
  if (h < 6) return 0.3 + (h / 6) * 0.2;
  if (h < 30) return 0.5 + ((h - 6) / 24) * 0.5;
  if (h < 72) return 1 - (h - 30) / 42;
  return 0;
}
const recent = (at, now, hours) => (at && now - at < hours * HOUR ? 1 - (now - at) / (hours * HOUR) : 0);

export function computeDrivers(body, ctx = {}) {
  const now = num(ctx.now, Date.now());
  const v = ctx.values || {};
  const vit = body.vitals;
  const month = num(ctx.month, new Date(now).getMonth() + 1);
  const hour = num(ctx.hour, new Date(now).getHours());
  const asleep = !!ctx.asleep;
  const awakeH = asleep ? 0 : Math.min(18, Math.max(0, (now - num(body.wokeAt, now)) / HOUR));
  const ex = body.events.exercise || [];
  const doms = clamp(ex.reduce((s, e) => s + num(e.load, 0) * domsCurve((now - e.at) / HOUR), 0));
  const exNow = clamp(ex.reduce((s, e) => Math.max(s, num(e.load, 0) * recent(e.at, now, 3)), 0));
  const humidity = ctx.weather && Number.isFinite(Number(ctx.weather.humidity)) ? Number(ctx.weather.humidity) : 60;
  const sunny = !ctx.weather || /晴|阳/.test(String(ctx.weather.kind || ctx.weather.text || ''));
  const cyc = ctx.cycle || {};
  return {
    sleep: clamp(vit.sleepDebt * 11),
    thirst: clamp((num(v['口渴'], 30) - 55) * 2.2),
    hunger: clamp((num(v['饥饿'], 35) - 65) * 2.8),
    stress: clamp((num(v['压力'], 20) - 45) * 1.8),
    anxiety: clamp((Math.max(num(v['焦虑'], 15), num(v['紧张'], 12)) - 40) * 1.7),
    sad: clamp((num(v['难过'], 10) - 55) * 2.2),
    screen: asleep ? 0 : clamp(awakeH * 5.5),
    desk: asleep ? 0 : clamp(awakeH * 5 * (exNow > 0 ? 0.3 : 1)),
    cold: clamp(-vit.thermal * 2.2),
    heat: clamp(vit.thermal * 2.2),
    doms, exNow,
    alcohol: clamp(vit.alcohol), caffeine: clamp(vit.caffeine),
    spicy: 100 * recent(body.events.spicyAt, now, 10),
    oily: 100 * recent(body.events.oilyAt, now, 6),
    coldFood: 100 * recent(body.events.coldFoodAt, now, 6),
    speech: clamp(vit.speech),
    fever: clamp((vit.bodyTemp - 37) * 55),
    cramps: cyc.phase === 'period' ? clamp(num(cyc.painLevel, 0)) : 0,
    pms: cyc.phase === 'pms' ? clamp(60 * num(cyc.intensity, 1)) : 0,
    dry: clamp((humidity < 45 ? (45 - humidity) * 2 : 0) + ([12, 1, 2].includes(month) ? 25 : 0)),
    sun: [6, 7, 8].includes(month) && hour >= 10 && hour < 16 && sunny && !asleep ? 60 : 0,
    overeat: clamp((vit.fullness - 65) * 2.8),
    lowSugar: clamp((4.2 - vit.bloodSugar) * 80),
    walk: clamp(vit.walk),
  };
}

// ── 定时变化 ──────────────────────────────────────────────────────────
function approach(cur, target, rise, fall, hours) {
  const d = target - cur;
  const step = (d > 0 ? rise : fall) * hours;
  return Math.abs(d) <= step ? target : cur + Math.sign(d) * step;
}

function riskMultiplier(kind, D, ctx, body) {
  const month = num(ctx.month, 1), hour = num(ctx.hour, 12);
  switch (kind.id) {
    case 'cold': return (D.cold > 30 ? 2.5 : 1) * ([10, 11, 12, 1, 2, 3].includes(month) ? 1.5 : 1);
    case 'fever': return (D.cold > 30 ? 2 : 1) * (body.vitals.sleepDebt > 6 ? 2 : 1);
    case 'pharyngitis': return (D.speech > 50 ? 2 : 1) * (D.spicy > 0 ? 1.5 : 1) * (D.dry > 30 ? 1.5 : 1);
    case 'gastro': return D.spicy + D.oily + D.coldFood > 0 ? 4 : 0.5;
    case 'gastritis': return (D.hunger > 40 ? 3 : 1) * (D.stress > 40 ? 2 : 1);
    case 'migraine': return (D.sleep > 50 ? 3 : 1) * (D.stress > 40 ? 2 : 1);
    case 'rhinitis': return [3, 4, 5, 9, 10].includes(month) ? 3 : 0.3;
    case 'ulcer': case 'gumfire': return (D.sleep > 40 ? 2 : 1) * (D.spicy > 0 ? 2 : 1);
    case 'constipation': return (D.thirst > 30 ? 2 : 1) * (D.desk > 60 ? 1.5 : 1);
    case 'uti': return ctx.prefs?.bladder === false ? 0 : (D.thirst > 40 ? 3 : 1);
    case 'insomnia': return (D.stress > 40 ? 3 : 1) * (D.caffeine > 40 ? 2 : 1);
    case 'sprain': return D.exNow > 0 ? 6 : 0.3;
    case 'cut': case 'burn': return ctx.activity === 'cooking' || ctx.activity === 'dishes' ? 4 : 0.4;
    case 'blister': return D.walk > 30 || D.exNow > 0 ? 4 : 0.3;
    case 'sunburn': return D.sun > 0 ? kind.summerSun / 0.3 : 0;
    case 'bites': return [6, 7, 8, 9].includes(month) && hour >= 18 ? kind.summerNight / 0.3 : 0;
    case 'cramp': return ctx.asleep && hour < 6 ? kind.night / 0.3 * (D.doms > 30 ? 3 : 1) * (D.cold > 30 ? 2 : 1) : 0;
    default: return 1;
  }
}

function rollAilments(body, D, ctx, hours, events) {
  const prefs = ctx.prefs || {};
  const enabled = body.prefs?.illness ?? (prefs.illness !== false);
  if (!enabled || hours <= 0) return;
  const rng = ctx.rng || Math.random;
  const base = FREQ_PER_HOUR[prefs.frequency] || FREQ_PER_HOUR.normal;
  const immune = 1 + Math.max(0, 70 - body.vitals.immunity) / 15;
  for (const slot of ['illness', 'injury']) {
    if (body.ailments.some((a) => AILMENT_BY_ID[a.id]?.slot === slot)) continue;
    const kinds = AILMENTS.filter((k) => k.slot === slot);
    const total = kinds.reduce((s, k) => s + (k.weight || 0.3), 0);
    const slotRate = slot === 'illness' ? base * immune : base * 0.8;
    const weighted = kinds.map((k) => ({ k, w: ((k.weight || 0.3) / total) * riskMultiplier(k, D, ctx, body) * (k.weight || k.summerSun || k.summerNight || k.night ? 1 : 0) }));
    const sum = weighted.reduce((s, x) => s + x.w, 0);
    if (sum <= 0) continue;
    const p = 1 - Math.exp(-slotRate * sum * hours);
    if (rng() >= p) continue;
    let pick = rng() * sum;
    const chosen = weighted.find((x) => (pick -= x.w) <= 0) || weighted[weighted.length - 1];
    const started = startAilment(body, chosen.k.id, { now: ctx.now, rng });
    if (started.ok) events.push({ type: 'ailment-start', id: chosen.k.id, name: chosen.k.name, cause: started.ailment.cause });
  }
}

/**
 * 推进身体到 ctx.now。返回：
 *  emotionRate  每小时的情绪/身心增量（调用方乘以本次经过的小时）
 *  emotionOnce  一次性的增量（得病、病好）
 *  targets      旧数值的目标：疼痛、健康感、体温
 *  events       发生了什么（得病、病好、去洗手间）
 */
export function tickBody(body, ctx = {}) {
  const now = num(ctx.now, Date.now());
  const hours = Math.max(0, Math.min(24, (now - num(body.lastTickAt, now)) / HOUR));
  const events = [];
  const emotionOnce = {};
  const v = ctx.values || {};
  const vit = body.vitals;
  const rng = ctx.rng || Math.random;
  const asleep = !!ctx.asleep;
  const hour = num(ctx.hour, new Date(now).getHours());
  const prefs = ctx.prefs || {};

  // 醒来 / 入睡的转折
  if (body.wasAsleep && !asleep) {
    body.wokeAt = now;
    if ((body.prefs?.illness ?? (prefs.illness !== false)) && !body.ailments.some((a) => AILMENT_BY_ID[a.id]?.slot === 'illness')) {
      const chance = AILMENT_BY_ID.stiffneck.onWake * (body.organs.neck > 30 ? 3 : 1);
      if (rng() < chance) { const s = startAilment(body, 'stiffneck', { now, rng }); if (s.ok) events.push({ type: 'ailment-start', id: 'stiffneck', name: s.name, cause: s.ailment.cause }); }
    }
  }
  body.wasAsleep = asleep;

  // 吃了、喝了：从饥饿/口渴的下降里看出来，不用另外报事件
  const hunger = num(v['饥饿'], 35), thirst = num(v['口渴'], 30);
  if (body.lastHunger != null && body.lastHunger - hunger >= 8) vit.fullness = clamp(vit.fullness + (body.lastHunger - hunger) * 2.2);
  if (body.lastThirst != null && body.lastThirst - thirst >= 8 && prefs.bladder !== false) vit.bladder = clamp(vit.bladder + (body.lastThirst - thirst) * 0.6);
  body.lastHunger = hunger; body.lastThirst = thirst;

  if (hours > 0) {
    // 慢变量
    const nightOwl = !asleep && (hour >= 1 && hour < 6 || num(v['睡意'], 25) > 85);
    const insomnia = body.ailments.some((a) => a.id === 'insomnia');
    vit.sleepDebt = clamp(vit.sleepDebt + (asleep ? -0.5 * (insomnia ? 0.5 : 1) : nightOwl ? 0.6 : 0.12) * hours, 0, 12);
    vit.caffeine = clamp(vit.caffeine * Math.pow(0.87, hours));
    vit.alcohol = clamp(vit.alcohol - 12 * hours);
    vit.speech = clamp(vit.speech - 6 * hours);
    vit.walk = clamp(vit.walk - 5 * hours);
    vit.fullness = clamp(vit.fullness - 9 * hours);
    if (prefs.bladder === false) vit.bladder = 0;
    else {
      vit.bladder = clamp(vit.bladder + (asleep ? 1.5 : 5) * hours);
      if (vit.bladder >= 80 && !asleep) { vit.bladder = 5; events.push({ type: 'bladder' }); }
    }
    body.events.exercise = (body.events.exercise || []).filter((e) => now - e.at < 80 * HOUR).slice(-12);
    body.events.medsLog = (body.events.medsLog || []).filter((at) => now - at < 24 * HOUR);
    body.notes = (body.notes || []).filter((n) => num(n.until, 0) > now).slice(-6);

    // 体感冷热：天气（她大多在室内，所以打折）+ 穿着 + 保暖照顾 + 发烧打寒战 + 运动
    const month = num(ctx.month, new Date(now).getMonth() + 1);
    const monthly = [0, 5, 7, 11, 16, 21, 25, 29, 29, 25, 19, 13, 7][month] ?? 18;
    const feels = ctx.weather && Number.isFinite(Number(ctx.weather.feels ?? ctx.weather.temp)) ? Number(ctx.weather.feels ?? ctx.weather.temp) : monthly;
    const outfit = String(ctx.outfit || '');
    let thermalT = (feels - 22) * (asleep ? 0.3 : 0.9);
    if (thermalT < 0 && /羽绒|毛衣|大衣|外套|棉|卫衣|围巾|厚/.test(outfit)) thermalT += 10;
    if (thermalT < 0 && /短袖|裙|吊带|短裤|背心/.test(outfit)) thermalT -= 6;
    if (num(body.events.warmUntil, 0) > now) thermalT += 14;
    if (num(body.events.coolUntil, 0) > now) thermalT -= 14;
    const feverTarget = feverTargetOf(body, now);
    if (feverTarget > vit.bodyTemp + 0.3) thermalT -= 22; // 发烧往上走时会觉得冷
    const D0 = computeDrivers(body, { ...ctx, now });
    thermalT += D0.exNow * 0.15;
    vit.thermal = clamp(approach(vit.thermal, clamp(thermalT, -50, 50), 25, 25, hours), -50, 50);

    // 病程推进与病好
    const speed = 1 + (num(body.events.restUntil, 0) > now ? 0.5 : 0) + (num(body.events.medsUntil, 0) > now ? 0.25 : 0) + (asleep ? 0.2 : 0) - (vit.sleepDebt > 5 ? 0.3 : 0);
    for (const a of [...body.ailments]) {
      const before = ailmentStage(a).id;
      a.progressH = num(a.progressH, 0) + hours * Math.max(0.3, speed);
      if (ailmentProgress(a) >= 1) {
        endAilment(body, a, now);
        events.push({ type: 'ailment-end', id: a.id, name: AILMENT_BY_ID[a.id]?.name || a.id });
        emotionOnce['开心'] = (emotionOnce['开心'] || 0) + 4; emotionOnce['安心'] = (emotionOnce['安心'] || 0) + 3;
      } else if (before !== ailmentStage(a).id) events.push({ type: 'ailment-stage', id: a.id, stage: ailmentStage(a).id });
    }
    if (num(body.events.hangoverAt, 0) && now >= body.events.hangoverAt) {
      body.events.hangoverAt = 0;
      const s = startAilment(body, 'hangover', { now, rng });
      if (s.ok) events.push({ type: 'ailment-start', id: 'hangover', name: s.name, cause: s.ailment.cause });
    }
    rollAilments(body, D0, { ...ctx, now, asleep, hour }, hours, events);
    for (const e of events) if (e.type === 'ailment-start') { emotionOnce['难过'] = (emotionOnce['难过'] || 0) + 2; emotionOnce['焦虑'] = (emotionOnce['焦虑'] || 0) + 2; }

    // 器官不适：驱动因素 × 权重 + 病程叠加，向目标靠拢
    const D = computeDrivers(body, { ...ctx, now });
    const relief = num(body.events.medsUntil, 0) > now ? 0.65 : 1;
    const contrib = ailmentContributions(body, relief);
    for (const o of ORGANS) {
      let target = 0, best = 0, cause = '';
      for (const [d, w] of Object.entries(o.drivers)) { const c = (D[d] || 0) * w; target += c; if (c > best) { best = c; cause = DRIVERS[d]; } }
      for (const c of contrib[o.id] || []) { target += c.amount; if (c.amount > best) { best = c.amount; cause = c.name; } }
      if (o.id === 'bladder') { const b = prefs.bladder === false ? 0 : clamp((vit.bladder - 50) * 2); target = b; if (b > best) cause = '喝了水'; }
      target = clamp(target);
      body.organs[o.id] = round1(approach(num(body.organs[o.id], 0), target, 14, 8, hours));
      if (body.organs[o.id] >= LEVEL_AT[0] && cause) body.causes[o.id] = cause;
      else delete body.causes[o.id];
    }

    // 生命体征
    const feverNow = feverTargetOf(body, now);
    vit.bodyTemp = round1(clamp(approach(vit.bodyTemp, feverNow + D.exNow * 0.004 + (ctx.cycle?.phase === 'pms' ? 0.25 : 0) + vit.thermal * 0.004 - (asleep ? 0.15 : 0), 0.8, 0.5, hours), 35, 41.5));
    const hrT = 70 + num(v['紧张'], 12) * 0.22 + num(v['兴奋'], 35) * 0.15 - 5 + num(v['焦虑'], 15) * 0.12 + vit.caffeine * 0.15 + Math.max(0, vit.bodyTemp - 37) * 10 + D.exNow * 0.5 - (asleep ? 10 : 0) + body.organs.adrenal * 0.1;
    vit.heartRate = Math.round(clamp(approach(vit.heartRate, hrT, 60, 40, hours), 45, 170));
    vit.sys = Math.round(clamp(110 + (vit.heartRate - 70) * 0.35 + D.stress * 0.1, 85, 165));
    vit.dia = Math.round(clamp(72 + (vit.heartRate - 70) * 0.15 + D.stress * 0.05, 55, 105));
    vit.breathRate = Math.round(clamp(14 + (vit.heartRate - 70) * 0.1 + body.organs.lungs * 0.05 - (asleep ? 2 : 0), 10, 32));
    vit.spo2 = Math.round(clamp(98 - (body.organs.lungs > 50 ? 1 : 0) - (body.organs.bronchi > 50 ? 1 : 0), 94, 99));
    vit.bloodSugar = round1(clamp(5.0 + vit.fullness * 0.03 - Math.max(0, hunger - 60) * 0.045, 3.3, 8.5));
    const ailing = body.ailments.some((a) => AILMENT_BY_ID[a.id]?.slot === 'illness');
    const immT = 80 - vit.sleepDebt * 3 - Math.max(0, num(v['压力'], 20) - 50) * 0.3 - (ailing ? 8 : 0) + (body.recoveredAt && now - body.recoveredAt < 72 * HOUR ? 6 : 0) - (hunger > 85 ? 5 : 0);
    vit.immunity = round1(clamp(approach(vit.immunity, immT, 2, 2, hours), 20, 95));
    const endurancePenalty = body.ailments.reduce((s, a) => s + (AILMENT_BY_ID[a.id]?.endurance || 0) * ailmentIntensity(a), 0);
    vit.endurance = Math.round(clamp(approach(vit.endurance, 88 - vit.sleepDebt * 3 - D.doms * 0.25 - endurancePenalty - (hunger > 85 ? 10 : 0), 12, 12, hours)));
    vit.focus = Math.round(clamp(approach(vit.focus, 88 - vit.sleepDebt * 4 - body.organs.brain * 0.35 - Math.max(0, num(v['睡意'], 25) - 60) * 0.5 - (vit.bodyTemp > 37.5 ? 20 : 0) - D.lowSugar * 0.2, 20, 20, hours)));
  }
  body.lastTickAt = now;
  return { hours, emotionRate: emotionRateOf(body, ctx), emotionOnce, targets: derivedTargets(body, ctx), events };
}

function feverTargetOf(body, now = Date.now()) {
  let t = 36.6;
  for (const a of body.ailments) { const k = AILMENT_BY_ID[a.id]; if (k?.fever && a.fever) t += k.fever * ailmentIntensity(a) * (num(body.events.medsUntil, 0) > now ? 0.7 : 1); }
  return t;
}

function ailmentContributions(body, relief = 1) {
  const out = {};
  for (const a of body.ailments) {
    const kind = AILMENT_BY_ID[a.id];
    if (!kind) continue;
    const k = ailmentIntensity(a) * relief;
    for (const [id, peak] of Object.entries(kind.organs)) (out[id] ||= []).push({ amount: peak * k, name: kind.name });
  }
  return out;
}

// ── 对情绪与旧数值的影响 ──────────────────────────────────────────────
export function maxPain(body) { return ORGANS.reduce((m, o) => (o.pain ? Math.max(m, num(body.organs[o.id], 0)) : m), 0); }

export function healthScore(body) {
  const ds = ORGANS.map((o) => num(body.organs[o.id], 0)).sort((a, b) => b - a);
  const w = [0.35, 0.2, 0.12, 0.08, 0.06, 0.04];
  let bad = ds.slice(0, w.length).reduce((s, d, i) => s + d * w[i], 0);
  bad += Math.max(0, body.vitals.bodyTemp - 37) * 15 + body.vitals.sleepDebt * 1.5 + Math.max(0, 60 - body.vitals.immunity) * 0.3;
  return Math.round(clamp(95 - bad, 10, 98));
}

export function derivedTargets(body, ctx = {}) {
  return { 疼痛: Math.round(maxPain(body)), 健康感: healthScore(body), 体温: round1(body.vitals.bodyTemp) };
}

export function emotionRateOf(body) {
  const p = maxPain(body) / 100;
  const f = clamp((body.vitals.bodyTemp - 37) / 2, 0, 1);
  const c = clamp(-body.vitals.thermal * 2.2) / 100;
  const out = {};
  const add = (k, n) => { if (n) out[k] = (out[k] || 0) + n; };
  add('烦躁', 0.8 * p); add('心情稳定', -0.6 * p); add('舒适度', -1.2 * p - 0.8 * c);
  add('疲惫', 1.2 * f); add('依恋', 0.8 * f); add('精力', -1.5 * f);
  if (body.vitals.sleepDebt > 4) { add('心情稳定', -0.3); add('烦躁', 0.2); }
  const gut = Math.max(body.organs.stomach, body.organs.largeint, body.organs.mouth) / 100;
  add('食欲', -0.8 * gut);
  for (const k of Object.keys(out)) out[k] = Math.round(out[k] * 100) / 100;
  return out;
}

// ── 聊天里的事件 ──────────────────────────────────────────────────────
export function detectSharedEvents(text) {
  const t = String(text || '');
  if (!SHARED_MARK.test(t) || /不(?:要|想|去|喝|吃)|别(?:去|喝|吃)/.test(t)) return [];
  return SHARED_EVENTS.filter((e) => e.re.test(t)).map((e) => ({ id: e.id, load: e.load ? e.load(t) : undefined }));
}

export function applyBodyEvent(body, id, { now = Date.now(), load } = {}) {
  const vit = body.vitals;
  switch (id) {
    case 'exercise': body.events.exercise.push({ at: now, load: clamp(num(load, 50)) }); return true;
    case 'alcohol': vit.alcohol = clamp(vit.alcohol + 35); if (vit.alcohol >= 45 && !body.events.hangoverAt) body.events.hangoverAt = now + 6 * HOUR; return true;
    case 'spicy': body.events.spicyAt = now; return true;
    case 'oily': body.events.oilyAt = now; return true;
    case 'coldFood': body.events.coldFoodAt = now; return true;
    case 'caffeine': vit.caffeine = clamp(vit.caffeine + 30); return true;
    case 'walk': vit.walk = clamp(vit.walk + 40); return true;
    default: return false;
  }
}

// 她说的话会累嗓子：每条文字回复一点点，语音多一些。
export function noteSpeech(body, { texts = 0, voices = 0 } = {}) {
  body.vitals.speech = clamp(body.vitals.speech + texts * 2 + voices * 8);
}

// 她自己的模拟生活里正在做的事
export function applyActivity(body, key, { now = Date.now(), hours = 0 } = {}) {
  if (!key || hours <= 0) return;
  const relieve = (ids, n) => { for (const id of ids) body.organs[id] = clamp(body.organs[id] - n * hours); };
  if (key === 'footbath') { relieve(['feet', 'toes', 'calf', 'nerves'], 30); body.events.warmUntil = Math.max(num(body.events.warmUntil, 0), now + HOUR); }
  if (key === 'backache' || key === 'rest') relieve(['waist', 'lumbar', 'back', 'shoulders', 'neck'], 15);
}

// ── 照顾 ──────────────────────────────────────────────────────────────
function selfAction(text, index) {
  const before = text.slice(Math.max(0, index - 4), index);
  if (/不|别|没|不用|不要|不想|甭/.test(before.slice(-3))) return true;
  const i = before.lastIndexOf('我');
  return i >= 0 && !/[给帮陪带替喂]/.test(before.slice(i + 1, i + 2));
}

export function detectCare(text) {
  const t = String(text || '');
  const out = [];
  for (const act of CARE_ACTS) {
    const m = act.re.exec(t);
    if (!m || selfAction(t, m.index)) continue;
    out.push({ act: act.id, label: act.label, match: m[0] });
  }
  return out;
}

const MASSAGE_TARGETS = [
  [/肩/, ['shoulders', 'neck', 'cervical']], [/背/, ['back', 'thoracic', 'spinal']], [/腰/, ['waist', 'lumbar', 'kidneys']],
  [/腿/, ['thigh', 'calf', 'sciatic', 'veins']], [/脖子|颈/, ['neck', 'cervical']], [/太阳穴|头/, ['head', 'brain', 'arteries']],
  [/肚子/, ['abdomen', 'uterus', 'stomach']], [/脚/, ['feet', 'toes', 'ankle']], [/手/, ['hands', 'wrist', 'fingers']],
];

function topOrgans(body, n = 3, filter = () => true) {
  return ORGANS.filter((o) => !o.hidden && filter(o)).map((o) => ({ o, d: num(body.organs[o.id], 0) })).filter((x) => x.d >= LEVEL_AT[0]).sort((a, b) => b.d - a.d).slice(0, n);
}

function feeling(body, ids) {
  const parts = ids.map((id) => ({ o: ORGAN_BY_ID[id], d: num(body.organs[id], 0) })).filter((x) => x.o && x.d >= LEVEL_AT[0]).sort((a, b) => b.d - a.d);
  return parts.length ? parts[0] : null;
}

export function isUnwell(body) {
  return body.ailments.length > 0 || body.vitals.bodyTemp >= 37.3 || topOrgans(body, 1).some((x) => x.d >= 35);
}

export function applyCare(body, act, { now = Date.now(), text = '', rng = Math.random } = {}) {
  const lastAt = num(body.events.lastCare?.[act], 0);
  if (lastAt && now - lastAt < 2 * MIN) return { act, ok: false, duplicate: true };
  body.events.lastCare[act] = now;
  const sick = isUnwell(body);
  const res = { act, ok: true, note: '', emotion: {}, values: {} };
  const relieve = (ids, n) => { for (const id of ids) if (body.organs[id] != null) body.organs[id] = round1(clamp(body.organs[id] - n)); };
  const ail = body.ailments.find((a) => AILMENT_BY_ID[a.id]?.slot === 'illness') || body.ailments[0];
  const ailName = ail ? AILMENT_BY_ID[ail.id]?.name : '';
  const t = String(text || '');
  switch (act) {
    case 'temp': {
      const reading = round1(body.vitals.bodyTemp + (rng() - 0.5) * 0.2);
      const tag = reading >= 38.5 ? '高烧' : reading >= 37.5 ? '发烧' : reading >= 37.2 ? '低烧' : '正常';
      res.reading = reading;
      res.note = `主人刚给你量了体温：${reading.toFixed(1)}℃（${tag}）。照实说出这个读数，不要改。`;
      res.emotion = { 安心: 1 };
      break;
    }
    case 'medicine': {
      const taken = (body.events.medsLog || []).filter((at) => now - at < 24 * HOUR);
      const lastMed = taken.length ? Math.max(...taken) : 0;
      if (!sick) { res.ok = false; res.note = '主人让你吃药，但你现在没哪儿不舒服，用不着吃药——可以笑着说不用。'; break; }
      if (lastMed && now - lastMed < 3 * HOUR) { res.ok = false; res.note = `你 ${Math.round((now - lastMed) / MIN)} 分钟前刚吃过药，不能再吃——照实告诉主人刚吃过。`; break; }
      if (taken.length >= 3) { res.ok = false; res.note = '今天已经吃了 3 次药，不能再吃了——告诉主人今天吃够了，多休息就好。'; break; }
      body.events.medsLog.push(now);
      body.events.medsUntil = now + 5 * HOUR;
      if (/退烧|布洛芬/.test(t)) body.vitals.bodyTemp = round1(Math.max(36.6, body.vitals.bodyTemp - 0.5));
      if (/胃/.test(t)) relieve(['stomach', 'abdomen', 'esophagus'], 25);
      if (/止痛|布洛芬/.test(t)) relieve(['brain', 'head', 'uterus', 'abdomen', 'arteries'], 20);
      if (/润喉|止咳|板蓝根|感冒/.test(t)) relieve(['pharynx', 'trachea', 'vocalcords', 'nose'], 15);
      if (/过敏/.test(t)) relieve(['nose', 'skin', 'eyes'], 20);
      for (const x of topOrgans(body, 3)) relieve([x.o.id], 10);
      res.note = `主人刚让你吃了药（今天第 ${taken.length + 1} 次）${ailName ? `，治${ailName}` : ''}。药效要过一会儿才上来，现在只是稍微好一点。`;
      break;
    }
    case 'water':
      res.values = { 口渴: -15 };
      relieve(['pharynx', 'salivary', 'kidneys', 'vocalcords'], 10);
      body.vitals.bladder = clamp(body.vitals.bladder + 10);
      res.note = '主人让你多喝水，你喝了一杯温水，嗓子和嘴巴润了一点。';
      break;
    case 'rest':
      body.events.restUntil = now + 4 * HOUR;
      res.note = sick ? `主人让你好好休息，你决定去躺一会儿${ailName ? `，好让${ailName}快点好` : ''}。` : '主人让你早点休息。';
      break;
    case 'massage': {
      const ids = (MASSAGE_TARGETS.find(([re]) => re.test(t)) || [null, ['shoulders', 'neck', 'cervical']])[1];
      const f = feeling(body, ids);
      relieve(ids, 25);
      res.note = f ? `主人在给你揉${f.o.name}——原来${f.o.words[levelOf(f.d)]}（${body.causes[f.o.id] || '累的'}），被揉了松快很多。` : `主人在给你揉${ORGAN_BY_ID[ids[0]].name}，本来不怎么酸，只是很舒服。`;
      break;
    }
    case 'coldpack':
      relieve(['ankle', 'knee', 'joints', 'calf'], 20);
      for (const a of body.ailments) if (['sprain', 'bruise'].includes(a.id)) a.progressH += 4;
      if (body.vitals.bodyTemp > 37.3) body.vitals.bodyTemp = round1(body.vitals.bodyTemp - 0.2);
      res.note = '主人帮你冰敷了一下，肿痛的地方凉凉的，好受一些。';
      break;
    case 'hotpack':
      relieve(['uterus', 'abdomen', 'waist', 'lumbar', 'neck', 'shoulders', 'back'], 18);
      body.events.warmUntil = Math.max(num(body.events.warmUntil, 0), now + 2 * HOUR);
      res.note = '主人给你热敷，暖暖的贴着，酸痛松了不少。';
      break;
    case 'ointment':
      relieve(['skin', 'fingers', 'feet', 'toes', 'knee'], 20);
      for (const a of body.ailments) if (AILMENT_BY_ID[a.id]?.slot === 'injury') a.progressH += 6;
      res.note = '主人帮你上了药（或贴了创可贴），伤口那里没那么疼了。';
      break;
    case 'warm':
      body.events.warmUntil = Math.max(num(body.events.warmUntil, 0), now + 4 * HOUR);
      relieve(['hands', 'fingers', 'feet', 'toes', 'nerves'], 12);
      res.note = body.vitals.thermal < -10 ? '主人让你穿暖点，你加了衣服，慢慢暖和起来。' : '主人让你穿暖点，你其实不冷，但还是听话。';
      break;
    case 'cool':
      body.events.coolUntil = Math.max(num(body.events.coolUntil, 0), now + 3 * HOUR);
      relieve(['sweat', 'face'], 15);
      res.note = body.vitals.thermal > 10 ? '主人帮你开了空调/风扇，凉快下来了。' : '主人开了空调，你现在不热，反而有点凉。';
      break;
    case 'food':
      relieve(['stomach', 'abdomen', 'smallint'], 15);
      res.values = { 饥饿: -15 };
      body.vitals.fullness = clamp(body.vitals.fullness + 25);
      if (/红糖|姜/.test(t)) { relieve(['uterus'], 15); body.events.warmUntil = Math.max(num(body.events.warmUntil, 0), now + 2 * HOUR); }
      if (/梨|蜂蜜/.test(t)) relieve(['pharynx', 'vocalcords'], 12);
      res.note = '主人给你弄了点暖胃的吃的，热乎乎的，胃舒服多了。';
      break;
    case 'doctor':
      if (ail && !ail.doctor) {
        ail.doctor = true; ail.durationH = round1(ail.durationH * 0.65);
        body.events.medsUntil = now + 5 * HOUR;
        res.note = `主人陪你去看了医生：说是${ailName}，开了药，按时吃、好好休息几天就会好。`;
      } else if (ail) { res.ok = false; res.note = `这次${ailName}已经看过医生了，医生说按时吃药休息就行。`; }
      else { res.ok = false; res.note = '主人要带你看医生，可你没什么不舒服——检查了一下，一切正常。'; }
      break;
    case 'warmhands': {
      const ids = /脚/.test(t) ? ['feet', 'toes'] : ['hands', 'fingers'];
      const f = feeling(body, ids);
      relieve(ids, 20);
      body.events.warmUntil = Math.max(num(body.events.warmUntil, 0), now + HOUR);
      res.note = f ? `主人在给你暖${f.o.name}——原来${f.o.words[levelOf(f.d)]}，被捂着慢慢暖了。` : `主人握着你的${ORGAN_BY_ID[ids[0]].name}，暖暖的。`;
      break;
    }
    case 'comfort': {
      const top = topOrgans(body, 1)[0];
      if (top) relieve([top.o.id], 4);
      res.note = sick ? '主人在心疼你、哄你，身上还是难受，但心里好受了很多。' : '';
      break;
    }
    default: return { act, ok: false };
  }
  if (res.ok && act !== 'temp') res.emotion = { 安心: 3, 幸福: 2, 依恋: 2 };
  if (res.ok && sick) for (const k of Object.keys(res.emotion)) res.emotion[k] = Math.round(res.emotion[k] * 1.6 * 10) / 10;
  if (res.note) body.notes = [...(body.notes || []), { text: res.note, at: now, until: now + 40 * MIN }].slice(-6);
  return res;
}

// 首页点到角色图某个部位：给出那里此刻的感觉，揉肩、牵手这类顺手缓解一点。
export function touchSense(body, label, { now = Date.now() } = {}) {
  const ids = TOUCH_LINKS[String(label || '')];
  if (!ids) return null;
  const f = feeling(body, ids);
  const injured = body.ailments.find((a) => Object.keys(AILMENT_BY_ID[a.id]?.organs || {}).some((id) => ids.includes(id)));
  let note = '';
  if (injured && AILMENT_BY_ID[injured.id].slot === 'injury') note = `被碰到的${label}：${AILMENT_BY_ID[injured.id].name}还没好，碰到会疼，可以缩一下、让主人轻点。`;
  else if (f) {
    const soothing = ['shoulders', 'neck', 'waist', 'head', 'hands', 'feet'].includes(f.o.id);
    note = `被碰到的${label}：此刻${f.o.words[levelOf(f.d)]}（${body.causes[f.o.id] || '累的'}）${soothing ? '，被轻轻碰着反而舒服' : '，有点敏感'}。`;
    if (soothing) for (const id of ids) body.organs[id] = round1(clamp(body.organs[id] - 6));
  }
  if (!note) return null;
  body.notes = [...(body.notes || []), { text: note, at: now, until: now + 10 * MIN }].slice(-6);
  return { note, ids };
}

// ── 症状与提示词 ──────────────────────────────────────────────────────
export function levelOf(d) { return d >= LEVEL_AT[2] ? 2 : d >= LEVEL_AT[1] ? 1 : 0; }

export function symptoms(body, { includeHidden = false, exclude = [], prefs = {} } = {}) {
  return ORGANS
    .filter((o) => (includeHidden || !o.hidden) && !exclude.includes(o.id) && !(BLADDER_IDS.includes(o.id) && prefs.bladder === false))
    .map((o) => ({ id: o.id, name: o.name, system: o.system, d: num(body.organs[o.id], 0) }))
    .filter((x) => x.d >= LEVEL_AT[0])
    .sort((a, b) => b.d - a.d)
    .map((x) => { const o = ORGAN_BY_ID[x.id]; return { ...x, level: levelOf(x.d), word: o.words[levelOf(x.d)], hint: o.hint, cause: body.causes[x.id] || '' }; });
}

function distinctTop(list, n) {
  const seen = new Set(); const out = [];
  for (const s of list) { if (seen.has(s.word)) continue; seen.add(s.word); out.push(s); if (out.length >= n) break; }
  return out;
}

export function ailmentSummary(body, now = Date.now()) {
  return body.ailments.map((a) => {
    const k = AILMENT_BY_ID[a.id]; const st = ailmentStage(a);
    return { id: a.id, name: k.name, slot: k.slot, stage: st.id, stageName: st.name, day: Math.floor((now - a.startedAt) / (24 * HOUR)) + 1, intensity: Math.round(ailmentIntensity(a) * 100) / 100, cause: a.cause || k.cause, doctor: !!a.doctor, fever: !!a.fever, remainingH: Math.max(0, Math.round(a.durationH - a.progressH)), progress: Math.round(ailmentProgress(a) * 100) / 100 };
  });
}

function vitalLine(body) {
  const v = body.vitals; const bits = [];
  if (v.bodyTemp >= 37.2) bits.push(`体温 ${v.bodyTemp.toFixed(1)}℃`);
  if (v.heartRate >= 95) bits.push(`心率 ${v.heartRate}`);
  if (v.sleepDebt >= 4) bits.push(`缺觉约 ${Math.round(v.sleepDebt)} 小时`);
  if (v.endurance <= 45) bits.push('浑身没力气');
  if (v.thermal <= -25) bits.push('觉得冷'); else if (v.thermal >= 25) bits.push('觉得热');
  return bits.join(' · ');
}

/** 注入系统提示的一段。私聊给细节；群里只在有病时提一句（可关）。 */
export function bodyPromptSection(body, { now = Date.now(), kind = 'private', groupMention = true, cycleActive = false, prefs = {} } = {}) {
  const ails = ailmentSummary(body, now);
  const exclude = cycleActive ? ['uterus', 'ovaries', 'abdomen'] : [];
  const list = distinctTop(symptoms(body, { exclude, prefs }), 3);
  if (kind === 'group') {
    if (!groupMention || !ails.length) return '';
    return `【身体｜模拟】${ails.map((a) => `${a.name}第 ${a.day} 天`).join('、')}${list[0] ? `，${list[0].word}` : ''}。群里最多顺口一提，不细说。`;
  }
  const notes = (body.notes || []).filter((n) => num(n.until, 0) > now).map((n) => n.text);
  const vit = vitalLine(body);
  if (!ails.length && !list.length && !notes.length && !vit) return '【此刻的身体｜模拟】整体舒服，没哪儿不适（不用主动提身体）。';
  const lines = ['【此刻的身体｜模拟状态，不是真实病情】'];
  const head = [vit, ...ails.map((a) => `${a.name}第 ${a.day} 天（${a.stageName}${a.doctor ? '，已看过医生' : ''}）`)].filter(Boolean);
  if (head.length) lines.push(head.join(' · '));
  if (list.length) {
    lines.push('最明显的感觉：');
    for (const s of list) {
      const recentMention = num(body.mentioned?.[s.id], 0) > now - 20 * MIN;
      lines.push(`- ${s.name}：${s.word}${s.cause ? `（${s.cause}）` : ''}${s.hint ? ` → ${s.hint}` : ''}${recentMention ? '（刚说过，这几轮别再主动提）' : ''}`);
    }
  }
  if (notes.length) { lines.push('刚刚：'); for (const n of notes) lines.push(`- ${n}`); }
  lines.push('规则：身体只影响语气、精力和回复长短，不改变事实和答案；不报数值（主人量体温时除外），不要每轮都提；被问到再细说；这是你自己的模拟身体，不给主人任何医疗建议。');
  return lines.join('\n');
}

// 她发出去的话里提到了哪个不适，记一下，提示词里提醒别反复说。
export function noteMentions(body, text, now = Date.now()) {
  const t = String(text || '');
  if (!t) return [];
  const hit = [];
  for (const s of symptoms(body)) {
    const o = ORGAN_BY_ID[s.id];
    if (t.includes(o.name) || o.words.some((w) => w.length >= 2 && t.includes(w.replace(/^有点|得.*$/g, '').slice(0, 4)))) { body.mentioned[s.id] = now; hit.push(s.id); }
  }
  return hit;
}

// ── 看板 / 身体卡用的完整视图 ─────────────────────────────────────────
export function bodyView(body, { now = Date.now(), prefs = {}, cycle = null } = {}) {
  const v = body.vitals;
  const organView = (o) => {
    const d = Math.round(num(body.organs[o.id], 0));
    const lv = d >= LEVEL_AT[0] ? levelOf(d) : -1;
    return { id: o.id, name: o.name, d, level: lv, status: lv < 0 ? '正常' : ['有点不适', '明显不适', '很难受'][lv], word: lv < 0 ? '' : o.words[lv], cause: body.causes[o.id] || '', xy: o.xy, hidden: o.hidden, pain: o.pain };
  };
  const systems = SYSTEMS.map((s) => {
    const organs = ORGANS.filter((o) => o.system === s.id && !(BLADDER_IDS.includes(o.id) && prefs.bladder === false)).map(organView);
    const worst = organs.reduce((m, o) => Math.max(m, o.d), 0);
    return { id: s.id, name: s.name, worst, condition: Math.round(clamp(100 - worst)), organs };
  });
  return {
    at: now,
    health: healthScore(body), pain: Math.round(maxPain(body)),
    vitals: {
      bodyTemp: round1(v.bodyTemp), heartRate: v.heartRate, bloodPressure: `${v.sys}/${v.dia}`, breathRate: v.breathRate, spo2: v.spo2,
      bloodSugar: round1(v.bloodSugar), hydration: Math.round(100 - clamp((num(body.lastThirst, 30)))), immunity: Math.round(v.immunity),
      sleepDebt: round1(v.sleepDebt), focus: v.focus, endurance: v.endurance, thermal: Math.round(v.thermal),
      bladder: prefs.bladder === false ? null : Math.round(v.bladder), fullness: Math.round(v.fullness), caffeine: Math.round(v.caffeine), alcohol: Math.round(v.alcohol),
    },
    systems,
    symptoms: distinctTop(symptoms(body, { prefs }), 8),
    ailments: ailmentSummary(body, now),
    history: (body.history || []).slice(-8).reverse(),
    notes: (body.notes || []).filter((n) => num(n.until, 0) > now).map((n) => ({ text: n.text, at: n.at })),
    cycle: cycle && cycle.phase && cycle.phase !== 'unset' ? { phase: cycle.phase, label: cycle.label || '' } : null,
    organCount: ORGANS.filter((o) => o.system !== 'parts').length, partCount: ORGANS.filter((o) => o.system === 'parts').length,
  };
}

export function bodyStatusText(body, opts = {}) {
  const view = bodyView(body, opts);
  const v = view.vitals;
  const lines = [`【身体状态｜模拟】健康感 ${view.health}/100 · 疼痛 ${view.pain}/100`];
  lines.push(`体温 ${v.bodyTemp}℃ · 心率 ${v.heartRate} 次/分 · 血压 ${v.bloodPressure} · 呼吸 ${v.breathRate} 次/分 · 血氧 ${v.spo2}% · 血糖 ${v.bloodSugar} mmol/L`);
  lines.push(`抵抗力 ${v.immunity} · 耐力 ${v.endurance} · 专注力 ${v.focus} · 缺觉 ${v.sleepDebt} 小时 · 冷热感 ${v.thermal > 0 ? '+' : ''}${v.thermal}`);
  if (view.ailments.length) lines.push('正在生的病/受的伤：' + view.ailments.map((a) => `${a.name}（第 ${a.day} 天，${a.stageName}，${a.cause}）`).join('；'));
  else lines.push('目前没有生病或受伤。');
  if (view.symptoms.length) lines.push('不适：' + view.symptoms.map((s) => `${s.name}·${s.word}${s.cause ? `（${s.cause}）` : ''}`).join('；'));
  else lines.push('全身没有明显不适。');
  if (view.history.length) lines.push('最近：' + view.history.slice(0, 4).map((h) => h.name).join('、'));
  return lines.join('\n');
}

export function resetBody(body, now = Date.now()) {
  const fresh = createBody(now);
  fresh.prefs = { ...(body?.prefs || {}) };
  fresh.history = Array.isArray(body?.history) ? body.history : [];
  return fresh;
}
