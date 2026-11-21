// 梗故事·定向回应（确定性型 / plugins/）
//
// ── 为什么是插件，不是技能 ────────────────────────────────────────────────
//   判据：规则能不能写死。这里"触发"是**纯字符串命中**（消息里出现某个关键词就
//   必然回应），不需要理解人话，也不该由模型决定要不要回应 —— 写成 skills/ 的
//   工具，模型可能整轮都不去调，表现为"没反应"。
//   所以：命中与注入走 hooks（确定性），故事**文案**由模型原样吐出（不用它编）。
//
// ── 它和已装的 meme-tracker 什么关系（别搞混） ──────────────────────────
//   meme-tracker：**自动统计**群里反复出现的说法 → 候选 → 你在后台确认 → 知识库。
//   本插件：**定向故事**。你（或机器人）事先登记「关键词 → 一整套故事文案」，
//           群里一旦有人说到那个关键词，就把整套文案原样送进这一轮的上下文，
//           让机器人照本宣科 —— 保证长文一字不差，不靠模型自由发挥。
//   两者互补：meme-tracker 负责"发现有哪些梗"，本插件负责"说到它时怎么接话"。
//
// ── 数据存在哪 ────────────────────────────────────────────────────────────
//   ① 内置故事：stories.js（随插件走，升级不丢）
//   ② 你自己加的：插件设置里的「故事库」多行字段（后台可直接改，条数不设上限）
//   ③ 机器人在群里听来的：data/meme-story/stories.json（对话中自查，未确认的标记出来）
//   三层按关键词合并，设置里改的覆盖内置的。
//
// ── 踩坑备忘 ──────────────────────────────────────────────────────────────
//   · 注入位置必须用 appendDynamicTail（请求末尾）。动 system 前缀会让整条
//     前缀缓存作废，成本反而涨。旧核心没这个函数 → 命名导入不报错、调用时才抛，
//     插件会静默失效，所以做存在性回退。
//   · 关键词语义要"宽进"：别人说的是「我已经一秒没听到niko夺冠的故事了」，
//     关键词是「niko夺冠的故事」——用 includes 子串匹配，别用全等。
//   · 同一关键词命中一次就够，别把整套长文重复注入两遍（下文用 hit 去重）。

import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../../src/config.js';
import { setSkillConfig } from '../../src/skills/config.js';
import * as promptCore from '../../src/prompt.js';
import { BUILTIN_STORIES } from './stories.js';

const SKILL_ID = 'meme-story';

/**
 * 注入到请求末尾。`appendDynamicTail` 是较新核心的函数；没有就自己追加到最后
 * 一条 user 消息，保证旧核心也能用（否则整个插件静默失效）。
 */
const appendToTail = typeof promptCore.appendDynamicTail === 'function'
  ? promptCore.appendDynamicTail
  : (messages, text) => {
    if (!Array.isArray(messages) || !text) return false;
    const block = `\n\n${String(text).trim()}`;
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i];
      if (!m || m.role !== 'user') continue;
      if (typeof m.content === 'string') { m.content += block; return true; }
      if (Array.isArray(m.content)) { m.content.push({ type: 'text', text: block }); return true; }
    }
    messages.push({ role: 'user', content: block.trim() });
    return true;
  };

/** 出厂默认值（必须与 plugin.json 的 settings 一致）。 */
const DEFAULTS = {
  enabled: true,
  autoCollect: true,
  maxInject: 1,
  stories: '',
  variants: '',
  patterns: '',
  lastInject: ''
};

const DIR = path.join(DATA_DIR, 'meme-story');
const STORIES_FILE = path.join(DIR, 'stories.json');

let api = null;
/** 本轮命中（before-context 收集 → before-llm-messages 消费）。 */
const pending = new Map();

function settings() {
  const raw = (api && typeof api.config === 'function' ? api.config() : null) || {};
  const out = { ...DEFAULTS };
  for (const [k, v] of Object.entries(raw)) {
    if (v !== undefined && v !== null) out[k] = v;
  }
  return out;
}

const log = (m) => { try { api?.log?.(m); } catch { /* 日志失败不影响功能 */ } };

