import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// ⚠️ 必须先建一个干净的临时数据目录再加载插件。
// 原因：本脚本没有设置 QQ_AGENT_DATA_DIR，插件会退回到 cwd/data，于是第二次运行会读到
// 上一次留下的 state.json（例如「剧情好感度」已被累加过），断言「好感度：50/100」必失败。
// 这里改成自建临时目录 + 动态 import（静态 import 会被提升，来不及设置环境变量）。
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'emotion-life-selftest-'));
process.env.QQ_AGENT_DATA_DIR = dataDir;
const mod = await import('./index.js');
const { internals } = mod;
assert.equal(internals.clamp(120), 100);
assert.equal(internals.clamp(-5), 0);
const start = internals.blankState();
assert.equal(start.values['开心'], 55);
const happy = internals.extractEvent('今天成功完成任务，好开心，谢谢你陪着我');
assert.ok(happy.delta['开心'] > 0);
assert.ok(happy.delta['幸福'] > 0);
const conflict = internals.extractEvent('刚才吵架了，我很难过还吃醋');
assert.ok(conflict.delta['生气'] > 0);
assert.ok(conflict.delta['吃醋'] > 0);
assert.ok(internals.GROUPS.emotion.keys.includes('幸福'));
assert.ok(internals.GROUPS.body.keys.includes('性欲值'));
assert.ok(internals.GROUPS.life.keys.includes('体温'));
assert.equal(/查看情绪/.test('查看情绪'), true);
assert.equal(internals.thresholdStage(80), 80);
assert.ok(internals.matchesStatusQuery('查询今日情绪'));
assert.ok(internals.matchesStatusQuery('今日情绪'));
assert.ok(!internals.matchesStatusQuery('你好'));
assert.equal(internals.parseStoryCommand('剧情选项').op, 'options');
assert.equal(internals.parseStoryCommand('剧情选项图').op, 'options-card');
assert.equal(internals.parseStoryCommand('开启剧情 去公园散步').arg, '去公园散步');
assert.doesNotMatch(internals.storyOptionsText('selftest-story'), /(?:^|\n)\s*[123]\./);
assert.ok(!internals.storyOptionsCardData('selftest-story').options.some((x) => Object.hasOwn(x, 'number')));
assert.equal(internals.parseStoryCommand('继续剧情').op, 'advance');
assert.equal(internals.parseStoryCommand('关闭剧情').op, 'close');
assert.equal(internals.parseStoryCommand('剧情今日情绪').op, 'story-status');
assert.ok(internals.matchesStoryStatusQuery('剧情好感度'));
assert.ok(internals.storyStatusText('selftest-story').includes('剧情好感度：50/100'));
assert.ok(internals.storyStatusText('selftest-story').includes('剧情今日情绪'));
assert.ok(internals.storyStatusText('selftest-story').includes(internals.clockInfo().date));
assert.ok(!internals.matchesStatusQuery('剧情今日情绪'));
assert.equal(start.affection.value, 50);
assert.equal(start.story, undefined, 'blank normal-chat state does not allocate a story save');
const storyMood = internals.storyState('selftest-story');
assert.equal(storyMood.affection, 50);
const ordinaryAffectionBefore = start.affection.value;
const affectDelta = internals.updateStoryAffect('谢谢你，我很开心，和你一起很安心', 'selftest-story');
assert.ok(affectDelta.delta > 0);
assert.ok(storyMood.emotions.开心 > 55);
assert.equal(start.affection.value, ordinaryAffectionBefore, 'story affection does not change normal chat affection');
assert.equal(internals.storyScenario('food').outline.length, 5);
const memState = internals.blankState();
assert.deepEqual(memState.memory.events, []);
assert.equal(typeof internals.memoryRecordFromText, 'function');
assert.equal(typeof internals.memoryConsolidate, 'function');
assert.equal(typeof internals.memoryPromptSection, 'function');
assert.equal(typeof internals.memoryOngoingFromText, 'function');
const ongoing = internals.memoryOngoingFromText('我正在准备下周的考试，今天继续整理复习计划', 'selftest-memory');
assert.ok(ongoing.some((x) => x.title.includes('准备下周的考试')));
assert.ok(internals.memoryPromptSection('考试复习', 'selftest-memory').includes('长期记忆'));
assert.ok(internals.memoryPromptSection('考试复习', 'selftest-memory').includes('正在进行的事'));
internals.memoryOngoingFromText('准备下周的考试已经完成了，搞定了', 'selftest-memory');
assert.equal(internals.memoryOngoingFromText('下周的考试已经完成了，搞定了', 'selftest-memory').length, 0);
assert.ok(internals.storyScenario('date-night').outline.some((x) => x.includes('淫乱值达到 50 只解锁选项')));
assert.ok(internals.TOYS.length >= 25, '玩具目录应覆盖扩充后的种类');
assert.ok(internals.toyText('selftest-toys').includes('本次随机玩法提示'), '查看玩具盒应给出随机玩法提示');
assert.ok(!internals.storyPromptSection('selftest-story').includes('1/2/3'));
const neutral = internals.extractEvent('能告诉我现在几点吗');
assert.equal(Object.keys(neutral.delta).length, 0);
const negated = internals.extractEvent('我不开心，也不生气，没吃饭');
assert.equal(negated.delta['开心'], undefined);
assert.equal(negated.delta['生气'], undefined);
assert.equal(negated.delta['饥饿'], undefined);
assert.equal(typeof internals.updateConversationState, 'function');
assert.equal(start.conversation.turns, 0);
assert.deepEqual(start.conversation.recentEvents, []);
assert.equal(internals.chatKeyFrom({ chatKey: 'private:123' }), 'private:123');
assert.equal(internals.chatKeyFrom({ kind: 'group', groupId: '456' }), 'group:456');
assert.equal(typeof internals.moodProfile, 'function');
assert.equal(typeof internals.normalizeState, 'function');
assert.equal(start.lastNaturalAt > 0, true);
const clock = internals.clockInfo();
assert.ok(/^\d{2}:\d{2}:\d{2}$/.test(clock.time));
assert.ok(['凌晨', '早上', '上午', '中午', '下午', '傍晚', '晚上'].includes(clock.period));
assert.equal(start.conversation.lastReplyStatus, '');
// v2.32.1b：用户自述的「我穿了/我吃了」属于用户本人，不写入她的记录。
const userOwn = internals.recordDailyFromText('我今天穿了黑色外套', 'selftest-daily-user');
assert.equal(userOwn.outfit, '', '用户自述穿着不应记为她的穿着');
// 她自己的发言（speaker=self）才记录
const dailyResult = internals.recordDailyFromText('我今天穿了白色卫衣，刚吃了寿司，准备去散步，今天有点开心', 'selftest-daily', { speaker: 'self' });
assert.equal(dailyResult.outfit, '白色卫衣');
assert.ok(dailyResult.meals.includes('寿司'));
assert.ok(dailyResult.activities.some((x) => x.includes('散步')));
assert.ok(dailyResult.mood.includes('开心'));
assert.equal(typeof internals.refreshStatusForCard, 'function');
assert.equal(internals.libidoIntimateDelta(20, { libidoIntimateGain: 2 }), 2);
assert.equal(internals.libidoDelta(20, Date.now(), { libidoGrowAfterHours: 12, libidoGrowPerHour: 0.15 }, 1), 0);
const libidoTest = internals.blankState();
assert.equal(internals.reportMasturbation('selftest-libido', { times: 1 }).ok, true);
assert.equal(typeof internals.resetLibido, 'function');
assert.equal(internals.extractEvent('我今天有点疼').delta['疼痛'], 2);
assert.equal(internals.extractEvent('亲密时有点疼，请轻一点').delta['疼痛'], 6);
assert.deepEqual(start.intimacy, { lastIntimateAt: 0, count: 0 });
// 性欲值只缓慢随空窗增长；自慰保持原值，性行为结算归零。
const cfg = { libidoGrowth: true, libidoGrowAfterHours: 12, libidoGrowPerHour: 0.15, libidoMax: 100, libidoIntimateGain: 2 };
const now = 1_800_000_000_000;
assert.equal(internals.libidoDelta(20, now - 1 * 3600000, cfg, 1, now), 0, '空窗起算期内不增长');
assert.equal(internals.libidoDelta(20, 0, cfg, 2, now), 0.3, '长时间未交流按小幅速率增长');
assert.equal(internals.libidoDelta(99.9, 0, cfg, 10, now), 0.09999999999999432, '增长封顶于 100');
assert.equal(internals.libidoDelta(80, 0, { ...cfg, libidoGrowth: false }, 1, now), 0, '关闭时保持而非自动回落');
assert.ok(internals.libidoDelta(20, 0, { ...cfg, libidoGrowAfterHours: 0 }, 24, now) > 0, '起算时间为 0 时立即增长');
const grown = internals.libidoDelta(20, now - 24 * 3600000, cfg, 24, now);
assert.ok(Math.abs(grown - 3.6) < 1e-6, `24 小时应增长约 3.6，实际 ${grown}`);
assert.deepEqual(internals.libidoDelta(95, 0, { ...cfg, libidoGrowAfterHours: 0 }, 100, now), 5, '接近上限时只补到上限');
// 性行为清零后的性欲仅在长时间空窗后缓慢恢复。
assert.equal(internals.libidoDelta(0, now, { ...cfg, libidoGrowAfterHours: 12 }, 1, now), 0, '性行为后短期内保持归零');
// 互动涨幅：一次 +libidoIntimateGain，且不越过上限。
assert.equal(internals.libidoIntimateDelta(20, cfg), 2, '互动应小幅上涨设定值');
assert.equal(internals.libidoIntimateDelta(95, cfg), 2, '互动涨幅为小幅设定值');
assert.equal(internals.libidoIntimateDelta(100, cfg), 0, '已在上限时互动不再上涨');
assert.equal(internals.libidoIntimateDelta(20, { ...cfg, libidoIntimateGain: 0 }), 0, '涨幅设为 0 时不变');
assert.ok(internals.INTIMATE_RE.test('我们做爱了'));
assert.ok(internals.INTIMATE_RE.test('亲热一下'));
assert.ok(!internals.INTIMATE_RE.test('今天天气不错'));

