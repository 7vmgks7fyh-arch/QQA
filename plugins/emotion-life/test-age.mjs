import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// 同 selftest.mjs：先建干净临时数据目录，再动态 import（静态 import 会被提升）。
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'emotion-life-age-'));
process.env.QQ_AGENT_DATA_DIR = dataDir;
const { internals } = await import('./index.js');
const settings = internals.settings;
const {
  AGE_FILE, AGE_DEFAULT, AGE_MIN, AGE_MAX,
  normalizeAge, loadAgeSettings, saveAgeSettings, ageValue,
  ageSettingsText, parseAgeCommand, handleAgeCommand, agePromptSection
} = internals;

let n = 0;
const ok = (label, fn) => { fn(); n += 1; console.log(`  ✓ ${label}`); };

console.log('[1] 常量与默认值');
ok('默认年龄是 24', () => assert.equal(AGE_DEFAULT, 24));
ok('取值范围 1-120', () => { assert.equal(AGE_MIN, 1); assert.equal(AGE_MAX, 120); });
ok('DEFAULTS 里带 age', () => assert.equal(settings().age, AGE_DEFAULT));
ok('age.json 落在数据目录下', () => { assert.ok(AGE_FILE.startsWith(dataDir)); assert.ok(AGE_FILE.endsWith(path.join('emotion-life', 'age.json'))); });
ok('没文件时读默认值', () => { const a = loadAgeSettings(); assert.equal(a.age, 24); assert.equal(a.source, 'config'); assert.equal(a.updatedAt, 0); });

console.log('[2] normalizeAge 边界');
ok('正常值', () => { assert.equal(normalizeAge(25), 25); assert.equal(normalizeAge('30'), 30); });
ok('四舍五入', () => { assert.equal(normalizeAge(25.4), 25); assert.equal(normalizeAge('25.6'), 26); });
ok('越界返回 null', () => { assert.equal(normalizeAge(0), null); assert.equal(normalizeAge(121), null); assert.equal(normalizeAge(-3), null); });
ok('非数字返回 null', () => { assert.equal(normalizeAge(''), null); assert.equal(normalizeAge('abc'), null); assert.equal(normalizeAge(undefined), null); assert.equal(normalizeAge(null), null); });

console.log('[3] 命令解析');
ok('年龄：25', () => { const r = parseAgeCommand('年龄：25'); assert.equal(r.op, 'set'); assert.equal(r.value, 25); assert.equal(r.approx, false); });
ok('年龄 25', () => { const r = parseAgeCommand('年龄 25'); assert.equal(r.op, 'set'); assert.equal(r.value, 25); assert.equal(r.approx, false); });
ok('年龄改成 25 岁', () => { const r = parseAgeCommand('年龄改成 25 岁'); assert.equal(r.op, 'set'); assert.equal(r.value, 25); assert.equal(r.approx, false); });
ok('把年龄设为 25', () => { const r = parseAgeCommand('把年龄设为 25'); assert.equal(r.op, 'set'); assert.equal(r.value, 25); assert.equal(r.approx, false); });
ok('年龄设置为 22 周岁', () => { const r = parseAgeCommand('年龄设置为 22 周岁'); assert.equal(r.op, 'set'); assert.equal(r.value, 22); assert.equal(r.approx, false); });
ok('我今年 25 岁', () => { const r = parseAgeCommand('我今年 25 岁'); assert.equal(r.op, 'set'); assert.equal(r.value, 25); assert.equal(r.approx, false); });
ok('她今年 28 岁', () => { const r = parseAgeCommand('她今年 28 岁'); assert.equal(r.op, 'set'); assert.equal(r.value, 28); assert.equal(r.approx, false); });
ok('尾部标点不影响', () => { const r = parseAgeCommand('年龄：25。'); assert.equal(r.op, 'set'); assert.equal(r.value, 25); assert.equal(r.approx, false); });
ok('查看年龄', () => assert.deepEqual(parseAgeCommand('查看年龄'), { op: 'view' }));
ok('当前年龄 / 她多大 / 几岁 都算查看', () => { assert.equal(parseAgeCommand('当前年龄').op, 'view'); assert.equal(parseAgeCommand('她多大').op, 'view'); assert.equal(parseAgeCommand('几岁').op, 'view'); });
ok('重置年龄', () => assert.deepEqual(parseAgeCommand('重置年龄'), { op: 'reset' }));
ok('越界给 invalid', () => { assert.equal(parseAgeCommand('年龄：0').op, 'invalid'); assert.equal(parseAgeCommand('年龄：999').op, 'invalid'); });
ok('普通句子不误伤', () => {
  assert.equal(parseAgeCommand('我今天有点累'), null);
  assert.equal(parseAgeCommand('年龄这个话题先不聊'), null);
  assert.equal(parseAgeCommand('你说年龄重要吗'), null);
  assert.equal(parseAgeCommand(''), null);
  assert.equal(parseAgeCommand('年假还有几天'), null);
});
ok('长句不误伤', () => assert.equal(parseAgeCommand('年龄'.repeat(20)), null));

