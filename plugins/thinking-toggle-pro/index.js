// 通用思考控制（thinking-toggle-pro v2.0.0 / plugins/，纯 llm.request-params 转换器）
//
// ── 为什么要有 v2 ─────────────────────────────────────────────────────────
// v1.1.0 只会写 DashScope/Qwen 的 enable_thinking / thinking_budget，问题是：
//   ① 不认别的方言：DeepSeek 官方是 thinking:{type:enabled/disabled} +
//      reasoning_effort，Anthropic 是 thinking:{type,budget_tokens}，
//      Gemini 是 extra_body.google.thinking_config，OpenAI o 系是 reasoning_effort。
//   ② 内核已写的思考参数不清掉 → 同一个 body 里可能同时出现
//      thinking:{type:'enabled'} 和 enable_thinking:false（自相矛盾）。
//   ③ 问候词表没锚定词尾（/^你好/），"你好，帮我分析一下这段代码为什么报错"
//      被判成"简单行为" → 关闭思考。最需要思考的句子反而被关掉。
//   ④ 工具名一票升 high，而宿主每轮都传全量工具（web_search/web_fetch 常驻）
//      → "智能档"在生产里塌缩成 关 / 高 二值，低中两档形同不存在。
//   ⑤ 用 api.debug 输出诊断，但宿主 Skill API 没有 debug（只有 log/warn/error）
//      → 选了哪一档永远不可观测。**更深一层**：本应用的 api.log 走 console.log，
//      而 logger 只落自己写的日志 —— 打包版没有控制台，插件日志其实哪儿都不去。
//      所以诊断必须写独立文件（同级 affinity 插件也是这么绕的）。
//   ⑥ 判定类调用（context.thinkingMode='off'）只是"原样返回"，而 DeepSeek V4 这类
//      混合模型默认就开着思考 → 裁判调用照样烧 CoT，省思考的意图落空。
//
// v2 的做法：**先认方言、再清干净、最后按方言写正确的字段**，判据同步修好，
// 诊断落到 data/thinking-toggle-pro.log（不再依赖看不见的 console）。
//
// ── v2.1.0：上线后在真实流量里抓出来的三个判据问题 ────────────────────────
//   ⑦ 判档取错了消息：宿主在最后几轮会 push 一条 role:'user' 的【系统提醒】，
//      它才是"最后一条 user 消息"，于是每轮第一发永远按框架话术判低档，
//      群友的原话根本没进评分。现在跳过框架注入，并优先取 userPrompt 的
//      【未读信息】段（触发批原文）。
//   ⑧ 触发批带着机器元数据（[时间] #消息id 昵称(QQ:号)：）：`10-02` 被"数学"
//      正则命中，`(QQ:3502517187)` 把有效长度撑大到短句判据失效 —— 连
//      "woc你真厉害" 都判 high。现在逐行剥元数据，并逐条判、取最强的一条。
//   ⑨ "发言类"工具被当成多步任务：本应用发言必须调 send_message，于是每轮
//      第二发恒为 high。现在只调 send/poke 这类输出工具不算多步任务。
//   另修：meaningfulLen 用 \p{Emoji} 把数字也删了（数字在 Unicode 里 Emoji
//      属性为真），"128*64" 有效长度算成 0 —— 改用 Extended_Pictographic。
//
// ── 与内核的关系 ──────────────────────────────────────────────────────────
// llm.js 的顺序是「内置思考模块 → Skill 转换器」，所以本插件在**之后**运行，
// 由它写下的值说了算。为了不出现矛盾参数，on/off/smart 三档都会先摘掉
// body 里所有思考字段（thinking/enable_thinking/thinking_budget/
// reasoning_effort/reasoning/think，以及 extra_body.google.thinking_config），
// 再写自己的。auto 档则**完全不碰** body（内核与模型默认说了算）。
// extra_body 只摘思考相关的那部分，别的键原样保留 —— 那是别人放东西的地方。

import fs from 'node:fs';
import path from 'node:path';

const THINKING_KEYS = ['thinking', 'enable_thinking', 'thinking_budget', 'reasoning_effort', 'reasoning', 'think'];

const VERSION = '2.1.1';

export const DEFAULTS = {
  mode: 'smart',
  budget: 0,
  effort: '',
  smartLowBudget: 512,
  smartMidBudget: 1024,
  smartHighBudget: 2048,
  smartEffort: true,
  judgeOff: true,
  toolLoopBoost: true,
  dialect: 'auto',
  verbose: true
};

let api = null;

function settings() {
  const raw = (api && typeof api.config === 'function' ? api.config() : null) || {};
  const out = { ...DEFAULTS };
  for (const [k, v] of Object.entries(raw)) {
    if (v !== undefined && v !== null) out[k] = v;
  }
  return out;
}

// ── 诊断落盘 ──────────────────────────────────────────────────────────────
// 为什么不用 api.log：本应用的 Skill API 里 log/warn/error 都是 console.*，
// 而 logger 只把自己写的日志落盘 —— 打包版（GUI、无控制台）里插件日志
// 其实哪儿都不去，出问题只能靠猜。同级 affinity 插件也为此单独写文件。
// 目录来源：electron/main.js 会设置 QQ_AGENT_DATA_DIR；非 Electron 宿主
// （或把插件挪走时）退回读取宿主的 DATA_DIR，再不行就静默放弃诊断。

async function resolveDataDir() {
  const fromEnv = String(process.env.QQ_AGENT_DATA_DIR || '').trim();
  if (fromEnv) return fromEnv;
  try {
    const cfg = await import('../../src/config.js');
    return String(cfg.DATA_DIR || '');
  } catch { return ''; }
}