// ── 敏感带开发系统（成人向） ──
assert.ok(Array.isArray(internals.ZONES) && internals.ZONES.length === 11, '应有 11 个敏感带(含足部)');
const zhit = internals.detectZones('轻轻舔耳朵再揉胸');
assert.ok(zhit.includes('耳'), '舔耳朵应命中耳');
assert.ok(zhit.includes('胸'), '揉胸应命中胸');
assert.equal(internals.detectZones('今天天气不错').length, 0, '普通文本不应命中部位');
assert.equal(internals.zoneLevelOf(0), 0, '0 经验应为 Lv.0');
assert.equal(internals.zoneLevelOf(50), 1, '50 经验应为 Lv.1');
assert.equal(internals.zoneLevelOf(160), 2, '160 经验应为 Lv.2');
assert.equal(internals.zoneLevelOf(999), 5, '999 经验应为 Lv.5');
assert.equal(internals.zoneLevelOf(2000), 5, '超上限应封顶 Lv.5');
assert.equal(internals.zoneTitleOf(800), '成瘾', '800 经验称号应为成瘾');
assert.ok(internals.matchesLewdQuery('查看淫乱度'), '应匹配淫乱度查询');
assert.ok(internals.matchesLewdQuery('看看敏感带开发进度'), '应匹配开发进度查询');
assert.ok(!internals.matchesLewdQuery('今天吃了什么'), '普通文本不应匹配');
assert.deepEqual(start.adult, { zones: {}, lewdness: 0, orgasms: 0, lastLewdAt: 0, afterglow: 0, sexCount: 0, toys: {}, lastToyAt: 0, masturbCount: 0, lastMasturbAt: 0, lastSexAt: 0, masturbPending: 0, lastSelfieAt: 0, selfieJustSent: 0, lastGalleryAt: 0, galleryJustSent: 0, galleryRecent: [], plays: {}, lastPlayAt: 0, currentPlay: '', lastCard: '', bodyForm: '', bodyForms: {}, bodyFormAt: 0, bodyFormSwitchCount: 0 }, 'blankState 应含 adult 初始结构(含自慰/自拍/图库/玩法字段)');
assert.equal(typeof internals.applyZoneInteractions, 'function');
assert.equal(typeof internals.lewdStats, 'function');
assert.equal(typeof internals.lewdPromptSection, 'function');
assert.equal(typeof internals.reportSexAct, 'function');
// ── 退役体力机制：新状态、旧存档和旧配置均不再保留 ──
assert.doesNotMatch(JSON.stringify(start), /stamina/i);
const retiredSave = { ...internals.blankState(), adult: { stamina: 0, lastStaminaAt: 123, afterglow: 20, sexCount: 4 }, history: [{ delta: { stamina: -5, 开心: 2 } }] };
internals.normalizeState(retiredSave);
assert.doesNotMatch(JSON.stringify(retiredSave), /stamina/i);
assert.equal(retiredSave.adult.afterglow, 20);
assert.equal(retiredSave.adult.sexCount, 4);
assert.equal(retiredSave.history[0].delta['开心'], 2);
assert.ok(!Object.hasOwn(internals.normalizeSettings({ staminaMax: 10, toyStaminaCost: 2 }), 'staminaMax'));
assert.ok(!Object.hasOwn(internals.normalizeSettings({ staminaMax: 10, toyStaminaCost: 2 }), 'toyStaminaCost'));
assert.equal(internals.recoverStamina, undefined);
assert.equal(internals.staminaAfterActs, undefined);
assert.equal(internals.afterglowDecayFn(100, 2, { afterglowDecayPerHour: 10 }), 80, '余韵 2 小时衰减 20');
assert.ok(internals.ZONES.includes('小穴') && internals.ZONES.includes('后穴') && internals.ZONES.includes('足部'), '部位清单应含敏感部位与足部');
// ── 玩具系统 ──
assert.ok(Array.isArray(internals.TOYS) && internals.TOYS.length >= 21, '玩具清单应有 21 种(含足部玩具)');
assert.ok(internals.TOYS.some((t) => t.target === '足部'), '应有足部玩具');
assert.equal(typeof internals.toyStats, 'function');
assert.equal(typeof internals.useToy, 'function');
assert.equal(typeof internals.toyPromptSection, 'function');
assert.equal(typeof internals.matchesToyQuery, 'function');
assert.ok(internals.matchesToyQuery('今天玩什么'), '应匹配玩具查询');
assert.ok(!internals.matchesToyQuery('今天吃什么'), '吃饭不应匹配玩具查询');
assert.equal(internals.toyLevelOf(0), 0, '0 次为 Lv.0');
assert.equal(internals.toyLevelOf(3), 1, '3 次为 Lv.1');
assert.equal(internals.toyLevelOf(150), 5, '150 次为 Lv.5');
assert.equal(internals.toyTitleOf(150), '离不开了');
// ── 自慰系统 ──
assert.equal(typeof internals.masturbGate, 'function');
assert.equal(typeof internals.shouldAutoMasturbate, 'function');
assert.equal(typeof internals.masturbPromptSection, 'function');
assert.equal(typeof internals.hasAdultCue, 'function');
assert.equal(internals.hasAdultCue({ kind: 'private', text: '我们聊聊工作计划' }), false, '普通聊天不应触发成人上下文');
assert.equal(internals.hasAdultCue({ kind: 'private', text: '我们调情一下' }), true, '亲密聊天应触发成人上下文');
// masturbReliefPerTime 默认 0 = 自慰不降低性欲（保持原设计）；设成 >0 才会真的按次回落。
// 之前这个配置项代码里从来没读过（死旋钮），现在接上了。
assert.equal(internals.applyMasturbRelief(55, 1, {}), 55, '默认配置下自慰不降低性欲');
assert.equal(internals.applyMasturbRelief(55, 1, { masturbReliefPerTime: 0 }), 55, '显式 0 时自慰不降低性欲');
assert.equal(internals.applyMasturbRelief(55, 1, { masturbReliefPerTime: 15 }), 40, '配置 >0 时按次回落');
assert.equal(internals.applyMasturbRelief(40, 2, { masturbReliefPerTime: 15 }), 10, '多次自慰按次累加回落');
assert.equal(internals.applyMasturbRelief(10, 3, { masturbReliefPerTime: 15 }), 0, '回落不会低于 0');
// libidoRecoverPerHour 默认 0 = 关闭（也是刚接上的死旋钮）：高于基线时才回落。
assert.equal(internals.libidoRecoverDelta(80, {}), 0, '默认不消退');
assert.equal(internals.libidoRecoverDelta(80, { libidoRecoverPerHour: 5 }, 2), -10, '配置后按小时消退');
assert.equal(internals.libidoRecoverDelta(15, { libidoRecoverPerHour: 5 }, 2), 0, '低于基线不消退');// ── 现况自拍 ──
assert.equal(typeof internals.buildSelfiePrompt, 'function');
assert.equal(typeof internals.generateSelfie, 'function');
assert.equal(typeof internals.sendSelfie, 'function');
assert.equal(typeof internals.selfieNoteSection, 'function');
const sp = internals.buildSelfiePrompt(internals.blankStateKey || 'private:test');
assert.ok(sp.includes('adult Chinese woman'), '自拍提示词必须明确成年女性');
assert.ok(sp.includes('selfie'), '自拍提示词应含 selfie');
// ── 做爱玩法库（v2.30.3）──
assert.equal(typeof internals.playStats, 'function');
assert.equal(typeof internals.playCardData, 'function');
assert.equal(typeof internals.sendPlayCard, 'function');
assert.equal(typeof internals.switchPlay, 'function');
assert.equal(typeof internals.endPlay, 'function');
assert.equal(typeof internals.playPromptSection, 'function');
assert.equal(typeof internals.pickPlayFromText, 'function');
assert.equal(typeof internals.matchesPlayQuery, 'function');
assert.ok(Array.isArray(internals.PLAYS) && internals.PLAYS.length >= 60, `玩法清单应有 60 种以上（当前 ${internals.PLAYS.length}）`);
assert.equal(new Set(internals.PLAYS.map((p) => p.id)).size, internals.PLAYS.length, '玩法 id 不应重复');
assert.ok(internals.PLAYS.every((p) => p.name && p.icon && p.cat && p.scene && p.desc && p.tip), '每种玩法都要有名称/图标/分类/场景/描述/执行提示');
assert.ok(internals.PLAYS.every((p) => Object.keys(internals.PLAY_CATEGORIES).includes(p.cat)), '玩法分类必须都在 PLAY_CATEGORIES 内');
assert.equal(Object.keys(internals.PLAY_CATEGORIES).length, 6, '玩法应为 6 大类');
assert.ok(internals.matchesPlayQuery('今日玩法'), '应匹配「今日玩法」');
assert.ok(internals.matchesPlayQuery('换个玩法'), '应匹配「换个玩法」');
assert.ok(!internals.matchesPoseQuery('换个玩法'), '姿势查询不应再抢「换个玩法」');
assert.ok(!internals.matchesPlayQuery('今天玩什么'), '「今天玩什么」应归玩具盒而不是玩法');
assert.equal(internals.playByName('落地窗')?.id, 'window-floor');
assert.equal(internals.playByName('镜子')?.id, 'mirror-front', '别名「镜子」应解析到正对镜');
assert.equal(internals.playByName('车震')?.id, 'car-outdoor', '别名「车震」应解析到野外车震');
assert.equal(internals.playLibidoNeed(internals.playById('hold-sleep')), 0, 'v2.33.1：玩法不再用性欲门槛');
assert.equal(internals.playLibidoNeed(internals.playById('window-floor')), 0, 'v2.33.1：玩法能不能玩由心情决定');
{
  const key = 'selftest-play-mood-only';
  const st = internals.ensureState(key);
  st.values['性欲值'] = 0;
  assert.ok(internals.PLAYS.every((play) => internals.playAvailable(play, key).ok), '玩法选择只根据心情，不读取体力');
  for (const fn of ['lewdStats', 'lewdCardData', 'toyCardData', 'poseCardData', 'playCardData', 'hiddenCardData']) {
    assert.doesNotMatch(JSON.stringify(internals[fn](key)), /stamina/i, `${fn} 不再返回体力字段`);
  }
  const report = internals.reportSexAct(key, { acts: 1, zones: [] });
  assert.equal(report.ok, true);
  assert.doesNotMatch(JSON.stringify(report), /stamina|体力/);
  assert.doesNotMatch(JSON.stringify(internals.ensureState(key)), /stamina/i);
  st.values['生气'] = 80;
  assert.equal(internals.playAvailable(internals.playById('hold-sleep'), key).code, 'mood', '取消体力门槛后仍保留心情判断');
  assert.equal(internals.playAvailable(null, key).code, 'no-play', '无效玩法仍被拒绝');
}
assert.equal(internals.playLevelOf(0), 0);
assert.equal(internals.playLevelOf(2), 1);
assert.equal(internals.playLevelOf(70), 5);
assert.equal(internals.playTitleOf(70), '花样百出');
assert.ok(!internals.matchesPlayEnd('在吗'), '普通聊天不应命中结束玩法');
// ── v2.30.4 优化项 ──
assert.equal(typeof internals.playSystemOpen, 'function', '应有玩法系统可见线');
assert.equal(typeof internals.poseSystemOpen, 'function', '应有姿势系统可见线');
assert.equal(typeof internals.inActiveScene, 'function', '应有进行中判定');
assert.equal(typeof internals.suggestedPosesFor, 'function', '应有玩法+姿势搭配推荐');
assert.equal(typeof internals.libidoRecoverDelta, 'function', '应有性欲值消退');
// ── 语音合成引擎（v2.30.5）──
// 背景：synthVoice 原先只有「OpenAI 兼容接口 → edge-tts」两条路，本机两者都没配，
// 于是 voice_moan 一直静默失败。现在中间插入宿主 MiMo TTS（复用 mimo-tts 插件的音色）。
assert.equal(typeof internals.synthVoice, 'function');
assert.equal(typeof internals.synthVoiceMimo, 'function');
assert.equal(typeof internals.readHostMimoTts, 'function');
assert.equal(typeof internals.voiceSettingsText, 'function');
assert.equal(internals.DEFAULTS.voiceTtsEngine, 'auto', '默认语音引擎应为 auto');
assert.equal(typeof internals.loadVoiceSettings().voiceTtsEngine, 'string', '音色设置应透出语音引擎');
assert.equal(internals.parseVoiceCommand('语音引擎：mimo')?.op, 'engine');
assert.equal(internals.parseVoiceCommand('语音引擎：mimo')?.value, 'mimo');
assert.equal(internals.parseVoiceCommand('语音引擎：MiMo')?.value, 'mimo', '大小写不敏感');
assert.equal(internals.parseVoiceCommand('语音引擎：自动')?.value, 'auto');
assert.equal(internals.parseVoiceCommand('语音引擎：auto')?.value, 'auto');
assert.equal(internals.parseVoiceCommand('语音引擎：edge')?.value, 'edge');
assert.equal(internals.parseVoiceCommand('语音引擎：openai')?.value, 'openai');
assert.equal(internals.parseVoiceCommand('今天吃什么'), null, '普通文本不应命中语音指令');
assert.ok(internals.voiceSettingsText().includes('合成引擎'), '音色状态应显示合成引擎');
// ── 生活记录与复读抑制（v2.30.7）──
// 背景：饮食提取把句子碎片（「吗」「吧宝宝」「]」）当食物存了，而记录整天原样注入，
// 于是模型每轮都在说「守着半碗白饭」。同时没存自己的回复，导致一句话说两遍。
assert.equal(typeof internals.looksLikeDailyValue, 'function');
assert.equal(typeof internals.sanitizeDaily, 'function');
assert.equal(typeof internals.dailyForPrompt, 'function');
assert.equal(typeof internals.recentRepliesSection, 'function');
assert.equal(internals.looksLikeDailyValue('吗', { need: internals.FOOD_HINT_RE }), false, '「吗」不是食物');
assert.equal(internals.looksLikeDailyValue(']', { need: internals.FOOD_HINT_RE }), false, '「]」不是食物');
assert.equal(internals.looksLikeDailyValue('吧宝宝', { need: internals.FOOD_HINT_RE }), false, '「吧宝宝」不是食物');
assert.equal(internals.looksLikeDailyValue('白饭', { need: internals.FOOD_HINT_RE }), true, '「白饭」是食物');
assert.equal(internals.looksLikeDailyValue('火锅', { need: internals.FOOD_HINT_RE }), true, '「火锅」是食物');
const dirty = internals.blankState(); dirty.daily.meals = ['吗', ']', '白饭'];
assert.deepEqual(internals.normalizeState(dirty).daily.meals, ['白饭'], '加载时应清掉脏记录');
assert.ok(internals.DAILY_REPEAT_WINDOW_MS >= 60000, '提及抑制窗口应至少 1 分钟');
assert.equal(internals.recentRepliesSection('private:no-such'), '', '无历史时不出复读抑制段');
// ── 持久化与清理（v2.32.2）──
assert.deepEqual(internals.compactDelta({ 开心: 1.234, 难过: 0, 压力: -0.04, 精力: -2.26 }), { 开心: 1.2, 精力: -2.3 }, '增量保留 1 位小数并去掉 0');
assert.equal(internals.HISTORY_LIMIT, 50);
fs.mkdirSync(internals.CARD_DIR, { recursive: true });
const nowMs = Date.now();
const mkCard = (name, ageMs) => { const p = path.join(internals.CARD_DIR, name); fs.writeFileSync(p, 'x'); const t2 = new Date(nowMs - ageMs); fs.utimesSync(p, t2, t2); return p; };
const freshCard = mkCard('status-fresh.png', 60000);
const oldCard = mkCard('status-old.png', 8 * 86400000);
const midCard = mkCard('status-mid.png', 2 * 86400000);
const otherFile = mkCard('notes.txt', 30 * 86400000);
assert.equal(internals.pruneCards(nowMs), 1, '只删超过 7 天的图片');
assert.ok(fs.existsSync(freshCard) && fs.existsSync(midCard) && fs.existsSync(otherFile) && !fs.existsSync(oldCard), '新图、非图片文件保留');
internals.flushState();
const savedState = fs.readFileSync(path.join(dataDir, 'emotion-life', 'state.json'), 'utf8');
assert.ok(!savedState.includes('\n'), 'state.json 应为紧凑 JSON');
assert.ok(JSON.parse(savedState).chats, 'state.json 可解析');
// ── 情绪识别（v2.32.2）──
const ev = (txt) => internals.extractEvent(txt, 'private:selftest-emo').delta;
assert.ok(ev('没事，我好开心').开心 > 0, '前一分句的「没」不应否定后面的开心');
assert.ok(!(ev('我不开心').开心 > 0), '「不开心」不加开心');
assert.ok(ev('不开心……不过刚刚哈哈').开心 > 0, '第二个命中未被否定时应成立');
assert.ok(!(ev('麻烦你帮我看看').生气 > 0), '「麻烦你」不是冲突');
assert.ok(ev('好烦啊').生气 > 0, '「好烦」仍是冲突');
assert.ok(!(ev('我不喜欢你了').幸福 > 0), '「不喜欢你」不加幸福');
assert.ok(ev('喜欢你').幸福 > 0);
assert.ok(ev('你今天好可爱').害羞 > 0, '被夸会害羞');
assert.ok(ev('周末一起去看电影').期待 > 0, '约好的事会期待');
assert.ok(ev('我去上班了').孤独 > 0, '他要走会有点舍不得');
assert.equal(internals.voiceMoodTweak({ 开心: 80 }).mood, '开心');
assert.equal(internals.voiceMoodTweak({ 难过: 70 }).rate < 0, true);
assert.equal(internals.voiceMoodTweak({}).rate, 0);
// ── 完整聊天存档（v2.32.7）──
{
  const ak = 'selftest-archive';
  assert.ok(internals.archiveSearchText(ak, { query: '火锅' }).includes('还是空的'), '空存档');
  internals.archiveAppend('我下周三要去面试，有点紧张', '他', ak);
  internals.archiveAppend('别怕，你准备得很好', '她', ak);
  internals.archiveAppend('今天吃了麻辣烫', '他', ak);
  assert.equal(internals.archiveRead(ak).length, 3, '每一句都原样存下');
  const r = internals.archiveSearch(ak, { query: '还记得我面试的事吗' });
  assert.ok(r.items.some((x) => x.hit && x.text.includes('面试')), '按关键词翻到');
  assert.ok(r.items.some((x) => !x.hit && x.text.includes('别怕')), '带上前后文');
  const d = new Date(); const ds = `${d.getMonth() + 1}-${d.getDate()}`;
  assert.equal(internals.archiveSearch(ak, { date: ds }).items.length, 3, '按日期翻');
  assert.equal(internals.archiveSearch(ak, { date: '1-1', query: '面试' }).items.length, d.getMonth() === 0 && d.getDate() === 1 ? 2 : 0, '日期过滤生效');
  assert.ok(internals.archiveSearchText(ak, { query: '滑雪' }).includes('不要编'), '查不到不编');
}
// ── 性欲日夜节律 / 事后照顾（v2.32.6）──
assert.ok(internals.libidoRhythmFactor(23) > 1 && internals.libidoRhythmFactor(3) < 1 && internals.libidoRhythmFactor(14) === 1, '深夜高、凌晨低、白天不变');
{
  const ck = 'selftest-aftercare';
  assert.equal(internals.aftercareCredit('抱抱，累不累', ck), false, '没做过不结算');
  const st = internals.ensureState(ck); internals.ensureAdult(st).lastSexAt = Date.now() - 10 * 60000;
  assert.equal(internals.aftercareCredit('今天天气不错', ck), false, '不是照顾的话不结算');
  assert.equal(internals.aftercareCredit('抱抱，累不累', ck), true, '事后照顾要结算');
  assert.equal(internals.aftercareCredit('喝点水吧', ck), false, '同一次只结算一次');
}
// ── 记忆检索与话题日志（v2.32.6）──
assert.ok(internals.memTerms('上次聊的火锅店').includes('火锅'), '中文要能切出检索片段');
assert.ok(!internals.memTerms('还记得上次').includes('上次'), '回忆类虚词不参与打分');
assert.equal(internals.isMemoryNoise('我养了一只猫'), false, '个人信息要记');
{
  const mk = 'selftest-topics';
  assert.equal(internals.memoryTopicLog('嗯', '他', mk), false, '纯语气词不记');
  internals.memoryTopicLog('周末想去吃那家海底捞火锅', '他', mk);
  internals.memoryTopicLog('好呀，我也想吃毛肚', '她', mk);
  const mem = internals.memoryEnsure(mk);
  assert.equal(mem.topics.length, 2);
  for (const t of mem.topics) t.at -= 2 * 86400000;   // 挪到两天前
  const sec = internals.memoryPromptSection('你还记得上次说的火锅吗', mk);
  assert.ok(sec.includes('海底捞火锅') && sec.includes('以前聊到过相关的'), '回忆提问要检索到以前的话题');
  assert.ok(!sec.includes('\\n'), '不再输出字面 \\n');
  assert.ok(internals.memoryPromptSection('你还记得我说的滑雪吗', 'selftest-empty-mem').includes('不要编造'), '没记录时不编');
}
// ── 情绪 → 性欲增长（v2.32.5）──
assert.equal(internals.libidoMoodFactor({}), 1, '平常心情不改增长速度');
assert.ok(internals.libidoMoodFactor({ 疼痛: 60 }) < 0.5, '疼的时候基本没心思');
assert.ok(internals.libidoMoodFactor({ 难过: 70, 生气: 70, 疼痛: 80, 压力: 80 }) >= 0.3, '下限 0.3');
assert.ok(internals.libidoMoodFactor({ 安心: 80, 依恋: 70, 开心: 80 }) > 1 && internals.libidoMoodFactor({ 安心: 80, 依恋: 70, 开心: 80 }) <= 1.4, '安心开心时更容易想，上限 1.4');
// ── 照顾他的情绪（v2.32.3）──
assert.equal(internals.detectUserMood('今天被老板骂了，气死我了').mood, 'angry');
assert.equal(internals.detectUserMood('好累啊今天').mood, 'tired');
assert.equal(internals.detectUserMood('我不累')?.mood ?? null, null, '否定不算');
assert.equal(internals.detectUserMood('你累吗') ?? null, null, '问她的不算他的状态');
assert.equal(internals.detectUserMood('我发烧了').mood, 'sick');
assert.equal(internals.detectUserMood('拿到offer了！').mood, 'happy');
assert.equal(internals.detectUserMood('有时候觉得不想活了').mood, 'crisis');
{
  const ck = 'private:selftest-care';
  const cs = internals.ensureState(ck);
  const angerBefore = cs.values['生气'];
  internals.updateConversationState('今天被老板骂了，烦死了', { chatKey: ck, kind: 'private', messageId: 'care-1' });
  assert.ok(cs.values['生气'] <= angerBefore + 0.01, '他在外面受气时，她不该跟着生他的气');
  assert.ok(internals.userIsLow(cs), '应记住他状态不好');
  const sec = internals.userMoodSection(ck);
  assert.ok(sec.includes('受了气') && sec.includes('站在他这边'), '提示词应要求照顾他');
  internals.updateConversationState('好多了，谢谢你', { chatKey: ck, kind: 'private', messageId: 'care-2' });
  assert.ok(internals.userMoodSection(ck).includes('刚说好些了'));
  const affBefore = cs.affection.value;
  internals.updateConversationState('气死我了，讨厌加班', { chatKey: ck, kind: 'private', messageId: 'care-3' });
  assert.ok(cs.affection.value >= affBefore, '他吐槽外面的事不扣好感');
  cs.userMood = { ...cs.userMood, mood: 'tired', label: '很累', recoveredAt: 0, level: 1.3, at: Date.now() };
  assert.ok(internals.proactiveReportText(ck).includes('累'), '主动消息先问他');
  cs.userMood.at = Date.now() - 7 * 3600000;
  assert.ok(!internals.userIsLow(cs), '超过时效后自动淡出');
}
// v2.32.8：报备 / 心事按真的说了才结算
{
  const ck = 'private:selftest-report';
  const wr = internals.ensureWardrobe(ck);
  internals.pickTodayOutfit(ck);
  const mp = internals.ensureMealPlan(ck);
  internals.decideMeal(ck, 'lunch');
  assert.equal(wr.reported, false); assert.equal(mp.reported, false);
  const sent = (text, status = 'done') => internals.settleReports(ck, { status, sent: [{ type: 'text', text }] });
  sent('我今天穿了新外套，午饭吃得好饱', 'error');
  assert.equal(wr.reported, false, '回复失败不算报备');
  sent('在呀，想你了');
  assert.equal(wr.reported, false, '没提衣服不算报备'); assert.equal(mp.reported, false, '没提吃的不算报备');
  sent('我今天穿了件外套哦');
  assert.equal(wr.reported, true, '提到穿搭才算报备'); assert.equal(mp.reported, false);
  for (let i = 0; i < 4; i += 1) sent('嗯嗯');
  assert.equal(mp.reported, false, '闲聊轮数不能冒充餐食报备');
  sent('我中午吃了牛肉面');
  assert.equal(mp.reported, true, '具体进食陈述才算餐食报备');
  internals.noteHeart(ck, 'swallow');
  const item = internals.heartItems(ck).find((x) => x.cat === 'swallow');
  assert.ok(item && internals.heartSection(ck).includes(item.text));
  sent(item.text);
  assert.ok(internals.heartItems(ck).find((x) => x.id === item.id).spokenAt, '说出口要记下');
  assert.ok(internals.heartSection(ck).includes('别再'), '说过的不再当成压着的话');
  assert.equal(internals.heartTopUnspoken(ck).includes(item.text), false);
}

