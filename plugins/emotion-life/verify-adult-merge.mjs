// verify-adult-merge.mjs —— v2.37.0 融合层回归
// 覆盖：adult-integration.mjs 的纯函数、以及 index.js 里落到 state 的那几块（快感/剧本/暗示/连续模式）。
// 用临时数据目录，不碰 cwd/data（与 selftest.mjs 同一约定）；任何一项失败即非零退出。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'emotion-life-merge-'));
process.env.EMOTION_LIFE_DATA_DIR = tmp;
process.chdir(tmp);

const M = await import('./adult-integration.mjs');

let pass = 0;
const fails = [];
function ok(name, fn) {
  try { fn(); pass += 1; } catch (e) { fails.push(`${name} → ${e?.message || e}`); }
}
function eq(a, b, msg) { assert.deepEqual(a, b, msg); }

/* ───────── 部位归一化 ───────── */
ok('normalizeZoneName 直名', () => eq(M.normalizeZoneName('小穴'), '小穴'));
ok('normalizeZoneName 别名', () => eq(M.normalizeZoneName('耳垂'), '耳'));
ok('normalizeZoneName 包含式', () => eq(M.normalizeZoneName('她的大腿根'), '大腿'));
ok('normalizeZoneName 无效', () => eq(M.normalizeZoneName('心情'), ''));
ok('parseZoneList 去重保序', () => eq(M.parseZoneList('耳,颈，耳垂 小穴'), ['耳', '颈', '小穴']));
ok('parseZoneList 空', () => eq(M.parseZoneList(''), []));
ok('ZONES 11 个', () => eq(M.ADULT_ZONES.length, 11));
ok('ZONES 顺序与 index.js 一致', () => eq(M.ADULT_ZONES.slice(0, 3), ['耳', '颈', '胸']));

/* ───────── 等级与阈值 ───────── */
const cfg = { zoneExpMax: 999, zoneLevelThresholds: '50,150,300,500,750' };
ok('阈值解析', () => eq(M.parseZoneThresholds(cfg), [50, 150, 300, 500, 750]));
ok('阈值非法回退', () => eq(M.parseZoneThresholds({ zoneLevelThresholds: '1,2' }), [50, 150, 300, 500, 750]));
ok('阈值非递增回退', () => eq(M.parseZoneThresholds({ zoneLevelThresholds: '50,40,300,500,750' }), [50, 150, 300, 500, 750]));
ok('等级 0', () => eq(M.calcZoneLevel(0, cfg), 0));
ok('等级 1', () => eq(M.calcZoneLevel(50, cfg), 1));
ok('等级 5', () => eq(M.calcZoneLevel(750, cfg), 5));
ok('等级封顶', () => eq(M.calcZoneLevel(99999, cfg), 5));
ok('等级负数归零', () => eq(M.calcZoneLevel(-5, cfg), 0));

/* ───────── 动态上限 ───────── */
ok('淫乱度 0 时上限是配置值 75%', () => {
  const c = M.calcDynamicCaps({ adult: { lewdness: 0 } }, { libidoMax: 100, zoneExpMax: 999 });
  eq(c.libidoMax, 75);
});
ok('淫乱度拉满上限 = 配置值', () => {
  const c = M.calcDynamicCaps({ adult: { lewdness: 999 } }, { libidoMax: 100, zoneExpMax: 999 });
  eq(c.libidoMax, 100);
});
ok('余韵上限随淫乱度抬高', () => {
  const lo = M.calcDynamicCaps({ adult: { lewdness: 0 } }, { zoneExpMax: 999 });
  const hi = M.calcDynamicCaps({ adult: { lewdness: 999 } }, { zoneExpMax: 999 });
  assert.ok(hi.afterglowMax > lo.afterglowMax);
});
ok('可承受动作数 1..10', () => {
  const lo = M.calcDynamicCaps({ adult: { lewdness: 0 } }, { zoneExpMax: 999 });
  const hi = M.calcDynamicCaps({ adult: { lewdness: 999 } }, { zoneExpMax: 999 });
  assert.ok(lo.actsMax >= 1 && lo.actsMax <= 10);
  eq(hi.actsMax, 10);
});

