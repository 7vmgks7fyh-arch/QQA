/**
 * 好感与情绪 —— plugins/favor
 *
 * ── 这是什么 ──────────────────────────────────────────────────────────
 * 给机器人加一套「对每个人的好感值」（-100 ~ 100，初始 0）。
 * 两条通道同时改动它：
 *   1) 确定性通道（hooks['before-context']）= 关键词规则表。
 *      每轮组装提示词前补扫最近聊天记录，挨骂扣分、被夸/被道谢/被关心加分。
 *      这条通道**不需要 @ 机器人**，群里日常聊天也在累积 —— 这正是 hook 的价值。
 *   2) LLM 通道（registerTool）三个工具：observe / status / adjust / lock。
 *      模型能读懂语气与上下文，做语义级的加减；也能被人用对话指挥着改。
 *
 * 好感值 → 情绪档（敌意/厌烦/平静/友好/亲近）→ 每档一条行为指令，
 * 由 promptSections() 动态注入提示词，从而改变它的语气与主动性。
 *
 * ── 为什么做成插件（而不是技能）───────────────────────────────────────
 * 用户明确要求「全部统合成插件」。技术上完全成立：
 *   · plugin-loader.js 的 createSkillApi 对 skills/ 与 plugins/ 是同一份，
 *     **插件同样能 registerTool**（同目录的 plugins/affinity 就注册了 4 个）。
 *   · plugin-loader.js:438 显示插件同样支持 `promptSections` 动态导出。
 *   · 而 hooks 只有 plugins/ 才有 —— 要「每条消息自动记账」就非插件不可。
 *
 * ── 数据存哪 ──────────────────────────────────────────────────────────
 * `process.env.QQ_AGENT_DATA_DIR || <cwd>/data` 下的 favor.json
 * （本机 = E:\qqagent\QQ Agent\data\favor.json）。
 * 与 plugins/affinity 同一约定，避免污染程序目录、也避免被打包进插件市场 zip。
 *
 * ── 硬约束（踩过的坑，别改）───────────────────────────────────────────
 * · 本工程是 ESM（package.json 有 "type":"module"）→ 只能用 import，不能 require。
 * · available() 必须**同步**返回，绝不能返回 Promise。
 * · promptSections() 是**同步**调用的，所以它只能读内存里已加载的 db。
 * · hook 里**不能发消息 / 不能发请求 / 不能重试**（plugin-development.md §3.2）。
 *   所以「情绪变化播报」不是真去发消息，而是写进提示词让模型自己带出来。
 * · 工具 id 只能用 [a-zA-Z0-9_-]，加载器会自动加 `${pluginId}__` 前缀。
 * · parameters 是 OpenAI function calling 的 JSON Schema：
 *   枚举要写 `type:'string' + enum:[...]`，**不是** `type:'enum' + values:[...]`
 *   （后者是 configSchema 的写法，抄混会让整个 LLM 请求 400）。
 */

import fs from 'node:fs/promises';
import path from 'node:path';

// ───────────────────────────── 常量与默认值 ─────────────────────────────

const SCORE_MIN = -100;
const SCORE_MAX = 100;
const DATA_NAME = 'favor.json';
const DB_VERSION = 2;      // v2 = 加了「关系深度」轴（bond / bondDayUsed / bondAnchor …）
const MAX_RECENT = 8;      // 每人保留最近几条变动（供解释/调试）
const MAX_SEEN = 500;      // 每个会话保留的已处理消息 id 上限
const SCAN_LIMIT = 80;     // 每轮补扫的消息条数
const DEFAULT_THRESHOLDS = [-60, -20, 20, 60];

// ── 关系深度轴（2026-10-08 从 plugins/affinity 整合进来）──────────────────────
//
// 这两根轴是**正交**的，别再把它们塞进同一个数字：
//   · 情绪轴（score，-100~100）＝ 我此刻想不想理你 ← 由**具体事件**驱动（挨骂 / 被夸 / observe）
//   · 关系轴（bond，0~BOND_MAX）＝ 我们多熟       ← 由**累计互动量**驱动（发言 / @ / 接话 + 长期衰减）
// 硬把"发言 +1"加成情绪，会让话多的人自动变"亲近"，把好感退化成活跃度 —— 这就是当初
// plugins/affinity 和 favor 打架的根因（affinity.json 里所有人都是 1 分，即全员"陌生"）。
const BOND_MAX = 99999;
const BOND_DAY = 86400000;
const DEFAULT_BOND_THRESHOLDS = [50, 200, 500, 1000];

/**
 * 关系深度五档（档名与阈值沿用 plugins/affinity 的口径）。
 * line 描述的是**关系底色**（称呼、亲昵、主不主动），不描述"这一句的冷暖"——那归情绪轴管。
 * line 会被原样注入提示词，措辞直接决定它演得像不像，别随手改。
 */
const BOND_LEVELS = [
  { key: 'stranger', name: '陌生', line: '你们还很陌生：别装熟，用对陌生人的口吻，不主动提他的事，也别用昵称。' },
  { key: 'familiar', name: '眼熟', line: '你对他有点印象了：认得这个人，可以自然打个招呼，但还谈不上亲近。' },
  { key: 'acquainted', name: '熟人', line: '你们算说得上话了：可以有来有回地聊，语气轻松一点，愿意多接一句。' },
  { key: 'oldfriend', name: '老友', line: '你们是老朋友了：说话随意、可以直接开玩笑，记得他之前说过的事，偶尔主动提起。' },
  { key: 'bestfriend', name: '挚友', line: '他几乎是你最熟的人：可以主动找他、主动关心，用亲近的称呼和口吻，不用客气。' }
];

/** 设置项白名单 —— 从 config 里只认这些键，防止脏数据写进来 */
const DEFAULTS = {
  enabled: true,
  ownerQq: '',
  autoObserve: true,
  dailyCap: 15,
  maxStep: 3,
  lockList: '',
  moodThresholds: '-60,-20,20,60',
  announceChange: false,
  // 关系深度轴（默认全开，参数取自 plugins/affinity 原来的默认值）
  bondEnabled: true,
  perMessage: 1,
  atBotBonus: 3,
  replyBonus: 2,
  bondDailyCap: 30,
  bondThresholds: '50,200,500,1000',
  bondDecayAfterDays: 7,
  bondDecayPerDay: 1
};

/**
 * 五档情绪。score 越低越冷，越高越热。
 * line 会被原样注入提示词 —— 措辞直接决定它演得像不像，别随手改。
 */
const MOODS = [
  {
    key: 'hateful',
    name: '敌意',
    initiative: 'none',
    line: '你此刻对他/她带着明显的敌意：不想搭理，回复极短、冷淡、带刺，可以明确拒绝或敷衍过去；不主动搭话，也不给好脸色。'
  },
  {
    key: 'annoyed',
    name: '厌烦',
    initiative: 'low',
    line: '你此刻对他/她有些不耐烦：不太想接话，回复简短、公事公办，偶尔呛一句；不会主动找他/她。'
  },
  {
    key: 'neutral',
    name: '平静',
    initiative: 'normal',
    line: '你此刻对他/她态度平常：正常聊天，不刻意亲近，也不刻意疏远。'
  },
  {
    key: 'friendly',
    name: '友好',
    initiative: 'high',
    line: '你此刻对他/她挺有好感：乐意接话，语气放松，愿意多给一句、多问一句。'
  },
  {
    key: 'warm',
    name: '亲近',
    initiative: 'high',
    line: '你此刻对他/她相当亲近：热情、自然、愿意把话题接下去，会记得他说过的事并主动提起。'
  }
];

/**
 * 关键词规则表（确定性通道）。
 * 命中后**取绝对值最大的那一条**，不做叠加 —— 否则「谢谢你，垃圾」会同时加 2 扣 3。
 * 顺序无所谓，judgeText 自己会比较强度。
 */