const DATA_DIR = await resolveDataDir();
const DIAG_FILE = DATA_DIR ? path.join(DATA_DIR, 'thinking-toggle-pro.log') : '';
const DIAG_MAX_BYTES = 256 * 1024;
let diagWrites = 0;
let diagHeaderDone = false;

/** 写一行诊断。任何失败都吞掉 —— 诊断绝不能影响主流程。 */
function diagLog(line) {
  if (!DIAG_FILE) return;
  try {
    if (!diagHeaderDone) {
      diagHeaderDone = true;
      const s = settings();
      fs.appendFileSync(DIAG_FILE,
        `\n===== ${new Date().toISOString()} 通用思考控制 v${VERSION} =====\n`
        + `配置：mode=${s.mode} dialect=${s.dialect} budget=${s.budget} effort=${s.effort || '(未指定)'} `
        + `智能预算=${s.smartLowBudget}/${s.smartMidBudget}/${s.smartHighBudget} smartEffort=${s.smartEffort} `
        + `judgeOff=${s.judgeOff} toolLoopBoost=${s.toolLoopBoost}\n`, 'utf8');
    }
    fs.appendFileSync(DIAG_FILE, `${new Date().toLocaleTimeString('zh-CN', { hour12: false })} ${line}\n`, 'utf8');
    diagWrites += 1;
    // 单文件上限：超过就清空重来（不保留历史，避免日志无限增长）
    if (diagWrites % 200 === 0) {
      if (fs.statSync(DIAG_FILE).size > DIAG_MAX_BYTES) {
        fs.writeFileSync(DIAG_FILE, '', 'utf8');
        diagHeaderDone = false;
      }
    }
  } catch { /* 忽略 */ }
}

/** 把 body 里真正下发的思考参数写成一行，便于"到底发了什么"一目了然。 */
export function describeThinking(body = {}) {
  const parts = [];
  if (body.enable_thinking !== undefined) parts.push(`enable_thinking=${body.enable_thinking}`);
  if (body.thinking_budget !== undefined) parts.push(`thinking_budget=${body.thinking_budget}`);
  if (body.reasoning_effort !== undefined) parts.push(`reasoning_effort=${body.reasoning_effort}`);
  if (body.thinking !== undefined) parts.push(`thinking=${JSON.stringify(body.thinking)}`);
  if (body.reasoning !== undefined) parts.push(`reasoning=${JSON.stringify(body.reasoning)}`);
  if (body.think !== undefined) parts.push(`think=${body.think}`);
  const g = body.extra_body?.google?.thinking_config;
  if (g) parts.push(`gemini_thinking_config=${JSON.stringify(g)}`);
  return parts.length ? parts.join(' ') : '（未下发思考参数）';
}

// ── 方言识别 ──────────────────────────────────────────────────────────────

const LOCAL_HOSTS = /^(127\.0\.0\.1|localhost|0\.0\.0\.0|\[::1\]|host\.docker\.internal)$/i;
/** 百炼上只有 deepseek 系列有 reasoning_effort 的文档背书，别的模型不发。 */
const ALIYUN_V4 = /deepseek.*(v4|4\.1)/i;

export function hostOf(baseUrl) {
  return parseEndpoint(baseUrl).host;
}

/**
 * 拆出 host / port。
 * 端口必须留着：本地端点靠端口区分 —— 11434 是 Ollama，1234/8080 之类是
 * LM Studio / vLLM 这类 OpenAI 兼容端点。只看域名的话第二条规则永远不可达
 * （都会被 Ollama 规则吃掉），于是"自建端点不该发未知字段"这条保护就失效了。
 */
export function parseEndpoint(baseUrl) {
  const raw = String(baseUrl || '').trim();
  if (!raw) return { host: '', port: '' };
  try {
    const u = new URL(raw.includes('://') ? raw : `http://${raw}`);
    return { host: u.hostname.toLowerCase(), port: String(u.port || '') };
  } catch {
    return { host: raw.toLowerCase(), port: '' };
  }
}

/**
 * 规则表：两轮匹配 —— 先看域名（host 非空），再看模型名（host 为 null）。
 * 域名优先是必须的：单轮"第一个命中"会把 openrouter.ai 上的
 * anthropic/claude-3.5-sonnet 判成 anthropic 直连，于是发 thinking:{} 而不是
 * OpenRouter 的 reasoning:{} → 网关 400。
 */
// 每条规则只说"host/model 命中 → 用哪个方言"；能力（能否开关/预算/强度）
// 只由下面 DIALECTS 一处定义，避免两处表各自漂移。
const RULES = [
  { d: 'ollama',       host: LOCAL_HOSTS, port: /^11434$/, model: null },
  { d: 'local-openai', host: LOCAL_HOSTS, model: null },
  // 百炼 / DashScope：qwen 与 deepseek-v4 都用 enable_thinking 控制（文档一致）
  { d: 'dashscope',    host: /(dashscope|aliyuncs|maas)\./i, model: null },
  { d: 'deepseek',     host: /deepseek\.com$/i, model: null },
  { d: 'glm',          host: /bigmodel\.cn$/i, model: /glm/i },
  { d: 'openai-o',     host: /openai\.com$/i, model: /^(o[1-9]|gpt-5)/i },
  { d: 'anthropic',    host: /(anthropic|claude)\./i, model: /claude/i },
  { d: 'gemini',       host: /(googleapis|generativelanguage)\./i, model: /gemini/i },
  { d: 'openrouter',   host: /openrouter\.ai$/i, model: /./ },
  { d: 'xai',          host: /x\.ai$/i, model: /grok/i },
  // 中转站常见：域名是自己的，但模型名带厂商前缀 → 靠模型名兜底
  { d: 'qwen',         host: null, model: /^(qwen|qwq)/i },
  { d: 'deepseek',     host: null, model: /deepseek/i },
  { d: 'glm',          host: null, model: /glm-(z|4|5)/i },
  { d: 'openai-o',     host: null, model: /^(o[1-9](-|$)|gpt-5)/i },
  { d: 'anthropic',    host: null, model: /claude/i },
  { d: 'gemini',       host: null, model: /gemini/i },
  { d: 'generic',      host: null, model: /./ }
];