// v2.32.9：健康感 / 食欲 / 工作投入 / 创作欲 / 满足 联动
{
  const T = internals.lifeLinkTargets;
  assert.ok(T({ 疼痛: 60, 疲惫: 80 }).健康感 < 60, '疼和累拉低健康感');
  assert.ok(T({ 难过: 70 }).食欲 < 45, '难过吃不下');
  assert.ok(T({ 开心: 80, 饥饿: 75 }).食欲 > 65, '开心又饿胃口好');
  assert.ok(T({ 精力: 70 }, { hour: 10 }).工作投入 > T({ 精力: 70 }, { hour: 23 }).工作投入, '白天比深夜投入');
  assert.ok(T({ 开心: 80, 无聊: 60 }).创作欲 > T({ 疲惫: 80, 压力: 70 }).创作欲, '心情好闲着才想创作');
  const d = internals.lifeLinkDelta({ 健康感: 78, 食欲: 55 }, { steps: 1 }, );
  assert.ok(Math.abs(d.食欲) <= 1.5 && Math.abs(d.健康感) <= 0.8, '按小时慢慢靠拢');
  const ck = 'private:selftest-life';
  const st = internals.ensureState(ck);
  Object.assign(st.values, { 健康感: 40, 食欲: 30, 工作投入: 45, 创作欲: 40, 满足: 48 });
  const sec = internals.lifeLinkSection(ck);
  assert.ok(sec.includes('不太舒服') && sec.includes('没什么胃口'), '偏离时写进提示词');
  assert.equal(internals.voiceMoodTweak({ 健康感: 40 }).mood, '困倦', '不舒服时语音无力');
  Object.assign(st.values, { 健康感: 78, 食欲: 55, 满足: 48 });
  assert.equal(internals.lifeLinkSection(ck), '', '平常不加任何提示');
  // v2.33.0：安全感/社交电量/心情稳定/舒适度
  Object.assign(st.values, { 安全感: 30, 社交电量: 20, 心情稳定: 30, 舒适度: 30 });
  const sec2 = internals.lifeLinkSection(ck);
  assert.ok(sec2.includes('安全感有点低') && sec2.includes('社交电量') && sec2.includes('心情不太稳') && sec2.includes('不太舒服'), '四个浅数值进提示词');
  Object.assign(st.values, { 安全感: 60, 社交电量: 60, 心情稳定: 60, 舒适度: 60 });
  assert.equal(internals.moodStabilityFactor({ 心情稳定: 30 }), 1.25, '心情不稳起伏大');
  assert.equal(internals.moodStabilityFactor({ 心情稳定: 80 }), 0.85, '心情稳起伏小');
  assert.equal(internals.moodStabilityFactor({}), 1, '缺值不影响');
  // 好感度单一来源
  st.affection.value = 73;
  assert.equal(st.values['好感度'], 73, 'affection.value 写入落到 values');
  st.values['好感度'] = 41;
  assert.equal(st.affection.value, 41, 'affection.value 读的是 values');
  assert.equal(JSON.parse(JSON.stringify(st)).affection.value, 41, '序列化仍带 value 兼容旧读者');
  // 跨零点：lastSeenAt 不随 daily 清零
  const seen = Date.now() - 8 * 3600000;
  st.lastSeenAt = seen; st.daily.lastInteractionAt = seen; st.daily.date = '2000-01-01';
  internals.normalizeState(st);
  assert.equal(st.daily.lastInteractionAt, 0, 'daily 照常清零');
  assert.equal(st.lastSeenAt, seen, '他上次来的时间保留');
}
// 存档按月分文件
{
  const ak = 'selftest-archive';
  assert.ok(fs.existsSync(internals.archiveFile(ak)), '写到 <chat>/YYYY-MM.jsonl');
  const n0 = internals.archiveRead(ak).length;
  internals.archiveAppend('增量缓存测试', '他', ak);
  assert.equal(internals.archiveRead(ak).length, n0 + 1, '追加后缓存增量更新');
  const d = new Date(); const ds = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  assert.ok(internals.archiveSearch(ak, { date: ds }).items.length >= 1, '带年份按月文件查');
}

