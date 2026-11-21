import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// 关系与称呼（2.38.0）。必须先建临时数据目录再动态 import，否则会读写真实存档。
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'emotion-life-relation-'));
process.env.QQ_AGENT_DATA_DIR = dataDir;
const mod = await import('./index.js');
const { internals } = mod;

// ── 1. 预设与归一化 ─────────────────────────────────────────────────────
const l = internals.findRelationPreset('恋人');
assert.equal(l?.id, 'lovers', '中文名应能认出恋人');
assert.equal(internals.findRelationPreset('老公')?.id, 'husband', '「老公」属夫妻');
assert.equal(internals.findRelationPreset('lovers')?.id, 'lovers', 'id 也应能直取');
assert.equal(internals.findRelationPreset('我们是夫妻啊')?.id, 'husband', '整句里带关键词也能认');
assert.equal(internals.findRelationPreset('胡说八道'), null, '无关词不得命中任何预设');
// 短别名「你」是把双刃剑：整串匹配才允许命中，包含匹配必须排除
assert.equal(internals.findRelationPreset('离不开你')?.id, 'clingy', '长别名必须优先于单字「你」');
assert.equal(internals.findRelationPreset('你'), null, '单字「你」不得命中任何关系');

// 非法输入必须回退到默认「主人」而不是空 —— 否则提示词会静默消失
const bad = internals.normalizeRelationProfile({ id: 'nothing-here' });
assert.equal(bad.enabled, true);
assert.equal(bad.id, internals.RELATION_DEFAULT_ID);
assert.ok(bad.def.length > 0, '默认关系必须有定义文本');

// neutral 必须真的关掉，不能只靠 enabled:false 兜底
const neutral = internals.normalizeRelationProfile({ id: 'neutral' });
assert.equal(neutral.enabled, false, '选「不设定」必须关掉注入');
assert.equal(internals.relationPromptSection(neutral), '', '关掉时不得产出任何提示词');

// 称呼：逗号/顿号/数组三种写法都要能读，且取词稳定
const profile = internals.normalizeRelationProfile({ id: 'lovers', titles: '老公,亲爱的、宝贝' });
assert.deepEqual(profile.titles, ['老公', '亲爱的', '宝贝']);
assert.equal(internals.pickTitle(profile, () => 0), '老公');
assert.equal(internals.pickTitle(profile, () => 0.999), '宝贝');
assert.equal(internals.pickTitle({ titles: [] }), '', '没称呼时返回空串，不能拼出「」');

// ── 2. 提示词内容 ───────────────────────────────────────────────────────
const sec = internals.relationPromptSection(profile, { kind: 'private', rand: () => 0 });
assert.match(sec, /恋人/, '必须写明是什么关系');
assert.match(sec, /老公/, '必须给出称呼');
assert.match(sec, /可选称呼/, '多个称呼时必须允许轮换，防止模型死磕第一个');
assert.match(sec, /既成事实/, '必须标明是既成事实（否则模型每轮重新试探）');
assert.match(sec, /不要每轮复述关系/, '必须禁止每轮复述');
assert.ok(!internals.relationPromptSection(profile, { kind: 'group' }), '默认只对私聊生效，群聊不得注入');

const allScope = internals.normalizeRelationProfile({ ...profile, scope: 'all' });
assert.ok(internals.relationPromptSection(allScope, { kind: 'group' }), 'scope=all 时群聊也注入');
assert.equal(internals.relationAllowedIn(allScope, 'group'), true);

// ── 3. 自然语言入口：疑问句绝不能当成设定 ──────────────────────────────────
const negatives = [
  '我们是什么关系', '我们是什么关系啊？', '我们现在算什么', '你还记得我是什么关系吗',
  '我们是不是恋人？', '什么叫老婆', '这算哪门子关系', '换个姿势',
];
for (const t of negatives) {
  assert.equal(internals.parseRelationCommand(t), null, `不得把提问/无关句当设定：${t}`);
}

const positives = [
  ['我们是恋人', 'set', 'lovers'],
  ['我们是夫妻', 'set', 'husband'],
  ['关系：夫妻', 'set', 'husband'],
  ['以后我们是情侣了', 'set', 'lovers'],
  ['你要叫我老板', 'title', '老板'],
  ['叫我宝宝', 'caption', '宝宝'],
];
for (const [text, op, val] of positives) {
  const r = internals.parseRelationCommand(text);
  assert.ok(r, `应识别为关系指令：${text}`);
  assert.equal(r.op, op, `${text} 的 op 应为 ${op}`);
  if (op === 'set') assert.equal(r.presetId, val, `${text} 应指向 ${val}`);
  if (op === 'title') assert.equal(r.title, val);
  if (op === 'caption') assert.equal(r.caption, val);
}

// ── 4. 写读闭环（调真实文件，验证重启后仍在）──────────────────────────────
assert.equal(internals.currentRelation().id, internals.RELATION_DEFAULT_ID, '无文件无配置时应回退默认');
internals.saveRelationFile(internals.normalizeRelationProfile({ id: 'husband', titles: '老公', caption: '老婆' }));
const reread = JSON.parse(fs.readFileSync(internals.RELATION_FILE, 'utf8'));
assert.equal(reread.id, 'husband');
assert.equal(reread.caption, '老婆');
assert.ok(reread.updatedAt > 0);

// 缓存要能被新内容覆盖（_relCache 用 2s TTL，save 后立刻刷新才对）
assert.equal(internals.currentRelation().id, 'husband', '保存后必须立刻生效，不能等缓存过期');
assert.match(internals.relationSummaryText(internals.currentRelation()), /夫妻/);

// 刷新缓存后从磁盘重读也一致（这里必须调 reset 清缓存，否则测的是内存里的旧值）
internals.resetRelationFile();
assert.equal(internals.currentRelation().id, internals.RELATION_DEFAULT_ID, '删掉文件后必须回到配置项/默认值');
const soft = internals.applyRelationCommand('我们不用设定关系');
assert.ok(soft, '应识别为关闭');
assert.equal(internals.currentRelation().enabled, false);
assert.equal(internals.relationPromptSection(internals.currentRelation()), '', '关掉后必须不再注入任何关系提示');

const back = internals.applyRelationCommand('我们是恋人');
assert.equal(back?.ok, true, '私聊指令应写入成功');
assert.equal(internals.currentRelation().id, 'lovers');
assert.equal(internals.currentRelation().enabled, true, '重新设关系应把关闭状态打开');
assert.match(back.text, /恋人/);

// 改称呼（作者视角）：新称呼排第一，旧的仍在，不会把已设称呼清空
const t1 = internals.applyRelationCommand('你要叫我哥哥');
assert.equal(t1?.ok, true);
assert.equal(internals.currentRelation().titles[0], '哥哥');
assert.ok(internals.currentRelation().titles.includes('老公'), '追加称呼时不得清空已有称呼');

// 关掉关系（重复一次，确保最终状态干净）
const off = internals.applyRelationCommand('我们不用设定关系');
assert.ok(off, '应识别为关闭');
assert.equal(internals.currentRelation().enabled, false);
assert.equal(internals.relationPromptSection(internals.currentRelation()), '', '关掉后必须不再注入任何关系提示');

console.log('relationship test passed');
