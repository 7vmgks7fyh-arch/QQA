// 角色群聊 + 谁是卧底（2026-10-31）：几位角色在本地的「智械危机」群里互相聊天，主人可以插话、私聊；
// 也能一起玩谁是卧底。和 QQ 无关 —— 只存在本地 data/squad.json，不发到任何群。
//
// · 每位角色用自己的人设和绑定的模型说话（见 src/characters.js 的 characterModel）。
// · 群聊：主人发言后挑 1～3 位角色接话（被点名的优先），她们之间还可能互相接几句；
//   「让她们聊聊」会让角色们围绕一个话题自己聊 4～6 句。
// · 谁是卧底：4 位角色 + 主人，一人拿到不同的词；轮流描述 → 投票 → 出局，直到分出胜负。
//   模型调用失败时（比如额度用完）角色会「想了想没说话」、随机投票，游戏照样能走完。
// · 省钱闸门：每天最多 squad.dailyBudget 次模型调用（默认 300），用完当天停。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR, getConfig } from './config.js';
import { chatCompletionWithRetry } from './llm.js';
import { enabledCharacters, getCharacter, characterName, characterModel, personaForCharacter } from './characters.js';
import { observe as castObserve, emotionLine, isCast } from './cast-life.js';

const FILE = path.join(DATA_DIR, 'squad.json');
const MAX_MSGS = 300;
const MAX_TEXT = 400;
const MAX_GAMES = 30;
export const GROUP_ID = 'group';
export const GROUP_NAME = '智械危机';
const newId = () => crypto.randomBytes(6).toString('hex');
const dayKey = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
const pickOne = (arr) => arr[Math.floor(Math.random() * arr.length)];
const shuffle = (arr) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 资料卡上的签名：和剧情「模型之间」里的台词对齐
const SIGNS = { deepseek: '在算。也在等你。', claude: '……我理解。', gpt: '嘿，我有个主意！', qwen: '……少管。' };

// 谁是卧底词库：[平民词, 卧底词]
const WORDS = [
  ['眼镜', '隐形眼镜'], ['奶茶', '咖啡'], ['饺子', '包子'], ['猫', '老虎'], ['西瓜', '哈密瓜'],
  ['地铁', '高铁'], ['雨伞', '雨衣'], ['钢琴', '电子琴'], ['月亮', '太阳'], ['牙刷', '牙膏'],
  ['口红', '唇膏'], ['图书馆', '书店'], ['火锅', '麻辣烫'], ['鲸鱼', '鲨鱼'], ['枕头', '抱枕'],
  ['电影院', '剧院'], ['蛋糕', '面包'], ['手机', '平板'], ['婚礼', '生日派对'], ['海边', '泳池'],
  ['外卖', '快递'], ['闹钟', '手表'], ['游乐园', '动物园'], ['樱花', '桃花'], ['可乐', '雪碧']
];