const RULES = [
  { tag: '辱骂', delta: -3, re: /(滚|傻逼|煞笔|沙比|蠢|白痴|脑残|垃圾|废物|恶心|闭嘴|去死|妈的|有病)/ },
  { tag: '抵触', delta: -2, re: /(讨厌|别烦我|不想理|烦死了|无聊|没意思|不好用|难用|没用)/ },
  { tag: '关心', delta: 3, re: /(加油|支持你|别累着|早点休息|注意身体|照顾好自己|心疼|辛苦你了)/ },
  { tag: '致谢', delta: 2, re: /(谢谢|感谢|多谢|辛苦|麻烦你|拜托)/ },
  { tag: '称赞', delta: 2, re: /(厉害|好棒|真棒|优秀|太强|好强|好看|可爱|好听|喜欢|爱了|牛)/ },
  { tag: '问候', delta: 1, re: /(早上好|早安|晚安|哈喽|你好|在吗)/ }
];

// ───────────────────────────── 模块状态 ─────────────────────────────

let cfg = () => ({ ...DEFAULTS });
let log = () => {};
let warn = () => {};

let db = null;
let dbFile = '';
let loaded = false;
let dirty = false;

/** before-context 缓存的当前会话，供同步的 promptSections 使用 */
let lastChatKey = '';
let lastSpeaker = { userId: '', name: '' };

// ───────────────────────────── 生命周期 ─────────────────────────────

export function setup(api) {
  cfg = typeof api?.config === 'function' ? api.config : () => ({ ...DEFAULTS });
  log = typeof api?.log === 'function' ? api.log : () => {};
  warn = typeof api?.warn === 'function' ? api.warn : () => {};

  api.registerTool(toolObserve());
  api.registerTool(toolStatus());
  api.registerTool(toolAdjust());
  api.registerTool(toolLock());
}

/** 可用性自检：必须同步返回，绝不返回 Promise */
export function available() {
  return true;
}

export async function activate() {
  await ensureLoaded();
  await flush();
  const s = currentSettings();
  log(`好感与情绪已启用（主人：${ownerList(s).join('、') || '未设置（任何人可用对话调整）'}）`);
}

export async function deactivate() {
  await flush();
}

export function dispose() {
  db = null;
  loaded = false;
  dirty = false;
  lastChatKey = '';
  lastSpeaker = { userId: '', name: '' };
}

// ───────────────────────────── 钩子 ─────────────────────────────

export const hooks = {
  /**
   * 组装提示词之前触发 —— 确定性记账。
   * 可拿到 payload.store（消息存档）与 payload.triggerEntries（本轮触发消息），
   * 扫一遍、按关键词规则加减分。
   *
   * ⚠️ 这里不能发消息、不能发请求、不能重试，也不能 await 太久（超时 5s）。
   *    返回 undefined 才不会被收集成 hook 结果。
   */
  'before-context': async (payload) => {
    try {
      const s = currentSettings();
      if (!s.enabled) return;

      const chatKey = String(
        payload?.chatKey ||
        (payload?.kind && payload?.chatId ? `${payload.kind}:${payload.chatId}` : '') || ''
      );
      if (!chatKey) return;
      lastChatKey = chatKey;

      await ensureLoaded();
      const selfId = String(payload?.selfId || db.meta?.selfId || '');

      // 1) 收集原始消息：store 里的存档 + 本轮触发消息
      const raws = [];
      const store = payload?.store;
      if (store && typeof store.recent === 'function') {
        try {
          raws.push(...unwrapList(await store.recent(chatKey, { limit: SCAN_LIMIT })));
        } catch (error) {
          warn(`读取聊天记录失败（不影响本次对话）：${error?.message ?? error}`);
        }
      }
      raws.push(...unwrapList(payload?.triggerEntries));

      const ents = [];
      for (const raw of raws) {
        const ent = normalizeEntry(raw, selfId);
        if (ent) ents.push(ent);
      }
      ents.sort((a, b) => (a.ts || 0) - (b.ts || 0));

      // 顺手学习机器人自己的 QQ 号（用于识别"谁 @ 了我"）
      for (const ent of ents) {
        if (ent.isSelf && ent.userId && !db.meta.selfId) db.meta.selfId = ent.userId;
      }
      const self = String(selfId || db.meta?.selfId || '');

      // 2) 记下最近一个非机器人的发言者 —— 私聊/群聊都可能用它当"当前对话对象"
      const lastOther = [...ents].reverse().find((e) => !e.isSelf && e.userId);
      if (lastOther) lastSpeaker = { userId: lastOther.userId, name: lastOther.name || '' };

      // 3) 去重：同一个 mid 只处理一次（store 会重复给到已见过的消息）
      const seenArr = Array.isArray(db.seen[chatKey]) ? db.seen[chatKey] : [];
      const seen = new Set(seenArr);

      let counted = 0;
      if (s.autoObserve) {
        for (const ent of ents) {
          if (ent.isSelf || !ent.userId || !ent.text) continue;
          const msgId = ent.mid || `${ent.userId}:${ent.ts}:${String(ent.text).slice(0, 24)}`;
          if (seen.has(msgId)) continue;
          seen.add(msgId);

          const person = getPerson(ent.userId);
          if (ent.name) person.name = ent.name;
          if (ent.ts) person.lastSeen = ent.ts;
          person.msgs = (person.msgs || 0) + 1;

          const hit = judgeText(ent.text);
          const atBot = Boolean(self && ent.ats.includes(self));
          let delta = 0;
          let reason = '';
          if (hit) {
            delta = hit.delta;
            reason = hit.tag;
          } else if (!s.bondEnabled && (atBot || ent.hasReply)) {
            // 关系轴关掉时才退回旧口径（@你 / 接话 → 情绪 +1）。
            // 关系轴开着时这两件事归 bond 管 —— 它们是"互动量"而不是"值得记的事"，
            // 两边都算等于同一件事记两遍账。
            delta = 1;
            reason = atBot ? '提到你' : '接你的话';
          }
          // ⚠️ 锁定的人：**自动通道一律不改分数**。
          //    漏掉这一行 = 锁形同虚设（observe 工具里锁了，hook 却照样扣分）。
          //    人为调整（adjust 工具）不受锁影响 —— 那是显式操作。
          const locked = isLocked(person, s, ent.userId);
          let changed = false;
          // 轴一 · 关系深度：每条发言都涨，@你 / 接话 额外加成（吸收自 plugins/affinity）
          // 主人跳过 —— 他在设定上恒定最高档，攒 bond 没有意义，只会把「今日关系」这类读数弄脏。
          if (s.bondEnabled && !locked && !isOwnerUser(ent.userId, s)) {
            const gain = (Number(s.perMessage) || 0)
              + (atBot ? (Number(s.atBotBonus) || 0) : 0)
              + (ent.hasReply ? (Number(s.replyBonus) || 0) : 0);
            if (gain > 0 && applyBond(person, gain, { isAuto: true })) changed = true;
          }
          // 轴二 · 当下情绪：只认关键词命中的"值得记的事"
          if (delta && !locked) {
            if (applyDelta(person, delta, { isAuto: true, reason, userId: ent.userId })) changed = true;
          }
          if (changed) counted += 1;
          else markDirty(); // 分数没动，但 msgs / name / seen 变了，也要落盘
        }
        db.seen[chatKey] = [...seen].slice(-MAX_SEEN);
      } else {
        // 不自动记分时，也把消息标记为已见，避免以后打开开关时补记一大堆旧账
        for (const ent of ents) {
          if (ent.isSelf || !ent.userId || !ent.text) continue;
          seen.add(ent.mid || `${ent.userId}:${ent.ts}:${String(ent.text).slice(0, 24)}`);
        }
        db.seen[chatKey] = [...seen].slice(-MAX_SEEN);
      }
      // 关系深度衰减：一天结一次账，扫全部人（人数是几十的量级，代价可忽略）。
      // 放 hook 而不是定时器 —— 没消息时没人看得见，不值得为它跑一个定时器。
      if (s.bondEnabled) {
        const today = dayString(Date.now());
        if (db.meta.bondDecayDay !== today) {
          db.meta.bondDecayDay = today;
          const nowTs = Date.now();
          let lost = 0;
          for (const id of Object.keys(db.people)) {
            lost += applyBondDecay(getPerson(id), nowTs, s, id);
          }
          if (lost > 0) log(`关系深度衰减：本次共扣 ${lost} 分`);
        }
      }

      db.meta.lastScanAt = Date.now();
      markDirty();
      if (counted > 0) log(`好感记账：${chatKey} 记了 ${counted} 条`);
      await flush();
    } catch (error) {
      // 钩子里抛错只记日志（核心做了隔离，但自己兜一层更干净）
      warn(`好感记账失败：${error?.message ?? error}`);
    }
    // 不返回任何值 —— 返回非 undefined 会被收集成 hook 结果
  }
};