/** 规范化一条故事：至少要有一个触发方式 + 正文。 */
function normalizeStory(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const asList = (v) => (Array.isArray(v) ? v : String(v ?? '').split(/[|｜、,，\n]/))
    .map((s) => String(s ?? '').trim()).filter(Boolean);
  // 兼容旧字段名：key / keys
  const keys = asList(Array.isArray(raw.keys) ? raw.keys : (raw.keys ?? raw.key));
  const text = String(raw.text ?? '').trim();
  if (!keys.length || !text) return null;
  const variants = [...new Set(asList(raw.variants))].filter((v) => !keys.includes(v));

  // 正则单独处理：写错的正则**不能拖垮整条故事**，也不能静默失效 ——
  // 编译失败的记下原因，由「触发诊断」暴露出来。
  const patterns = [];
  const patternErrors = [];
  for (const p of (Array.isArray(raw.patterns) ? raw.patterns : (raw.patterns ? [raw.patterns] : []))) {
    const source = String(p ?? '').trim();
    if (!source) continue;
    try {
      patterns.push({ source, re: new RegExp(source, 'i') });
    } catch (error) {
      patternErrors.push({ source, error: String(error?.message ?? error) });
    }
  }

  return {
    id: String(raw.id || keys[0]).trim(),
    title: String(raw.title ?? '').trim(),
    keys,
    variants,
    patterns,
    patternErrors,
    text,
    source: String(raw.source || 'builtin')
  };
}

/**
 * 解析设置里的「触发变体」多行字段（新手友好，不用写正则）。
 * 一行一条，格式：关键词1|关键词2 ||| 变体说法1 ||| 变体说法2…
 *   · 左半是死关键词，右半全是"别的说法"
 *   · 变体之间用 ||| 分隔（这样变体本身还能含 | 字符）
 */
function parseVariantsField(value) {
  const out = [];
  for (const line of String(value ?? '').split(/\r?\n/)) {
    const raw = line.trim();
    if (!raw || raw.startsWith('#')) continue;
    const parts = raw.split('|||').map((s) => s.trim());
    if (parts.length < 2) continue;
    const keys = parts[0].split(/[|｜、,，]/).map((s) => s.trim()).filter(Boolean);
    const variants = parts.slice(1).join('|||').split(/[|｜、,，]/).map((s) => s.trim()).filter(Boolean);
    if (!keys.length) continue;
    out.push({ keys, variants });
  }
  return out;
}

/**
 * 解析设置里的「进阶正则」多行字段。
 * 一行一条，格式：关键词 ||| 正则
 */
function parsePatternsField(value) {
  const out = [];
  for (const line of String(value ?? '').split(/\r?\n/)) {
    const raw = line.trim();
    if (!raw || raw.startsWith('#')) continue;
    const idx = raw.indexOf('|||');
    if (idx < 0) continue;
    const keys = raw.slice(0, idx).split(/[|｜、,，]/).map((s) => s.trim()).filter(Boolean);
    const pattern = raw.slice(idx + 3).trim();
    if (!keys.length || !pattern) continue;
    out.push({ keys, pattern });
  }
  return out;
}

/** 按关键词把「补充触发方式」并进已有故事；关键词对不上就新建一条（正文留空则丢弃）。 */
function applyTriggers(stories, entries, kind) {
  const byKey = new Map(stories.map((s) => [s.keys[0].toLowerCase(), s]));
  for (const entry of entries) {
    const key = entry.keys[0].toLowerCase();
    let story = byKey.get(key);
    if (!story) {
      const created = normalizeStory({ keys: entry.keys, text: '', source: 'settings' });
      if (!created) continue;
      story = created;
      stories.push(story);
      byKey.set(key, story);
    }
    if (kind === 'variants') {
      story.variants = [...new Set([...story.variants, ...entry.variants])];
    } else {
      const source = entry.pattern;
      try {
        story.patterns.push({ source, re: new RegExp(source, 'i') });
      } catch (error) {
        story.patternErrors.push({ source, error: String(error?.message ?? error) });
      }
    }
  }
}

/**
 * 解析设置里的「故事库」多行字段（连正文一起写）。
 * 一行一条，格式：关键词1|关键词2 ||| 标题 ||| 正文
 */
function parseStoriesField(value) {
  const out = [];
  for (const line of String(value ?? '').split(/\r?\n/)) {
    const raw = line.trim();
    if (!raw || raw.startsWith('#')) continue;
    const parts = raw.split('|||');
    if (parts.length < 2) continue;
    const keys = parts[0].split(/[|｜、,，]/).map((s) => s.trim()).filter(Boolean);
    const title = parts.length >= 3 ? parts[1].trim() : '';
    const text = (parts.length >= 3 ? parts.slice(2) : [parts[1]]).join('|||').trim();
    const story = normalizeStory({ keys, title, text, source: 'settings' });
    if (story) out.push(story);
  }
  return out;
}