// 小穴形态（BODY_FORMS）
{
  const F = internals.BODY_FORMS;
  assert.equal(F.length, 9, '九种形态');
  assert.equal(new Set(F.map((f) => f.id)).size, 9, 'id 唯一');
  assert.equal(new Set(F.map((f) => f.name)).size, 9, '名称唯一');
  for (const f of F) {
    for (const k of ['look', 'enter', 'inner', 'react', 'sound', 'after']) {
      assert.ok(String(f[k] || '').length >= 20, `${f.name}.${k} 文案要够长`);
    }
    assert.ok(f.tight >= 0 && f.tight <= 100 && f.wetBase >= 0 && f.wetBase <= 100, `${f.name} 数值在 0-100`);
    assert.ok(f.sensMod >= 0.9 && f.sensMod <= 1.6, `${f.name} 敏感系数落在合理区间`);
    assert.ok(f.minLibido >= 0 && f.minLibido <= 100, `${f.name} 性欲门限合法`);
  }
  // 六维文案不许有整段重复（否则九种在提示词里互相顶掉）
  const looks = F.map((f) => f.look);
  assert.equal(new Set(looks).size, 9, '外观文案互不相同');
  // 顺序固定：卡上编号 = 回复编号，绝不重排
  assert.deepEqual(internals.orderedBodyFormList().map((f) => f.id), F.map((f) => f.id), '列表顺序与数据一致');
  assert.equal(internals.bodyFormById('sucking').name, '紧窄吸吮');
  assert.equal(internals.bodyFormByName('紧窄吸吮').id, 'sucking');
  assert.equal(internals.bodyFormByName('紧窄吸吮型').id, 'sucking', '名字加后缀仍能认出');
  assert.equal(internals.bodyFormByName('好湿'), null, '日常句子不许被认成形态');
  assert.equal(internals.bodyFormByName('太紧了'), null, '日常句子不许被认成形态');
  // 等级阈值单调
  const th = internals.bodyFormThresholds();
  for (let i = 1; i < th.length; i += 1) assert.ok(th[i] > th[i - 1], '阈值递增');
  assert.equal(internals.bodyFormLevelOf(0), 0);
  assert.equal(internals.bodyFormLevelOf(th[0]), 1);
  assert.equal(internals.bodyFormTitleOf(0), internals.BODY_FORM_LEVEL_TITLES[0]);

  // 命令互斥：查看 vs 切换
  assert.ok(internals.matchesBodyFormQuery('小穴状态'), '小穴状态 = 看卡');
  assert.ok(internals.matchesBodyFormQuery('小穴卡'), '小穴卡 = 看卡');
  assert.ok(!internals.matchesBodyFormQuery('更换小穴'), '更换小穴 不许被看卡分支吃掉');
  assert.ok(!internals.matchesBodyFormQuery('换小穴'), '换小穴 不许被看卡分支吃掉');
  assert.deepEqual(internals.parseBodyFormCommand('更换小穴'), { byNumber: 0, random: true }, '无编号 = 随机');
  assert.deepEqual(internals.parseBodyFormCommand('换小穴 3'), { byNumber: 3, random: false }, '带编号 = 指定');
  assert.deepEqual(internals.parseBodyFormCommand('更换小穴 3号'), { byNumber: 3, random: false }, '允许「号」后缀');
  assert.deepEqual(internals.parseBodyFormCommand('更换小穴 99'), { invalid: 99 }, '越界报错');
  for (const n of [0, 10, 100, 999]) {
    assert.deepEqual(internals.parseBodyFormCommand(`更换小穴 ${n}`), { invalid: n }, '所有越界编号保持错误标记');
  }
  // 重复选择必须是幂等操作，包括计数、时间、数值和关联状态。
  {
    const key = 'selftest-selection-idempotency';
    const state = internals.ensureState(key);
    const adult = internals.ensureAdult(state);
    adult.bodyForm = F[0].id;
    adult.bodyForms[F[0].id] = { count: 3, lastUsedAt: 12345 };
    adult.bodyFormAt = 12345;
    adult.bodyFormSwitchCount = 4;
    adult.intimacyActions = 7;
    adult.toys = { fixture: { count: 2, lastUsedAt: 100 } };
    // ensureState 会刷新 daily.cleanedAt；仅比较本操作应保持幂等的业务状态。
    const snapshot = () => JSON.stringify({ adult: state.adult, values: state.values, intimacy: state.intimacy, history: state.history });
    const before = snapshot();
    const result = internals.switchBodyForm(key, F[0]);
    assert.equal(result.ok, true);
    assert.equal(result.same, true);
    assert.equal(result.count, 3);
    assert.equal(snapshot(), before, '重复选择不改变业务状态');
  }
  assert.equal(internals.parseBodyFormCommand('小穴'), null, '裸「小穴」不算切换指令');
  assert.equal(internals.parseBodyFormCommand('你好'), null);
  // 姿态/玩具维度表必须覆盖全部真实条目——漏一个就等于那个姿势/玩具没接形态
  assert.equal(Object.keys(internals.POSE_DIM).length, internals.POSES.length, '每个姿势都有交叉维度');
  assert.equal(Object.keys(internals.TOY_DIM).length, internals.TOYS.length, '每件玩具都有交叉维度');
  for (const p of internals.POSES) assert.ok(internals.POSE_DIM[p.id], `姿势 ${p.id} 缺维度`);
  for (const t of internals.TOYS) assert.ok(internals.TOY_DIM[t.id], `玩具 ${t.id} 缺维度`);

  // 物理系数：紧而干 > 松而湿；姿势越刮时边际收益递减；空形态恒等于 1
  const tightDry = internals.bodyFormPhysMul({ tight: 92, wetBase: 40, angleBias: 0.1 });
  const looseWet = internals.bodyFormPhysMul({ tight: 34, wetBase: 92, angleBias: 0.2 });
  assert.ok(tightDry.friction > looseWet.friction, '紧而干的手感比松而湿更刮');
  assert.ok(tightDry.friction > 1 && looseWet.friction < 1, '两侧都要跨过 1');
  const veryRaw = internals.bodyFormPhysMul({ tight: 92, wetBase: 40 }, { friction: 1.3 });
  assert.ok(veryRaw.friction < tightDry.friction, '姿势本身已很刮时，紧度的边际收益递减');
  const angHeavy = internals.bodyFormPhysMul({ tight: 55, wetBase: 62, angleBias: 0.6 }, { angle: 0.7 });
  const angFlat = internals.bodyFormPhysMul({ tight: 55, wetBase: 62, angleBias: 0.6 }, { angle: 0.05 });
  assert.ok(angHeavy.angle > angFlat.angle, '角度吃重的形态在压角度的姿势里收益更高');
  assert.deepEqual(internals.bodyFormPhysMul(null), { friction: 1, angle: 1 }, '没有形态时恒等于 1');
  for (const f of internals.BODY_FORMS) {
    const r = internals.bodyFormPhysMul(f, { friction: 1.2, angle: 0.6 });
    assert.ok(r.friction >= 0.8 && r.friction <= 1.2, `${f.name} 摩擦系数落在安全区间`);
    assert.ok(r.angle >= 1 && r.angle <= 1.15, `${f.name} 角度系数落在安全区间`);
  }

  // ── 深度门禁 bodyDepthConflict：换姿势要拦、换形态后要复查 ──
  // 回归点：旧实现用 depthBias + (depth - 1) <= -1 判定，方向反了，且与「depth>=1.25 才算深」
  // 互斥，门禁永不触发。这里钉住四个方向：浅形态配深姿势要拦、深形态不误拦、
  // 非小穴部位不参与、无形态恒放行。
  const _narrow = internals.bodyFormByName('紧闭纤细型');
  const _petite = internals.bodyFormByName('小巧成熟型');
  const _plump = internals.bodyFormByName('饱满肥厚型');
  const _doggy = internals.poseByName('后入');
  const _missionary = internals.poseByName('传教士');
  const _up = internals.bodyDepthConflict(_narrow, _doggy);
  assert.ok(_up && _up.overflow > 0, '紧闭纤细 + 后入 必须被判超限');
  assert.ok(_up.limit > 1 && _up.limit < 1.2, '紧闭纤细的容纳上限应落在 1.0~1.2 之间');
  assert.equal(internals.bodyDepthConflict(_narrow, _missionary), null, '紧闭纤细 + 传教士 应放行');
  assert.ok(internals.bodyDepthConflict(_petite, _missionary), '小巧成熟 + 传教士 就该超限');
  assert.equal(internals.bodyDepthConflict(_plump, _doggy), null, '饱满肥厚 + 后入 不许误拦');
  const _mouth = internals.POSES.find((p) => p.target !== '小穴' && p.intensity >= 4);
  // 不能写成 `if (_mouth) assert...`：样本没找到时断言会被静默跳过，看起来绿了其实没测。
  // 找不到就直接失败，强迫这份数据里必须存在「强度≥4 且非小穴」的动作。
  assert.ok(_mouth, 'POSES 里必须存在强度≥4 的非小穴动作，用于验证深度判定只作用于小穴');
  assert.equal(internals.bodyDepthConflict(_narrow, _mouth), null, '非小穴部位不参与深度判定');
  assert.equal(internals.bodyDepthConflict(null, _doggy), null, '没有形态时恒放行');

  // 数值配置的 0 必须保留：`Number(x) || 默认值` 会把「关掉门槛」静默换回默认值
  assert.equal(internals.numOr(0, 50), 0, '配置成 0 必须保留 0');
  assert.equal(internals.numOr('0', 50), 0, '字符串 0 也要保留');
  assert.equal(internals.numOr(undefined, 50), 50, '缺失才用默认值');
  assert.equal(internals.numOr(null, 50), 50, 'null 用默认值');
  assert.equal(internals.numOr('', 50), 50, '空串用默认值');
  assert.equal(internals.numOr('abc', 50), 50, '非数字用默认值');
  assert.equal(internals.numOr(NaN, 50), 50, 'NaN 用默认值');
  assert.equal(internals.numOr(12, 50), 12, '正常数值原样返回');

  // 换形态后复查：原本成立的姿势必须被结束，并把名字回传给调用方
  const _k = 'selftest:bodyrecheck';
  const _st = internals.ensureState(_k);
  _st.values['性欲值'] = 100;
  internals.ensureAdult(_st);
  internals.switchBodyForm(_k, internals.bodyFormByName('饱满肥厚型'), { force: true });
  internals.switchPose(_k, _doggy, { force: true });
  assert.equal(internals.ensureAdult(internals.ensureState(_k)).currentPose, 'doggy', '后入应已开始');
  const _sw = internals.switchBodyForm(_k, _petite, { force: true });
  assert.equal(_sw.ok, true);
  assert.equal(_sw.endedPose, '后入', '换成更浅的形态要报告被结束的姿势');
  assert.equal(internals.ensureAdult(internals.ensureState(_k)).currentPose, '', '被判定吃不消的姿势必须被清空');
}