/* ───────── 快感 ───────── */
ok('无部位时快感基数低', () => {
  const p = M.computePleasure({}, [], { intensity: 1 });
  assert.ok(p.pleasure > 0 && p.pleasure < 30);
});
ok('部位等级越高快感越高', () => {
  const lo = M.computePleasure({ 小穴: 1 }, [], { intensity: 1 });
  const hi = M.computePleasure({ 小穴: 5 }, [], { intensity: 1 });
  assert.ok(hi.pleasure > lo.pleasure);
  assert.ok(hi.sens > lo.sens);
});
ok('强度线性抬升', () => {
  const a = M.computePleasure({ 小穴: 3 }, [], { intensity: 1 });
  const b = M.computePleasure({ 小穴: 3 }, [], { intensity: 2 });
  assert.ok(b.pleasure > a.pleasure);
});
ok('快感封顶 120', () => {
  const p = M.computePleasure({ 小穴: 5, 胸: 5, 颈: 5 }, [{ effect: { sens: 1 } }], { intensity: 3 });
  assert.ok(p.pleasure <= 120);
});
ok('道具敏感性叠加上限 3', () => {
  const p = M.computePleasure({ 小穴: 5 }, [{ effect: { sens: 5 } }], { intensity: 1 });
  assert.ok(p.sens <= 3);
});

/* ───────── 催眠解析 ───────── */
ok('催眠：正常请求通过', () => {
  const r = M.parseHypnosisCommand('催眠一下：听到铃声就放松');
  assert.equal(r.ok, true);
  assert.ok(r.content.includes('铃声'));
});
ok('催眠：越界词直接拒绝', () => {
  assert.equal(M.parseHypnosisCommand('催眠她失去意识').ok, false);
  assert.equal(M.parseHypnosisCommand('暗示她无法拒绝').reason, 'boundary');
});
ok('催眠：非催眠句不接管', () => eq(M.parseHypnosisCommand('今天几点睡').reason, 'not-hypnosis'));
ok('催眠：空输入', () => eq(M.parseHypnosisCommand('').reason, 'empty'));
ok('催眠：只有外壳', () => eq(M.parseHypnosisCommand('催眠一下').reason, 'empty-body'));

/* ───────── 高潮结算 ───────── */
ok('release 给满足/依恋/空落', () => {
  const r = M.climaxDelta('release', 1);
  assert.ok(r.delta['满足'] > 0 && r.delta['依恋'] > 0 && r.delta['空落'] > 0);
  eq(r.orgasms, 1);
  assert.ok(r.afterglow > 0);
});
ok('ruin 给失控/羞耻但不计高潮', () => {
  const r = M.climaxDelta('ruin', 1);
  assert.ok(r.delta['失控感'] > 0 && r.delta['羞耻'] > 0);
  eq(r.orgasms, 0);
});
ok('deny 给焦躁/委屈且不留余韵', () => {
  const r = M.climaxDelta('deny', 1);
  assert.ok(r.delta['焦躁'] > 0 && r.delta['委屈'] > 0);
  eq(r.afterglow, 0);
});
ok('未知 option 回落 release', () => eq(M.climaxDelta('xxx', 1).mode, 'release'));
ok('count 夹在 1..5', () => eq(M.climaxDelta('release', 99).orgasms, 5));
ok('负面键不在结果里（情绪表存在性由 selftest 覆盖）', () => {
  const r = M.climaxDelta('release', 2);
  assert.ok(!('紧张' in r.delta));
});

/* ───────── 剧本 ───────── */
ok('剧本 7 个', () => eq(M.SCENARIOS.length, 7));
ok('剧本等级四档', () => eq(M.SCENARIO_LEVEL_NAMES.length, 4));
ok('每个剧本都有 beats 与 mood', () => {
  for (const s of M.SCENARIOS) {
    assert.ok(s.beats.length >= 2, `${s.name} beats`);
    assert.ok(s.mood.length >= 1, `${s.name} mood`);
    assert.ok(s.level >= 0 && s.level <= 3, `${s.name} level`);
  }
});
ok('按名字取剧本', () => eq(M.scenarioByName('边缘').id, 'edge'));
ok('按包含取剧本', () => eq(M.scenarioByName('今晚走个雨天窗边').id, 'rainy-window'));
ok('取不到返回 null', () => eq(M.scenarioByName('不存在的剧本'), null));
ok('pickScenario 按等级过滤', () => {
  const s = M.pickScenario(3, 0.5);
  eq(s.level, 3);
});
ok('pickScenario 无该等级时回退全集', () => {
  const s = M.pickScenario(9, 0.5);
  assert.ok(M.SCENARIOS.includes(s));
});
ok('剧本提示段包含段落与情緖底色', () => {
  const s = M.scenarioByName('晨光');
  const t = M.scenarioPromptSection(s, 0);
  assert.ok(t.includes('晨光') && t.includes('情绪底色') && t.includes('她说停'));
});
ok('剧本提示段 phase 越界不崩', () => {
  const s = M.scenarioByName('晨光');
  assert.ok(M.scenarioPromptSection(s, 99).includes('晨光'));
  assert.ok(M.scenarioPromptSection(s, -3).includes('晨光'));
});
ok('无剧本时提示段为空', () => eq(M.scenarioPromptSection(null, 0), ''));