/** 读取机器人在对话中自行收录的故事（可能不存在）。 */
function readCollected() {
  try {
    if (!fs.existsSync(STORIES_FILE)) return [];
    const data = JSON.parse(fs.readFileSync(STORIES_FILE, 'utf8'));
    const list = Array.isArray(data) ? data : (Array.isArray(data?.stories) ? data.stories : []);
    return list.map((s) => normalizeStory({ ...s, source: s?.source || 'collected' })).filter(Boolean);
  } catch {
    return [];
  }
}

function writeCollected(list) {
  try {
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(STORIES_FILE, JSON.stringify({ stories: list }, null, 2), 'utf8');
    return true;
  } catch (error) {
    log(`写故事库失败：${error?.message ?? error}`);
    return false;
  }
}

/**
 * 三层合并：内置 → 机器人收录 → 你的设置（后面的覆盖前面的同关键词项）。
 * 设置层最后，保证"你在后台改的"永远赢。
 */
function allStories() {
  const s = settings();
  const merged = new Map();
  const put = (story) => merged.set(story.keys[0].toLowerCase(), story);
  for (const raw of BUILTIN_STORIES) {
    const story = normalizeStory({ ...raw, source: 'builtin' });
    if (story) put(story);
  }
  for (const story of readCollected()) put(story);
  for (const story of parseStoriesField(s.stories)) put(story);
  const list = [...merged.values()];
  // 「触发变体」和「进阶正则」是**补充**触发方式，可以挂在任何已存在的故事上
  applyTriggers(list, parseVariantsField(s.variants), 'variants');
  applyTriggers(list, parsePatternsField(s.patterns), 'patterns');
  return list;
}

/**
 * 一条故事是否命中某段文本。三种方式按"便宜的先来"排：
 * 死关键词 → 语义变体 → 正则。宽进（子串命中），不用全等。
 */
function matchText(story, text) {
  const hay = String(text ?? '').toLowerCase().trim();
  if (!hay) return null;
  for (const k of story.keys) if (k && hay.includes(String(k).toLowerCase())) return { how: '关键词', hit: k };
  for (const v of story.variants) if (v && hay.includes(String(v).toLowerCase())) return { how: '变体', hit: v };
  for (const p of story.patterns) {
    // 每次用新的 RegExp 实例：带 g 标志时 lastIndex 会串味，跨消息误判
    let re;
    try { re = new RegExp(p.source, 'i'); } catch { continue; }
    const m = re.exec(hay);
    if (m) return { how: '正则', hit: m[0] };
  }
  return null;
}

/** 本轮消息里命中了哪些故事。 */
function matchStories(texts, stories) {
  const hits = [];
  const seen = new Set();
  for (const text of texts) {
    for (const story of stories) {
      if (seen.has(story.id)) continue;
      const hit = matchText(story, text);
      if (!hit) continue;
      seen.add(story.id);
      hits.push({ story, key: hit.hit, how: hit.how, inText: String(text).slice(0, 80) });
    }
  }
  return hits;
}

/** 组装塞给模型的注入块：只给"怎么接话"，明确禁止改写正文。 */
function renderBlock(hits) {
  const L = [];
  L.push('【梗故事·定向回应】本轮消息命中了你登记的梗。按下面的原文回应，**不要改写、不要缩写、不要加自己的总结**：');
  for (const { story, key, how, inText } of hits) {
    L.push('');
    L.push(`· 命中的说法：「${key}」（命中方式：${how}）${story.title ? `｜条目：${story.title}` : ''}`);
    if (inText) L.push(`  对方原话：「${inText}」`);
    L.push('  你要回的原文（照发）：');
    L.push(story.text);
  }
  L.push('');
  L.push('规矩：① 只把上面那段「原文」发出去，一个字都别改；② 别解释这是"我记的一条梗"、也别说"你触发了关键词"，就当自己早就知道、一直在等对方来问；③ 一轮里命中多条时，只回最靠前的那一条，其余留到下次。');
  return L.join('\n');
}

// ── 生命周期 ──────────────────────────────────────────────────────────────