// ── 命令入口端到端：三条路径都必须把「姿势被迫结束」写进交给模型的旁白 ──
// 为什么非要走真实 hooks：前面那些断言只证明 switchBodyForm 返回值正确，
// 但「返回值有没有被三个命令入口用上」是另一回事——endedPose 曾经返回了却没人写进
// entry.text，状态已清空而模型仍接着旧姿势写。只有打真实钩子才测得到这一层。
const e2eCfg = {
  adultStateEnabled: true, lewdEnabled: true, bodyFormEnabled: true, posesEnabled: true,
  playsEnabled: true, hiddenEnabled: true, toysEnabled: true,
  ownerQQ: '10001', bodyFormCooldownSec: 0, poseSwitchCooldownSec: 20,
  poseLibidoGate: 0, playLibidoGate: 0, hiddenLibidoGate: 0, lewdTriggerLibido: 0, age: 24,
};
const registeredTools = [];
mod.setup({ config: () => e2eCfg, warn: () => {}, log: () => {}, registerTool: tool => {
  assert.equal(typeof tool.execute, 'function', `工具 ${tool.id} 必须符合宿主 execute(ctx, args) 注册接口`);
  registeredTools.push(tool.id);
}, on: () => {} });
assert.ok(registeredTools.length > 0, 'setup 应实际注册工具');
const _e2eKey = 'private:10001';
const _e2eState = internals.ensureState(_e2eKey);
_e2eState.values['性欲值'] = 100;
internals.ensureAdult(_e2eState);