/** 各方言的可读名称（日志/UI 展示）。 */
export const DIALECT_LABELS = {
  dashscope: '百炼/DashScope（enable_thinking + thinking_budget）',
  deepseek: 'DeepSeek 官方（thinking:{type} + reasoning_effort）',
  qwen: '通义千问（enable_thinking + thinking_budget）',
  glm: '智谱 GLM（thinking:{type}）',
  anthropic: 'Claude（thinking.budget_tokens）',
  gemini: 'Gemini（thinking_config）',
  openrouter: 'OpenRouter（reasoning）',
  'openai-o': 'OpenAI o 系（reasoning_effort）',
  xai: 'xAI（reasoning_effort）',
  ollama: 'Ollama（think）',
  'local-openai': '自建端点（不发思考参数）',
  generic: '通用（不发思考参数）'
};

/** 识别方言。设置页的 dialect 非 auto 时以手动指定为准（中转站的逃生门）。 */
export function resolveDialect(apiCfg = {}, model = '', s = {}) {
  const manual = String(s.dialect || 'auto').trim().toLowerCase();
  if (manual && manual !== 'auto' && DIALECT_LABELS[manual]) {
    return { dialect: manual, label: DIALECT_LABELS[manual], reason: '设置页手动指定' };
  }
  const { host, port } = parseEndpoint(apiCfg.baseUrl || apiCfg.baseURL || apiCfg.base_url || '');
  const id = String(model || apiCfg.model || '');
  const match = (r) => (!r.host || r.host.test(host))
    && (!r.port || r.port.test(port))
    && (!r.model || r.model.test(id));
  const hit = RULES.find((r) => r.host && match(r)) ?? RULES.find((r) => !r.host && match(r));
  const name = hit ? hit.d : 'generic';
  return {
    dialect: name,
    label: DIALECT_LABELS[name],
    reason: hit ? `${hit.host ? `域名 ${host}` : '模型名'} 命中规则 ${name}` : '未命中任何方言规则'
  };
}

// ── 参数清理 ──────────────────────────────────────────────────────────────

/** 摘掉 body 里所有思考字段（含 extra_body.google.thinking_config）。 */
export function clearThinkingParams(body = {}) {
  const out = { ...body };
  for (const k of THINKING_KEYS) delete out[k];
  const eb = out.extra_body;
  if (eb && typeof eb === 'object' && !Array.isArray(eb)) {
    const next = { ...eb };
    const g = next.google;
    if (g && typeof g === 'object' && 'thinking_config' in g) {
      const gNext = { ...g };
      delete gNext.thinking_config;
      if (Object.keys(gNext).length) next.google = gNext; else delete next.google;
    }
    if (Object.keys(next).length) out.extra_body = next; else delete out.extra_body;
  }
  return out;
}

// ── 各方言的写参数实现 ────────────────────────────────────────────────────
// enable/disable 收到 { body, budget, effort, model }，直接改 body。
// omitTemperature：该方言下思考与 temperature 互斥，交给内核删字段（内核负责
// 在降级重试时把温度还回来 —— 插件自己删就永久丢了）。