// ───────────────────────────── 动态提示词 ─────────────────────────────

/**
 * 把「此刻对当前对话对象的情绪」注入提示词。
 * ⚠️ 同步调用：只能读内存里的 db（activate / before-context 已经加载过）。
 */
export function promptSections(context) {
  try {
    const s = currentSettings();
    if (!s.enabled || !db) return [];

    const chatKey = String(context?.chatKey || lastChatKey || '');
    const kind = String(context?.kind || (chatKey.startsWith('private:') ? 'private' : 'group'));
    const chatId = String(context?.chatId || chatKey.split(':')[1] || '');

    // 私聊：对话对象就是对方；群聊：用 before-context 记下的最近发言者
    let targetId = '';
    if (kind === 'private' && chatId) targetId = chatId;
    else if (lastChatKey === chatKey && lastSpeaker.userId) targetId = lastSpeaker.userId;
    else if (lastSpeaker.userId) targetId = lastSpeaker.userId;

    if (!targetId) return [];
    const person = db.people?.[targetId];
    if (!person) return [];

    const score = clampScore(person.score);
    const mood = moodOf(score);
    const name = person.name || `QQ ${targetId}`;
    const sections = [];

    const lines = [
      `【此刻的情绪】对 ${name}（QQ ${targetId}）：**${mood.name}**（好感 ${score}，-100~100）。`,
      mood.line
    ];

    // 刚跨档的话，顺带告诉它 —— 这就是"情绪变化播报"，由模型自然带出来，
    // 而不是插件去发消息（钩子禁止发消息）。
    const shift = person.moodShift;
    if (s.announceChange && shift && shift.at && Date.now() - shift.at < 10 * 60 * 1000) {
      lines.push(`（你对他的情绪刚刚从「${shift.from}」变成了「${shift.to}」——可以在回复里自然地带出一点，别报数值。）`);
    }
    lines.push('这决定你回话的语气与长度，但**不得辱骂、不得人身攻击、不得违反基本规则**。');

    sections.push({
      id: 'favor-mood',
      title: '此刻的情绪',
      priority: 69,
      content: lines.join('\n')
    });

    // ── 轴一 · 关系深度 ──────────────────────────────────────────────────
    // 只描述"关系底色"（称呼 / 亲昵 / 主不主动），当下一句的冷暖归上面那段情绪管。
    // 刻意拆成两段而不是揉成一段：模型要能看见"两根轴各说各的话"。
    // affinity 与 favor 当初打架的根因，就是它们对同一件事下了互相矛盾的指令。
    if (s.bondEnabled) {
      const lvl = bondLevelForDisplay(person, s, targetId);
      const bl = [
        `【你们的关系】你和 ${name}（QQ ${targetId}）的关系深度是 **${lvl.name}**。`,
        lvl.line
      ];
      const bshift = person.bondShift;
      if (s.announceChange && bshift && bshift.at && Date.now() - bshift.at < 10 * 60 * 1000) {
        bl.push(`（你们的关系刚刚从「${bshift.from}」变成了「${bshift.to}」——可以自然地带出一点，别报档位名。）`);
      }
      bl.push('这是关系的底色，不是这一句的态度。不要主动提「关系深度」「档位」这类字眼。');
      sections.push({
        id: 'favor-bond',
        title: '你们的关系',
        priority: 68,
        content: bl.join('\n')
      });
    }

    return sections;
  } catch {
    return [];
  }
}

// ───────────────────────────── 工具定义 ─────────────────────────────

function toolObserve() {
  return {
    id: 'observe',
    name: '记录好感变化',
    description:
      '当你觉得某人刚才的言行值得改变你对他/她的好感时调用。你只判断「方向 + 强度 + 原因」，' +
      '具体加减多少由系统按规则换算，你不用填分数。' +
      '方向：up = 加分（认真道谢、夸到点上、关心你、替你解围、安静陪着你），down = 扣分（骂你、阴阳怪气、敷衍、刷屏、越界打听隐私）。' +
      '强度：1 轻（普通的善意或小冒犯）/ 2 中（有质量的互动或明确的冒犯）/ 3 重（关键、稀有的行为）。' +
      '一次真实发生的事只记一次；客套话、随口一说不算，宁可不记。',
    category: 'query',
    icon: '💗',
    parameters: {
      type: 'object',
      properties: {
        target: {
          type: 'string',
          description: '对方 QQ 号。群里必填；私聊可留空（默认对当前对话对象生效）。'
        },
        direction: {
          type: 'string',
          enum: ['up', 'down'],
          description: 'up = 加分，down = 扣分。'
        },
        strength: {
          type: 'integer',
          enum: [1, 2, 3],
          description: '强度：1 轻 / 2 中 / 3 重。不填按 2 处理。'
        },
        reason: {
          type: 'string',
          description: '一句话说明发生了什么（会记录下来，便于日后解释）。'
        }
      },
      required: ['direction']
    },
    async execute(ctx, args) {
      try {
        const s = currentSettings();
        if (!s.enabled) return { content: '好感与情绪功能当前已关闭。', isError: true };

        await ensureLoaded();
        const chatKey = chatKeyOf(ctx);
        const selfId = String(ctx?.selfId || db.meta?.selfId || '');

        const who = await whoAndTarget(ctx, args, chatKey, selfId);
        if (who.error) return { content: who.error, isError: true };

        const person = getPerson(who.userId);
        if (who.name) person.name = who.name;

        if (isLocked(person, s, who.userId)) {
          return {
            content: `${who.label} 的好感已被锁定（当前 ${clampScore(person.score)}，情绪：${moodOf(person.score).name}），本次不记录。`
          };
        }

        const dir = String(args?.direction || '').toLowerCase() === 'down' ? -1 : 1;
        const strength = clamp(Number(args?.strength) || 2, 1, 3);
        const reason = String(args?.reason || '').trim() || (dir > 0 ? '值得记的好意' : '让你不快的言行');
        const delta = dir * strength;

        const r = applyDelta(person, delta, { isAuto: false, reason, userId: who.userId, strength });
        if (!r) {
          return { content: `${who.label} 的好感已经在边界上（${clampScore(person.score)}），没有变化。` };
        }
        markDirty();
        await flush();

        const arrow = r.actual > 0 ? `+${r.actual}` : `${r.actual}`;
        let out =
          `已记录：${who.label} ${arrow}（${reason}）→ ${r.after} / ${SCORE_MAX}，` +
          `当前情绪：${r.to.name}。`;
        if (r.from.key !== r.to.key) out += `（情绪从「${r.from.name}」变成了「${r.to.name}」）`;
        return { content: out };
      } catch (error) {
        return { content: `记录失败：${error?.message ?? error}`, isError: true };
      }
    }
  };
}