// chatKeyFrom 读的是 ctx.userId（不是 senderId），漏了会退成 private:unknown，
// 于是 isOwnerChat 判非主人、所有分支静默不命中——测试就这样假绿过。
function fireHook(text) {
  const entry = { text, rawText: text, senderId: '10001' };
  const ctx = {
    kind: 'private', senderId: '10001', userId: '10001', triggerEntries: [entry],
    sender: { sendText: async () => {} },
    session: { sent: [] },
  };
  return mod.hooks['before-context'](ctx).then((r) => ({ reason: r?.reason, text: entry.text }));
}

// 编号入口：先选一个吃得住后入的形态，开始后入，再换到最浅的形态
assert.match((await fireHook('更换小穴 1')).text, /饱满肥厚/, '编号入口应切到第 1 种');
assert.equal((await fireHook('姿势 后入')).reason, 'pose-switch', '后入应能开始');
const _e2eA = await fireHook('更换小穴 8');
assert.match(_e2eA.text, /小巧成熟/, '编号入口应切到第 8 种');
assert.match(_e2eA.text, /后入.*停下/, '编号入口必须把被结束的姿势写进旁白');

// 名字入口：切回紧闭纤细，再试后入，应被深度门禁拦下
assert.match((await fireHook('换成紧闭纤细')).text, /紧闭纤细/, '名字入口应能认出形态');
assert.equal((await fireHook('姿势 后入')).reason, 'pose-gate', '紧闭纤细配后入必须被深度门禁拦下');

