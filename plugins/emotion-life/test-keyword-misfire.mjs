// 2.36.1 回归测试：普通/亲密句子不得被姿势、玩法、道具卡片抢走。
// 背景：截图中「要我什么」被 playByName 的子串匹配命中玩法「什么都不说」，
// 随后情绪门槛判定失败，直接顶出模板台词，模型回复被吃掉。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'emotion-life-misfire-'));
process.env.QQ_AGENT_DATA_DIR = dataDir;
const mod = await import('./index.js');
const { internals } = mod;

// 插件读 apiRef.config()，这里给一个所有成人系统都打开的最小桩，否则 isPlayEnabled 永远 false。
const cfg = {
  adultStateEnabled: true, lewdEnabled: true, privateAdultState: true,
  playsEnabled: true, posesEnabled: true, hiddenEnabled: true,
  toysEnabled: true, bodyFormEnabled: true, galleryEnabled: false, voiceEnabled: false,
  libidoGrowth: true, ownerQQ: '',
};
mod.setup({ config: () => cfg, registerTool() {}, warn() {}, log() {} });

const key = 'selftest-private:QQ';
const pick = (text) => ({
  play: internals.pickPlayFromText(text, key),
  pose: internals.pickPoseFromText(text, key),
  hidden: internals.pickHiddenFromText(text, key),
});

const normalChat = [
  '要我什么',
  '你要我什么',
  '你想我了吗',
  '在吗',
  '你好厉害',
  '今天好累啊',
  '我想要你抱抱我',
  '你是不是不开心',
  '我不知道怎么办',
  '什么都可以吗',
  '再说一遍好不好',
  '你怎么这样',
  '我该受什么惩罚',
  '奖励我一下',
  '家里停电了吗',
  '停电了怎么办',
  '这个道具我没有',
  '然后呢',
  '睡不着',
  '失眠',
  '失眠夜',
  '慢慢来',
  '酒店',
  '奖励',
  '惩罚',
  '后入',
  '用这个',
  '来陪我',
];

// ── 1. 普通聊天：三套卡片系统都必须放行给模型 ──
for (const text of normalChat) {
  const r = pick(text);
  assert.equal(r.play, null, `玩法误判：「${text}」→ ${JSON.stringify(r.play)}`);
  assert.equal(r.pose, null, `姿势误判：「${text}」→ ${JSON.stringify(r.pose)}`);
  assert.equal(r.hidden, null, `道具误判：「${text}」→ ${JSON.stringify(r.hidden)}`);
}

// ── 2. 明确指令仍要生效（修复不能把功能一起关掉） ──
const p1 = internals.pickPlayFromText('换玩法 什么都不说', key);
assert.equal(p1?.play?.id, 'silent-hold', '明确玩法指令被误伤');

const p2 = internals.pickPoseFromText('换姿势 深吻', key);
assert.equal(p2?.pose?.id, 'kiss-deep', '明确姿势指令被误伤');

const p3 = internals.pickPoseFromText('姿势 后入', key);
assert.equal(p3?.pose?.id, 'doggy', '显式分类指令失效');

const p4 = internals.pickHiddenFromText('道具 媚药', key);
assert.equal(p4?.item?.id, 'aphrodisiac', '明确道具指令被误伤');

const p5 = internals.pickPlayFromText('玩法3', key);
assert.ok(p5?.play, '玩法编号指令失效');

// ── 3. playByName 自身：干脆的整名仍可解析，碎片不再子串命中 ──
assert.ok(internals.playByName(internals.PLAYS[0].name), 'playByName 整名解析失效');
assert.equal(internals.playByName('什么'), null, 'playByName 仍会子串命中');

// ── 4. 别名短写仍要能用（「阳台」「酒店」这类完整别名不受闸门影响） ──
assert.equal(internals.playByName('阳台')?.id, 'balcony');
assert.equal(internals.playByName('酒店')?.id, 'hotel-high');

// 真实入口回归：主人私聊也不得被别名抢占，不只测试未授权旁路。
cfg.ownerQQ = 'misfire-owner';
cfg.masturbEnabled = false;
cfg.nsfwImageEnabled = false;
for (const text of ['睡不着', '失眠', '失眠夜', '慢慢来', '用这个', '要我什么']) {
  const sent = [];
  const entry = { text, rawText: text, senderId: cfg.ownerQQ };
  const result = await mod.hooks['before-context']({
    kind: 'private', chatKey: `private:${cfg.ownerQQ}`, userId: cfg.ownerQQ,
    senderId: cfg.ownerQQ, triggerEntries: [entry], session: { sent: [] },
    sender: { sendText: async (...args) => sent.push(args), sendImage: async (...args) => sent.push(args) },
  });
  assert.equal(result?.skipLLM, undefined, `真实钩子截断聊天：${text}`);
  assert.equal(sent.length, 0, `真实钩子发送模板或卡片：${text}`);
  assert.equal(entry.text, text, `真实钩子改写聊天：${text}`);
}
assert.equal(internals.pickPlayFromText('玩法 失眠夜', key)?.play?.id, 'insomnia');
internals.markLastCard(key, 'play');
assert.ok(internals.pickPlayFromText('3', key)?.play, '打开卡片后编号应可选');
assert.equal(internals.pickPoseFromText('3', key), null, '编号不应被另一套卡抢走');
console.log('keyword misfire tests passed (including owner before-context hooks)');
mod.dispose?.();
fs.rmSync(dataDir, { recursive: true, force: true });