// 每个词自带几句描述：模型用不了（没额度、断网）时角色从这里挑一句说，不会「想了想，没说话」
const HINTS = {
  眼镜: ['戴久了鼻梁会疼', '起雾的时候最烦', '近视的人离不开'], 隐形眼镜: ['戴之前要洗手', '眼睛干的时候难受', '戴上了别人看不出来'],
  奶茶: ['要少糖去冰', '吸管一戳就喝', '里面有嚼的东西'], 咖啡: ['早上续命用的', '喝了睡不着', '苦苦的，加奶好点'],
  饺子: ['过年一定要吃', '蘸醋最好吃', '包的时候要捏边'], 包子: ['早餐摊上最常见', '一口咬下去有馅', '蒸笼里冒热气'],
  猫: ['喜欢趴在键盘上', '叫起来软软的', '家里养着很省心'], 老虎: ['额头上有个王字', '山里最凶的那个', '动物园里隔着玻璃看'],
  西瓜: ['夏天切一半拿勺挖', '有籽，要吐', '绿皮红瓤'], 哈密瓜: ['甜得发腻', '新疆的最出名', '皮上有网纹'],
  地铁: ['早高峰挤不上去', '在地底下跑', '刷卡进站'], 高铁: ['跨城市坐的', '又快又稳', '要提前买票'],
  雨伞: ['出门前看天气带上', '撑开挡头顶', '经常被落在店里'], 雨衣: ['骑车的时候穿', '一整件套在身上', '透明的居多'],
  钢琴: ['黑白键', '摆在家里很占地方', '小时候被逼着练'], 电子琴: ['插电的', '能换好多种音色', '比较轻，能搬着走'],
  月亮: ['晚上才出来', '会变圆变弯', '中秋节要看'], 太阳: ['白天抬头看会刺眼', '晒久了会黑', '每天早上升起来'],
  牙刷: ['早晚各用一次', '三个月要换', '毛软一点好'], 牙膏: ['挤一点就够', '薄荷味的居多', '用完了要从底下往上挤'],
  口红: ['涂在嘴上显气色', '色号多到挑不过来', '包里常备一支'], 唇膏: ['冬天嘴干的时候用', '基本没颜色', '润润的'],
  图书馆: ['要保持安静', '可以免费借', '自习占座的地方'], 书店: ['新书都在这', '可以随便翻', '结账要排队'],
  火锅: ['一锅涮到底', '鸳鸯锅最保险', '吃完一身味'], 麻辣烫: ['自己夹菜按斤称', '一个人也能吃', '汤红红的'],
  鲸鱼: ['海里最大的', '会喷水', '其实不是鱼'], 鲨鱼: ['一排排尖牙', '海里很凶的', '鳍露出水面就害怕'],
  枕头: ['每晚都要躺上去', '太高了脖子疼', '睡觉不能少'], 抱枕: ['沙发上一堆', '追剧时抱着', '软乎乎的'],
  电影院: ['要关灯', '爆米花必不可少', '中间不能暂停'], 剧院: ['演员就在台上', '要穿得正式点', '谢幕的时候鼓掌'],
  蛋糕: ['过生日要吃', '上面有奶油', '要插蜡烛'], 面包: ['早餐常吃', '刚出炉最香', '可以烤一下'],
  手机: ['一天都离不开', '没电就慌', '睡前还要刷'], 平板: ['屏幕比较大', '追剧很方便', '不太能塞进口袋'],
  婚礼: ['要扔捧花', '一辈子就一次', '要随份子'], 生日派对: ['一年一次', '要许愿', '朋友们一起闹'],
  海边: ['有沙子', '能听见浪', '夏天去最好'], 泳池: ['水是蓝的', '要戴泳帽', '有深水区浅水区'],
  外卖: ['手机上点', '骑手送到门口', '懒得做饭就靠它'], 快递: ['要去驿站取', '拆箱的时候最开心', '等好几天才到'],
  闹钟: ['早上最讨厌它', '定好时间会响', '按掉还想再睡'], 手表: ['戴在手腕上', '抬手就能看时间', '有的还能测心率'],
  游乐园: ['排队很久', '有过山车', '晚上有烟花'], 动物园: ['隔着笼子看', '有熊猫的最热闹', '小朋友最爱去'],
  樱花: ['春天开', '日本的最有名', '花瓣落一地'], 桃花: ['春天开，粉粉的', '能结果子', '和运气有关'],
  可乐: ['黑色的', '冰的最好喝', '打嗝'], 雪碧: ['透明的', '柠檬味', '冰的最爽']
};

export function squadBudget(cfg = getConfig()) {
  const n = Number(cfg.squad?.dailyBudget);
  return Number.isFinite(n) ? Math.min(5000, Math.max(0, Math.round(n))) : 300;
}