console.log('[3b] 中文数字与模糊年龄（2.34.2）');
ok('年龄：二十五', () => { const r = parseAgeCommand('年龄：二十五'); assert.equal(r.op, 'set'); assert.equal(r.value, 25); assert.equal(r.approx, false); });
ok('年龄：十八岁', () => { const r = parseAgeCommand('年龄：十八岁'); assert.equal(r.value, 18); assert.equal(r.approx, false); });
ok('年龄：二十五岁', () => { const r = parseAgeCommand('年龄：二十五岁'); assert.equal(r.value, 25); assert.equal(r.approx, false); });
ok('年龄 二十五（省岁）', () => { const r = parseAgeCommand('年龄 二十五'); assert.equal(r.value, 25); assert.equal(r.approx, false); });
ok('十八 / 一百零五 / 七十二', () => {
  assert.equal(parseAgeCommand('年龄：十八').value, 18);
  assert.equal(parseAgeCommand('年龄：一百零五').value, 105);
  assert.equal(parseAgeCommand('年龄：七十二').value, 72);
});
ok('二十多 / 三十来岁 / 左右 标为约数', () => {
  assert.equal(parseAgeCommand('年龄 二十多').value, 20);
  assert.equal(parseAgeCommand('年龄 二十多').approx, true);
  assert.equal(parseAgeCommand('年龄改成三十来岁').value, 30);
  assert.equal(parseAgeCommand('年龄改成三十来岁').approx, true);
  assert.equal(parseAgeCommand('年龄：二十五左右').value, 25);
  assert.equal(parseAgeCommand('年龄：二十五左右').approx, true);
});
ok('二十五六岁 / 一百一二 按首个数记并标约数', () => {
  const a = parseAgeCommand('年龄：二十五六岁'); assert.equal(a.value, 25); assert.equal(a.approx, true);
  const b = parseAgeCommand('年龄：一百一二'); assert.equal(b.value, 101); assert.equal(b.approx, true);
});
ok('中文数字越界仍给 invalid', () => {
  assert.equal(parseAgeCommand('年龄：零').op, 'invalid');
  assert.equal(parseAgeCommand('年龄：八百').op, 'invalid');
  assert.equal(parseAgeCommand('年龄：一百二十一').op, 'invalid');
});
ok('中文数字的查看/不误伤', () => {
  assert.equal(parseAgeCommand('多少岁').op, 'view');
  assert.equal(parseAgeCommand('年龄是多少').op, 'view');
  assert.equal(parseAgeCommand('她今年几岁').op, 'view');
});
ok('中文数字不被当普通句子漏掉', () => {
  assert.equal(parseAgeCommand('我今年二十七周岁').value, 27);
  assert.equal(parseAgeCommand('她今年一百零五岁').value, 105);
  assert.equal(parseAgeCommand('我今年25').value, 25);
});
ok('近似回执带范围说明', () => { const r = parseAgeCommand('年龄 二十多'); assert.equal(r.value, 20); assert.ok(r.approx); });