// 名字入口的中断同步：先换成深一点能吃的形态，开后入，再换成小巧成熟
await fireHook('换成饱满肥厚');
assert.equal((await fireHook('姿势 后入')).reason, 'pose-switch');
const _e2eB = await fireHook('换成小巧成熟');
assert.match(_e2eB.text, /后入.*停下/, '名字入口必须把被结束的姿势写进旁白');
assert.equal(internals.ensureAdult(internals.ensureState(_e2eKey)).currentPose, '', '冲突姿势必须真的被清空');

// 拦截原因必须精确到 body-depth：只断言 reason==='pose-gate' 是不够的——
// 性欲不够、冷却中、经期都会返回同一个 pose-gate，那条断言在门禁失效时照样能过。
{
  const st = internals.ensureAdult(internals.ensureState(_e2eKey));
  st.bodyForm = internals.bodyFormByName('紧闭纤细型').id;
  st.currentPose = '';
  st.lastPoseAt = 0;
  st.bodyFormAt = 0;
  const r = internals.switchPose(_e2eKey, internals.poseByName('后入'), { force: true });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'body-depth', '紧闭纤细配后入必须以 body-depth 拒绝，不是性欲或冷却');
  assert.equal(r.gate.form, '紧闭纤细');
  assert.equal(r.gate.pose, '后入');
  assert.ok(r.gate.overflow > 0, '要报告超出量');
}

