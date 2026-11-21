import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createBody, normalizeBody, tickBody, startAilment, ailmentStage, ailmentIntensity, applyCare, detectCare,
  detectSharedEvents, applyBodyEvent, touchSense, symptoms, bodyPromptSection, bodyView, bodyStatusText,
  noteMentions, noteSpeech, derivedTargets, ORGANS, AILMENTS,
} from './body-systems.mjs';
import { TOUCH_LINKS, SYSTEMS } from './body-catalog.mjs';

const H = 3600000;
const T0 = Date.UTC(2026, 10, 21, 2, 0, 0); // 上海 10:00
const calm = { 口渴: 30, 饥饿: 35, 压力: 20, 焦虑: 15, 紧张: 12, 兴奋: 35, 难过: 10, 睡意: 25 };
const never = () => 0.999999; // 永远不触发随机生病
const ctx = (now, extra = {}) => ({ now, hour: 10, month: 11, values: calm, asleep: false, rng: never, prefs: { frequency: 'normal' }, ...extra });

test('目录：器官和身体部位齐全，没有性器官，坐标在画布里', () => {
  assert.ok(ORGANS.filter((o) => o.system !== 'parts').length >= 55);
  assert.ok(ORGANS.filter((o) => o.system === 'parts').length >= 18);
  const ids = new Set(ORGANS.map((o) => o.id));
  assert.equal(ids.size, ORGANS.length, 'id 不重复');
  for (const o of ORGANS) {
    assert.ok(SYSTEMS.some((s) => s.id === o.system), o.id);
    assert.equal(o.words.length, 3, o.id);
    for (const [x, y] of o.xy) assert.ok(x >= 0 && x <= 240 && y >= 0 && y <= 560, o.id);
  }
  for (const a of AILMENTS) for (const id of Object.keys(a.organs)) assert.ok(ids.has(id), `${a.id} → ${id}`);
  for (const list of Object.values(TOUCH_LINKS)) for (const id of list) assert.ok(ids.has(id), id);
  const names = ORGANS.map((o) => o.name).join('');
  assert.doesNotMatch(names, /阴|生殖器|睾|阴道|阴茎|乳房|乳头/);
  for (const k of ['腿间', '胸口', '嘴唇']) assert.equal(TOUCH_LINKS[k], undefined, `${k} 不联动`);
});

test('乳腺、尿道、肛门：只在看板显示，不进提示词、不联动触摸；关掉膀胱时尿道也不显示', () => {
  const sensitive = ['mammary', 'urethra', 'anus'];
  for (const id of sensitive) {
    assert.equal(ORGANS.find((o) => o.id === id)?.hidden, true, id);
    for (const list of Object.values(TOUCH_LINKS)) assert.ok(!list.includes(id), id);
  }
  const body = createBody({ now: T0 });
  for (const id of sensitive) body.organs[id] = 80;
  startAilment(body, 'uti', { now: T0 - 10 * H });
  const prompt = bodyPromptSection(body, { now: T0, kind: 'private' });
  assert.doesNotMatch(prompt, /乳腺|尿道|肛门/);
  assert.ok(!symptoms(body).some((s) => sensitive.includes(s.id)));
  const ids = bodyView(body, { now: T0 }).systems.flatMap((s) => s.organs.map((o) => o.id));
  for (const id of sensitive) assert.ok(ids.includes(id), `看板有 ${id}`);
  const off = bodyView(body, { now: T0, prefs: { bladder: false } }).systems.flatMap((s) => s.organs.map((o) => o.id));
  assert.ok(!off.includes('urethra') && !off.includes('bladder'));
  for (const label of ['胸口', '腿间']) assert.equal(touchSense(body, label, { now: T0 }), null, label);
});

test('平静状态下全身舒服，提示词只给一句', () => {
  const b = createBody(T0);
  tickBody(b, ctx(T0 + 0.5 * H));
  assert.deepEqual(symptoms(b), []);
  assert.match(bodyPromptSection(b, { now: T0 + 0.5 * H }), /整体舒服/);
  const t = derivedTargets(b);
  assert.ok(t.健康感 >= 85 && t.疼痛 < 22 && Math.abs(t.体温 - 36.6) < 0.3);
});