const DIALECTS = {
  dashscope: {
    label: DIALECT_LABELS.dashscope,
    supports: ['on', 'off', 'budget', 'effort'],
    enable({ body, budget, effort, model }) {
      body.enable_thinking = true;
      if (budget > 0) body.thinking_budget = budget; else delete body.thinking_budget;
      // 百炼的 reasoning_effort 只在 deepseek 系列上有文档（v4 系列可用 high/max）；
      // qwen 系只认 thinking_budget，多发的字段有被 400 拒的风险，所以按模型名收敛。
      if (effort && ALIYUN_V4.test(model)) body.reasoning_effort = effort;
      else delete body.reasoning_effort;
      return true;
    },
    disable({ body }) {
      body.enable_thinking = false;
      delete body.thinking_budget;
      delete body.reasoning_effort;
      return true;
    }
  },
  deepseek: {
    label: DIALECT_LABELS.deepseek,
    supports: ['on', 'off', 'effort'],
    omitTemperature: true,
    enable({ body, effort }) {
      body.thinking = { type: 'enabled' };
      if (effort) body.reasoning_effort = effort; else delete body.reasoning_effort;
      return true;
    },
    disable({ body }) {
      body.thinking = { type: 'disabled' };
      delete body.reasoning_effort;
      return true;
    }
  },
  qwen: {
    label: DIALECT_LABELS.qwen,
    supports: ['on', 'off', 'budget'],
    enable({ body, budget }) {
      body.enable_thinking = true;
      if (budget > 0) body.thinking_budget = budget; else delete body.thinking_budget;
      return true;
    },
    disable({ body }) {
      body.enable_thinking = false;
      delete body.thinking_budget;
      return true;
    }
  },
  glm: {
    label: DIALECT_LABELS.glm,
    supports: ['on', 'off'],
    omitTemperature: true,
    enable({ body }) { body.thinking = { type: 'enabled' }; return true; },
    disable({ body }) { body.thinking = { type: 'disabled' }; return true; }
  },
  anthropic: {
    label: DIALECT_LABELS.anthropic,
    supports: ['on', 'off', 'budget'],
    omitTemperature: true,
    enable({ body, budget }) {
      body.thinking = { type: 'enabled' };
      if (budget > 0) body.thinking.budget_tokens = budget;
      return true;
    },
    disable({ body }) { body.thinking = { type: 'disabled' }; return true; }
  },
  gemini: {
    label: DIALECT_LABELS.gemini,
    supports: ['on', 'off', 'budget'],
    enable({ body, budget }) {
      body.extra_body = { ...(body.extra_body || {}), google: { ...((body.extra_body || {}).google || {}), thinking_config: { thinking_budget: budget > 0 ? budget : -1 } } };
      return true;
    },
    disable({ body }) {
      body.extra_body = { ...(body.extra_body || {}), google: { ...((body.extra_body || {}).google || {}), thinking_config: { thinking_budget: 0 } } };
      return true;
    }
  },
  openrouter: {
    label: DIALECT_LABELS.openrouter,
    supports: ['on', 'off', 'effort', 'budget'],
    enable({ body, budget, effort }) {
      body.reasoning = budget > 0 ? { max_tokens: budget } : { effort: effort || 'medium' };
      return true;
    },
    disable({ body }) { body.reasoning = { effort: 'minimal' }; return true; }
  },
  'openai-o': {
    label: DIALECT_LABELS['openai-o'],
    supports: ['on', 'off', 'effort'],
    omitTemperature: true,
    enable({ body, effort }) { body.reasoning_effort = effort || 'medium'; return true; },
    disable({ body }) { body.reasoning_effort = 'minimal'; return true; }
  },
  xai: {
    label: DIALECT_LABELS.xai,
    supports: ['on', 'effort'],
    enable({ body, effort }) { body.reasoning_effort = effort || 'medium'; return true; }
    // 无关闭手段：off 时保持默认（宁可不干预，也别发一个必然被拒的字段）
  },
  ollama: {
    label: DIALECT_LABELS.ollama,
    supports: ['on'],
    enable({ body }) { body.think = true; return true; }
  },
  'local-openai': { label: DIALECT_LABELS['local-openai'], supports: [] },
  generic: { label: DIALECT_LABELS.generic, supports: [] }
};

/** 档位 → 各方言可接受的推理强度。 */
const EFFORT_MAP = {
  deepseek: { low: 'low', medium: 'high', high: 'max' },   // 官方：low/high/max
  dashscope: { low: 'low', medium: 'high', high: 'max' },  // 百炼：v4 系列 low/high/max
  'openai-o': { low: 'low', medium: 'medium', high: 'high' },
  xai: { low: 'low', medium: 'medium', high: 'high' },
  openrouter: { low: 'low', medium: 'medium', high: 'high' }
};

const EFFORT_ALIASES = { minimal: 'low', xhigh: 'high', ultra: 'max' };

function effortFor(dialect, level) {
  const map = EFFORT_MAP[dialect];
  if (!map) return '';
  return map[level] || '';
}

/**
 * 把档位落成请求体参数。
 * @returns {{ body, applied, omitTemperature, note }}
 */
export function applyThinking(body, dialectName, { on, budget = 0, effort = '', model = '' } = {}) {
  const d = DIALECTS[dialectName] || DIALECTS.generic;
  const canEnable = d.supports.includes('on') || d.supports.includes('effort');
  if (on ? !canEnable : !d.supports.includes('off')) {
    return { body, applied: false, omitTemperature: false, note: `${d.label} 不支持${on ? '开启' : '关闭'}思考，已保持默认` };
  }
  const next = clearThinkingParams(body);
  const fn = on ? d.enable : d.disable;
  if (typeof fn !== 'function') return { body, applied: false, omitTemperature: false, note: `${d.label} 无实现` };
  fn({ body: next, budget: Math.max(0, Number(budget) || 0), effort, model });
  return { body: next, applied: true, omitTemperature: Boolean(on && d.omitTemperature), note: '' };
}

// ── 智能思考：本地复杂度判断（纯正则 + 计数，零模型调用）──────────────────