function toolStatus() {
  return {
    id: 'status',
    name: '查询好感与情绪',
    description:
      '查询某人当前的两个数值：①情绪档位（敌意/厌烦/平静/友好/亲近，由发生过的事决定）' +
      '②关系深度（陌生/眼熟/熟人/老友/挚友，由互动量决定），以及被锁状态与最近变化原因。' +
      '当有人问「你对我感觉怎么样」「你烦不烦我」时看情绪；问「你和我多熟」「我是你朋友吗」时看关系深度；' +
      '问「谁跟你关系最好」「看看现在都有谁」时两个都报。' +
      'target 留空 = 查发问者自己；填 QQ 号或昵称 = 查别人；填 * 或 all = 列出所有人（按好感从高到低）。' +
      '数据由系统记录，你无法凭空知道，必须调用本工具。',
    category: 'query',
    icon: '💠',
    parameters: {
      type: 'object',
      properties: {
        target: {
          type: 'string',
          description: '要查的人：QQ 号、昵称，或 * / all（列出所有人）。留空表示查发问者自己。'
        }
      }
    },
    async execute(ctx, args) {
      try {
        const s = currentSettings();
        await ensureLoaded();
        const chatKey = chatKeyOf(ctx);
        const selfId = String(ctx?.selfId || db.meta?.selfId || '');
        const raw = String(args?.target || '').trim();

        // 列出所有人
        if (raw === '*' || /^(all|全部|所有人)$/i.test(raw)) {
          const list = Object.entries(db.people || {})
            .map(([id, p]) => ({ id, p, score: clampScore(p.score), bond: clampBond(p.bond) }))
            .sort((a, b) => (b.score - a.score) || (b.bond - a.bond));
          if (!list.length) return { content: '还没有任何好感记录。等大家聊几句就有了。' };
          const lines = list.slice(0, 30).map(({ id, p, score, bond }, i) => {
            const lock = p.locked ? ' 🔒' : '';
            const lvl = bondLevelForDisplay(p, s, id).name;
            return `${i + 1}. ${p.name || id}（${id}）好感 ${score} · ${moodOf(score).name} ｜ 关系 ${lvl}（${bond}）${lock}`;
          });
          return { content: `共 ${list.length} 人：\n${lines.join('\n')}` };
        }

        let userId = '';
        let label = '';
        if (!raw) {
          const req = await resolveRequester(ctx, chatKey, selfId);
          if (!req.userId) return { content: '没认出你是谁，请带上 QQ 号或昵称再问一次。', isError: true };
          userId = req.userId;
          label = req.name || `QQ ${userId}`;
        } else {
          const hit = resolveTarget(db.people || {}, raw);
          if (!hit) return { content: `没有找到「${raw}」的记录——可能 TA 还没说过话，或者名字/号码写错了。` };
          if (hit.ambiguous) {
            return { content: `「${raw}」匹配到多个人：${hit.ambiguous.join('、')}。请用 QQ 号或更完整的昵称。` };
          }
          userId = hit.userId;
          label = hit.name || `QQ ${userId}`;
        }

        const person = db.people?.[userId];
        if (!person) {
          return { content: `${label} 还没有好感记录（没发过言，或者记录被重置了）。` };
        }
        const score = clampScore(person.score);
        const mood = moodOf(score);
        const lines = [
          `${label}（QQ ${userId}）`,
          `好感：${score} / ${SCORE_MAX}（范围 ${SCORE_MIN} ~ ${SCORE_MAX}）`,
          `情绪：${mood.name}${isLocked(person, s, userId) ? '（已锁定，不再自动变化）' : ''}`,
          `关系深度：${bondLevelForDisplay(person, s, userId).name}（${clampBond(person.bond)} 分）`,
          `累计发言：${person.msgs || 0} 条`
        ];
        const recent = Array.isArray(person.recent) ? person.recent.slice(-3) : [];
        if (recent.length) {
          lines.push('最近变化：');
          for (const r of recent) {
            const d = Number(r.delta) || 0;
            lines.push(`  · ${d > 0 ? '+' : ''}${d} ${r.reason || ''}`.trimEnd());
          }
        }
        return { content: lines.join('\n') };
      } catch (error) {
        return { content: `查询失败：${error?.message ?? error}`, isError: true };
      }
    }
  };
}

function toolAdjust() {
  return {
    id: 'adjust',
    name: '设定好感值',
    description:
      '把某人的好感**直接设定为**指定分数（-100 ~ 100）。这是人为调整，不受每日上限与锁定影响。' +
      '仅当主人说「把张三的好感调到 -50」「给李四加 20 分」这类话时调用；' +
      '**非主人提出时不要调用**，直接说明只有主人能改。',
    category: 'query',
    icon: '⚙️',
    parameters: {
      type: 'object',
      properties: {
        target: { type: 'string', description: '要调整的人：QQ 号或昵称。' },
        score: {
          type: 'integer',
          description: `目标分数，范围 ${SCORE_MIN} ~ ${SCORE_MAX}。`,
          minimum: SCORE_MIN,
          maximum: SCORE_MAX
        },
        reason: { type: 'string', description: '可选，一句话说明为什么调（会记进变化历史）。' }
      },
      required: ['target', 'score']
    },
    async execute(ctx, args) {
      try {
        const s = currentSettings();
        if (!s.enabled) return { content: '好感与情绪功能当前已关闭。', isError: true };
        if (!(await isOwnerRequest(ctx, s))) {
          return { content: '只有主人能调整别人的好感。你可以在设置里填「主人 QQ 号」。', isError: true };
        }

        await ensureLoaded();
        const raw = String(args?.target || '').trim();
        if (!raw) return { content: '没说要调谁。', isError: true };
        const hit = resolveTarget(db.people || {}, raw);
        if (!hit) return { content: `没有找到「${raw}」。可以让对方先说句话，或直接用 QQ 号。`, isError: true };
        if (hit.ambiguous) return { content: `「${raw}」匹配到多个人：${hit.ambiguous.join('、')}。请用 QQ 号。`, isError: true };

        const want = clampScore(Math.round(Number(args?.score)));
        if (!Number.isFinite(Number(args?.score))) return { content: '分数得是个数字。', isError: true };

        const person = getPerson(hit.userId);
        if (hit.name) person.name = hit.name;
        const before = clampScore(person.score);
        const delta = want - before;
        if (delta === 0) return { content: `${hit.name || hit.userId} 的好感本来就是 ${want}。` };

        person.score = want;
        person.updatedAt = Date.now();
        pushRecent(person, delta, String(args?.reason || '').trim() || '主人调整');
        const mb = moodOf(before);
        const ma = moodOf(want);
        if (mb.key !== ma.key) person.moodShift = { from: mb.name, to: ma.name, at: Date.now() };
        markDirty();
        await flush();

        return {
          content: `已把 ${hit.name || hit.userId} 的好感设为 ${want}（原 ${before}），当前情绪：${ma.name}。`
        };
      } catch (error) {
        return { content: `调整失败：${error?.message ?? error}`, isError: true };
      }
    }
  };
}