test('缺水饿肚子久坐：头疼、胃、肩颈跟着来，并说得出原因', () => {
  const b = createBody(T0); b.wokeAt = T0 - 9 * H;
  const v = { ...calm, 口渴: 90, 饥饿: 95 };
  for (let i = 1; i <= 6; i++) tickBody(b, ctx(T0 + i * H, { values: v }));
  const s = Object.fromEntries(symptoms(b).map((x) => [x.id, x]));
  assert.ok(s.stomach && s.stomach.d >= 45, '胃疼');
  assert.equal(s.stomach.cause, '饿太久');
  assert.ok(s.brain, '头疼');
  assert.ok(s.shoulders && s.shoulders.cause === '久坐不动');
  assert.ok(derivedTargets(b).疼痛 >= 45);
});

test('天冷穿得少：手脚冰凉；睡觉时不久坐', () => {
  const b = createBody(T0);
  const c = ctx(T0 + 2 * H, { weather: { feels: -2, humidity: 70, kind: '阴' }, outfit: '短袖' });
  tickBody(b, c); tickBody(b, { ...c, now: T0 + 4 * H });
  assert.ok(b.vitals.thermal <= -20);
  assert.ok(b.organs.hands >= 22 && b.organs.feet >= 22);
  const asleep = createBody(T0); asleep.wokeAt = T0 - 12 * H;
  tickBody(asleep, ctx(T0 + 3 * H, { asleep: true }));
  assert.equal(asleep.organs.shoulders, 0);
});

test('病程四段：刚开始→最难受→在恢复→好了，并留下记录', () => {
  const b = createBody(T0);
  const r = startAilment(b, 'cold', { now: T0, rng: () => 0 });
  assert.ok(r.ok);
  assert.equal(startAilment(b, 'gastro', { now: T0 }).ok, false, '同时只生一种病');
  assert.ok(startAilment(b, 'sprain', { now: T0, rng: () => 0.5 }).ok, '病和伤可以同时');
  const a = b.ailments[0];
  assert.equal(ailmentStage(a).id, 'onset');
  const stages = new Set();
  let now = T0;
  while (b.ailments.some((x) => x.id === 'cold') && now < T0 + 10 * 24 * H) {
    now += 2 * H; const res = tickBody(b, ctx(now));
    const cold = b.ailments.find((x) => x.id === 'cold');
    if (cold) stages.add(ailmentStage(cold).id);
    if (res.events.some((e) => e.type === 'ailment-end' && e.id === 'cold')) break;
  }
  assert.deepEqual([...stages].slice(0, 3), ['onset', 'peak', 'recovery']);
  assert.ok(b.history.some((h) => h.id === 'cold'));
  assert.ok(now - T0 <= 121 * H, '感冒不超过 5 天');
});

test('感冒最重时：鼻塞嗓子疼进提示词，带原因和表达提示；发烧会升体温', () => {
  const b = createBody(T0);
  startAilment(b, 'cold', { now: T0, rng: () => 0 }); // rng=0 → 一定带发烧、病程取最短
  for (let i = 1; i <= 24; i++) tickBody(b, ctx(T0 + i * H));
  const p = bodyPromptSection(b, { now: T0 + 24 * H });
  assert.match(p, /感冒第 2 天/);
  assert.match(p, /鼻塞|鼻子/);
  assert.match(p, /→/);
  assert.ok(b.vitals.bodyTemp >= 37.4, `体温 ${b.vitals.bodyTemp}`);
  assert.match(bodyPromptSection(b, { now: T0 + 24 * H, kind: 'group' }), /感冒/);
  assert.equal(bodyPromptSection(b, { now: T0 + 24 * H, kind: 'group', groupMention: false }), '');
});

test('照顾：识别主人对她说的话，不把主人自己的事当照顾', () => {
  assert.deepEqual(detectCare('快去吃药，多喝热水').map((x) => x.act).sort(), ['medicine', 'water']);
  assert.deepEqual(detectCare('我吃药了'), []);
  assert.deepEqual(detectCare('不用吃药'), []);
  assert.deepEqual(detectCare('我给你煮粥').map((x) => x.act), ['food']);
  assert.deepEqual(detectCare('帮你揉揉肩').map((x) => x.act), ['massage']);
  assert.deepEqual(detectCare('量一下体温').map((x) => x.act), ['temp']);
  assert.deepEqual(detectCare('今天天气不错'), []);
});