// 明确要求：用户主动点名思考强度
// 明确要求：用户主动点名思考强度
// 末尾一组专收"点名让机器人去想"的说法（你思考一下 / 帮我想想 / 麻烦你想深点）。
// 必须带主语：不然"我想想""我思考一下"这种**用户在自言自语**的也会被判成高要求。
const BOOST_REQ = /认真|仔细|深入|严谨|好好|务必|重点|着重|想清楚|帮我分析|分析一下|推理|推敲|斟酌|多想想|往深了想|(?:你|您|帮我|给我|麻烦)[^。！？\n]{0,4}(?:思考|想一下|想想|动脑)/;
const CUT_REQ = /简单回答|别想太多|不用想|不用思考|别动脑|随便回|一句话就行|简短点|简略|敷衍|少想点/;
// 任务类型
const TASK_MATH = /计算|求和|求导|积分|方程|概率|统计|百分比|加起来|除以|乘以|减去|加上|解一下|数学|求解|算式|等于几|算一下|帮我算|\d{1,6}\s*[+*/×÷]\s*\d{1,6}|\d{1,6}\s*-\s*\d{1,6}\s*=|(\d{1,6}\s*(加|减|乘|除)\s*\d{1,6})/;
const TASK_DEBUG = /报错|出错|bug|调试|编译|运行不了|崩溃|exception|error|为什么.*(不行|失败|没反应|不生效|打不开)/i;
const TASK_DESIGN = /方案|设计|规划|怎么写|怎么实现|怎么做|怎么搭|架构|流程|思路|提纲|搭一个|做一个.*系统|帮我写|写个|写一个|写一段|写份|做个|搞个|搭个|生成.*(脚本|代码|函数|程序)/;
const TASK_COMPARE = /对比|比较|哪个|选哪个|更好|区别|差异|优缺点|谁更|怎么选|权衡/;
const TASK_ANALYZE = /总结|概括|解读|分析.*(文章|文档|报告|聊天|记录|日志|代码)|这段|全文|要点|提炼|归纳/;
/** 任一"这是正经活儿"的信号 —— 用来把问候/天气这类短路判据挡住。 */
const TASK_ANY = new RegExp(
  [BOOST_REQ, TASK_MATH, TASK_DEBUG, TASK_DESIGN, TASK_COMPARE, TASK_ANALYZE].map((r) => r.source).join('|'),
  'i'
);
// 约束数量
const CONSTRAINT_HIT = /且|并|同时|既要|又要|还要|另外|注意|别|不要|格式|字数|条数|限制|不允许|除了|例外|必须|务必/g;
// 不确定性
const UNCERTAIN_CONFLICT = /但.*又说|有人说.*有人说|不太确定|说不清|可能是.*也可能是|一个说|另一个说|众说纷纭|矛盾/;
const UNCERTAIN_REFER = /刚才那个|上面那个|之前.*那个|他刚才|她说的|这个.*是.*还是|指的是|哪个意思/;
// 风险
const RISKY_ACTION = /删除|覆盖|卸载|格式化|清空|转账|付款|下单|购买|发布|群发|解散|封禁|踢人|删掉|删了|删吧|删一下|退出.*群|删除.*文件|移动.*文件|覆盖.*文件/;
// 简单行为（v2：全部锚定到整句，别再让"你好，帮我分析…"被当成问候）
const EASY_GREET = /^(早上好|中午好|下午好|晚上好|早安|午安|晚安|你好|您好|嗨|哈喽|hello|hi|hey|在吗|在么|大家好|我来啦|我来了|上班了|下班了|早|睡了|早啊|晚上好呀)[\s!！。.~～,，、?？…]*$/i;
const GREET_PREFIX = /^(早上好|中午好|下午好|晚上好|早安|午安|晚安|你好|您好|嗨|哈喽|hello|hi|hey|在吗|在么|早|大家好|我来了|上班了|下班了)/i;
const EASY_ACK = /^(嗯|嗯嗯|哦|哦哦|好的|好哒|好滴|收到|明白|知道了|可以|没问题|ok|okk|行|好|谢谢|感谢|赞|6|哈哈|哈哈哈|笑死|真的假的|确实|确实如此|是的|对啊|对)[\s!！。.~～,，、?？…]*$/i;
const EASY_FACT = /今天.*天气|明天.*天气|现在几[点时]|几点钟|今天星期几|今天日期|今天几号|节日|放假/;
/** 闲聊上限：超过这个字数就不再当"简单行为"（除非整句就是问候/应答）。 */
const SMALLTALK_MAX = 12;

/**
 * 框架注入的消息（不是群友说的话），判档时必须跳过。
 *
 * 生产事故：本应用（orchestrator.js:988）在最后几轮会 push 一条 role:'user' 的
 * 【系统提醒】"工具调用轮次只剩 N 轮…"，它是消息数组里**最后一条 user**。
 * 只取"最后一条 user"就会拿这条框架话术去判档 —— 真实聊天内容根本没进评分，
 * 于是每轮第一次调用恒为低档（日志里 11 次调用全部命中该提醒）。
 */