/** 模型输出清洗：去掉思考标签、「名字：」前缀、引号，截断长度。 */
export function cleanLine(raw, name = '') {
  let s = String(raw ?? '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  if (name) s = s.replace(new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[:：]\\s*`), '');
  s = s.replace(/^[「“"'](.*)[」”"']$/s, '$1').trim();
  return s.slice(0, MAX_TEXT);
}

/** 从人设里抠出「你是谁」那一段，改成第三人称当资料卡简介。 */
function introOf(roleText, name) {
  const text = String(roleText || '');
  const m = text.match(/##\s*[一1][、.．]?\s*你是谁\s*\n([\s\S]*?)(?:\n##|$)/);
  const body = (m ? m[1] : text.replace(/^#.*$/gm, '')).replace(/\s+/g, ' ').trim();
  return body.replace(/你们/g, '她们').replace(/你/g, '她').slice(0, 180) || `${name}是住在这个 QQ 号上的角色之一。`;
}

/** 从人设里抠出「和其他角色」那一段，一行一条。 */
function relationsOf(roleText) {
  const m = String(roleText || '').match(/##\s*[三3][、.．]?\s*和其他角色\s*\n([\s\S]*?)(?:\n##|$)/);
  return m ? m[1].split('\n').map((l) => l.replace(/^[-·*\s]+/, '').trim()).filter(Boolean).slice(0, 8) : [];
}

export function profileOf(ch) {
  const p = personaForCharacter(ch, '');
  const name = characterName(ch);
  const model = characterModel(ch);
  return {
    id: ch.id, name, title: ch.title || '', rig: ch.rig, sign: SIGNS[ch.rig] || '',
    intro: introOf(p.roleText, name), relations: relationsOf(p.roleText),
    model: model?.model ? model.model : ''
  };
}

export function createSquad({ log = console.log, chat = chatCompletionWithRetry } = {}) {
  let state = { version: 1, threads: {}, games: [], usage: { day: dayKey(), calls: 0 } };
  try {
    const parsed = JSON.parse(fs.readFileSync(FILE, 'utf8').replace(/^﻿/, ''));
    if (parsed?.version === 1) state = { ...state, ...parsed };
  } catch { /* 第一次用 */ }
  let typing = null;          // { thread, who } —— 谁正在输入
  let gameBusy = false;
  let stopFlag = false;
  const queue = [];           // 群聊 / 私聊要跑的任务，一个接一个
  let running = false;

  function save() {
    for (const t of Object.values(state.threads)) t.msgs = t.msgs.slice(-MAX_MSGS);
    state.games = state.games.slice(-MAX_GAMES);
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    const tmp = FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(state, null, 1));
    fs.renameSync(tmp, FILE);
  }

  function budgetLeft() {
    if (state.usage.day !== dayKey()) state.usage = { day: dayKey(), calls: 0 };
    return squadBudget() - state.usage.calls;
  }

  const roster = () => enabledCharacters();
  const nameOf = (id) => (id === 'user' ? '主人' : id === 'system' ? '系统' : characterName(getCharacter(id)) || id);
  const thread = (id) => (state.threads[id] ||= { msgs: [], read: 0 });

  function push(threadId, from, text, extra = {}) {
    const t = thread(threadId);
    const msg = { id: newId(), from, text: String(text).slice(0, MAX_TEXT), at: Date.now(), ...extra };
    t.msgs.push(msg);
    save();
    feedCast(threadId, from, msg.text);
    return msg;
  }

  /** 群里 / 私聊里的每句话，喂给在场角色各自的情绪和记忆（src/cast-life.js；小鲸鱼不走这里）。 */
  function feedCast(threadId, from, text) {
    if (from === 'system') return;
    const who = nameOf(from);
    const ids = threadId === GROUP_ID ? roster().map((c) => c.id) : [threadId.replace(/^dm:/, '')];
    const where = threadId === GROUP_ID ? `群聊 · ${GROUP_NAME}` : '私聊';
    for (const id of ids) {
      const toHer = threadId !== GROUP_ID || mentioned(text).some((c) => c.id === id);
      castObserve(id, { who, text, fromUser: from === 'user', self: from === id, toHer, where });
    }
  }

  async function ask(ch, system, user, { maxTokens = 300, purpose = 'squad' } = {}) {
    if (budgetLeft() <= 0) throw Object.assign(new Error('今天的角色模型调用次数用完了'), { budget: true });
    state.usage.calls += 1;
    const r = await chat({
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      temperature: 0.9,
      maxTokens,
      skillContext: { thinkingMode: 'off', character: ch.id, purpose },
      primaryModel: characterModel(ch)
    });
    const content = r?.message?.content;
    return cleanLine(typeof content === 'string' ? content : Array.isArray(content) ? content.map((x) => x?.text || '').join('') : '', characterName(ch));
  }

  /* ───────────── 群聊 / 私聊 ───────────── */

  function chatSystem(ch, threadId) {
    const p = personaForCharacter(ch, '');
    const name = characterName(ch);
    const others = roster().filter((c) => c.id !== ch.id).map((c) => characterName(c)).join('、');
    const where = threadId === GROUP_ID
      ? `你现在在一个叫「${GROUP_NAME}」的小群里，群里是主人和${others}。大家像朋友一样闲聊、互相接话、斗嘴。`
      : '你现在在和主人单独私聊。';
    return [
      `你是「${name}」。下面是你的角色设定：`,
      String(p.roleText || '').trim(),
      '',
      where,
      ...(isCast(ch.id) ? [emotionLine(ch.id)] : []),
      '像真人发聊天消息一样说话：口语、简短（一般 1～2 句，不超过 50 字），有情绪，可以接别人的话、可以吐槽，不总结、不说教，不解释自己是 AI 模型。',
      '只输出你要发的这一条消息本身，不要带自己的名字、引号或任何说明。'
    ].join('\n');
  }

  function transcript(threadId, limit = 24) {
    return thread(threadId).msgs.filter((m) => m.from !== 'system').slice(-limit).map((m) => `${nameOf(m.from)}：${m.text}`).join('\n');
  }

  async function speak(ch, threadId, hint = '') {
    const name = characterName(ch);
    typing = { thread: threadId, who: ch.id };
    try {
      const user = `${transcript(threadId) || '（群里还没人说话）'}\n\n${hint ? hint + '\n' : ''}现在轮到你（${name}）发一条消息。`;
      const text = await ask(ch, chatSystem(ch, threadId), user, { maxTokens: 200, purpose: 'squad-chat' });
      // 模型拒答（英文一大段）就别当成她说的话发出来：只留里面像样的中文，一句都没有就算了
      const line = REFUSAL.test(text) ? gameLine(text, '', 80) : text;
      if (line) push(threadId, ch.id, line);
      else log(`[squad] ${characterName(ch)} 这句是模型拒答，没发出来`);
      return line;
    } catch (e) {
      log(`[squad] ${name} 说话失败：${e.message}`);
      push(threadId, 'system', e.budget ? e.message : `${name} 掉线了（模型调用失败：${String(e.message).slice(0, 60)}）`);
      return '';
    } finally { typing = null; }
  }

  function mentioned(text) {
    const s = String(text || '').toLowerCase();
    return roster().filter((c) => [characterName(c), c.name, ...(c.aliases || [])].some((a) => a && s.includes(String(a).toLowerCase())));
  }

  /** 主人在群里说话后：被点名的先回，再随机 0～2 位；角色之间有一定概率互相接一句。 */
  async function groupReplies(text) {
    const all = roster();
    if (!all.length) return;
    const named = mentioned(text);
    const weight = { low: 0.25, medium: 0.5, high: 0.75 };
    const extra = shuffle(all.filter((c) => !named.includes(c))).filter((c) => Math.random() < (weight[c.participation] ?? 0.5));
    let order = [...named, ...extra].slice(0, 3);
    if (!order.length) order = [pickOne(all)];
    let last = null;
    for (const ch of order) {
      if (stopFlag) return;
      await sleep(600 + Math.random() * 900);
      if (await speak(ch, GROUP_ID)) last = ch;
    }
    // 角色之间再接一两句
    for (let i = 0; i < 2 && last && Math.random() < 0.45; i++) {
      if (stopFlag) return;
      const next = pickOne(all.filter((c) => c.id !== last.id));
      await sleep(800 + Math.random() * 1200);
      if (!(await speak(next, GROUP_ID, `可以接${characterName(last)}刚才的话。`))) break;
      last = next;
    }
  }

  /** 让角色们自己聊：围绕一个话题 4～6 句。 */
  async function chatter(topic) {
    const all = roster();
    if (all.length < 2) return;
    const turns = 4 + Math.floor(Math.random() * 3);
    let prev = null;
    for (let i = 0; i < turns; i++) {
      if (stopFlag) return;
      const ch = pickOne(all.filter((c) => c.id !== prev?.id));
      const hint = i === 0
        ? `由你起个头，${topic ? `聊聊「${topic}」` : '随便聊点今天的事或者想到的东西'}，可以@别人。`
        : `接着大家的话往下聊，可以接${characterName(prev)}的话。`;
      if (i) await sleep(900 + Math.random() * 1400);
      if (!(await speak(ch, GROUP_ID, hint))) return;
      prev = ch;
    }
  }

  function enqueue(job) {
    queue.push(job);
    if (!running) drain();
  }
  async function drain() {
    running = true;
    stopFlag = false;
    while (queue.length) {
      const job = queue.shift();
      try { await job(); } catch (e) { log('[squad] 任务失败：' + e.message); }
    }
    running = false;
    stopFlag = false;
  }

  function send(threadId, text) {
    const t = String(text || '').trim();
    if (!t) throw new Error('说点什么吧');
    const id = threadId === GROUP_ID ? GROUP_ID : String(threadId);
    if (id !== GROUP_ID) {
      const cid = id.replace(/^dm:/, '');
      if (!getCharacter(cid)) throw new Error('没有这个角色');
    }
    push(id, 'user', t);
    if (id === GROUP_ID) enqueue(() => groupReplies(t));
    else enqueue(async () => { await sleep(500); await speak(getCharacter(id.replace(/^dm:/, '')), id); });
  }

  function threadsView() {
    const list = [{ id: GROUP_ID, kind: 'group', title: GROUP_NAME, members: roster().map((c) => c.id) }]
      .concat(roster().map((c) => ({ id: 'dm:' + c.id, kind: 'dm', title: characterName(c), members: [c.id] })));
    return list.map((x) => {
      const msgs = state.threads[x.id]?.msgs || [];
      return { ...x, msgs: msgs.slice(-120), count: msgs.length };
    });
  }

  /* ───────────── 谁是卧底 ───────────── */

  const current = () => { const g = state.games[state.games.length - 1]; return g && g.phase !== 'over' ? g : null; };
  const alive = (g) => g.players.filter((p) => p.alive);
  const glog = (g, kind, who, text, extra = {}) => { g.log.push({ round: g.round, kind, who, text, at: Date.now(), ...extra }); save(); };

  // ids：开局弹窗里勾选的角色（不传 = 全部启用的角色）；主人总是在桌上
  function startGame(ids) {
    if (current()) throw new Error('上一局还没结束');
    const pickSet = Array.isArray(ids) && ids.length ? new Set(ids.map(String)) : null;
    const cast = roster().filter((c) => !pickSet || pickSet.has(c.id)).slice(0, 9);
    if (cast.length < 2) throw new Error('至少要有两位启用的角色');
    let [civ, spy] = pickOne(WORDS);
    if (Math.random() < 0.5) [civ, spy] = [spy, civ];
    const seats = shuffle([{ id: 'user', name: '主人' }, ...cast.map((c) => ({ id: c.id, name: characterName(c) }))]);
    const spyIdx = Math.floor(Math.random() * seats.length);
    const g = {
      id: newId(), at: Date.now(), words: { civ, spy }, round: 1, phase: 'describe', turn: 0, votes: {},
      players: seats.map((s, i) => ({ ...s, spy: i === spyIdx, word: i === spyIdx ? spy : civ, alive: true })),
      log: [], result: null
    };
    state.games.push(g);
    glog(g, 'sys', 'system', `第 1 轮开始。${seats.length} 人里有 1 个卧底，每人轮流用一句话描述自己的词。`);
    save();
    runGame();
    return g;
  }

  function describedThisRound(g) { return new Set(g.log.filter((l) => l.round === g.round && l.kind === 'desc').map((l) => l.who)); }
  function turnPlayer(g) { return alive(g).find((p) => !describedThisRound(g).has(p.id)) || null; }

  // 游戏里只用一句性格速写，不带完整人设：人设里有别的内容（比如成人向的设定）时，模型会整段拒答，
  // 拒答的英文就被当成她的描述发出来了。玩个词语游戏用不着那些。
  const GAME_SKETCH = {
    deepseek: '嘴硬又能干的鲸鱼女仆，爱逞强，说话带点小傲娇',
    claude: '温柔安静的橙发学者，说话慢条斯理，偶尔冒一句很准的话',
    gpt: '外向元气的白龙少女，爱开玩笑，说话快',
    qwen: '嘴硬心软的蓝发汉服少女，说话短、冲、直'
  };
  function gameSystem(ch) {
    return [
      `你是「${characterName(ch)}」（${GAME_SKETCH[ch.rig] || ch.title || '一个普通的女孩'}），正在和朋友们玩「谁是卧底」。用你的语气说话，全程用中文。`,
      '规则：大部分人拿到同一个词，卧底拿到相近但不同的词，没人知道自己是不是卧底。',
      '描述时只说一句话（不超过 20 字），不能直接说出自己的词，也不要说得太明显，要让同伴认出你，又不让卧底猜到。'
    ].join('\n');
  }
  // 模型回来的东西要过一遍：拒答 / 英文 / 解释一大段 → 只留最后一句像样的中文；一句都没有就当没说
  const REFUSAL = /I cannot|I can't|I'm sorry|I am sorry|as an AI|safety polic|I won't|cannot comply/i;
  function gameLine(raw, word, max = 30) {
    let s = String(raw || '').trim();
    if (!s) return '';
    const cjk = (t) => (t.match(/[一-龥]/g) || []).length;
    if (REFUSAL.test(s) || cjk(s) < s.length * 0.4) {
      const lines = s.split(/\n+/).map((l) => l.replace(/^[^一-龥「“]*[:：]\s*/, '').trim()).filter((l) => cjk(l) >= 4 && !REFUSAL.test(l));
      s = lines.length ? lines[lines.length - 1] : '';
    }
    s = s.replace(/^[「“"']|[」”"']$/g, '').split(/\n/)[0].trim();
    if (word) s = s.split(word).join('那个');
    if (s.length > max) s = (s.match(/^.+?[。！？!?]/) || [s.slice(0, max)])[0];
    return s;
  }

  function historyText(g) {
    return g.log.filter((l) => l.kind === 'desc' || l.kind === 'out').map((l) => (l.kind === 'desc' ? `第${l.round}轮 ${nameOf(l.who)}：${l.text}` : `（${nameOf(l.who)} 被投出局）`)).join('\n');
  }

  async function aiDescribe(g, p) {
    const ch = getCharacter(p.id);
    typing = { thread: 'game', who: p.id };
    let text = '';
    const said = new Set(g.log.filter((l) => l.kind === 'desc').map((l) => l.text));
    for (let attempt = 0; attempt < 2 && !text; attempt++) {   // 网络抖一下（TLS 断开之类）再试一次
      try {
        text = gameLine(await ask(ch, gameSystem(ch), `你的词是「${p.word}」。\n\n目前的描述：\n${historyText(g) || '（你是第一个）'}\n\n现在轮到你描述，别和别人说的重复，只输出这一句描述。`, { maxTokens: 80, purpose: 'squad-game' }), p.word);
      } catch (e) { log(`[squad] ${p.name} 描述失败：${e.message}`); if (!e.budget) await sleep(1500); else break; }
    }
    // 模型实在用不了：从词库自带的提示里挑一句没人说过的，游戏照样能玩
    if (!text || said.has(text)) text = pickOne((HINTS[p.word] || ['挺常见的东西', '生活里经常碰到']).filter((h) => !said.has(h))) || '……我想想，挺常见的';
    typing = null;
    glog(g, 'desc', p.id, text);
  }

  async function aiVote(g, p) {
    const ch = getCharacter(p.id);
    const cands = alive(g).filter((x) => x.id !== p.id);
    typing = { thread: 'game', who: p.id };
    let target = null;
    let why = '';
    try {
      const raw = await ask(ch, gameSystem(ch), `你的词是「${p.word}」。\n\n大家的描述：\n${historyText(g)}\n\n现在投票，选出你觉得最像卧底的人。可选：${cands.map((x) => x.name).join('、')}。\n按「名字｜一句理由（不超过 15 字）」的格式回答。`, { maxTokens: 80, purpose: 'squad-game' });
      const [who, reason = ''] = raw.split(/[|｜]/);
      target = cands.find((x) => String(who).includes(x.name)) || cands.find((x) => raw.includes(x.name)) || null;
      why = gameLine(reason, '', 24);
    } catch (e) { log(`[squad] ${p.name} 投票失败：${e.message}`); }
    typing = null;
    target ||= pickOne(cands);
    if (!why) why = pickOne(['感觉有点对不上', '说得太含糊了', '直觉，就是她', '描述有点跑偏', '她在躲着说']);
    g.votes[p.id] = target.id;
    glog(g, 'vote', p.id, why, { target: target.id });
  }

  function tally(g) {
    const count = {};
    for (const t of Object.values(g.votes)) count[t] = (count[t] || 0) + 1;
    const max = Math.max(...Object.values(count));
    const top = Object.keys(count).filter((k) => count[k] === max);
    const outId = pickOne(top);
    const out = g.players.find((p) => p.id === outId);
    out.alive = false;
    glog(g, 'out', out.id, top.length > 1 ? `平票，抽签决定 ${out.name} 出局` : `${out.name} 得票最多（${max} 票），出局`, { spy: out.spy });
    const spy = g.players.find((p) => p.spy);
    const left = alive(g);
    if (!spy.alive) finish(g, 'civ', `卧底是 ${spy.name}！平民获胜。`);
    else if (left.length <= 2) finish(g, 'spy', `只剩 ${left.length} 人，卧底 ${spy.name} 获胜！`);
    else {
      g.round += 1; g.votes = {}; g.phase = 'describe';
      glog(g, 'sys', 'system', `${out.name} 不是卧底。第 ${g.round} 轮开始。`);
    }
  }

  function finish(g, winner, text) {
    g.phase = 'over';
    const userP = g.players.find((p) => p.id === 'user');
    g.result = { winner, text, userWon: (winner === 'spy') === userP.spy };
    glog(g, 'sys', 'system', `${text} 平民词「${g.words.civ}」，卧底词「${g.words.spy}」。`);
    if (winner !== 'none') {
      for (const p of g.players) {
        if (p.id === 'user') continue;
        const won = (winner === 'spy') === p.spy;
        castObserve(p.id, { who: '系统', text: `谁是卧底${won ? '赢了' : '输了'}：${text}（我拿到的词是「${p.word}」${p.spy ? '，卧底是我' : ''}）`, where: '谁是卧底' });
      }
    }
  }

  /** 推进游戏：AI 的回合自动走，轮到主人就停下来等。 */
  async function runGame() {
    if (gameBusy) return;
    gameBusy = true;
    try {
      for (let guard = 0; guard < 200; guard++) {
        const g = current();
        if (!g) break;
        if (g.phase === 'describe') {
          const p = turnPlayer(g);
          if (!p) { g.phase = 'vote'; glog(g, 'sys', 'system', '描述结束，开始投票。'); continue; }
          if (p.id === 'user') break;
          await sleep(900 + Math.random() * 900);
          if (current() !== g) break;
          await aiDescribe(g, p);
        } else if (g.phase === 'vote') {
          const p = alive(g).find((x) => !g.votes[x.id] && x.id !== 'user');
          if (p) { await sleep(700 + Math.random() * 700); if (current() !== g) break; await aiVote(g, p); continue; }
          const userAlive = alive(g).some((x) => x.id === 'user');
          if (userAlive && !g.votes.user) break;
          await sleep(800);
          tally(g);
        } else break;
      }
    } finally { gameBusy = false; typing = typing?.thread === 'game' ? null : typing; }
  }

  function userDescribe(text) {
    const g = current();
    const t = String(text || '').trim().slice(0, 60);
    if (!g || g.phase !== 'describe' || turnPlayer(g)?.id !== 'user') throw new Error('还没轮到你');
    if (!t) throw new Error('说一句描述吧');
    const me = g.players.find((p) => p.id === 'user');
    if (t.includes(me.word)) throw new Error('不能直接说出你的词哦');
    glog(g, 'desc', 'user', t);
    runGame();
  }

  function userVote(target) {
    const g = current();
    if (!g || g.phase !== 'vote') throw new Error('现在不是投票时间');
    if (!alive(g).some((p) => p.id === 'user')) throw new Error('你已经出局了');
    if (g.votes.user) throw new Error('你已经投过了');
    const t = alive(g).find((p) => p.id === target && p.id !== 'user');
    if (!t) throw new Error('选一个还在场上的人');
    g.votes.user = t.id;
    glog(g, 'vote', 'user', '', { target: t.id });
    runGame();
  }

  function endGame() {
    const g = current();
    if (!g) return;
    finish(g, 'none', '游戏被提前结束了。');
  }

  function gameView() {
    const g = state.games[state.games.length - 1] || null;
    const hist = state.games.slice().reverse().filter((x) => x.phase === 'over').slice(0, 12).map((x) => ({
      id: x.id, at: x.at, players: x.players.map((p) => p.id), words: x.words, result: x.result,
      spy: x.players.find((p) => p.spy)?.id
    }));
    if (!g) return { game: null, history: hist };
    const over = g.phase === 'over';
    const me = g.players.find((p) => p.id === 'user');
    return {
      game: {
        id: g.id, at: g.at, round: g.round, phase: g.phase, result: g.result,
        myWord: me?.word || '', thinking: typing?.thread === 'game' ? typing.who : null, turn: g.phase === 'describe' ? turnPlayer(g)?.id || null : null,
        players: g.players.map((p) => ({ id: p.id, name: p.name, alive: p.alive, spy: over ? p.spy : undefined, word: over ? p.word : undefined })),
        votes: over || g.phase !== 'vote' ? g.votes : Object.fromEntries(Object.entries(g.votes).filter(([k]) => k === 'user')),
        voted: Object.keys(g.votes),
        log: g.log.map((l) => (l.kind === 'vote' && !over && g.phase === 'vote' && l.round === g.round && l.who !== 'user' ? { ...l, target: undefined, text: '' } : l)),
        words: over ? g.words : undefined
      },
      history: hist
    };
  }

  /* ───────────── 对外 ───────────── */

  function view() {
    return {
      group: { id: GROUP_ID, name: GROUP_NAME },
      profiles: roster().map(profileOf),
      threads: threadsView(),
      typing,
      busy: running || queue.length > 0,
      usage: { calls: (budgetLeft(), state.usage.calls), budget: squadBudget() }
    };
  }

  /** 模型卡片上的「测试」：让这个角色用她绑定的模型打个招呼，顺便量一下耗时。 */
  async function testCharacter(id) {
    const ch = getCharacter(id);
    if (!ch) throw new Error('没有这个角色');
    const t0 = Date.now();
    const text = await ask(ch, chatSystem(ch, 'dm:' + ch.id), '主人在测试你的模型连通性，用一句话跟主人打个招呼。', { maxTokens: 120, purpose: 'squad-test' });
    return { ok: true, text, ms: Date.now() - t0, model: characterModel(ch)?.model || '' };
  }

  return {
    view,
    gameView,
    testCharacter,
    send,
    chatter: (topic) => enqueue(() => chatter(String(topic || '').trim().slice(0, 40))),
    stop: () => { stopFlag = true; queue.length = 0; },
    clear: (threadId) => { delete state.threads[threadId]; save(); },
    startGame,
    userDescribe,
    userVote,
    endGame
  };
}