export function setup(skillApi) {
  api = skillApi;
  // ⚠️ 工具必须在 setup() 里注册。加载器只调用 setup（setup 优先于 register，
  //    见 plugin-loader.js 的 setupFn 选择），而且它只在 setup 执行期间收集
  //    toolIds —— 写在别的导出函数里 = 工具永远不出现，且不报错（静默失效）。
  registerTools(skillApi);
}

export function activate() {
  const stories = allStories();
  const collected = readCollected().length;
  log(`梗故事·定向回应已启用：共 ${stories.length} 条（内置+收录+设置），对话中自行收录 ${collected} 条`);
}

export function available() {
  return settings().enabled !== false;
}

// ── 钩子（确定性触发，不经过模型判断） ──────────────────────────────────

export const hooks = {
  /** 收集本轮要说的话，命中判定留到注入前（那时才知道最终 messages）。 */
  async 'before-context'(ctx = {}) {
    try {
      const entries = Array.isArray(ctx.triggerEntries) ? ctx.triggerEntries : [];
      const texts = [];
      for (const e of entries) {
        if (e?.isPoke) continue;
        const t = String(e?.text ?? '').trim();
        if (t) texts.push(t);
      }
      const key = String(ctx.sessionId || ctx.chatKey || '');
      if (!texts.length) { pending.delete(key); return; }
      pending.set(key, { chatKey: String(ctx.chatKey || ''), texts });
      if (pending.size > 50) pending.delete(pending.keys().next().value);
    } catch { /* 收集失败只是少一次定向回应 */ }
  },

  /** 命中才注入：把整套故事原文塞进请求末尾。 */
  async 'before-llm-messages'(ctx = {}) {
    const s = settings();
    if (s.enabled === false) return;
    const key = String(ctx.sessionId || ctx.chatKey || '');
    const info = pending.get(key) || null;
    pending.delete(key);
    if (!info || !info.texts.length) return;

    const hits = matchStories(info.texts, allStories());
    if (!hits.length) return;

    // 一轮只注入最多 maxInject 条（默认 1），避免把上下文撑爆
    const limit = Math.max(1, Number(s.maxInject) || 1);
    const picked = hits.slice(0, limit);
    if (!appendToTail(ctx.messages, renderBlock(picked))) return;

    const stamp = `${new Date().toLocaleString('zh-CN')}｜命中 ${picked.map((h) => h.story.title || h.key).join('、')}`;
    // 走核心的 setSkillConfig（与设置页保存同一条路径）写回「最近注入」。
    // 不能用 api.setConfig —— 那个方法不存在，调用时才会抛，表现为这个字段永远空着。
    try { setSkillConfig(SKILL_ID, { lastInject: stamp }); } catch (error) { log(`写「最近注入」失败：${error?.message ?? error}`); }
  }
};

// ── 能力：给核心/其它扩展查"命中会回什么" ──────────────────────────────

export const providers = {
  'meme-story.match': (args = {}) => {
    const texts = Array.isArray(args?.texts) ? args.texts : [args?.text];
    const hits = matchStories(texts, allStories());
    return {
      ok: true,
      count: hits.length,
      hits: hits.map((h) => ({ key: h.key, how: h.how, title: h.story.title, chars: h.story.text.length, source: h.story.source }))
    };
  },

  /** 触发诊断：每条故事有几种触发方式、有没有写错的正则。用于排查"为什么没反应"。 */
  'meme-story.diagnose': () => {
    const stories = allStories();
    return {
      ok: true,
      count: stories.length,
      stories: stories.map((s) => ({
        title: s.title || s.keys[0],
        keys: s.keys.length,
        variants: s.variants.length,
        patterns: s.patterns.length,
        chars: s.text.length,
        source: s.source,
        patternErrors: s.patternErrors
      })),
      problems: stories.flatMap((s) => (s.patternErrors || []).map((e) => `${s.title || s.keys[0]} 的正则写错了：${e.source}（${e.error}）`))
    };
  }
};

// ── 工具：让机器人在对话里自己查 / 自己收录 ─────────────────────────────

/**
 * 注册工具。**只能从 setup() 调用** —— 见 setup() 里的说明。
 * 注意：不要把这个函数导出成 `register`。加载器在 setup 与 register 之间**只挑 setup**，
 * 同时导出两个会让 register 变成死代码，而工具就静默消失了（踩过的坑）。
 */