const INJECTED_PREFIX = /^\s*[【\[（(]\s*(系统|提示|提醒|注意|指令|框架|system|note)/i;

/** 从 userPrompt 里抽出"触发这轮的那几句"：本应用把它放在【未读信息】段。 */
function triggerBlock(text) {
  const idx = text.indexOf('【未读信息】');
  if (idx < 0) return '';
  let seg = text.slice(idx);
  const nl = seg.indexOf('\n');
  const header = nl < 0 ? seg : seg.slice(0, nl);
  if (nl < 0) return '';
  seg = seg.slice(nl + 1);
  const stop = seg.search(/\n【[^】\n]{1,16}】/);
  if (stop >= 0) seg = seg.slice(0, stop);
  // 主动机会那轮【未读信息】后面跟的是框架引导语，不是群友消息 → 不当触发内容
  if (/主动机会|主动抛/.test(header)) return '';
  return seg.trim();
}

function messageText(m) {
  const c = m?.content;
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) {
    return c.filter((p) => p && p.type === 'text' && typeof p.text === 'string')
      .map((p) => p.text).join('\n');
  }
  return '';
}

// ── 触发批清洗 ────────────────────────────────────────────────────────────
// 生产实测：触发批每行长这样 ——
//   [10-02 03:30] #-199602148 YZKA(QQ:3502517187)：woc你真厉害
// 元数据里的数字会被判据当成内容：`10-02` 命中"数学计算"（\d+-\d+），
// `YZKA(QQ:3502517187)` 把有效长度从 4 撑到 17，于是"woc你真厉害"被判 high。
// 判档前必须先剥掉这些机器噪声。
const META_TIME = /^\s*\[\d{1,2}-\d{1,2}\s+\d{1,2}:\d{2}(?::\d{2})?\]\s*/;
const META_ID = /^\s*#-?\d+\s*/;
const META_SENDER = /^\s*[^：:\n]{1,40}?\(\s*(?:QQ\s*[:：]\s*)?\d{4,}\s*\)\s*[：:]\s*/;
const META_NAME = /^\s*[^：:\n]{1,16}\s*[：:]\s*/;

/** 去掉一行消息前面的元数据（时间/消息 id/发言人与 QQ 号）。 */
export function cleanTriggerLine(line) {
  let s = String(line || '');
  let hadMeta = false;
  for (let i = 0; i < 4; i += 1) {
    const before = s;
    s = s.replace(META_TIME, '').replace(META_ID, '');
    if (s !== before) hadMeta = true;
    const mid = s;
    s = s.replace(META_SENDER, '');
    if (s !== mid) hadMeta = true;
    if (s === before) break;
  }
  // 只在确认这行是"触发批格式"时才剥昵称前缀，避免误伤真实消息里的"注意：…"
  if (hadMeta) s = s.replace(META_NAME, '');
  return s.trim();
}

/** 触发批逐条清洗（去空行、去锚定模式造成的重复行）。 */
export function cleanTriggerLines(text) {
  const out = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = cleanTriggerLine(raw);
    if (!line) continue;
    if (out[out.length - 1] === line) continue;
    out.push(line);
  }
  return out;
}

/** 提取"这轮真正要回应的用户内容"。 */
export function lastUserText(messages) {
  if (!Array.isArray(messages)) return '';
  const users = [];
  for (const m of messages) {
    if (!m || m.role !== 'user') continue;
    const t = messageText(m);
    if (!t.trim()) continue;
    if (INJECTED_PREFIX.test(t)) continue;   // 宿主/插件的框架注入
    users.push(t);
  }
  if (!users.length) return '';
  // 优先：本应用 userPrompt 里的【未读信息】段（触发批原文）
  for (let i = users.length - 1; i >= 0; i -= 1) {
    const seg = triggerBlock(users[i]);
    if (seg) return seg.slice(0, 1200);
  }
  // 兜底：最后一条真实 user 消息；先切掉"主动机会"那轮追加的框架引导语，
// 再对超长（整段 userPrompt）只取尾部的最新内容。
  let last = users[users.length - 1].replace(/\n*【未读信息】（主动机会）[\s\S]*$/, '');
  if (!last.trim()) return '';
  return last.length > 1200 ? last.slice(-1200) : last;
}

/** 去掉纯表情/符号后的有效长度。
 *  注意用 Extended_Pictographic 而不是 Emoji：后者的 Unicode 属性把 0-9、#、*
 *  也算作 emoji，会把 "128*64" 整段删成空 —— 数字必须计入有效长度。 */
export function meaningfulLen(text) {
  const cleaned = String(text || '')
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D\u20E3]/gu, '')
    .replace(/[\s，。！？!?~～、,.\n…]+/g, '');
  return cleaned.length;
}

/** 是否已经处于工具循环（历史里出现过"干活"的工具调用，而不只是发言）。 */
const OUTPUT_TOOL = /^(send|reply|speak|say|emit|post|poke|react|typing|output)/i;

export function inToolLoop(messages) {
  if (!Array.isArray(messages)) return false;
  // 优先看助手侧的 tool_calls（名字一定在）；有些宿主只在 tool 结果里给名字。
  const names = [];
  for (const m of messages) {
    if (m && m.role === 'assistant' && Array.isArray(m.tool_calls)) {
      for (const c of m.tool_calls) names.push(String(c?.function?.name || c?.name || ''));
    }
  }
  if (!names.length) {
    for (const m of messages) {
      if (m && m.role === 'tool') names.push(String(m.name || m.tool_name || ''));
    }
  }
  if (!names.length) return false;
  // 名字未知（第三方宿主不给）时按"干活"算 —— 宁可多思考，也别漏判多步任务。
  const meaningful = names.filter((n) => !n || !OUTPUT_TOOL.test(n)).length;
  // 生产实测：本应用"发言必须调用 send_message"，于是每轮第二发都被判成多步任务
  // → 闲聊也常年 high/max。只调了一次发言工具不算多步任务；连调 3 次以上仍算。
  return meaningful > 0 || names.length >= 3;
}

/** 简单行为判定：返回原因字符串，空串表示"不是简单行为"。 */
function smallTalk(t, mlen) {
  if (mlen === 0) return '纯表情/符号';
  if (EASY_ACK.test(t)) return '应答/确认';
  if (EASY_GREET.test(t)) return '问候';
  // 只有"问候开头 + 短 + 没有任何任务信号"才算闲聊。
  // 没有这层限制就会出 v1 那个坑："你好，帮我分析这个报错" → 关闭思考。
  if (mlen <= SMALLTALK_MAX && GREET_PREFIX.test(t) && !TASK_ANY.test(t)) return '短问候';
  return '';
}