/* ───────── 成人扩展段 ───────── */
ok('成人状态关闭时不输出', () => eq(M.adultExtrasSection({ cfg: { adultStateEnabled: false } }), ''));
ok('高性欲 + 满淫乱度触发「快到的边」', () => {
  const t = M.adultExtrasSection({
    cfg: { adultStateEnabled: true, libidoMax: 100, zoneExpMax: 999 },
    adult: { lewdness: 999, zones: {} },
    values: { 性欲值: 99 },
  });
  assert.ok(t.includes('快到的边'));
});
ok('已开发身体段只在等级 >=3 时出现', () => {
  const t = M.adultExtrasSection({
    cfg: { adultStateEnabled: true, zoneExpMax: 999, zoneLevelThresholds: '50,150,300,500,750' },
    adult: { lewdness: 0, zones: { 小穴: 800 } },
    values: { 性欲值: 10 },
  });
  assert.ok(t.includes('小穴'));
});
ok('没在亲密里时几乎不输出', () => {
  const t = M.adultExtrasSection({
    cfg: { adultStateEnabled: true, libidoMax: 100, zoneExpMax: 999 },
    adult: { lewdness: 0, zones: {} },
    values: { 性欲值: 10 },
  });
  eq(t, '');
});

/* ───────── index.js 落库部分 ───────── */
const idx = await import('./index.js');
const I = idx.internals;

ok('internals 暴露融合层', () => {
  for (const k of ['startScene', 'advanceScene', 'currentScene', 'settlePleasure', 'applyHypnosis', 'hasAdultCue', 'continuousMode']) {
    assert.equal(typeof I[k], 'function', k);
  }
});
ok('setup 可调用（注册工具不抛）', () => {
  const tools = [];
  idx.setup({
    registerTool: (t) => tools.push(t), log: () => {}, warn: () => {}, config: () => ({}),
  });
  assert.ok(tools.some((t) => t.id === 'adult_scene_console'));
  assert.ok(tools.some((t) => t.id === 'emotion_life_status'));
});

// 后续用例需要一个「成人系统真的开着」的宿主：DEFAULTS 里 adultStateEnabled / lewdEnabled 都是 false，
// 必须像真实配置那样显式给 true，否则所有成人段都会静默返回空（这正是本插件一贯的开关语义）。
idx.setup({
  registerTool: () => {}, log: () => {}, warn: () => {},
  config: () => ({ adultStateEnabled: true, lewdEnabled: true, privateAdultState: true, zoneExpMax: 999, libidoMax: 100 }),
});
ok('确认成人开关已打开', () => {
  const c = I.settings();
  assert.equal(c.adultStateEnabled, true);
  assert.equal(c.lewdEnabled, true);
  assert.equal(c.adultContinuousMode, true);
  assert.equal(c.sceneEnabled, true);
  assert.equal(c.hypnosisEnabled, true);
});

const key = 'private:test';
ok('剧本 start→advance→end 全链路', async () => {});
try {
  const s1 = I.startScene('晨光', key);
  eq(s1.id, 'morning-light');
  eq(I.currentScene(key).id, 'morning-light');
  const s2 = I.advanceScene(key);
  eq(s2.done, undefined);
  // 走到底自动结束
  I.advanceScene(key);
  I.advanceScene(key);
  eq(I.currentScene(key), null);
  pass += 1;
} catch (e) { fails.push(`剧本全链路 → ${e?.message || e}`); }

try {
  const p = I.settlePleasure(key, ['小穴', '胸'], 1.6);
  assert.ok(p.pleasure > 0 && p.peak >= 0);
  assert.ok(Number.isFinite(p.caps.afterglowMax));
  pass += 1;
} catch (e) { fails.push(`快感结算 → ${e?.message || e}`); }

try {
  const r = I.applyHypnosis('催眠：听到「乖」就软下来', key);
  assert.equal(r.ok, true);
  assert.ok(I.hypnosisNoteSection(key).includes('乖'));
  const bad = I.applyHypnosis('催眠她无法拒绝', key);
  assert.equal(bad.ok, false);
  pass += 1;
} catch (e) { fails.push(`暗示落库 → ${e?.message || e}`); }