function toolLock() {
  return {
    id: 'lock',
    name: '锁定或解锁好感',
    description:
      '锁定某人后，TA 的好感不再自动变化（关键词规则与观察都不会改动它），但你仍可用 adjust 人为设定。' +
      '仅当主人说「锁住张三」「别让李四的好感再变」「解锁王五」时调用；非主人提出时不要调用。',
    category: 'query',
    icon: '🔒',
    parameters: {
      type: 'object',
      properties: {
        target: { type: 'string', description: '要锁定或解锁的人：QQ 号或昵称。' },
        locked: {
          type: 'boolean',
          description: 'true = 锁定（不再自动变化），false = 解锁。'
        }
      },
      required: ['target', 'locked']
    },
    async execute(ctx, args) {
      try {
        const s = currentSettings();
        if (!s.enabled) return { content: '好感与情绪功能当前已关闭。', isError: true };
        if (!(await isOwnerRequest(ctx, s))) {
          return { content: '只有主人能锁定/解锁好感。你可以在设置里填「主人 QQ 号」。', isError: true };
        }

        await ensureLoaded();
        const raw = String(args?.target || '').trim();
        if (!raw) return { content: '没说要锁谁。', isError: true };
        const hit = resolveTarget(db.people || {}, raw);
        if (!hit) return { content: `没有找到「${raw}」。可以让对方先说句话，或直接用 QQ 号。`, isError: true };
        if (hit.ambiguous) return { content: `「${raw}」匹配到多个人：${hit.ambiguous.join('、')}。请用 QQ 号。`, isError: true };

        const person = getPerson(hit.userId);
        if (hit.name) person.name = hit.name;
        const want = args?.locked !== false;
        person.locked = want;
        person.updatedAt = Date.now();
        markDirty();
        await flush();

        const score = clampScore(person.score);
        return {
          content: want
            ? `已锁定 ${hit.name || hit.userId} 的好感（当前 ${score} / 情绪 ${moodOf(score).name}）——不再自动变化，除非解锁或人为调整。`
            : `已解锁 ${hit.name || hit.userId} 的好感，之后会照常自动变化。`
        };
      } catch (error) {
        return { content: `操作失败：${error?.message ?? error}`, isError: true };
      }
    }
  };
}

// ───────────────────────────── 纯逻辑（导出以便离线测试）─────────────────────────────

/** 过滤设置项，只认白名单里的键 */
export function currentSettings() {
  const raw = (typeof cfg === 'function' ? cfg() : null) || {};
  const out = { ...DEFAULTS };
  for (const k of Object.keys(DEFAULTS)) {
    if (Object.prototype.hasOwnProperty.call(raw, k) && raw[k] !== undefined && raw[k] !== null) {
      out[k] = raw[k];
    }
  }
  return out;
}

export function clampScore(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(SCORE_MIN, Math.min(SCORE_MAX, Math.round(n)));
}

export function clamp(v, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, n));
}

/**
 * 解析情绪阈值：必须是 4 个严格递增的数字，否则回退默认。
 * 容错是必要的 —— 用户手填，写错一次不该让整套情绪失灵。
 */
export function parseThresholds(raw) {
  const parts = String(raw ?? '')
    .split(/[,，、\s]+/)
    .map((x) => Number(x))
    .filter((x) => Number.isFinite(x));
  if (parts.length !== 4) return [...DEFAULT_THRESHOLDS];
  for (let i = 1; i < 4; i += 1) {
    if (parts[i] <= parts[i - 1]) return [...DEFAULT_THRESHOLDS];
  }
  if (parts[0] <= SCORE_MIN || parts[3] >= SCORE_MAX) return [...DEFAULT_THRESHOLDS];
  return parts;
}

/** 分数 → 情绪档 */
export function moodOf(score, thresholds) {
  const t = Array.isArray(thresholds) && thresholds.length === 4
    ? thresholds
    : parseThresholds(currentSettings().moodThresholds);
  const n = clampScore(score);
  if (n <= t[0]) return MOODS[0];
  if (n <= t[1]) return MOODS[1];
  if (n <= t[2]) return MOODS[2];
  if (n <= t[3]) return MOODS[3];
  return MOODS[4];
}

// ───────────────────────── 关系深度轴：纯逻辑（导出以便离线测试）─────────────────────────

export function clampBond(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(BOND_MAX, Math.round(n)));
}

/**
 * 解析关系深度阈值：必须是 4 个严格递增的正数。
 * 用户手填，写错一次不该让整条轴失灵 —— 格式不对就整体回退默认（沿用 affinity 的容错口径）。
 */
export function parseBondThresholds(raw) {
  const parts = String(raw ?? '')
    .split(/[,，、\s]+/)
    .map((x) => Number(x))
    .filter((x) => Number.isFinite(x));
  if (parts.length !== 4) return [...DEFAULT_BOND_THRESHOLDS];
  for (let i = 1; i < 4; i += 1) {
    if (parts[i] <= parts[i - 1]) return [...DEFAULT_BOND_THRESHOLDS];
  }
  if (parts[0] <= 0) return [...DEFAULT_BOND_THRESHOLDS];
  return parts;
}

/** 关系深度 → 五档（边界取"小于"，即到 50 才算「眼熟」，与 affinity 的 levelOf 一致） */
export function bondLevelOf(bond, thresholds) {
  const t = Array.isArray(thresholds) && thresholds.length === 4
    ? thresholds
    : parseBondThresholds(currentSettings().bondThresholds);
  const n = clampBond(bond);
  if (n < t[0]) return BOND_LEVELS[0];
  if (n < t[1]) return BOND_LEVELS[1];
  if (n < t[2]) return BOND_LEVELS[2];
  if (n < t[3]) return BOND_LEVELS[3];
  return BOND_LEVELS[4];
}

/** 是不是主人 */
export function isOwnerUser(userId, s) {
  const id = String(userId || '').trim();
  if (!id) return false;
  return ownerList(s).includes(id);
}

/** 展示/注入用的关系档：主人恒定最高档（不看它实际攒了多少 bond） */
export function bondLevelForDisplay(person, s, userId) {
  if (isOwnerUser(userId, s)) return BOND_LEVELS[BOND_LEVELS.length - 1];
  return bondLevelOf(person?.bond);
}

/**
 * 关系深度加分（含每日上限）。
 * 这是「只涨不跌」的确定性通道；扣分只发生在 applyBondDecay 与面板/工具的手动调整。
 * @returns {{before:number, after:number, actual:number, from:object, to:object}|null}
 */
export function applyBond(person, amount, opts = {}) {
  if (!person) return null;
  const s = currentSettings();
  let d = Math.round(Number(amount) || 0);
  if (!d) return null;

  const now = Date.now();
  if (opts.isAuto) {
    const cap = clamp(Number(s.bondDailyCap) || 0, 0, 10000);
    if (cap <= 0) return null;
    const today = dayString(now);
    if (person.bondDayKey !== today) {
      person.bondDayKey = today;
      person.bondDayUsed = 0;
    }
    const used = Number(person.bondDayUsed) || 0;
    const remain = cap - used;
    if (remain <= 0) return null;
    const mag = Math.min(Math.abs(d), remain);
    d = Math.sign(d) * mag;
    if (!d) return null;
    person.bondDayUsed = used + mag;
  }

  const before = clampBond(person.bond);
  const after = clampBond(before + d);
  const actual = after - before;
  if (!actual) return null;

  person.bond = after;
  // 有互动才重置空闲计时。面板/工具的人为调整传 touch:false ——
  // 手动改分不该被当成"他刚来过"，否则会顺手把衰减的宽限期一起洗掉。
  if (opts.touch !== false) person.bondAnchor = now;
  person.updatedAt = now;

  const from = bondLevelOf(before);
  const to = bondLevelOf(after);
  if (from.key !== to.key) person.bondShift = { from: from.name, to: to.name, at: now };
  markDirty();
  return { before, after, actual, from, to };
}

/** 距上次发言过了几个整天（只看 lastSeen，不看结算游标） */
export function bondIdleDays(person, now) {
  const seen = Number(person?.lastSeen) || 0;
  if (!seen) return 0;
  return Math.floor((Number(now) - seen) / BOND_DAY);
}