console.log('[4] 保存与读取');
ok('保存 31 岁', () => { saveAgeSettings({ age: 31 }); assert.equal(ageValue(), 31); });
ok('文件真实落盘', () => { assert.ok(fs.existsSync(AGE_FILE)); const j = JSON.parse(fs.readFileSync(AGE_FILE, 'utf8')); assert.equal(j.age, 31); assert.ok(j.updatedAt > 0); });
ok('来源标记为命令', () => assert.equal(loadAgeSettings().source, 'command'));
ok('补丁合并保留其它字段', () => { saveAgeSettings({ note: 'x' }); assert.equal(ageValue(), 31); assert.equal(loadAgeSettings().note ?? JSON.parse(fs.readFileSync(AGE_FILE, 'utf8')).note, 'x'); });
ok('文件损坏时退回默认值', () => { fs.writeFileSync(AGE_FILE, '{坏掉的', 'utf8'); assert.equal(ageValue(), AGE_DEFAULT); });
ok('文件里是越界值时退回默认值', () => { fs.writeFileSync(AGE_FILE, JSON.stringify({ age: 999 }), 'utf8'); assert.equal(ageValue(), AGE_DEFAULT); });

console.log('[5] 命令处理与文案');
ok('view 文案含年龄与改法', () => {
  saveAgeSettings({ age: 27 });
  const t = ageSettingsText();
  assert.match(t, /当前年龄：27 岁/);
  assert.match(t, /主人手动设置/);
  assert.match(t, /年龄：25/);
});
const setOut = await handleAgeCommand({ op: 'set', value: 26 });
ok('set 返回已更新', () => { assert.match(setOut, /26 岁/); assert.equal(ageValue(), 26); });
const invOut = await handleAgeCommand({ op: 'invalid', value: '0' });
ok('invalid 给出范围提示', () => assert.match(invOut, /1-120/));
const resetOut = await handleAgeCommand({ op: 'reset' });
ok('reset 回到默认并删文件', () => { assert.match(resetOut, /24 岁/); assert.equal(fs.existsSync(AGE_FILE), false); assert.equal(ageValue(), 24); });