test('吃药：没病不吃，一次缓解，3 小时内不重复，一天最多 3 次', () => {
  const b = createBody(T0);
  assert.equal(applyCare(b, 'medicine', { now: T0, text: '吃药' }).ok, false);
  startAilment(b, 'migraine', { now: T0, rng: () => 0 });
  for (let i = 1; i <= 3; i++) tickBody(b, ctx(T0 + i * H));
  const before = b.organs.brain;
  const r = applyCare(b, 'medicine', { now: T0 + 3 * H, text: '吃片止痛药' });
  assert.ok(r.ok); assert.ok(b.organs.brain < before);
  assert.ok(r.emotion.安心 > 3, '生病时被照顾更安心');
  assert.equal(applyCare(b, 'medicine', { now: T0 + 4 * H, text: '再吃点药' }).ok, false);
  b.events.lastCare = {};
  assert.ok(applyCare(b, 'medicine', { now: T0 + 7 * H, text: '吃药' }).ok);
  b.events.lastCare = {};
  assert.ok(applyCare(b, 'medicine', { now: T0 + 11 * H, text: '吃药' }).ok);
  b.events.lastCare = {};
  const fourth = applyCare(b, 'medicine', { now: T0 + 15 * H, text: '吃药' });
  assert.equal(fourth.ok, false); assert.match(fourth.note, /3 次/);
  assert.equal(applyCare(b, 'water', { now: T0 + 15 * H }).ok, true);
  assert.equal(applyCare(b, 'water', { now: T0 + 15 * H + 1000 }).duplicate, true, '同一句话重复投递不重复结算');
});

test('量体温给出读数；看医生缩短病程；按摩点名部位', () => {
  const b = createBody(T0);
  startAilment(b, 'fever', { now: T0, rng: () => 0.5 });
  for (let i = 1; i <= 10; i++) tickBody(b, ctx(T0 + i * H));
  const r = applyCare(b, 'temp', { now: T0 + 10 * H, rng: () => 0.5 });
  assert.ok(r.reading >= 37.5); assert.match(r.note, /℃/);
  const dur = b.ailments[0].durationH;
  assert.ok(applyCare(b, 'doctor', { now: T0 + 10 * H }).ok);
  assert.ok(b.ailments[0].durationH < dur);
  assert.equal(applyCare(b, 'doctor', { now: T0 + 11 * H }).ok, false, '一次病只看一次');
  const m = createBody(T0); m.organs.waist = 60;
  const res = applyCare(m, 'massage', { now: T0, text: '帮你揉揉腰' });
  assert.ok(m.organs.waist < 60); assert.match(res.note, /腰/);
});

test('一起做的事：运动后第二天腿最酸，喝酒第二天宿醉', () => {
  assert.deepEqual(detectSharedEvents('我们一起去跑步吧').map((e) => e.id), ['exercise']);
  assert.deepEqual(detectSharedEvents('我去跑步了'), []);
  assert.deepEqual(detectSharedEvents('不想和你一起喝酒'), []);
  const b = createBody(T0);
  applyBodyEvent(b, 'exercise', { now: T0, load: 72 });
  let at6 = 0, at30 = 0;
  for (let i = 1; i <= 30; i++) { tickBody(b, ctx(T0 + i * H, { asleep: i > 12 && i < 20 })); if (i === 6) at6 = b.organs.thigh; }
  at30 = b.organs.thigh;
  assert.ok(at30 > at6, `第二天更酸 ${at6} → ${at30}`);
  const d = createBody(T0);
  applyBodyEvent(d, 'alcohol', { now: T0 }); applyBodyEvent(d, 'alcohol', { now: T0 });
  tickBody(d, ctx(T0 + 7 * H));
  assert.ok(d.ailments.some((a) => a.id === 'hangover'));
});