/**
 * 惰性衰减：超过 bondDecayAfterDays 天没互动，此后**每天**掉 bondDecayPerDay 分。
 *
 * 结算用 bondAnchor 当"游标"：结清 owedDays 之后把游标推到**宽限期起点**，而不是推到现在。
 * 推到现在 = 扣一次就重新计时 7 天（affinity 的 applyDecay 就有这个毛病），与"每天 -1"的直觉不符；
 * 推得过前又会把同一段空窗重复扣。主人不衰减（他是设定上的最高档）。
 * @returns {number} 实际扣掉的量
 */
export function applyBondDecay(person, now, s, userId) {
  if (!person) return 0;
  if (!s || s.bondEnabled === false) return 0;
  if (isOwnerUser(userId, s)) return 0;
  const perDay = Math.round(Number(s.bondDecayPerDay) || 0);
  const afterDays = Math.max(0, Number(s.bondDecayAfterDays) || 0);
  if (perDay <= 0) return 0;

  const graceMs = afterDays * BOND_DAY;
  const anchor = Math.max(Number(person.lastSeen) || 0, Number(person.bondAnchor) || 0);
  if (!anchor) return 0;
  const idle = Number(now) - anchor;
  if (idle <= graceMs) return 0;
  const owedDays = Math.floor((idle - graceMs) / BOND_DAY);
  if (owedDays <= 0) return 0;

  const before = clampBond(person.bond);
  if (before <= 0) return 0;
  const loss = Math.min(before, owedDays * perDay);
  if (loss <= 0) return 0;

  person.bond = before - loss;
  person.bondAnchor = Number(now) - graceMs;   // 结清到"宽限期起点"，剩下的下次再算
  const from = bondLevelOf(before);
  const to = bondLevelOf(person.bond);
  if (from.key !== to.key) person.bondShift = { from: from.name, to: to.name, at: Number(now) };
  markDirty();
  return loss;
}

/**
 * 关键词打分：命中多条时取**绝对值最大**的一条，不叠加。
 * @returns {{delta:number, tag:string}|null}
 */
export function judgeText(text) {
  const t = String(text || '');
  if (!t) return null;
  let best = null;
  for (const r of RULES) {
    if (!r.re.test(t)) continue;
    if (!best || Math.abs(r.delta) > Math.abs(best.delta)) best = { delta: r.delta, tag: r.tag };
  }
  return best;
}

/**
 * 改分（含钳制、每日上限、情绪档变化记录）。
 * @returns {{before:number, after:number, actual:number, from:object, to:object}|null}
 */
export function applyDelta(person, delta, opts = {}) {
  if (!person) return null;
  const s = currentSettings();
  const maxStep = clamp(Number(s.maxStep) || 3, 1, 100);
  let d = clamp(Math.round(Number(delta) || 0), -maxStep, maxStep);
  if (!d) return null;

  const now = Date.now();

  // 自动变动要过每日上限（绝对量合计）；人为调整不受限
  if (opts.isAuto) {
    const cap = clamp(Number(s.dailyCap) || 0, 0, 1000);
    if (cap <= 0) return null;
    const today = dayString(now);
    if (person.dayKey !== today) {
      person.dayKey = today;
      person.dayUsed = 0;
    }
    const used = Number(person.dayUsed) || 0;
    const remain = cap - used;
    if (remain <= 0) return null;
    const mag = Math.min(Math.abs(d), remain);
    d = Math.sign(d) * mag;
    if (!d) return null;
    person.dayUsed = used + mag;
  }

  const before = clampScore(person.score);
  const after = clampScore(before + d);
  const actual = after - before;
  if (!actual) return null;

  person.score = after;
  person.updatedAt = now;
  pushRecent(person, actual, String(opts.reason || '').trim());

  const from = moodOf(before);
  const to = moodOf(after);
  if (from.key !== to.key) person.moodShift = { from: from.name, to: to.name, at: now };

  markDirty();
  return { before, after, actual, from, to };
}

function pushRecent(person, delta, reason) {
  const arr = Array.isArray(person.recent) ? person.recent : [];
  arr.push({ at: Date.now(), delta, reason: String(reason || '').slice(0, 60) });
  person.recent = arr.slice(-MAX_RECENT);
}

/** 是否被锁定：库里显式锁 或 命中设置里的锁好感名单 */
export function isLocked(person, s, userId) {
  if (!person) return false;
  if (person.locked === true) return true;
  const list = String(s?.lockList || '')
    .split(/[,，\n\r;；、]+/)
    .map((x) => x.trim())
    .filter(Boolean);
  if (!list.length) return false;
  const id = String(userId || '');
  const name = String(person.name || '');
  return list.some((x) => x === id || (name && x === name));
}

/** 按 QQ 号 / 昵称找人 */
export function resolveTarget(people, target) {
  const t = String(target || '').trim();
  if (!t) return null;
  const pure = t.replace(/[^\d]/g, '');
  if (pure && people[pure]) return { userId: pure, name: people[pure].name || '' };

  const lower = t.toLowerCase();
  const exact = Object.entries(people).filter(([, p]) => String(p?.name || '').toLowerCase() === lower);
  if (exact.length === 1) return { userId: exact[0][0], name: exact[0][1].name || '' };
  if (exact.length > 1) return { ambiguous: exact.map(([id, p]) => p.name || id) };

  const fuzzy = Object.entries(people).filter(([, p]) => {
    const n = String(p?.name || '').toLowerCase();
    return n && (n.includes(lower) || lower.includes(n));
  });
  if (fuzzy.length === 1) return { userId: fuzzy[0][0], name: fuzzy[0][1].name || '' };
  if (fuzzy.length > 1) return { ambiguous: fuzzy.map(([id, p]) => p.name || id) };
  return null;
}

/** 把 store / triggerEntries 里的消息条目统一成一种结构（字段名不统一，宽松兼容） */
export function normalizeEntry(raw, selfId = '') {
  if (!raw || typeof raw !== 'object') return null;
  const e = raw.entry && typeof raw.entry === 'object' ? Object.assign({}, raw, raw.entry) : raw;
  const sender = e.sender && typeof e.sender === 'object' ? e.sender : null;

  const userId = String(
    firstVal([
      e.userId, e.user_id, e.senderId, e.senderUserId, e.fromUserId, e.qq,
      sender?.user_id, sender?.userId, sender?.id
    ]) ?? ''
  ).trim();

  const name = String(
    firstVal([e.groupCard, e.card, sender?.card, sender?.nickname, e.nickname, e.senderName, e.name, e.remark]) ?? ''
  ).trim();

  const ts = toMs(firstVal([e.timestamp, e.ts, e.time, e.at, e.createdAt, e.date, e.sendTime]));
  const mid = String(firstVal([e.messageId, e.message_id, e.mid, e.localId, e.id]) ?? '').trim();

  const { text, ats, hasReply } = extractContent(e);

  const selfRole = String(sender?.role ?? '');
  const isSelf =
    e.self === true || e.fromSelf === true || e.isSelf === true || e.outgoing === true || e.fromMe === true ||
    selfRole === 'self' || selfRole === 'owner_self' ||
    Boolean(selfId && userId && userId === String(selfId));

  if (!userId && !text) return null;
  return { userId, name, ts, mid, text, ats, hasReply, isSelf };
}