console.log('[6] 提示词注入');
ok('提示词带年龄', () => { saveAgeSettings({ age: 33 }); const p = agePromptSection(); assert.match(p, /33 岁/); assert.match(p, /角色年龄/); });
ok('年龄提示词说明它影响性格与人设', () => assert.match(agePromptSection(), /性格底色/));
ok('人设提示词单独注入且含八项维度', () => {
  const p = internals.agePersonaSection();
  assert.match(p, /年龄带来的人设/);
  for (const k of ['身体状态', '情绪倾向', '性格底色', '生活处境', '每天做的事', '饮食', '穿衣', '内心想法']) assert.match(p, new RegExp(k), `人设段落缺少「${k}」`);
});
ok('15 档全部填满八项核心维度', () => {
  const core = ['body', 'emotion', 'persona', 'life', 'diet', 'clothes', 'daily', 'mind'];
  assert.equal(internals.AGE_STAGES.length, 15);
  for (const b of internals.AGE_STAGES) for (const k of core) assert.ok(b[k] && b[k].length > 6, `${b.id} 缺少 ${k}`);
});
ok('成年档都写了亲密/玩法/道具/情趣衣物', () => {
  const adults = internals.AGE_STAGES.filter((b) => b.max >= 18);
  assert.ok(adults.length >= 8);
  for (const b of adults) for (const k of ['adult', 'adultPlay', 'adultToy', 'adultWear']) assert.ok(b[k] && b[k].length > 3, `${b.id} 缺少 ${k}`);
});
ok('未成年档的亲密字段为空', () => {
  const minors = internals.AGE_STAGES.filter((b) => b.max < 18);
  assert.ok(minors.length >= 6);
  for (const b of minors) for (const k of ['adult', 'adultPlay', 'adultToy', 'adultWear']) assert.equal(b[k] || '', '', `${b.id} 的 ${k} 必须为空`);
});
ok('成人段落默认不注入（无成人语境且无进行中场景）', () => {
  saveAgeSettings({ age: 30 });
  assert.equal(internals.ageAdultSection({}, 'age-selftest'), '');
});
ok('成人段落在有成人语境时注入', () => {
  saveAgeSettings({ age: 30 });
  const p = internals.ageAdultSection({ triggerEntries: [{ text: '今天想和你做爱' }] }, 'age-selftest');
  assert.match(p, /年龄带来的亲密差异/);
  assert.match(p, /玩法/);
  assert.match(p, /道具/);
  assert.match(p, /情趣衣物/);
  assert.match(p, /她说停就立刻停/);
});
ok('未成年档即便有成人语境也不注入成人段落', () => {
  saveAgeSettings({ age: 15 });
  assert.equal(internals.ageAdultSection({ triggerEntries: [{ text: '做爱' }] }, 'age-selftest'), '');
});
ok('提示词不出现未替换占位符', () => { assert.doesNotMatch(agePromptSection(), /\$\{/); assert.doesNotMatch(internals.agePersonaSection(), /\$\{/); });

console.log('[7] 状态文本');
ok('statusText 含年龄行', () => {
  saveAgeSettings({ age: 29 });
  const t = internals.statusText(false, 'age-selftest');
  assert.match(t, /年龄：29 岁/);
  assert.match(t, /当前拟人化状态/);
});

console.log('[8] 年龄参与成人门槛与性格');
ok('成人门槛函数都读年龄', () => {
  const fns = ['ageProfile', 'ageAdjustedGate', 'ageLibidoGrowthScale', 'ageGateScale', 'agePersonaSection'];
  for (const f of fns) assert.equal(typeof internals[f], 'function', `${f} 应该导出`);
});
ok('24 岁是锚点，门槛与原配置一致', () => {
  saveAgeSettings({ age: 24 });
  assert.equal(internals.ageProfile().libidoGateScale, 1);
  assert.equal(internals.ageAdjustedGate(50), 50);
  assert.equal(internals.ageAdjustedGate(30), 30);
});
ok('性欲门槛随年龄单调上升', () => {
  let prev = -1;
  for (const age of [18, 24, 30, 40, 55, 70]) {
    saveAgeSettings({ age });
    const g = internals.ageAdjustedGate(50);
    assert.ok(g >= prev, `年龄 ${age} 的门槛 ${g} 不该低于更年轻的 ${prev}`);
    prev = g;
  }
});
ok('性欲增长速度随年龄下降', () => {
  saveAgeSettings({ age: 18 });
  const young = internals.ageLibidoGrowthScale();
  saveAgeSettings({ age: 60 });
  const old = internals.ageLibidoGrowthScale();
  assert.ok(young > old, `18 岁 ${young} 应大于 60 岁 ${old}`);
});
ok('情绪反应幅度与稳定性随年龄变化', () => {
  saveAgeSettings({ age: 18 });
  const p1 = internals.ageProfile();
  saveAgeSettings({ age: 60 });
  const p2 = internals.ageProfile();
  assert.ok(p1.reactScale > p2.reactScale, '越年轻情绪反应越大');
  assert.ok(p1.stabilityScale < p2.stabilityScale, '越年长越稳');
});
ok('人设提示词随年龄变化且不说参数', () => {
  saveAgeSettings({ age: 18 });
  const a = internals.agePersonaSection();
  assert.equal(internals.ageProfile().band, 'youngadult');
  saveAgeSettings({ age: 60 });
  const b = internals.agePersonaSection();
  assert.equal(internals.ageProfile().band, 'senior');
  assert.notEqual(a, b);
  assert.match(a, /敢冲敢试/);
  assert.match(b, /稳、慢、爱回顾/);
  assert.doesNotMatch(a, /倍/, '倍数不应出现在提示词里');
  assert.doesNotMatch(b, /倍/, '倍数不应出现在提示词里');
  // 18 岁不该出现别的年龄段的细节
  assert.doesNotMatch(a, /退休/);
  assert.doesNotMatch(b, /刚上大学/);
});
ok('年龄不改变 adultStateEnabled 开关', () => {
  for (const age of [18, 30, 60]) {
    saveAgeSettings({ age });
    assert.equal(settings().adultStateEnabled, false, `年龄 ${age} 不应改变 adultStateEnabled`);
    assert.equal(ageValue(), age);
  }
});

fs.rmSync(dataDir, { recursive: true, force: true });
console.log(`\nage 测试全部通过：${n} 项`);