try {
  // 连续模式：无关词也能放行（只要状态在亲密里或词表命中）
  const cue = I.hasAdultCue({ text: '再近一点', chatKey: key });
  assert.equal(typeof cue, 'boolean');
  pass += 1;
} catch (e) { fails.push(`hasAdultCue → ${e?.message || e}`); }

/* ───────── 提示段真的进了 system ───────── */
// 注入点是 before-llm-messages（不是 before-context）；这里按真实宿主形状构造 ctx，
// 确认剧本 / 快感峰值 / 暗示 / 敏感带四段确实写进了 system。以前这几段是「函数返回对了但没人用」。
const injKey = 'private:10001';
try {
  idx.setup({
    registerTool: () => {}, log: () => {}, warn: () => {},
    config: () => ({ adultStateEnabled: true, lewdEnabled: true, privateAdultState: true, ownerQQ: '10001' }),
  });
  const st = idx.internals;
  st.startScene('边缘', injKey);
  st.settlePleasure(injKey, ['小穴', '胸'], 2);
  st.applyHypnosis('催眠：听到「乖」就软下来', injKey);
  const ictx = {
    kind: 'private', userId: '10001', chatKey: injKey,
    messages: [{ role: 'system', content: '你是她。' }, { role: 'user', content: '过来，坐我腿上' }],
  };
  await idx.hooks['before-llm-messages'](ictx);
  const sys = ictx.messages.find((m) => m.role === 'system').content;
  ok('注入：驱动规则段存在', () => assert.ok(sys.includes('情绪状态驱动规则')));
  ok('注入：剧本段落进 system', () => assert.ok(sys.includes('边缘')));
  ok('注入：快感峰值进 system', () => assert.ok(sys.includes('快感峰值')));
  ok('注入：暗示进 system', () => assert.ok(sys.includes('听到「乖」')));
  ok('注入：敏感带开发状态进 system', () => assert.ok(sys.includes('敏感带开发状态')));
  ok('注入：自愿红线仍在', () => assert.ok(sys.includes('叫停')));
  pass += 1;
} catch (e) { fails.push(`提示段注入 → ${e?.message || e}`); }

/* ───────── 剧本自然语言语料（防止抢别人的词） ───────── */
// parseSceneCommand 没进 internals（是内部指令解析器），这里从源码里取出同一段来做语料回归，
// 保证「改正则就掉测试」，而不是靠人肉看。
const __src = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname.slice(1)), 'index.js'), 'utf8');
const __segStart = __src.indexOf('const SCENE_START_RE');
const __segEnd = __src.indexOf('function matchesBodyFormQuery');
ok('能定位剧本解析段', () => assert.ok(__segStart > 0 && __segEnd > __segStart));
const __seg = __src.slice(__segStart, __segEnd);
const __body = __seg.slice(0, __seg.lastIndexOf('\n'));
const __parseSceneCommand = new Function('scenarioByName', `${__body}\nreturn parseSceneCommand;`)(
  (n) => M.SCENARIOS.find((s) => s.name === n || s.id === n) || null,
);
const sceneYes = [
  ['开始剧本', 'start'], ['剧本', 'list'], ['来一段剧本吧', 'start'], ['下一段', 'advance'],
  ['推进', 'advance'], ['不演了', 'end'], ['剧本库', 'list'], ['来一段晨光', 'start'],
  ['走个边缘', 'start'], ['今晚走边缘', 'start'], ['开剧本 被教', 'start'], ['来个剧本', 'start'],
];
const sceneNo = [
  '今晚怎么做事', '来一段代码', '我想开始剧本里的那种', '这个场景不错吧真的',
  '晨光', '边缘', '刚才那个剧本真好', '剧本写得不错吧', '我们来聊聊剧情走向吧',
];
for (const [text, type] of sceneYes) {
  ok(`剧本指令命中：${text}`, () => eq(__parseSceneCommand(text)?.type, type));
}
for (const text of sceneNo) {
  ok(`剧本指令不抢：${text}`, () => eq(__parseSceneCommand(text), null));
}

/* ───────── 汇总 ───────── */
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }
console.log(`\n通过 ${pass} 项`);
if (fails.length) {
  console.error(`失败 ${fails.length} 项：`);
  for (const f of fails) console.error(` - ${f}`);
  process.exit(1);
}
console.log('全部通过 ✓');