function registerTools(skillApi) {
  const register = (def) => {
    if (!skillApi || typeof skillApi.registerTool !== 'function') return;
    skillApi.registerTool(def);
  };

  register({
    id: 'lookup',
    name: '查梗故事',
    description: '查询你已经登记过的「梗故事」（关键词 → 一整套照发文案）。'
      + '用于：有人问某个梗/某段故事是什么、你想确认某个关键词命中后会回什么。'
      + '不带 query 时列出全部关键词与标题；带 query 时按关键词模糊查，返回故事原文。',
    category: 'system',
    icon: '📖',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '关键词或关键字，例如「niko」。留空则列出全部条目（只给关键词与标题，不给正文）。' }
      }
    },
    async execute(ctx, args) {
      const stories = allStories();
      const q = String(args?.query ?? '').trim().toLowerCase();
      if (!q) {
        if (!stories.length) return { content: '梗故事库是空的。' };
        const lines = stories.map((s) => `· ${s.keys.join(' / ')}${s.title ? `　—　${s.title}` : ''}（${s.text.length} 字，来源 ${s.source}）`);
        return { content: `梗故事库共 ${stories.length} 条：\n${lines.join('\n')}` };
      }
      const hit = stories.filter((s) => s.keys.some((k) => k.toLowerCase().includes(q)) || s.title.toLowerCase().includes(q));
      if (!hit.length) return { content: `没找到跟「${args.query}」相关的梗故事。登记新的一条：在插件设置里改「故事库」字段。` };
      const lines = hit.map((s) => `${s.keys.join(' / ')}${s.title ? `（${s.title}）` : ''}\n${s.text}`);
      return { content: lines.join('\n\n---\n\n') };
    }
  });

  register({
    id: 'collect',
    name: '收录梗故事',
    description: '把一个「关键词 → 一整套要照发的文案」登记进梗故事库（存到 data/meme-story/stories.json）。'
      + '用于：你发现群里反复出现某个说法、你在网上查清了某个梗的来历、或者玩家给过你一段"以后有人提就这么回"的长文案时。'
      + '登记后，下次消息里出现该关键词（或你填的任一别的说法）会自动把原文注入你的上下文，你照发即可。'
      + '关键词和变体都要写群里**实际会说的说法**，多个用 | 分隔。'
      + '例：别人会说「我已经三分钟没听到niko夺冠的故事了」也可能会说「我怎么突然坐好了」，就把这几种都填进去。',
    category: 'system',
    icon: '📥',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        key: { type: 'string', description: '触发关键词主写法。多个说法用 | 分隔，例如「niko夺冠|尼扣夺冠」' },
        variants: { type: 'string', description: '其它会触发同一段文案的说法，用 | 分隔。例如「我多久没听到Major故事了|悲情英雄十年饮冰|我怎么突然坐好了」' },
        title: { type: 'string', description: '这条梗的短标题，例如「niko夺冠的故事」' },
        text: { type: 'string', description: '命中后要原样发出的完整文案。必须是玩家给过的原文或你查证过的内容，不要自己编。' }
      },
      required: ['key', 'text']
    },
    async execute(ctx, args) {
      if (settings().autoCollect === false) {
        return { content: '错误：本插件的「允许机器人在对话里自行收录」已关闭。请玩家在插件设置里打开，或手动往「故事库」字段里写。', isError: true };
      }
      const story = normalizeStory({
        keys: String(args?.key ?? '').split(/[|｜、,，]/),
        variants: String(args?.variants ?? '').split(/[|｜、,，]/),
        title: args?.title,
        text: args?.text,
        source: 'collected'
      });
      if (!story) return { content: '错误：key 和 text 都不能为空。', isError: true };
      const list = readCollected();
      const lower = story.keys[0].toLowerCase();
      const idx = list.findIndex((s) => s.keys[0].toLowerCase() === lower);
      if (idx >= 0) list[idx] = story; else list.push(story);
      if (!writeCollected(list)) return { content: '错误：写入故事库失败，请看控制台日志。', isError: true };
      return {
        content: `已登记「${story.title || story.keys[0]}」：关键词 ${story.keys.join(' / ')}`
          + `${story.variants.length ? `；变体 ${story.variants.length} 个（${story.variants.slice(0, 6).join(' / ')}${story.variants.length > 6 ? ' …' : ''}）` : ''}`
          + `；正文 ${story.text.length} 字。共 ${list.length} 条自制故事。`
      };
    }
  });
}