test('触摸：酸的肩膀被碰到会舒服，崴了的脚踝会疼，私密部位不联动', () => {
  const b = createBody(T0); b.organs.shoulders = 50; b.causes.shoulders = '久坐不动';
  const t = touchSense(b, '左肩', { now: T0 });
  assert.match(t.note, /肩膀/); assert.ok(b.organs.shoulders < 50);
  startAilment(b, 'sprain', { now: T0, rng: () => 0 });
  assert.match(touchSense(b, '右脚', { now: T0 }).note, /崴脚/);
  assert.equal(touchSense(b, '腿间', { now: T0 }), null);
  assert.equal(touchSense(createBody(T0), '左手', { now: T0 }), null, '没什么感觉时不加戏');
});

test('随机生病：抵抗力低更容易，关掉就不生；频率可调', () => {
  let seed = 7; const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const sick = (immunity, prefs, bodyPref = null) => {
    let n = 0;
    for (let k = 0; k < 40; k++) {
      const b = createBody(T0); b.vitals.immunity = immunity; b.prefs.illness = bodyPref;
      for (let i = 1; i <= 14 * 24; i += 6) { const r = tickBody(b, { ...ctx(T0 + i * H), rng, prefs }); n += r.events.filter((e) => e.type === 'ailment-start').length; b.vitals.immunity = immunity; }
    }
    return n;
  };
  const healthy = sick(85, { frequency: 'normal' });
  const weak = sick(35, { frequency: 'normal' });
  assert.ok(weak > healthy, `${weak} > ${healthy}`);
  assert.equal(sick(35, { illness: false }), 0);
  assert.equal(sick(35, { frequency: 'normal' }, false), 0, '主人在私聊里关掉也生效');
  assert.ok(sick(60, { frequency: 'high' }) > sick(60, { frequency: 'low' }));
});

test('嗓子会被说哑；提过的症状会标记，别反复说', () => {
  const b = createBody(T0);
  noteSpeech(b, { texts: 5, voices: 10 });
  for (let i = 1; i <= 3; i++) tickBody(b, ctx(T0 + i * H));
  assert.ok(b.organs.vocalcords >= 22, `声带 ${b.organs.vocalcords}`);
  noteMentions(b, '嗓子哑了，少说两句', T0 + 3 * H);
  assert.ok(b.mentioned.vocalcords || b.mentioned.pharynx);
  assert.match(bodyPromptSection(b, { now: T0 + 3 * H + 60000 }), /刚说过/);
});

test('存档兼容：旧存档没有 body、坏字段、多余器官都能修好；不出现 stamina 字段', () => {
  const b = normalizeBody(null, T0);
  assert.equal(Object.keys(b.organs).length, ORGANS.length);
  const broken = normalizeBody({ organs: { brain: 'x', ghost: 5 }, vitals: { heartRate: null }, ailments: [{ id: 'nope' }, { id: 'cold', durationH: 80, progressH: 3, startedAt: T0 }] }, T0);
  assert.equal(broken.organs.brain, 0); assert.equal(broken.organs.ghost, undefined);
  assert.equal(broken.vitals.heartRate, 70); assert.equal(broken.ailments.length, 1);
  assert.doesNotMatch(JSON.stringify(createBody(T0)), /stamina|体力/i);
  assert.doesNotThrow(() => JSON.parse(JSON.stringify(b)));
});

test('看板视图和文字状态：系统分组、体征齐全、膀胱可关', () => {
  const b = createBody(T0); startAilment(b, 'gastro', { now: T0, rng: () => 0.2 });
  for (let i = 1; i <= 8; i++) tickBody(b, ctx(T0 + i * H));
  const view = bodyView(b, { now: T0 + 8 * H, prefs: { bladder: false } });
  assert.equal(view.systems.length, SYSTEMS.length);
  assert.ok(view.systems.every((s) => s.organs.every((o) => o.id !== 'bladder')));
  assert.equal(view.vitals.bladder, null);
  for (const k of ['bodyTemp', 'heartRate', 'bloodPressure', 'breathRate', 'spo2', 'bloodSugar', 'immunity', 'sleepDebt']) assert.ok(view.vitals[k] != null, k);
  assert.equal(view.ailments[0].name, '吃坏肚子');
  assert.match(bodyStatusText(b, { now: T0 + 8 * H }), /吃坏肚子/);
});