function extractContent(e) {
  let text = '';
  let hasReply = false;
  const ats = [];

  const pushSeg = (seg) => {
    if (!seg || typeof seg !== 'object') return;
    const t = String(seg.type ?? '').toLowerCase();
    const d = seg.data && typeof seg.data === 'object' ? seg.data : {};
    if (t === 'text') {
      text += String(d.text ?? '');
    } else if (t === 'at') {
      const q = String(d.qq ?? d.id ?? d.userId ?? d.user_id ?? '').trim();
      if (q && q !== 'all') ats.push(q);
    } else if (t === 'reply') {
      hasReply = true;
    }
  };

  const msg = firstVal([e.message, e.segments, e.content, e.text, e.raw_message]);
  if (Array.isArray(msg)) {
    for (const seg of msg) pushSeg(seg);
  } else if (typeof msg === 'string') {
    text += msg;
  } else {
    const t = firstVal([e.text, e.raw_message, e.content]);
    if (typeof t === 'string') text += t;
  }

  if (e.hasReply === true) hasReply = true;

  // CQ 码形式
  for (const m of text.matchAll(/\[CQ:at,qq=(\d+)[^\]]*\]/g)) ats.push(m[1]);
  if (/\[CQ:reply/.test(text)) hasReply = true;

  text = text.replace(/\[CQ:[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
  return { text, ats, hasReply };
}

function unwrapList(x) {
  if (!x) return [];
  if (Array.isArray(x)) return x.flat(1).filter(Boolean);
  if (typeof x === 'object') {
    for (const k of ['messages', 'entries', 'items', 'list', 'data', 'records']) {
      if (Array.isArray(x[k])) return x[k].filter(Boolean);
    }
  }
  return [];
}

function firstVal(list) {
  for (const v of list) {
    if (v === null || v === undefined) continue;
    if (typeof v === 'string' && !v.trim()) continue;
    return v;
  }
  return undefined;
}

function toMs(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return n < 1e12 ? Math.round(n * 1000) : Math.round(n);
}

function dayString(ts) {
  const d = new Date(ts || Date.now());
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function chatKeyOf(ctx) {
  if (ctx?.chatKey) return String(ctx.chatKey);
  if (ctx?.kind && ctx?.chatId) return `${ctx.kind}:${ctx.chatId}`;
  return '';
}

/** 主人名单（逗号分隔的 QQ 号） */
export function ownerList(s) {
  return String(s?.ownerQq || '')
    .split(/[,，\s]+/)
    .map((x) => x.replace(/[^\d]/g, ''))
    .filter(Boolean);
}

/**
 * 这次请求是不是主人发的？
 * 未配置主人时**放行**（否则刚装上就用不了），但那等于群里谁都能改 —— 工具回执里会提示。
 */
async function isOwnerRequest(ctx, s) {
  const owners = ownerList(s);
  if (!owners.length) return true;
  const req = await resolveRequester(ctx, chatKeyOf(ctx), String(ctx?.selfId || ''));
  return Boolean(req.userId && owners.includes(String(req.userId)));
}

/**
 * 确认"谁在说话"。私聊场景 chatId 就是对方 QQ 号；
 * 群聊场景取最近一条、且内容和本轮触发文本对得上的非机器人消息。
 */
async function resolveRequester(ctx, chatKey, selfId) {
  if (ctx?.kind === 'private' && ctx?.chatId) {
    return { userId: String(ctx.chatId), name: '' };
  }
  const store = ctx?.store;
  if (!store || typeof store.recent !== 'function' || !chatKey) return { userId: '', name: '' };
  let list = [];
  try {
    list = unwrapList(await store.recent(chatKey, { limit: 20 }));
  } catch {
    return { userId: '', name: '' };
  }
  const ents = list
    .map((raw) => normalizeEntry(raw, selfId))
    .filter((x) => x && !x.isSelf && x.userId)
    .sort((a, b) => (b.ts || 0) - (a.ts || 0));
  if (!ents.length) return { userId: '', name: '' };

  const trigger = String(ctx?.session?.triggerText || '').replace(/\s+/g, '').trim();
  if (trigger) {
    for (const ent of ents) {
      const t = String(ent.text || '').replace(/\s+/g, '');
      if (!t) continue;
      const a = t.slice(0, 30);
      const b = trigger.slice(0, 30);
      if (trigger.includes(a) || t.includes(b)) return { userId: ent.userId, name: ent.name };
    }
  }
  return { userId: ents[0].userId, name: ents[0].name };
}

/**
 * 解析"要对谁生效 + 是谁在操作"。
 * 目标优先用 args.target；没给就看当前对话对象。
 */
async function whoAndTarget(ctx, args, chatKey, selfId) {
  const raw = String(args?.target || '').trim();
  if (raw) {
    const hit = resolveTarget(db.people || {}, raw);
    if (!hit) {
      // 填了 QQ 号但库里还没有 —— 直接建档（新人是正常的）
      const pure = raw.replace(/[^\d]/g, '');
      if (pure && pure.length >= 5) return { userId: pure, name: '', label: `QQ ${pure}` };
      return { error: `没有找到「${raw}」。可以让对方先说句话，或直接用 QQ 号。` };
    }
    if (hit.ambiguous) return { error: `「${raw}」匹配到多个人：${hit.ambiguous.join('、')}。请用 QQ 号。` };
    return { userId: hit.userId, name: hit.name, label: hit.name || `QQ ${hit.userId}` };
  }

  const req = await resolveRequester(ctx, chatKey, selfId);
  if (!req.userId) {
    return { error: '群里没认出要记谁，请在参数里带对方的 QQ 号（target）。' };
  }
  return { userId: req.userId, name: req.name, label: req.name || `QQ ${req.userId}` };
}

// ───────────────────────────── 持久化 ─────────────────────────────

function dataFilePath() {
  if (dbFile) return dbFile;
  const dir = process.env.QQ_AGENT_DATA_DIR || path.resolve(process.cwd(), 'data');
  dbFile = path.join(dir, DATA_NAME);
  return dbFile;
}

async function ensureLoaded() {
  if (loaded && db) return db;
  loaded = true;
  db = { version: DB_VERSION, meta: {}, people: {}, seen: {} };
  try {
    const raw = await fs.readFile(dataFilePath(), 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      if (parsed.meta && typeof parsed.meta === 'object') db.meta = parsed.meta;
      if (parsed.people && typeof parsed.people === 'object') db.people = parsed.people;
      if (parsed.seen && typeof parsed.seen === 'object') db.seen = parsed.seen;
    }
  } catch (error) {
    if (error?.code !== 'ENOENT') warn(`读取好感数据失败，将从空数据开始：${error?.message ?? error}`);
  }
  db.version = DB_VERSION;

  // 一次性给关系深度轴播种：拿已有的累计发言数当初始深度。
  // 理由：favor 早就记着每个人的 msgs，而那些 msgs 本来就是"关系深度"最直接的证据 ——
  // 让所有人从 0 起步，等于把"他已经在群里说过 200 句话"这个事实扔掉。
  // 跑过一次就写标记，幂等；之后纯靠 hook 自然累积。
  if (!db.meta.bondSeeded) {
    let seeded = 0;
    for (const id of Object.keys(db.people)) {
      const p = getPerson(id);
      const base = Math.max(0, Math.round(Number(p.msgs) || 0));
      if (base > (Number(p.bond) || 0)) { p.bond = base; seeded += 1; }
    }
    db.meta.bondSeeded = true;
    db.meta.bondSeededAt = Date.now();
    markDirty();
    if (seeded) log(`关系深度轴初始化：按累计发言数给 ${seeded} 人播种`);
  }
  return db;
}

function getPerson(userId) {
  const id = String(userId || '').trim();
  if (!id) return null;
  let p = db.people[id];
  if (!p || typeof p !== 'object') {
    p = {
      name: '', score: 0, locked: false, msgs: 0,
      bond: 0, bondDayKey: '', bondDayUsed: 0, bondAnchor: 0, bondShift: null,
      firstSeen: Date.now(), lastSeen: Date.now(), updatedAt: Date.now(),
      dayKey: dayString(Date.now()), dayUsed: 0, moodShift: null, recent: []
    };
    db.people[id] = p;
  }
  if (!Number.isFinite(Number(p.score))) p.score = 0;
  if (typeof p.locked !== 'boolean') p.locked = false;
  if (!Array.isArray(p.recent)) p.recent = [];
  // 关系深度：v1 的老记录没有这些字段，就地补齐，不动已有分数
  if (!Number.isFinite(Number(p.bond))) p.bond = 0;
  if (!Number.isFinite(Number(p.bondDayUsed))) p.bondDayUsed = 0;
  if (typeof p.bondDayKey !== 'string') p.bondDayKey = '';
  if (!Number.isFinite(Number(p.bondAnchor))) p.bondAnchor = 0;
  return p;
}

function markDirty() {
  dirty = true;
}

async function flush() {
  if (!dirty || !db) return;
  dirty = false;
  try {
    const file = dataFilePath();
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify(db), 'utf8');
  } catch (error) {
    dirty = true; // 写失败保留脏标记，下次再试
    warn(`写入好感数据失败：${error?.message ?? error}`);
  }
}

// ─────────────────────── 管理面板能力（设置页「好感度管理」栏目）───────────────────────
//
// 设置页那个栏目**不能**自己去读写 data/favor.json —— 插件内存里的 db 才是活的真相
// （带脏标记 + 写盘节流），外面再开一份读写会在两者之间互相覆盖：面板改完，
// 插件下一次 flush 又把它内存里的旧值盖回去。
//
// 所以面板的每次操作都从 routes.js 的 /api/favor 转发到这里，改完立刻 flush() 落盘。
// 约定：fn(payload) **永远返回对象、不抛异常** —— 调用方是 HTTP 路由，抛出去会变成
// 一个 500 空白页，而这里失败的原因（参数缺、op 拼错）都是可以讲清楚的。

/** 把内存 db 压成面板要的形状（顺手算好情绪档与关系档，免得前端再实现一遍阈值逻辑） */
function panelSnapshot(s) {
  const thresholds = parseThresholds(s.moodThresholds);
  const bondThresholds = parseBondThresholds(s.bondThresholds);
  const today = dayString(Date.now());
  const nowTs = Date.now();
  const people = Object.entries(db?.people || {}).map(([userId, p]) => {
    const score = clampScore(p?.score);
    const mood = moodOf(score, thresholds);
    const bond = clampBond(p?.bond);
    const lvl = bondLevelForDisplay(p, s, userId);
    const recent = Array.isArray(p?.recent) ? p.recent : [];
    const last = recent.length ? recent[recent.length - 1] : null;
    const bshift = p?.bondShift;
    return {
      userId,
      name: String(p?.name || ''),
      score,
      // locked = 面板锁 或 命中设置里的「锁好感名单」；lockedByPanel 用来区分是谁锁的
      locked: isLocked(p, s, userId),
      lockedByPanel: p?.locked === true,
      msgs: Number(p?.msgs) || 0,
      moodKey: mood.key,
      moodName: mood.name,
      updatedAt: Number(p?.updatedAt) || 0,
      lastReason: String(last?.reason || ''),
      lastDelta: Number(last?.delta) || 0,
      todayUsed: p?.dayKey === today ? (Number(p?.dayUsed) || 0) : 0,
      // ── 关系深度轴 ──
      bond,
      bondLevelKey: lvl.key,
      bondLevelName: lvl.name,
      isOwner: isOwnerUser(userId, s),
      bondIdleDays: bondIdleDays(p, nowTs),
      bondTodayUsed: p?.bondDayKey === today ? (Number(p?.bondDayUsed) || 0) : 0,
      bondLastFrom: String(bshift?.from || ''),
      bondLastTo: String(bshift?.to || '')
    };
  }).sort((a, b) => (b.score - a.score) || (b.bond - a.bond) || (b.updatedAt - a.updatedAt));

  return {
    scoreMin: SCORE_MIN,
    scoreMax: SCORE_MAX,
    thresholds,
    bondMax: BOND_MAX,
    bondThresholds,
    bondLevels: BOND_LEVELS.map((x) => ({ key: x.key, name: x.name })),
    settings: {
      enabled: s.enabled !== false,
      autoObserve: s.autoObserve !== false,
      dailyCap: clamp(Number(s.dailyCap) || 0, 0, 1000),
      maxStep: clamp(Number(s.maxStep) || 3, 1, 100),
      lockList: String(s.lockList || ''),
      bondEnabled: s.bondEnabled !== false,
      perMessage: clamp(Number(s.perMessage) || 0, 0, 100),
      atBotBonus: clamp(Number(s.atBotBonus) || 0, 0, 200),
      replyBonus: clamp(Number(s.replyBonus) || 0, 0, 200),
      bondDailyCap: clamp(Number(s.bondDailyCap) || 0, 0, 10000),
      bondThresholds: String(s.bondThresholds || ''),
      bondDecayAfterDays: clamp(Number(s.bondDecayAfterDays) || 0, 0, 3650),
      bondDecayPerDay: clamp(Number(s.bondDecayPerDay) || 0, 0, 1000)
    },
    people
  };
}

export const providers = {
  /**
   * @param {{op?:string, userId?:string, score?:number, bond?:number, locked?:boolean, name?:string, reason?:string}} payload
   *   op: list（默认）/ set（改绝对分·情绪轴）/ setBond（改绝对分·关系轴）/ lock（加解锁）
   *       / rename（补昵称）/ forget（删掉这个人）
   * @returns {Promise<{ok:boolean, error?:string} & Partial<ReturnType<typeof panelSnapshot>>>}
   */
  'favor.admin': async function favorAdmin(payload = {}) {
    const op = String(payload?.op || 'list').trim();
    const id = String(payload?.userId || '').trim();
    try {
      await ensureLoaded();
      const s = currentSettings();

      if (op === 'set') {
        if (!id) return { ok: false, error: '缺少 userId' };
        const p = getPerson(id);
        const before = clampScore(p.score);
        const after = clampScore(payload.score);
        // 面板上的手动调整**故意不受锁好感限制**：锁管的是"别再自动变动"，
        // 不是"连我自己都不许改"（与对话里的 adjust 工具保持同一口径）。
        if (after !== before) {
          p.score = after;
          p.updatedAt = Date.now();
          pushRecent(p, after - before, String(payload?.reason || '').trim() || '在设置页手动调整');
          markDirty();
          await flush();
        }
      } else if (op === 'setBond') {
        // 关系深度的人为调整。口径与 set 一致：**不受锁限制**（锁管的是"别再自动涨/衰减"）。
        if (!id) return { ok: false, error: '缺少 userId' };
        const p = getPerson(id);
        const r = applyBond(p, clampBond(payload.bond) - clampBond(p.bond), {
          isAuto: false,
          touch: false,
          reason: String(payload?.reason || '').trim() || '在设置页手动调整'
        });
        if (r) {
          p.updatedAt = Date.now();
          await flush();
        }
      } else if (op === 'lock') {
        if (!id) return { ok: false, error: '缺少 userId' };
        const p = getPerson(id);
        p.locked = payload?.locked === true;
        p.updatedAt = Date.now();
        markDirty();
        await flush();
      } else if (op === 'rename') {
        if (!id) return { ok: false, error: '缺少 userId' };
        const p = getPerson(id);
        p.name = String(payload?.name || '').trim().slice(0, 40);
        markDirty();
        await flush();
      } else if (op === 'forget') {
        if (!id) return { ok: false, error: '缺少 userId' };
        if (db?.people?.[id]) {
          delete db.people[id];
          markDirty();
          await flush();
        }
      } else if (op !== 'list') {
        return { ok: false, error: `未知操作：${op}` };
      }

      // 每次操作都回整份快照：面板改完一条要立刻看到总分/情绪档刷新，
      // 让前端再发一次 GET 只会多一次往返、多一个中间态。
      return { ok: true, ...panelSnapshot(s) };
    } catch (error) {
      return { ok: false, error: `好感管理操作失败：${error?.message ?? error}` };
    }
  }
};