// 随机入口（「随机」）：lastCard 为 body 时抽的是形态，同样要把被迫结束的姿势写进旁白。
// 「随机」不走 parseBodyFormCommand，走的是 matchesRandomQuery + randomPickByLastCard 那条链，
// 使用固定随机源，一次命中预期分支，同时核对消息与最终状态。
// 固定抽样，不靠重复运行碰运气；finally 确保失败时也恢复随机源。
{
  const originalRandom = Math.random;
  const originalCycleBlock = e2eCfg.cycleSexBlocked;
  const base = internals.bodyFormById('plump-thick');
  const selected = internals.bodyFormById('narrow-tight');
  const action = internals.POSES.find((p) => p.id === 'doggy');
  assert.ok(base && selected && action, '确定性测试所需数据必须存在');
  try {
    Math.random = () => 0;
    e2eCfg.cycleSexBlocked = false;
    const root = internals.ensureState(_e2eKey);
    root.values['性欲值'] = 100;
    const st = internals.ensureAdult(root);
    st.bodyForm = base.id;
    st.currentPose = '';
    st.lastCard = 'body';
    st.bodyFormAt = 0;
    st.lastPoseAt = 0;
    assert.equal((await fireHook(`姿势 ${action.name}`)).reason, 'pose-switch', '前置动作必须成功');
    assert.equal(internals.ensureAdult(internals.ensureState(_e2eKey)).currentPose, action.id);
    const r = await fireHook('随机');
    assert.equal(r.reason, undefined, '随机入口应继续模型处理');
    assert.match(r.text, /她自己挑了/, '必须命中随机入口');
    assert.ok(r.text.includes(selected.name), '固定抽样必须选中预期项目');
    assert.ok(r.text.includes(action.name) && r.text.includes('停下'), '消息必须记录中断');
    const after = internals.ensureAdult(internals.ensureState(_e2eKey));
    assert.equal(after.bodyForm, selected.id, '最终选择必须与消息一致');
    assert.equal(after.currentPose, '', '消息记录中断时后台状态必须清空');
  } finally {
    Math.random = originalRandom;
    if (originalCycleBlock === undefined) delete e2eCfg.cycleSexBlocked;
    else e2eCfg.cycleSexBlocked = originalCycleBlock;
  }
  assert.equal(Math.random, originalRandom, '测试结束必须恢复随机源');
}

// 零门槛：门槛设 0 时，性欲 32 必须能开始「指交」（自身 minLibido=30）。
// 这条专抓 `Number(x) || 50` 回归：那样 gate=0 会被静默当成 50，此处立刻失败。
// 之前端到端把性欲设成 100，即使门槛被误当成 50 也全绿，等于没测。
{
  const gk = 'selftest:gate0';
  const gs = internals.ensureState(gk);
  gs.values['性欲值'] = 32;
  internals.ensureAdult(gs);
  const fingering = internals.poseByName('指交');
  assert.ok(fingering && fingering.minLibido === 30, '指交的自身门槛应为 30');
  e2eCfg.poseLibidoGate = 0;
  assert.equal(internals.poseAvailable(fingering, gk).ok, true, '门槛 0 时性欲 32 应能开始指交');
  e2eCfg.poseLibidoGate = 50;
  const blocked = internals.poseAvailable(fingering, gk);
  assert.equal(blocked.ok, false, '门槛 50 时性欲 32 应被拦');
  assert.equal(blocked.code, 'libido');
  e2eCfg.poseLibidoGate = 0;
}
// 完整命令入口验证零配置：同一输入、同一初始状态，仅改变总门槛。
{
  const savedGate = e2eCfg.poseLibidoGate;
  const savedCycleBlock = e2eCfg.cycleSexBlocked;
  const action = internals.POSES.find((p) => p.id === 'fingering');
  const base = internals.bodyFormById('plump-thick');
  assert.ok(action && base, '入口测试所需数据必须存在');
  function resetCommandFixture() {
    const root = internals.ensureState(_e2eKey);
    root.values['性欲值'] = 32;
    const adult = internals.ensureAdult(root);
    adult.bodyForm = base.id;
    adult.currentPose = '';
    adult.lastPoseAt = 0;
  }
  try {
    e2eCfg.cycleSexBlocked = false;
    e2eCfg.poseLibidoGate = 0;
    resetCommandFixture();
    const allowed = await fireHook(`姿势 ${action.name}`);
    assert.equal(allowed.reason, 'pose-switch', '零配置应通过完整命令入口');
    assert.equal(internals.ensureAdult(internals.ensureState(_e2eKey)).currentPose, action.id, '成功消息必须对应实际状态更新');
    e2eCfg.poseLibidoGate = 50;
    resetCommandFixture();
    const denied = await fireHook(`姿势 ${action.name}`);
    assert.equal(denied.reason, 'pose-gate', '提高门槛后同一输入必须被拦截');
    assert.equal(internals.ensureAdult(internals.ensureState(_e2eKey)).currentPose, '', '失败命令必须保持空状态');
    const detail = internals.poseAvailable(action, _e2eKey);
    assert.equal(detail.code, 'libido', '对照组必须命中预期配置门槛');
    assert.equal(detail.need, 50, '对照组必须实际使用配置值');
  } finally {
    e2eCfg.poseLibidoGate = savedGate;
    if (savedCycleBlock === undefined) delete e2eCfg.cycleSexBlocked;
    else e2eCfg.cycleSexBlocked = savedCycleBlock;
  }
}
console.log('emotion-life selftest passed');