/**
 * 本地复杂度判断。返回 { score, level, reasons }：
 *   level 'off' | 'low' | 'medium' | 'high'
 *
 * 档位规则（多信号取最高）：
 *   off    简单行为（整句问候/应答/纯表情）、单条事实转述（且不含任务信号）
 *   low    默认；用户明确要求简单回答
 *   medium 软任务（多条件比较、长文分析）、约束≥4、信息矛盾/指代不明、高风险操作
 *   high   明确要求深入思考、硬任务（数学、代码排错、方案设计）、已进入工具循环
 *
 * v2 相对 v1 的三处修正：
 *   · 问候/应答一律整句锚定，"问候+硬任务"不再被误判成关闭思考；
 *   · 不再因为工具**目录**里存在 search/fetch 就升 high（宿主每轮都传全量工具，
 *     那等于取消分档）—— 改为"历史里真的出现过工具调用"才加分；
 *   · 短口算（"1+1等于几"）只到 medium，别把最大预算喂给一句口算。
 */
export function scoreComplexity({ text = '', messages = [], tools = [], toolLoopBoost = true } = {}) {
  const order = { off: 0, low: 1, medium: 2, high: 3 };
  const rawText = String(text || '');

  // 触发批常常是多条消息（连发/被 @ 多次）。整段一起判会被"条数多、字数多"带偏，
  // 所以逐条判、取最强的一条：只要有**任意一条**需要动脑，这轮就该动脑。
  const lines = cleanTriggerLines(rawText);
  if (lines.length > 1) {
    let best = null;
    for (const line of lines) {
      const v = scoreComplexity({ text: line, messages, tools, toolLoopBoost });
      if (!best
        || order[v.level] > order[best.level]
        || (order[v.level] === order[best.level] && v.score > best.score)) best = v;
    }
    return { ...best, reasons: [`触发批${lines.length}条取最强`, ...best.reasons] };
  }
  const t = lines.length === 1 ? lines[0] : '';
  const reasons = [];
  let score = 0;
  let level = 'low';
  const lift = (target) => { if (order[target] > order[level]) level = target; };
  const mlen = meaningfulLen(t);

  // ⓪ 完全没有用户文本（比如某些内部调用）：保持低档，别把思考关掉
  if (!rawText.trim()) {
    return { score: 0, level: 'low', reasons: ['无用户文本（保持低档）'] };
  }

  // ① 简单行为 → 关闭思考
  const small = smallTalk(t, mlen);
  if (small) {
    reasons.push(`简单行为（${small}）`);
    return { score: 0, level: 'off', reasons };
  }
  // ② 单条事实转述（天气/几点）：短、且没有夹带别的活儿才算
  if (EASY_FACT.test(t) && mlen <= 30 && !TASK_ANY.test(t)) {
    reasons.push('单条事实转述');
    return { score: 0, level: 'off', reasons };
  }

  // ③ 明确要求
  if (CUT_REQ.test(t)) {
    if (mlen <= 30) {
      reasons.push('用户明确要求简单回答（短句）');
      return { score: 0, level: 'off', reasons };
    }
    reasons.push('用户明确要求简单回答');
    return { score: 0, level: 'low', reasons };
  }
  if (BOOST_REQ.test(t)) {
    score += 3;
    lift('high');
    reasons.push('用户明确要求深入思考');
  }

  // ④ 任务类型
  // 数学单独判：短口算（"1+1等于几"）与真正的解题（"帮我解这个方程"）不是一回事，
  // 前者只到 medium —— 否则一句口算就把最高强度+最大预算吃满。
  if (TASK_MATH.test(t)) {
    score += 2;
    const heavyMath = mlen > 12 || (t.match(/[+\-*/×÷=^]/g) || []).length >= 2;
    if (heavyMath) { lift('high'); reasons.push('数学计算'); }
    else { lift('medium'); reasons.push('简单口算'); }
  }
  const tasks = [
    ['代码排错', TASK_DEBUG, 'high'],
    ['方案设计', TASK_DESIGN, 'high'],
    ['多条件比较', TASK_COMPARE, 'medium'],
    ['长文/资料分析', TASK_ANALYZE, 'medium']
  ];
  for (const [label, re, want] of tasks) {
    if (re.test(t)) { score += 2; lift(want); reasons.push(label); }
  }

  // ⑤ 约束数量
  const hits = (t.match(CONSTRAINT_HIT) || []).length;
  if (hits >= 4) { score += 2; lift('medium'); reasons.push(`约束条件多(${hits}处)`); }
  else if (hits >= 2) { score += 1; reasons.push(`多约束(${hits}处)`); }

  // ⑥ 不确定性 / 历史长度
  if (UNCERTAIN_CONFLICT.test(t)) { score += 1; lift('medium'); reasons.push('信息矛盾'); }
  if (UNCERTAIN_REFER.test(t)) { score += 1; lift('medium'); reasons.push('指代不明'); }
  if (Array.isArray(messages) && messages.length > 12) { score += 1; reasons.push('需综合多段历史'); }

  // ⑦ 风险
  if (RISKY_ACTION.test(t)) { score += 1; lift('medium'); reasons.push('高影响/实际操作'); }

  // ⑧ 已经在工具循环里：这一轮不再是"随便聊两句"，而是多步任务的一环
  if (toolLoopBoost !== false && inToolLoop(messages)) { score += 2; lift('high'); reasons.push('已进入工具循环'); }
  // 工具目录本身不算复杂度信号 —— 只留一条极弱的：工具很少且名字像检索类
  const toolsArr = Array.isArray(tools) ? tools : [];
  const heavy = toolsArr
    .map((x) => String(x?.function?.name ?? x?.name ?? x ?? ''))
    .filter((n) => /search|fetch|browse|read_file|execute/i.test(n));
  if (heavy.length > 0 && toolsArr.length <= 2 && mlen > 18) {
    score += 1;
    lift('medium');
    reasons.push(`窄工具集检索(${heavy.join(',')})`);
  }

  reasons.push(`复杂度分${score}`);
  return { score, level, reasons };
}

