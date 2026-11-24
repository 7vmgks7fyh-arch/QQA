// 子宫档案 ↔ 情绪插件端到端：node test-womb-integration.mjs（临时数据目录）
import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qqa-womb-')); process.env.QQ_AGENT_DATA_DIR = dir;
const mod = await import('./index.js'); const i = mod.internals; const tools = new Map();
const cfg = { enabled: true, injectContext: true, cognitionEnabled: false, ownerQQ: 'test', adultStateEnabled: true, lewdEnabled: true, cycleEnabled: false, proactiveGreetings: false, thresholdAlerts: false, masturbEnabled: false, nsfwImageEnabled: false, galleryEnabled: false };
mod.setup({ config: () => cfg, registerTool: t => tools.set(t.id, t), log: () => {}, warn: m => { throw new Error('warn: ' + m); }, capability: () => undefined });
const womb = mod.providers['emotion.womb'];
const owner = 'private:test';
try {
  // 1. 控制台读写：欲望就是性欲值
  let r = womb({ op: 'get' });
  assert.equal(r.record.storage, 0);
  r = womb({ op: 'set', patch: { desire: 85, storage: 40, event: '控制台调整' } });
  assert.equal(r.record.storage, 40); assert.equal(r.record.desire, 85);
  assert.equal(Math.round(i.ensureState(owner).values['性欲值']), 85);
  assert.equal(r.record.events[0].text, '控制台调整');
  assert.equal(womb({ chatKey: 'private:other', op: 'get' }).error.includes('主人私聊'), true);

  // 2. QQ 里上报亲密（小穴、留在里面）→ 档案储存增加
  const ctx = { chatKey: owner, kind: 'private', userId: 'test', senderId: 'test', sessionId: 's1', triggerEntries: [{ text: '抱我', senderId: 'test', messageId: 'm1' }] };
  const rep = await tools.get('intimacy_report').execute(ctx, { zones: ['小穴'], acts: 1, orgasms: 1, inside: true });
  assert.ok(!rep.isError, rep.content);
  r = womb({ op: 'get' });
  assert.ok(Math.abs(r.record.storage - (40 + 22)) < 0.5, 'confirmed deposit adds only the deposit, not her response: ' + r.record.storage);
  assert.match(r.record.events[0].text, /已确认对方留在前侧内部/);
  assert.match(rep.content, /正处在高潮峰值/);
  // 外射：只记体感
  i.ensureState(owner).values['性欲值'] = 90;
  const before = womb({ op: 'get' }).record.storage;
  await tools.get('intimacy_report').execute(ctx, { zones: ['小穴'], inside: false });
  assert.ok(Math.abs(womb({ op: 'get' }).record.storage - before) < 0.5);

  // 3. 主人私聊提示词里能感受到；群聊没有
  const messages = [{ role: 'system', content: 'fixture' }, { role: 'user', content: '在干嘛' }];
  await mod.hooks['before-context'](ctx); await mod.hooks['before-llm-messages']({ ...ctx, messages });
  const injected = messages.map(m => m.content).join('\n');
  assert.match(injected, /【子宫体感——仅主人私聊】/);
  const group = { chatKey: 'group:1', kind: 'group', userId: 'test', senderId: 'test', sessionId: 'g1', triggerEntries: [{ text: '在干嘛', senderId: 'test', messageId: 'g1' }] };
  const gm = [{ role: 'system', content: 'fixture' }, { role: 'user', content: '在干嘛' }];
  await mod.hooks['before-context'](group); await mod.hooks['before-llm-messages']({ ...group, messages: gm });
  assert.doesNotMatch(gm.map(m => m.content).join('\n'), /子宫体感/);

  // 4. 成人状态关闭：提示词与写入都停
  cfg.adultStateEnabled = false;
  assert.ok(womb({ op: 'get' }).error);
  const off = [{ role: 'system', content: 'fixture' }, { role: 'user', content: '在干嘛' }];
  await mod.hooks['before-llm-messages']({ ...ctx, sessionId: 's2', messages: off });
  assert.doesNotMatch(off.map(m => m.content).join('\n'), /子宫体感/);
  cfg.adultStateEnabled = true;

  // 5. 档案动画一轮 → 储存 +8
  const s0 = womb({ op: 'get' }).record.storage;
  const anim = mod.providers['emotion.bio-archive']({ chatKey: owner, eventId: 'bio-archive:t:1' });
  assert.ok(anim.values.storage >= s0 + 7.5, 'archive round adds storage');
  // 6. 模拟模型按语境选工具；收到原话本身不排队播放。
  const messageCtx = (text, c = ctx) => ({ ...c, sessionId: 'cmd-' + text, triggerEntries: [{ text, senderId: 'test', messageId: 'cmd-' + text }] });
  const say = (text, c = ctx) => mod.hooks['before-context'](messageCtx(text, c));
  const frontControl = tools.get('womb_live_control');
  assert.ok(frontControl);
  const front = (quote, args, c = ctx) => frontControl.execute(messageCtx(quote, c), { ...args, quote });
  const guard = mod.providers['tool.guard'];
  const frontToolId = 'emotion-life__womb_live_control';
  assert.equal(guard({ toolId: frontToolId, context: ctx }), true);
  assert.equal(guard({ toolId: frontToolId, context: group }).ok, false);
  const seq0 = womb({ op: 'live' }).seq;
  for (const text of ['从后面插进去是说方向吗？', '插进去，慢一点', '快点', '射了']) await say(text);
  assert.equal(womb({ op: 'live' }).seq, seq0, '旧口令和讨论都不能在模型前触发动画');
  const start = '档案上那段前侧动画，可以按最慢的节奏开始了';
  assert.ok((await front(start, { action: 'insert' }, group)).isError);
  assert.ok((await front(start, { action: 'insert' }, { ...ctx, userId: 'other', senderId: 'other' })).isError);
  assert.ok((await front(start, { action: 'insert' }, { ...ctx, session: { proactive: true } })).isError);
  assert.ok((await frontControl.execute(messageCtx('我只是问问'), { action: 'insert', quote: start })).isError);
  assert.ok((await front('再快一些', { action: 'speed', speed: 1.5 })).isError, 'idle cannot change speed');
  assert.ok((await front(start, { action: 'insert', speed: 3 })).isError, 'unsupported speed rejected');
  assert.equal(womb({ op: 'live' }).seq, seq0);
  assert.ok(!(await front(start, { action: 'insert', speed: 0.6 })).isError);
  assert.ok(!(await front('可以比刚才再加一档', { action: 'speed', speed: 1 })).isError);
  assert.ok(!(await say('停下了'))?.handled, 'generic stop text reaches the model');
  const finish = '刚才留在前侧里面的那次，现在同步到档案上吧';
  assert.ok(!(await front(finish, { action: 'cum' })).isError);
  assert.match((await front(finish, { action: 'cum' })).content, /不重复/);
  const lv = womb({ op: 'live', after: seq0 });
  assert.deepEqual(lv.commands.map(c => [c.action, c.speed, c.source]), [['insert', 0.6, 'chat'], ['speed', 1, 'chat'], ['cum', 1, 'chat']]);
  assert.equal(lv.live.state, 'release');
  const btn = womb({ op: 'command', command: { action: 'stop' } });
  assert.equal(btn.live.state, 'idle');
  assert.equal(womb({ op: 'live', after: lv.seq }).commands[0].source, 'console');

  // 后穴使用真实姿势上报入口；状态、变速、停止都不串到子宫档案。
  i.ensureState(owner).values['性欲值'] = 100;
  const rearStart = await tools.get('pose_report').execute(ctx, { pose: 'anal' });
  assert.ok(rearStart.ok, rearStart.content);
  const promptFor = async (c = ctx) => {
    const msgs = [{ role: 'system', content: 'fixture' }, { role: 'user', content: '现在怎么样？' }];
    await mod.hooks['before-llm-messages']({ ...c, messages: msgs });
    return msgs.map(m => m.content).join('\n');
  };
  assert.match(await promptFor(), /【后穴体感——仅主人私聊】进行中。刚开始/);
  assert.match(await promptFor(), /【我的身体与对话指代】.*外阴、阴道、宫颈和子宫是不同部位/);
  assert.match(await promptFor(), /不要求口令或重复部位名/);
  const controller = tools.get('rear_body_control');
  const adjust = async (quote, action, c = ctx) => {
    const turn = messageCtx(quote, c);
    await mod.hooks['before-context'](turn);
    return controller.execute(turn, { action, quote }); // 模拟模型从自然原话选中的动作。
  };
  assert.ok(!(await adjust('节奏可以稍微提一点了', 'faster')).isError);
  assert.match(await promptFor(), /进行中，当前节奏快。刚加快/);
  assert.equal(guard({ toolId: 'emotion-life__rear_body_control', context: ctx }), true);
  assert.equal(guard({ toolId: 'emotion-life__rear_body_control', context: group }).ok, false);
  assert.ok((await adjust('让我缓口气', 'pause', group)).isError);
  assert.match(await promptFor(), /进行中，当前节奏快/);
  assert.doesNotMatch(await promptFor(group), /后穴体感/);
  assert.doesNotMatch(await promptFor(group), /我的身体与对话指代/);
  assert.ok((await controller.execute(messageCtx('刚才是在举例'), { action: 'pause', quote: '让我缓口气' })).isError);
  assert.ok(!(await say('停一下'))?.handled, '旧的姿势指令不能抢先结束后穴互动');
  assert.equal(i.ensureState(owner).adult.currentPose, 'anal');
  const pauseQuote = '先停一下，我想缓口气';
  assert.ok(!(await adjust(pauseQuote, 'pause')).isError);
  assert.match(await promptFor(), /暂停中。刚暂停/);
  assert.match((await controller.execute(messageCtx(pauseQuote), { action: 'stop', quote: pauseQuote })).content, /不重复/);
  assert.ok(!(await adjust('好了，可以接着来了', 'resume')).isError);
  assert.match(await promptFor(), /进行中，当前节奏快。刚继续/);
  assert.ok(!(await adjust('今天就到这儿吧', 'stop')).isError);
  assert.match(await promptFor(), /恢复中。刚停止/);
  assert.equal(i.ensureState(owner).adult.currentPose, '');
  assert.equal(womb({ op: 'live' }).seq, btn.seq);

  i.ensureState(owner).values['性欲值'] = 100;
  const rearToy = await tools.get('toy_use').execute(ctx, { toy: 'plug', minutes: 1 });
  assert.ok(!rearToy.isError, rearToy.content);
  assert.match(await promptFor(), /换姿势时一下变得清楚/);
  const rear = i.ensureState(owner).adult.rearBody;
  const { rearState } = await import('./rear-body-state.mjs');
  assert.equal(rearState({ rearBody: rear }, rear.until).phase, 'recovery');
  assert.equal(rearState({ rearBody: rear }, rear.until + 120_000), null);
  assert.ok(womb({ op: 'command', command: { action: 'insert' } }).ok);
  assert.match(await promptFor(), /前侧动画进行中；后侧互动进行中/);
  assert.ok(!(await adjust('后面先缓一缓，前面保持就好', 'pause')).isError);
  assert.match(await promptFor(), /前侧动画进行中；后侧已暂停/);
  assert.ok(!(await front('前面稍微降一档，后面先保持刚才那样', { action: 'speed', speed: 0.6 })).isError);
  assert.equal(womb({ op: 'live' }).live.speed, 0.6);
  assert.match(await promptFor(), /前侧动画进行中；后侧已暂停/);

  {
    const gesture = tools.get('body_gesture_update');
    const kiss = (quote, args) => gesture.execute(messageCtx(quote), { kind: 'kiss', ...args, quote });
    const beforeKiss = womb({ op: 'live' });
    const rearBeforeKiss = JSON.stringify(i.ensureState(owner).adult.rearBody);
    const light = await kiss('前面继续，我们把嘴唇贴在一起', { action: 'hold', place: 'lips', role: 'mutual' });
    assert.match(light.content, /嘴唇仍在接吻，前侧另有进行中的动作/);
    assert.doesNotMatch(light.content, /舌尖有接触|双方的唾液已有接触|她已吞咽/);
    const deep = await kiss('我们的舌尖互相碰到，口水也碰到一起了', { action: 'adjust', kiss: { tongue: 'tip', saliva: 'mutual' } });
    assert.match(deep.content, /舌尖有接触.*双方的唾液已有接触/);
    assert.doesNotMatch(deep.content, /她已吞咽|双方都已吞咽/);
    assert.match(await promptFor(), /【同时发生】嘴唇仍在接吻，前侧另有进行中的动作/);
    const lipsOnly = await kiss('舌尖退开了，嘴唇还贴着', { action: 'adjust', kiss: { tongue: 'none' } });
    assert.match(lipsOnly.content, /只保留嘴唇的贴合.*【说话受限】/s);
    const stop = await kiss('嘴唇分开后她咽了一下，前面不要停', { action: 'stop', kiss: { swallow: 'self' } });
    assert.match(stop.content, /亲吻：已结束.*她已吞咽/);
    assert.match(stop.content, /湿意可以短暂留在唇边/);
    assert.doesNotMatch(stop.content, /【说话受限】|舌尖有接触/);
    assert.equal(womb({ op: 'live' }).seq, beforeKiss.seq);
    assert.equal(JSON.stringify(i.ensureState(owner).adult.rearBody), rearBeforeKiss);
    assert.ok(!(await front('只把前面那段动画停掉', { action: 'stop' })).isError);
    assert.ok(!(await adjust('后面可以继续了', 'resume')).isError);
    const rearKiss = await kiss('保持后面的动作，转过脸接吻，舌头还贴着，她能感觉到我的口水', { action: 'hold', place: 'lips', kiss: { tongue: 'deep', saliva: 'partner' } });
    assert.match(rearKiss.content, /已确认舌头继续接触.*已察觉对方带来的湿意/);
    assert.match(rearKiss.content, /嘴唇仍在接吻，后侧另有进行中的动作/);
    assert.ok(!(await adjust('后面先停一下，继续亲', 'pause')).isError);
    const kissOnly = await promptFor();
    assert.match(kissOnly, /亲吻：仍在持续.*【说话受限】/s);
    assert.doesNotMatch(kissOnly, /【同时发生】/);
    assert.ok(!(await kiss('现在分开嘴唇', { action: 'stop' })).isError);
    assert.ok((await kiss('只是亲一下脸颊', { action: 'touch', place: 'cheek', kiss: { tongue: 'tip' } })).isError);
    assert.doesNotMatch(await promptFor(group), /双方的唾液|【同时发生】/);
  }
  cfg.adultStateEnabled = false;
  assert.ok((await front(start, { action: 'insert' })).isError);
  assert.doesNotMatch(await promptFor(), /后穴体感/);
  assert.doesNotMatch(await promptFor(), /我的身体与对话指代/);

  // General touch feedback works in ordinary private chat and keeps body parts independent.
  const touchTool = tools.get('body_touch_update');
  const touch = (quote, args, context = ctx) => touchTool.execute(messageCtx(quote, context), { ...args, quote });
  assert.ok(!(await touch('我还牵着你的左手', { zone: '手', action: 'hold', side: 'left' })).isError);
  await say('（首页点击互动）我轻轻点击了你的右肩。请自然回应。');
  let bodyPrompt = await promptFor();
  assert.match(bodyPrompt, /左侧手：仍有接触/);
  assert.match(bodyPrompt, /右侧肩膀：刚有一次接触/);
  await say('如果我碰你的脚背，你会觉得凉吗？');
  assert.doesNotMatch(await promptFor(), /足部：/);
  assert.ok((await touch('我松开了你的手', { zone: '手', action: 'stop' }, group)).isError);
  assert.ok((await touchTool.execute(messageCtx('我只是问你冷不冷'), { zone: '手', action: 'stop', quote: '我松开了你的手' })).isError);
  assert.ok(!(await touch('我把手劲放轻了些', { zone: '手', action: 'adjust', cue: 'lighter' })).isError);
  assert.match(await promptFor(), /左侧手：仍有接触，刚有变化（力度放轻）/);
  assert.ok(!(await touch('我松开了你的手', { zone: '手', action: 'stop' })).isError);
  bodyPrompt = await promptFor();
  assert.match(bodyPrompt, /左侧手：接触已停止，只剩余感/);
  assert.match(bodyPrompt, /右侧肩膀：刚有一次接触/);
  assert.doesNotMatch(await promptFor(group), /实时触感/);

  // Existing pose/toy paths update the touched part without contaminating unrelated archives.
  cfg.adultStateEnabled = true;
  i.ensureState(owner).values['性欲值'] = 100;
  const neck = await tools.get('pose_report').execute(ctx, { pose: 'neck-bite' });
  assert.ok(neck.ok, neck.content);
  assert.match(await promptFor(), /颈部：仍有接触/);
  const eye = await tools.get('toy_use').execute(ctx, { toy: 'blindfold', minutes: 1 });
  assert.ok(!eye.isError, eye.content);
  bodyPrompt = await promptFor();
  assert.match(bodyPrompt, /眼睛：仍有接触/);
  assert.doesNotMatch(bodyPrompt, /耳：仍有接触/);
  const { contactNote } = await import('./body-contact.mjs');
  const bodyState = i.ensureState(owner);
  const toyUntil = bodyState.bodyContacts['眼睛'].toy.until;
  assert.match(contactNote(bodyState, '眼睛', toyUntil), /逐渐消退的余感/);
  assert.equal(contactNote(bodyState, '眼睛', toyUntil + 60_000), '');

  // Same-turn tool feedback and later private prompts agree about speech and contact.
  cfg.poseSwitchCooldownSec = 0;
  cfg.voiceEnabled = true;
  bodyState.values['性欲值'] = 100;
  const poseTool = tools.get('pose_report');
  const voiceTool = tools.get('voice_moan');
  // Empty text exercises the restriction check without sending or synthesizing audio.
  const voiceCheck = () => voiceTool.execute(ctx, { text: '' });
  const mouth = await poseTool.execute(messageCtx('她开始用嘴帮我'), { pose: 'blowjob' });
  assert.ok(mouth.ok, mouth.content);
  assert.match(mouth.content, /下颌.*\n【说话受限】/);
  assert.match(await promptFor(), /【说话受限】/);
  assert.doesNotMatch(await promptFor(group), /【说话受限】/);
  assert.match((await voiceCheck()).content, /嘴仍被占用/);
  const { mouthSpeechLimited } = await import('./body-contact.mjs');
  assert.equal(mouthSpeechLimited(bodyState, bodyState.bodyContacts['口'].pose.until), false, 'expired contact does not restrict speech');
  const still = await touch('先别动，保持这样就行', { zone: '口', action: 'pause' });
  assert.match(still.content, /动作暂停，仍有接触.*【说话受限】/s);
  const open = await touch('松开一下，我想听你说句话', { zone: '口', action: 'pause', releaseContact: true });
  assert.match(open.content, /已暂时松开/);
  bodyPrompt = await promptFor();
  assert.doesNotMatch(bodyPrompt, /【说话受限】|当前正在进行：💄口交/);
  assert.match((await voiceCheck()).content, /语音内容为空/);
  const resumed = await touch('好了，可以接着刚才的', { zone: '口', action: 'resume' });
  assert.match(resumed.content, /【说话受限】/);
  const hand = await poseTool.execute(messageCtx('她松开嘴，改用手帮我'), { pose: 'handjob' });
  assert.ok(hand.ok, hand.content);
  assert.match(hand.content, /掌心.*指腹.*手腕/);
  assert.doesNotMatch(await promptFor(), /【说话受限】/);
  const eased = await touch('手上稍微轻一点', { zone: '手', action: 'adjust', cue: 'lighter' });
  assert.match(eased.content, /力度放轻.*主动握持/);
  const end = await tools.get('pose_console').execute(ctx, { action: 'end' });
  assert.ok(!end.isError, end.content);
  bodyPrompt = await promptFor();
  assert.match(bodyPrompt, /掌心余温/);
  assert.doesNotMatch(bodyPrompt, /这是她在主动握持/);

  // Speech restriction from a device follows the actual contact or worn record.
  bodyState.values['性欲值'] = 100;
  const lip = await tools.get('toy_use').execute(ctx, { toy: 'lip', minutes: 1 });
  assert.match(lip.content, /【说话受限】/);
  assert.ok(!(await touch('把嘴上的东西拿掉了', { zone: '口', action: 'stop' })).isError);
  const wear = tools.get('worn_items');
  assert.match((await wear.execute(ctx, { action: 'wear', name: '口枷', position: '嘴里' })).content, /【说话受限】/);
  assert.match((await wear.execute(ctx, { action: 'update', name: '口枷', power: 'off' })).content, /【说话受限】/);
  assert.ok((await wear.execute(ctx, { action: 'remove', name: '口枷' })).ok);
  assert.doesNotMatch(await promptFor(), /【说话受限】/);
  cfg.adultStateEnabled = false;
  assert.doesNotMatch(await promptFor(), /眼睛：仍有接触/);

  // Ordinary gestures use the same private-chat context even with adult mode off.
  const gestureTool = tools.get('body_gesture_update');
  assert.ok(gestureTool);
  const gesture = (quote, args, c = ctx) => gestureTool.execute(messageCtx(quote, c), { ...args, quote });
  const gestureStateBeforeQuestion = JSON.stringify(bodyState.bodyGestures);
  await say('如果从背后搂住我，你会觉得怎样？');
  assert.equal(JSON.stringify(bodyState.bodyGestures), gestureStateBeforeQuestion);
  assert.ok((await gesture('我从背后把你揽过来', { kind: 'hug', action: 'hold', role: 'receive', place: 'behind' }, group)).isError);
  assert.ok((await gestureTool.execute(messageCtx('在聊晚饭'), { kind: 'hug', action: 'hold', quote: '我从背后把你揽过来' })).isError);
  const hugQuote = '我从背后把你揽过来，手臂还环着你';
  assert.match((await gesture(hugQuote, { kind: 'hug', action: 'hold', role: 'receive', place: 'behind' })).content, /拥抱：仍在持续 · 对方对她 · 身后/);
  assert.match((await gesture(hugQuote, { kind: 'hug', action: 'stop' })).content, /已记录/);
  const lifted = await gesture('我托着你腿弯，脚已经离开地板了', { kind: 'lift', action: 'hold', role: 'receive', place: 'thighs' });
  assert.match(lifted.content, /抱起与承托：仍在持续 · 对方对她 · 腿弯/);
  assert.match(lifted.content, /足底失去原支撑/);
  assert.match((await gesture('我把你托得稳一些', { kind: 'lift', action: 'adjust', cue: 'steadier' })).content, /刚有调整.*承托更稳/);
  assert.match((await gesture('我慢慢把你放回沙发，手还搂着你', { kind: 'lift', action: 'stop' })).content, /抱起与承托：已结束/);
  assert.match(await promptFor(), /拥抱：仍在持续/);
  assert.doesNotMatch(await promptFor(group), /抱起与承托|拥抱：仍在持续/);

  const cheek = await gesture('在你脸颊上亲了一下', { kind: 'kiss', action: 'touch', role: 'receive', place: 'cheek' });
  assert.match(cheek.content, /亲吻：刚发生一次.*脸颊/);
  assert.doesNotMatch(cheek.content, /【说话受限】/);
  assert.match((await gesture('我们的嘴唇还贴在一起', { kind: 'kiss', action: 'hold', role: 'mutual', place: 'lips' })).content, /【说话受限】/);
  assert.match(await promptFor(), /【说话受限】/);
  assert.match((await gesture('嘴唇分开了，继续靠着就好', { kind: 'kiss', action: 'stop' })).content, /亲吻：已结束/);
  assert.doesNotMatch(await promptFor(), /【说话受限】/);
  const lean = await gesture('你把头靠在我肩上，还没抬起来', { kind: 'lean', action: 'hold', role: 'give', place: 'shoulder' });
  assert.match(lean.content, /依靠：仍在持续 · 她对对方 · 肩上/);
  const { gestureNote } = await import('./body-contact.mjs');
  assert.match(gestureNote(bodyState, 'lean', bodyState.bodyGestures.lean.until), /只作余感/);

  // A pose from behind has its own weight distribution and does not start rear activity or the archive animation.
  cfg.adultStateEnabled = true;
  bodyState.values['性欲值'] = 100;
  const beforeDirection = womb({ op: 'live' }).seq;
  const beforeRear = JSON.stringify(bodyState.adult.rearBody);
  const fromBehind = await poseTool.execute(messageCtx('她撑好，方向从身后来'), { pose: 'doggy' });
  assert.ok(fromBehind.ok, fromBehind.content);
  assert.match(fromBehind.content, /【姿势与受力】后入.*膝盖.*方向/);
  assert.match(await promptFor(), /【姿势与受力】后入/);
  assert.equal(womb({ op: 'live' }).seq, beforeDirection);
  assert.equal(JSON.stringify(bodyState.adult.rearBody), beforeRear);
  assert.ok(!(await tools.get('pose_console').execute(ctx, { action: 'end' })).isError);
  assert.doesNotMatch(await promptFor(), /【姿势与受力】后入/);

  // An actual reaction is independent of desire, archive storage, and other people's actions.
  const reactionTool = tools.get('intimate_reaction_update');
  assert.ok(reactionTool);
  const react = (quote, args, c = ctx) => reactionTool.execute(messageCtx(quote, c), { ...args, quote });
  const { climaxPhase, intimateReactionNotes } = await import('./intimate-reactions.mjs');
  const adult = bodyState.adult;
  const peakBefore = JSON.stringify(adult.intimateReactions?.peak);
  const qtyBefore = adult.orgasms;
  const archived = womb({ op: 'get' }).record.storage;
  await say('要是有一天你高潮了，会不会一下子说不清？');
  assert.equal(JSON.stringify(adult.intimateReactions?.peak), peakBefore);
  assert.ok((await react('她那里变得发痒', { signal: 'tingle' }, group)).isError);
  assert.ok((await reactionTool.execute(messageCtx('吃什么晚饭'), { signal: 'release', quote: '她刚刚喷液了' })).isError);
  assert.match((await react('她感觉外侧一阵发麻', { signal: 'tingle', place: 'outer' })).content, /局部感觉：外侧/);
  assert.match((await react('她自己察觉一点湿意慢慢往下移', { signal: 'flow' })).content, /润滑液有流动感/);
  assert.doesNotMatch(intimateReactionNotes(adult), /一次自身喷液/);
  assert.match((await react('她感觉有一下突然涌出去，那是她自己的', { signal: 'release' })).content, /一次自身喷液/);
  assert.equal(JSON.stringify(adult.intimateReactions?.peak), peakBefore);
  assert.equal(adult.orgasms, qtyBefore);
  assert.ok(Math.abs(womb({ op: 'get' }).record.storage - archived) < 0.5);
  assert.ok(!(await react('外侧那阵微痒已经缓下来了', { signal: 'tingle', action: 'ease' })).isError);
  assert.doesNotMatch(intimateReactionNotes(adult), /局部感觉/);

  const peakQuote = '刚才她已经到了顶点，半句话都没能说完';
  assert.match((await react(peakQuote, { signal: 'peak' })).content, /呼吸可能打断半句话/);
  assert.match((await react(peakQuote, { signal: 'peak' })).content, /已记录/);
  assert.equal(adult.orgasms, qtyBefore + 1);
  assert.match(await promptFor(), /【亲密体感——仅在本轮语境相关时使用】/);
  assert.doesNotMatch(await promptFor(group), /【亲密体感|正处在高潮峰值/);
  assert.match((await voiceTool.execute(ctx, { text: '这是一段在峰值时不适合直接发送的完整长句，所以测试会在合成前返回。' })).content, /峰值时长句/);
  const during = adult.intimateReactions.peak;
  assert.equal(climaxPhase(adult, during.until - 1), 'peak');
  assert.match(intimateReactionNotes(adult, during.until), /高潮已经过去.*话可以慢慢说完整/);
  assert.equal(climaxPhase(adult, during.until + 120_000), '');
  bodyState.values['性欲值'] = 100;
  const noDeposit = await tools.get('intimacy_report').execute(messageCtx(peakQuote), { zones: ['小穴'], orgasms: 1 });
  assert.ok(!noDeposit.isError, noDeposit.content);
  assert.equal(adult.orgasms, qtyBefore + 1, 'structured reports in the same turn do not double-count the peak');
  assert.ok(Math.abs(womb({ op: 'get' }).record.storage - archived) < 0.5, 'omitting inside never deposits');
  assert.equal(adult.intimateReactions.peak.at, during.at);

  // Track the partner's completed event and each location independently.
  const partnerTool = tools.get('intimate_partner_contact');
  assert.ok(partnerTool);
  const partner = (quote, args, c = ctx) => partnerTool.execute(messageCtx(quote, c), { ...args, quote });
  const { partnerContactNote, partnerMouthHeld } = await import('./partner-contact.mjs');
  const beforePartner = womb({ op: 'live' });
  const partnerStateBefore = JSON.stringify(adult.partnerContact);
  await say('快要射了，换成用嘴接住可以吗？');
  assert.equal(JSON.stringify(adult.partnerContact), partnerStateBefore);
  assert.ok((await partner('已经到了她嘴里', { site: 'mouth', steps: ['arrive'] }, group)).isError);
  assert.ok((await partnerTool.execute(messageCtx('我们聊晚饭'), { site: 'face', steps: ['arrive'], quote: '落在她脸上' })).isError);
  assert.ok((await partner('我说她吞完了', { site: 'rear', steps: ['swallow_all'] })).isError);

  bodyState.values['性欲值'] = 100;
  cfg.poseSwitchCooldownSec = 60;
  assert.ok((await poseTool.execute(messageCtx('她正在用手帮我'), { pose: 'handjob' })).ok);
  const switchQuote = '她已经松开手，改成用嘴接了';
  assert.ok((await poseTool.execute(messageCtx(switchQuote), { pose: 'blowjob', quote: switchQuote })).ok);
  assert.equal(adult.currentPose, 'blowjob');
  assert.equal(JSON.stringify(adult.partnerContact), partnerStateBefore, 'confirmed pose switch is not a confirmed release');
  assert.ok(!(await tools.get('pose_console').execute(ctx, { action: 'end' })).isError);
  const mouthArrival = '这一次明确是在嘴里，量比较多';
  assert.match((await partner(mouthArrival, { site: 'mouth', steps: ['arrive'], amount: 'large' })).content, /口中.*明确是较多.*口中暂有留存/);
  assert.doesNotMatch(partnerContactNote(adult, 'mouth'), /有一部分从嘴角流出|已确认吞完/);
  assert.match((await voiceCheck()).content, /嘴仍被占用/);
  const firstHeld = adult.partnerContact.mouth.heldUntil;
  assert.match((await partner(mouthArrival, { site: 'mouth', steps: ['arrive'] })).content, /同一项变化已记录/);
  assert.equal(adult.partnerContact.mouth.heldUntil, firstHeld);
  assert.equal(partnerMouthHeld(adult, firstHeld), false, 'unknown outcome does not become a permanent speech restriction');
  assert.match((await partner('她先吞了一小部分，有些从嘴角流出来', { site: 'mouth', steps: ['swallow_some', 'spill'] })).content, /已吞下部分.*有一部分从嘴角流出/);
  assert.equal(partnerMouthHeld(adult), true, 'partial swallow and spill do not establish that the mouth is clear');
  assert.match((await partner('她把嘴里余下的也吞了', { site: 'mouth', steps: ['swallow_all'] })).content, /已确认吞完/);
  assert.equal(partnerMouthHeld(adult), false);
  assert.match((await partner('她脸颊上也还有一点', { site: 'face', steps: ['arrive'], point: 'cheek' })).content, /脸上 · 脸颊/);
  assert.match((await partner('顺着脸流到了她的下巴', { site: 'face', steps: ['drip'], point: 'chin' })).content, /脸上 · 下巴.*有局部流动/);
  assert.match((await partner('刚才她用手帮我时我已经射了，我没看清落哪儿', { site: 'unknown', steps: ['arrive'] })).content, /落点未明/);
  assert.match((await partner('另一回是在她掌心', { site: 'hand', steps: ['arrive'], point: 'palm' })).content, /手上 · 掌心/);
  assert.match((await partner('另外还有一次明确是在后侧里面', { site: 'rear', steps: ['arrive'] })).content, /后侧内部/);
  assert.match((await partner('后来从后侧流出了一点', { site: 'rear', steps: ['leak'] })).content, /后侧内部.*有一部分从这一处流出/);
  assert.match(await promptFor(), /【对方的体液与结束后的变化】/);
  assert.doesNotMatch(await promptFor(group), /【对方的体液与结束后的变化】/);
  assert.equal(womb({ op: 'live' }).seq, beforePartner.seq);
  assert.ok(Math.abs(womb({ op: 'live' }).storage - beforePartner.storage) < 0.5, 'mouth, face, hand, rear and unknown never alter storage');
  assert.equal(adult.orgasms, qtyBefore + 1, 'partner events are not the character’s own climax');

  const frontArrival = '这次确定留在前侧内部，量比较多';
  assert.match((await partner(frontArrival, { site: 'front', steps: ['arrive'], amount: 'large' })).content, /前侧内部.*明确是较多/);
  assert.doesNotMatch(partnerContactNote(adult, 'front'), /有一部分从这一处流出/);
  const frontDeposit = womb({ op: 'live' });
  assert.ok(Math.abs(frontDeposit.storage - beforePartner.storage - 22) < 0.5);
  assert.equal(frontDeposit.seq, beforePartner.seq, 'ordinary report does not force animation');
  assert.ok(!(await front(frontArrival, { action: 'cum' })).isError);
  bodyState.values['性欲值'] = 100;
  assert.ok(!(await tools.get('intimacy_report').execute(messageCtx(frontArrival), { zones: ['小穴'], inside: true })).isError);
  assert.ok(Math.abs(womb({ op: 'live' }).storage - frontDeposit.storage) < 0.5, 'same message writes once across all three paths');
  assert.match((await partner('换过体位以后，从前侧流出来一点', { site: 'front', steps: ['leak'] })).content, /前侧内部.*有一部分从这一处流出/);
  assert.match(partnerContactNote(adult, 'rear'), /后侧内部.*有一部分从这一处流出/);
  assert.ok(!(await partner('她把脸颊擦干净了', { site: 'face', steps: ['clear'] })).isError);
  assert.match(partnerContactNote(adult, 'face'), /已确认这处余留被清理/);
  bodyState.values['性欲值'] = 100;
  assert.ok((await poseTool.execute(messageCtx('开始新的前侧姿势'), { pose: 'doggy' })).ok);
  assert.ok(!(await tools.get('pose_console').execute(ctx, { action: 'end' })).isError);
  assert.ok(Math.abs(womb({ op: 'live' }).storage - frontDeposit.storage) < 0.5, 'ending a pose alone does not record a deposit');
  cfg.adultStateEnabled = false;
  assert.ok((await react('她有点湿意', { signal: 'wet' })).isError);
  assert.ok((await partner('这一回落在她脸上', { site: 'face', steps: ['arrive'] })).isError);
  console.log('test-womb-integration: all passed');
} finally { mod.dispose(); fs.rmSync(dir, { recursive: true, force: true }); }