// ── 请求体转换器 ──────────────────────────────────────────────────────────

function tierBudget(level, s) {
  const raw = level === 'high' ? s.smartHighBudget : (level === 'medium' ? s.smartMidBudget : s.smartLowBudget);
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.floor(n);
}

function normalizeEffort(raw) {
  const e = String(raw ?? '').trim().toLowerCase();
  if (!e) return '';
  return EFFORT_ALIASES[e] || e;
}

async function transformRequest(req = {}) {
  const raw = { ...(req.body || {}) };
  const s = settings();
  const model = String(req.model || req?.api?.model || raw.model || '');
  const det = resolveDialect(req.api || {}, model, s);
  const mode = String(s.mode || '').trim().toLowerCase();

  const note = (msg) => {
    if (s.verbose === false) return;
    diagLog(msg);                     // 真正看得见的通道（独立文件）
    api?.log?.(`[通用思考] ${msg}`);  // 有控制台时同时打一份
  };

  // 被处理的那条用户消息（截断），让日志能回答"这条为什么这么判"。
  const text = lastUserText(req?.messages || []);
  const excerpt = text ? ` 文本="${String(text).replace(/\s+/g, ' ').slice(0, 40)}"` : '';

  const finish = (res, tag) => {
    if (s.verbose !== false) {
      const line = res.applied ? `${tag} · ${det.dialect} → ${describeThinking(res.body)}` : `${tag} · ${res.note}`;
      note(`${line}${excerpt}`);
    }
    return { body: res.body, omitTemperature: res.omitTemperature };
  };

  // 判定/裁判类调用：调用方显式要求"这次别思考"，任何模式下都优先满足
  // （v1 只是原样返回，而 DeepSeek V4 这类混合模型默认就开着思考 → 白烧 CoT）
  if (String(req?.context?.thinkingMode || '').trim().toLowerCase() === 'off') {
    if (s.judgeOff === false) {
      if (s.verbose !== false) note(`判定调用 · judgeOff=false → 不干预${excerpt}`);
      return { body: raw };
    }
    return finish(applyThinking(raw, det.dialect, { on: false, model }), '判定调用→关闭思考');
  }

  // auto：完全不干预（内核与模型默认说了算）
  if (mode === 'auto') {
    if (s.verbose !== false) note(`auto · 不干预 → ${describeThinking(raw)}${excerpt}`);
    return { body: raw };
  }

  if (mode === 'off') {
    return finish(applyThinking(raw, det.dialect, { on: false, model }), '模式off→关闭思考');
  }

  if (mode === 'smart') {
    const verdict = scoreComplexity({ text, messages: req?.messages, tools: req?.tools, toolLoopBoost: s.toolLoopBoost });
    const on = verdict.level !== 'off';
    const effort = (s.smartEffort === false || !on) ? '' : effortFor(det.dialect, verdict.level);
    const budget = on ? tierBudget(verdict.level, s) : 0;
    const res = applyThinking(raw, det.dialect, { on, budget, effort, model });
    if (s.verbose !== false) {
      const head = `smart ${verdict.level} 分=${verdict.score}${effort ? ` 强度=${effort}` : ''}${budget ? ` 预算=${budget}` : ''} 原因=${verdict.reasons.join('/')}`;
      note(res.applied ? `${head} · ${det.dialect} → ${describeThinking(res.body)}${excerpt}` : `${head} · ${res.note}${excerpt}`);
    }
    return { body: res.body, omitTemperature: res.omitTemperature };
  }

  // on（默认）：强制开启，按设置给预算/强度。
  // 强度**只在用户显式填了 effort 时才下发** —— 默认偷偷加上 "max" 会让人
  // 花掉完全没预期的思考量，而 DeepSeek 这类模型默认强度本来就是 high。
  return finish(applyThinking(raw, det.dialect, {
    on: true,
    budget: Math.max(0, Number(s.budget) || 0),
    effort: effortFor(det.dialect, normalizeEffort(s.effort)),
    model
  }), '模式on→开启思考');
}

// ── 生命周期 ──────────────────────────────────────────────────────────────

export function setup(a) {
  api = a;
}

export function activate() {
  const s = settings();
  const det = resolveDialect({}, '', s);
  api?.log?.(`通用思考控制已启用：mode=${s.mode} dialect=${det.dialect}（预算 低${s.smartLowBudget}/中${s.smartMidBudget}/高${s.smartHighBudget}）`);
}

export function available() {
  return true;
}

// ── 能力 ─────────────────────────────────────────────────────────────────

export const providers = {
  'llm.request-params': transformRequest,
  /** 自检/排障用：本地跑一次复杂度判断，看看某条消息会落到哪档。 */
  'thinking-toggle-pro.score': (args = {}) => scoreComplexity(args),
  /** 自检/排障用：当前端点会被判成什么方言、某条消息会下发什么档位。 */
  'thinking-toggle-pro.plan': (args = {}) => {
    const s = settings();
    const det = resolveDialect(args.api || {}, args.model || '', s);
    const v = scoreComplexity(args);
    return {
      mode: s.mode,
      dialect: det.dialect,
      dialectLabel: det.label,
      dialectReason: det.reason,
      level: v.level,
      score: v.score,
      reasons: v.reasons,
      budget: tierBudget(v.level, s),
      effort: s.smartEffort === false ? '' : effortFor(det.dialect, v.level)
    };
  }
};